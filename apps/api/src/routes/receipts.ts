import { Hono } from "hono";
import { asInt, asString, getActor, prisma, readBody, receiptView, unauthorized } from "./shared.js";

export const receiptRoutes = new Hono();

receiptRoutes.get("/activities/:activityId/receipts", async (c) => {
  const receipts = await prisma.receipt.findMany({ where: { activityId: c.req.param("activityId") }, include: { payer: true, participants: true, items: { include: { participants: true } } }, orderBy: { createdAt: "desc" } });
  return c.json({ items: receipts.map(receiptView) });
});

receiptRoutes.post("/activities/:activityId/receipts", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw); const participantIds = Array.isArray(input.participantIds) ? input.participantIds.map((id) => asString(id)).filter(Boolean) : [actor.id];
  const items = Array.isArray(input.items) ? input.items as Array<Record<string, unknown>> : [];
  const receipt = await prisma.receipt.create({ data: { activityId: c.req.param("activityId"), payerId: asString(input.payerId, actor.id), code: asString(input.code, `INV-${Date.now()}`), title: asString(input.title, "Hóa đơn mới"), merchantName: asString(input.merchantName) || null, amount: asInt(input.amount), status: asString(input.status, "APPROVED").toUpperCase(), imageUrl: asString(input.imageUrl) || null, note: asString(input.note) || null, purchasedAt: input.purchasedAt ? new Date(asString(input.purchasedAt)) : null, participants: { create: participantIds.map((personId) => ({ personId })) }, items: { create: items.map((item) => ({ name: asString(item.name, "Món hàng"), amount: asInt(item.amount), participants: { create: (Array.isArray(item.participantIds) ? item.participantIds : participantIds).map((personId) => ({ personId: asString(personId) })) } })) } }, include: { payer: true, participants: true, items: { include: { participants: true } } } });
  return c.json(receiptView(receipt), 201);
});

receiptRoutes.patch("/receipts/:receiptId", async (c) => {
  const input = await readBody(c.req.raw);
  const participantIds = Array.isArray(input.participantIds) ? input.participantIds.map((id) => asString(id)).filter(Boolean) : undefined;
  const items = Array.isArray(input.items) ? input.items as Array<Record<string, unknown>> : undefined;
  const receipt = await prisma.receipt.update({ where: { id: c.req.param("receiptId") }, data: {
    title: input.title !== undefined ? asString(input.title) : undefined,
    amount: input.amount !== undefined ? asInt(input.amount) : undefined,
    status: input.status !== undefined ? asString(input.status).toUpperCase() : undefined,
    note: input.note !== undefined ? asString(input.note) || null : undefined,
    participants: participantIds ? { deleteMany: {}, create: participantIds.map((personId) => ({ personId })) } : undefined,
    items: items ? { deleteMany: {}, create: items.map((item) => ({ name: asString(item.name, "Món hàng"), amount: asInt(item.amount), participants: { create: (Array.isArray(item.participantIds) ? item.participantIds : participantIds ?? []).map((personId) => ({ personId: asString(personId) })) } })) } : undefined,
  }, include: { payer: true, participants: true, items: { include: { participants: true } } } });
  return c.json(receiptView(receipt));
});
