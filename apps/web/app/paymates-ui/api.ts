import type { ReceiptShare } from "./types";
import type { AgentPatch, Intent } from "./agent/draft";

export interface AuthCredentials {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export type AssistantMessage = { role: "assistant" | "user"; text: string };
export type AssistantCreation = { title: string; description?: string; startsAt?: string; personIds: string[]; newMemberNames: string[]; clientRequestId: string; continuation?: string };
export type AssistantTurn = {
  sessionId: string; turnId: string; kind: "message" | "greeting" | "created" | "receipt_page";
  receiptSearch?: ReceiptSearch;
  entryIntent: "assistant" | "create_activity" | "add_invoice"; timeZone: string; text?: string;
  visibleActivityId?: string; referencedActivityId?: string; createdActivityId?: string;
  visibleInvoiceId?: string;
  activeDraft?: ReceiptDraftSnapshot;
  history: AssistantMessage[];
};
export type ReceiptSearch = { query: string | null; activityId: string | null; from: string | null; until: string | null; offset: number };
export type ReceiptDraftLine = { id: string; name: string; amount: number; participantIds: string[]; shares?: ReceiptShare[] };
export type ReceiptImageContext = {
  title: string; merchantName?: string; code?: string; purchasedAt?: string; amount: number | null; warnings: string[];
};
export type ReceiptImageRequest = { activityId: string | null; draftId?: string; afterUpload?: string };
export type ReceiptDraftSnapshot = {
  draftId: string; revision: number; activityId: string | null; title: string; amount: number | null;
  payerId: string | null; participantIds: string[]; shares?: ReceiptShare[]; items: ReceiptDraftLine[]; receiptImage?: ReceiptImageContext; pendingReceiptImage?: Pick<ReceiptImageRequest, "afterUpload">;
};
export type ReceiptDraftPatch = {
  draftId?: string; baseRevision?: number; activityId?: string | null; title?: string | null;
  amount?: number | null; payerId?: string | null; participantIds?: string[];
  shares?: ReceiptShare[];
  items?: (Omit<ReceiptDraftLine, "id" | "participantIds"> & { participantIds?: string[] })[];
  itemAllocations?: { itemId: string; participantIds?: string[]; shares?: ReceiptShare[] }[];
};
export type AssistantCard = { label: string; detail?: string; activityId?: string; receiptId?: string; memberId?: string; choiceId?: string; kind?: "choose" | "qr" | "link" };
type ActivityActionDetails = { activityId: string; label: string; detail: string; requestId: string };
export type PreparedReminder = ActivityActionDetails & (
  | { kind: "personal_reminders"; memberId?: string; text?: string; includeQr?: boolean }
  | { kind: "group_reminder" }
);
type ActivityAssistantAction = ActivityActionDetails & (
  | { kind: "receipt"; title: string; amount: number; payerId: string; participantIds: string[] }
  | { kind: "split"; receiptId: string; participantIds: string[]; expectedUpdatedAt: string }
  | { kind: "reminder"; memberId: string; text: string }
  | { kind: "edit_receipt"; receiptId: string; payerId?: string; participantIds?: string[]; shares?: ReceiptShare[]; itemAllocations?: ReceiptDraftPatch["itemAllocations"]; expectedUpdatedAt: string; status?: "APPROVED" }
  | { kind: "mark_paid"; memberId: string; expectedAmountDue: number }
  | { kind: "add_member"; personId: string }
  | { kind: "finish_activity"; afterFinish?: PreparedReminder }
);
export type AssistantAction = ActivityAssistantAction | PreparedReminder | {
  kind: "create_from_group"; groupId: string; title: string; personIds: string[]; requestId: string; label: string; detail: string;
};
export type ReminderRecipient = { memberId: string; name: string; amount: number; text: string; linked: boolean; qrPayload?: string; bankHolder?: string };
type ReminderSelection = { memberId?: string; text?: string; includeQr?: boolean };
export type ReminderDelivery = { memberId: string; name: string; status: "queued" | "sending" | "sent" | "failed" | "unconfirmed" | "skipped"; message?: string };
export type AssistantReply = { reply: string; cards: AssistantCard[]; focusId?: string | null; creation?: AssistantCreation; action?: AssistantAction; draftPatch?: ReceiptDraftPatch; receiptImageRequest?: ReceiptImageRequest; receiptPage?: ReceiptSearch };

const API_PREFIX = `${process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? ""}/api/v1`;
type ActivityView = "workspace" | "public";

function checkUploadSize(file: Blob, label: string) {
  if (process.env.NEXT_PUBLIC_API_BASE_URL && file.size > 4 * 1024 * 1024) {
    throw new ApiError(`${label} vượt quá giới hạn 4 MiB.`, 413);
  }
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}, allowRefresh = true): Promise<T> {
  const accessToken = window.localStorage.getItem("paymates_access_token");
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  const response = await fetch(`${API_PREFIX}${path}`, { ...init, headers });
  const body = (await response.json().catch(() => null)) as T & { message?: string; code?: string } | null;
  if (response.status === 401 && allowRefresh && path !== "/auth/refresh") {
    const refreshToken = window.localStorage.getItem("paymates_refresh_token");
    if (refreshToken) {
      try {
        const refreshed = await request<{ accessToken: string; refreshToken: string }>("/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken }) }, false);
        window.localStorage.setItem("paymates_access_token", refreshed.accessToken);
        window.localStorage.setItem("paymates_refresh_token", refreshed.refreshToken);
        return request<T>(path, init, false);
      } catch {
        if (init.signal?.aborted) throw init.signal.reason;
        // Preserve the original 401 when the refresh session is also invalid.
      }
    }
  }
  if (!response.ok) throw new ApiError(body?.message || `API request failed (${response.status})`, response.status, body?.code);
  return body as T;
}

export const paymatesApi = {
  login(credentials: AuthCredentials) {
    return request<{ accessToken: string; refreshToken: string; person: ApiPerson }>("/auth/login", {
      method: "POST",
      body: JSON.stringify(credentials),
    });
  },
  register(input: AuthCredentials & { displayName: string; acceptedTerms: boolean; termsVersion?: string }) {
    return request<{ accessToken: string; refreshToken: string; person: ApiPerson }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  logout(refreshToken?: string) {
    return request<void>("/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken }) });
  },
  refresh(refreshToken: string) {
    return request<{ accessToken: string; refreshToken: string }>("/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken }) }, false);
  },
  me() { return request<{ person: ApiPerson }>("/me"); },
  people() { return request<{ items: ApiPerson[] }>("/people"); },
  groups() { return request<{ items: ApiGroup[] }>("/groups"); },
  createGroup(input: { name: string; description?: string; emoji?: string; memberNames: string[] }) {
    return request<ApiGroup>("/groups", { method: "POST", body: JSON.stringify(input) });
  },
  activities() { return request<{ items: ApiActivity[] }>("/activities"); },
  createActivity(input: { title: string; description?: string; groupId?: string; personIds: string[]; newMemberNames?: string[]; startsAt?: string; receipts?: unknown[]; clientRequestId?: string }, signal?: AbortSignal) {
    return request<{ id: string } & ApiActivity>("/activities", { method: "POST", body: JSON.stringify(input), signal });
  },
  finishActivity(id: string) {
    return request<{ status: "settlement" | "completed"; paymentReady: boolean; canEditReceipts: boolean }>(`/activities/${id}/finish`, { method: "POST" });
  },
  updateActivity(id: string, input: Record<string, unknown>) {
    return request<{ id: string } & ApiActivity>(`/activities/${id}`, { method: "PATCH", body: JSON.stringify(input) });
  },
  activity(id: string, signal?: AbortSignal, view: ActivityView = "workspace") {
    return request<ApiActivityDetail>(`/activities/${id}?view=${view}`, { signal });
  },
  summary(id: string, memberId?: string, signal?: AbortSignal, view: ActivityView = "workspace") {
    const query = new URLSearchParams({ view });
    if (memberId) query.set("memberId", memberId);
    return request<ApiSummary>(`/activities/${id}/summary?${query}`, { signal });
  },
  addActivityMember(id: string, personId: string) {
    return request<ApiMember>("/activities/" + id + "/members", { method: "POST", body: JSON.stringify({ personId }) });
  },
  uploadReceiptImage(activityId: string, uploadId: string, file: File) {
    const form = new FormData();
    form.append("uploadId", uploadId);
    form.append("image", file, file.name);
    return request<{ uploadId: string }>("/activities/" + activityId + "/receipt-images", { method: "POST", body: form });
  },
  receiptImage(activityId: string, receiptId: string) {
    return request<{ url: string }>("/activities/" + activityId + "/receipts/" + receiptId + "/image");
  },
  createReceipt(activityId: string, input: Record<string, unknown>) {
    return request<ApiReceipt>(`/activities/${activityId}/receipts`, { method: "POST", body: JSON.stringify(input) });
  },
  async transcribe(chunks: Blob[], recorderMimeType: string, signal?: AbortSignal) {
    // Firefox can leave recorder.mimeType empty when it produces Ogg audio.
    const audio = new Blob(chunks, { type: chunks[0]?.type || recorderMimeType });
    checkUploadSize(audio, "Tệp ghi âm");
    const form = new FormData();
    form.append("audio", audio, "recording");
    form.append("language", "vi");
    return request<{ transcript: string; language: string }>("/ai/transcribe", { method: "POST", body: form, signal });
  },
  assistantTurn(input: AssistantTurn, signal: AbortSignal) {
    return request<AssistantReply>("/ai/assistant/turn", { method: "POST", body: JSON.stringify(input), signal });
  },
  agentTurn(input: {
    intent: Intent; text: string;
    context: {
      people: string[]; activityTitle?: string;
      draft: { title: string; amountVnd: number | null; payer?: string; participants: string[] };
    };
  }, signal: AbortSignal) {
    return request<AgentPatch>("/ai/turn", { method: "POST", body: JSON.stringify(input), signal });
  },
  transcriptionSecret(signal: AbortSignal) {
    return request<{ clientSecret: string }>("/ai/realtime/transcription-secret", { method: "POST", signal });
  },
  realtimeClientSecret(signal?: AbortSignal) {
    return request<{ clientSecret: string; expiresAt: number | null; model: string }>("/ai/realtime/client-secret", { method: "POST", body: "{}", signal });
  },
  parseActivity(input: { prompt: string; groupId?: string; selectedMemberNames?: string[] }) {
    return request<ApiActivityDraft>("/ai/parse-activity", { method: "POST", body: JSON.stringify(input) });
  },
  async ocrReceipt(image: File, signal?: AbortSignal) {
    checkUploadSize(image, "Ảnh hóa đơn");
    const form = new FormData();
    form.append("image", image, image.name);
    return request<ApiReceiptDraft>("/ai/ocr-receipt", { method: "POST", body: form, signal });
  },
  parseReceiptText(transcript: string) {
    return request<ApiReceiptDraft>("/ai/parse-receipt-text", { method: "POST", body: JSON.stringify({ transcript }) });
  },
  splitItems(input: { instruction: string; items: unknown[]; members: unknown[] }) {
    return request<{ allocations: Array<{ itemId: string; participantIds: string[] }>; warnings: string[] }>("/ai/split-items", { method: "POST", body: JSON.stringify(input) });
  },
  updateReceipt(id: string, input: Record<string, unknown>) {
    return request<ApiReceipt>(`/receipts/${id}`, { method: "PATCH", body: JSON.stringify(input) });
  },
  updateGroup(id: string, input: Record<string, unknown>) {
    return request<ApiGroup>(`/groups/${id}`, { method: "PATCH", body: JSON.stringify(input) });
  },
  createPerson(input: { displayName: string; phone?: string; bank?: string; accountNumber?: string; accountHolder?: string }) {
    return request<ApiPerson>("/people", { method: "POST", body: JSON.stringify(input) });
  },
  updatePerson(id: string, input: Record<string, unknown>) {
    return request<ApiPerson>(`/people/${id}`, { method: "PATCH", body: JSON.stringify(input) });
  },
  markMemberPaid(activityId: string, memberId: string, expectedAmountDue?: number, clientRequestId?: string) {
    return request<{ ok: true }>(`/activities/${activityId}/settlements/mark-paid`, { method: "POST", body: JSON.stringify({ memberId, expectedAmountDue, clientRequestId }) });
  },
  sendZaloReminder(input: { activityId: string; memberId: string; text: string }) {
    return request<{ ok: boolean }>("/zalo/send-reminder", { method: "POST", body: JSON.stringify(input) });
  },
  previewPersonalReminders(activityId: string, input: ReminderSelection) {
    return request<{ recipients: ReminderRecipient[]; previewHash: string }>(
      `/zalo/activities/${activityId}/personal-reminders/preview`, { method: "POST", body: JSON.stringify(input) });
  },
  startPersonalReminders(activityId: string, input: ReminderSelection & { requestId: string; previewHash: string }) {
    return request<{ deliveries: ReminderDelivery[] }>(
      `/zalo/activities/${activityId}/personal-reminders`, { method: "POST", body: JSON.stringify(input) });
  },
  personalReminderStatus(activityId: string, requestId: string) {
    return request<{ deliveries: ReminderDelivery[] }>(`/zalo/activities/${activityId}/personal-reminders/${requestId}`);
  },
  createZaloGroupLinkCode(activityId: string, onlyIfMissing = false) {
    return request<{ command: string; expiresAt: string }>(`/zalo/activities/${activityId}/group-link-code`, { method: "POST", body: JSON.stringify({ onlyIfMissing }) });
  },
  unlinkZaloGroup(activityId: string, linkId: string) {
    return request<{ ok: true }>(`/zalo/activities/${activityId}/group-unlink`, { method: "POST", body: JSON.stringify({ linkId }) });
  },
  sendZaloGroupReminder(activityId: string, input: { requestId: string; linkId: string; previewHash: string }) {
    return request<ZaloGroupDelivery>(`/zalo/activities/${activityId}/group-reminder`, { method: "POST", body: JSON.stringify(input) });
  },
};

export type ZaloGroupState = { status: "unlinked" } | { status: "pending"; expiresAt: string }
  | { status: "linked"; linkId: string; text: string; previewHash: string };
type ZaloGroupDelivery = { status: "sending" | "unconfirmed" } | { status: "sent"; messageId: string }
  | { status: "failed"; message: string };

export interface ApiPerson { id: string; name: string; displayName: string; email?: string | null; phone?: string | null; bank?: string | null; accountNumber?: string | null; accountHolder?: string | null; }
export interface ApiMember extends ApiPerson { personId: string; initials: string; role: string; status: string; zaloLinked?: boolean; canLinkZalo?: boolean; }
export interface ApiGroup { id: string; name: string; description?: string | null; emoji?: string | null; memberCount: number; memberNames: string[]; members: ApiPerson[]; }
export interface ApiReceipt { id: string; code: string; title: string; merchantName?: string | null; amount: number; status: string; imageUrl?: string | null; hasImage?: boolean; purchasedAt?: string | null; updatedAt?: string; payerId: string; payerName: string; participantIds: string[]; shares?: ReceiptShare[]; items: ReceiptDraftLine[]; }
export interface ApiActivity { id: string; title: string; description?: string | null; status: string; startsAt?: string | null; totalCost: number; organizer: ApiPerson; totalMembers: number; members: ApiMember[]; invoiceCount: number; }
export interface ApiActivityDetail extends ApiActivity { bankName?: string | null; bankAccount?: string | null; bankHolder?: string | null; canSendZaloReminders?: boolean; canManagePaymentAccount?: boolean; zaloGroup?: ZaloGroupState; invoices: ApiReceipt[]; }
export type BalanceLine = { receiptId: string; receiptCode: string; itemId: string; name: string; totalAmount: number; participantCount: number; share: number };
export interface ApiSummary { breakdown?: BalanceLine[]; activityId: string; totalCost: number; paymentReady: boolean; canEditReceipts?: boolean; members: Array<ApiMember & { advancePaid: number; shouldPay: number; netBalance: number; amountPaid?: number; amountDue: number; paidStatus: string }>; settlements: ApiSettlement[]; settledCount: number; }
export interface ApiSettlement { id: string; debtorId: string; creditorId: string; amount: number; status: string; paidAt?: string | null; }
export interface ApiReceiptDraft {
  title: string;
  merchantName?: string | null;
  code?: string | null;
  purchasedAt?: string | null;
  amount: number;
  items: Array<{ name: string; amount: number }>;
  warnings: string[];
}
export interface ApiActivityDraft {
  title: string;
  description?: string;
  startsAt?: string | null;
  groupName?: string;
  dateRange?: string;
  icon?: string;
  status?: string;
  summaryTitle?: string;
  summaryDescription?: string;
  members: Array<{ name: string; personId?: string | null }>;
  receipts: Array<{ title: string; merchantName?: string | null; amount: number; payerName?: string | null; participantNames: string[]; items: Array<{ name: string; amount: number; participantNames: string[] }> }>;
  warnings: string[];
}
