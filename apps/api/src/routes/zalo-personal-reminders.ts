import { randomUUID } from "node:crypto";
import { SendMessageBatchCommand } from "@aws-sdk/client-sqs";
import { Hono } from "hono";
import { z } from "zod";
import { env } from "../config/env.js";
import { Prisma } from "../generated/client.js";
import { sendZaloMessage, sendZaloPhoto, ZaloBotError } from "../integrations/zalo.js";
import { jobsQueue, jobsQueueUrl } from "../lib/jobs-queue.js";
import { memberPaymentQr, storePaymentQr } from "../lib/payment-qr.js";
import { prisma } from "../lib/prisma.js";
import { activitySummary, settlementNotReady } from "./settlements.js";
import { getActor, hashToken, lockActivity, notFound, readBody, unauthorized } from "./shared.js";

const batchType = "ZALO_PERSONAL_BATCH";
const deliveryType = "ZALO_PERSONAL_DELIVERY";
const selection = z.object({
  memberId: z.uuid().optional(), text: z.string().trim().min(1).max(2000).optional(), includeQr: z.boolean().optional(),
});
const confirmedSelection = selection.extend({ requestId: z.uuid(), previewHash: z.string().regex(/^[0-9a-f]{64}$/) });
const deliverySchema = z.object({
  memberId: z.uuid(), name: z.string(), amount: z.number(), targetHash: z.string(), text: z.string(),
  status: z.enum(["queued", "sending", "sent", "failed", "unconfirmed", "skipped"]),
  qrHash: z.string().optional(), startedAt: z.number().optional(), message: z.string().optional(), messageId: z.string().optional(),
});
const batchSchema = z.object({ previewHash: z.string(), selectionHash: z.string(), deliveries: z.array(z.uuid()) });
type Delivery = z.infer<typeof deliverySchema>;
const vnd = new Intl.NumberFormat("vi-VN");
export const zaloPersonalReminderRoutes = new Hono();
const path = "/activities/:activityId/personal-reminders";
const unknownDelivery = "Zalo chưa xác nhận đã gửi. Hãy kiểm tra cuộc trò chuyện.";
const selectionHash = ({ memberId, text, includeQr }: z.infer<typeof selection>) =>
  hashToken(JSON.stringify(includeQr ? [memberId ?? null, text ?? null, true] : [memberId ?? null, text ?? null]));
const qrHash = (payload: string, bankHolder: string | null) => hashToken(JSON.stringify([payload, bankHolder]));
const qrNotReady = (c: Parameters<typeof notFound>[0]) =>
  c.json({ code: "QR_NOT_READY", message: "Cần tài khoản nhận tiền hợp lệ để gửi VietQR." }, 409);

async function preview(activityId: string, actorId: string, input: z.infer<typeof selection>, db: Prisma.TransactionClient) {
  const activity = await db.activity.findFirst({ where: { id: activityId, organizerPersonId: actorId }, select: {
    title: true, bankName: true, bankAccount: true, bankHolder: true, members: { where: { status: "ACTIVE", removedAt: null }, select: { person: { select: { id: true, displayName: true, zaloChatId: true } } } },
  } });
  if (!activity) return "not-found" as const;
  const summary = await activitySummary(activityId, actorId, db);
  if (!summary?.paymentReady) return "not-ready" as const;
  if (input.includeQr && !memberPaymentQr(activityId, actorId, 1, activity)) return "qr-not-ready" as const;
  const people = new Map(activity.members.map(({ person }) => [person.id, person]));
  const recipients = summary.members.filter((member) => member.amountDue > 0 && people.has(member.id) &&
    (!input.memberId || input.memberId === member.id)).sort((a, b) => a.id.localeCompare(b.id)).map((member) => {
    const person = people.get(member.id)!;
    const url = new URL(`/p/${activityId}`, env.API_WEB_ORIGIN || "http://localhost:3000");
    url.searchParams.set("payer", member.id);
    const defaultText = `PayMates · ${activity.title}\n${person.displayName} còn phải trả ${vnd.format(member.amountDue)} ₫. Xem chi tiết tại ${url.href}`;
    const text = input.includeQr && input.text ? `${input.text}\nXem chi tiết tại ${url.href}` : input.text || defaultText;
    const payment = input.includeQr ? memberPaymentQr(activityId, member.id, member.amountDue, activity) : null;
    return { memberId: member.id, name: person.displayName, amount: member.amountDue, text,
      linked: Boolean(person.zaloChatId), targetHash: person.zaloChatId ? hashToken(person.zaloChatId) : "",
      ...(payment ? { qrPayload: payment, bankHolder: activity.bankHolder, qrHash: qrHash(payment, activity.bankHolder) } : {}),
    };
  });
  if (input.includeQr && recipients.some((recipient) => !recipient.qrPayload || recipient.text.length > 2000)) {
    return "qr-invalid" as const;
  }
  return { recipients, previewHash: hashToken(JSON.stringify(recipients)) };
}

async function deliveryRows(ids: string[], db: Prisma.TransactionClient = prisma) {
  if (!ids.length) return [];
  const events = await db.activityEvent.findMany({ where: { id: { in: ids }, type: deliveryType } });
  const byId = new Map(events.map(({ id, payload }) => [id, deliverySchema.parse(payload)]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [{ id, ...row }] : [];
  });
}

async function view(ids: string[]) {
  return (await deliveryRows(ids)).map(({ memberId, name, status, startedAt, message }) =>
    status === "sending" && startedAt && Date.now() - startedAt >= 60_000
      ? { memberId, name, status: "unconfirmed" as const, message: unknownDelivery }
      : { memberId, name, status, message });
}

class ReminderQueueError extends Error {}

async function enqueue(activityId: string, ids: string[]) {
  if (!jobsQueueUrl || !ids.length) return;
  const abortSignal = AbortSignal.timeout(4000);
  try {
    for (let index = 0; index < ids.length; index += 10) {
      const result = await jobsQueue.send(new SendMessageBatchCommand({
        QueueUrl: jobsQueueUrl, Entries: ids.slice(index, index + 10).map((id) => ({ Id: id, MessageBody: `${id}:${activityId}` })),
      }), { abortSignal });
      if (result.Failed?.length) throw new Error("Some Zalo reminder jobs were not queued");
    }
  } catch (cause) {
    throw new ReminderQueueError("Could not queue Zalo reminders", { cause });
  }
}

zaloPersonalReminderRoutes.post(path + "/preview", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activity = z.uuid().safeParse(c.req.param("activityId"));
  const input = selection.safeParse(await readBody(c.req.raw));
  if (!activity.success || !input.success) return c.json({ message: "Thông tin lời nhắc không hợp lệ." }, 422);
  const result = await preview(activity.data, actor.id, input.data, prisma);
  if (result === "not-found") return notFound(c);
  if (result === "not-ready") return settlementNotReady(c);
  if (result === "qr-not-ready") return qrNotReady(c);
  if (result === "qr-invalid") return c.json({ message: "Kiểm tra số tiền và độ dài lời nhắc để gửi VietQR." }, 422);
  c.header("Cache-Control", "no-store");
  return c.json({ previewHash: result.previewHash, recipients: result.recipients.map(({ targetHash, qrHash, ...recipient }) => recipient) });
});

zaloPersonalReminderRoutes.post(path, async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activity = z.uuid().safeParse(c.req.param("activityId"));
  const parsed = confirmedSelection.safeParse(await readBody(c.req.raw));
  if (!activity.success || !parsed.success) return c.json({ message: "Bản duyệt lời nhắc không hợp lệ." }, 422);
  const input = parsed.data;
  const result = await prisma.$transaction(async (tx) => {
    if ((await lockActivity(tx, activity.data))?.organizerPersonId !== actor.id) return "not-found" as const;
    const existing = await tx.activityEvent.findUnique({ where: { id: input.requestId } });
    if (existing) {
      const batch = batchSchema.safeParse(existing.payload);
      if (existing.type !== batchType || existing.activityId !== activity.data || existing.actorId !== actor.id ||
          !batch.success || batch.data.previewHash !== input.previewHash || batch.data.selectionHash !== selectionHash(input)) return "stale" as const;
      if (jobsQueueUrl) {
        const queued = (await deliveryRows(batch.data.deliveries, tx)).filter(({ status }) => status === "queued");
        await enqueue(activity.data, queued.map(({ id }) => id));
      }
      return batch.data.deliveries;
    }
    const current = await preview(activity.data, actor.id, input, tx);
    if (typeof current === "string") return current;
    if (current.previewHash !== input.previewHash) return "stale" as const;
    const rows = current.recipients.filter(({ linked }) => linked).map(({ linked, qrPayload, bankHolder, ...recipient }) => ({
      id: randomUUID(), type: deliveryType, activityId: activity.data, actorId: actor.id,
      payload: { ...recipient, status: "queued" } satisfies Delivery,
    }));
    if (!rows.length) return "empty" as const;
    const deliveries = rows.map(({ id }) => id);
    await tx.activityEvent.create({ data: {
      id: input.requestId, type: batchType, activityId: activity.data, actorId: actor.id,
      payload: { previewHash: input.previewHash, selectionHash: selectionHash(input), deliveries },
    } });
    await tx.activityEvent.createMany({ data: rows });
    // Workers wait on the activity lock until the batch commits or rolls back.
    await enqueue(activity.data, deliveries);
    return deliveries;
  }, { timeout: 10_000 }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "stale" as const;
    if (error instanceof ReminderQueueError) return "queue-unavailable" as const;
    throw error;
  });
  if (result === "not-found") return notFound(c);
  if (result === "not-ready") return settlementNotReady(c);
  if (result === "qr-not-ready") return qrNotReady(c);
  if (result === "qr-invalid") return c.json({ message: "Kiểm tra số tiền và độ dài lời nhắc để gửi VietQR." }, 422);
  if (result === "stale") return c.json({ code: "REMINDER_CHANGED", message: "Danh sách hoặc số tiền đã thay đổi. Hãy duyệt lại." }, 409);
  if (result === "empty") return c.json({ message: "Chưa có người nhận đủ điều kiện." }, 422);
  if (result === "queue-unavailable") return c.json({ message: "Hàng đợi lời nhắc đang gián đoạn. Hãy thử lại cùng yêu cầu." }, 503);
  if (!jobsQueueUrl) {
    try {
      const queued = (await deliveryRows(result)).filter(({ status }) => status === "queued");
      for (const { id } of queued) await deliverPersonalReminder(id, activity.data);
    } catch {
      return c.json({ message: "Chưa xử lý được lời nhắc. Hãy thử lại cùng yêu cầu." }, 503);
    }
  }
  return c.json({ deliveries: await view(result) }, 202);
});

zaloPersonalReminderRoutes.get(path + "/:requestId", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activity = z.uuid().safeParse(c.req.param("activityId"));
  const id = z.uuid().safeParse(c.req.param("requestId"));
  if (!activity.success || !id.success) return notFound(c);
  const row = await prisma.activityEvent.findFirst({ where: {
    id: id.data, activityId: activity.data, actorId: actor.id, type: batchType, activity: { organizerPersonId: actor.id },
  } });
  const batch = batchSchema.safeParse(row?.payload);
  if (!batch.success) return notFound(c);
  c.header("Cache-Control", "no-store");
  return c.json({ deliveries: await view(batch.data.deliveries) });
});

export async function deliverPersonalReminder(id: string, activityId?: string) {
  // Messages already in SQS before this release contain only the delivery ID.
  const targetActivityId = activityId ?? (await prisma.activityEvent.findFirst({ where: { id, type: deliveryType },
    select: { activityId: true } }))?.activityId;
  if (!targetActivityId) return;
  const target = await prisma.$transaction(async (tx) => {
    const activity = await lockActivity(tx, targetActivityId);
    if (!activity) return null;
    const row = await tx.activityEvent.findFirst({ where: { id, activityId: targetActivityId, type: deliveryType } });
    if (!row || activity.organizerPersonId !== row.actorId) return null;
    const delivery = deliverySchema.parse(row.payload);
    if (delivery.status !== "queued") return null;
    const summary = await activitySummary(row.activityId, row.actorId, tx);
    const member = summary?.members.find((item) => item.id === delivery.memberId && item.status === "active");
    const person = member && await tx.person.findUnique({ where: { id: member.id }, select: { zaloChatId: true } });
    const account = delivery.qrHash && member ? await tx.activity.findUnique({
      where: { id: row.activityId }, select: { bankName: true, bankAccount: true, bankHolder: true },
    }) : null;
    const payment = account && member ? memberPaymentQr(row.activityId, member.id, member.amountDue, account) : null;
    if (!summary?.paymentReady || member?.amountDue !== delivery.amount ||
        !person?.zaloChatId || hashToken(person.zaloChatId) !== delivery.targetHash ||
        (delivery.qrHash && (!payment || qrHash(payment, account?.bankHolder ?? null) !== delivery.qrHash))) {
      await tx.activityEvent.update({ where: { id }, data: {
        payload: { ...delivery, status: "skipped", message: "Số tiền, tài khoản nhận hoặc liên kết Zalo đã thay đổi." },
      } });
      return null;
    }
    const sending = { ...delivery, status: "sending" as const, startedAt: Date.now() };
    await tx.activityEvent.update({ where: { id }, data: { payload: sending } });
    return { chatId: person.zaloChatId, delivery: sending, payment };
  }, { timeout: 15_000 });
  if (!target) return;
  const result: Delivery = { ...target.delivery, status: "unconfirmed", message: unknownDelivery };
  try {
    const photo = target.payment ? await storePaymentQr(id, target.payment).catch(() => {
      throw new ZaloBotError("Chưa tạo được ảnh VietQR để gửi.", 503);
    }) : undefined;
    const response = photo ? await sendZaloPhoto(target.chatId, photo, target.delivery.text)
      : await sendZaloMessage(target.chatId, target.delivery.text);
    const message = z.object({ message_id: z.string().min(1) }).safeParse(response);
    if (message.success) {
      result.status = "sent";
      result.message = undefined;
      result.messageId = message.data.message_id;
    }
  } catch (error) {
    if (error instanceof ZaloBotError && !error.deliveryUncertain) {
      result.status = "failed";
      result.message = error.message;
    }
  }
  await prisma.activityEvent.update({ where: { id }, data: { payload: result } });
  console.info("zalo_personal_reminder", { id, status: result.status });
}
