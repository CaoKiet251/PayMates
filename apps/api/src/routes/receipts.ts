import { Hono } from "hono";
import { z } from "zod";
import { Prisma } from "../generated/client.js";
import { activityAccess, asInt, asString, getActor, notFound, prisma, readBody, receiptView, unauthorized } from "./shared.js";

import { AiMutationError, runAiMutation } from "../lib/ai-mutation.js";

export const receiptRoutes = new Hono();

const activityPeople = { organizerPersonId: true, members: { where: { status: "ACTIVE", removedAt: null }, select: { personId: true } } } as const;

function includesParticipants(activity: any, personIds: string[], items: Array<Record<string, unknown>> = []) {
  const allowed = new Set([activity.organizerPersonId, ...activity.members.map((member: { personId: string }) => member.personId)]);
  return [...personIds, ...items.flatMap((item) => Array.isArray(item?.participantIds) ? item.participantIds : [])].every((id) => allowed.has(id));
}

receiptRoutes.get("/activities/:activityId/receipts", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activity = await prisma.activity.findUnique({
    where: { id: c.req.param("activityId"), ...activityAccess(actor.id) },
    select: { receipts: { include: { payer: true, participants: true, items: { include: { participants: true } } }, orderBy: { createdAt: "desc" } } }
  });
  return activity ? c.json({ items: activity.receipts.map(receiptView) }) : notFound(c);
});

receiptRoutes.post("/activities/:activityId/receipts", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const activity = await prisma.activity.findUnique({ where: { id: c.req.param("activityId"), ...activityAccess(actor.id) }, select: activityPeople });
  if (!activity) return notFound(c);
  const input = await readBody(c.req.raw); const participantIds = Array.isArray(input.participantIds) ? input.participantIds.map((id) => asString(id)).filter(Boolean) : [actor.id];
  const items = Array.isArray(input.items) ? input.items as Array<Record<string, unknown>> : [];
  const payerId = asString(input.payerId, actor.id);
  if (!includesParticipants(activity, [payerId, ...participantIds], items)) return c.json({ code: "VALIDATION_ERROR", message: "Người trả tiền và người tham gia phải thuộc hoạt động." }, 422);
  if (input.clientRequestId !== undefined && (
    !asString(input.title) || asString(input.title).length > 160 || !Number.isInteger(input.amount) || Number(input.amount) <= 0 ||
    Number(input.amount) > 2_147_483_647 || !asString(input.payerId) || participantIds.length === 0 ||
    new Set(participantIds).size !== participantIds.length
  )) return c.json({ code: "VALIDATION_ERROR", message: "Kiểm tra lại tên, số tiền, người trả và người tham gia." }, 422);
  try {
    const result = await runAiMutation(actor.id, `receipt:${c.req.param("activityId")}`, input, async (tx) => {
      const receipt = await tx.receipt.create({ data: { activityId: c.req.param("activityId"), payerId: asString(input.payerId, actor.id), code: asString(input.code, `INV-${Date.now()}`), title: asString(input.title, "Hóa đơn mới"), merchantName: asString(input.merchantName) || null, amount: asInt(input.amount), status: asString(input.status, "APPROVED").toUpperCase(), imageUrl: asString(input.imageUrl) || null, note: asString(input.note) || null, purchasedAt: input.purchasedAt ? new Date(asString(input.purchasedAt)) : null, participants: { create: participantIds.map((personId) => ({ personId })) }, items: { create: items.map((item) => ({ name: asString(item.name, "Món hàng"), amount: asInt(item.amount), participants: { create: (Array.isArray(item.participantIds) ? item.participantIds : participantIds).map((personId) => ({ personId: asString(personId) })) } })) } }, include: { payer: true, participants: true, items: { include: { participants: true } } } });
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
  const existing = await prisma.receipt.findUnique({ where, select: { activity: { select: activityPeople } } });
  if (!existing) return notFound(c);
  const input = await readBody(c.req.raw);
  const expectedUpdatedAt = z.iso.datetime({ offset: true }).optional().safeParse(input.expectedUpdatedAt);
  if (!expectedUpdatedAt.success) return c.json({ code: "VALIDATION_ERROR", message: "Phiên bản hóa đơn không hợp lệ." }, 422);
  const participantIds = Array.isArray(input.participantIds) ? input.participantIds.map((id) => asString(id)).filter(Boolean) : undefined;
  const items = Array.isArray(input.items) ? input.items as Array<Record<string, unknown>> : undefined;
  if (!includesParticipants(existing.activity, participantIds ?? [], items)) return c.json({ code: "VALIDATION_ERROR", message: "Người tham gia phải thuộc hoạt động." }, 422);
  const receipt = await prisma.receipt.update({ where: { ...where, updatedAt: expectedUpdatedAt.data }, data: {
    title: input.title !== undefined ? asString(input.title) : undefined,
    amount: input.amount !== undefined ? asInt(input.amount) : undefined,
    status: input.status !== undefined ? asString(input.status).toUpperCase() : undefined,
    note: input.note !== undefined ? asString(input.note) || null : undefined,
    participants: participantIds ? { deleteMany: {}, create: participantIds.map((personId) => ({ personId })) } : undefined,
    items: items ? { deleteMany: {}, create: items.map((item) => ({ name: asString(item.name, "Món hàng"), amount: asInt(item.amount), participants: { create: (Array.isArray(item.participantIds) ? item.participantIds : participantIds ?? []).map((personId) => ({ personId: asString(personId) })) } })) } : undefined,
  }, include: { payer: true, participants: true, items: { include: { participants: true } } } }).catch((error: unknown) => {
    if (expectedUpdatedAt.data && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return null;
    throw error;
  });
  if (!receipt) return c.json({ code: "RECEIPT_CHANGED", message: "Hóa đơn đã thay đổi. Hãy xem lại cách chia mới." }, 409);
  return c.json(receiptView(receipt));
});
