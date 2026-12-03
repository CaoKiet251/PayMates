import { Hono } from "hono";
import { z } from "zod";
import type { Prisma } from "../generated/client.js";
import { prisma } from "../lib/prisma.js";
import { activityAccess, asInt, asString, getActor, memberView, notFound, readBody, unauthorized } from "./shared.js";

export const settlementRoutes = new Hono();

function allocateVnd(owed: Map<string, number>, amount: number, participants: { personId: string }[]) {
  if (participants.length === 0) return;
  const ids = participants.map(({ personId }) => personId).sort();
  const share = Math.floor(amount / ids.length);
  const remainder = amount - share * ids.length;
  ids.forEach((id, index) => owed.set(id, (owed.get(id) ?? 0) + share + (index < remainder ? 1 : 0)));
}

async function activitySummary(activityId: string, actorId?: string, db: Prisma.TransactionClient = prisma) {
  const activity = await db.activity.findUnique({
    where: { id: activityId, AND: actorId ? activityAccess(actorId) : undefined },
    include: balanceRelations,
  });
  return activity ? calculateActivityBalance(activity, actorId) : null;
}

export const balanceRelations = { members: { include: { person: true } }, receipts: { include: { participants: true, items: { include: { participants: true } } } }, settlements: true } satisfies Prisma.ActivityInclude;

export function calculateActivityBalance(activity: Prisma.ActivityGetPayload<{ include: typeof balanceRelations }>, actorId?: string) {
  const paidBy = new Map<string, number>();
  const owedBy = new Map<string, number>();
  const repaidBy = new Map<string, number>();
  let paymentReady = activity.receipts.length > 0;
  for (const receipt of activity.receipts) {
    paidBy.set(receipt.payerId, (paidBy.get(receipt.payerId) ?? 0) + receipt.amount);
    const lines = receipt.items.length ? receipt.items.map((item) => ({
      amount: item.amount,
      participants: item.participants.length ? item.participants : receipt.participants,
    })) : [receipt];
    const consistent = receipt.amount > 0 && lines.every((line) => line.amount >= 0 && line.participants.length > 0) &&
      lines.reduce((sum, line) => sum + line.amount, 0) === receipt.amount;
    paymentReady &&= receipt.status === "APPROVED" && consistent;
    for (const line of consistent ? lines : [receipt]) allocateVnd(owedBy, line.amount, line.participants);
  }
  for (const settlement of activity.settlements) {
    if (settlement.status === "PAID") repaidBy.set(settlement.debtorId, (repaidBy.get(settlement.debtorId) ?? 0) + settlement.amount);
  }
  const members = activity.members.map((member) => {
    const advancePaid = paidBy.get(member.personId) ?? 0;
    const shouldPay = owedBy.get(member.personId) ?? 0;
    const netBalance = advancePaid - shouldPay;
    const amountPaid = repaidBy.get(member.personId) ?? 0;
    const amountDue = member.status === "ACTIVE" && !member.removedAt
      ? Math.max(0, -netBalance - amountPaid) : 0;
    return { ...memberView(member), phone: actorId ? member.person.phone : undefined, advancePaid, shouldPay, netBalance, amountPaid, amountDue,
      paidStatus: amountDue > 0 ? "unpaid" : "settled" };
  });
  return { activityId: activity.id, totalCost: activity.receipts.reduce((sum, receipt) => sum + receipt.amount, 0), paymentReady, members,
    settlements: actorId ? activity.settlements : [], settledCount: members.filter((member) => member.paidStatus === "settled").length };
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

settlementRoutes.post("/activities/:activityId/settlements/mark-paid", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activityId = z.uuid().safeParse(c.req.param("activityId"));
  const memberId = z.uuid().safeParse((await readBody(c.req.raw)).memberId);
  if (!activityId.success || !memberId.success) return c.json({ code: "VALIDATION_ERROR", message: "Hoạt động hoặc thành viên không hợp lệ." }, 422);

  const result = await prisma.$transaction(async (tx) => {
    const owned = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM activity WHERE id = ${activityId.data}::uuid AND organizer_person_id = ${actor.id}::uuid FOR NO KEY UPDATE
    `;
    if (!owned.length) return "not-found";
    const summary = await activitySummary(activityId.data, actor.id, tx);
    const member = summary?.members.find((item) => item.id === memberId.data && item.status === "active");
    if (!member) return "not-found";
    if (member.amountDue === 0) return "paid";
    if (!summary?.paymentReady) return "not-ready";
    const pending = summary.settlements.find((item) => item.debtorId === memberId.data && item.creditorId === actor.id &&
      item.amount === member.amountDue && item.status === "PENDING");
    const paidAt = new Date();
    if (pending) await tx.settlement.update({ where: { id: pending.id }, data: { status: "PAID", paidAt } });
    else await tx.settlement.create({ data: { activityId: activityId.data, debtorId: memberId.data, creditorId: actor.id,
      amount: member.amountDue, status: "PAID", paidAt } });
    return "paid";
  });
  if (result === "not-found") return notFound(c);
  if (result === "not-ready") return c.json({ code: "SETTLEMENT_NOT_READY", message: "Cần kiểm tra và duyệt các hóa đơn trước khi xác nhận đã thu." }, 409);
  return c.json({ ok: true });
});

settlementRoutes.post("/settlements/:settlementId/repayments", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const where = { id: c.req.param("settlementId"), OR: [{ activity: { organizerPersonId: actor.id } }, { creditorId: actor.id, activity: activityAccess(actor.id) }] };
  await prisma.settlement.updateMany({ where: { ...where, status: { not: "PAID" } }, data: { status: "PAID", paidAt: new Date() } });
  const settlement = await prisma.settlement.findUnique({ where });
  return settlement ? c.json(settlement) : notFound(c);
});
