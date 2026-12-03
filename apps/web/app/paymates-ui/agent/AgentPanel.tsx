import { useEffect, useRef, useState } from 'react';
import { ApiError, paymatesApi } from '../api';
import { AgentMic } from './AgentMic';
import { draftBlocker, emptyDraft, equalShares, isConfirmation, matchPeople, mergeAgentPatch, vndAmount } from './draft';
import type { Draft, Intent, PersonOption } from './draft';

type Message = { role: 'user' | 'assistant'; text: string };
type Saved = { activityId: string; invoiceId?: string };
type PendingSave = { key: string; draft: Draft };

const inputStyle = 'min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-[#00735f]';
const buttonStyle = 'min-h-10 rounded-lg px-3 text-sm font-semibold disabled:opacity-50';
const primaryStyle = `${buttonStyle} bg-[#00463b] text-white`;
const secondaryStyle = `${buttonStyle} text-[#00463b] bg-[#e4f3ee]`;
const currency = new Intl.NumberFormat('vi-VN');

export function AgentPanel({ intent, activity, actor, people, minimized, onMinimize, onClose, onOpenResult, onDetailedForm }: {
  intent: Intent;
  activity?: { id: string; title: string };
  actor: PersonOption;
  people: PersonOption[];
  minimized: boolean;
  onMinimize: () => void;
  onClose: () => void;
  onOpenResult: (result: Saved) => Promise<void>;
  onDetailedForm: (prompt: string, file?: File) => void;
}) {
  const invoice = intent === 'add_invoice';
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [status, setStatus] = useState<'idle' | 'extracting' | 'ocr' | 'saving'>('idle');
  const [error, setError] = useState('');
  const [needsRetry, setNeedsRetry] = useState(false);
  const [saved, setSaved] = useState<Saved>();
  const [file, setFile] = useState<File>();
  const [imageUrl, setImageUrl] = useState<string>();
  const [memberSearch, setMemberSearch] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const followTranscript = useRef(true);
  const work = useRef<AbortController | null>(null);
  const pending = useRef<PendingSave | null>(null);
  const saving = useRef(false);
  const revision = useRef(0);
  const voiceProposal = useRef<number | null>(null);
  const blocker = draftBlocker(draft, intent);
  const amount = vndAmount(draft.amount);
  const locked = status === 'saving' || needsRetry || Boolean(saved);
  const title = invoice ? 'Thêm hóa đơn bằng AI' : 'Tạo hoạt động bằng AI';

  useEffect(() => {
    const element = dialog.current;
    if (minimized) element?.close();
    else element?.showModal();
    return () => element?.close();
  }, [minimized]);

  useEffect(() => () => work.current?.abort(), []);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (transcript.current && followTranscript.current) {
      transcript.current.scrollTop = transcript.current.scrollHeight;
    }
  }, [messages.length]);

  function addMessage(role: Message['role'], text: string) {
    setMessages((current) => [...current, { role, text }]);
  }

  function edit(patch: Partial<Draft>) {
    if (locked || saving.current) return;
    work.current?.abort();
    work.current = null;
    pending.current = null;
    revision.current += 1;
    setStatus('idle');
    setError('');
    setDraft((current) => ({ ...current, ...patch }));
  }

  async function process(turn: string | File) {
    const message = typeof turn === 'string' ? turn.trim() : turn.name;
    if (!message || locked || saving.current) return;
    work.current?.abort();
    const request = new AbortController();
    work.current = request;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(24_000)]);
    setStatus(typeof turn === 'string' ? 'extracting' : 'ocr');
    setError('');
    addMessage('user', typeof turn === 'string' ? message : `Ảnh: ${message}`);
    if (typeof turn === 'string') setInput('');
    else setFile(turn);
    const started = performance.now();
    try {
      const patch = typeof turn === 'string'
        ? await paymatesApi.agentTurn({
          intent, text: message,
          context: {
            people: people.slice(0, 40).map(({ name }) => name),
            activityTitle: activity?.title,
            draft: {
              title: draft.title, amountVnd: amount,
              payer: people.find(({ id }) => id === draft.payerId)?.name,
              participants: [...people.filter(({ id }) => draft.participantIds.includes(id)).map(({ name }) => name), ...draft.newMemberNames, ...draft.unresolved].slice(0, 40),
            },
          },
        }, signal)
        : await paymatesApi.ocrReceipt(turn, signal).then((receipt) => ({
          title: receipt.title || null, merchantName: receipt.merchantName,
          amountVnd: receipt.amount > 0 ? receipt.amount : null,
        }));
      if (work.current !== request || request.signal.aborted) return;
      const next = mergeAgentPatch(draft, patch, intent, people, actor.id);
      pending.current = null;
      revision.current += 1;
      setDraft(next);
      addMessage('assistant', draftBlocker(next, intent) || 'Bản nháp đã sẵn sàng để kiểm tra và lưu.');
      performance.measure('paymates:agent:turn-to-draft', { start: started, end: performance.now() });
    } catch (cause) {
      if (work.current !== request || request.signal.aborted) return;
      setError(cause instanceof ApiError ? cause.message : 'Không thể xử lý lượt này. Bạn có thể gửi lại hoặc sửa bản nháp.');
      if (typeof turn === 'string') setInput((current) => current || message);
    } finally {
      if (work.current === request) {
        work.current = null;
        setStatus('idle');
      }
    }
  }

  async function confirm() {
    if (saving.current || saved || blocker || (invoice && !activity)) return;
    work.current?.abort();
    work.current = null;
    saving.current = true;
    setError('');
    setStatus('saving');
    const proposal = pending.current ?? { key: crypto.randomUUID(), draft };
    pending.current = proposal;
    const confirmed = proposal.draft;
    try {
      const result: Saved = invoice && activity
        ? {
          activityId: activity.id,
          invoiceId: (await paymatesApi.createReceipt(activity.id, {
            clientRequestId: proposal.key, title: confirmed.title.trim(),
            amount: vndAmount(confirmed.amount), merchantName: confirmed.merchantName.trim(),
            payerId: confirmed.payerId, participantIds: confirmed.participantIds,
          })).id,
        }
        : {
          activityId: (await paymatesApi.createActivity({
            clientRequestId: proposal.key, title: confirmed.title.trim(),
            personIds: confirmed.participantIds, newMemberNames: confirmed.newMemberNames,
          })).id,
        };
      setSaved(result);
      setNeedsRetry(false);
      addMessage('assistant', invoice ? 'Hóa đơn đã được lưu.' : 'Hoạt động đã được tạo.');
    } catch (cause) {
      const rejected = cause instanceof ApiError && cause.status >= 400 && cause.status < 500;
      setNeedsRetry(!rejected);
      setError(rejected ? cause.message : 'Chưa nhận được kết quả lưu. Bấm Kiểm tra lại để truy vấn cùng mã xác nhận.');
    } finally {
      saving.current = false;
      setStatus('idle');
    }
  }

  function close() {
    if (!saving.current && !needsRetry) onClose();
  }

  function selectPerson(id: string) {
    edit({ participantIds: draft.participantIds.includes(id)
      ? draft.participantIds.filter((value) => value !== id)
      : [...draft.participantIds, id] });
  }

  function resolve(mention: string, id: string) {
    edit({
      unresolved: draft.unresolved.filter((value) => value !== mention),
      participantIds: id ? [...new Set([...draft.participantIds, id])] : draft.participantIds,
    });
  }

  const names = new Map(people.map((person) => [person.id, person.name]));
  const filtered = memberSearch.trim() ? people.filter(({ name }) => name.toLowerCase().includes(memberSearch.trim().toLowerCase())) : people;
  const lastTurn = messages.findLast(({ role }) => role === 'user')?.text || '';
  const statusText = status === 'extracting' ? 'Đang hiểu yêu cầu…' : status === 'ocr' ? 'Đang đọc ảnh…' : status === 'saving' ? 'Đang lưu…' : '';
  return (
    <dialog ref={dialog} aria-labelledby="agent-title"
      onCancel={(event) => { event.preventDefault(); close(); }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-none w-full max-w-none rounded-t-2xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/30 sm:inset-y-0 sm:left-auto sm:right-0 sm:h-dvh sm:max-w-lg sm:rounded-none">
      <div className="grid h-[min(92dvh,56rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:h-full">
        <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 id="agent-title" className="font-headline text-lg font-bold text-[#00463b]">Trợ lý AI</h2>
            <p className="text-sm text-slate-600">{title}</p>
            {activity && <p className="text-sm text-slate-600">{activity.title}</p>}
          </div>
          <div className="flex gap-2">
            <button type="button" className={buttonStyle} onClick={onMinimize}>Thu gọn</button>
            <button type="button" className={secondaryStyle} disabled={locked && !saved} onClick={close}>Đóng</button>
          </div>
        </header>

        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-3">
          <div role="log" aria-label="Hội thoại" ref={transcript}
            className={messages.length ? 'mb-4 max-h-44 space-y-2 overflow-y-auto' : undefined}
            onScroll={(event) => {
              const target = event.currentTarget;
              followTranscript.current = target.scrollHeight - target.scrollTop - target.clientHeight < 24;
            }}>
            {messages.map((message, index) => <div key={index}
              className={`rounded-lg px-3 py-2 text-sm ${message.role === 'user' ? 'bg-[#e4f3ee]' : 'bg-slate-100'}`}>
              <span className="font-semibold">{message.role === 'user' ? 'Bạn' : 'PayMates'}</span>
              <p className="whitespace-pre-wrap break-words">{message.text}</p>
              {message.role === 'user' && !message.text.startsWith('Ảnh: ') && !locked && (
                <button type="button" className="text-xs font-semibold text-[#00463b]" onClick={() => {
                  setInput(message.text);
                  composer.current?.focus();
                }}>Sửa lời đã gửi</button>
              )}
            </div>)}
          </div>

          <fieldset disabled={locked} className="min-w-0 space-y-3">
            <legend className="mb-2 text-sm font-bold">Bản nháp</legend>
            {imageUrl && <details className="rounded-lg bg-slate-100 p-2 text-sm">
              <summary className="cursor-pointer font-semibold">Ảnh hóa đơn</summary>
              <img src={imageUrl} alt="Ảnh hóa đơn đã chọn" className="mt-2 max-h-48 w-full rounded object-contain" />
            </details>}
            <label className="block text-sm font-medium">
              {invoice ? 'Tên hóa đơn' : 'Tên hoạt động'}
              <input className={inputStyle} maxLength={160} value={draft.title} onChange={(event) => edit({ title: event.target.value })} />
            </label>
            {invoice && (
              <>
                <label className="block text-sm font-medium">Tổng tiền (₫)
                  <input className={inputStyle} inputMode="numeric" maxLength={10} value={draft.amount} onChange={(event) => edit({ amount: event.target.value })} />
                </label>
                <label className="block text-sm font-medium">Người trả{draft.payerMention ? ` · AI nghe “${draft.payerMention}”` : ''}
                  <select className={inputStyle} value={draft.payerId} onChange={(event) => edit({ payerId: event.target.value, payerMention: '' })}>
                    <option value="">Chọn người trả</option>
                    {people.map((person) => <option key={person.id} value={person.id}>{person.name}{person.phone ? ` · ${person.phone.slice(-4)}` : ''}</option>)}
                  </select>
                </label>
              </>
            )}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <strong className="text-sm">{invoice ? 'Chia đều cho' : 'Thành viên tham gia'}</strong>
                {invoice && people.length > 0 && <button type="button" className={secondaryStyle}
                  onClick={() => edit({ participantIds: people.map(({ id }) => id), unresolved: [] })}>Cả nhóm</button>}
              </div>
              {people.length > 8 && <input className={inputStyle} aria-label="Tìm thành viên" placeholder="Tìm thành viên"
                value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} />}
              <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                {filtered.map((person) => <button key={person.id} type="button"
                  aria-pressed={draft.participantIds.includes(person.id)}
                  className={`${buttonStyle} ${draft.participantIds.includes(person.id) ? 'bg-[#00463b] text-white' : 'bg-slate-100 text-slate-800'}`}
                  onClick={() => selectPerson(person.id)}>
                  {person.name}{person.phone && people.some((other) => other.id !== person.id && other.name === person.name) ? ` · ${person.phone.slice(-4)}` : ''}
                </button>)}
                {draft.newMemberNames.map((name) => <button key={name} type="button" className={secondaryStyle}
                  onClick={() => edit({ newMemberNames: draft.newMemberNames.filter((value) => value !== name) })}>{name} · Thành viên mới ×</button>)}
              </div>
            </div>
            {draft.unresolved.map((mention) => {
              const matches = matchPeople(mention, people, actor.id);
              return <label key={mention} className="block rounded-lg bg-amber-50 p-2 text-sm">
                {mention}
                <select className={inputStyle} value="" onChange={(event) => {
                  if (event.target.value) resolve(mention, event.target.value);
                }}>
                  <option value="">Chọn thành viên</option>
                  {(matches.length ? matches : people).map((person) => <option key={person.id} value={person.id}>
                    {person.name}{person.phone ? ` · ${person.phone.slice(-4)}` : ''}
                  </option>)}
                </select>
                {!invoice && matches.length === 0 && <button type="button" className={secondaryStyle} onClick={() => edit({
                  newMemberNames: [...new Set([...draft.newMemberNames, mention])],
                  unresolved: draft.unresolved.filter((value) => value !== mention),
                })}>Thêm {mention} vào danh bạ</button>}
                <button type="button" className={buttonStyle} onClick={() => resolve(mention, '')}>Bỏ tên này</button>
              </label>;
            })}
            {invoice && amount !== null && draft.participantIds.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-slate-100 p-3 text-sm" aria-label="Số tiền mỗi người">
                {equalShares(amount, draft.participantIds).map((share) => (
                  <li className="flex justify-between gap-2" key={share.id}><span>{names.get(share.id)}</span><span>{currency.format(share.amount)} ₫</span></li>
                ))}
              </ul>
            )}
          </fieldset>
        </div>
        <footer className="space-y-2 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {statusText && <p role="status" className="text-sm text-[#00463b]">{statusText}</p>}
          {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700">
            {error}
            {file && !locked && status === 'idle' && <button type="button" className={secondaryStyle}
              onClick={() => void process(file)}>Đọc lại ảnh</button>}
          </div>}
          {saved ? (
            <button type="button" className={primaryStyle} onClick={() => void onOpenResult(saved).catch(() => {
              setError('Dữ liệu đã lưu. Bấm mở lại để tải kết quả.');
            })}>{invoice ? 'Mở hóa đơn' : 'Mở hoạt động'}</button>
          ) : (
            <>
              {!locked && (
                <form onSubmit={(event) => { event.preventDefault(); void process(input); }} className="space-y-2">
                  <div className="flex items-start gap-2">
                    <textarea ref={composer} rows={2} maxLength={4000} value={input}
                      onChange={(event) => setInput(event.target.value)}
                      className={inputStyle} aria-label="Yêu cầu cho PayMates"
                      placeholder={invoice ? 'Cà phê 185k, Lan trả, chia đều cả nhóm' : 'Tạo chuyến Đà Lạt cùng Lan và Bình'} />
                    <button type="submit" className={primaryStyle} disabled={!input.trim()}>Gửi</button>
                  </div>
                  <div className="flex flex-wrap items-start gap-2">
                    {!minimized && <AgentMic disabled={status !== 'idle'}
                      onStart={() => { voiceProposal.current = blocker || status !== 'idle' ? null : revision.current; }}
                      onTranscript={(text, final) => {
                        if (isConfirmation(text)) {
                          addMessage('user', text);
                          if (final && status === 'idle' && voiceProposal.current === revision.current && !blocker) void confirm();
                          else setError('Hãy kiểm tra và xác nhận bản nháp đang hiển thị.');
                        } else if (input.trim() || !final) setInput([input.trim(), text].filter(Boolean).join(' ').slice(0, 4000));
                        else void process(text.slice(0, 4000));
                      }} />}
                    {invoice && <label className={`${secondaryStyle} inline-flex cursor-pointer items-center focus-within:outline-2`}>
                      Đọc ảnh<input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,image/gif"
                        onChange={(event) => {
                          const selected = event.target.files?.[0];
                          event.target.value = '';
                          if (selected) void process(selected);
                        }} />
                    </label>}
                    <button type="button" className={buttonStyle} onClick={() => onDetailedForm(
                      input.trim() || (lastTurn.startsWith('Ảnh: ') ? '' : lastTurn), file
                    )}>Biểu mẫu chi tiết</button>
                  </div>
                </form>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {blocker && <span role="status" className="text-sm text-slate-600">{blocker}</span>}
                <button type="button" className={`${primaryStyle} ml-auto`} disabled={!!blocker || status !== 'idle'}
                  onClick={() => void confirm()}>
                  {needsRetry ? 'Kiểm tra lại' : invoice ? 'Xác nhận lưu hóa đơn' : 'Xác nhận tạo hoạt động'}
                </button>
              </div>
            </>
          )}
        </footer>
      </div>
    </dialog>
  );
}
