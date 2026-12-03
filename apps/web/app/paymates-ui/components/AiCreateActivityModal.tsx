import React, { useEffect, useRef, useState } from 'react';
import { buildCreateActivityDraft } from '../agent/createActivityDraft';
import { paymatesApi } from '../api';
import { formatVnd, getInitials } from '../data/seedData';
import type { Activity, SavedGroup, SavedIdentity } from '../types';

interface AiCreateActivityModalProps {
  onClose: () => void;
  initialPrompt?: string;
  userName: string;
  savedGroups: SavedGroup[];
  savedIdentities: SavedIdentity[];
  onCreateActivity: (activity: Activity, options: { groupId?: string; startsAt?: string }) => Promise<void>;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

type VoiceStatus = 'idle' | 'requesting' | 'recording' | 'transcribing';

const VOICE_STATUS_LABELS = {
  idle: '',
  requesting: 'Đang xin quyền dùng micro…',
  recording: 'Đang ghi âm. Bấm nút micro lần nữa để dừng.',
  transcribing: 'Đang chuyển ghi âm thành văn bản…',
};
const INPUT_CLASS = 'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container';
const SECONDARY_BUTTON = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60';
const PRIMARY_BUTTON = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary-container px-5 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-deep disabled:opacity-60';

const ICON_PATHS = {
  close: 'M6 18 18 6M6 6l12 12',
  mic: 'M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 0 3-3v-7.5a3 3 0 0 0-6 0v7.5a3 3 0 0 0 3 3Z',
  stop: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5h5v5h-5z',
  receipt: 'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2V3Zm4 6h6m-6 4h6m-6 4h3',
  upload: 'M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4',
  chevron: 'm6 9 6 6 6-6',
  person: 'M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2',
  loading: 'M12 3a9 9 0 1 1-9 9',
  check: 'm9 12.75 2.25 2.25L15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  sparkles: 'm9.813 15.904-.813 2.846-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09l2.847.814-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18 3v5m-2.5-2.5h5M19 15v6m-3-3h6',
};

function ModalIcon({ name, className = 'size-5' }: { name: keyof typeof ICON_PATHS; className?: string }) {
  return <svg aria-hidden="true" className={className + ' shrink-0'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={ICON_PATHS[name]} />
  </svg>;
}

function localDateTime(value?: string | null) {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value + 'T00:00';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
    : '';
}

function attachmentKey(file: File) {
  return [file.name, file.size, file.lastModified].join(':');
}

export function AiCreateActivityModal({
  onClose, initialPrompt = '', userName, savedGroups, savedIdentities, onCreateActivity, onNotify,
}: AiCreateActivityModalProps) {
  const ownerName = userName.trim() || 'Bạn';
  const [prompt, setPrompt] = useState(initialPrompt);
  const [groupId, setGroupId] = useState('');
  const [selectedNames, setSelectedNames] = useState<string[]>([]);
  const [customNames, setCustomNames] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [voice, setVoice] = useState<VoiceStatus>('idle');
  const [pending, setPending] = useState<'analyzing' | 'saving' | null>(null);
  const [review, setReview] = useState<Activity | null>(null);
  const [startsAt, setStartsAt] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const reviewRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const audioRef = useRef<{ stream: MediaStream; recorder?: MediaRecorder } | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    mounted.current = true;
    document.body.style.overflow = 'hidden';
    dialog?.showModal();
    return () => {
      mounted.current = false;
      dialog?.close();
      document.body.style.overflow = previousOverflow;
      const audio = audioRef.current;
      if (audio?.recorder) {
        audio.recorder.onstop = null;
        audio.recorder.onerror = null;
      }
      audio?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const hasReview = Boolean(review);
  useEffect(() => {
    if (hasReview) reviewRef.current?.focus();
  }, [hasReview]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const memberPool = [...new Set([...selectedNames, ...customNames, ...savedIdentities.map((person) => person.name)])]
    .filter((name) => name.toLowerCase() !== ownerName.toLowerCase());
  const query = memberSearch.trim().toLowerCase();
  const visibleNames = memberPool.filter((name) => name.toLowerCase().includes(query) ||
    savedIdentities.some((person) => person.name === name && person.phone.includes(query)));
  const canAnalyze = Boolean(prompt.trim() || files.length);
  const busy = pending !== null || voice !== 'idle';

  function clearReview() {
    setReview(null);
    setError('');
  }

  function requestClose() {
    if (pending) return;
    if (canAnalyze || review || selectedNames.length || groupId || newMemberName.trim() || voice !== 'idle') {
      setConfirmDiscard(true);
    } else {
      onClose();
    }
  }

  function addMember() {
    const name = newMemberName.trim();
    if (!name || name.toLowerCase() === ownerName.toLowerCase()) return;
    const known = memberPool.find((memberName) => memberName.toLowerCase() === name.toLowerCase());
    if (!known) setCustomNames((current) => [...current, name]);
    const selected = known || name;
    if (!selectedNames.includes(selected)) {
      setSelectedNames((current) => [...current, selected]);
      clearReview();
    }
    setMemberSearch('');
    setNewMemberName('');
  }

  async function toggleVoice() {
    if (voice === 'recording') {
      audioRef.current?.recorder?.stop();
      setVoice('transcribing');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Trình duyệt không hỗ trợ ghi âm. Bạn có thể nhập mô tả bằng bàn phím.');
      return;
    }

    setError('');
    setVoice('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      audioRef.current = { stream };
      const recorder = new MediaRecorder(stream);
      audioRef.current.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        audioRef.current = null;
        setVoice('transcribing');
        try {
          const result = await paymatesApi.transcribe(chunks, recorder.mimeType);
          if (!mounted.current) return;
          const transcript = result.transcript?.trim();
          if (!transcript) {
            setError('Không nghe rõ lời nói. Hãy thử ghi âm lại hoặc nhập mô tả.');
            return;
          }
          setPrompt((current) => [current.trim(), transcript].filter(Boolean).join(' '));
          clearReview();
        } catch (failure) {
          if (mounted.current) setError(failure instanceof Error ? failure.message : 'Không thể chuyển ghi âm thành văn bản.');
        } finally {
          if (mounted.current) setVoice('idle');
        }
      };
      recorder.onerror = () => {
        recorder.onstop = null;
        stream.getTracks().forEach((track) => track.stop());
        audioRef.current = null;
        setVoice('idle');
        setError('Ghi âm bị gián đoạn. Hãy thử lại.');
      };
      recorder.start();
      setVoice('recording');
    } catch {
      audioRef.current?.stream.getTracks().forEach((track) => track.stop());
      audioRef.current = null;
      if (!mounted.current) return;
      setVoice('idle');
      setError('Không thể truy cập micro. Hãy kiểm tra quyền dùng micro của trình duyệt.');
    }
  }

  async function analyze() {
    if (busy || !canAnalyze) return;
    const selectedMemberNames = [ownerName, ...selectedNames];
    setError('');
    setPending('analyzing');
    try {
      const [draft, uploads] = await Promise.all([
        paymatesApi.parseActivity({
          prompt: prompt.trim() || 'Tạo hoạt động từ các hóa đơn đã tải lên.',
          groupId: groupId || undefined,
          selectedMemberNames,
        }),
        Promise.all(files.map((file) => paymatesApi.ocrReceipt(file))),
      ]);
      setStartsAt(localDateTime(draft.startsAt));
      setWarnings([...new Set([...(draft.warnings ?? []), ...uploads.flatMap((upload) => upload.warnings ?? [])])]);
      setReview(buildCreateActivityDraft(draft, uploads, ownerName, selectedNames, savedIdentities,
        savedGroups.find((group) => group.id === groupId)?.name));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Không thể phân tích hoạt động.');
    } finally {
      setPending(null);
    }
  }

  async function save() {
    if (busy || !review?.title.trim()) return;
    const title = review.title.trim();
    setError('');
    setPending('saving');
    try {
      await onCreateActivity({ ...review, title }, {
        groupId: groupId || undefined,
        startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
      });
      onNotify('Đã tạo hoạt động “' + title + '”.', 'check_circle', 'success');
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Không thể lưu hoạt động.');
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <dialog
        ref={dialogRef}
        id="create-activity-modal"
        aria-labelledby="create-activity-title"
        className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%_-_1rem)] max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:max-h-[calc(100dvh-3rem)] sm:w-[calc(100%_-_3rem)] sm:rounded-3xl backdrop:bg-slate-900/55 backdrop:backdrop-blur-sm"
        onCancel={(event) => {
          event.preventDefault();
          requestClose();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) requestClose();
        }}
      >
        <div className="flex max-h-[inherit] flex-col">
          <header className="flex shrink-0 items-start gap-3 border-b border-slate-200 bg-surface px-4 py-4 sm:gap-3.5 sm:px-6">
            <div className="size-11 shrink-0 overflow-hidden rounded-xl border border-primary-container/20 bg-emerald-surface shadow-sm">
              <img src="/assets/agent/smile.jpg" alt="PayMates" className="size-full object-cover" />
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 id="create-activity-title" className="text-lg leading-tight font-bold sm:text-xl">Tạo hoạt động mới với AI</h2>
              <p className="mt-1 text-xs text-slate-600 sm:text-sm">Mô tả hoạt động hoặc tải hóa đơn để AI chuẩn bị bản nháp.</p>
            </div>
            <button type="button" aria-label="Đóng hộp thoại" onClick={requestClose} disabled={!!pending} className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50">
              <ModalIcon name="close" />
            </button>
          </header>

          <div className="custom-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-surface/60 p-3 sm:space-y-5 sm:p-6">
            {error && <p ref={errorRef} tabIndex={-1} role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800">{error}</p>}

            <section aria-label="Dữ liệu hoạt động" className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <label htmlFor="ai-activity-prompt" className="flex items-center gap-2 text-sm font-bold">
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary-container" />
                Mô tả hoạt động cho AI
              </label>
              <div className="relative">
                <textarea
                  id="ai-activity-prompt"
                  autoFocus
                  rows={3}
                  value={prompt}
                  disabled={!!pending}
                  onChange={(event) => {
                    setPrompt(event.target.value);
                    clearReview();
                  }}
                  placeholder="Ví dụ: Tối thứ Bảy đi ăn lẩu với An, Bình, Lan và Minh. Kiệt ứng 1.250.000 ₫ tiền lẩu, riêng Bình trả thêm 45.000 ₫ tiền trà đào."
                  className={'block resize-y bg-surface/60 py-3 pb-14 text-base leading-relaxed sm:text-sm ' + INPUT_CLASS}
                />
                <button
                  type="button"
                  aria-label={voice === 'recording' ? 'Dừng ghi âm' : 'Ghi âm mô tả'}
                  aria-pressed={voice === 'recording'}
                  disabled={!!pending || voice === 'requesting' || voice === 'transcribing'}
                  onClick={() => void toggleVoice()}
                  className={'absolute right-3 bottom-3 inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold text-white shadow-sm disabled:opacity-60 ' +
                    (voice === 'recording' ? 'bg-rose-700 hover:bg-rose-800' : 'bg-primary-container hover:bg-emerald-deep')}
                >
                  <ModalIcon name={voice === 'recording' ? 'stop' : 'mic'} />
                  {voice === 'recording' ? 'Dừng' : 'Nói'}
                </button>
              </div>
              <div role="status" className={voice === 'idle' ? 'sr-only' : 'flex items-center gap-2 text-xs font-medium text-slate-700'}>
                {voice === 'recording' && <span aria-hidden="true" className="size-2 rounded-full bg-rose-600 motion-safe:animate-pulse" />}
                {VOICE_STATUS_LABELS[voice]}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-slate-600">
                  <ModalIcon name="receipt" className="size-4 text-primary-container" />
                  {files.length ? files.length + ' ảnh hóa đơn đã chọn' : 'Đính kèm hóa đơn để AI đọc chi phí'}
                </span>
                <label className={'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-primary-container/35 px-3 text-xs font-bold text-primary-container hover:bg-emerald-surface focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary-container ' + (pending ? 'cursor-default opacity-60' : '')}>
                  <input
                    aria-label="Tải ảnh hóa đơn"
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={!!pending}
                    className="sr-only"
                    onChange={(event) => {
                      const nextFiles = Array.from(event.currentTarget.files ?? []);
                      event.currentTarget.value = '';
                      if (!nextFiles.length) return;
                      setFiles((current) => [...new Map([...current, ...nextFiles].map((file) => [attachmentKey(file), file])).values()]);
                      clearReview();
                    }}
                  />
                  <ModalIcon name="upload" className="size-4" />
                  Tải ảnh hóa đơn
                </label>
              </div>
              {files.length > 0 && (
                <ul className="space-y-2">
                  {files.map((file) => <ReceiptAttachment key={attachmentKey(file)} file={file} disabled={!!pending} onRemove={() => {
                    setFiles((current) => current.filter((item) => item !== file));
                    clearReview();
                  }} />)}
                </ul>
              )}

              <details className="group border-t border-slate-100 pt-2.5">
                <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 text-sm font-semibold text-slate-700 hover:text-primary-container [&::-webkit-details-marker]:hidden">
                  <span>Nhóm và thành viên <span className="ml-1 text-xs font-medium text-slate-500">({selectedNames.length + 1} đã chọn)</span></span>
                  <ModalIcon name="chevron" className="size-4 group-open:rotate-180" />
                </summary>
                <fieldset disabled={!!pending} className="space-y-3 py-2">
                  {savedGroups.length > 0 && <label className="grid gap-1 text-xs font-semibold text-slate-700">
                    Nhóm đã lưu
                    <select value={groupId} className={INPUT_CLASS} onChange={(event) => {
                      const id = event.target.value;
                      setGroupId(id);
                      const names = savedGroups.find((group) => group.id === id)?.memberNames ?? [];
                      setSelectedNames([...new Set(names.filter((name) => name.toLowerCase() !== ownerName.toLowerCase()))]);
                      clearReview();
                    }}>
                      <option value="">Chọn thành viên riêng</option>
                      {savedGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                    </select>
                  </label>}
                  <input type="search" aria-label="Tìm thành viên" placeholder="Tìm theo tên hoặc số điện thoại" value={memberSearch}
                    onChange={(event) => setMemberSearch(event.target.value)} className={INPUT_CLASS} />
                  <div className="custom-scrollbar max-h-36 overflow-y-auto rounded-xl border border-slate-200">
                    <div className="flex items-center gap-2 px-3 py-2 text-sm font-semibold text-primary-container">
                      <ModalIcon name="person" className="size-4" />
                      {ownerName} <span className="text-xs font-medium text-slate-500">(Bạn)</span>
                    </div>
                    {visibleNames.map((name) => (
                      <label key={name} className="flex cursor-pointer items-center gap-2 border-t border-slate-100 px-3 py-2 text-sm hover:bg-slate-50">
                        <input type="checkbox" className="size-4 accent-primary-container" checked={selectedNames.includes(name)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setSelectedNames((current) => checked ? [...current, name] : current.filter((value) => value !== name));
                            clearReview();
                          }} />{name}
                      </label>
                    ))}
                    {query && !visibleNames.length && <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-600">Không tìm thấy thành viên.</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input aria-label="Tên thành viên mới" placeholder="Tên thành viên mới" value={newMemberName} onChange={(event) => setNewMemberName(event.target.value)}
                      className={INPUT_CLASS + ' min-w-36 flex-1'} onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          addMember();
                        }
                      }} />
                    <button type="button" className={SECONDARY_BUTTON} onClick={addMember} disabled={!newMemberName.trim()}>Thêm thành viên</button>
                  </div>
                </fieldset>
              </details>
            </section>

            {review && <DraftReview activity={review} headingRef={reviewRef} startsAt={startsAt} warnings={warnings}
              identities={savedIdentities} disabled={!!pending}
              onTitleChange={(title) => setReview({ ...review, title })} onDateChange={setStartsAt} />}
          </div>

          <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:justify-end sm:px-6">
            <button type="button" disabled={!!pending} onClick={requestClose} className={SECONDARY_BUTTON}>Hủy</button>
            <button type="button" disabled={busy || (review ? !review.title.trim() : !canAnalyze)}
              onClick={() => void (review ? save() : analyze())} className={PRIMARY_BUTTON}>
              <ModalIcon name={pending ? 'loading' : review ? 'check' : 'sparkles'} className={pending ? 'size-5 motion-safe:animate-spin' : 'size-5'} />
              {pending === 'analyzing' ? 'AI đang phân tích…' : pending === 'saving' ? 'Đang tạo hoạt động…' : review ? 'Duyệt và tạo hoạt động' : 'Phân tích với AI'}
            </button>
          </footer>
        </div>
      </dialog>
      {confirmDiscard && <DiscardDraftDialog onBack={() => setConfirmDiscard(false)} onDiscard={onClose} />}
    </>
  );
}

function ReceiptAttachment({ file, disabled, onRemove }: { file: File; disabled: boolean; onRemove: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const previewUrl = URL.createObjectURL(file);
    setUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [file]);

  return <li className="flex items-center gap-3 rounded-xl border border-slate-200 bg-surface/70 p-2">
    {url && <img src={url} alt="" className="size-10 shrink-0 rounded-lg border border-slate-200 object-cover" />}
    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-700 sm:text-sm" title={file.name}>{file.name}</span>
    <button type="button" aria-label={'Xóa ảnh ' + file.name} disabled={disabled} onClick={onRemove} className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60">
      <ModalIcon name="close" className="size-4" />
    </button>
  </li>;
}

function DraftReview({ activity, headingRef, startsAt, warnings, identities, disabled, onTitleChange, onDateChange }: {
  activity: Activity;
  headingRef: React.Ref<HTMLHeadingElement>;
  startsAt: string;
  warnings: string[];
  identities: SavedIdentity[];
  disabled: boolean;
  onTitleChange: (title: string) => void;
  onDateChange: (date: string) => void;
}) {
  const payers = activity.members.filter((member) => member.advancePaid > 0);
  const knownNames = new Set(identities.map((person) => person.name.toLowerCase()));

  return <section aria-labelledby="activity-draft-heading" className="space-y-4 rounded-2xl border border-primary-container/25 bg-white p-4 shadow-sm sm:p-5">
    <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-emerald-surface text-primary-container"><ModalIcon name="check" className="size-4" /></span>
      <h3 id="activity-draft-heading" tabIndex={-1} ref={headingRef} className="font-bold">Bản nháp AI đã phân tích</h3>
    </div>
    <fieldset disabled={disabled} className="grid gap-3 rounded-xl border border-slate-200 bg-surface/70 p-3.5 sm:grid-cols-[minmax(0,1fr)_auto]">
      <label className="grid gap-1.5 text-xs font-semibold text-slate-600">
        Tên hoạt động
        <input value={activity.title} onChange={(event) => onTitleChange(event.target.value)} required className={INPUT_CLASS + ' font-semibold'} />
      </label>
      <label className="grid gap-1.5 text-xs font-semibold text-slate-600">
        Thời gian bắt đầu
        <input type="datetime-local" value={startsAt} onChange={(event) => onDateChange(event.target.value)} className={INPUT_CLASS} />
      </label>
    </fieldset>

    <div>
      <h4 className="text-sm font-bold">Thành viên tham gia <span className="font-medium text-slate-500">({activity.members.length} người)</span></h4>
      <ul className="mt-2 flex flex-wrap gap-2">
        {activity.members.map((member) => {
          const isOwner = member.role === 'organizer';
          const isNew = !isOwner && !knownNames.has(member.name.toLowerCase());
          const style = isOwner ? 'border-primary-container/30 bg-emerald-surface' : isNew ? 'border-dashed border-primary-container/50 bg-emerald-surface' : 'border-slate-200 bg-slate-50';
          return <li key={member.id} className={'inline-flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-semibold sm:text-sm ' + style}>
            <span aria-hidden="true" className={'grid size-6 shrink-0 place-items-center rounded-full text-[10px] ' + (isOwner ? 'bg-primary-container text-white' : 'bg-slate-200 text-slate-700')}>
              {getInitials(member.name)}
            </span>
            <span className="break-words">{member.name}</span>
            {isNew && <span className="shrink-0 text-[11px] font-medium text-primary-container">Mới</span>}
          </li>;
        })}
      </ul>
    </div>

    {activity.invoices.length > 0 && <div className="space-y-2.5">
      <h4 className="text-sm font-bold">Chi tiết khoản chi và chia tiền dự kiến</h4>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-surface p-3">
          <dt className="text-xs font-semibold text-slate-600">Tổng chi phí</dt>
          <dd className="text-right font-bold tabular-nums">{formatVnd(activity.totalCost)}</dd>
        </div>
        <div className="rounded-xl border border-slate-200 bg-surface p-3">
          <dt className="text-xs font-semibold text-slate-600">Người ứng tiền</dt>
          <dd className="mt-1 space-y-1 text-sm font-bold text-primary-container">
            {payers.map((member) => <div key={member.id} className="flex justify-between gap-2">
              <span>{member.name}</span><span className="shrink-0 tabular-nums">{formatVnd(member.advancePaid)}</span>
            </div>)}
          </dd>
        </div>
      </dl>
      <ul aria-label="Phần chi phí của từng thành viên" className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {activity.members.map((member) => <li key={member.id} className="flex justify-between gap-2 px-3.5 py-2.5 text-sm">
          <span className="flex flex-wrap items-center gap-1.5 font-medium text-slate-700">
            {member.name}
            {member.advancePaid > 0 && <span className="rounded-full bg-emerald-surface px-2 py-0.5 text-xs font-semibold text-primary-container">Đã ứng</span>}
          </span>
          <span className="shrink-0 font-bold tabular-nums">{formatVnd(member.shouldPay)}</span>
        </li>)}
      </ul>
      <details className="rounded-xl border border-slate-200 px-3.5 py-2">
        <summary className="cursor-pointer py-1 text-sm font-semibold text-primary-container">Xem {activity.invoices.length} hóa đơn</summary>
        <ul className="divide-y divide-slate-100 pt-1 text-sm">
          {activity.invoices.map((invoice) => <li key={invoice.id} className="space-y-2 py-2.5">
            <div className="flex justify-between gap-3">
              <div><div className="font-semibold">{invoice.title}</div><div className="mt-0.5 text-xs text-slate-600">Người ứng {invoice.payerName}</div></div>
              <span className="shrink-0 font-semibold tabular-nums">{formatVnd(invoice.amount)}</span>
            </div>
            {invoice.items.length > 0 && <ul className="space-y-1 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
              {invoice.items.map((item) => <li key={item.id} className="flex justify-between gap-2">
                <span>{item.name}</span><span className="shrink-0 tabular-nums">{formatVnd(item.amount)}</span>
              </li>)}
            </ul>}
          </li>)}
        </ul>
      </details>
    </div>}

    {warnings.length > 0 && <ul aria-label="Thông tin cần kiểm tra" className="list-disc space-y-1 rounded-xl bg-amber-50 py-3 pr-3 pl-8 text-xs text-amber-900">
      {warnings.map((warning) => <li key={warning}>{warning}</li>)}
    </ul>}
  </section>;
}

function DiscardDraftDialog({ onBack, onDiscard }: { onBack: () => void; onDiscard: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return <dialog ref={ref} role="alertdialog" aria-labelledby="discard-activity-title" aria-describedby="discard-activity-description"
    className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl backdrop:bg-slate-900/45"
    onCancel={(event) => {
      event.preventDefault();
      onBack();
    }}>
    <h3 id="discard-activity-title" className="text-lg font-bold text-slate-900">Bỏ bản nháp hiện tại?</h3>
    <p id="discard-activity-description" className="mt-2 text-sm text-slate-600">Dữ liệu chưa lưu của hoạt động này sẽ bị mất khi đóng.</p>
    <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button type="button" autoFocus onClick={onBack} className={SECONDARY_BUTTON}>Tiếp tục chỉnh sửa</button>
      <button type="button" onClick={onDiscard} className="min-h-11 rounded-xl bg-rose-700 px-4 py-2 text-sm font-bold text-white hover:bg-rose-800">Bỏ bản nháp</button>
    </div>
  </dialog>;
}
