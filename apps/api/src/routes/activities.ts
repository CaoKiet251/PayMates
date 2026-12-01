import { Hono } from "hono";
import { asString, getActor, memberView, personView, prisma, readBody, receiptView, unauthorized } from "./shared.js";

export const activityRoutes = new Hono();

activityRoutes.get("/", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const activities = await prisma.activity.findMany({ where: { OR: [{ organizerPersonId: actor.id }, { members: { some: { personId: actor.id } } }] }, include: { organizer: true, members: { include: { person: true } }, receipts: true }, orderBy: { createdAt: "desc" } });
  return c.json({ items: activities.map((activity: any) => ({ id: activity.id, title: activity.title, description: activity.description, status: activity.status.toLowerCase(), startsAt: activity.startsAt, totalCost: activity.receipts.reduce((sum: number, receipt: any) => sum + receipt.amount, 0), organizer: personView(activity.organizer), totalMembers: activity.members.length, members: activity.members.map(memberView), invoiceCount: activity.receipts.length })), nextCursor: null });
});

activityRoutes.post("/", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const personIds = Array.isArray(input.personIds) ? input.personIds.map((id) => asString(id)).filter(Boolean) : [];
  const receipts = Array.isArray(input.receipts) ? input.receipts : [];
  const memberIds = Array.from(new Set([actor.id, ...personIds]));
  const people = await prisma.person.findMany({ where: { id: { in: memberIds } }, select: { id: true } });
  if (people.length !== memberIds.length) return c.json({ code: "VALIDATION_ERROR", message: "Một hoặc nhiều thành viên không tồn tại." }, 422);
  for (const receipt of receipts as any[]) {
    const payerId = asString(receipt?.payerId) || actor.id;
    const participantIds = Array.isArray(receipt?.participantIds) ? receipt.participantIds.map((id: unknown) => asString(id)).filter(Boolean) : memberIds;
    if (!memberIds.includes(payerId) || participantIds.some((id: string) => !memberIds.includes(id))) return c.json({ code: "VALIDATION_ERROR", message: "Payer và participant phải là thành viên của activity." }, 422);
    if (Number(receipt?.amount) <= 0 || !asString(receipt?.title)) return c.json({ code: "VALIDATION_ERROR", message: "Hóa đơn cần có tên và số tiền hợp lệ." }, 422);
  }
  const activity = await prisma.$transaction(async (tx: any) => {
    const created = await tx.activity.create({ data: { organizerPersonId: actor.id, savedGroupId: asString(input.groupId) || null, title: asString(input.title, "Hoạt động mới"), description: asString(input.description) || null, startsAt: input.startsAt ? new Date(asString(input.startsAt)) : null, status: "ACTIVE", bankName: asString(input.bankName) || null, bankAccount: asString(input.bankAccount) || null, bankHolder: asString(input.bankHolder) || null, members: { create: [{ personId: actor.id, role: "ORGANIZER" }, ...personIds.filter((id) => id !== actor.id).map((personId) => ({ personId, role: "MEMBER" }))] } } });
    for (const [index, receipt] of (receipts as any[]).entries()) {
      const participantIds = Array.isArray(receipt.participantIds) && receipt.participantIds.length > 0 ? receipt.participantIds : memberIds;
      const items = Array.isArray(receipt.items) ? receipt.items : [];
      await tx.receipt.create({ data: { activityId: created.id, payerId: asString(receipt.payerId) || actor.id, code: asString(receipt.code) || `HD #${index + 1}`, title: asString(receipt.title), merchantName: asString(receipt.merchantName) || null, amount: Math.round(Number(receipt.amount)), status: asString(receipt.status, "APPROVED").toUpperCase(), imageUrl: asString(receipt.imageUrl) || null, note: asString(receipt.note) || null, purchasedAt: receipt.purchasedAt ? new Date(asString(receipt.purchasedAt)) : null, participants: { create: participantIds.map((personId: string) => ({ personId })) }, items: { create: items.map((item: any) => { const itemParticipantIds = Array.isArray(item.participantIds) && item.participantIds.length > 0 ? item.participantIds : participantIds; return { name: asString(item.name, "Món chưa đặt tên"), amount: Math.round(Number(item.amount) || 0), participants: { create: itemParticipantIds.map((personId: string) => ({ personId })) } }; }) } } });
    }
    return tx.activity.findUnique({ where: { id: created.id }, include: { organizer: true, members: { include: { person: true } }, receipts: true } });
  });
  return c.json({ id: activity.id, title: activity.title, status: activity.status.toLowerCase(), organizer: personView(activity.organizer), members: activity.members.map(memberView) }, 201);
});

activityRoutes.patch("/:activityId", async (c) => {
  const input = await readBody(c.req.raw);
  const activity = await prisma.activity.update({ where: { id: c.req.param("activityId") }, data: { title: input.title !== undefined ? asString(input.title) : undefined, description: input.description !== undefined ? asString(input.description) || null : undefined, status: input.status !== undefined ? asString(input.status).toUpperCase() : undefined, bankName: input.bankName !== undefined ? asString(input.bankName) || null : undefined, bankAccount: input.bankAccount !== undefined ? asString(input.bankAccount) || null : undefined, bankHolder: input.bankHolder !== undefined ? asString(input.bankHolder) || null : undefined }, include: { organizer: true, members: { include: { person: true } }, receipts: true } });
  return c.json({ id: activity.id, title: activity.title, status: activity.status.toLowerCase(), organizer: personView(activity.organizer), members: activity.members.map(memberView) });
});

activityRoutes.get("/:activityId", async (c) => {
  const activity = await prisma.activity.findUnique({ where: { id: c.req.param("activityId") }, include: { organizer: true, members: { include: { person: true } }, receipts: { include: { payer: true, participants: true, items: { include: { participants: true } } } } } });
  if (!activity) return c.json({ code: "NOT_FOUND", message: "Không tìm thấy hoạt động." }, 404);
  return c.json({ id: activity.id, title: activity.title, description: activity.description, status: activity.status.toLowerCase(), organizer: personView(activity.organizer), bankName: activity.bankName, bankAccount: activity.bankAccount, bankHolder: activity.bankHolder, members: activity.members.map(memberView), invoices: activity.receipts.map(receiptView), totalCost: activity.receipts.reduce((sum: number, receipt: any) => sum + receipt.amount, 0) });
});

activityRoutes.post("/:activityId/members", async (c) => {
  const input = await readBody(c.req.raw); const personId = asString(input.personId); const activityId = c.req.param("activityId");
  if (!personId) return c.json({ code: "VALIDATION_ERROR", message: "personId là bắt buộc." }, 422);
  const member = await prisma.activityMember.upsert({ where: { activityId_personId: { activityId, personId } }, update: { status: "ACTIVE" }, create: { activityId, personId, role: "MEMBER" }, include: { person: true } });
  return c.json(memberView(member), 201);
});
