import { useEffect, useRef, useState } from 'react';
import { ApiError, paymatesApi } from '../api';
import type { AssistantAction, PreparedReminder, ReminderDelivery, ReminderRecipient } from '../api';
import { PaymentAccountDialog } from '../components/PaymentAccountDialog';
import { formatVnd } from '../data/seedData';
import { activityShareUrl } from '../share-link';
import { vietQrImage, vietQrMemo, vietQrPayload } from '../vietqr';

type PaymentAccount = { bankName: string; bankAccount: string; bankHolder: string };

const button = 'rounded-lg bg-[#e4f3ee] px-3 py-2 font-medium text-[#005344] disabled:opacity-50';

export function AssistantPayment({ activityId, memberId, kind, onSendQr }: {
  activityId: string; memberId: string; kind: 'qr' | 'link'; onSendQr: () => void;
}) {
  const [view, setView] = useState<{ amount: number; qr?: string; message?: string; account?: PaymentAccount; canSendQr?: boolean }>();
  const [notice, setNotice] = useState('');
  const [configure, setConfigure] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const link = typeof window === 'undefined' ? '' : activityShareUrl('/p/' + activityId, window.location.origin, memberId);

  useEffect(() => {
    if (kind !== 'qr') return;
    const controller = new AbortController();
    void Promise.all([paymatesApi.activity(activityId, controller.signal), paymatesApi.summary(activityId, memberId, controller.signal)])
      .then(([activity, summary]) => {
        const member = summary.members.find(({ id, status }) => id === memberId && status === 'active');
        if (!member) throw new Error('Thành viên không còn trong hoạt động.');
        const amount = member.amountDue;
        const memo = vietQrMemo(activityId, memberId);
        const account = { bankName: activity.bankName ?? '', bankAccount: activity.bankAccount ?? '', bankHolder: activity.bankHolder ?? '' };
        const qr = summary.paymentReady && amount > 0 && account.bankHolder.trim()
          ? vietQrPayload({ ...account, amount, memo }) : null;
        if (!controller.signal.aborted) setView({ amount, qr: qr ?? undefined, canSendQr: Boolean(qr && activity.canSendZaloReminders),
          message: amount <= 0 ? 'Đã thanh toán đủ.' : !summary.paymentReady ? 'Khoản tiền chưa được chốt.' : qr ? undefined : 'Cần tài khoản nhận hợp lệ để hiện VietQR.',
          account: summary.paymentReady && amount > 0 && !qr && activity.canManagePaymentAccount ? account : undefined,
        });
      }).catch((cause) => {
        if (!controller.signal.aborted) setNotice(cause instanceof Error ? cause.message : 'Chưa tải được VietQR.');
      });
    return () => controller.abort();
  }, [activityId, kind, memberId, refresh]);

  async function copy() {
    try { await navigator.clipboard.writeText(link); setNotice('Đã sao chép link.'); }
    catch { setNotice('Bạn có thể mở link và sao chép từ thanh địa chỉ.'); }
  }

  return <div className="space-y-2">
    {kind === 'qr' && (view ? <>
      <p className="font-semibold">{formatVnd(view.amount)}</p>
      {view.qr && <img alt="VietQR của thành viên đã chọn" className="h-40 w-40" src={vietQrImage(view.qr)} />}
      {view.message && <p>{view.message}</p>}
      {view.account && <button type="button" className={button} onClick={() => setConfigure(true)}>Tài khoản nhận tiền</button>}
    </> : !notice && <p role="status">Đang tải VietQR…</p>)}
    <div className="flex flex-wrap gap-2">
      <a href={link} target="_blank" rel="noreferrer" className={button}>Mở link thanh toán</a>
      <button type="button" onClick={() => void copy()} className={button}>Sao chép link</button>
      {view?.canSendQr && <button type="button" onClick={onSendQr} className={button}>Gửi QR qua Zalo</button>}
    </div>
    {notice && <p role="status">{notice}</p>}
    {configure && view?.account && <PaymentAccountDialog account={view.account} onClose={() => setConfigure(false)} onSave={async (account) => {
      await paymatesApi.updateActivity(activityId, account);
      setConfigure(false);
      setRefresh((value) => value + 1);
    }} />}
  </div>;
}

type ReminderAction = Extract<AssistantAction, { kind: 'reminder' }> | Extract<PreparedReminder, { kind: 'personal_reminders' }>;
const deliveryLabels: Record<ReminderDelivery['status'], string> = {
  queued: 'Chờ gửi', sending: 'Đang gửi', sent: 'Đã gửi', failed: 'Gửi lỗi',
  unconfirmed: 'Chưa xác nhận đã gửi', skipped: 'Đã bỏ qua',
};

export function AssistantReminders({ action, onCancel }: { action: ReminderAction; onCancel: () => void }) {
  const { memberId, text } = action;
  const includeQr = action.kind === 'personal_reminders' && action.includeQr === true;
  const [account, setAccount] = useState<PaymentAccount>();
  const [configure, setConfigure] = useState(false);
  const [preview, setPreview] = useState<{ recipients: ReminderRecipient[]; previewHash: string }>();
  const [deliveries, setDeliveries] = useState<ReminderDelivery[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [reload, setReload] = useState(0);
  const requestId = useRef(action.requestId);
  const inFlight = useRef(false);
  const waiting = deliveries?.some(({ status }) => status === 'queued' || status === 'sending');

  useEffect(() => {
    let active = true;
    void paymatesApi.previewPersonalReminders(action.activityId, { memberId, text, includeQr }).then((data) => {
      if (active) { setPreview(data); setError(''); setAccount(undefined); }
    }).catch((cause) => {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : 'Chưa tải được lời nhắc.');
      if (cause instanceof ApiError && cause.code === 'QR_NOT_READY') {
        void paymatesApi.activity(action.activityId).then((detail) => {
          if (active && detail.canManagePaymentAccount) setAccount({ bankName: detail.bankName ?? '',
            bankAccount: detail.bankAccount ?? '', bankHolder: detail.bankHolder ?? '' });
        }).catch(() => undefined);
      }
    });
    return () => { active = false; };
  }, [action.activityId, memberId, text, includeQr, reload]);

  useEffect(() => {
    if (!waiting) return;
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const status = await paymatesApi.personalReminderStatus(action.activityId, requestId.current);
        if (active) setDeliveries(status.deliveries);
      } catch {
        // A transport error leaves the last known delivery status visible.
      }
      if (active) timer = window.setTimeout(poll, 2000);
    }
    timer = window.setTimeout(poll, 1000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [action.activityId, waiting]);

  async function send() {
    if (!preview || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setAttempted(true);
    setError('');
    try {
      const result = await paymatesApi.startPersonalReminders(action.activityId, { requestId: requestId.current, previewHash: preview.previewHash, memberId, text, includeQr });
      setDeliveries(result.deliveries);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'REMINDER_CHANGED') {
        requestId.current = crypto.randomUUID();
        setAttempted(false);
        setPreview(undefined);
        setReload((value) => value + 1);
      }
      setError(cause instanceof Error ? cause.message : 'Chưa rõ kết quả gửi.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <div className="mt-2 space-y-2">
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    {deliveries ? <ul aria-label="Kết quả gửi Zalo" className="space-y-1">
      {deliveries.map(({ memberId: id, name, status, message }) => <li key={id}>{name} · {deliveryLabels[status]}{message && ` · ${message}`}</li>)}
    </ul> : preview && <ul className="space-y-1">
      {!preview.recipients.length && <li>Không còn khoản nào cần nhắc.</li>}
      {preview.recipients.map((recipient) => <li key={recipient.memberId} className="rounded border border-slate-200 p-2">
        <strong>{recipient.name} · {formatVnd(recipient.amount)}</strong>
        <p className="break-words whitespace-pre-line">{recipient.linked ? recipient.text : 'Chưa liên kết Zalo'}</p>
        {recipient.linked && recipient.qrPayload && <div className="mt-2 space-y-1">
          {recipient.bankHolder && <p className="text-slate-700">Người nhận · {recipient.bankHolder}</p>}
          <img alt={`VietQR của ${recipient.name}`} className="h-28 w-28" src={vietQrImage(recipient.qrPayload)} />
        </div>}
      </li>)}
    </ul>}
    {!preview && !error && <p role="status">Đang kiểm tra người nhận…</p>}
    <div className="flex gap-2">
      {!deliveries && preview?.recipients.some(({ linked }) => linked) && <button type="button" className={button} disabled={busy}
        onClick={() => void send()}>{attempted ? 'Kiểm tra lại yêu cầu gửi' : includeQr ? 'Gửi ảnh VietQR qua Zalo' : 'Gửi qua Zalo'}</button>}
      {account && <button type="button" className={button} onClick={() => setConfigure(true)}>Tài khoản nhận tiền</button>}
      <button type="button" className={button} disabled={busy} onClick={onCancel}>{deliveries ? 'Đóng' : 'Hủy'}</button>
    </div>
    {configure && account && <PaymentAccountDialog account={account} onClose={() => setConfigure(false)} onSave={async (updated) => {
      await paymatesApi.updateActivity(action.activityId, updated);
      setConfigure(false);
      setReload((value) => value + 1);
    }} />}
  </div>;
}
