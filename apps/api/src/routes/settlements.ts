import { Hono } from "hono";
import { z } from "zod";
import { activityAccess, asInt, asString, getActor, memberView, notFound, prisma, readBody, unauthorized } from "./shared.js";

export const settlementRoutes = new Hono();

async function activitySummary(activityId: string, actorId?: string) {
  const activity = await prisma.activity.findUnique({ where: { id: activityId, ...(actorId ? activityAccess(actorId) : {}) }, include: { members: { include: { person: true } }, receipts: { include: { participants: true } }, settlements: true } });
  if (!activity) return null;
  const paidBy = new Map<string, number>(); const owedBy = new Map<string, number>();
  for (const receipt of activity.receipts) {
    paidBy.set(receipt.payerId, (paidBy.get(receipt.payerId) ?? 0) + receipt.amount);
    const share = receipt.amount / Math.max(1, receipt.participants.length);
    for (const participant of receipt.participants) owedBy.set(participant.personId, (owedBy.get(participant.personId) ?? 0) + share);
  }
  const members = activity.members.map((member: any) => { const advancePaid = Math.round(paidBy.get(member.personId) ?? 0); const shouldPay = Math.round(owedBy.get(member.personId) ?? 0); const paidSettlement = activity.settlements.some((settlement: any) => settlement.debtorId === member.personId && settlement.status === "PAID"); return { ...memberView(member), phone: actorId ? member.person.phone : undefined, advancePaid, shouldPay, netBalance: advancePaid - shouldPay, paidStatus: paidSettlement || advancePaid >= shouldPay ? "settled" : "unpaid" }; });
  return { activityId, totalCost: activity.receipts.reduce((sum: number, receipt: any) => sum + receipt.amount, 0), members, settlements: actorId ? activity.settlements : [], settledCount: members.filter((member: any) => member.paidStatus === "settled").length };
}

settlementRoutes.get("/activities/:activityId/summary", async (c) => {
  const id = z.uuidv4().safeParse(c.req.param("activityId"));
  if (!id.success) return notFound(c);
  const actor = await getActor(c.req.raw);
  c.header("Cache-Control", "no-store");
  const privateSummary = actor ? await activitySummary(id.data, actor.id) : null;
  const summary = privateSummary ?? await activitySummary(id.data);
  return summary ? c.json(summary) : notFound(c);
});

settlementRoutes.post("/activities/:activityId/settlements/send", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activityId = c.req.param("activityId");
  const activity = await prisma.activity.findUnique({ where: { id: activityId, organizerPersonId: actor.id }, select: { members: { where: { status: "ACTIVE", removedAt: null }, select: { personId: true } } } });
  if (!activity) return notFound(c);
  const input = await readBody(c.req.raw); const debtorId = asString(input.debtorId); const creditorId = asString(input.creditorId); const amount = asInt(input.amount);
  if (!debtorId || !creditorId || amount <= 0) return c.json({ code: "VALIDATION_ERROR", message: "debtorId, creditorId và amount là bắt buộc." }, 422);
  const people = new Set([actor.id, ...activity.members.map((member: { personId: string }) => member.personId)]);
  if (!people.has(debtorId) || !people.has(creditorId)) return c.json({ code: "VALIDATION_ERROR", message: "Người thanh toán phải thuộc hoạt động." }, 422);
  return c.json(await prisma.settlement.create({ data: { activityId, debtorId, creditorId, amount, status: "PENDING" } }), 201);
});

settlementRoutes.post("/settlements/:settlementId/repayments", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const where = { id: c.req.param("settlementId"), OR: [{ activity: { organizerPersonId: actor.id } }, { creditorId: actor.id, activity: activityAccess(actor.id) }] };
  await prisma.settlement.updateMany({ where: { ...where, status: { not: "PAID" } }, data: { status: "PAID", paidAt: new Date() } });
  const settlement = await prisma.settlement.findUnique({ where });
  return settlement ? c.json(settlement) : notFound(c);
});
