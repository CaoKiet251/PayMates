import { Hono } from "hono";
import { z } from "zod";
import type { Prisma } from "../generated/client.js";
import { prisma } from "../lib/prisma.js";
import { activityAccess, asInt, asString, getActor, hashToken, isActivityClosed, lockActivity, memberView, notFound, readBody, unauthorized } from "./shared.js";

import { allocateReceiptShares, hasFixedShares, validReceiptLine } from "../lib/receipt-shares.js";
import { AiMutationError, runAiMutation } from "../lib/ai-mutation.js";

export const settlementRoutes = new Hono();

type BalanceReceipt = Prisma.ReceiptGetPayload<{ include: { participants: true; items: { include: { participants: true } } } }>;

export function receiptAllocations(receipt: BalanceReceipt) {
  const fallback = { id: receipt.id, name: receipt.title, amount: receipt.amount, participants: receipt.participants };
  const items = receipt.items.length ? receipt.items.map((item) => ({
    id: item.id, name: item.name, amount: item.amount,
    participants: item.participants.length ? item.participants : receipt.participants,
  })) : [fallback];
  const wholeFixed = hasFixedShares(receipt.participants);
  const custom = wholeFixed || items.some(({ participants }) => hasFixedShares(participants));
  const consistent = receipt.amount > 0 && !(receipt.items.length && wholeFixed) &&
    items.every((line) => validReceiptLine(line.amount, line.participants)) &&
    items.reduce((sum, line) => sum + line.amount, 0) === receipt.amount;
  return { consistent, custom, lines: consistent ? items : custom ? [] : [fallback] };
}

export async function activitySummary(activityId: string, actorId?: string, db: Prisma.TransactionClient = prisma, memberId?: string) {
  const activity = await db.activity.findUnique({
    where: { id: activityId, AND: actorId ? activityAccess(actorId) : undefined },
    include: balanceRelations,
  });
  return activity ? calculateActivityBalance(activity, actorId, memberId) : null;
}

export const balanceRelations = { members: { include: { person: true } }, receipts: { include: { participants: true, items: { include: { participants: true } } } }, settlements: true } satisfies Prisma.ActivityInclude;

export function calculateActivityBalance(activity: Prisma.ActivityGetPayload<{ include: typeof balanceRelations }>, actorId?: string, memberId?: string) {
  const breakdown: Array<{ receiptId: string; receiptCode: string; itemId: string; name: string; totalAmount: number; participantCount: number; share: number }> = [];
  const paidBy = new Map<string, number>();
  const owedBy = new Map<string, number>();
  const repaidBy = new Map<string, number>();
  let receiptsReady = true;
  for (const receipt of activity.receipts) {
    paidBy.set(receipt.payerId, (paidBy.get(receipt.payerId) ?? 0) + receipt.amount);
    const { consistent, lines } = receiptAllocations(receipt);
    receiptsReady &&= receipt.status === "APPROVED" && consistent;
    for (const line of lines) {
      for (const part of allocateReceiptShares(line.amount, line.participants)) {
        owedBy.set(part.personId, (owedBy.get(part.personId) ?? 0) + part.amount);
        if (part.personId === memberId) breakdown.push({
          receiptId: receipt.id, receiptCode: receipt.code, itemId: line.id, name: line.name,
          totalAmount: line.amount, participantCount: line.participants.length, share: part.amount,
        });
      }
    }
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
  const fullyPaid = receiptsReady && members.every((member) => member.amountDue === 0);
  const paymentReady = activity.status === "SETTLEMENT" && receiptsReady && !fullyPaid;
  const previewHash = hashToken(JSON.stringify([
    activity.receipts.map(({ id, updatedAt }) => id + updatedAt.toISOString()).sort(),
    members.map(({ id, amountDue, status }) => `${id}:${amountDue}:${status}`).sort(),
  ]));
  const canEditReceipts = !isActivityClosed(activity.status) || (activity.status === "SETTLEMENT" && !receiptsReady);
  return { activityId: activity.id, status: activity.status, previewHash, totalCost: activity.receipts.reduce((sum, receipt) => sum + receipt.amount, 0), receiptsReady, fullyPaid, paymentReady, canEditReceipts, members,
    breakdown: memberId ? breakdown : undefined, settlements: actorId ? activity.settlements : [], settledCount: members.filter((member) => member.paidStatus === "settled").length };
}

export async function completeIfPaid(db: Prisma.TransactionClient, activityId: string, currentSummary?: Awaited<ReturnType<typeof activitySummary>>) {
  const summary = currentSummary ?? await activitySummary(activityId, undefined, db);
  if (summary?.status !== "SETTLEMENT" || !summary.fullyPaid) return false;
  await db.activity.updateMany({ where: { id: activityId, status: "SETTLEMENT" }, data: { status: "COMPLETED" } });
  return true;
}

export async function reconcilePaidActivity(summary: NonNullable<Awaited<ReturnType<typeof activitySummary>>>) {
  if (summary.status !== "SETTLEMENT" || !summary.fullyPaid) return false;
  return prisma.$transaction(async (tx) => {
    const activity = await lockActivity(tx, summary.activityId);
    if (activity?.status === "COMPLETED") return true;
    return completeIfPaid(tx, summary.activityId);
  });
}

export function settlementNotReady(c: Parameters<typeof notFound>[0]) {
  return c.json({ code: "SETTLEMENT_NOT_READY", message: "Cần kết thúc hoạt động và duyệt hóa đơn trước khi quyết toán." }, 409);
}

settlementRoutes.get("/activities/:activityId/summary", async (c) => {
  const id = z.uuidv4().safeParse(c.req.param("activityId"));
  if (!id.success) return notFound(c);
  const workspace = c.req.query("view") === "workspace";
  const actor = await getActor(c.req.raw);
  c.header("Cache-Control", "no-store");
  if (workspace && !actor) return unauthorized(c);
  const memberId = z.uuid().optional().safeParse(c.req.query("memberId"));
  if (!memberId.success) return notFound(c);
  const privateSummary = actor ? await activitySummary(id.data, actor.id, prisma, memberId.data) : null;
  const summary = privateSummary ?? (workspace ? null : await activitySummary(id.data, undefined, prisma, memberId.data));
  if (!summary || (memberId.data && !summary.members.some(({ id }) => id === memberId.data))) return notFound(c);
  if (await reconcilePaidActivity(summary)) return c.json({ ...summary, status: "COMPLETED" });
  return c.json(summary);
});

settlementRoutes.post("/activities/:activityId/settlements/send", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activityId = z.uuid().safeParse(c.req.param("activityId"));
  if (!activityId.success) return notFound(c);
  const input = await readBody(c.req.raw); const debtorId = asString(input.debtorId); const creditorId = asString(input.creditorId); const amount = asInt(input.amount);
  if (!debtorId || !creditorId || amount <= 0) return c.json({ code: "VALIDATION_ERROR", message: "debtorId, creditorId và amount là bắt buộc." }, 422);
  const result = await prisma.$transaction(async (tx) => {
    const activity = await lockActivity(tx, activityId.data);
    if (activity?.organizerPersonId !== actor.id) return "not-found";
    const summary = await activitySummary(activityId.data, actor.id, tx);
    if (!summary?.paymentReady) return "not-ready";
    const people = new Set([actor.id, ...summary.members.filter((member) => member.status === "active").map((member) => member.id)]);
    if (!people.has(debtorId) || !people.has(creditorId)) return "invalid-member";
    return tx.settlement.create({ data: { activityId: activityId.data, debtorId, creditorId, amount, status: "PENDING" } });
  });
  if (result === "not-found") return notFound(c);
  if (result === "not-ready") return settlementNotReady(c);
  if (result === "invalid-member") return c.json({ code: "VALIDATION_ERROR", message: "Người thanh toán phải thuộc hoạt động." }, 422);
  return c.json(result, 201);
});

class BalanceChanged extends Error {
  constructor(readonly amountDue: number) { super("Balance changed"); }
}

settlementRoutes.post("/activities/:activityId/settlements/mark-paid", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activityId = z.uuid().safeParse(c.req.param("activityId"));
  const input = await readBody(c.req.raw);
  const memberId = z.uuid().safeParse(input.memberId);
  const expected = z.number().int().positive().optional().safeParse(input.expectedAmountDue);
  if (!activityId.success || !memberId.success || !expected.success) {
    return c.json({ code: "VALIDATION_ERROR", message: "Hoạt động, thành viên hoặc số tiền không hợp lệ." }, 422);
  }

  try {
    const result = await runAiMutation(actor.id, `mark-paid:${activityId.data}`, input, async (tx) => {
      const activity = await lockActivity(tx, activityId.data);
      if (activity?.organizerPersonId !== actor.id) return { status: "not-found", amount: 0 };
      const summary = await activitySummary(activityId.data, actor.id, tx);
      const member = summary?.members.find((item) => item.id === memberId.data && item.status === "active");
      if (!member) return { status: "not-found", amount: 0 };
      if (expected.data !== undefined && member.amountDue !== expected.data) {
        throw new BalanceChanged(member.amountDue);
      }
      if (member.amountDue === 0 && (activity.status === "COMPLETED" || await completeIfPaid(tx, activityId.data, summary))) {
        return { status: "paid", amount: 0 };
      }
      if (!summary?.paymentReady) return { status: "not-ready", amount: 0 };
      if (member.amountDue === 0) return { status: "paid", amount: 0 };
      const pending = summary.settlements.find((item) => item.debtorId === memberId.data && item.creditorId === actor.id &&
        item.amount === member.amountDue && item.status === "PENDING");
      const paidAt = new Date();
      if (pending) await tx.settlement.update({ where: { id: pending.id }, data: { status: "PAID", paidAt } });
      else await tx.settlement.create({ data: { activityId: activityId.data, debtorId: memberId.data, creditorId: actor.id,
        amount: member.amountDue, status: "PAID", paidAt } });
      await completeIfPaid(tx, activityId.data);
      return { status: "paid", amount: member.amountDue };
    });
    if (result.status === "not-found") return notFound(c);
    if (result.status === "not-ready") return settlementNotReady(c);
    return c.json({ ok: true, amount: result.amount });
  } catch (error) {
    if (error instanceof BalanceChanged) return c.json({ code: "BALANCE_CHANGED", amountDue: error.amountDue, message: "Số tiền đã thay đổi. Hãy kiểm tra và duyệt lại." }, 409);
    if (error instanceof AiMutationError) return c.json({ message: error.message }, error.status);
    throw error;
  }
});

settlementRoutes.post("/settlements/:settlementId/repayments", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const where = { id: c.req.param("settlementId"), OR: [{ activity: { organizerPersonId: actor.id } }, { creditorId: actor.id, activity: activityAccess(actor.id) }] };
  const result = await prisma.$transaction(async (tx) => {
    const settlement = await tx.settlement.findUnique({ where });
    if (!settlement) return null;
    await lockActivity(tx, settlement.activityId);
    const current = await tx.settlement.findUniqueOrThrow({ where });
    if (current.status === "PAID") {
      await completeIfPaid(tx, current.activityId);
      return current;
    }
    const summary = await activitySummary(current.activityId, actor.id, tx);
    if (!summary?.paymentReady) return "not-ready";
    const paid = await tx.settlement.update({ where, data: { status: "PAID", paidAt: new Date() } });
    await completeIfPaid(tx, paid.activityId);
    return paid;
  });
  if (result === "not-ready") return settlementNotReady(c);
  return result ? c.json(result) : notFound(c);
});
