import { Hono } from "hono";
import { z } from "zod";
import type { Prisma } from "../generated/client.js";
import { activityAccess, asString, contactView, getActor, isActivityClosed, lockActivity, memberView, notFound, personNameView, prisma, readBody, receiptView, unauthorized, workspacePeople } from "./shared.js";
import { fixedSharesSchema, participantRows, validRequestedShares } from "../lib/receipt-shares.js";
import { AiMutationError, runAiMutation } from "../lib/ai-mutation.js";
import { activitySummary, balanceRelations, calculateActivityBalance, completeIfPaid, reconcilePaidActivity } from "./settlements.js";
import { zaloGroupView } from "./zalo-groups.js";

export const activityRoutes = new Hono();

function optionalDate(value: unknown) {
  const raw = asString(value);
  if (!raw || /^(invalid date|null|undefined)$/i.test(raw)) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function hasInvalidDate(value: unknown) {
  const raw = asString(value);
  return Boolean(raw && !/^(invalid date|null|undefined)$/i.test(raw) && !optionalDate(raw));
}

activityRoutes.get("/", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const activities = await prisma.activity.findMany({ where: activityAccess(actor.id), include: { organizer: true, members: { include: { person: true } }, receipts: true }, orderBy: { createdAt: "desc" } });
  const settlingIds = activities.filter((activity: { status: string }) => activity.status === "SETTLEMENT").map((activity: { id: string }) => activity.id);
  if (settlingIds.length) {
    const settling = await prisma.activity.findMany({
      where: { ...activityAccess(actor.id), id: { in: settlingIds } },
      include: balanceRelations,
    });
    const byId = new Map<string, { status: string }>(activities.map((activity: { id: string; status: string }) => [activity.id, activity]));
    for (const activity of settling) {
      const item = byId.get(activity.id);
      if (item && (activity.status === "COMPLETED" || await reconcilePaidActivity(calculateActivityBalance(activity)))) {
        item.status = "COMPLETED";
      }
    }
  }
  return c.json({ items: activities.map((activity: any) => ({ id: activity.id, title: activity.title, description: activity.description, status: activity.status.toLowerCase(), startsAt: activity.startsAt, totalCost: activity.receipts.reduce((sum: number, receipt: any) => sum + receipt.amount, 0), organizer: contactView(activity.organizer, actor.id), totalMembers: activity.members.length, members: activity.members.map(memberView), invoiceCount: activity.receipts.length })), nextCursor: null });
});

activityRoutes.post("/", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const names = z.array(z.string().trim().min(1).max(120)).max(40).safeParse(input.newMemberNames ?? []);
  if (!names.success) return c.json({ code: "VALIDATION_ERROR", message: "Danh sách thành viên mới không hợp lệ." }, 422);
  if (input.newMemberNames !== undefined && (
    !asString(input.title) || asString(input.title).length > 160 ||
    (!names.data.length && (!Array.isArray(input.personIds) || !input.personIds.length))
  )) return c.json({ code: "VALIDATION_ERROR", message: "Kiểm tra tên hoạt động và danh sách thành viên." }, 422);
  const personIds = Array.isArray(input.personIds) ? [...new Set(input.personIds.map((id) => asString(id)).filter(Boolean))] : [];
  const receipts = Array.isArray(input.receipts) ? input.receipts : [];
  const memberIds = Array.from(new Set([actor.id, ...personIds]));
  const groupId = asString(input.groupId);
  const startsAt = optionalDate(input.startsAt);
  if (hasInvalidDate(input.startsAt)) return c.json({ code: "VALIDATION_ERROR", message: "Thời gian bắt đầu không hợp lệ." }, 422);
  if (groupId && !await prisma.savedGroup.findUnique({ where: { id: groupId, ownerPersonId: actor.id, archivedAt: null }, select: { id: true } })) return notFound(c);
  const people = await prisma.person.findMany({ where: { ...workspacePeople(actor.id), id: { in: memberIds } }, select: { id: true } });
  if (people.length !== memberIds.length) return c.json({ code: "VALIDATION_ERROR", message: "Một hoặc nhiều thành viên không tồn tại." }, 422);
  for (const receipt of receipts as any[]) {
    const payerId = asString(receipt?.payerId) || actor.id;
    const participantIds = Array.isArray(receipt?.participantIds) ? receipt.participantIds.map((id: unknown) => asString(id)).filter(Boolean) : memberIds;
    const itemParticipantIds = Array.isArray(receipt?.items) ? receipt.items.flatMap((item: any) => Array.isArray(item?.participantIds) ? item.participantIds : []) : [];
    if (!memberIds.includes(payerId) || [...participantIds, ...itemParticipantIds].some((id) => !memberIds.includes(id))) return c.json({ code: "VALIDATION_ERROR", message: "Payer và participant phải là thành viên của activity." }, 422);
    if (Number(receipt?.amount) <= 0 || !asString(receipt?.title)) return c.json({ code: "VALIDATION_ERROR", message: "Hóa đơn cần có tên và số tiền hợp lệ." }, 422);
    if (!validRequestedShares(receipt.amount, participantIds, receipt.shares, Array.isArray(receipt.items) ? receipt.items : [])) {
      return c.json({ code: "VALIDATION_ERROR", message: "Kiểm tra phần chia theo số tiền của hóa đơn." }, 422);
    }
    if (hasInvalidDate(receipt?.purchasedAt)) return c.json({ code: "VALIDATION_ERROR", message: "Ngày hóa đơn không hợp lệ." }, 422);
  }
  try {
    const activity = await runAiMutation(actor.id, "create_activity", input, async (tx) => {
      if (names.data.length) {
        const contacts = await tx.person.createManyAndReturn({
          data: [...new Set(names.data)].map((displayName) => ({ displayName, contactOwnerId: actor.id })),
          select: { id: true }
        });
        personIds.push(...contacts.map(({ id }) => id));
      }
      const created = await tx.activity.create({ data: { organizerPersonId: actor.id, savedGroupId: groupId || null, title: asString(input.title, "Hoạt động mới"), description: asString(input.description) || null, startsAt, status: "ACTIVE", bankName: asString(input.bankName) || null, bankAccount: asString(input.bankAccount) || null, bankHolder: asString(input.bankHolder) || null, members: { create: [{ personId: actor.id, role: "ORGANIZER" }, ...personIds.filter((id) => id !== actor.id).map((personId) => ({ personId, role: "MEMBER" }))] } } });
      for (const [index, receipt] of (receipts as any[]).entries()) {
        const participantIds = Array.isArray(receipt.participantIds) && receipt.participantIds.length > 0 ? receipt.participantIds : memberIds;
        const items = Array.isArray(receipt.items) ? receipt.items : [];
        await tx.receipt.create({ data: { activityId: created.id, payerId: asString(receipt.payerId) || actor.id, code: asString(receipt.code) || `HD #${index + 1}`, title: asString(receipt.title), merchantName: asString(receipt.merchantName) || null, amount: Math.round(Number(receipt.amount)), status: asString(receipt.status, "APPROVED").toUpperCase(), imageUrl: asString(receipt.imageUrl) || null, note: asString(receipt.note) || null, purchasedAt: optionalDate(receipt.purchasedAt), participants: { create: participantRows(participantIds, fixedSharesSchema.optional().parse(receipt.shares)) }, items: { create: items.map((item: any) => { const itemParticipantIds = Array.isArray(item.participantIds) && item.participantIds.length > 0 ? item.participantIds : participantIds; return { name: asString(item.name, "Món chưa đặt tên"), amount: Math.round(Number(item.amount) || 0), participants: { create: participantRows(itemParticipantIds, fixedSharesSchema.optional().parse(item.shares)) } }; }) } } });
      }
      const saved = await tx.activity.findUniqueOrThrow({ where: { id: created.id }, include: { organizer: true, members: { include: { person: true } } } });
      return { id: saved.id, title: saved.title, status: saved.status.toLowerCase(), organizer: contactView(saved.organizer, actor.id), members: saved.members.map(memberView) };
    });
    return c.json(activity, 201);
  } catch (error) {
    if (error instanceof AiMutationError) return c.json({ code: "VALIDATION_ERROR", message: error.message }, error.status);
    throw error;
  }
});

activityRoutes.patch("/:activityId", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  if (input.status !== undefined) return c.json({ code: "VALIDATION_ERROR", message: "Dùng chức năng Kết thúc hoạt động để chuyển sang quyết toán." }, 422);
  const activity = await prisma.activity.update({ where: { id: c.req.param("activityId"), organizerPersonId: actor.id }, data: { title: input.title !== undefined ? asString(input.title) : undefined, description: input.description !== undefined ? asString(input.description) || null : undefined, bankName: input.bankName !== undefined ? asString(input.bankName) || null : undefined, bankAccount: input.bankAccount !== undefined ? asString(input.bankAccount) || null : undefined, bankHolder: input.bankHolder !== undefined ? asString(input.bankHolder) || null : undefined }, include: { organizer: true, members: { include: { person: true } }, receipts: true } });
  return c.json({ id: activity.id, title: activity.title, status: activity.status.toLowerCase(), organizer: contactView(activity.organizer, actor.id), members: activity.members.map(memberView) });
});

activityRoutes.post("/:activityId/finish", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const id = z.uuid().safeParse(c.req.param("activityId"));
  if (!id.success) return notFound(c);
  const input = await readBody(c.req.raw);
  const expected = z.string().regex(/^[a-f0-9]{64}$/).optional().safeParse(input.expectedPreviewHash);
  if (!expected.success) return c.json({ message: "Bản duyệt quyết toán không hợp lệ." }, 422);
  const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const activity = await lockActivity(tx, id.data);
    if (activity?.organizerPersonId !== actor.id) return null;
    const summary = await activitySummary(id.data, actor.id, tx);
    if (!summary) return null;
    if (isActivityClosed(activity.status)) {
      if (await completeIfPaid(tx, id.data, summary)) return { status: "completed", paymentReady: false, canEditReceipts: false };
      return { status: activity.status.toLowerCase(), paymentReady: summary.paymentReady, canEditReceipts: summary.canEditReceipts };
    }
    if (expected.data && expected.data !== summary.previewHash) return "changed" as const;
    const status = summary.fullyPaid ? "COMPLETED" : "SETTLEMENT";
    await tx.activity.update({ where: { id: id.data }, data: { status, closedAt: new Date() } });
    return {
      status: status.toLowerCase(),
      paymentReady: status === "SETTLEMENT" && summary.receiptsReady,
      canEditReceipts: status === "SETTLEMENT" && !summary.receiptsReady,
    };
  });
  if (result === "changed") return c.json({ code: "SETTLEMENT_CHANGED", message: "Dữ liệu quyết toán đã thay đổi. Hãy xem và duyệt lại." }, 409);
  return result ? c.json(result) : notFound(c);
});

async function activityDetail(activityId: string, actorId?: string) {
  const activity = await prisma.activity.findUnique({
    where: { id: activityId, ...(actorId ? activityAccess(actorId) : {}) },
    include: { ...balanceRelations, organizer: true, receipts: { include: { ...balanceRelations.receipts.include, payer: true, evidence: true } } },
  });
  if (!activity) return null;
  if (activity.status === "SETTLEMENT" && await reconcilePaidActivity(calculateActivityBalance(activity))) {
    activity.status = "COMPLETED";
  }
  const isOrganizer = actorId === activity.organizerPersonId;
  return {
    id: activity.id, title: activity.title, description: activity.description, startsAt: activity.startsAt, status: activity.status.toLowerCase(),
    organizer: actorId ? contactView(activity.organizer, actorId) : personNameView(activity.organizer),
    bankName: activity.bankName, bankAccount: activity.bankAccount, bankHolder: activity.bankHolder,
    canManagePaymentAccount: isOrganizer || undefined,
    canSendZaloReminders: isOrganizer || undefined,
    zaloGroup: isOrganizer ? zaloGroupView(activity) : undefined,
    members: activity.members.map((member: any) => {
      const person = member.person;
      const canRemind = isOrganizer && member.status === "ACTIVE" && member.removedAt === null;
      return {
        ...memberView(member),
        phone: actorId ? person.phone : undefined,
        zaloLinked: canRemind ? Boolean(person.zaloChatId) : undefined,
        canLinkZalo: canRemind ? person.id === actorId || person.contactOwnerId === actorId || (!person.accountKey && !person.contactOwnerId) : undefined,
      };
    }),
    invoices: activity.receipts.map((receipt: any) => ({ ...receiptView(receipt, Boolean(actorId)), note: actorId ? receipt.note : undefined })),
    totalCost: activity.receipts.reduce((sum: number, receipt: any) => sum + receipt.amount, 0)
  };
}

activityRoutes.get("/:activityId", async (c) => {
  // The deployed share page uses the activity's random UUID for read-only access.
  const id = z.uuidv4().safeParse(c.req.param("activityId"));
  if (!id.success) return notFound(c);
  const workspace = c.req.query("view") === "workspace";
  const actor = await getActor(c.req.raw);
  c.header("Cache-Control", "no-store");
  if (workspace && !actor) return unauthorized(c);
  const privateDetail = actor ? await activityDetail(id.data, actor.id) : null;
  const detail = privateDetail ?? (workspace ? null : await activityDetail(id.data));
  return detail ? c.json(detail) : notFound(c);
});

activityRoutes.post("/:activityId/members", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const id = z.uuid().safeParse(c.req.param("activityId"));
  if (!id.success) return notFound(c);
  const activityId = id.data;
  const input = await readBody(c.req.raw);
  const personId = asString(input.personId);
  if (!personId) return c.json({ code: "VALIDATION_ERROR", message: "personId là bắt buộc." }, 422);
  if (!await prisma.activity.findUnique({ where: { id: activityId, organizerPersonId: actor.id }, select: { id: true } })) return notFound(c);
  if (!await prisma.person.findUnique({ where: { id: personId, ...workspacePeople(actor.id) }, select: { id: true } })) return notFound(c);
  const member = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const activity = await lockActivity(tx, activityId);
    if (!activity || isActivityClosed(activity.status)) return null;
    return tx.activityMember.upsert({ where: { activityId_personId: { activityId, personId } }, update: { status: "ACTIVE", removedAt: null }, create: { activityId, personId, role: "MEMBER" }, include: { person: true } });
  });
  return member ? c.json(memberView(member), 201)
    : c.json({ code: "ACTIVITY_CLOSED", message: "Hoạt động đã kết thúc và không thể thêm thành viên." }, 409);
});
