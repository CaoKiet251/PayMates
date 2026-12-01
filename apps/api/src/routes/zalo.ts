import { Hono } from "hono";
import { activityAccess, asString, getActor, notFound, prisma, readBody, unauthorized } from "./shared.js";
import { isValidZaloWebhook, sendZaloMessage, ZaloBotError } from "../integrations/zalo.js";

export const zaloRoutes = new Hono();

zaloRoutes.post("/webhook", async (c) => {
  if (!isValidZaloWebhook(c.req.raw)) return c.json({ ok: false, message: "Invalid webhook secret." }, 401);
  const event = await readBody(c.req.raw);
  const chatId = asString((event.message as Record<string, unknown> | undefined)?.chat && ((event.message as Record<string, unknown>).chat as Record<string, unknown>).id);
  const text = asString((event.message as Record<string, unknown> | undefined)?.text);
  if (chatId && text.toLowerCase().startsWith("link ")) {
    const personId = text.slice(5).trim();
    const person = await prisma.person.findUnique({ where: { id: personId } });
    if (person) await prisma.person.update({ where: { id: personId }, data: { zaloChatId: chatId } });
  }
  return c.json({ ok: true });
});

zaloRoutes.post("/link", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const personId = asString(input.personId, actor.id);
  const chatId = asString(input.chatId);
  if (!chatId) return c.json({ code: "VALIDATION_ERROR", message: "chatId là bắt buộc." }, 422);
  const person = await prisma.person.update({ where: { id: personId, OR: [{ id: actor.id }, { contactOwnerId: actor.id }] }, data: { zaloChatId: chatId } });
  return c.json({ id: person.id, zaloChatId: person.zaloChatId });
});

zaloRoutes.post("/send-reminder", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const activityId = asString(input.activityId);
  const memberId = asString(input.memberId);
  const text = asString(input.text);
  if (!activityId || !memberId || !text) return c.json({ code: "VALIDATION_ERROR", message: "activityId, memberId và text là bắt buộc." }, 422);

  const activity = await prisma.activity.findUnique({
    where: { id: activityId, ...activityAccess(actor.id) },
    select: { members: { where: { personId: memberId, status: "ACTIVE", removedAt: null }, select: { person: { select: { zaloChatId: true } } } } }
  });
  if (!activity?.members.length) return notFound(c);
  const member = activity.members[0].person;
  if (!member?.zaloChatId) return c.json({ code: "ZALO_NOT_LINKED", message: "Thành viên chưa liên kết Zalo Bot." }, 422);

  try {
    const result = await sendZaloMessage(member.zaloChatId, text);
    return c.json({ ok: true, result, memberId });
  } catch (error) {
    const status = error instanceof ZaloBotError ? error.status : 502;
    return c.json({ code: "ZALO_SEND_FAILED", message: error instanceof Error ? error.message : "Không gửi được tin nhắn Zalo." }, status as 400 | 401 | 403 | 422 | 502 | 503);
  }
});
