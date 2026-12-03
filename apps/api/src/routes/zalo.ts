import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { Prisma } from "../generated/client.js";
import { isValidZaloWebhook, isZaloLinkConfigured, readZaloLinkCommand, sendZaloMessage, ZaloBotError } from "../integrations/zalo.js";
import { prisma } from "../lib/prisma.js";
import { asString, getActor, hashToken, notFound, readBody, unauthorized, workspacePeople } from "./shared.js";
import { activitySummary, settlementNotReady } from "./settlements.js";
import { linkZaloGroup, zaloGroupRoutes } from "./zalo-groups.js";

export const zaloRoutes = new Hono();
zaloRoutes.route("/", zaloGroupRoutes);

zaloRoutes.post("/webhook", async (c) => {
  if (!isValidZaloWebhook(c.req.raw)) return c.json({ ok: false, message: "Invalid webhook secret." }, 401);
  const command = readZaloLinkCommand(await readBody(c.req.raw));
  if (!command) return c.json({ ok: true });
  if (command.chatType === "GROUP") {
    await linkZaloGroup(command.chatId, command.code);
    return c.json({ ok: true });
  }

  try {
    await prisma.person.updateMany({
      where: { zaloLinkCodeHash: hashToken(command.code), zaloLinkExpiresAt: { gt: new Date() }, zaloChatId: null },
      data: { zaloChatId: command.chatId, zaloLinkCodeHash: null, zaloLinkExpiresAt: null },
    });
  } catch (error) {
    // The chat is already linked elsewhere. Keep the code usable by the intended recipient.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
  }
  return c.json({ ok: true });
});

zaloRoutes.post("/link-code", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const personId = z.uuid().safeParse(input.personId ?? actor.id);
  if (!personId.success) return c.json({ code: "VALIDATION_ERROR", message: "personId không hợp lệ." }, 422);
  if (!isZaloLinkConfigured()) return c.json({ code: "ZALO_NOT_CONFIGURED", message: "Liên kết Zalo Bot chưa được cấu hình." }, 503);

  const where = { id: personId.data, AND: workspacePeople(actor.id) };
  const code = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const updated = await prisma.person.updateMany({
    where: { ...where, zaloChatId: null },
    data: { zaloLinkCodeHash: hashToken(code), zaloLinkExpiresAt: expiresAt },
  });
  if (!updated.count) {
    if (!await prisma.person.findUnique({ where, select: { id: true } })) return notFound(c);
    return c.json({ code: "ZALO_ALREADY_LINKED", message: "Thành viên đã liên kết Zalo Bot." }, 409);
  }
  c.header("Cache-Control", "no-store");
  return c.json({ command: `link ${code}`, expiresAt: expiresAt.toISOString() }, 201);
});

zaloRoutes.post("/link", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const personId = z.uuid().safeParse(input.personId ?? actor.id);
  const chatId = asString(input.chatId);
  if (!personId.success || !chatId || chatId.length > 128) return c.json({ code: "VALIDATION_ERROR", message: "personId hoặc chatId không hợp lệ." }, 422);
  try {
    const person = await prisma.person.update({
      where: { id: personId.data, OR: [{ id: actor.id }, { contactOwnerId: actor.id }] },
      data: { zaloChatId: chatId, zaloLinkCodeHash: null, zaloLinkExpiresAt: null },
      select: { id: true, zaloChatId: true },
    });
    return c.json(person);
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    return c.json({ code: "ZALO_CHAT_IN_USE", message: "Cuộc trò chuyện Zalo đã liên kết với người khác." }, 409);
  }
});

zaloRoutes.post("/send-reminder", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const activityId = z.uuid().safeParse(input.activityId);
  const memberId = z.uuid().safeParse(input.memberId);
  const text = asString(input.text);
  if (!activityId.success || !memberId.success || !text || text.length > 2000) return c.json({ code: "VALIDATION_ERROR", message: "Cần chọn hoạt động, thành viên và nhập nội dung từ 1 đến 2000 ký tự." }, 422);

  const activity = await prisma.activity.findUnique({
    where: { id: activityId.data, organizerPersonId: actor.id },
    select: { members: { where: { personId: memberId.data, status: "ACTIVE", removedAt: null }, select: { person: { select: { zaloChatId: true } } } } }
  });
  const member = activity?.members[0]?.person;
  if (!member) return notFound(c);
  if (!member.zaloChatId) return c.json({ code: "ZALO_NOT_LINKED", message: "Thành viên chưa liên kết Zalo Bot." }, 422);

  if (!(await activitySummary(activityId.data, actor.id))?.paymentReady) return settlementNotReady(c);

  try {
    const result = await sendZaloMessage(member.zaloChatId, text);
    return c.json({ ok: true, result, memberId: memberId.data });
  } catch (error) {
    const status = error instanceof ZaloBotError ? error.status : 502;
    return c.json({ code: "ZALO_SEND_FAILED", message: error instanceof ZaloBotError ? error.message : "Không gửi được tin nhắn Zalo." }, status);
  }
});
