import React, { useState } from 'react';
import { activityShareUrl } from '../share-link';
import { Activity, ScreenId } from '../types';
import { formatVnd } from '../data/seedData';
import { ShellLayout } from '../components/ShellLayout';
import { ZaloGroupReminderModal } from '../components/ZaloGroupReminderModal';
import { PaymentAccountDialog, type PaymentAccount } from '../components/PaymentAccountDialog';
import { findVietQrBank, vietQrAccountNumber } from '../vietqr';
import { invoiceAllocationLines } from '../invoice-allocation';

type ActivityTab = 'members' | 'invoices';

const ICONS = {
  back: 'm10 19-7-7 7-7M3 12h18',
  activity: 'M3.055 11H5a2 2 0 0 1 2 2v1a2 2 0 0 0 2 2 2 2 0 0 1 2 2v2.945M8 3.935V5.5A2.5 2.5 0 0 0 10.5 8h.5a2 2 0 0 1 2 2 2 2 0 1 0 4 0 2 2 0 0 1 2-2h1.064M15 20.488V18a2 2 0 0 1 2-2h3.064M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  people: 'M17 20h5v-2a3 3 0 0 0-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 0 1 5.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 0 1 9.288 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  calendar: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2Z',
  share: 'M8.684 13.342a3 3 0 1 1 0-2.684m0 2.684 6.632 3.316m-6.632-6 6.632-3.316m0 0a3 3 0 1 0 5.368-2.684 3 3 0 0 0-5.368 2.684Zm0 9.316a3 3 0 1 0 5.368 2.684 3 3 0 0 0-5.368-2.684Z',
  copy: 'M8 16H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2m-6 12h8a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2Z',
  account: 'M3 10h18M7 15h2m3 0h2m-8 4h12a3 3 0 0 0 3-3V8a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3Z',
  chat: 'M17 8h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-2v4l-4-4H9a2 2 0 0 1-2-2m2 0 2-2h4a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2v4Z',
  add: 'M12 4v16m-8-8h16',
  invoice: 'M9 12h6m-6 4h6m2 5H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5.586A1 1 0 0 1 13.293 3.293L18.707 8.707A1 1 0 0 1 19 9.414V19a2 2 0 0 1-2 2Z',
  chevron: 'm9 5 7 7-7 7',
  external: 'M14 4h6v6m0-6-9 9m-1-9H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5',
};

function ActivityIcon({ name, className = 'size-4' }: { name: keyof typeof ICONS; className?: string }) {
  return <svg aria-hidden="true" className={className + ' shrink-0'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={ICONS[name]} />
  </svg>;
}

const SHARE_BUTTON = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors';
const PRIMARY_SHARE_BUTTON = SHARE_BUTTON + ' bg-white text-primary-container shadow-sm hover:bg-emerald-surface';
const SECONDARY_SHARE_BUTTON = SHARE_BUTTON + ' border border-white/25 bg-white/10 text-white hover:bg-white/20';

interface ActivityDetailScreenProps {
  userName: string;
  activity: Activity;
  onNavigate: (screen: ScreenId) => void;
  onOpenAgent: () => void;
  onLogout: () => void;
  onOpenInvoiceDetail: (invoiceId: string) => void;
  onOpenAddInvoice: () => void;
  onFinishActivity: () => Promise<void>;
  onMarkMemberPaid: (activityId: string, memberId: string) => void;
  onSavePaymentAccount: (account: PaymentAccount) => Promise<void>;
  onResolveClarification: (activityId: string, invoiceId: string, participantIds: string[], splitMode: 'items' | 'equal') => void;
  onUpdateActivityTitle: (activityId: string, newTitle: string) => void;
  initialActiveTab?: ActivityTab;
  onActiveTabChange?: (tab: ActivityTab) => void;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

export const ActivityDetailScreen: React.FC<ActivityDetailScreenProps> = ({
  userName,
  activity,
  onNavigate,
  onOpenAgent,
  onLogout,
  onOpenInvoiceDetail,
  onOpenAddInvoice,
  onFinishActivity,
  onMarkMemberPaid,
  onSavePaymentAccount,
  onResolveClarification,
  initialActiveTab = 'invoices',
  onActiveTabChange,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<ActivityTab>(initialActiveTab);
  const [clarifyInvoiceId, setClarifyInvoiceId] = useState<string | null>(null);
  const [clarifyChoice, setClarifyChoice] = useState<'items' | 'equal'>('items');
  const [openZaloGroupActivityId, setOpenZaloGroupActivityId] = useState<string | null>(null);
  const [openPaymentAccountActivityId, setOpenPaymentAccountActivityId] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const isClosed = activity.status === 'settlement' || activity.status === 'completed';
  const hasPaymentAccount = Boolean(findVietQrBank(activity.bankName) && vietQrAccountNumber(activity.bankAccount) && activity.bankHolder.trim());
  const canSharePayment = hasPaymentAccount && (activity.paymentReady || activity.status === 'completed');
  const statusLabel = activity.status === 'completed' ? 'Đã hoàn tất'
    : activity.status === 'settlement' ? 'Chờ quyết toán'
      : activity.status === 'clarification' ? 'Cần làm rõ' : 'Đang diễn ra';
  const tabs = [
    { key: 'members', label: 'Công nợ', count: activity.members.length },
    { key: 'invoices', label: 'Hóa đơn', count: activity.invoices.length },
  ] as const;

  const clarifyInvoice = activity.invoices.find((invoice) => invoice.id === clarifyInvoiceId);
  const invoiceParticipantIds = clarifyInvoice?.participantIds || [];
  const itemParticipantIds = Array.from(new Set(
    (clarifyInvoice?.items || []).flatMap((item) => item.participantIds)
  ));
  const suggestedParticipantIds = itemParticipantIds.length > 0 ? itemParticipantIds : invoiceParticipantIds;
  const equalParticipantIds = invoiceParticipantIds.length > 0
    ? invoiceParticipantIds
    : activity.members.map((member) => member.id);
  const selectedClarificationIds = clarifyChoice === 'items' ? suggestedParticipantIds : equalParticipantIds;
  const suggestedClarificationMembers = activity.members.filter((member) => suggestedParticipantIds.includes(member.id));

  function selectTab(tab: ActivityTab) {
    setActiveTab(tab);
    onActiveTabChange?.(tab);
  }

  async function finishActivity() {
    if (finishing) return;
    setFinishing(true);
    try {
      await onFinishActivity();
    } finally {
      setFinishing(false);
    }
  }

  async function copyPublicLink() {
    try {
      await navigator.clipboard.writeText(activityShareUrl(activity.shareSlug, window.location.origin));
      onNotify('Đã sao chép link đối soát.', 'content_copy', 'success');
    } catch {
      onNotify('Không thể sao chép link. Bạn có thể mở trang đối soát và sao chép địa chỉ.', 'error', 'error');
    }
  }

  return (
    <ShellLayout
      activeTab="activities"
      userName={userName}
      onNavigate={onNavigate}
      onOpenAgent={onOpenAgent}
      onLogout={onLogout}
      onNotify={(msg) => onNotify(msg)}
      breadcrumb={
        <nav aria-label="Vị trí hiện tại" className="flex min-w-0 items-center gap-2 text-sm">
          <button type="button" onClick={() => onNavigate('overview')} className="shrink-0 hover:text-primary-container">Danh sách</button>
          <span aria-hidden="true" className="text-slate-400">/</span>
          <span aria-current="page" className="truncate font-semibold text-slate-800">{activity.title}</span>
        </nav>
      }
    >
      <div className="mx-auto w-full max-w-5xl space-y-5 px-4 pt-6 pb-24 sm:space-y-6 sm:px-6 sm:pt-8">
        <button type="button" onClick={() => onNavigate('overview')} className="-ml-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-primary-container hover:bg-emerald-surface">
          <ActivityIcon name="back" /> Danh sách hoạt động
        </button>

        <section aria-labelledby="activity-main-heading" className="flex items-start gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:items-center sm:gap-4 sm:p-6">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl border border-primary-container/15 bg-emerald-surface text-primary-container">
            <ActivityIcon name="activity" className="size-6" />
          </span>
          <div className="min-w-0 space-y-2">
            <h1 id="activity-main-heading" className="text-xl leading-tight font-bold wrap-break-word text-slate-900 sm:text-2xl">
              {activity.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <span role="status" className="rounded-full bg-emerald-surface px-2.5 py-1 text-xs font-semibold text-primary-container">{statusLabel}</span>
              <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-primary-container/15 bg-emerald-surface px-2.5 py-1 text-xs font-medium text-primary-container">
                <ActivityIcon name="people" className="size-3.5" />
                <span className="wrap-break-word">{activity.groupName}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                <ActivityIcon name="calendar" className="size-3.5" /> {activity.dateRange}
              </span>
            </div>
          </div>
        </section>

        {!isClosed && activity.canManagePaymentAccount && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-600">Đã thêm đủ hóa đơn? Kết thúc hoạt động sẽ khóa việc thêm hóa đơn mới.</p>
            <button type="button" disabled={finishing} onClick={() => void finishActivity()} className="min-h-11 rounded-xl bg-primary-container px-4 text-sm font-semibold text-white disabled:opacity-50">
              {finishing ? 'Đang kết thúc…' : 'Kết thúc hoạt động'}
            </button>
          </section>
        )}

        <section aria-labelledby="activity-share-heading" className="flex flex-col gap-4 rounded-2xl bg-primary-container p-4 text-white shadow-sm sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15">
              <ActivityIcon name="share" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 id="activity-share-heading" className="text-base font-semibold">Chia sẻ &amp; Thu tiền</h2>
              {canSharePayment ? (
                <a href={activity.shareSlug} className="mt-1 inline-flex min-h-6 items-center gap-1 text-left text-sm text-emerald-50 underline decoration-emerald-100/50 underline-offset-4 hover:decoration-white">
                  Mở trang đối soát công khai <ActivityIcon name="external" className="size-3.5" />
                </a>
              ) : (
                <p className="mt-1 text-sm text-emerald-50">
                  {!isClosed ? 'VietQR sẽ mở sau khi kết thúc hoạt động.'
                    : activity.status === 'completed' ? 'Không còn khoản cần thu.'
                    : !hasPaymentAccount ? 'Thêm tài khoản nhận tiền để bật VietQR.'
                    : 'Duyệt các hóa đơn cần làm rõ để bật VietQR.'}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canSharePayment && (
              <button type="button" onClick={() => void copyPublicLink()} className={PRIMARY_SHARE_BUTTON}>
                <ActivityIcon name="copy" /> Sao chép link
              </button>
            )}
            {activity.canManagePaymentAccount && (
              <button type="button" onClick={() => setOpenPaymentAccountActivityId(activity.id)}
                className={hasPaymentAccount ? SECONDARY_SHARE_BUTTON : PRIMARY_SHARE_BUTTON}>
                <ActivityIcon name="account" /> {hasPaymentAccount ? 'Tài khoản nhận' : 'Thêm tài khoản'}
              </button>
            )}
            {canSharePayment && activity.paymentReady && activity.canSendZaloReminders && (
              <button type="button" onClick={() => setOpenZaloGroupActivityId(activity.id)} className={SECONDARY_SHARE_BUTTON}>
                <ActivityIcon name="chat" /> Gửi nhóm Zalo
              </button>
            )}
          </div>
        </section>

        <section aria-label="Công nợ và hóa đơn" className="space-y-4">
          <div className="flex flex-col items-stretch justify-between gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-center">
            <div role="tablist" aria-label="Công nợ và hóa đơn" className="flex flex-wrap items-center gap-2"
              onKeyDown={(event) => {
                let next: ActivityTab;
                switch (event.key) {
                  case 'Home': next = 'members'; break;
                  case 'End': next = 'invoices'; break;
                  case 'ArrowLeft':
                  case 'ArrowRight': next = activeTab === 'members' ? 'invoices' : 'members'; break;
                  default: return;
                }
                event.preventDefault();
                selectTab(next);
                event.currentTarget.querySelector<HTMLButtonElement>('#tab-btn-' + next)?.focus();
              }}
            >
              {tabs.map(({ key, label, count }) => {
                const selected = key === activeTab;
                return <button key={key} type="button" role="tab" id={'tab-btn-' + key} aria-selected={selected}
                  aria-controls={'section-' + key} tabIndex={selected ? 0 : -1} onClick={() => selectTab(key)}
                  className={'inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors ' +
                    (selected ? 'bg-primary-container/10 text-primary-container' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}>
                  {label}
                  <span className={'rounded-full px-1.5 py-0.5 text-xs tabular-nums ' + (selected ? 'bg-primary-container text-white' : 'bg-slate-200 text-slate-700')}>
                    {count}
                  </span>
                </button>;
              })}
            </div>
            {isClosed ? (
              <span className="text-sm text-slate-500">Đã khóa thêm hóa đơn</span>
            ) : <button type="button" onClick={onOpenAddInvoice} className="inline-flex min-h-11 items-center justify-center gap-1.5 self-start rounded-xl bg-primary-container px-4 text-sm font-bold text-white shadow-sm hover:bg-emerald-deep sm:self-auto">
              <ActivityIcon name="add" /> Thêm hóa đơn
            </button>}
          </div>

          <div id="section-members" role="tabpanel" aria-labelledby="tab-btn-members" hidden={activeTab !== 'members'} className="space-y-4">
            <ActivityFinancialSummary activity={activity} />
            <div className="bg-white rounded-xl shadow-sm overflow-hidden border border-[#E2E8F0]">
              <div className="p-4 bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E2E8F0]">
                <div>
                  <h3 className="font-headline text-base sm:text-[18px] font-semibold text-[#0b1c30]">
                    {isClosed ? 'Bảng quyết toán' : 'Công nợ tạm tính'}
                  </h3>
                  <p className="text-xs sm:text-[13px] text-[#545f73]">
                    {isClosed ? 'Mỗi người xem số tiền và mã VietQR của mình trên trang đối soát.' : 'Số tiền sẽ được chốt khi kết thúc hoạt động và duyệt hóa đơn.'}
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[640px]">
                  <thead>
                    <tr className="bg-[#F8FAFC] text-[#545f73] font-mono-num text-[11px] uppercase border-b border-[#E2E8F0]">
                      <th className="py-3 px-4">Thành viên</th>
                      <th className="py-3 px-4 text-right">Đã ứng trước</th>
                      <th className="py-3 px-4 text-right">Phải chi</th>
                      <th className="py-3 px-4 text-right">Chênh lệch trước thu</th>
                      <th className="py-3 px-4 text-right">Còn phải trả</th>
                      <th className="py-3 px-4 text-center">Trạng thái</th>
                      <th className="py-3 px-4 text-right">Hành động</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] text-[13px] text-[#0b1c30]">
                    {activity.members.map((m) => (
                      <tr
                        key={m.id}
                        className={`hover:bg-[#F8FAFC]/80 transition-colors ${
                          m.paidStatus === 'organizer'
                            ? 'bg-[#F0FDF9]/40'
                            : m.paidStatus === 'paid' || m.paidStatus === 'settled'
                            ? 'bg-[#F0FDF9]/15'
                            : ''
                        }`}
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                m.role === 'organizer'
                                  ? 'bg-[#00463b] text-white'
                                  : m.paidStatus === 'settled'
                                  ? 'bg-[#059669]/15 text-[#059669]'
                                  : 'bg-[#d5e0f8] text-[#586377]'
                              }`}
                            >
                              {m.initials}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-[#0b1c30]">{m.name}</span>
                                {m.role === 'organizer' && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#00463b]/10 text-[#00463b] font-mono-num text-[9px] font-semibold">
                                    Trưởng nhóm
                                  </span>
                                )}
                              </div>
                              <span className="text-xs text-[#545f73]">{m.phone}</span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num font-bold text-[#0F172A]">
                          {formatVnd(m.advancePaid)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num text-[#545f73]">
                          {formatVnd(m.shouldPay)}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {m.netBalance > 0 ? (
                            <span className="font-mono-num font-bold text-[#059669] bg-[#F0FDF9] px-2 py-0.5 rounded">
                              +{formatVnd(m.netBalance)}
                            </span>
                          ) : m.netBalance < 0 ? (
                            <span className="font-mono-num font-bold text-[#E11D48] bg-[#FFF1F2] px-2 py-0.5 rounded">
                              {formatVnd(m.netBalance)}
                            </span>
                          ) : (
                            <span className="font-mono-num font-bold text-[#059669] bg-[#F0FDF9] px-2 py-0.5 rounded">
                              0 ₫
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num text-[#545f73]">
                          {m.amountDue === undefined ? '—' : formatVnd(m.amountDue)}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {m.paidStatus === 'organizer' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F0FDF9] text-[#00463b] font-mono-num text-[10px] font-semibold">
                              Người nhận tiền
                            </span>
                          ) : m.paidStatus === 'paid' || m.paidStatus === 'settled' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F0FDF9] text-[#059669] font-mono-num text-[10px] font-semibold">
                              <span className="material-symbols-outlined text-[13px]">
                                check_circle
                              </span>
                              Không còn nợ
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FFF1F2] text-[#E11D48] font-mono-num text-[10px] font-semibold">
                              {activity.paymentReady ? 'Chưa gửi tiền' : 'Tạm tính'}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {activity.paymentReady && m.paidStatus === 'unpaid' && (
                            <div className="flex justify-end gap-2">
                              {canSharePayment && <a href={`${activity.shareSlug}?payer=${encodeURIComponent(m.id)}`} className="inline-flex items-center rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-primary-container">VietQR</a>}
                              {activity.canManagePaymentAccount && (
                                <button type="button" onClick={() => onMarkMemberPaid(activity.id, m.id)}
                                  className="rounded-lg bg-primary-container px-2.5 py-1.5 text-xs font-semibold text-white">
                                  Đã thu
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div id="section-invoices" role="tabpanel" aria-labelledby="tab-btn-invoices" hidden={activeTab !== 'invoices'} className="space-y-3">
            {activity.invoices.length === 0 && (
              <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-600">
                Chưa có hóa đơn cho hoạt động này.
              </p>
            )}
            {activity.invoices.map((invoice) => {
              const needsClarification = invoice.status === 'clarification';
              const participantCount = new Set(invoiceAllocationLines(invoice).flatMap((line) => line.participantIds)).size;
              return (
                <article key={invoice.id} className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-primary-container/30 sm:flex-row sm:items-center sm:p-5">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span className={'grid size-10 shrink-0 place-items-center rounded-xl ' +
                      (needsClarification ? 'bg-amber-50 text-amber-800' : 'bg-emerald-surface text-primary-container')}>
                      <ActivityIcon name="invoice" className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="text-sm font-semibold wrap-break-word text-slate-900 sm:text-base">{invoice.title}</h3>
                        <span className={'rounded-full border px-2 py-0.5 text-[11px] font-semibold ' +
                          (needsClarification ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-primary-container/15 bg-emerald-surface text-primary-container')}>
                          {needsClarification ? 'Cần làm rõ' : 'Đã duyệt'}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 sm:text-sm">
                        <span>Người ứng: <strong className="font-medium text-slate-800">{invoice.payerName}</strong></span>
                        <span aria-hidden="true" className="text-slate-400">•</span>
                        <span>{participantCount} người</span>
                        {invoice.perPersonNote && <span className="font-medium text-primary-container">{invoice.perPersonNote}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-100 pt-3 sm:shrink-0 sm:justify-end sm:border-t-0 sm:pt-0">
                    <div className="sm:text-right">
                      <span className="block text-xs text-slate-500">Số tiền</span>
                      <strong className="text-base text-slate-900 tabular-nums whitespace-nowrap">{formatVnd(invoice.amount)}</strong>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {needsClarification && activity.canEditReceipts !== false && (
                        <button type="button" onClick={() => {
                          setClarifyChoice('items');
                          setClarifyInvoiceId(invoice.id);
                        }} className="inline-flex min-h-10 items-center rounded-xl border border-amber-200 bg-amber-50 px-3 text-sm font-semibold text-amber-800 hover:bg-amber-100">
                          Làm rõ với AI
                        </button>
                      )}
                      <button type="button" onClick={() => onOpenInvoiceDetail(invoice.id)}
                        aria-label={'Chi tiết ' + invoice.title}
                        className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl bg-slate-100 px-3 text-sm font-semibold text-slate-700 hover:bg-primary-container hover:text-white">
                        Chi tiết <ActivityIcon name="chevron" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </div>

      {/* AI CLARIFICATION MODAL */}
      {clarifyInvoiceId && (
        <div
          id="modal-ai-clarify"
          className="fixed inset-0 z-50 modal-backdrop flex items-center justify-center p-4"
          onClick={() => setClarifyInvoiceId(null)}
        >
          <div
            className="bg-white rounded-xl max-w-lg w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#00463b] px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]">smart_toy</span>
                </div>
                <div>
                  <h3 className="font-headline text-[17px] font-semibold text-white">
                    AI Trợ Lý: Làm rõ Hóa đơn #3
                  </h3>
                  <p className="text-xs text-[#8fd6c6]">
                    Phân bổ chi phí công bằng dựa trên thực tế
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setClarifyInvoiceId(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/20 text-white cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-5 flex flex-col gap-4">
              <div className="hidden">
                <span className="material-symbols-outlined text-[#B45309] text-[20px] shrink-0 mt-0.5">
                  help
                </span>
                <p className="text-[13px]">
                  Hóa đơn <strong>"Thuê xe máy 720.000 ₫"</strong> do Lê Bình thanh toán. AI phát
                  hiện chỉ có 3 xe máy xăng, trong khi 3 bạn còn lại đi Taxi riêng.
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[13px] text-[#0b1c30] font-semibold">
                  Gợi ý phương án phân chia:
                </span>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#545f73]">
                  <div className="font-semibold text-[#0b1c30]">AI dựa trên dữ liệu hệ thống:</div>
                  <div className="mt-1">Hóa đơn: {clarifyInvoice?.title || 'Chưa xác định'} · Người ứng: {clarifyInvoice?.payerName || 'Chưa xác định'}</div>
                  {clarifyInvoice?.items.length ? (
                    <ul className="mt-2 flex flex-col gap-1">
                      {clarifyInvoice.items.map((item) => (
                        <li key={item.id} className="flex justify-between gap-2">
                          <span className="truncate">{item.name}</span>
                          <span className="shrink-0">{item.participantIds.length} người</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <button type="button" onClick={() => setClarifyChoice('items')} className={`rounded-lg border-2 p-3 text-left ${clarifyChoice === 'items' ? 'border-[#00463b] bg-[#F0FDF9]/40' : 'border-[#E2E8F0]'}`}>
                  <div className="text-[13px] font-bold text-[#00463b]">Theo nhóm người dùng item</div>
                  <div className="mt-1 text-xs text-[#545f73]">{suggestedClarificationMembers.map((member) => member.name).join(', ') || 'Các thành viên liên quan'}</div>
                </button>
                <button type="button" onClick={() => setClarifyChoice('equal')} className={`rounded-lg border-2 p-3 text-left ${clarifyChoice === 'equal' ? 'border-[#00463b] bg-[#F0FDF9]/40' : 'border-[#E2E8F0]'}`}>
                  <div className="text-[13px] font-bold text-[#0b1c30]">Chia đều theo người tham gia hóa đơn</div>
                  <div className="mt-1 text-xs text-[#545f73]">{equalParticipantIds.length} người · khoảng {formatVnd(Math.round((clarifyInvoice?.amount || 0) / Math.max(1, equalParticipantIds.length)))}/người</div>
                </button>
                <label
                  className="hidden"
                >
                  <input
                    type="radio"
                    name="ai-split-choice"
                    checked={clarifyChoice === 'items'}
                    onChange={() => setClarifyChoice('items')}
                    className="mt-1 text-[#00463b]"
                  />
                  <div className="flex flex-col text-left">
                    <span className="text-[13px] font-bold text-[#00463b]">
                      Phương án 1 (Khuyên dùng): Chỉ 3 người đi xe máy chịu phí
                    </span>
                    <span className="text-xs text-[#545f73]">
                      3 người gồm: Minh Trí, Lê Bình, Trần Hoàng. Mỗi người chịu{' '}
                      <strong>240.000 ₫</strong>.
                    </span>
                  </div>
                </label>

                <label
                  className="hidden"
                >
                  <input
                    type="radio"
                    name="ai-split-choice"
                    checked={clarifyChoice === 'equal'}
                    onChange={() => setClarifyChoice('equal')}
                    className="mt-1 text-[#00463b]"
                  />
                  <div className="flex flex-col text-left">
                    <span className="text-[13px] font-bold text-[#0b1c30]">
                      Phương án 2: Chia đều toàn đoàn (6 người)
                    </span>
                    <span className="text-xs text-[#545f73]">
                      Mỗi thành viên chịu <strong>120.000 ₫</strong>.
                    </span>
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setClarifyInvoiceId(null)}
                  className="px-4 py-2 rounded-lg bg-[#e5eeff] text-[#0b1c30] font-semibold text-[13px] cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResolveClarification(activity.id, clarifyInvoiceId, selectedClarificationIds, clarifyChoice);
                    setClarifyInvoiceId(null);
                  }}
                  className="px-4 py-2 rounded-lg bg-[#00463b] text-white hover:bg-[#0d5f52] font-semibold text-[13px] flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">check</span> Áp dụng &amp;
                  Khóa số liệu
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {canSharePayment && activity.paymentReady && activity.canSendZaloReminders && (
        <ZaloGroupReminderModal key={activity.id} activityId={activity.id} open={openZaloGroupActivityId === activity.id}
          onClose={() => setOpenZaloGroupActivityId(null)} />
      )}
      {activity.canManagePaymentAccount && openPaymentAccountActivityId === activity.id && (
        <PaymentAccountDialog account={activity} onSave={onSavePaymentAccount} onClose={() => setOpenPaymentAccountActivityId(null)} />
      )}
    </ShellLayout>
  );
};

function ActivityFinancialSummary({ activity }: { activity: Activity }) {
  const advances = activity.members.filter((member) => member.advancePaid > 0);
  const totalToCollect = activity.collectedAmount + activity.needToRecover;
  const progress = totalToCollect > 0 ? Math.round((activity.collectedAmount / totalToCollect) * 100) : 0;

  return <dl className="grid gap-3 sm:grid-cols-3">
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <dt className="text-xs font-semibold text-slate-600">Tổng chi phí</dt>
      <dd id="metric-total-cost" className="mt-2 text-xl font-bold text-slate-900 tabular-nums">{formatVnd(activity.totalCost)}</dd>
    </div>
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <dt className="text-xs font-semibold text-slate-600">Tiền tạm ứng của nhóm</dt>
      <dd>
        <p id="metric-advance-paid" className="mt-2 text-xl font-bold text-primary-container tabular-nums">{formatVnd(activity.advancePaid)}</p>
        {advances.length > 0 && <ul className="mt-2 space-y-1 text-xs text-slate-600">
          {advances.map((member) => <li key={member.id} className="flex justify-between gap-2">
            <span>{member.name}</span><span className="shrink-0 tabular-nums">{formatVnd(member.advancePaid)}</span>
          </li>)}
        </ul>}
      </dd>
    </div>
    <div className="rounded-xl border border-primary-container/20 bg-emerald-surface p-4">
      <dt className="text-xs font-semibold text-primary-container">Cần thu hồi</dt>
      <dd className="mt-2 space-y-2 text-primary-container">
        <p id="metric-need-recover" className="text-xl font-bold tabular-nums">{formatVnd(activity.needToRecover)}</p>
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
          <span id="metric-collected">Đã thu {formatVnd(activity.collectedAmount)}</span>
          <span id="metric-settled-count">{activity.settledCount}/{activity.totalMembers} không còn nợ</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white" role="progressbar" aria-label="Tỷ lệ đã thu" aria-valuenow={progress}>
          <div id="progress-bar-fill" className="h-full rounded-full bg-primary-container" style={{ width: progress + '%' }} />
        </div>
      </dd>
    </div>
  </dl>;
}
