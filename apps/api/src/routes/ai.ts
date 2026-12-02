import { Hono } from "hono";
import { AiProviderError, createRealtimeClientSecret, parseActivity, parseReceiptImage, parseReceiptText, splitItems, transcribeAudio } from "../ai/openai.js";
import { getActor, readBody, unauthorized } from "./shared.js";

export const aiRoutes = new Hono();

function aiError(c: any, error: unknown) {
  if (error instanceof AiProviderError) return c.json({ code: error.code, message: error.message }, error.status as any);
  console.error(error);
  return c.json({ code: "AI_PROVIDER_ERROR", message: "Không thể xử lý yêu cầu AI lúc này." }, 503);
}

aiRoutes.post("/transcribe", async (c) => {
  if (!await getActor(c.req.raw)) return unauthorized(c);
  try {
    const form = await c.req.raw.formData().catch(() => null);
    const input = form?.get("audio");
    if (!(input instanceof File)) return c.json({ code: "VALIDATION_ERROR", message: "audio là bắt buộc." }, 422);
    return c.json(await transcribeAudio(input, String(form?.get("language") || "vi")));
  } catch (error) { return aiError(c, error); }
});

aiRoutes.post("/realtime/client-secret", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  try { c.header("Cache-Control", "no-store"); return c.json(await createRealtimeClientSecret(actor.id)); }
  catch (error) { return aiError(c, error); }
});

aiRoutes.post("/parse-activity", async (c) => {
  if (!await getActor(c.req.raw)) return unauthorized(c);
  try {
    const input = await readBody(c.req.raw);
    const prompt = typeof input.prompt === "string" ? input.prompt.trim() : "";
    if (!prompt) return c.json({ code: "VALIDATION_ERROR", message: "prompt là bắt buộc." }, 422);
    const selectedMemberNames = Array.isArray(input.selectedMemberNames)
      ? Array.from(new Set(input.selectedMemberNames
        .filter((name): name is string => typeof name === "string")
        .map((name) => name.trim())
        .filter(Boolean)))
      : [];
    const draft = await parseActivity(prompt, { groupId: typeof input.groupId === "string" ? input.groupId : undefined, selectedMemberNames });
    const members = Array.isArray(draft?.members)
      ? draft.members.filter((member: any) => typeof member?.name === "string" && member.name.trim()).map((member: any) => ({ ...member, name: member.name.trim() }))
      : [];
    const warnings = Array.isArray(draft?.warnings) ? draft.warnings.filter((warning: unknown): warning is string => typeof warning === "string") : [];
    if (members.length === 0) warnings.push("Chưa xác định được thành viên.");
    return c.json({ ...draft, members, warnings });
  } catch (error) { return aiError(c, error); }
});

aiRoutes.post("/ocr-receipt", async (c) => {
  if (!await getActor(c.req.raw)) return unauthorized(c);
  try {
    const form = await c.req.raw.formData().catch(() => null);
    const input = form?.get("image");
    if (!(input instanceof File)) return c.json({ code: "VALIDATION_ERROR", message: "image là bắt buộc." }, 422);
    return c.json(await parseReceiptImage(input));
  } catch (error) { return aiError(c, error); }
});

aiRoutes.post("/parse-receipt-text", async (c) => {
  if (!await getActor(c.req.raw)) return unauthorized(c);
  try {
    const input = await readBody(c.req.raw);
    const transcript = typeof input.transcript === "string" ? input.transcript.trim() : "";
    if (!transcript) return c.json({ code: "VALIDATION_ERROR", message: "transcript là bắt buộc." }, 422);
    return c.json(await parseReceiptText(transcript));
  } catch (error) { return aiError(c, error); }
});

aiRoutes.post("/split-items", async (c) => {
  if (!await getActor(c.req.raw)) return unauthorized(c);
  try {
    const input = await readBody(c.req.raw);
    if (typeof input.instruction !== "string" || !Array.isArray(input.items) || !Array.isArray(input.members)) {
      return c.json({ code: "VALIDATION_ERROR", message: "instruction, items và members là bắt buộc." }, 422);
    }
    return c.json(await splitItems({ instruction: input.instruction, items: input.items, members: input.members }));
  } catch (error) { return aiError(c, error); }
});
