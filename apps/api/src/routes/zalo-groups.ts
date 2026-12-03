import { randomBytes, randomUUID } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { env } from "../config/env.js";
import { Prisma, type Activity } from "../generated/client.js";
import { isZaloLinkConfigured, sendZaloMessage, ZaloBotError } from "../integrations/zalo.js";
import { prisma } from "../lib/prisma.js";
import { activitySummary, settlementNotReady } from "./settlements.js";
import { getActor, hashToken, notFound, readBody, unauthorized } from "./shared.js";

export const zaloGroupRoutes = new Hono();

const activityPath = "/activities/:activityId";
const reminderEventType = "ZALO_GROUP_REMINDER";
const confirmationWindowMs = 60_000;
const reminderInput = z.object({ requestId: z.uuid(), linkId: z.uuid(), previewHash: z.string().regex(/^[a-f0-9]{64}$/) });
const deliverySchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("sending") }),
  z.object({ status: z.literal("sent"), messageId: z.string() }),
  z.object({ status: z.literal("failed"), message: z.string() }),
  z.object({ status: z.literal("unconfirmed") }),
]);
type Delivery = z.infer<typeof deliverySchema>;

function groupReminderText(activity: Pick<Activity, "id" | "title">) {
  const url = new URL(`/p/${activity.id}`, env.API_WEB_ORIGIN || "http://localhost:3000");
  return `Chào cả nhóm! Chi phí cho “${activity.title}” đã được tổng hợp trên PayMates.
Mọi người xem phần thanh toán của mình ở đường dẫn bên dưới nhé. Cảm ơn cả nhóm!
${url.href}`;
}

export function zaloGroupView(activity: Pick<Activity, "id" | "title" | "zaloGroupChatId" | "zaloGroupLinkId" | "zaloGroupCodeExpiresAt">) {
  if (activity.zaloGroupChatId && activity.zaloGroupLinkId) {
    const text = groupReminderText(activity);
    return { status: "linked" as const, linkId: activity.zaloGroupLinkId, text, previewHash: hashToken(text) };
  }
  if (activity.zaloGroupCodeExpiresAt && activity.zaloGroupCodeExpiresAt > new Date()) {
    return { status: "pending" as const, expiresAt: activity.zaloGroupCodeExpiresAt.toISOString() };
  }
  return { status: "unlinked" as const };
}

export async function linkZaloGroup(chatId: string, code: string) {
  await prisma.activity.updateMany({
    where: { zaloGroupChatId: null, zaloGroupCodeHash: hashToken(code), zaloGroupCodeExpiresAt: { gt: new Date() } },
    data: { zaloGroupChatId: chatId, zaloGroupCodeHash: null, zaloGroupCodeExpiresAt: null },
  });
}

zaloGroupRoutes.post(`${activityPath}/group-link-code`, async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const id = z.uuid().safeParse(c.req.param("activityId"));
  if (!id.success) return notFound(c);
  if (!isZaloLinkConfigured()) return c.json({ code: "ZALO_NOT_CONFIGURED", message: "Liên kết Zalo Bot chưa được cấu hình." }, 503);

  const onlyIfMissing = (await readBody(c.req.raw)).onlyIfMissing === true;
  const where = { id: id.data, organizerPersonId: actor.id };
  const code = randomBytes(16).toString("hex");
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + 15 * 60 * 1000);
  const updated = await prisma.activity.updateMany({
    where: {
      ...where, zaloGroupChatId: null,
      OR: onlyIfMissing ? [{ zaloGroupCodeExpiresAt: null }, { zaloGroupCodeExpiresAt: { lte: issuedAt } }] : undefined,
    },
    data: { zaloGroupLinkId: randomUUID(), zaloGroupCodeHash: hashToken(code), zaloGroupCodeExpiresAt: expiresAt },
  });
  if (!updated.count) {
    const activity = await prisma.activity.findUnique({ where, select: { zaloGroupChatId: true } });
    if (!activity) return notFound(c);
    if (onlyIfMissing && activity.zaloGroupChatId === null) {
      return c.json({ code: "ZALO_GROUP_CODE_EXISTS", message: "Hoạt động đã có mã liên kết nhóm còn hiệu lực." }, 409);
    }
    return c.json({ code: "ZALO_GROUP_ALREADY_LINKED", message: "Hoạt động đã liên kết nhóm Zalo." }, 409);
  }
  c.header("Cache-Control", "no-store");
  return c.json({ command: `link-group ${code}`, expiresAt: expiresAt.toISOString() }, 201);
});

zaloGroupRoutes.post(`${activityPath}/group-unlink`, async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const id = z.uuid().safeParse(c.req.param("activityId"));
  if (!id.success) return notFound(c);
  const linkId = z.uuid().safeParse((await readBody(c.req.raw)).linkId);
  if (!linkId.success) return c.json({ code: "VALIDATION_ERROR", message: "Liên kết nhóm không hợp lệ." }, 422);

  const where = { id: id.data, organizerPersonId: actor.id };
  const updated = await prisma.activity.updateMany({
    where: { ...where, zaloGroupLinkId: linkId.data, zaloGroupChatId: { not: null } },
    data: { zaloGroupChatId: null, zaloGroupLinkId: null, zaloGroupCodeHash: null, zaloGroupCodeExpiresAt: null },
  });
  if (!updated.count) {
    if (!await prisma.activity.findUnique({ where, select: { id: true } })) return notFound(c);
    return c.json({ code: "ZALO_GROUP_CHANGED", message: "Liên kết nhóm đã thay đổi. Vui lòng kiểm tra lại." }, 409);
  }
  return c.json({ ok: true });
});

async function claimReminder(activityId: string, actorId: string, input: z.infer<typeof reminderInput>) {
  return prisma.$transaction(async (tx) => {
    // Claim the exact group and preview together, before releasing the row to edits.
    const authorized = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM activity WHERE id = ${activityId}::uuid AND organizer_person_id = ${actorId}::uuid FOR NO KEY UPDATE
    `;
    if (!authorized.length) return { kind: "not-found" } as const;

    const event = await tx.activityEvent.findUnique({ where: { id: input.requestId } });
    if (event) {
      if (event.activityId !== activityId || event.actorId !== actorId || event.type !== reminderEventType) return { kind: "conflict" } as const;
      const payload = deliverySchema.safeParse(event.payload);
      const delivery: Delivery = payload.success && (payload.data.status !== "sending" || Date.now() - event.createdAt.getTime() < confirmationWindowMs)
        ? payload.data : { status: "unconfirmed" };
      return { kind: "existing", delivery } as const;
    }

    const activity = await tx.activity.findUniqueOrThrow({ where: { id: activityId } });
    const text = groupReminderText(activity);
    if (!activity.zaloGroupChatId || activity.zaloGroupLinkId !== input.linkId || hashToken(text) !== input.previewHash) {
      return { kind: "stale" } as const;
    }
    if (!(await activitySummary(activityId, actorId, tx))?.paymentReady) return { kind: "not-ready" } as const;
    await tx.activityEvent.create({ data: { id: input.requestId, activityId, actorId, type: reminderEventType, payload: { status: "sending" } } });
    return { kind: "claimed", chatId: activity.zaloGroupChatId, text } as const;
  });
}

zaloGroupRoutes.post(`${activityPath}/group-reminder`, async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const id = z.uuid().safeParse(c.req.param("activityId"));
  if (!id.success) return notFound(c);
  const input = reminderInput.safeParse(await readBody(c.req.raw));
  if (!input.success) return c.json({ code: "VALIDATION_ERROR", message: "Yêu cầu gửi vào nhóm không hợp lệ." }, 422);

  const claim = await claimReminder(id.data, actor.id, input.data).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { kind: "conflict" } as const;
    throw error;
  });
  if (claim.kind === "not-found") return notFound(c);
  if (claim.kind === "not-ready") return settlementNotReady(c);
  if (claim.kind === "conflict") return c.json({ code: "ZALO_REQUEST_CONFLICT", message: "Mã yêu cầu đã được sử dụng." }, 409);
  if (claim.kind === "stale") return c.json({ code: "ZALO_GROUP_CHANGED", message: "Nhóm hoặc nội dung đã thay đổi. Vui lòng xem lại trước khi gửi." }, 409);
  if (claim.kind === "existing") return c.json(claim.delivery, claim.delivery.status === "sending" ? 202 : 200);

  let delivery: Delivery;
  try {
    const result = await sendZaloMessage(claim.chatId, claim.text);
    const message = z.object({ message_id: z.string().min(1) }).safeParse(result);
    delivery = message.success ? { status: "sent", messageId: message.data.message_id } : { status: "unconfirmed" };
  } catch (error) {
    delivery = error instanceof ZaloBotError && !error.deliveryUncertain
      ? { status: "failed", message: error.message } : { status: "unconfirmed" };
  }
  await prisma.activityEvent.update({ where: { id: input.data.requestId }, data: { payload: delivery } });
  return c.json(delivery);
});
