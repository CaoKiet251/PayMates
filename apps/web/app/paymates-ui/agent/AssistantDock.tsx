'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, paymatesApi } from '../api';
import type { ApiActivity, ApiActivityDetail, AssistantAction, AssistantCard, AssistantCreation, AssistantMessage, AssistantTurn } from '../api';
import { isConfirmation, normalizeName } from './draft';
import { useAssistantVoice } from './useAssistantVoice';

type Props = {
  actorId: string;
  entryIntent: AssistantTurn['entryIntent'];
  visibleActivityId?: string;
  visibleActivityTitle?: string;
  suspended: boolean;
  onClose: () => void;
  onOpenActivity: (id: string) => Promise<void>;
  onCreated: (activity: ApiActivity) => void;
  onActivityChanged: (id: string) => void;
  onAdvanced: () => void;
};

type Outcome = { label: string; detail?: string; activityId?: string; status: 'saved' | 'sent' | 'unknown' | 'failed' };
type Turn = { id: string; input?: string; confirmation?: string; reply?: string; context?: string; cards?: AssistantCard[]; outcome?: Outcome; action?: AssistantAction };
type Preview = { turnId: string; activityId: string; detail?: ApiActivityDetail; error?: boolean };
const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const outcomeLabels = { saved: 'Đã lưu', sent: 'Đã gửi', unknown: 'Chưa rõ kết quả', failed: 'Chưa hoàn tất' };
const followUp = 'Bạn muốn mình giúp gì tiếp?';

function savedCreation(key: string): AssistantCreation | undefined {
  try { return JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? undefined; }
  catch { return undefined; }
}

function ActivityPreview({ preview, onClose, onOpen }: { preview: Preview; onClose: () => void; onOpen: () => void }) {
  const { detail, error } = preview;
  return (
    <section aria-label="Xem nhanh hoạt động" className="min-w-0 rounded-2xl border border-[#d7e8e1] bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <h3 className="break-words font-semibold text-[#073f38]">{detail?.title ?? 'Chi tiết hoạt động'}</h3>
        <button type="button" className="shrink-0 text-sm text-[#005344] underline" onClick={onClose}>Đóng chi tiết</button>
      </div>
      {detail ? (
        <>
          <p className="mt-2 text-sm text-slate-600">{detail.members.filter(({ status }) => status !== 'removed').map(({ name }) => name).join(', ')}</p>
          <p className="mt-3 text-sm font-medium">{detail.invoices.length} hóa đơn · {vnd.format(detail.totalCost)}</p>
          <button type="button" className="mt-3 rounded-lg bg-[#e4f3ee] px-3 py-2 text-sm font-medium text-[#005344]" onClick={onOpen}>
            Mở trang hoạt động
          </button>
        </>
      ) : <p className="mt-2 text-sm text-slate-600" role="status">{error ? 'Chưa tải được chi tiết hoạt động.' : 'Đang tải chi tiết…'}</p>}
    </section>
  );
}

export function AssistantDock({ actorId, entryIntent, visibleActivityId, visibleActivityTitle, suspended, onClose, onOpenActivity, onCreated, onActivityChanged, onAdvanced }: Props) {
  const [textMode, setTextMode] = useState(false);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [expanded, setExpanded] = useState(true);
  const [input, setInput] = useState('');
  const [partial, setPartial] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const [proposal, setProposal] = useState<{ turnId: string; action: AssistantAction }>();
  const [retry, setRetry] = useState<{ turnId: string; action: AssistantAction }>();
  const storageKey = `paymates_assistant_creation_${actorId}`;
  const [pending, setPending] = useState(() => savedCreation(storageKey));

  const dialog = useRef<HTMLDialogElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const previewButton = useRef<HTMLButtonElement | null>(null);
  const followTranscript = useRef(true);
  const sessionId = useRef<string | undefined>(undefined);
  const referenced = useRef<string | undefined>(undefined);
  const referenceVersion = useRef(0);
  const history = useRef<Turn[]>([]);
  const active = useRef<AbortController | undefined>(undefined);
  const mutation = useRef<Promise<void> | null>(null);
  const pendingRef = useRef(pending);
  const pendingTurn = useRef<string | undefined>(undefined);
  const proposalRef = useRef(proposal);
  const spokenProposal = useRef<typeof proposal | null>(null);
  const heardInput = useRef(false);
  const mounted = useRef(false);
  const previewRequest = useRef<AbortController | null>(null);
  const textModeRef = useRef(textMode);
  const suspendedRef = useRef(suspended);
  textModeRef.current = textMode;
  suspendedRef.current = suspended;

  const voice = useAssistantVoice(!textMode && !suspended, {
    onStart: () => {
      spokenProposal.current = proposalRef.current ?? null;
      heardInput.current = true;
      active.current?.abort();
      setBusy(false);
      setError('');
      setPartial('');
    },
    onPartial: setPartial,
    onFinal: (text) => void submit(text, spokenProposal.current),
  }, connectionAttempt);

  function updateTurn(id: string, patch: Partial<Turn>) {
    if (!mounted.current) return;
    history.current = history.current.some((turn) => turn.id === id)
      ? history.current.map((turn) => turn.id === id ? { ...turn, ...patch } : turn)
      : [...history.current, { id, ...patch }];
    setTurns(history.current);
  }

  function focusActivity(id: string | undefined) {
    referenceVersion.current += 1;
    referenced.current = id;
  }

  function respond(id: string, reply: string, signal: AbortSignal) {
    if (!reply || signal.aborted || !mounted.current) return;
    updateTurn(id, { reply });
    if (!textModeRef.current && !suspendedRef.current) voice.speak(reply);
  }

  function requestTurn(kind: AssistantTurn['kind'], fields: Partial<AssistantTurn>, signal: AbortSignal, excludeInput?: string) {
    sessionId.current ??= crypto.randomUUID();
    const messages = history.current.flatMap((turn): AssistantMessage[] => {
      const input = turn.id === excludeInput ? undefined : turn.input;
      const fact = turn.confirmation ?? turn.context;
      const answer = turn.reply && fact && !turn.reply.includes(fact) ? `${fact}\n${turn.reply}` : turn.reply ?? fact;
      return [
        ...(input ? [{ role: 'user' as const, text: input }] : []),
        ...(answer ? [{ role: 'assistant' as const, text: answer }] : []),
      ];
    });
    return paymatesApi.assistantTurn({
      sessionId: sessionId.current, turnId: crypto.randomUUID(), entryIntent, visibleActivityId,
      referencedActivityId: referenced.current, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      kind, history: messages.slice(-12), ...fields,
    }, signal);
  }

  function setCurrentProposal(value?: typeof proposal) {
    proposalRef.current = value;
    setProposal(value);
  }

  function recordPending(value?: AssistantCreation) {
    const previousRequestId = pendingRef.current?.clientRequestId;
    pendingRef.current = value;
    if (mounted.current) setPending(value);
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else if (savedCreation(storageKey)?.clientRequestId === previousRequestId) sessionStorage.removeItem(storageKey);
    } catch { /* The dock can still retry during this session. */ }
  }

  function runMutation(work: () => Promise<void>) {
    if (mutation.current) return;
    setSaving(true);
    const operation = work();
    mutation.current = operation;
    void operation.finally(() => {
      mutation.current = null;
      if (mounted.current) setSaving(false);
    });
  }

  function create(creation: AssistantCreation, id: string, signal: AbortSignal) {
    if (signal.aborted) return;
    const before = referenceVersion.current;
    runMutation(async () => {
      pendingTurn.current = id;
      recordPending(creation);
      updateTurn(id, { outcome: undefined });
      const { continuation, ...payload } = creation;
      let activity: ApiActivity;
      try {
        activity = await paymatesApi.createActivity(payload, AbortSignal.timeout(12_000));
      } catch (cause) {
        const rejected = cause instanceof ApiError && cause.status < 500 && ![408, 429].includes(cause.status);
        if (rejected) recordPending();
        updateTurn(id, { outcome: { status: rejected ? 'failed' : 'unknown', label: creation.title,
          detail: rejected ? cause.message : 'Chưa nhận được phản hồi từ máy chủ.' } });
        return;
      }
      recordPending();
      onCreated(activity);
      if (!mounted.current) return;
      if (referenceVersion.current === before) focusActivity(activity.id);
      const label = activity.title;
      const detail = activity.members.map(({ name }) => name).join(', ');
      const confirmation = `Mình đã tạo “${label}” cho ${activity.members.length} thành viên rồi.`;
      updateTurn(id, { outcome: { status: 'saved', label, detail, activityId: activity.id }, context: confirmation });
      if (!continuation) {
        respond(id, `${confirmation} ${followUp}`, signal);
        return;
      }
      if (!signal.aborted) {
        updateTurn(id, { confirmation });
        if (!textModeRef.current && !suspendedRef.current) voice.speak(confirmation);
        setBusy(true);
        void continueTurn(id, continuation, signal, true);
      }
    });
  }

  function confirmAction(confirmed: { turnId: string; action: AssistantAction }, signal: AbortSignal) {
    const { action, turnId } = confirmed;
    if (signal.aborted || mutation.current) return;
    setCurrentProposal();
    setRetry(undefined);
    runMutation(async () => {
      updateTurn(turnId, { outcome: undefined, action: undefined });
      let phrase: string;
      try {
        if (action.kind === 'receipt') {
          await paymatesApi.createReceipt(action.activityId, {
            title: action.title, amount: action.amount, payerId: action.payerId, participantIds: action.participantIds,
            clientRequestId: action.requestId,
          });
          phrase = `Mình đã lưu hóa đơn “${action.title}”.`;
        } else if (action.kind === 'split') {
          await paymatesApi.updateReceipt(action.receiptId, { participantIds: action.participantIds, expectedUpdatedAt: action.expectedUpdatedAt });
          phrase = 'Mình đã lưu cách chia mới.';
        } else {
          await paymatesApi.sendZaloReminder({ activityId: action.activityId, memberId: action.memberId, text: action.text });
          phrase = 'Mình đã gửi lời nhắc qua Zalo.';
        }
      } catch (cause) {
        const failed = cause instanceof ApiError && cause.status < 500 && cause.status !== 408;
        const detail = failed ? cause.message : 'Chưa nhận được kết quả từ máy chủ.';
        updateTurn(turnId, { outcome: { status: failed ? 'failed' : 'unknown', label: action.label, detail, activityId: action.activityId },
          reply: undefined, context: detail });
        if (!failed && action.kind === 'receipt' && mounted.current) setRetry(confirmed);
        respond(turnId, detail, signal);
        return;
      }
      updateTurn(turnId, { outcome: { status: action.kind === 'reminder' ? 'sent' : 'saved', label: action.label,
        detail: action.kind === 'reminder' ? undefined : action.detail, activityId: action.activityId },
        reply: undefined, context: phrase });
      if (action.kind !== 'reminder') onActivityChanged(action.activityId);
      respond(turnId, `${phrase} ${followUp}`, signal);
    });
  }

  function startTurn() {
    active.current?.abort();
    const turn = new AbortController();
    active.current = turn;
    voice.interrupt();
    return turn;
  }

  async function continueTurn(id: string, message: string, signal: AbortSignal, afterCreation = false) {
    const started = performance.now();
    try {
      const result = await requestTurn('message', { text: message }, signal, afterCreation ? undefined : id);
      if (signal.aborted) return;
      if (result.focusId !== undefined) focusActivity(result.focusId ?? undefined);
      updateTurn(id, { cards: result.cards });
      if (result.creation && !afterCreation) {
        if (pendingRef.current) {
          setError('Kiểm tra kết quả hoạt động trước khi tạo thêm.');
          return;
        }
        create(result.creation, id, signal);
      } else if (result.action) {
        updateTurn(id, { action: result.action });
        setCurrentProposal({ turnId: id, action: result.action });
        respond(id, result.reply, signal);
      } else {
        respond(id, result.reply, signal);
      }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Trợ lý chưa xử lý được lượt vừa rồi.');
    } finally {
      if (!signal.aborted) {
        setBusy(false);
        performance.measure('paymates-assistant-turn', { start: started });
      }
    }
  }

  async function submit(text: string, voiceProposal: typeof proposal | null = proposalRef.current) {
    text = text.trim();
    if (!text) return;
    heardInput.current = true;
    const { signal } = startTurn();
    setPartial('');
    setInput('');
    setError('');

    if (proposalRef.current && voiceProposal === proposalRef.current && isConfirmation(text)) {
      confirmAction(proposalRef.current, signal);
      return;
    }
    const id = crypto.randomUUID();
    updateTurn(id, { input: text });
    if (proposalRef.current && ['huy', 'huy di', 'huy bo', 'khong luu', 'khong gui'].includes(normalizeName(text).replace(/[.!?]+$/, ''))) {
      setCurrentProposal();
      respond(id, 'Mình đã hủy thao tác này.', signal);
      return;
    }
    setCurrentProposal();
    setBusy(true);
    // The next utterance can arrive before the activity ID is acknowledged.
    await mutation.current;
    if (!signal.aborted) await continueTurn(id, text, signal);
  }

  function openPreview(turnId: string, activityId: string, trigger: HTMLButtonElement) {
    previewButton.current = trigger;
    focusActivity(activityId);
    previewRequest.current?.abort();
    const read = new AbortController();
    previewRequest.current = read;
    setPreview({ turnId, activityId });
    void paymatesApi.activity(activityId, read.signal).then((detail) => {
      if (!read.signal.aborted) setPreview({ turnId, activityId, detail });
    }).catch(() => {
      if (!read.signal.aborted) setPreview({ turnId, activityId, error: true });
    });
  }

  function closePreview() {
    previewRequest.current?.abort();
    setPreview(undefined);
    previewButton.current?.focus({ preventScroll: true });
  }

  function openFullActivity(activityId: string) {
    closePreview();
    setExpanded(false);
    void onOpenActivity(activityId).catch(() => { setExpanded(true); setError('Không mở được hoạt động.'); });
  }

  useEffect(() => {
    mounted.current = true;
    const greeting = new AbortController();
    active.current = greeting;
    const greetingId = crypto.randomUUID();
    const say = (reply: string) => {
      if (!heardInput.current) respond(greetingId, reply, greeting.signal);
    };
    const fallback = entryIntent === 'create_activity' ? 'Chào bạn, bạn muốn tạo hoạt động gì?'
      : visibleActivityTitle ? `Chào bạn, mình có thể giúp gì với “${visibleActivityTitle}”?` : 'Chào bạn, mình nghe đây.';
    const timer = window.setTimeout(() => {
      say(fallback);
      greeting.abort();
    }, 1800);
    void requestTurn('greeting', {}, greeting.signal).then(({ reply }) => say(reply || fallback)).catch(() => say(fallback))
      .finally(() => window.clearTimeout(timer));
    return () => {
      window.clearTimeout(timer);
      greeting.abort();
      active.current?.abort();
      previewRequest.current?.abort();
      mounted.current = false;
    };
    // The opening context is captured once per dock session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const element = dialog.current;
    if (!element || suspended) return;
    if (expanded) element.showModal();
    else element.show();
    return () => element.close();
  }, [expanded, suspended]);

  useLayoutEffect(() => {
    const element = transcript.current;
    if (element && followTranscript.current) element.scrollTop = element.scrollHeight;
  }, [turns, partial, expanded, preview]);

  const status = saving ? 'Đang lưu thay đổi' : busy ? 'Đang xử lý' : textMode ? 'Nhập bằng chữ'
    : { connecting: 'Đang kết nối', listening: 'Đang lắng nghe', speaking: 'Đang nói', error: 'Mic chưa sẵn sàng' }[voice.status];
  const image = voice.status === 'speaking' && !textMode ? 'smile' : 'listening';
  const previewPane = preview && <ActivityPreview preview={preview} onClose={closePreview} onOpen={() => openFullActivity(preview.activityId)} />;

  return (
    <dialog ref={dialog} aria-labelledby="assistant-title" onCancel={(event) => { event.preventDefault(); if (preview) closePreview(); else onClose(); }}
      className={`fixed inset-auto left-1/2 z-[51] m-0 w-[calc(100%-1.5rem)] -translate-x-1/2 overflow-hidden rounded-[28px] border border-[#d8eee8] bg-[#f8fffd] p-0 text-[#17253d] shadow-2xl backdrop:bg-slate-950/30 ${expanded
        ? `top-1/2 -translate-y-1/2 ${preview ? 'max-w-5xl' : 'max-w-3xl'}` : 'top-20 max-w-[620px]'}`}>
      <div className={`flex flex-col ${expanded ? 'h-[min(36rem,88dvh)]' : ''}`}>
        <header className="flex shrink-0 items-center gap-3 border-b border-[#dcece8] px-4 py-3 sm:px-6">
          <img src={`/assets/agent/${image}.jpg`} alt="" className="size-11 rounded-xl object-cover" />
          <div className="min-w-0 flex-1">
            <h2 id="assistant-title" className="truncate text-lg font-semibold text-[#073f38] sm:text-xl">Trợ lý PayMates</h2>
            <p className="text-sm text-[#436c63]" role="status">{status}</p>
          </div>
          <button type="button" className="px-1 py-2 text-sm sm:px-2" onClick={() => setExpanded(!expanded)}>{expanded ? 'Thu nhỏ' : 'Mở rộng'}</button>
          <button type="button" className="px-1 py-2 text-sm sm:px-2" onClick={onClose}>Đóng</button>
        </header>

        {expanded && (
          <>
            <div className={`grid min-h-0 flex-1 ${preview ? 'md:grid-cols-[minmax(0,1fr)_18rem]' : ''}`}>
              <div ref={transcript} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6"
                role="log" aria-label="Hội thoại" onScroll={(event) => {
                  const element = event.currentTarget;
                  followTranscript.current = element.scrollHeight - element.scrollTop - element.clientHeight < 28;
                }}>
                {turns.map((turn) => (
                  <div key={turn.id} className="space-y-2">
                    {turn.input && <p className="ml-auto w-fit max-w-[95%] break-words rounded-2xl rounded-br-md bg-[#e4f3ee] px-4 py-2.5 text-sm">
                      <span className="sr-only">Bạn: </span>{turn.input}
                    </p>}
                    {turn.cards?.map(({ label, detail, activityId, kind }, index) => (
                      <div key={index} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dcece8] bg-white px-3 py-2 text-sm">
                        <span><strong>{label}</strong>{detail && <span className="ml-2 text-slate-600">{detail}</span>}</span>
                        {activityId && <button type="button" className="text-[#005344] underline" onClick={(event) => openPreview(turn.id, activityId, event.currentTarget)}>Xem chi tiết</button>}
                        {kind === 'choose' && turn === turns.at(-1) && <button type="button" className="text-[#005344] underline" onClick={() => void submit(`Chọn phương án ${index + 1}, ${label}.`)}>Chọn người này</button>}
                      </div>
                    ))}
                    {turn.outcome && <div className={`assistant-outcome rounded-2xl border px-4 py-3 text-sm ${['saved', 'sent'].includes(turn.outcome.status)
                      ? 'border-[#addacf] bg-[#f0faf6]' : 'border-amber-200 bg-amber-50'}`}>
                      <p className="font-semibold text-[#005344]">{['saved', 'sent'].includes(turn.outcome.status) && <span aria-hidden="true">✓ </span>}{outcomeLabels[turn.outcome.status]}</p>
                      <div className="mt-1 flex flex-wrap items-end justify-between gap-2">
                        <div className="min-w-0 break-words">
                          <strong>{turn.outcome.label}</strong>
                          {turn.outcome.detail && <p className="text-slate-600">{turn.outcome.detail}</p>}
                        </div>
                        {turn.outcome.activityId && <button type="button" className="text-[#005344] underline" onClick={(event) => {
                          if (turn.outcome?.activityId) openPreview(turn.id, turn.outcome.activityId, event.currentTarget);
                        }}>Xem chi tiết</button>}
                        {retry?.turnId === turn.id && <button type="button" className="text-[#005344] underline" onClick={() => confirmAction(retry, startTurn().signal)}>Kiểm tra lại hóa đơn</button>}
                      </div>
                    </div>}
                    {turn.action && <section className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm">
                      <p className="font-semibold">{proposal?.turnId === turn.id ? 'Chờ duyệt' : 'Bản xem trước'} · {turn.action.label}</p>
                      <p className="mt-1 break-words text-slate-600">{turn.action.detail}</p>
                      {proposal?.turnId === turn.id && <div className="mt-2 flex gap-3">
                        <button type="button" className="rounded-lg bg-[#005344] px-3 py-2 text-white" onClick={() => confirmAction(proposal, startTurn().signal)}>
                          {proposal.action.kind === 'reminder' ? 'Gửi qua Zalo' : 'Xác nhận lưu'}
                        </button>
                        <button type="button" className="px-2 text-slate-700" onClick={() => setCurrentProposal()}>Hủy</button>
                      </div>}
                    </section>}
                    {preview?.turnId === turn.id && <div className="md:hidden">{previewPane}</div>}
                    {turn.confirmation && <p className="px-1 text-sm leading-relaxed sm:text-base">{turn.confirmation}</p>}
                    {turn.reply && <p className="max-w-[96%] break-words px-1 text-sm leading-relaxed sm:text-base">
                      <span className="sr-only">PayMates: </span>{turn.reply}
                    </p>}
                  </div>
                ))}
                {partial && <p aria-hidden="true" className="ml-auto w-fit max-w-[95%] break-words rounded-2xl bg-[#e4f3ee] px-4 py-2.5 text-sm text-slate-600">{partial}</p>}
              </div>
              {preview && <aside className="hidden min-h-0 overflow-auto border-l border-[#dcece8] p-3 md:block">{previewPane}</aside>}
            </div>

            <footer className="shrink-0 border-t border-[#dcece8] bg-[#f8fffd] px-4 py-3 sm:px-6">
              {(error || (!textMode && voice.error)) && <p className="mb-2 text-sm text-rose-800" role="alert">{error || voice.error}</p>}
              {pending && !saving && <button type="button" className="mb-2 rounded-lg bg-amber-100 px-3 py-2 text-sm" onClick={() => {
                const id = pendingTurn.current ?? crypto.randomUUID();
                setError('');
                create(pending, id, startTurn().signal);
              }}>Kiểm tra kết quả lưu</button>}
              {textMode && <form className="mb-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); void submit(input); }}>
                <input autoFocus aria-label="Nhập yêu cầu" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2" value={input}
                  maxLength={4000} onChange={(event) => { setInput(event.target.value); heardInput.current = true; }} />
                <button type="submit" disabled={!input.trim()} className="rounded-lg bg-[#005344] px-4 text-white disabled:opacity-50">Gửi</button>
              </form>}
              <div className="flex flex-wrap items-center gap-4 text-sm text-[#005344]">
                <button type="button" className="rounded-lg bg-[#e4f3ee] px-3 py-2 font-medium" onClick={() => { voice.interrupt(); setPartial(''); setTextMode(!textMode); }}>
                  {textMode ? 'Dùng microphone' : 'Nhập bằng chữ'}
                </button>
                {!textMode && voice.status === 'error' && <button type="button" onClick={() => setConnectionAttempt((count) => count + 1)}>Kết nối lại mic</button>}
                {!textMode && voice.error && voice.status !== 'error' && <button type="button" onClick={voice.resume}>Bật tiếng</button>}
                <button type="button" onClick={() => { startTurn(); setBusy(false); onAdvanced(); }}>Thao tác nâng cao</button>
              </div>
            </footer>
          </>
        )}
      </div>
      <style jsx>{`
        .assistant-outcome { animation: assistant-appear 180ms ease-out both }
        @keyframes assistant-appear { from { opacity: 0; transform: translateY(4px) } to { opacity: 1; transform: translateY(0) } }
        @media (prefers-reduced-motion: reduce) { .assistant-outcome { animation: none } }
      `}</style>
    </dialog>
  );
}
