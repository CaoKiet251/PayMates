import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { Prisma } from "../generated/client.js";
import { activityAccess, asInt, asString, getActor, isActivityClosed, lockActivity, notFound, prisma, readBody, receiptView, unauthorized } from "./shared.js";

import { activitySummary, completeIfPaid, receiptAllocations } from "./settlements.js";
import { lockReceiptImage } from "./receipt-images.js";
import { fixedSharesSchema, matchesFixedShares, participantRows, validRequestedShares, vnd } from "../lib/receipt-shares.js";
import { AiMutationError, runAiMutation } from "../lib/ai-mutation.js";

export const receiptRoutes = new Hono();

const invalidShares = "Phần tiền từng người phải đúng danh sách chia và cộng đủ tổng tiền của hóa đơn hoặc món.";

const receiptRelations = { payer: true, participants: true, items: { include: { participants: true } }, evidence: true } as const;
const participantList = z.array(z.uuid()).min(1).refine((ids) => new Set(ids).size === ids.length);
const itemSchema = z.object({ name: z.string().trim().min(1).max(160), amount: vnd, participantIds: participantList, shares: fixedSharesSchema.optional() });
const itemAllocationsSchema = z.array(z.object({ itemId: z.uuid(), participantIds: participantList, shares: fixedSharesSchema.optional() })).min(1)
  .refine((items) => new Set(items.map(({ itemId }) => itemId)).size === items.length);
const activityPeople = { organizerPersonId: true, members: { where: { status: "ACTIVE", removedAt: null }, select: { personId: true } } } as const;

function includesParticipants(activity: any, personIds: string[], items: Array<Record<string, unknown>> = []) {
  const allowed = new Set([activity.organizerPersonId, ...activity.members.map((member: { personId: string }) => member.personId)]);
  return [...personIds, ...items.flatMap((item) => Array.isArray(item?.participantIds) ? item.participantIds : [])].every((id) => allowed.has(id));
}

function createItemData(item: Record<string, unknown>, defaultIds: string[]) {
  const ids = Array.isArray(item.participantIds) ? item.participantIds.map((id) => asString(id)) : defaultIds;
  return {
    name: asString(item.name, "Món hàng"), amount: asInt(item.amount),
    participants: { create: participantRows(ids, fixedSharesSchema.optional().parse(item.shares)) },
  };
}

receiptRoutes.get("/activities/:activityId/receipts", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activity = await prisma.activity.findUnique({
    where: { id: c.req.param("activityId"), ...activityAccess(actor.id) },
    select: { receipts: { include: receiptRelations, orderBy: { createdAt: "desc" } } }
  });
  return activity ? c.json({ items: activity.receipts.map((receipt: any) => receiptView(receipt)) }) : notFound(c);
});

receiptRoutes.post("/activities/:activityId/receipts", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const id = z.uuid().safeParse(c.req.param("activityId"));
  if (!id.success) return notFound(c);
  const activity = await prisma.activity.findUnique({ where: { id: id.data, ...activityAccess(actor.id) }, select: activityPeople });
  if (!activity) return notFound(c);
  const input = await readBody(c.req.raw); const participantIds = Array.isArray(input.participantIds) ? input.participantIds.map((id) => asString(id)).filter(Boolean) : [actor.id];
  const items = Array.isArray(input.items) ? input.items as Array<Record<string, unknown>> : [];
  const payerId = asString(input.payerId, actor.id);
  const uploadId = z.uuid().optional().safeParse(input.uploadId);
  const purchasedAt = z.iso.datetime({ offset: true }).nullish().safeParse(input.purchasedAt);
  if (!uploadId.success || (input.clientRequestId !== undefined && !purchasedAt.success) ||
      (input.shareImagePublicly !== undefined && typeof input.shareImagePublicly !== "boolean")) {
    return c.json({ message: "Thông tin ảnh hoặc ngày hóa đơn không hợp lệ." }, 422);
  }
  if (!validRequestedShares(input.amount, participantIds, input.shares, items)) return c.json({ message: invalidShares }, 422);
  if (input.clientRequestId !== undefined && items.length) {
    const parsed = z.array(itemSchema).safeParse(items);
    const ids = parsed.success ? new Set(parsed.data.flatMap((item) => item.participantIds)) : new Set();
    if (!parsed.success || parsed.data.reduce((sum, item) => sum + item.amount, 0) !== input.amount ||
        ids.size !== participantIds.length || participantIds.some((personId) => !ids.has(personId))) {
      return c.json({ message: "Tổng tiền hoặc danh sách chia theo món không hợp lệ." }, 422);
    }
  }
  if (input.clientRequestId !== undefined && (
    !asString(input.title) || asString(input.title).length > 160 || !Number.isInteger(input.amount) || Number(input.amount) <= 0 ||
    Number(input.amount) > 2_147_483_647 || !asString(input.payerId) || participantIds.length === 0 ||
    new Set(participantIds).size !== participantIds.length
  )) return c.json({ code: "VALIDATION_ERROR", message: "Kiểm tra lại tên, số tiền, người trả và người tham gia." }, 422);
  try {
    const result = await runAiMutation(actor.id, `receipt:${id.data}`, input, async (tx) => {
      const locked = await lockActivity(tx, id.data);
      if (!locked || isActivityClosed(locked.status)) {
        throw new AiMutationError(409, "Hoạt động đã kết thúc và không nhận thêm hóa đơn.");
      }
      const people = await tx.activity.findFirst({ where: { id: id.data, ...activityAccess(actor.id) }, select: activityPeople });
      if (!people || !includesParticipants(people, [payerId, ...participantIds], items)) {
        throw new AiMutationError(422, "Danh sách thành viên đã thay đổi.");
      }
      const image = uploadId.data ? await lockReceiptImage(tx, uploadId.data) : null;
      if (uploadId.data && (!image || !image.ready || image.actorId !== actor.id ||
          image.activityId !== id.data || image.receiptId || image.expiresAt <= new Date())) {
        throw new AiMutationError(409, "Ảnh đã được dùng, không hợp lệ hoặc đã hết hạn.");
      }
      const receipt = await tx.receipt.create({ data: {
        activityId: id.data, payerId, code: asString(input.code, `INV-${randomUUID().slice(0, 18)}`),
        title: asString(input.title, "Hóa đơn mới"), merchantName: asString(input.merchantName) || null,
        amount: asInt(input.amount), status: asString(input.status, "APPROVED").toUpperCase(),
        imageUrl: asString(input.imageUrl) || null, note: asString(input.note) || null,
        purchasedAt: input.purchasedAt ? new Date(asString(input.purchasedAt)) : null,
        participants: { create: participantRows(participantIds, fixedSharesSchema.optional().parse(input.shares)) },
        items: { create: items.map((item) => createItemData(item, participantIds)) },
      }, include: receiptRelations });
      if (image) receipt.evidence = await tx.receiptImage.update({
        where: { id: image.id }, data: { receiptId: receipt.id, shared: input.shareImagePublicly !== false },
      });
      return receiptView(receipt);
    });
    return c.json(result, 201);
  } catch (error) {
    if (error instanceof AiMutationError) return c.json({ code: "VALIDATION_ERROR", message: error.message }, error.status);
    throw error;
  }
});

receiptRoutes.patch("/receipts/:receiptId", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const where = {
    id: c.req.param("receiptId"),
    OR: [{ activity: { organizerPersonId: actor.id } }, { payerId: actor.id, activity: activityAccess(actor.id) }]
  };
  const existing = await prisma.receipt.findUnique({ where, select: { activityId: true, activity: { select: activityPeople } } });
  if (!existing) return notFound(c);
  const input = await readBody(c.req.raw);
  const expectedUpdatedAt = z.iso.datetime({ offset: true }).optional().safeParse(input.expectedUpdatedAt);
  if (!expectedUpdatedAt.success) return c.json({ code: "VALIDATION_ERROR", message: "Phiên bản hóa đơn không hợp lệ." }, 422);
  const participantIds = Array.isArray(input.participantIds) ? input.participantIds.map((id) => asString(id)).filter(Boolean) : undefined;
  const items = Array.isArray(input.items) ? input.items as Array<Record<string, unknown>> : undefined;
  if (!includesParticipants(existing.activity, participantIds ?? [], items)) return c.json({ code: "VALIDATION_ERROR", message: "Người tham gia phải thuộc hoạt động." }, 422);
  const payer = z.uuid().optional().safeParse(input.payerId);
  const allocations = itemAllocationsSchema.optional().safeParse(input.itemAllocations);
  const shares = fixedSharesSchema.optional().safeParse(input.shares);
  if (!shares.success) return c.json({ message: invalidShares }, 422);
  if (!payer.success || !allocations.success || (allocations.data && (items || participantIds || shares.data))) {
    return c.json({ message: "Thông tin người trả hoặc phần chia theo món không hợp lệ." }, 422);
  }
  try {
    const result = await runAiMutation(actor.id, `edit-receipt:${where.id}`, input, async (tx) => {
      const locked = await lockActivity(tx, existing.activityId);
      if (!locked || (isActivityClosed(locked.status) && !(await activitySummary(existing.activityId, actor.id, tx))?.canEditReceipts)) {
        throw new AiMutationError(409, "Hóa đơn đã chốt để quyết toán.");
      }
      const current = await tx.receipt.findFirst({ where, include: receiptRelations });
      const people = await tx.activity.findUniqueOrThrow({ where: { id: existing.activityId }, select: activityPeople });
      if (!current || (expectedUpdatedAt.data && current.updatedAt.getTime() !== new Date(expectedUpdatedAt.data).getTime())) {
        throw new AiMutationError(409, "Hóa đơn đã thay đổi. Hãy xem lại cách chia mới.");
      }
      if (payer.data && locked.organizerPersonId !== actor.id) {
        throw new AiMutationError(422, "Chỉ người tổ chức được đổi người trả.");
      }
      if (!includesParticipants(people, [...(participantIds ?? []), ...(payer.data ? [payer.data] : [])], [...(items ?? []), ...(allocations.data ?? [])])) {
        throw new AiMutationError(422, "Người trả và người chia phải thuộc hoạt động.");
      }
      let nextParticipants = participantIds;
      const currentIds = current.participants.map(({ personId }) => personId);
      const nextAmount = input.amount === undefined ? current.amount : asInt(input.amount);
      if (shares.data) nextParticipants ??= currentIds;
      if (!validRequestedShares(input.amount ?? current.amount, nextParticipants ?? currentIds, shares.data, items ?? [])) {
        throw new AiMutationError(422, invalidShares);
      }
      if (allocations.data) {
        const byItem = new Map(allocations.data.map((item) => [item.itemId, item]));
        if (allocations.data.some(({ itemId }) => !current.items.some(({ id }) => id === itemId))) {
          throw new AiMutationError(409, "Món đã thay đổi. Hãy xem lại hóa đơn.");
        }
        nextParticipants = [...new Set(current.items.flatMap((item) =>
          byItem.get(item.id)?.participantIds ?? (item.participants.length
            ? item.participants.map(({ personId }) => personId) : currentIds)))];
        for (const item of current.items) {
          const change = byItem.get(item.id);
          if (change?.shares && !matchesFixedShares(item.amount, change.participantIds, change.shares)) {
            throw new AiMutationError(422, invalidShares);
          }
          if (change || !item.participants.length) await tx.receiptItem.update({ where: { id: item.id }, data: {
            participants: { deleteMany: {}, create: participantRows(change?.participantIds ?? currentIds, change?.shares) },
          } });
        }
      }
      const updated = await tx.receipt.update({ where, data: {
        payerId: payer.data,
        title: input.title !== undefined ? asString(input.title) : undefined,
        amount: input.amount !== undefined ? nextAmount : undefined,
        status: input.status !== undefined ? asString(input.status).toUpperCase() : undefined,
        note: input.note !== undefined ? asString(input.note) || null : undefined,
        participants: nextParticipants ? { deleteMany: {}, create: participantRows(nextParticipants, shares.data) } : undefined,
        items: items ? { deleteMany: {}, create: items.map((item) =>
          createItemData(item, participantIds ?? (item.shares !== undefined ? currentIds : []))) } : undefined,
      }, include: receiptRelations });
      const allocation = receiptAllocations(updated);
      if (!allocation.consistent && (allocation.custom || (input.clientRequestId !== undefined && input.status === "APPROVED"))) {
        throw new AiMutationError(422, invalidShares);
      }
      if (locked.status === "SETTLEMENT") await completeIfPaid(tx, existing.activityId);
      return receiptView(updated);
    });
    return c.json(result);
  } catch (error) {
    if (error instanceof AiMutationError) return c.json({ code: error.message === "Hóa đơn đã chốt để quyết toán." ? "ACTIVITY_CLOSED" : error.status === 409 ? "RECEIPT_CHANGED" : "VALIDATION_ERROR", message: error.message }, error.status);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return notFound(c);
    throw error;
  }
});
