'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { paymatesApi } from '../api';
import { systemPrompt } from './systemPrompt';
import { formatVndForSpeech } from './speechMoney';
import { isConfirmation, normalizeName } from './draft';
import { EMPTY_ACTIVITY_VOICE_DRAFT } from './activityDraft';
import type { AiInvoiceDraft, ActivityVoiceDraftPatch, ActivityVoiceWorkflowDraftPatch } from './activityDraft';

type Action = { action: string; payload: Record<string, unknown>; requestId?: string };
type WorkflowType = 'create_activity' | 'update_activity' | 'add_invoice' | 'update_invoice' | 'split_invoice' | 'resolve_clarification' | 'settlement' | 'send_reminder';
type Workflow = { type: WorkflowType; phase: 'collecting' | 'ready' | 'confirming'; activityId?: string; invoiceId?: string; question: string; missing: string[] };
type Context = { entryIntent: 'assistant' | 'create_activity'; screen: string; activities: any[]; groups: any[]; identities: any[]; selectedActivityId?: string; selectedInvoiceId?: string; invoiceDraft?: AiInvoiceDraft | null };
type ExecuteResult = { speech?: string; [key: string]: unknown };

function normalizeConfirmationText(value: string) {
  return value
    .toLowerCase()
    .replaceAll('đ', 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,!?;:()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isVoiceCancellation(text: string) {
  const value = normalizeConfirmationText(text);
  return /^(?:(?:toi|minh) )?(?:huy(?: bo| thao tac(?: nay)?| de xuat(?: nay)?)?|khong(?: dong y| xac nhan| thuc hien)?|bo qua|dung lai|cancel|no)(?: nhe)?$/.test(value);
}

function parseActionPayload(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function debugAgent(event: string, details: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV === 'development') console.debug(`[PayMates AI] ${event}`, details);
}

const tools = [
  { type: 'function', name: 'update_activity_draft', description: 'Chuẩn bị hoặc sửa bản nháp khi người dùng muốn lập hoạt động. Điền tiêu đề và danh sách thành viên đầy đủ đã biết. Kết quả cho biết dữ liệu thiếu hoặc đề xuất chờ duyệt.', parameters: { type: 'object', properties: { title: { type: ['string', 'null'] }, description: { type: ['string', 'null'] }, startsAt: { type: ['string', 'null'] }, memberNames: { type: ['array', 'null'], items: { type: 'string' } }, receipts: { type: ['array', 'null'], items: { type: 'object', properties: { title: { type: 'string' }, amount: { type: 'number' }, merchantName: { type: ['string', 'null'] }, payerName: { type: ['string', 'null'] }, participantNames: { type: 'array', items: { type: 'string' } }, items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, amount: { type: 'number' }, participantNames: { type: 'array', items: { type: 'string' } } }, required: ['name', 'amount', 'participantNames'], additionalProperties: false } } }, required: ['title', 'amount', 'merchantName', 'payerName', 'participantNames', 'items'], additionalProperties: false } } }, required: ['title', 'description', 'startsAt', 'memberNames', 'receipts'], additionalProperties: false } },
  { type: 'function', name: 'update_workflow_draft', description: 'Cập nhật dữ liệu voice đang stream trên màn hình nghiệp vụ hiện tại. Chỉ cập nhật frontend, không gọi API. Gọi sau open_action_surface và sau mỗi thông tin mới.', parameters: { type: 'object', properties: { surface: { type: 'string', enum: ['update_activity', 'add_invoice', 'update_invoice', 'split_invoice', 'resolve_clarification', 'settlement', 'send_reminder'] }, fields: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'], additionalProperties: false } }, missing: { type: 'array', items: { type: 'string' } } }, required: ['surface', 'fields', 'missing'], additionalProperties: false } },
  { type: 'function', name: 'open_action_surface', description: 'Mở đúng màn hình PayMates. Không dùng cho group hoặc identity.', parameters: { type: 'object', properties: { surface: { type: 'string', enum: ['update_activity', 'add_invoice', 'update_invoice', 'split_invoice', 'resolve_clarification', 'settlement', 'send_reminder'] }, activityId: { type: ['string', 'null'] }, invoiceId: { type: ['string', 'null'] } }, required: ['surface', 'activityId', 'invoiceId'], additionalProperties: false } },
  { type: 'function', name: 'propose_action', description: 'Tạo đề xuất ghi dữ liệu và chờ xác nhận. Payload phải là object dữ liệu hoàn chỉnh, không gọi API trực tiếp.', parameters: { type: 'object', properties: { action: { type: 'string' }, payload: { type: 'object', additionalProperties: true } }, required: ['action', 'payload'], additionalProperties: false } },
  { type: 'function', name: 'confirm_pending_action', description: 'Xác nhận đề xuất đang chờ.', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { type: 'function', name: 'cancel_pending_action', description: 'Hủy đề xuất đang chờ.', parameters: { type: 'object', properties: {}, additionalProperties: false } },
] as const;

function workflowFor(surface: string, activityId?: string, invoiceId?: string): Workflow {
  const labels: Record<string, [string, string[]]> = {
    update_activity: ['Đang cập nhật hoạt động', ['Thông tin cần thay đổi']],
    add_invoice: ['Đang thêm hóa đơn', ['Tên hóa đơn', 'Số tiền', 'Người trả tiền', 'Người tham gia']],
    update_invoice: ['Đang cập nhật hóa đơn', ['Trường cần thay đổi']],
    split_invoice: ['Đang chia hóa đơn', ['Hóa đơn cần chia', 'Quy tắc phân bổ']],
    resolve_clarification: ['Đang làm rõ hóa đơn', ['Phương án phân bổ']],
    settlement: ['Đang xử lý quyết toán', ['Người nợ', 'Số tiền cần thu']],
    send_reminder: ['Đang chuẩn bị nhắc thanh toán', ['Người nhận', 'Nội dung nhắc']],
  };
  const [label, missing] = labels[surface] || ['Đang xử lý yêu cầu', []];
  return { type: surface as WorkflowType, phase: 'collecting', activityId, invoiceId, question: missing[0] ? `Tôi cần biết: ${missing[0]}.` : 'Bạn muốn tiếp tục thao tác này không?', missing };
}

function AgentWaveform({ active }: { active: boolean }) {
  return <div className="flex h-8 items-center gap-1.5" aria-label={active ? 'Agent đang phát giọng nói' : 'Agent đang chờ'}>{[18, 28, 12, 34, 22, 38, 16, 30, 12].map((height, index) => <span key={index} className={`w-1.5 rounded-full bg-[#0d765f] transition-opacity ${active ? 'opacity-100' : 'opacity-35'}`} style={{ height, animation: active ? `agent-wave 900ms ease-in-out ${index * 80}ms infinite alternate` : undefined }} />)}</div>;
}

function AgentStage({
  image,
  userName,
  userTranscript,
  assistantTranscript,
  audioBlocked,
  onUseText,
  status,
  error,
  task,
  pending,
  expanded,
  setExpanded,
  disconnect,
  connect,
  confirmPending,
  cancelPending,
}: {
  image: string;
  userName: string;
  userTranscript: string;
  assistantTranscript: string;
  audioBlocked: boolean;
  onUseText: () => void;
  status: 'idle' | 'connecting' | 'listening' | 'processing' | 'speaking' | 'error';
  error: string;
  task: Workflow | null;
  pending: Action | null;
  expanded: boolean;
  setExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  disconnect: () => void;
  connect: () => Promise<void>;
  confirmPending: () => void;
  cancelPending: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (expanded) element.showModal();
    else element.show();
    return () => element.close();
  }, [expanded]);

  const active = status === 'processing' || status === 'speaking' || status === 'listening';
  const message = (audioBlocked ? 'Bấm vào cửa sổ để bật tiếng.' : error) || (status === 'processing' ? 'AI đang xử lý câu trả lời của bạn...' : pending ? 'Tôi đã chuẩn bị xong. Bạn xác nhận để tiếp tục nhé?' : task?.question || (assistantTranscript || `Xin chào ${userName}, tôi có thể giúp gì cho bạn?`));
  const statusLabel = status === 'processing' ? 'Đang xử lý' : status === 'speaking' ? 'Đang nói' : status === 'listening' ? 'Đang lắng nghe' : status === 'connecting' ? 'Đang kết nối' : status === 'error' ? 'Mất kết nối' : 'Đang chuẩn bị';

  return (
    <dialog ref={dialog} aria-labelledby="voice-agent-title" onCancel={(event) => { event.preventDefault(); disconnect(); }}
      className={`fixed inset-auto left-1/2 z-[51] m-0 w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-[28px] bg-transparent p-0 backdrop:bg-slate-950/35 ${expanded
        ? 'top-1/2 max-h-[90dvh] max-w-3xl -translate-y-1/2 overflow-y-auto'
        : 'top-20 max-w-[620px]'}`}>
    <div className="relative overflow-hidden rounded-[28px] border border-[#d8eee8] bg-[linear-gradient(115deg,#ffffff_0%,#f8fffd_58%,#effbf8_100%)] p-3 shadow-[0_20px_60px_rgba(0,70,59,0.16)] sm:p-5">
      <div className="pointer-events-none absolute -right-20 -top-28 h-64 w-64 rounded-full bg-[#c8f4e8]/50 blur-3xl" />
      <div className="relative flex items-center gap-4 sm:gap-7">
        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-[22px] border-2 border-[#b8e8dc] bg-[#003f35] shadow-[0_10px_28px_rgba(0,70,59,0.2)] sm:h-40 sm:w-40 sm:rounded-[26px]">
          <img src={image} alt="PayMates AI Assistant" className="h-full w-full object-cover" />
          <span className={`absolute bottom-2 right-2 h-3 w-3 rounded-full border-2 border-white ${status === 'error' ? 'bg-rose-500' : active ? 'bg-[#1fc59c] shadow-[0_0_0_5px_rgba(31,197,156,0.2)]' : 'bg-[#f1b84b]'}`} />
        </div>
        <div className="min-w-0 flex-1 self-stretch py-1 sm:py-2">
          <div className="flex items-start justify-between gap-3 border-b border-[#dcece8] pb-2">
            <div className="min-w-0"><div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-[#35b895]" /><h2 id="voice-agent-title" className="truncate text-xl font-semibold tracking-tight text-[#073f38] sm:text-[25px]">PayMates AI Assistant</h2></div><p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#5f8c83]">{statusLabel}</p></div>
            <div className="flex shrink-0 items-center gap-1"><button type="button" onClick={() => setExpanded((value) => !value)} className="rounded-xl p-2 text-[#5f8c83] transition-colors hover:bg-[#e8f8f3]" aria-label={expanded ? 'Thu nhỏ Agent' : 'Mở rộng Agent'}><span className="material-symbols-outlined text-[19px]">{expanded ? 'close_fullscreen' : 'open_in_full'}</span></button><button type="button" autoFocus onClick={disconnect} className="rounded-xl p-2 text-[#5f8c83] transition-colors hover:bg-rose-50 hover:text-rose-600" aria-label="Tắt Agent"><span className="material-symbols-outlined text-[19px]">close</span></button></div>
          </div>
          {expanded && <div className="min-h-[84px] space-y-2 py-3 sm:min-h-[104px]">
            <p className="break-words text-base leading-7 text-[#17253d] sm:text-xl">{message}</p>
            {userTranscript && <p className="break-words text-sm text-slate-600"><strong>Bạn:</strong> {userTranscript}</p>}
          </div>}
          {pending && <div className="flex flex-wrap items-center gap-2 border-t border-[#dcece8] py-3"><span className="text-sm font-semibold text-amber-800">Xác nhận thao tác này?</span><button type="button" onClick={confirmPending} className="rounded-xl bg-[#005344] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#003f35]">Xác nhận</button><button type="button" onClick={cancelPending} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Hủy</button></div>}
          <div className="flex flex-wrap items-center gap-2 border-t border-[#dcece8] pt-2"><button type="button" onClick={onUseText} className="mr-auto rounded-lg px-2 py-2 text-xs font-semibold text-[#00463b] hover:bg-[#e8f8f3]">Nhập bằng chữ</button><AgentWaveform active={active} />{(status === 'idle' || status === 'error') && <button type="button" onClick={() => void connect()} className="rounded-xl bg-[#005344] px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#003f35]">Kết nối lại</button>}</div>
        </div>
      </div>
    </div>
    <style jsx>{`@keyframes agent-wave { from { transform: scaleY(.55); opacity: .45; } to { transform: scaleY(1.15); opacity: 1; } }`}</style>
    </dialog>
  );
}

export function AiAgentDock({ context, userName, openRequest, onClose, onUseText, onOpenSurface, onExecuteAction, onActivityDraftPatch, onActivityDraftTranscript, onWorkflowDraftPatch }: { context: Context; userName: string; openRequest: number; onClose: () => void; onUseText: () => void; onOpenSurface: (surface: string, activityId?: string | null, invoiceId?: string | null) => void; onExecuteAction?: (action: Action) => Promise<unknown>; onActivityDraftPatch?: (patch: ActivityVoiceDraftPatch) => void; onActivityDraftTranscript?: (transcript: string) => void; onWorkflowDraftPatch?: (patch: ActivityVoiceWorkflowDraftPatch) => void }) {
  const [userTranscript, setUserTranscript] = useState('');
  const [assistantTranscript, setAssistantTranscript] = useState('');
  const transcriptFrame = useRef<number | undefined>(undefined);
  const partial = useRef({ user: '', assistant: '' });
  const [expanded, setExpanded] = useState(true);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'listening' | 'processing' | 'speaking' | 'error'>('idle');
  const [task, setTask] = useState<Workflow | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);
  const peer = useRef<RTCPeerConnection | null>(null);
  const channel = useRef<RTCDataChannel | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const contextRef = useRef(context);
  const onOpenSurfaceRef = useRef(onOpenSurface);
  const onExecuteActionRef = useRef(onExecuteAction);
  const onActivityDraftPatchRef = useRef(onActivityDraftPatch);
  const onActivityDraftTranscriptRef = useRef(onActivityDraftTranscript);
  const onWorkflowDraftPatchRef = useRef(onWorkflowDraftPatch);
  const pendingRef = useRef(pending);
  const spokenProposal = useRef<Action | null>(null);
  const activityDraft = useRef(EMPTY_ACTIVITY_VOICE_DRAFT);
  const connecting = useRef(false);
  const queuedSpeech = useRef<string | null>(null);
  const lastSpokenText = useRef('');
  const lastSpokenAt = useRef(0);
  const processedResponses = useRef(new Set<string>());
  const connectionGeneration = useRef(0);
  const audioElement = useRef<HTMLAudioElement | null>(null);
  const confirmationInFlight = useRef(false);
  const lastInvoiceDraftVersion = useRef<number | null>(null);
  contextRef.current = context;
  onOpenSurfaceRef.current = onOpenSurface;
  onExecuteActionRef.current = onExecuteAction;
  onActivityDraftPatchRef.current = onActivityDraftPatch;
  onActivityDraftTranscriptRef.current = onActivityDraftTranscript;
  onWorkflowDraftPatchRef.current = onWorkflowDraftPatch;
  pendingRef.current = pending;

  const send = useCallback((event: Record<string, unknown>) => { if (channel.current?.readyState === 'open') channel.current.send(JSON.stringify(event)); }, []);
  useEffect(() => {
    const draft = context.invoiceDraft;
    if (!draft || lastInvoiceDraftVersion.current === draft.version || channel.current?.readyState !== 'open') return;
    lastInvoiceDraftVersion.current = draft.version;
    const summary = JSON.stringify({ title: draft.title, merchantName: draft.merchantName, amount: draft.amount, payerId: draft.payerId, participantIds: draft.participantIds, items: draft.items, source: draft.source });
    send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `Hệ thống vừa nhận bản nháp hóa đơn từ ${draft.source === 'image' ? 'ảnh' : 'voice'}: ${summary}. Tiếp tục yêu cầu đang làm với dữ liệu mới. Dùng lại cách chia nếu người dùng đã chọn.` }] } });
    send({ type: 'response.create' });
  }, [context.invoiceDraft, send, status]);
  const playRemoteAudio = useCallback((remoteStream: MediaStream) => {
    if (!audioElement.current) {
      audioElement.current = new Audio();
      audioElement.current.autoplay = true;
      audioElement.current.setAttribute('playsinline', 'true');
      audioElement.current.volume = 1;
    }
    audioElement.current.srcObject = remoteStream;
    void audioElement.current.play().then(() => {
      setAudioBlocked(false);
    }).catch(() => {
      setAudioBlocked(true);
      setError('Trình duyệt đang chặn âm thanh. Hãy bấm vào màn hình để bật giọng AI.');
    });
  }, []);
  const speak = useCallback((text: string) => {
    const question = text.trim();
    if (!question) return;
    const now = Date.now();
    if (question === lastSpokenText.current && now - lastSpokenAt.current < 1500) return;
    lastSpokenText.current = question;
    lastSpokenAt.current = now;
    setError('');
    setStatus('speaking');
    if (channel.current?.readyState !== 'open') { queuedSpeech.current = question; return; }
    send({ type: 'response.create', response: {
      output_modalities: ['audio'],
      conversation: 'none',
      input: [],
      instructions: `Đọc nguyên văn chuỗi tiếng Việt sau, giữ nguyên số tiền viết bằng chữ và đơn vị đồng, rồi dừng. ${JSON.stringify(formatVndForSpeech(question))}`,
      tool_choice: 'none',
    } });
  }, [send]);

  const execute = useCallback(async (name: string, args: any, userConfirmed = false): Promise<ExecuteResult> => {
    if (name === 'propose_action') {
      const payload = parseActionPayload(args.payload);
      if (!payload) return { proposed: false, error: 'Payload đề xuất không hợp lệ.' };
      const action = { action: String(args.action).trim().toLowerCase().replace(/[-\s]+/g, '_'), payload };
      if (action.action === 'create_activity') return { proposed: false, error: 'Dùng update_activity_draft để tạo bản nháp hoạt động.' };
      const speech = 'Tôi đã chuẩn bị xong. Bạn xác nhận để thực hiện nhé?';
      debugAgent('propose_action', { action: action.action, payloadFields: Object.keys(payload) });
      pendingRef.current = action;
      setPending(action);
      setTask((current) => current ? { ...current, phase: 'confirming', question: speech } : current);
      return { proposed: true, action, speech };
    }
    if (name === 'update_activity_draft') {
      if (confirmationInFlight.current) return { updated: false };
      const current = activityDraft.current;
      const title = typeof args.title === 'string' ? args.title.trim() || current.title : current.title;
      const names = Array.isArray(args.memberNames) ? args.memberNames.flatMap((entry: unknown) => {
        if (typeof entry !== 'string' || !entry.trim()) return [];
        const mention = entry.trim();
        return [['tôi', 'mình', 'bản thân tôi'].includes(mention.toLocaleLowerCase('vi')) ? userName : mention];
      }) : [];
      const members = names.length
        ? Array.from(new Map<string, { name: string }>(names.map((member: string) => [normalizeName(member), { name: member }])).values())
        : current.members;
      const missing = [!title ? 'Tên hoạt động' : '', !members.length ? 'Thành viên' : ''].filter(Boolean);
      const question = !title ? 'Bạn muốn tạo hoạt động gì?' : !members.length ? 'Hoạt động này có những ai?'
        : `Tạo “${title}” với ${members.map(({ name }) => name).join(', ')} nhé?`;
      const draft = {
        ...current,
        title,
        members,
        description: typeof args.description === 'string' ? args.description : current.description,
        startsAt: typeof args.startsAt === 'string' ? args.startsAt : current.startsAt,
        transcript: partial.current.user || current.transcript,
        missing,
        phase: missing.length ? 'collecting' as const : 'confirming' as const,
      };
      const previous = pendingRef.current;
      const sameProposal = previous?.action === 'create_activity'
        && title === current.title && draft.description === current.description && draft.startsAt === current.startsAt
        && members.map(({ name }) => name).join('\n') === current.members.map(({ name }) => name).join('\n');
      if (sameProposal) return { updated: true, awaitingConfirmation: true, stop: true };
      if (!current.title && !current.members.length) {
        setExpanded(false);
        onOpenSurfaceRef.current('create_activity', null, null);
      }
      activityDraft.current = draft;
      const proposal = missing.length ? null : {
        action: 'create_activity',
        requestId: crypto.randomUUID(),
        payload: { title, memberNames: members.map(({ name }) => name), description: draft.description, startsAt: draft.startsAt },
      };
      pendingRef.current = proposal;
      setPending(proposal);
      setTask({ type: 'create_activity', phase: proposal ? 'confirming' : 'collecting', question, missing });
      onActivityDraftPatchRef.current?.(draft);
      return { updated: true, missing, awaitingConfirmation: !!proposal, speech: question };
    }
    if (name === 'update_workflow_draft') {
      const fields: Array<{ label: string; value: string }> = Array.isArray(args.fields)
        ? args.fields.filter((field: any) => typeof field?.label === 'string' && typeof field?.value === 'string').map((field: any) => ({ label: field.label.trim(), value: field.value.trim() }))
        : [];
      const patch: ActivityVoiceWorkflowDraftPatch = {
        surface: args.surface,
        fields,
        missing: Array.isArray(args.missing) ? args.missing.filter((value: unknown): value is string => typeof value === 'string') : [],
        phase: 'collecting',
      };
      onWorkflowDraftPatchRef.current?.(patch);
      return { updated: true, fields: fields.map((field) => field.label) };
    }
    if (name === 'confirm_pending_action') {
      if (!userConfirmed) return { confirmed: false, error: 'Cần người dùng xác nhận đề xuất.' };
      const action = pendingRef.current;
      if (confirmationInFlight.current) return { confirmed: false, speech: 'Tôi đang hoàn tất thao tác trước đó, bạn chờ một chút nhé.' };
      if (!action || !onExecuteActionRef.current) return { confirmed: false, speech: 'Hiện không có thao tác nào đang chờ xác nhận.' };
      confirmationInFlight.current = true;
      pendingRef.current = null;
      debugAgent('confirm_start', { action: action.action });
      try {
        const result = await onExecuteActionRef.current(action);
        setPending(null);
        if (action.action === 'create_activity') activityDraft.current = EMPTY_ACTIVITY_VOICE_DRAFT;
        setTask((current) => current ? { ...current, phase: 'ready', question: 'Đã hoàn tất thao tác.' } : current);
        debugAgent('confirm_success', { action: action.action });
        return { confirmed: true, result, speech: 'Đã hoàn tất thao tác.' };
      } catch (cause) {
        pendingRef.current = action;
        const message = cause instanceof Error ? cause.message : 'Không thể thực hiện thao tác đã xác nhận.';
        debugAgent('confirm_error', { action: action.action, message });
        onActivityDraftPatchRef.current?.({ phase: 'error', error: message });
        onWorkflowDraftPatchRef.current?.({ phase: 'error', error: message });
        return { confirmed: false, error: true, speech: `Thao tác chưa thực hiện được: ${message}` };
      } finally {
        confirmationInFlight.current = false;
      }
    }
    if (name === 'open_action_surface') { if (args.surface === 'create_activity') return { opened: false, error: 'Dùng update_activity_draft.' }; const next = workflowFor(String(args.surface), args.activityId || undefined, args.invoiceId || undefined); setTask(next); setExpanded(false); onOpenSurfaceRef.current(String(args.surface), args.activityId || null, args.invoiceId || null); return { opened: true, workflow: next.type, speech: next.question }; }
    if (name === 'cancel_pending_action') { pendingRef.current = null; setPending(null); setTask(null); activityDraft.current = EMPTY_ACTIVITY_VOICE_DRAFT; return { cancelled: true, speech: 'Đã hủy thao tác này.' }; }
    return { ok: false };
  }, [userName]);

  const confirmPending = useCallback(() => {
    void execute('confirm_pending_action', {}, true).then((result) => {
      if (result.speech) speak(result.speech);
      else if (channel.current?.readyState === 'open') send({ type: 'response.create' });
    });
  }, [execute, send, speak]);

  const cancelPending = useCallback(() => {
    void execute('cancel_pending_action', {}).then((result) => {
      if (result.speech) speak(result.speech);
    });
  }, [execute, speak]);

  const stopConnection = useCallback(() => {
    connectionGeneration.current += 1;
    if (channel.current?.readyState === 'open') send({ type: 'response.cancel' });
    channel.current?.close();
    peer.current?.close();
    stream.current?.getTracks().forEach((track) => track.stop());
    channel.current = null;
    peer.current = null;
    stream.current = null;
    connecting.current = false;
    queuedSpeech.current = null;
    processedResponses.current.clear();
    confirmationInFlight.current = false;
    lastSpokenText.current = '';
    lastSpokenAt.current = 0;
    if (audioElement.current) { audioElement.current.pause(); audioElement.current.srcObject = null; }
    if (transcriptFrame.current !== undefined) cancelAnimationFrame(transcriptFrame.current);
    transcriptFrame.current = undefined;
    partial.current = { user: '', assistant: '' };
  }, [send]);

  const connect = useCallback(async () => {
    if (peer.current || connecting.current) return;
    const generation = connectionGeneration.current;
    connecting.current = true; setStatus('connecting'); setError('');
    setAudioBlocked(false);
    setUserTranscript('');
    setAssistantTranscript('');
    let greeted = false;
    const updateTranscript = () => {
      if (transcriptFrame.current !== undefined) return;
      transcriptFrame.current = requestAnimationFrame(() => {
        transcriptFrame.current = undefined;
        setUserTranscript(partial.current.user);
        setAssistantTranscript(partial.current.assistant);
      });
    };
    try {
      const { clientSecret, model } = await paymatesApi.realtimeClientSecret(AbortSignal.timeout(10_000));
      if (generation !== connectionGeneration.current) return;
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        throw new Error('Trình duyệt này chưa hỗ trợ mic. Bạn có thể nhập bằng chữ.');
      }
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (generation !== connectionGeneration.current) { media.getTracks().forEach((track) => track.stop()); return; }
      stream.current = media;
      const pc = new RTCPeerConnection();
      peer.current = pc;
      media.getTracks().forEach((track) => pc.addTrack(track, media));
      pc.ontrack = (event) => { const remoteStream = event.streams[0]; if (remoteStream) playRemoteAudio(remoteStream); };
      const dc = pc.createDataChannel('oai-events'); channel.current = dc;
      dc.onopen = () => {
        const { entryIntent, screen, selectedActivityId, selectedInvoiceId, invoiceDraft, activities } = contextRef.current;
        const snapshot = {
          entryIntent, screen, userName,
          selectedActivityId: ['activity-detail', 'invoice-detail'].includes(screen) ? selectedActivityId : undefined,
          selectedInvoiceId: screen === 'invoice-detail' ? selectedInvoiceId : undefined,
          invoiceDraft, activities: activities.map((item) => ({
            id: item.id, title: item.title,
            invoices: item.invoices?.map((invoice: any) => ({ id: invoice.id, title: invoice.title, code: invoice.code })),
          })),
        };
        send({ type: 'session.update', session: { type: 'realtime', model, output_modalities: ['text'], instructions: systemPrompt, audio: { input: { turn_detection: { type: 'server_vad', silence_duration_ms: 650, create_response: false, interrupt_response: true }, transcription: { model: 'gpt-transcribe', language: 'vi' } } }, tools, tool_choice: 'auto' } });
        send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{
          type: 'input_text', text: `Dữ liệu phiên PayMates tại thời điểm mở: ${JSON.stringify(snapshot)}`,
        }] } });
        if (queuedSpeech.current) { const queued = queuedSpeech.current; queuedSpeech.current = null; speak(queued); }
      };
      dc.onmessage = async (event) => {
        let data: any;
        try { data = JSON.parse(event.data); } catch { return; }
        if (generation !== connectionGeneration.current) return;
        if (data.type === 'session.updated' && !greeted) {
          greeted = true;
          setStatus('speaking');
          send({ type: 'response.create', response: {
            output_modalities: ['audio'],
            instructions: `${systemPrompt}\n\nLượt mở phiên: Chào ngắn bằng tiếng Việt. Từ nút tạo, mời người dùng kể về hoạt động muốn lập. Ở màn chi tiết, có thể nhắc tên hoạt động đang xem. Ở tổng quan, mời họ nói điều cần giúp. Chỉ dùng dữ kiện hiện có.`,
            tool_choice: 'none',
          } });
        }
        if (data.type === 'input_audio_buffer.speech_started') {
          partial.current.user = '';
          spokenProposal.current = pendingRef.current;
          updateTranscript();
          setError('');
          setStatus('listening');
        }
        if (data.type === 'conversation.item.input_audio_transcription.delta') {
          partial.current.user += String(data.delta || '');
          updateTranscript();
        }
        if (data.type === 'conversation.item.input_audio_transcription.completed') {
          const transcript = String(data.transcript || '').trim();
          partial.current.user = transcript;
          updateTranscript();
          if (transcript) onActivityDraftTranscriptRef.current?.(transcript);
          if (pendingRef.current && pendingRef.current === spokenProposal.current && isConfirmation(transcript)) {
            setStatus('processing');
            const result = await execute('confirm_pending_action', {}, true);
            if (result.speech) speak(result.speech);
            else if (channel.current?.readyState === 'open') send({ type: 'response.create' });
            return;
          }
          if (pendingRef.current && isVoiceCancellation(transcript)) {
            const result = await execute('cancel_pending_action', {});
            if (result.speech) speak(result.speech);
            return;
          }
          if (transcript) {
            send({ type: 'conversation.item.create', item: {
              type: 'message', role: 'user', content: [{ type: 'input_text',
                text: `Bản chép lời tự động của đoạn audio ngay trước, có thể sai tên riêng: ${JSON.stringify(transcript)}`,
              }],
            } });
            send({ type: 'response.create' });
          } else setStatus('listening');
        }
        if (data.type === 'conversation.item.input_audio_transcription.failed') {
          setError('Chưa nghe rõ câu vừa rồi. Bạn nói lại giúp mình nhé.');
          setStatus('listening');
        }
        if (data.type === 'input_audio_buffer.speech_stopped') setStatus('processing');
        if (data.type === 'response.output_audio_transcript.delta') {
          if (!partial.current.assistant) setStatus('speaking');
          partial.current.assistant += String(data.delta || '');
          updateTranscript();
        }
        if (data.type === 'response.output_audio_transcript.done') {
          partial.current.assistant = String(data.transcript || partial.current.assistant);
          updateTranscript();
        }
        if (data.type === 'response.created') partial.current.assistant = '';
        if (data.type === 'output_audio_buffer.started') setStatus('speaking');
        if (data.type === 'output_audio_buffer.stopped' || data.type === 'output_audio_buffer.cleared') setStatus('listening');
        if (data.type === 'response.done' && data.response?.status === 'failed') {
          setError('Trợ lý chưa thể trả lời. Bạn có thể nói lại hoặc nhập bằng chữ.');
          setStatus('listening');
        }
        if (data.type === 'error' && !greeted) {
          setError(data.error?.message || 'Không thể khởi động phiên hội thoại.');
          setStatus('error');
        }
        if (data.type === 'response.done' && data.response?.status === 'completed') {
          const { id, output } = data.response;
          if (!Array.isArray(output) || processedResponses.current.has(id)) return;
          processedResponses.current.add(id);
          const calls = output.filter((item) => item?.type === 'function_call' && item.call_id);
          if (calls.length === 0) {
            const text = output.flatMap((item) => Array.isArray(item?.content) ? item.content : [])
              .filter((part) => part?.type === 'output_text')
              .map((part) => part.text).join(' ').trim();
            if (text) speak(text);
            return;
          }

          let speech = '';
          let stop = false;
          for (const call of calls) {
            let result: ExecuteResult;
            try {
              result = await execute(call.name, JSON.parse(call.arguments));
            } catch {
              result = { ok: false, error: 'Thông tin gửi cho công cụ không hợp lệ.' };
            }
            if (generation !== connectionGeneration.current) return;
            send({ type: 'conversation.item.create', item: {
              type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result),
            } });
            if (result.speech) speech = result.speech;
            stop ||= !!result.stop;
          }
          if (speech) speak(speech);
          else if (!stop) send({ type: 'response.create' });
          else setStatus('listening');
        }
      };
      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      const answer = await fetch(`https://api.openai.com/v1/realtime/calls?model=${encodeURIComponent(model)}`, { method: 'POST', body: offer.sdp, signal: AbortSignal.timeout(12_000), headers: { Authorization: `Bearer ${clientSecret}`, 'Content-Type': 'application/sdp' } });
      if (generation !== connectionGeneration.current) { media.getTracks().forEach((track) => track.stop()); pc.close(); return; }
      if (!answer.ok) throw new Error(answer.status === 429 ? 'Voice AI đang quá tải, hãy thử lại sau.' : 'Không thể kết nối voice AI.');
      await pc.setRemoteDescription({ type: 'answer', sdp: await answer.text() });
    } catch (cause) {
      if (generation !== connectionGeneration.current) return;
      stopConnection();
      setError(cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? 'Bạn chưa cấp quyền microphone. Hãy cấp quyền hoặc nhập bằng chữ.'
        : cause instanceof Error ? cause.message : 'Voice AI chưa sẵn sàng.');
      setStatus('error');
    } finally {
      if (generation === connectionGeneration.current) connecting.current = false;
    }
  }, [execute, playRemoteAudio, send, speak, stopConnection, userName]);

  useEffect(() => {
    void connect();
    return stopConnection;
  }, [connect, stopConnection]);

  useEffect(() => { setExpanded(true); }, [openRequest]);

  useEffect(() => {
    const resumeAudio = () => {
      if (!audioElement.current?.srcObject) return;
      void audioElement.current.play().then(() => { setAudioBlocked(false); setError(''); }).catch(() => undefined);
    };
    window.addEventListener('pointerdown', resumeAudio, { passive: true });
    return () => window.removeEventListener('pointerdown', resumeAudio);
  }, []);
  const image = status === 'listening' ? '/assets/agent/listening.jpg' : status === 'speaking' ? '/assets/agent/smile.jpg' : status === 'error' ? '/assets/agent/agent.jpg' : '/assets/agent/normal.jpg';
  return <AgentStage image={image} userName={userName} userTranscript={userTranscript} assistantTranscript={assistantTranscript}
    audioBlocked={audioBlocked} onUseText={onUseText} status={status} error={error} task={task} pending={pending} expanded={expanded}
    setExpanded={setExpanded} disconnect={onClose} connect={connect} confirmPending={confirmPending} cancelPending={cancelPending} />;
}
