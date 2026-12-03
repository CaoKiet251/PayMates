import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { integrationFetch } from "./transport.js";

const ZALO_API_BASE = "https://bot-api.zaloplatforms.com/bot";

function botToken() {
  return process.env.ZALO_BOT_TOKEN || process.env.ZALO_HTTP_KEY || "";
}

export class ZaloBotError extends Error {
  constructor(
    message: string,
    public readonly status: 422 | 429 | 502 | 503 = 502,
    public readonly deliveryUncertain = false,
  ) {
    super(message);
  }
}

export function sendZaloMessage(chatId: string, text: string) {
  return sendZalo("sendMessage", { chat_id: chatId, text }, text);
}

export function sendZaloPhoto(chatId: string, photo: string, caption: string) {
  return sendZalo("sendPhoto", { chat_id: chatId, photo, caption }, caption);
}

async function sendZalo(method: "sendMessage" | "sendPhoto", body: Record<string, string>, text: string) {
  const token = botToken();
  if (!token) throw new ZaloBotError("Zalo Bot chưa được cấu hình ZALO_BOT_TOKEN.", 503);
  if (text.trim().length === 0 || text.length > 2000) {
    throw new ZaloBotError("Nội dung Zalo phải dài từ 1 đến 2000 ký tự.", 422);
  }

  const response = await integrationFetch(`${ZALO_API_BASE}${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => null) as { ok?: boolean; result?: unknown; error_code?: number } | null;
  if (response.status === 429 || payload?.error_code === 429) {
    throw new ZaloBotError("Zalo đang giới hạn số tin nhắn. Vui lòng thử lại sau.", 429);
  }
  if (!response.ok || payload?.ok !== true) {
    const chatAccessError = payload?.error_code === 410 || payload?.error_code === 422;
    throw new ZaloBotError(
      chatAccessError ? "Zalo Bot không thể gửi vào cuộc trò chuyện này. Hãy kiểm tra liên kết và quyền của bot." : "Zalo Bot không xác nhận đã gửi tin nhắn.",
      502,
      payload?.ok !== false,
    );
  }
  return payload.result;
}

export function isZaloLinkConfigured() {
  return Boolean(botToken() && process.env.ZALO_WEBHOOK_SECRET);
}

export function isValidZaloWebhook(request: Request) {
  const expected = process.env.ZALO_WEBHOOK_SECRET;
  const received = request.headers.get("X-Bot-Api-Secret-Token");
  if (!expected || !received) return false;
  const secret = Buffer.from(expected);
  const supplied = Buffer.from(received);
  return secret.length === supplied.length && timingSafeEqual(secret, supplied);
}

const linkEventSchema = z.object({
  event_name: z.literal("message.text.received"),
  message: z.object({
    from: z.object({ is_bot: z.literal(false) }),
    chat: z.object({ id: z.string().min(1).max(128), chat_type: z.enum(["PRIVATE", "GROUP"]) }),
    text: z.string(),
  }),
});

export function readZaloLinkCommand(event: unknown) {
  const parsed = linkEventSchema.safeParse(event);
  if (!parsed.success) return null;
  const { chat, text } = parsed.data.message;
  const command = chat.chat_type === "GROUP"
    ? /^(?:@[^\r\n]*\s+)?link-group\s+([0-9a-f]{32})$/i
    : /^link\s+([0-9a-f]{32})$/i;
  const code = command.exec(text.trim())?.[1]?.toLowerCase();
  return code ? { chatId: chat.id, chatType: chat.chat_type, code } : null;
}
