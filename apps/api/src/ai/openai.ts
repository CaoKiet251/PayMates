import { env } from "../config/env.js";
import { integrationFetch } from "../integrations/transport.js";
import { createHash } from "node:crypto";

export class AiProviderError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 503) {
    super(message);
  }
}

const API_URL = "https://api.openai.com/v1";

export async function createRealtimeClientSecret(actorId: string) {
  if (!env.OPENAI_REALTIME_ENABLED) throw new AiProviderError("AI_NOT_CONFIGURED", "AI voice đang tạm tắt.", 503);
  const key = requireKey();
  const safetyIdentifier = createHash("sha256").update(actorId).digest("hex").slice(0, 32);
  const response = await integrationFetch(`${API_URL}/realtime/client_secrets`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "OpenAI-Safety-Identifier": safetyIdentifier },
    body: JSON.stringify({ session: { type: "realtime", model: env.OPENAI_REALTIME_MODEL, audio: { output: { voice: env.OPENAI_REALTIME_VOICE } } } }),
  });
  const body = await response.json().catch(() => null) as any;
  if (!response.ok || typeof body?.value !== "string") throw new AiProviderError("AI_PROVIDER_ERROR", body?.error?.message || "Không thể khởi tạo phiên voice AI.");
  return { clientSecret: body.value, expiresAt: body.expires_at ?? null, model: env.OPENAI_REALTIME_MODEL };
}
// Leave room for base64 and request metadata in Lambda's synchronous payload.
const LAMBDA_MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const audioExtensions = new Map([
  ["audio/ogg", "ogg"], ["application/ogg", "ogg"],
  ["audio/webm", "webm"], ["video/webm", "webm"],
  ["audio/mp4", "m4a"], ["audio/x-m4a", "m4a"], ["video/mp4", "mp4"],
  ["audio/mpeg", "mp3"], ["audio/wav", "wav"], ["audio/x-wav", "wav"],
  ["audio/flac", "flac"], ["audio/x-flac", "flac"],
]);
const receiptImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function requireKey() {
  if (!env.OPENAI_API_KEY) {
    throw new AiProviderError("AI_NOT_CONFIGURED", "AI chưa được cấu hình ở máy chủ.");
  }
  return env.OPENAI_API_KEY;
}

async function callResponses(input: unknown, schemaName: string, schema: Record<string, unknown>) {
  const key = requireKey();
  const response = await integrationFetch(`${API_URL}/responses`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.OPENAI_LLM_MODEL,
      input,
      text: { format: { type: "json_schema", name: schemaName, strict: true, schema } },
    }),
  });

  const body = await response.json().catch(() => null) as any;
  if (!response.ok) {
    throw new AiProviderError("AI_PROVIDER_ERROR", body?.error?.message || "AI provider không phản hồi.");
  }

  const outputText = typeof body?.output_text === "string"
    ? body.output_text
    : body?.output?.flatMap((item: any) => item.content || [])
      ?.map((item: any) => item.text || "")
      ?.join("");
  if (!outputText) throw new AiProviderError("AI_EMPTY_OUTPUT", "AI không trả về kết quả hợp lệ.");
  try {
    return JSON.parse(outputText);
  } catch {
    throw new AiProviderError("AI_INVALID_OUTPUT", "AI trả về dữ liệu không đúng định dạng.");
  }
}

export async function transcribeAudio(file: File, language = "vi") {
  const maxBytes = process.env.INTEGRATION_FUNCTION_NAME
    ? Math.min(env.OPENAI_MAX_AUDIO_BYTES, LAMBDA_MAX_UPLOAD_BYTES)
    : env.OPENAI_MAX_AUDIO_BYTES;
  if (!file.size) {
    throw new AiProviderError("EMPTY_AUDIO", "Bản ghi âm trống. Vui lòng ghi âm lại.", 422);
  }
  if (file.size > maxBytes) {
    throw new AiProviderError("AUDIO_TOO_LARGE", `Tệp ghi âm vượt quá giới hạn ${(maxBytes / 1024 / 1024).toLocaleString("vi-VN")} MiB.`, 413);
  }
  const key = requireKey();
  const mediaType = file.type.split(";", 1)[0]?.trim() ?? "";
  const extension = audioExtensions.get(mediaType);
  const form = new FormData();
  form.append("file", file, extension ? `recording.${extension}` : file.name);
  form.append("model", env.OPENAI_TRANSCRIBE_MODEL);
  form.append("language", language);
  const response = await integrationFetch(`${API_URL}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  if (!response.ok) {
    if ([400, 415, 422].includes(response.status)) {
      throw new AiProviderError("INVALID_AUDIO", "Không thể đọc bản ghi âm. Vui lòng ghi âm lại.", 422);
    }
    throw new AiProviderError("TRANSCRIPTION_ERROR", "Dịch vụ chép lời tạm thời gián đoạn. Vui lòng thử lại.");
  }
  const body = await response.json().catch(() => null) as { text?: unknown } | null;
  const transcript = typeof body?.text === "string" ? body.text.trim() : "";
  if (!transcript) {
    throw new AiProviderError("EMPTY_TRANSCRIPT", "Không nhận diện được lời nói. Vui lòng ghi âm lại.", 422);
  }
  return { transcript, language };
}

export const activityDraftSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string" },
    description: { type: "string" },
    startsAt: { type: ["string", "null"] },
    members: { type: "array", items: { type: "object", additionalProperties: false, properties: { name: { type: "string" }, personId: { type: ["string", "null"] } }, required: ["name", "personId"] } },
    receipts: { type: "array", items: { type: "object", additionalProperties: false, properties: {
      title: { type: "string" }, merchantName: { type: ["string", "null"] }, amount: { type: "integer" }, payerName: { type: ["string", "null"] }, participantNames: { type: "array", items: { type: "string" } },
      items: { type: "array", items: { type: "object", additionalProperties: false, properties: { name: { type: "string" }, amount: { type: "integer" }, participantNames: { type: "array", items: { type: "string" } } }, required: ["name", "amount", "participantNames"] } },
    }, required: ["title", "merchantName", "amount", "payerName", "participantNames", "items"] } },
    warnings: { type: "array", items: { type: "string" } },
  },
  required: ["title", "description", "startsAt", "members", "receipts", "warnings"],
} as const;

export async function parseActivity(prompt: string, context: { groupId?: string; selectedMemberNames?: string[] }) {
  return callResponses(
    `Phân tích yêu cầu tạo activity PayMates bằng tiếng Việt. Chỉ trích xuất dữ liệu có trong yêu cầu, không tự bịa số tiền. Người dùng đã chọn thành viên (có thể rỗng): ${JSON.stringify(context.selectedMemberNames || [])}. GroupId: ${context.groupId || "không có"}. Yêu cầu: ${prompt}`,
    "paymates_activity_draft",
    activityDraftSchema,
  );
}

const receiptDraftSchema = {
  type: "object", additionalProperties: false,
  properties: {
    title: { type: "string" }, merchantName: { type: ["string", "null"] }, code: { type: ["string", "null"] }, purchasedAt: { type: ["string", "null"] }, amount: { type: "integer" },
    items: { type: "array", items: { type: "object", additionalProperties: false, properties: { name: { type: "string" }, amount: { type: "integer" } }, required: ["name", "amount"] } },
    warnings: { type: "array", items: { type: "string" } },
  }, required: ["title", "merchantName", "code", "purchasedAt", "amount", "items", "warnings"],
} as const;

export async function parseReceiptText(transcript: string) {
  return callResponses(`Phân tích mô tả hóa đơn tiếng Việt thành dữ liệu hóa đơn. Không tự bịa món hoặc số tiền. Mô tả: ${transcript}`, "paymates_receipt_draft", receiptDraftSchema);
}

export async function parseReceiptImage(file: File) {
  if (!receiptImageTypes.has(file.type)) {
    throw new AiProviderError("UNSUPPORTED_IMAGE", "Ảnh hóa đơn phải ở định dạng JPEG, PNG, WebP hoặc GIF tĩnh.", 415);
  }
  if (!file.size) {
    throw new AiProviderError("EMPTY_IMAGE", "Tệp ảnh hóa đơn trống. Vui lòng chọn ảnh khác.", 422);
  }
  if (process.env.INTEGRATION_FUNCTION_NAME && file.size > LAMBDA_MAX_UPLOAD_BYTES) {
    throw new AiProviderError("IMAGE_TOO_LARGE", "Ảnh hóa đơn vượt quá giới hạn 4 MiB.", 413);
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const dataUrl = `data:${file.type};base64,${bytes.toString("base64")}`;
  return callResponses([{ role: "user", content: [
    { type: "input_text", text: "Đọc hóa đơn trong ảnh và trả về dữ liệu có cấu trúc. Không tự bịa dữ liệu không nhìn thấy." },
    { type: "input_image", image_url: dataUrl },
  ] }], "paymates_receipt_draft", receiptDraftSchema);
}

const splitSchema = {
  type: "object", additionalProperties: false,
  properties: { allocations: { type: "array", items: { type: "object", additionalProperties: false, properties: { itemId: { type: "string" }, participantIds: { type: "array", items: { type: "string" } } }, required: ["itemId", "participantIds"] } }, warnings: { type: "array", items: { type: "string" } } },
  required: ["allocations", "warnings"],
} as const;

export async function splitItems(input: { instruction: string; items: unknown; members: unknown }) {
  return callResponses(`Phân bổ món trong hóa đơn theo hướng dẫn tiếng Việt. Chỉ dùng đúng id thành viên đã cung cấp. Hướng dẫn: ${input.instruction}\nMón: ${JSON.stringify(input.items)}\nThành viên: ${JSON.stringify(input.members)}`, "paymates_item_split", splitSchema);
}
