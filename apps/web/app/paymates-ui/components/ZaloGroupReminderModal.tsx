import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, paymatesApi, type ZaloGroupState } from '../api';

const unconfirmed = 'Chưa xác nhận đã gửi. Kiểm tra trong nhóm Zalo trước khi gửi lại.';
const primaryButton = 'rounded-lg bg-[#0068FF] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secondaryButton = 'rounded-lg border border-[#CBD5E1] px-4 py-2 text-sm font-semibold text-[#0b1c30] disabled:opacity-50';

export function ZaloGroupReminderModal({ activityId, onClose }: { activityId: string; onClose: () => void }) {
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

  useEffect(() => {
    dialogRef.current?.showModal();
    void run(async () => { await loadGroup(); });
  }, [loadGroup, run]);

  useEffect(() => {
    if (group?.status !== 'pending') return;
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
  }, [group?.status, loadGroup, run]);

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

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="zalo-group-title"
      aria-busy={busy}
      onCancel={(event) => { event.preventDefault(); if (!busyRef.current) onClose(); }}
      className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-md overflow-auto rounded-xl bg-white shadow-2xl backdrop:bg-slate-900/50"
    >
      <div className="flex items-center justify-between bg-[#00463b] px-5 py-4 text-white">
        <h3 id="zalo-group-title" className="font-headline text-lg font-semibold">Gửi vào nhóm Zalo</h3>
        <button type="button" aria-label="Đóng" disabled={busy} onClick={onClose} className="rounded-lg p-1 hover:bg-white/20 disabled:opacity-50">
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
      <div className="flex flex-col gap-4 p-5 text-sm text-[#0b1c30]">
        {group?.status === 'linked' ? (
          <>
            <p className="font-semibold">Nhóm Zalo đã liên kết với hoạt động</p>
            <pre className="whitespace-pre-wrap break-words rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-sans">{group.text}</pre>
            <p className="text-[#545f73]">Ai có liên kết đều có thể xem bảng quyết toán.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primaryButton} disabled={busy} onClick={() => send(group)}>Gửi vào nhóm</button>
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => {
                if (!window.confirm('Hủy liên kết nhóm Zalo của hoạt động này?')) return;
                void run(async () => {
                  await paymatesApi.unlinkZaloGroup(activityId, group.linkId);
                  setGroup({ status: 'unlinked' });
                  setNotice(null);
                });
              }}>Hủy liên kết</button>
            </div>
          </>
        ) : group ? (
          <>
            <p>Mời Zalo Bot của PayMates vào nhóm đích. Trong nhóm, hãy @nhắc bot rồi dán lệnh liên kết bên dưới.</p>
            {code && (
              <div className="flex flex-col gap-2 rounded-lg bg-[#EFF6FF] p-3">
                <code className="select-all break-all">{code.command}</code>
                <p className="text-xs">Mã dùng một lần, hết hạn lúc {new Date(code.expiresAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}.</p>
                <button type="button" disabled={busy} className="self-start font-semibold text-[#0054C7]" onClick={() => run(async () => {
                  await navigator.clipboard.writeText(code.command);
                  setNotice({ text: 'Đã sao chép lệnh liên kết.', tone: 'info' });
                })}>Sao chép lệnh</button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primaryButton} disabled={busy} onClick={() => run(async () => {
                const next = await paymatesApi.createZaloGroupLinkCode(activityId);
                setCode(next);
                setGroup({ status: 'pending', expiresAt: next.expiresAt });
                setNotice(null);
              })}>{code || group.status === 'pending' ? 'Tạo mã mới' : 'Tạo mã liên kết'}</button>
              <button type="button" className={secondaryButton} disabled={busy} onClick={checkLink}>Kiểm tra liên kết</button>
            </div>
          </>
        ) : !busy ? (
          <button type="button" className={`${secondaryButton} self-start`} onClick={checkLink}>Tải lại</button>
        ) : null}
        {busy && <p role="status" className="text-[#545f73]">Đang xử lý…</p>}
        {notice && <p role="status" className={notice.tone === 'error' ? 'text-[#B91C1C]' : notice.tone === 'success' ? 'text-[#047857]' : 'text-[#545f73]'}>{notice.text}</p>}
      </div>
    </dialog>
  );
}
