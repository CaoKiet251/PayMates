import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, paymatesApi, type ZaloGroupState } from '../api';
import { activityShareUrl } from '../share-link';

const unconfirmed = 'Chưa xác nhận đã gửi. Kiểm tra trong nhóm Zalo trước khi gửi lại.';
const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50';
const primaryButton = buttonClass + ' bg-primary-container text-white hover:bg-emerald-deep';
const secondaryButton = buttonClass + ' border border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
const noticeStyles = {
  info: 'border-slate-200 bg-slate-50 text-slate-700',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  error: 'border-rose-200 bg-rose-50 text-rose-800',
};
const icons = {
  chat: 'M8 10h8M8 14h5M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-7l-4 3v-3H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
  close: 'm6 6 12 12M18 6 6 18',
  copy: 'M8 16H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2m-6 12h8a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2Z',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  check: 'm9 12.75 2.25 2.25L15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
};

function PopupIcon({ name, className = 'size-5' }: { name: keyof typeof icons; className?: string }) {
  return <svg aria-hidden="true" className={className + ' shrink-0'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>;
}

function CopyField({ value, label, onCopy, disabled, showLabel = false }: {
  value: string; label: string; onCopy: () => void; disabled: boolean; showLabel?: boolean;
}) {
  return <div className={'flex gap-2 rounded-xl border border-slate-200 bg-white p-2.5 ' + (showLabel ? 'flex-col items-start sm:flex-row sm:items-center' : 'items-center pl-3')}>
    <code className="min-w-0 flex-1 cursor-text text-xs wrap-anywhere text-slate-800">{value}</code>
    <button type="button" onClick={onCopy} disabled={disabled} title={label} aria-label={label}
      className={'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-surface text-primary-container hover:bg-primary-container/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container disabled:opacity-50 ' +
        (showLabel ? 'px-3 text-xs font-semibold' : 'w-11')}>
      <PopupIcon name="copy" className="size-4.5" />
      {showLabel && label}
    </button>
  </div>;
}

export function ZaloGroupReminderModal({ activityId, open, onClose }: { activityId: string; open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [group, setGroup] = useState<ZaloGroupState | null>(null);
  const [code, setCode] = useState<{ command: string; expiresAt: string } | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'success' | 'error' } | null>(null);

  const run = useCallback(async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : 'Không thể kết nối với Zalo Bot.', tone: 'error' });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const loadGroup = useCallback(async () => {
    const { zaloGroup } = await paymatesApi.activity(activityId);
    if (!zaloGroup) throw new Error('Chỉ người tổ chức mới có thể quản lý nhóm Zalo của hoạt động.');
    setGroup(zaloGroup);
    setCode((current) => zaloGroup.status === 'pending' && current?.expiresAt === zaloGroup.expiresAt ? current : null);
    return zaloGroup;
  }, [activityId]);

  const issueCode = useCallback(async (onlyIfMissing = false) => {
    const next = await paymatesApi.createZaloGroupLinkCode(activityId, onlyIfMissing);
    setCode(next);
    setGroup({ status: 'pending', expiresAt: next.expiresAt });
    setNotice(null);
  }, [activityId]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    dialog?.showModal();
    setNotice(null);
    void run(async () => {
      const latest = await loadGroup();
      if (latest.status !== 'unlinked') return;
      try {
        await issueCode(true);
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 409)) throw error;
        await loadGroup();
      }
    });
    return () => dialog?.close();
  }, [issueCode, loadGroup, open, run]);

  useEffect(() => {
    if (!open || group?.status !== 'pending') return;
    const onFocus = () => {
      if (document.hidden) return;
      void run(async () => {
        const latest = await loadGroup();
        if (latest.status === 'linked') setNotice({ text: 'Đã liên kết nhóm Zalo.', tone: 'success' });
      });
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [group?.status, loadGroup, open, run]);

  useEffect(() => {
    if (!open || !code) return;
    const timeout = window.setTimeout(() => setCode((current) => current === code ? null : current), Date.parse(code.expiresAt) - Date.now());
    return () => window.clearTimeout(timeout);
  }, [code, open]);

  if (!open) return null;

  const checkLink = () => run(async () => {
    const latest = await loadGroup();
    setNotice(latest.status === 'linked'
      ? { text: 'Đã liên kết nhóm Zalo.', tone: 'success' }
      : { text: 'Chưa nhận được mã liên kết từ nhóm Zalo.', tone: 'info' });
  });

  const send = (preview: Extract<ZaloGroupState, { status: 'linked' }>) => run(async () => {
    setNotice(null);
    try {
      const result = await paymatesApi.sendZaloGroupReminder(activityId, {
        requestId: crypto.randomUUID(), linkId: preview.linkId, previewHash: preview.previewHash,
      });
      if (result.status === 'sent') setNotice({ text: 'Đã gửi lời nhắc vào nhóm Zalo.', tone: 'success' });
      else if (result.status === 'failed') setNotice({ text: result.message, tone: 'error' });
      else setNotice({ text: unconfirmed, tone: 'error' });
    } catch (error) {
      if (error instanceof ApiError && error.status < 500) {
        if (error.status === 409) {
          await loadGroup().catch(() => setGroup(null));
        }
        throw error;
      }
      setNotice({ text: unconfirmed, tone: 'error' });
    }
  });

  const linkedGroup = group?.status === 'linked' ? group : null;
  const expiresAt = group?.status === 'pending' ? group.expiresAt : null;
  const activeCode = code && code.expiresAt === expiresAt && Date.parse(code.expiresAt) > Date.now() ? code : null;
  const reminder = linkedGroup?.text.trimEnd() ?? '';
  const linkMatch = /(?:^|\s)(https?:\/\/\S+)$/.exec(reminder);
  const reminderBody = linkMatch ? reminder.slice(0, linkMatch.index).trimEnd() : reminder;
  const shareLink = linkedGroup
    ? linkMatch?.[1] ?? activityShareUrl('/p/' + activityId, window.location.origin)
    : '';

  async function copy(value: string, successMessage: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice({ text: successMessage, tone: 'success' });
    } catch {
      setNotice({ text: 'Không thể sao chép tự động. Hãy bôi đen nội dung để sao chép.', tone: 'error' });
    }
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="zalo-group-title" aria-busy={busy}
      className="m-auto max-h-[calc(100dvh_-_1.5rem)] w-[calc(100%_-_1.5rem)] max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/55 backdrop:backdrop-blur-sm sm:max-h-[calc(100dvh_-_3rem)]"
      onCancel={(event) => { event.preventDefault(); if (!busyRef.current) onClose(); }}
    >
      <div className="flex max-h-[inherit] flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 bg-surface px-4 py-3.5 sm:px-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-container text-white">
            <PopupIcon name="chat" />
          </span>
          <h2 id="zalo-group-title" className="min-w-0 flex-1 text-lg leading-tight font-bold">Gửi vào nhóm Zalo</h2>
          <button type="button" aria-label="Đóng" disabled={busy} onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-600 hover:bg-slate-200/70 disabled:opacity-50">
            <PopupIcon name="close" />
          </button>
        </header>

        <div className="custom-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm sm:p-5">
          {linkedGroup ? (
            <>
              <p className="flex items-center gap-2 font-semibold text-primary-container">
                <PopupIcon name="check" className="size-4" /> Nhóm Zalo đã liên kết với hoạt động
              </p>
              <section aria-labelledby="zalo-reminder-preview" className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <h3 id="zalo-reminder-preview" className="text-sm font-semibold">Nội dung sẽ gửi</h3>
                <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-slate-700">{reminderBody}</p>
                <CopyField value={shareLink} label="Sao chép link đối soát" disabled={busy}
                  onCopy={() => void copy(shareLink, 'Đã sao chép link đối soát.')} />
              </section>
              <p className="text-xs text-slate-600">Ai có liên kết đều có thể xem bảng quyết toán.</p>
            </>
          ) : group && (
            <>
              <p className="leading-relaxed text-slate-700">Mời Zalo Bot của PayMates vào nhóm, rồi @nhắc bot và dán lệnh liên kết.</p>
              {expiresAt && (
                <section aria-labelledby="zalo-link-code-title" className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <h3 id="zalo-link-code-title" className="text-sm font-semibold">Lệnh liên kết nhóm</h3>
                  {activeCode ? (
                    <CopyField value={activeCode.command} label="Sao chép mã nhóm" showLabel disabled={busy}
                      onCopy={() => void copy(activeCode.command, 'Đã sao chép mã nhóm.')} />
                  ) : (
                    <p className="text-xs text-slate-600">Tạo mã mới nếu bạn cần sao chép lại lệnh.</p>
                  )}
                  <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-rose-700">
                    <PopupIcon name="clock" className="size-4" />
                    Hết hạn lúc <time dateTime={expiresAt}>{new Date(expiresAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</time>
                  </p>
                </section>
              )}
            </>
          )}
          {busy && <p role="status" className="text-xs text-slate-600">Đang xử lý…</p>}
          {notice && <p role={notice.tone === 'error' ? 'alert' : 'status'}
            className={'rounded-xl border px-3 py-2 text-sm ' + noticeStyles[notice.tone]}>{notice.text}</p>}
        </div>

        <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-200 px-4 py-3 sm:px-5">
          {linkedGroup ? (
            <>
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => {
                if (!window.confirm('Hủy liên kết nhóm Zalo của hoạt động này?')) return;
                void run(async () => {
                  await paymatesApi.unlinkZaloGroup(activityId, linkedGroup.linkId);
                  setGroup({ status: 'unlinked' });
                  setNotice(null);
                });
              }}>Hủy liên kết</button>
              <button type="button" className={primaryButton} disabled={busy} onClick={() => void send(linkedGroup)}>Gửi vào nhóm</button>
            </>
          ) : group ? (
            <>
              <button type="button" className={secondaryButton} disabled={busy} onClick={checkLink}>Kiểm tra liên kết</button>
              <button type="button" className={activeCode ? secondaryButton : primaryButton} disabled={busy} onClick={() => void run(() => issueCode())}>
                {expiresAt ? 'Tạo mã mới' : 'Tạo mã liên kết'}
              </button>
            </>
          ) : (
            <button type="button" className={secondaryButton} disabled={busy} onClick={checkLink}>Tải lại</button>
          )}
        </footer>
      </div>
    </dialog>
  );
}
