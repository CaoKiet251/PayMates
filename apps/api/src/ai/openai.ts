import { env } from "../config/env.js";
import { integrationFetch } from "../integrations/transport.js";

export class AiProviderError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 503) {
    super(message);
  }
}

const API_URL = "https://api.openai.com/v1";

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
  const key = requireKey();
  if (file.size > env.OPENAI_MAX_AUDIO_BYTES) {
    throw new AiProviderError("AUDIO_TOO_LARGE", "File ghi âm vượt quá giới hạn 25 MB.", 413);
  }
  const form = new FormData();
  form.append("file", file, file.name || "recording.webm");
  form.append("model", env.OPENAI_TRANSCRIBE_MODEL);
  form.append("language", language);
  const response = await integrationFetch(`${API_URL}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  const body = await response.json().catch(() => null) as any;
  if (!response.ok) {
    throw new AiProviderError("TRANSCRIPTION_ERROR", body?.error?.message || "Không thể chuyển voice thành văn bản.");
  }
  return { transcript: String(body?.text || "").trim(), language };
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
  const bytes = Buffer.from(await file.arrayBuffer());
  const dataUrl = `data:${file.type || "image/jpeg"};base64,${bytes.toString("base64")}`;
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
