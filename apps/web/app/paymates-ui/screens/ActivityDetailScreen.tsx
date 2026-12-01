import React, { useState } from 'react';
import { Activity, MemberSettlement, ScreenId } from '../types';
import { formatVnd } from '../data/seedData';
import { ShellLayout } from '../components/ShellLayout';
import { QrCodeGraphic } from '../components/QrCodeGraphic';

interface ActivityDetailScreenProps {
  userName: string;
  activity: Activity;
  onNavigate: (screen: ScreenId) => void;
  onLogout: () => void;
  onOpenInvoiceDetail: (invoiceId: string) => void;
  onOpenAddInvoice: () => void;
  onOpenPublicView: () => void;
  onOpenVietQr: (amountText: string, payerLabel: string, memo?: string) => void;
  onMarkMemberPaid: (activityId: string, memberId: string) => void;
  onSendZaloReminder: (activityId: string, memberId: string, text: string) => Promise<boolean>;
  onResolveClarification: (activityId: string, invoiceId: string, participantIds: string[]) => void;
  onUpdateActivityTitle: (activityId: string, newTitle: string) => void;
  initialActiveTab?: 'members' | 'invoices';
  onActiveTabChange?: (tab: 'members' | 'invoices') => void;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

export const ActivityDetailScreen: React.FC<ActivityDetailScreenProps> = ({
  userName,
  activity,
  onNavigate,
  onLogout,
  onOpenInvoiceDetail,
  onOpenAddInvoice,
  onOpenPublicView,
  onOpenVietQr,
  onMarkMemberPaid,
  onSendZaloReminder,
  onResolveClarification,
  onUpdateActivityTitle,
  initialActiveTab = 'invoices',
  onActiveTabChange,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'members' | 'invoices'>(initialActiveTab);
  const [clarifyInvoiceId, setClarifyInvoiceId] = useState<string | null>(null);
  const [clarifyChoice, setClarifyChoice] = useState<'items' | 'equal'>('items');
  const [reminderMember, setReminderMember] = useState<MemberSettlement | null>(null);
  const [reminderText, setReminderText] = useState('');
  const publicLink = typeof window === 'undefined'
    ? activity.shareSlug
    : new URL(activity.shareSlug, window.location.origin).toString();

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
  const selectedClarificationMembers = activity.members.filter((member) => selectedClarificationIds.includes(member.id));
  const clarificationPerPerson = Math.round((clarifyInvoice?.amount || 0) / Math.max(1, selectedClarificationIds.length));

  const openReminder = (member: MemberSettlement) => {
    setReminderMember(member);
    const owe = formatVnd(Math.abs(member.netBalance || member.shouldPay));
    setReminderText(
      `Alo ${member.name} ơi, hoạt động "${activity.title}" đã tổng kết xong rồi nè. Phần của bạn còn ${owe}, bạn quét VietQR 1-chạm qua link này cho tiện nhé: ${publicLink}?payer=${member.initials} Cảm ơn bạn nhiều nha!`
    );
  };

  const progressRatio = Math.min(
    100,
    Math.round(
      ((activity.collectedAmount || 0) /
        Math.max(1, activity.collectedAmount + activity.needToRecover)) *
        100
    )
  );

  return (
    <ShellLayout
      activeTab="activities"
      userName={userName}
      onNavigate={onNavigate}
      onLogout={onLogout}
      onNotify={(msg) => onNotify(msg)}
      breadcrumb={
        <>
          <span>Danh sách hoạt động</span>
          <span>/</span>
          <span className="text-[#00463b] font-semibold">{activity.title}</span>
        </>
      }
    >
      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto flex flex-col gap-5 sm:gap-6 w-full pb-20">
        {/* Back Link */}
        <div className="flex items-center justify-between">
          <a
            href="#danh-sach-hoat-dong"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('overview');
            }}
            className="inline-flex items-center gap-1.5 text-[#00463b] font-semibold text-[13px] sm:text-[14px] hover:text-[#0d5f52] transition-colors group cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px] sm:text-[20px] transition-transform group-hover:-translate-x-1">
              arrow_back
            </span>
            <span>Quay lại danh sách hoạt động</span>
          </a>

        </div>

        {/* 1. Activity Banner & 3 Financial Metric Cards */}
        <div className="bg-white rounded-xl shadow-sm p-4 sm:p-6 flex flex-col gap-4 relative overflow-hidden border border-[#E2E8F0]/60">
          <div className="absolute -right-16 -top-16 w-64 h-64 bg-[#00463b]/5 rounded-full blur-3xl pointer-events-none" />
          <div className="flex flex-col gap-1.5 z-10">
            <h1
              id="activity-main-heading"
              className="font-headline text-[22px] sm:text-[28px] lg:text-[32px] font-bold text-[#0b1c30] leading-tight"
            >
              {activity.title}
            </h1>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#545f73]">
              <span>{activity.groupName}</span>
              <span>•</span>
              <span>{activity.dateRange}</span>
            </div>
          </div>

          {/* 3 Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 pt-1 z-10">
            <div className="bg-[#F8FAFC] rounded-xl p-4 flex flex-col justify-between border border-[#E2E8F0] shadow-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono-num text-[11px] text-[#545f73] uppercase font-semibold">
                  Tổng chi phí
                </span>
                <div className="w-8 h-8 rounded-lg bg-[#e5eeff] flex items-center justify-center text-[#00463b]">
                  <span className="material-symbols-outlined text-[18px]">receipt</span>
                </div>
              </div>
              <div className="mt-3">
                <span
                  id="metric-total-cost"
                  className="font-mono-num text-[20px] text-[#0F172A] font-bold"
                >
                  {formatVnd(activity.totalCost)}
                </span>
              </div>
            </div>

            <div className="bg-[#F8FAFC] rounded-xl p-4 flex flex-col justify-between border border-[#E2E8F0] shadow-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono-num text-[11px] text-[#545f73] uppercase font-semibold">
                  Bạn đã ứng trước
                </span>
                <div className="w-8 h-8 rounded-lg bg-[#00463b]/10 flex items-center justify-center text-[#00463b]">
                  <span className="material-symbols-outlined text-[18px]">paid</span>
                </div>
              </div>
              <div className="mt-3">
                <span className="font-mono-num text-[20px] text-[#00463b] font-bold">
                  {formatVnd(activity.advancePaid)}
                </span>
              </div>
            </div>

            <div className="bg-[#F0FDF9] rounded-xl p-4 flex flex-col justify-between border border-[#00463b]/20 shadow-xs sm:col-span-2 lg:col-span-1">
              <div className="flex items-center justify-between">
                <span className="font-mono-num text-[11px] text-[#00463b] uppercase font-bold">
                  Cần thu hồi
                </span>
                <span
                  id="metric-settled-count"
                  className="font-mono-num text-[11px] px-2 py-0.5 rounded-full bg-white text-[#00463b] font-semibold shadow-xs"
                >
                  {activity.settledCount}/{activity.totalMembers} đã chuyển
                </span>
              </div>
              <div className="mt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    id="metric-need-recover"
                    className="font-mono-num text-[20px] text-[#00463b] font-bold"
                  >
                    {formatVnd(activity.needToRecover)}
                  </span>
                  <span id="metric-collected" className="text-[12px] text-[#059669] font-semibold">
                    Đã thu: {formatVnd(activity.collectedAmount)}
                  </span>
                </div>
                <div className="w-full bg-white rounded-full h-2 mt-2 overflow-hidden flex">
                  <div
                    id="progress-bar-fill"
                    className="bg-[#00463b] h-2 rounded-full transition-all duration-500"
                    style={{ width: `${Math.max(15, progressRatio)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Public Share & QR Hub Banner */}
        <div
          onClick={onOpenPublicView}
          className="bg-gradient-to-r from-[#0d5f52] via-[#00463b] to-[#0d5f52] text-white rounded-xl shadow-md p-4 sm:p-6 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 sm:gap-6 cursor-pointer hover:brightness-105 transition-all"
        >
          <div className="flex items-start gap-3 sm:gap-4 flex-1">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-white/15 backdrop-blur-md flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[24px] sm:text-[28px] text-[#a9f0df]">
                share_windows
              </span>
            </div>
            <div className="flex flex-col gap-2 min-w-0 flex-1">
              <div>
                <h2 className="font-headline text-lg sm:text-[20px] text-white font-bold">
                  Liên kết chia sẻ &amp; Thu tiền
                </h2>
                <p className="text-xs sm:text-[13px] text-white/80 mt-0.5">
                  Mọi thành viên đều có thể mở trang đối soát công khai và quét VietQR 1-chạm
                </p>
              </div>
              <div
                className="flex flex-wrap items-center gap-2 pt-1"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={onOpenPublicView}
                  className="flex items-center bg-white/10 backdrop-blur-md rounded-lg px-2.5 py-1.5 text-white font-mono-num text-xs sm:text-[13px] border border-white/15 hover:bg-white/20 transition-colors cursor-pointer"
                >
                  <span className="text-[#a9f0df] font-semibold truncate">{activity.shareSlug}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(publicLink);
                    onNotify(`Đã sao chép liên kết: ${publicLink}`, 'content_copy', 'success');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white text-[#00463b] font-semibold text-xs sm:text-[13px] hover:bg-[#F0FDF9] transition-colors flex items-center gap-1 shadow-sm cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]">content_copy</span>
                  Sao chép link
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onNotify('Đã mở hộp thoại chia sẻ bảng quyết toán qua Zalo nhóm!', 'chat', 'success')
                  }
                  className="px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white font-semibold text-xs sm:text-[13px] transition-colors flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]">chat</span>
                  Gửi qua Zalo
                </button>
              </div>
            </div>
          </div>

          {/* Live QR Preview Block */}
          <div
            onClick={(e) => {
              e.stopPropagation();
              onOpenVietQr(
                formatVnd(activity.needToRecover),
                `${activity.title} (Khoản còn thiếu)`
              );
            }}
            className="hidden"
          >
            <div className="w-16 h-16 sm:w-20 sm:h-20 bg-white rounded-lg p-1.5 shadow-sm flex items-center justify-center shrink-0">
              <QrCodeGraphic sizeClass="w-full h-full" />
            </div>
            <div className="flex flex-col text-left">
              <span className="font-mono-num text-[10px] text-[#a9f0df] uppercase font-semibold">
                TÀI KHOẢN NHẬN TIỀN
              </span>
              <span className="text-[13px] sm:text-[14px] text-white font-semibold">
                {activity.bankName}
              </span>
              <span className="font-mono-num text-xs sm:text-[13px] text-[#8fd6c6]">
                {activity.bankAccount}
              </span>
              <span className="text-[#a9f0df] text-xs font-semibold hover:underline mt-0.5 flex items-center gap-0.5">
                Mở to mã QR <span className="material-symbols-outlined text-[13px]">open_in_new</span>
              </span>
            </div>
          </div>
        </div>

        {/* Tab Bar & Add Invoice CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[#E2E8F0] gap-3 pb-2 sm:pb-0">
          <div className="flex items-center gap-4 overflow-x-auto">
            <button
              id="tab-btn-members"
              type="button"
              onClick={() => { setActiveTab('members'); onActiveTabChange?.('members'); }}
              className={`flex items-center gap-1.5 pb-2.5 text-xs sm:text-[14px] transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'members'
                  ? 'text-[#00463b] font-bold border-b-2 border-[#00463b]'
                  : 'text-[#545f73] hover:text-[#0b1c30] font-semibold'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">account_balance</span>
              Bảng tổng hợp công nợ {activity.members.length} thành viên
            </button>
            <button
              id="tab-btn-invoices"
              type="button"
              onClick={() => { setActiveTab('invoices'); onActiveTabChange?.('invoices'); }}
              className={`flex items-center gap-1.5 pb-2.5 text-xs sm:text-[14px] transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'invoices'
                  ? 'text-[#00463b] font-bold border-b-2 border-[#00463b]'
                  : 'text-[#545f73] hover:text-[#0b1c30] font-semibold'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">receipt_long</span>
              Danh sách Hóa đơn chi tiết ({activity.invoices.length})
            </button>
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={onOpenAddInvoice}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00463b] text-white font-semibold text-xs sm:text-[13px] hover:bg-[#0d5f52] transition-all shadow-sm active:scale-95 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">add_a_photo</span>
              <span>Thêm hóa đơn mới</span>
            </button>
          </div>
        </div>

        {/* TAB 1: MEMBERS BREAKDOWN */}
        {activeTab === 'members' && (
          <div id="section-members" className="flex flex-col gap-4">
            <div className="bg-white rounded-xl shadow-sm overflow-hidden border border-[#E2E8F0]">
              <div className="p-4 bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E2E8F0]">
                <div>
                  <h3 className="font-headline text-base sm:text-[18px] font-semibold text-[#0b1c30]">
                    Bảng Quyết Toán &amp; Tối Ưu Bù Trừ Công Nợ
                  </h3>
                  <p className="text-xs sm:text-[13px] text-[#545f73]">
                    Hệ thống tự động tính cấn trừ chéo: Giảm giao dịch phức tạp xuống thanh toán
                    trực tiếp qua VietQR.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onOpenVietQr(
                      formatVnd(activity.needToRecover),
                      `Toàn bộ khoản thu hồi - ${activity.title}`
                    )
                  }
                  className="hidden"
                >
                  <span className="material-symbols-outlined text-[16px]">qr_code</span> QR Tổng thu
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[640px]">
                  <thead>
                    <tr className="bg-[#F8FAFC] text-[#545f73] font-mono-num text-[11px] uppercase border-b border-[#E2E8F0]">
                      <th className="py-3 px-4">Thành viên</th>
                      <th className="py-3 px-4 text-right">Đã ứng trước</th>
                      <th className="py-3 px-4 text-right">Phải chi</th>
                      <th className="py-3 px-4 text-right">Chênh lệch / Cần thu</th>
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
                              Đã thanh toán
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FFF1F2] text-[#E11D48] font-mono-num text-[10px] font-semibold">
                              Chưa gửi tiền
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {m.paidStatus === 'organizer' ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenVietQr(
                                  formatVnd(activity.needToRecover),
                                  `Nhận tiền nhóm - ${m.name}`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00463b] text-white font-semibold text-xs hover:bg-[#0d5f52] transition-colors shadow-xs cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[15px]">qr_code</span>
                              QR nhận
                            </button>
                          ) : m.paidStatus === 'unpaid' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openReminder(m)}
                                className="px-2.5 py-1 rounded-lg bg-[#FFFBEB] text-[#B45309] hover:bg-[#B45309] hover:text-white font-semibold text-xs transition-colors cursor-pointer"
                              >
                                Nhắc
                              </button>
                              <button
                                type="button"
                                onClick={() => onMarkMemberPaid(activity.id, m.id)}
                                className="px-2.5 py-1 rounded-lg bg-[#059669] text-white hover:bg-[#083E36] font-semibold text-xs transition-colors shadow-xs cursor-pointer"
                              >
                                Đã thu
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[#059669] font-semibold text-xs">
                              <span className="material-symbols-outlined text-[15px]">verified</span>
                              Đã xác nhận
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: INVOICES LIST */}
        {activeTab === 'invoices' && (
          <div id="section-invoices" className="flex flex-col gap-3">
            {activity.invoices.map((inv) => {
              const isClarify = inv.status === 'clarification';
              return (
                <div
                  key={inv.id}
                  className={`rounded-xl p-3.5 sm:p-4 shadow-sm hover:shadow-md transition-shadow flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    isClarify
                      ? 'bg-[#FFFBEB]/60 border-2 border-[#B45309]/40'
                      : 'bg-white border border-[#E2E8F0]'
                  }`}
                >
                  <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1">
                    <div
                      className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 ${
                        isClarify
                          ? 'bg-[#FFFBEB] text-[#B45309]'
                          : 'bg-[#00463b]/10 text-[#00463b]'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[22px]">{inv.icon}</span>
                    </div>
                    <div className="flex flex-col gap-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-[14px] sm:text-[15px] text-[#0b1c30]">
                          {inv.title}
                        </h3>
                        {isClarify ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFFBEB] text-[#B45309] font-mono-num text-[10px] font-semibold border border-[#B45309]/25">
                            <span className="material-symbols-outlined text-[12px]">warning</span>
                            Cần làm rõ
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F0FDF9] text-[#00463b] font-mono-num text-[10px] font-semibold">
                            Đã duyệt
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#545f73] text-xs sm:text-[13px]">
                        <span>Người ứng: {inv.payerName}</span>
                        <span>•</span>
                        <span>{inv.participantIds.length} người</span>
                        {inv.perPersonNote && (
                          <>
                            <span>•</span>
                            <span className="font-mono-num text-[#00463b] font-semibold">
                              {inv.perPersonNote}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between md:justify-end gap-2.5 pt-2 md:pt-0 border-t md:border-t-0 border-[#E2E8F0]/50 shrink-0">
                    <div className="text-left md:text-right mr-1">
                      <span className="font-mono-num text-[10px] text-[#545f73] block">
                        Số tiền thanh toán
                      </span>
                      <span className="font-mono-num text-[16px] sm:text-[18px] text-[#0F172A] font-bold">
                        {formatVnd(inv.amount)}
                      </span>
                    </div>

                    {isClarify && (
                      <button
                        type="button"
              onClick={() => { setClarifyChoice('items'); setClarifyInvoiceId(inv.id); }}
                        className="px-3 py-1.5 rounded-lg bg-[#B45309] hover:bg-[#824400] text-white font-semibold text-xs flex items-center gap-1 shadow-xs cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px]">smart_toy</span>
                        Làm rõ với AI
                      </button>
                    )}

                    <a
                      href={`#hoa-don-${inv.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenInvoiceDetail(inv.id);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#eff4ff] hover:bg-[#00463b] hover:text-white text-[#00463b] font-semibold text-xs sm:text-[13px] transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <span>Chi tiết</span>
                      <span className="material-symbols-outlined text-[16px]">chevron_right</span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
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
                  <div className="mt-1 text-xs text-[#545f73]">{selectedClarificationMembers.map((member) => member.name).join(', ') || 'Các thành viên liên quan'} · khoảng {formatVnd(clarificationPerPerson)}/người</div>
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
                    onResolveClarification(activity.id, clarifyInvoiceId, selectedClarificationIds);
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

      {/* REMINDER MODAL */}
      {reminderMember && (
        <div
          id="modal-reminder"
          className="fixed inset-0 z-50 modal-backdrop flex items-center justify-center p-4"
          onClick={() => setReminderMember(null)}
        >
          <div
            className="bg-white rounded-xl max-w-md w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#00463b] px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]">send_time_extension</span>
                </div>
                <div>
                  <h3 className="font-headline text-[17px] font-semibold text-white">
                    Gửi lời nhắc thanh toán
                  </h3>
                  <p className="text-xs text-[#8fd6c6]">Tin nhắn tự động kèm liên kết 1-chạm</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReminderMember(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/20 text-white cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="p-5 flex flex-col gap-4">
              <div className="flex items-center gap-3 p-3 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0]">
                <div className="w-10 h-10 rounded-full bg-[#d5e0f8] text-[#586377] flex items-center justify-center font-bold">
                  {reminderMember.initials}
                </div>
                <div className="flex flex-col">
                  <span className="font-bold text-[#0b1c30]">{reminderMember.name}</span>
                  <span className="text-xs text-[#545f73]">
                    Số tiền cần thanh toán:{' '}
                    <strong className="text-[#E11D48] font-mono-num">
                      {formatVnd(Math.abs(reminderMember.netBalance))}
                    </strong>
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#0b1c30] mb-1 font-semibold">
                  Nội dung tin nhắn mẫu:
                </label>
                <textarea
                  value={reminderText}
                  onChange={(e) => setReminderText(e.target.value)}
                  className="w-full h-28 p-3 rounded-lg border border-[#E2E8F0] text-xs focus:border-[#00463b] focus:outline-none resize-none"
                />
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onNotify(`Đã gửi nhắc thanh toán qua Zalo tới ${reminderMember.name}!`, 'chat', 'success');
                    setReminderMember(null);
                  }}
                  className="hidden"
                >
                  <span className="material-symbols-outlined text-[18px]">chat</span>
                  Gửi nhanh qua tin nhắn Zalo
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const sent = await onSendZaloReminder(activity.id, reminderMember.id, reminderText);
                    if (sent) setReminderMember(null);
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#0068FF] text-white font-semibold text-sm hover:opacity-90 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">chat</span>
                  Gửi qua Zalo Bot
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onNotify(`Đã gửi SMS tới ${reminderMember.phone}`, 'sms', 'success');
                      setReminderMember(null);
                    }}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#e5eeff] text-[#0b1c30] font-semibold text-xs hover:bg-[#dce9ff] cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">sms</span> Gửi qua SMS
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(reminderText);
                      onNotify('Đã sao chép lời nhắn!', 'content_copy', 'success');
                    }}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#e5eeff] text-[#0b1c30] font-semibold text-xs hover:bg-[#dce9ff] cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">content_copy</span> Sao
                    chép lời nhắn
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}


    </ShellLayout>
  );
};
