import { Hono } from "hono";
import { activityAccess, asInt, asString, getActor, notFound, prisma, readBody, receiptView, unauthorized } from "./shared.js";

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
  const receipt = await prisma.receipt.create({ data: { activityId: c.req.param("activityId"), payerId: asString(input.payerId, actor.id), code: asString(input.code, `INV-${Date.now()}`), title: asString(input.title, "Hóa đơn mới"), merchantName: asString(input.merchantName) || null, amount: asInt(input.amount), status: asString(input.status, "APPROVED").toUpperCase(), imageUrl: asString(input.imageUrl) || null, note: asString(input.note) || null, purchasedAt: input.purchasedAt ? new Date(asString(input.purchasedAt)) : null, participants: { create: participantIds.map((personId) => ({ personId })) }, items: { create: items.map((item) => ({ name: asString(item.name, "Món hàng"), amount: asInt(item.amount), participants: { create: (Array.isArray(item.participantIds) ? item.participantIds : participantIds).map((personId) => ({ personId: asString(personId) })) } })) } }, include: { payer: true, participants: true, items: { include: { participants: true } } } });
  return c.json(receiptView(receipt), 201);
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
  const participantIds = Array.isArray(input.participantIds) ? input.participantIds.map((id) => asString(id)).filter(Boolean) : undefined;
  const items = Array.isArray(input.items) ? input.items as Array<Record<string, unknown>> : undefined;
  if (!includesParticipants(existing.activity, participantIds ?? [], items)) return c.json({ code: "VALIDATION_ERROR", message: "Người tham gia phải thuộc hoạt động." }, 422);
  const receipt = await prisma.receipt.update({ where, data: {
    title: input.title !== undefined ? asString(input.title) : undefined,
    amount: input.amount !== undefined ? asInt(input.amount) : undefined,
    status: input.status !== undefined ? asString(input.status).toUpperCase() : undefined,
    note: input.note !== undefined ? asString(input.note) || null : undefined,
    participants: participantIds ? { deleteMany: {}, create: participantIds.map((personId) => ({ personId })) } : undefined,
    items: items ? { deleteMany: {}, create: items.map((item) => ({ name: asString(item.name, "Món hàng"), amount: asInt(item.amount), participants: { create: (Array.isArray(item.participantIds) ? item.participantIds : participantIds ?? []).map((personId) => ({ personId: asString(personId) })) } })) } : undefined,
  }, include: { payer: true, participants: true, items: { include: { participants: true } } } });
  return c.json(receiptView(receipt));
});
