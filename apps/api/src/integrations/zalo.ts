import { integrationFetch } from "./transport.js";

const ZALO_API_BASE = "https://bot-api.zaloplatforms.com/bot";

function botToken() {
  return process.env.ZALO_BOT_TOKEN || process.env.ZALO_HTTP_KEY || "";
}

export class ZaloBotError extends Error {
  constructor(message: string, public readonly status = 502) {
    super(message);
  }
}

export async function sendZaloMessage(chatId: string, text: string) {
  const token = botToken();
  if (!token) throw new ZaloBotError("Zalo Bot chưa được cấu hình ZALO_BOT_TOKEN.", 503);
  if (text.trim().length === 0 || text.length > 2000) {
    throw new ZaloBotError("Nội dung Zalo phải dài từ 1 đến 2000 ký tự.", 422);
  }

  const response = await integrationFetch(`${ZALO_API_BASE}${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: "markdown" }),
  });
  const payload = await response.json().catch(() => null) as { ok?: boolean; result?: unknown; description?: string } | null;
  if (!response.ok || payload?.ok === false) {
    throw new ZaloBotError(payload?.description || `Zalo API trả về HTTP ${response.status}`, response.status || 502);
  }
  return payload?.result;
}

export function isValidZaloWebhook(request: Request) {
  const expected = process.env.ZALO_WEBHOOK_SECRET;
  return Boolean(expected) && request.headers.get("X-Bot-Api-Secret-Token") === expected;
}
