import { Hono } from "hono";
import { asInt, asString, getActor, memberView, prisma, readBody, unauthorized } from "./shared.js";

export const settlementRoutes = new Hono();

settlementRoutes.get("/activities/:activityId/summary", async (c) => {
  const activityId = c.req.param("activityId");
  const activity = await prisma.activity.findUnique({ where: { id: activityId }, include: { members: { include: { person: true } }, receipts: { include: { participants: true } }, settlements: true } });
  if (!activity) return c.json({ code: "NOT_FOUND", message: "Không tìm thấy hoạt động." }, 404);
  const paidBy = new Map<string, number>(); const owedBy = new Map<string, number>();
  for (const receipt of activity.receipts) {
    paidBy.set(receipt.payerId, (paidBy.get(receipt.payerId) ?? 0) + receipt.amount);
    const share = receipt.amount / Math.max(1, receipt.participants.length);
    for (const participant of receipt.participants) owedBy.set(participant.personId, (owedBy.get(participant.personId) ?? 0) + share);
  }
  const members = activity.members.map((member: any) => { const advancePaid = Math.round(paidBy.get(member.personId) ?? 0); const shouldPay = Math.round(owedBy.get(member.personId) ?? 0); const paidSettlement = activity.settlements.some((settlement: any) => settlement.debtorId === member.personId && settlement.status === "PAID"); return { ...memberView(member), advancePaid, shouldPay, netBalance: advancePaid - shouldPay, paidStatus: paidSettlement || advancePaid >= shouldPay ? "settled" : "unpaid" }; });
  return c.json({ activityId, totalCost: activity.receipts.reduce((sum: number, receipt: any) => sum + receipt.amount, 0), members, settlements: activity.settlements, settledCount: members.filter((member: any) => member.paidStatus === "settled").length });
});

settlementRoutes.post("/activities/:activityId/settlements/send", async (c) => {
  const input = await readBody(c.req.raw); const debtorId = asString(input.debtorId); const creditorId = asString(input.creditorId); const amount = asInt(input.amount);
  if (!debtorId || !creditorId || amount <= 0) return c.json({ code: "VALIDATION_ERROR", message: "debtorId, creditorId và amount là bắt buộc." }, 422);
  return c.json(await prisma.settlement.create({ data: { activityId: c.req.param("activityId"), debtorId, creditorId, amount, status: "PENDING" } }), 201);
});

settlementRoutes.post("/settlements/:settlementId/repayments", async (c) => c.json(await prisma.settlement.update({ where: { id: c.req.param("settlementId") }, data: { status: "PAID", paidAt: new Date() } })));
