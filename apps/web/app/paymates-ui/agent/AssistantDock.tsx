'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, paymatesApi } from '../api';
import type { ApiActivity, ApiActivityDetail, AssistantAction, AssistantCard, AssistantCreation, AssistantMessage, AssistantTurn, PreparedReminder, ReceiptImageRequest, ReceiptSearch } from '../api';
import { isConfirmation, normalizeName } from './draft';
import { ReceiptComposer, ReceiptImageReview, draftActivities, newReceiptDraft, patchReceipt, receiptBlocker, updateReceiptDraft } from './ReceiptComposer';
import type { ReceiptComposerActivity, ReceiptDraft } from './ReceiptComposer';
import { AssistantPayment, AssistantReminders } from './AssistantTransactions';
import { ZaloGroupReminderModal } from '../components/ZaloGroupReminderModal';
import { useAssistantVoice } from './useAssistantVoice';

type Props = {
  actorId: string;
  entryIntent: AssistantTurn['entryIntent'];
  visibleActivityId?: string;
  visibleActivityTitle?: string;
  visibleInvoiceId?: string;
  invoiceActivityId?: string;
  activities: ReceiptComposerActivity[];
  openRequest: number;
  suspended: boolean;
  onClose: () => void;
  onOpenActivity: (id: string, receiptId?: string) => Promise<void>;
  onCreated: (activity: ApiActivity) => void;
  onActivityChanged: (id: string) => void;
  onAdvanced: () => void;
};

type Outcome = { label: string; detail?: string; activityId?: string; receiptId?: string; canPrepareAgain?: boolean; status: 'saved' | 'sent' | 'unknown' | 'failed' };
type PendingReceipt = { id: string; draft: ReceiptDraft };
type Turn = { id: string; input?: string; confirmation?: string; reply?: string; context?: string; cards?: AssistantCard[]; outcome?: Outcome; action?: AssistantAction; receiptPage?: ReceiptSearch; imageRequest?: ReceiptImageRequest };
type Preview = { turnId: string; activityId: string; detail?: ApiActivityDetail; error?: boolean };
const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const outcomeLabels = { saved: 'Đã lưu', sent: 'Đã gửi', unknown: 'Chưa rõ kết quả', failed: 'Chưa hoàn tất' };
const followUp = 'Bạn muốn mình giúp gì tiếp?';
const maxTurnTextLength = 4000;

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

export function AssistantDock({ actorId, entryIntent, visibleActivityId, visibleActivityTitle, visibleInvoiceId, invoiceActivityId, activities, openRequest, suspended, onClose, onOpenActivity, onCreated, onActivityChanged, onAdvanced }: Props) {
  const [textMode, setTextMode] = useState(false);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [expanded, setExpanded] = useState(true);
  const [receipt, setReceipt] = useState<ReceiptDraft>();
  const [editingReceiptId, setEditingReceiptId] = useState<string>();
  const receiptRef = useRef<ReceiptDraft | undefined>(undefined);
  const ocr = useRef<AbortController | undefined>(undefined);
  const imageWork = useRef<Promise<void> | undefined>(undefined);
  const receiptFileInput = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const spokenReceipt = useRef<ReceiptDraft | null>(null);
  const [retryReceipt, setRetryReceipt] = useState<PendingReceipt>();
  const receiptStorageKey = `paymates_assistant_receipt_${actorId}`;
  const [groupReminder, setGroupReminder] = useState<string>();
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

  const voice = useAssistantVoice(!textMode && !suspended && expanded, {
    onStart: () => {
      spokenReceipt.current = receiptRef.current ?? null;
      spokenProposal.current = proposalRef.current ?? null;
      heardInput.current = true;
      active.current?.abort();
      setBusy(false);
      setError('');
      setPartial('');
    },
    onPartial: setPartial,
    onFinal: (text) => void submit(text, spokenProposal.current, spokenReceipt.current),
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
    const draft = receiptRef.current;
    const imageRequest = draft && history.current.findLast((turn) => turn.imageRequest?.draftId === draft.draftId)?.imageRequest;
    const activeDraft = draft && {
      draftId: draft.draftId, revision: draft.revision, activityId: draft.activityId,
      title: draft.title, amount: draft.amount !== null && draft.amount <= 2_147_483_647 ? draft.amount : null,
      payerId: draft.payerId, participantIds: draft.participantIds, shares: draft.shares, receiptImage: draft.receiptImage,
      pendingReceiptImage: imageRequest && { afterUpload: imageRequest.afterUpload },
      items: draft.items.filter((item) => item.name.trim() && item.amount <= 2_147_483_647),
    };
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
      sessionId: sessionId.current, turnId: crypto.randomUUID(), entryIntent, visibleActivityId, visibleInvoiceId, activeDraft,
      referencedActivityId: referenced.current, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      kind, history: messages.slice(-12), ...fields,
    }, signal);
  }

  function setDraft(value?: ReceiptDraft) {
    receiptRef.current = value;
    setReceipt(value);
  }

  function recordReceiptWrite(value?: PendingReceipt) {
    if (mounted.current) setRetryReceipt(value);
    try {
      if (!value) {
        sessionStorage.removeItem(receiptStorageKey);
      } else {
        const { file, ...draft } = value.draft;
        sessionStorage.setItem(receiptStorageKey, JSON.stringify({ id: value.id, draft }));
      }
    } catch {
      // A pending write can still be checked while the dock remains open.
    }
  }

  useEffect(() => {
    try {
      const previous = JSON.parse(sessionStorage.getItem(receiptStorageKey) ?? 'null') as PendingReceipt | null;
      if (previous?.id && previous.draft?.activityId) {
        setDraft(previous.draft);
        setRetryReceipt(previous);
      }
    } catch {
      // An unusable stored entry does not prevent opening a new session.
    }
  }, [receiptStorageKey]);

  function changeDraft(patch: Partial<ReceiptDraft>) {
    const current = receiptRef.current;
    if (!current || mutation.current || retryReceipt) return;
    if ('file' in patch && !patch.file) {
      ocr.current?.abort();
      patch = { ...patch, receiptImage: undefined };
    }
    if ('activityId' in patch && patch.activityId !== current.activityId && current.file) {
      patch = { ...patch, uploadId: crypto.randomUUID() };
    }
    setDraft(updateReceiptDraft(current, patch));
    setError('');
  }

  useEffect(() => {
    if (entryIntent === 'add_invoice' && !receiptRef.current) {
      setDraft(newReceiptDraft(invoiceActivityId ?? visibleActivityId ?? null));
    }
    setTextMode(false);
    setExpanded(true);
  }, [entryIntent, openRequest]);

  function attachReceiptImage(file: File) {
    if (mutation.current || retryReceipt) return;
    const draft = receiptRef.current;
    const requested = draft && history.current.findLast((turn) => turn.imageRequest?.draftId === draft.draftId);
    const { signal } = startTurn();
    heardInput.current = true;
    setBusy(false);
    const turnId = crypto.randomUUID();
    updateTurn(turnId, { input: 'Ảnh hóa đơn' });
    setEditingReceiptId(undefined);
    const task = readImage(file, turnId, signal, requested);
    imageWork.current = task;
    void task.finally(() => {
      if (imageWork.current === task) imageWork.current = undefined;
    });
  }

  async function readImage(file: File, turnId: string, signal: AbortSignal, requested?: Turn) {
    ocr.current?.abort();
    const current = receiptRef.current ?? newReceiptDraft(invoiceActivityId ?? visibleActivityId ?? referenced.current ?? null);
    const base = { ...current, file, receiptImage: undefined, uploadId: crypto.randomUUID(), warnings: [], revision: current.revision + 1 };
    setDraft(base);
    setCurrentProposal();
    setError('');
    setReading(true);
    const request = new AbortController();
    ocr.current = request;
    try {
      const read = await paymatesApi.ocrReceipt(file, AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]));
      const latest = receiptRef.current;
      if (request.signal.aborted || !latest || latest.draftId !== base.draftId || latest.file !== file) return;
      const date = read.purchasedAt ? new Date(read.purchasedAt) : undefined;
      const image = {
        title: read.title.slice(0, 160), merchantName: read.merchantName?.slice(0, 160), code: read.code?.slice(0, 80),
        purchasedAt: date && Number.isFinite(date.getTime()) ? date.toISOString() : undefined,
        amount: Number.isInteger(read.amount) && read.amount > 0 && read.amount <= 2_147_483_647 ? read.amount : null,
        warnings: (read.warnings ?? []).slice(0, 10).map((warning) => warning.slice(0, 300)),
      };
      const extractedItems = (read.items ?? []).slice(0, 100).map(({ name, amount }) => ({
        id: crypto.randomUUID(), name: name.slice(0, 160), amount, participantIds: latest.participantIds,
      }));
      const keepItems = latest.shares || latest.items !== base.items ||
        (latest.items.length && (!current.file || latest.items.some((item) => item.participantIds.length)));
      const next = updateReceiptDraft(latest, {
        title: latest.title || image.title, amount: latest.amount ?? image.amount ?? undefined,
        merchantName: image.merchantName, purchasedAt: image.purchasedAt,
        warnings: image.warnings, receiptImage: image, items: keepItems ? latest.items : extractedItems,
      });
      setDraft(next);
      const hasAmounts = image.amount !== null || extractedItems.length > 0;
      if (requested && hasAmounts) updateTurn(requested.id, { imageRequest: undefined });
      const facts = [image.title, image.amount !== null ? vnd.format(image.amount) : undefined,
        extractedItems.length ? `${extractedItems.length} món` : undefined].filter(Boolean);
      const recap = hasAmounts ? `Mình đã đọc ảnh. ${facts.join(' · ')}.`
        : 'Mình đã nhận ảnh nhưng chưa đọc được số tiền. Bạn có thể chọn ảnh rõ hơn hoặc nhập tay.';
      const activity = draftActivities(activities).find(({ id }) => id === next.activityId);
      const blocker = receiptBlocker(next, activity);
      const prompt = !activity ? 'Bạn chọn hoạt động muốn ghi hóa đơn nhé.'
        : !next.payerId ? 'Ai đã trả hóa đơn này, và bạn muốn chia cho những ai?'
        : blocker ?? 'Bạn kiểm tra rồi bấm Lưu hóa đơn, hoặc nói muốn đổi cách chia.';
      const afterUpload = requested?.imageRequest?.afterUpload;
      if (afterUpload && hasAmounts && !signal.aborted) {
        updateTurn(turnId, { confirmation: recap });
        setBusy(true);
        void continueTurn(turnId, afterUpload, signal);
      } else {
        updateTurn(turnId, { reply: `${recap} ${prompt}` });
        if (!signal.aborted && !textModeRef.current && !suspendedRef.current) voice.speak(`${recap} ${prompt}`);
      }
    } catch (cause) {
      if (!request.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Chưa đọc được ảnh. Hãy thử lại hoặc nhập tay.');
        updateTurn(turnId, { reply: 'Mình chưa đọc được ảnh này. Bạn có thể chọn ảnh khác hoặc nhập tay.' });
      }
    } finally {
      if (ocr.current === request) { ocr.current = undefined; setReading(false); }
    }
  }

  function confirmReceipt() {
    const current = receiptRef.current;
    if (!current || mutation.current || reading || busy) return;
    if (!retryReceipt && receiptBlocker(current, draftActivities(activities).find(({ id }) => id === current.activityId))) return;
    const pendingReceipt = retryReceipt ?? { id: crypto.randomUUID(), draft: current };
    const saved = pendingReceipt.draft;
    if (!saved.activityId) return;
    const activityId = saved.activityId;
    const resultTurn = pendingReceipt.id;
    setError('');
    runMutation(async () => {
      let uploading = Boolean(!retryReceipt && saved.file && saved.uploadId);
      try {
        if (!retryReceipt && saved.file && saved.uploadId) await paymatesApi.uploadReceiptImage(activityId, saved.uploadId, saved.file);
        uploading = false;
        recordReceiptWrite(pendingReceipt);
        const result = await paymatesApi.createReceipt(activityId, {
          title: saved.title.trim(), amount: saved.amount, payerId: saved.payerId,
          merchantName: saved.merchantName, purchasedAt: saved.purchasedAt, uploadId: saved.uploadId,
          shareImagePublicly: saved.shareImagePublicly, clientRequestId: pendingReceipt.id,
          participantIds: saved.items.length ? [...new Set(saved.items.flatMap((item) => item.participantIds))] : saved.participantIds,
          shares: saved.shares,
          items: saved.items.map(({ name, amount, participantIds, shares }) => ({ name: name.trim(), amount, participantIds, shares })),
        });
        recordReceiptWrite();
        setDraft(undefined);
        focusActivity(activityId);
        updateTurn(resultTurn, { outcome: { status: 'saved', label: result.title, activityId, receiptId: result.id } });
        onActivityChanged(activityId);
      } catch (cause) {
        const rejected = cause instanceof ApiError && cause.status < 500 && ![408, 429].includes(cause.status);
        const uncertain = !uploading && !rejected;
        recordReceiptWrite(uncertain ? pendingReceipt : undefined);
        if (rejected && saved.uploadId && !saved.file) {
          setDraft({ ...saved, uploadId: undefined, warnings: [...saved.warnings, 'Hãy chọn lại ảnh để đính kèm khi lưu.'] });
        }
        setError(cause instanceof Error ? cause.message : 'Chưa nhận được kết quả lưu. Hãy kiểm tra lại.');
      }
    });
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

  function executeAction(request: { turnId: string; action: AssistantAction }, signal: AbortSignal) {
    const { action, turnId } = request;
    if (signal.aborted || mutation.current) return;
    setCurrentProposal();
    setRetry(undefined);
    runMutation(async () => {
      updateTurn(turnId, { outcome: undefined, action: undefined });
      let phrase: string;
      let activityId = 'activityId' in action ? action.activityId : undefined;
      let receiptId: string | undefined;
      let afterFinish: PreparedReminder | undefined;
      try {
        if (action.kind === 'receipt') {
          const created = await paymatesApi.createReceipt(action.activityId, {
            title: action.title, amount: action.amount, payerId: action.payerId, participantIds: action.participantIds,
            clientRequestId: action.requestId,
          });
          receiptId = created.id;
          phrase = `Mình đã lưu hóa đơn “${action.title}”.`;
        } else if (action.kind === 'split') {
          await paymatesApi.updateReceipt(action.receiptId, { participantIds: action.participantIds, expectedUpdatedAt: action.expectedUpdatedAt, clientRequestId: action.requestId });
          phrase = 'Mình đã lưu cách chia mới.';
        } else if (action.kind === 'edit_receipt') {
          await paymatesApi.updateReceipt(action.receiptId, {
            expectedUpdatedAt: action.expectedUpdatedAt, clientRequestId: action.requestId,
            payerId: action.payerId, participantIds: action.participantIds, shares: action.shares, itemAllocations: action.itemAllocations, status: action.status,
          });
          receiptId = action.receiptId;
          phrase = 'Mình đã lưu thay đổi trên hóa đơn.';
        } else if (action.kind === 'finish_activity') {
          const result = await paymatesApi.finishActivity(action.activityId);
          afterFinish = result.paymentReady ? action.afterFinish : undefined;
          phrase = `Mình đã kết thúc “${action.detail}”.`;
          if (result.status === 'completed') phrase += ' Không còn khoản cần thu.';
          else if (!result.paymentReady) phrase += ' Bạn có thể xử lý các hóa đơn cần làm rõ trước khi thu tiền.';
          else if (afterFinish) phrase += ' Bạn xem trước nội dung và người nhận trước khi gửi qua Zalo.';
          else phrase += ' Bạn có thể xem bảng quyết toán.';
          if (receiptRef.current?.activityId === action.activityId) {
            phrase += ' Mình vẫn giữ bản nháp hóa đơn trong cuộc trò chuyện.';
          }
        } else if (action.kind === 'mark_paid') {
          await paymatesApi.markMemberPaid(action.activityId, action.memberId, action.expectedAmountDue, action.requestId);
          phrase = 'Mình đã ghi nhận khoản đã thu.';
        } else if (action.kind === 'add_member') {
          await paymatesApi.addActivityMember(action.activityId, action.personId);
          phrase = 'Mình đã thêm thành viên.';
        } else if (action.kind === 'create_from_group') {
          const created = await paymatesApi.createActivity({
            groupId: action.groupId, title: action.title, personIds: action.personIds, clientRequestId: action.requestId,
          });
          activityId = created.id;
          onCreated(created);
          focusActivity(created.id);
          phrase = 'Mình đã tạo hoạt động từ nhóm đã lưu.';
        } else return;
      } catch (cause) {
        const failed = cause instanceof ApiError && cause.status < 500 && cause.status !== 408;
        const detail = failed ? cause.message : 'Chưa nhận được kết quả từ máy chủ.';
        updateTurn(turnId, { outcome: { status: failed ? 'failed' : 'unknown', label: action.label, detail, activityId, canPrepareAgain: cause instanceof ApiError && ['RECEIPT_CHANGED', 'BALANCE_CHANGED'].includes(cause.code ?? '') },
          reply: undefined, context: detail });
        if (!failed && action.kind !== 'reminder' && mounted.current) setRetry(request);
        respond(turnId, detail, signal);
        return;
      }
      updateTurn(turnId, { outcome: { status: 'saved', label: action.label,
        detail: action.detail, activityId, receiptId },
        reply: undefined, context: phrase });
      if (activityId) onActivityChanged(activityId);
      if (afterFinish && !signal.aborted && mounted.current) {
        const nextTurnId = crypto.randomUUID();
        updateTurn(nextTurnId, { action: afterFinish });
        setCurrentProposal({ turnId: nextTurnId, action: afterFinish });
        if (afterFinish.kind === 'group_reminder') setGroupReminder(afterFinish.activityId);
      }
      respond(turnId, afterFinish ? phrase : `${phrase} ${followUp}`, signal);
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
      updateTurn(id, { cards: result.cards, receiptPage: result.receiptPage });
      if (result.receiptImageRequest) {
        if (retryReceipt) { respond(id, 'Hãy kiểm tra kết quả lưu hóa đơn trước khi chọn ảnh khác.', signal); return; }
        const request = result.receiptImageRequest;
        const current = receiptRef.current;
        if (request.draftId && request.draftId !== current?.draftId) return;
        const visibleTarget = invoiceActivityId ?? visibleActivityId ?? referenced.current;
        const targetId = request.activityId ?? draftActivities(activities).find(({ id }) => id === visibleTarget)?.id ?? null;
        const draft = current ?? newReceiptDraft(targetId);
        if (!current) setDraft(draft);
        else if (!current.activityId && targetId) setDraft(updateReceiptDraft(current, { activityId: targetId }));
        setCurrentProposal();
        const previous = history.current.findLast((turn) => turn.imageRequest?.draftId === draft.draftId);
        if (previous) updateTurn(previous.id, { imageRequest: undefined });
        updateTurn(id, { imageRequest: { ...request, draftId: draft.draftId } });
        respond(id, result.reply, signal);
      } else if (result.draftPatch) {
        const current = receiptRef.current;
        const next = current ?? newReceiptDraft(result.draftPatch.activityId ?? visibleActivityId ?? referenced.current ?? null);
        if (!result.draftPatch.draftId || current) {
          const patched = patchReceipt(next, result.draftPatch, activities.find(({ id }) => id === next.activityId));
          if (patched === next) {
            setError('Chưa áp dụng được cách chia. Hãy kiểm tra hoạt động, thành viên hoặc chọn cách chia theo tổng hay theo món.');
            return;
          }
          setDraft(patched);
          setCurrentProposal();
        }
        respond(id, result.reply, signal);
      } else if (result.creation && !afterCreation) {
        if (receiptRef.current) { respond(id, 'Hãy lưu hoặc bỏ hóa đơn đang soạn trước nhé.', signal); return; }
        if (pendingRef.current) {
          setError('Kiểm tra kết quả hoạt động trước khi tạo thêm.');
          return;
        }
        create(result.creation, id, signal);
      } else if (result.action?.kind === 'finish_activity') {
        executeAction({ turnId: id, action: result.action }, signal);
      } else if (result.action?.kind === 'receipt') {
        if (receiptRef.current) { respond(id, 'Hãy lưu hoặc bỏ hóa đơn đang soạn trước nhé.', signal); return; }
        const action = result.action;
        setDraft({ ...newReceiptDraft(action.activityId), title: action.title, amount: action.amount,
          payerId: action.payerId, participantIds: action.participantIds });
        setCurrentProposal();
        respond(id, result.reply, signal);
      } else if (result.action) {
        if (receiptRef.current) { respond(id, 'Hãy lưu hoặc bỏ hóa đơn đang soạn trước nhé.', signal); return; }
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

  async function submit(text: string, voiceProposal: typeof proposal | null = proposalRef.current, voiceDraft: ReceiptDraft | null | undefined = receiptRef.current) {
    text = text.trim();
    if (!text) return;
    heardInput.current = true;
    const { signal } = startTurn();
    setPartial('');
    setInput('');
    setError('');
    if (text.length > maxTurnTextLength) {
      setBusy(false);
      setError('Yêu cầu quá dài. Bạn chia thành nhiều câu ngắn rồi gửi lại nhé.');
      return;
    }

    if (receiptRef.current && isConfirmation(text)) {
      if (voiceDraft === receiptRef.current) confirmReceipt();
      else setError('Hãy kiểm tra phiên bản hóa đơn mới để lưu.');
      return;
    }
    if (proposalRef.current && voiceProposal === proposalRef.current && isConfirmation(text)) {
      const { kind } = proposalRef.current.action;
      if (!['group_reminder', 'personal_reminders', 'reminder'].includes(kind)) executeAction(proposalRef.current, signal);
      else setError('Hãy kiểm tra danh sách và bấm gửi qua Zalo.');
      return;
    }
    const id = crypto.randomUUID();
    updateTurn(id, { input: text });
    if (receiptRef.current && !mutation.current && !retryReceipt && ['huy', 'huy hoa don', 'bo ban nhap', 'khong luu'].includes(normalizeName(text).replace(/[.!?]+$/, ''))) {
      ocr.current?.abort();
      setDraft(undefined);
      respond(id, 'Mình đã bỏ bản nháp.', signal);
      return;
    }
    if (proposalRef.current && ['huy', 'huy di', 'huy bo', 'khong luu', 'khong gui'].includes(normalizeName(text).replace(/[.!?]+$/, ''))) {
      setCurrentProposal();
      respond(id, 'Mình đã hủy thao tác này.', signal);
      return;
    }
    setBusy(true);
    // The next utterance can arrive before the activity ID is acknowledged.
    await mutation.current;
    await imageWork.current;
    if (!signal.aborted) await continueTurn(id, text, signal);
  }

  async function moreReceipts(turn: Turn) {
    if (!turn.receiptPage) return;
    const { signal } = startTurn();
    setBusy(true);
    setError('');
    try {
      const result = await requestTurn('receipt_page', { receiptSearch: turn.receiptPage }, signal);
      if (!signal.aborted) updateTurn(turn.id, { cards: [...(turn.cards ?? []), ...result.cards], receiptPage: result.receiptPage });
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Chưa tải được hóa đơn.');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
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

  function openFullActivity(activityId: string, receiptId?: string) {
    closePreview();
    setExpanded(false);
    setTextMode(true);
    void onOpenActivity(activityId, receiptId).catch(() => { setExpanded(true); setError('Không mở được hoạt động.'); });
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
      ocr.current?.abort();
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
  }, [turns, partial, expanded, preview, receipt?.draftId]);

  const status = saving ? 'Đang lưu thay đổi' : reading ? 'Đang đọc ảnh hóa đơn' : busy ? 'Đang xử lý' : textMode ? 'Nhập bằng chữ'
    : { connecting: 'Đang kết nối', listening: 'Đang lắng nghe', speaking: 'Đang nói', error: 'Mic chưa sẵn sàng' }[voice.status];
  const micActive = !textMode && voice.status !== 'error';
  const imageRequestTurn = receipt && turns.findLast((turn) => turn.imageRequest?.draftId === receipt.draftId);
  const waitingForImage = imageRequestTurn && receipt && !receipt.file && !receipt.title &&
    receipt.amount === null && !receipt.items.length && !receipt.payerId;
  const image = voice.status === 'speaking' && !textMode ? 'smile' : 'listening';
  const previewPane = preview && <ActivityPreview preview={preview} onClose={closePreview} onOpen={() => openFullActivity(preview.activityId)} />;

  return (
    <dialog ref={dialog} aria-labelledby="assistant-title" onCancel={(event) => { event.preventDefault(); if (preview) closePreview(); else if (receiptRef.current) { setTextMode(true); setExpanded(false); } else onClose(); }}
      className={`fixed inset-auto left-1/2 z-[51] m-0 w-[calc(100%-1.5rem)] -translate-x-1/2 overflow-hidden rounded-[28px] border border-[#d8eee8] bg-[#f8fffd] p-0 text-[#17253d] shadow-2xl backdrop:bg-slate-950/30 ${expanded
        ? `top-1/2 -translate-y-1/2 ${preview ? 'max-w-5xl' : 'max-w-3xl'}` : 'top-20 max-w-[620px] max-md:hidden'}`}>
      <div className={`flex flex-col ${expanded ? 'h-[min(36rem,88dvh)]' : ''}`}>
        <header className="flex shrink-0 items-center gap-3 border-b border-[#dcece8] px-4 py-3 sm:px-6">
          <img src={`/assets/agent/${image}.jpg`} alt="" className="size-11 rounded-xl object-cover" />
          <div className="min-w-0 flex-1">
            <h2 id="assistant-title" className="truncate text-lg font-semibold text-[#073f38] sm:text-xl">Trợ lý PayMates</h2>
            <p className="text-sm text-[#436c63]" role="status">{status}</p>
          </div>
          <button type="button" className="px-1 py-2 text-sm sm:px-2" onClick={() => { setTextMode(expanded); setPartial(''); setExpanded(!expanded); }}>{expanded ? 'Thu nhỏ' : 'Mở rộng'}</button>
          <button type="button" className="px-1 py-2 text-sm sm:px-2" onClick={() => { if (receiptRef.current) { setTextMode(true); setExpanded(false); } else onClose(); }}>Đóng</button>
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
                    {turn.cards?.map(({ label, detail, activityId, receiptId, kind, memberId, choiceId }, index) => (
                      <div key={index} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dcece8] bg-white px-3 py-2 text-sm">
                        <span><strong>{label}</strong>{detail && <span className="ml-2 text-slate-600">{detail}</span>}</span>
                        {activityId && memberId && (kind === 'qr' || kind === 'link')
                          ? <AssistantPayment activityId={activityId} memberId={memberId} kind={kind} onSendQr={() => {
                              if (receiptRef.current) { setError('Hãy lưu hoặc bỏ hóa đơn đang soạn trước nhé.'); return; }
                              const id = crypto.randomUUID();
                              const action = { kind: 'personal_reminders' as const, activityId, memberId, includeQr: true,
                                requestId: id, label: 'Gửi ảnh VietQR qua Zalo', detail: label };
                              updateTurn(id, { action });
                              setCurrentProposal({ turnId: id, action });
                            }} />
                          : activityId && <button type="button" className="text-[#005344] underline" onClick={(event) => {
                            if (receiptId) void openFullActivity(activityId, receiptId);
                            else openPreview(turn.id, activityId, event.currentTarget);
                          }}>{receiptId ? 'Mở hóa đơn' : 'Xem chi tiết'}</button>}
                        {kind === 'choose' && turn === turns.at(-1) && <button type="button" className="text-[#005344] underline" onClick={() => void submit(`Chọn phương án ${index + 1}, ${label}${choiceId ? " (ID " + choiceId + ")" : ""}.`)}>Chọn</button>}
                      </div>
                    ))}
                    {turn.receiptPage && <button type="button" disabled={busy} className="text-sm text-[#005344] underline" onClick={() => void moreReceipts(turn)}>Xem thêm hóa đơn</button>}
                    {turn.outcome && <div className={`assistant-outcome rounded-2xl border px-4 py-3 text-sm ${['saved', 'sent'].includes(turn.outcome.status)
                      ? 'border-[#addacf] bg-[#f0faf6]' : 'border-amber-200 bg-amber-50'}`}>
                      <p className="font-semibold text-[#005344]">{['saved', 'sent'].includes(turn.outcome.status) && <span aria-hidden="true">✓ </span>}{outcomeLabels[turn.outcome.status]}</p>
                      <div className="mt-1 flex flex-wrap items-end justify-between gap-2">
                        <div className="min-w-0 break-words">
                          <strong>{turn.outcome.label}</strong>
                          {turn.outcome.detail && <p className="text-slate-600">{turn.outcome.detail}</p>}
                        </div>
                        {turn.outcome.activityId && <button type="button" className="text-[#005344] underline" onClick={(event) => {
                          if (turn.outcome?.activityId && turn.outcome.receiptId) void openFullActivity(turn.outcome.activityId, turn.outcome.receiptId);
                          else if (turn.outcome?.activityId) openPreview(turn.id, turn.outcome.activityId, event.currentTarget);
                        }}>{turn.outcome.receiptId ? 'Mở hóa đơn' : 'Xem chi tiết'}</button>}
                        {turn.outcome.canPrepareAgain && turn.input && <button type="button" className="text-[#005344] underline"
                          disabled={busy || saving} onClick={() => void submit(turn.input ?? '')}>Chuẩn bị bản duyệt mới</button>}
                        {retry?.turnId === turn.id && <button type="button" className="text-[#005344] underline" onClick={() => executeAction(retry, startTurn().signal)}>Kiểm tra kết quả</button>}
                      </div>
                    </div>}
                    {turn.action && <section className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm">
                      <p className="font-semibold">{proposal?.turnId === turn.id ? 'Chờ duyệt' : 'Bản xem trước'} · {turn.action.label}</p>
                      <p className="mt-1 break-words text-slate-600">{turn.action.detail}</p>
                      {proposal?.turnId === turn.id && (
                        proposal.action.kind === 'personal_reminders' || proposal.action.kind === 'reminder'
                          ? <AssistantReminders key={proposal.action.requestId} action={proposal.action} onCancel={() => setCurrentProposal()} />
                          : <div className="mt-2 flex gap-3">
                            <button type="button" disabled={saving || busy} className="rounded-lg bg-[#005344] px-3 py-2 text-white disabled:opacity-50" onClick={() => {
                              if (proposal.action.kind === 'group_reminder') setGroupReminder(proposal.action.activityId);
                              else executeAction(proposal, startTurn().signal);
                            }}>{proposal.action.kind === 'group_reminder' ? 'Xem nội dung Zalo' : 'Xác nhận lưu'}</button>
                            <button type="button" className="px-2 text-slate-700" onClick={() => setCurrentProposal()}>Hủy</button>
                          </div>
                      )}
                    </section>}
                    {preview?.turnId === turn.id && <div className="md:hidden">{previewPane}</div>}
                    {turn.confirmation && <p className="px-1 text-sm leading-relaxed sm:text-base">{turn.confirmation}</p>}
                    {turn.reply && <p className="max-w-[96%] break-words px-1 text-sm leading-relaxed sm:text-base">
                      <span className="sr-only">PayMates: </span>{turn.reply}
                    </p>}
                    {imageRequestTurn?.id === turn.id && <div className="flex flex-wrap gap-2">
                      <button type="button"
                        className="rounded-lg bg-[#005344] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        disabled={reading || saving || Boolean(retryReceipt)} onClick={() => receiptFileInput.current?.click()}>
                        {reading ? 'Đang đọc ảnh…' : 'Chọn ảnh hóa đơn'}
                      </button>
                      {waitingForImage && <button type="button" className="rounded-lg px-3 py-2 text-sm text-[#005344] underline"
                        onClick={() => updateTurn(turn.id, { imageRequest: undefined })}>Nhập tay</button>}
                    </div>}
                  </div>
                ))}
                {reading && <p className="text-sm text-slate-600" role="status">Đang đọc tổng tiền và từng món trong ảnh…</p>}
                {receipt && !waitingForImage && !reading && ((receipt.file || receipt.receiptImage) && editingReceiptId !== receipt.draftId
                  ? <ReceiptImageReview draft={receipt} activities={activities} busy={busy || saving} waitingForSave={Boolean(retryReceipt)}
                    onEdit={() => setEditingReceiptId(receipt.draftId)} onSave={confirmReceipt}
                    onSelectActivity={(activityId) => changeDraft({ activityId })} onChooseImage={() => receiptFileInput.current?.click()} />
                  : <ReceiptComposer draft={receipt} activities={activities} busy={busy || saving}
                    locked={Boolean(retryReceipt) || saving} onChange={changeDraft}
                    onDiscard={() => { ocr.current?.abort(); setDraft(undefined); setError(''); }}
                    onSave={confirmReceipt} onRead={attachReceiptImage} />)}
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
              <form className="mb-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); void submit(input); }}>
                <input aria-label="Nhập yêu cầu" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2" value={input}
                  maxLength={maxTurnTextLength} onChange={(event) => { setInput(event.target.value); heardInput.current = true; }} />
                <button type="submit" disabled={!input.trim()} className="rounded-lg bg-[#005344] px-4 text-white disabled:opacity-50">Gửi</button>
              </form>
              <div className="flex flex-wrap items-center gap-4 text-sm text-[#005344]">
                <button type="button" aria-label="Micro" aria-pressed={micActive}
                  title={micActive ? 'Tắt mic' : 'Bật mic'}
                  className={`grid size-11 place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005344] ${micActive ? 'bg-[#005344] text-white' : 'bg-[#e4f3ee] text-[#005344]'}`}
                  onClick={() => {
                    voice.interrupt();
                    setPartial('');
                    if (!textMode && voice.status === 'error') setConnectionAttempt((count) => count + 1);
                    else setTextMode(!textMode);
                  }}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="2.5" width="6" height="12" rx="3" />
                    <path d="M5.5 10v1a6.5 6.5 0 0 0 13 0v-1M12 17.5v4m-3 0h6" />
                    {!micActive && <path d="m3 3 18 18" className="stroke-[2.5]" />}
                  </svg>
                </button>
                {!textMode && voice.error && voice.status !== 'error' && <button type="button" onClick={voice.resume}>Bật tiếng</button>}
                <button type="button" className="rounded-lg bg-[#e4f3ee] px-3 py-2 font-medium disabled:opacity-50"
                  disabled={saving || Boolean(retryReceipt)} onClick={() => receiptFileInput.current?.click()}>Ảnh hóa đơn</button>
                <input ref={receiptFileInput} hidden type="file" accept="image/jpeg,image/png,image/webp,image/gif"
                  disabled={saving || Boolean(retryReceipt)} onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) attachReceiptImage(file);
                  }} />
                <button type="button" onClick={() => { startTurn(); setBusy(false); onAdvanced(); }}>Thao tác nâng cao</button>
              </div>
            </footer>
          </>
        )}
      </div>
      {groupReminder && <ZaloGroupReminderModal key={groupReminder} activityId={groupReminder} open onClose={() => setGroupReminder(undefined)} />}
      <style jsx>{`
        .assistant-outcome { animation: assistant-appear 180ms ease-out both }
        @keyframes assistant-appear { from { opacity: 0; transform: translateY(4px) } to { opacity: 1; transform: translateY(0) } }
        @media (prefers-reduced-motion: reduce) { .assistant-outcome { animation: none } }
      `}</style>
    </dialog>
  );
}
