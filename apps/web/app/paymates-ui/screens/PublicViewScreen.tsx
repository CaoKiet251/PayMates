import React, { useState } from 'react';
import { Activity, ScreenId } from '../types';
import { ASSET_IMAGES, formatNumberVnd, formatVnd } from '../data/seedData';
import { QrCodeGraphic } from '../components/QrCodeGraphic';

interface PublicViewScreenProps {
  activity: Activity;
  onNavigate: (screen: ScreenId) => void;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

const EVIDENCE_PHOTOS = [
  {
    src: ASSET_IMAGES.receiptLauTaoNgo,
    label: 'HĐ #01: Lẩu Tao Ngộ',
    alt: 'Ảnh hóa đơn giấy nhà hàng Lẩu Gà Lá É Tao Ngộ tại Đà Lạt',
  },
  {
    src: ASSET_IMAGES.receiptHomestay,
    label: 'HĐ #02: Homestay Đà Lạt',
    alt: 'Phiếu xác nhận đặt phòng Pine Hill Villa Homestay tại Đà Lạt',
  },
  {
    src: ASSET_IMAGES.receiptCafeLululola,
    label: 'HĐ #04: Cafe Lululola',
    alt: 'Hóa đơn cà phê ngắm hoàng hôn Lululola Sunset Coffee tại Đà Lạt',
  },
];

export const PublicViewScreen: React.FC<PublicViewScreenProps> = ({
  activity,
  onNavigate,
  onNotify,
}) => {
  const defaultMember =
    activity.members.find((m) => m.initials.toUpperCase() === (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('payer')?.toUpperCase() : undefined)) ||
    activity.members.find((m) => m.paidStatus === 'unpaid') ||
    activity.members[1] ||
    activity.members[0];

  const [selectedMemberId, setSelectedMemberId] = useState<string>(defaultMember?.id || '');
  const [zoomPhoto, setZoomPhoto] = useState<{ src: string; label: string; alt: string } | null>(null);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});

  const selectedMember =
    activity.members.find((m) => m.id === selectedMemberId) || activity.members[0];

  const evidencePhotos = activity.invoices
    .filter((invoice) => Boolean(invoice.imageUrl))
    .map((invoice) => ({
      src: invoice.imageUrl as string,
      label: invoice.code || invoice.title,
      alt: invoice.title,
    }));
  // Keep the legacy template reference data-driven; never render bundled sample photos.
  const EVIDENCE_PHOTOS = evidencePhotos;

  if (!selectedMember) {
    return (
      <div className="min-h-screen bg-[#f8f9ff] flex items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <span className="material-symbols-outlined text-4xl text-slate-400">group_off</span>
          <h2 className="mt-3 text-lg font-semibold text-slate-900">Chưa có thành viên</h2>
          <p className="mt-2 text-sm text-slate-500">Activity này chưa có dữ liệu thành viên để đối soát.</p>
          <button type="button" onClick={() => onNavigate('activity-detail')} className="mt-5 rounded-xl bg-[#00463b] px-5 py-2.5 text-sm font-semibold text-white">
            Quay lại hoạt động
          </button>
        </div>
      </div>
    );
  }

  // Collect item-level breakdown for the selected member from activity.invoices
  const memberBreakdownItems = activity.invoices.flatMap((inv) =>
    inv.items
      .filter((it) => it.participantIds.includes(selectedMember.id))
      .map((it) => {
        const count = Math.max(1, it.participantIds.length);
        const share = Math.round(it.amount / count);
        return {
          id: `${inv.id}-${it.id}`,
          invoiceCode: inv.code,
          name: it.name,
          totalAmount: it.amount,
          participantCount: count,
          share,
          hasAlcohol: it.hasAlcohol,
          icon: it.icon || inv.icon || 'receipt',
        };
      })
  );

  const rawOweAmount =
    selectedMember.netBalance < 0 && selectedMember.paidStatus === 'unpaid'
      ? Math.abs(selectedMember.netBalance)
      : selectedMember.netBalance < 0
      ? Math.abs(selectedMember.netBalance)
      : 0;

  const transferNote = `${activity.title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .split(/\s+/)
    .slice(0, 2)
    .join(' ')
    .toUpperCase()} ${selectedMember.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()}`;

  const progressRatio = Math.round(
    (activity.settledCount / Math.max(1, activity.totalMembers)) * 100
  );

  return (
    <div className="bg-[#f8f9ff] text-[#0b1c30] antialiased min-h-screen flex flex-col">
      {/* Public Top Header */}
      <header className="fixed top-0 left-0 right-0 z-50 h-14 md:h-16 bg-white/90 backdrop-blur-md shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-b border-[#E2E8F0]/50">
        <div className="h-full max-w-7xl mx-auto px-3 md:px-8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-lg bg-[#0d5f52] flex items-center justify-center text-white shadow-sm shrink-0">
              <span className="material-symbols-outlined text-[20px]">account_balance_wallet</span>
            </div>
            <div className="flex flex-col">
              <span className="font-headline text-[16px] md:text-[20px] tracking-tight text-[#00463b] font-bold leading-none">
                PayMates
              </span>
              <span className="font-mono-num text-[9px] md:text-[10px] text-[#3f4946] uppercase tracking-wider mt-0.5">
                Emerald Ledger
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
           
            <a
              data-path="app-download"
              href="#auth"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('auth');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 md:px-3.5 md:py-2 rounded-lg bg-[#0d5f52] text-white font-semibold text-xs md:text-[13px] hover:bg-[#00463b] transition-all shadow-sm cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">login</span>
              <span className="inline sm:hidden">Đăng nhập</span>
              <span className="hidden sm:inline">Đăng nhập/Đăng ký</span>
            </a>
          </div>
        </div>
      </header>

      <main className="w-full pt-14 md:pt-16 bg-[#f8f9ff] flex-1">
        <div className="relative w-full overflow-hidden bg-gradient-to-b from-[#00463b]/10 via-[#f8f9ff] to-[#f8f9ff] py-5 md:py-8 px-3 sm:px-6 md:px-8">
          <div className="max-w-7xl mx-auto flex flex-col gap-5 md:gap-6">
            {/* TOP HERO SUMMARY CARD */}
            <div className="relative bg-white rounded-xl shadow-md p-4 md:p-6 lg:p-8 overflow-hidden border border-[#E2E8F0]/60">
              <div className="absolute -right-20 -top-20 w-80 h-80 rounded-full bg-[#a9f0df]/30 blur-3xl pointer-events-none" />
              <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4 md:gap-6">
                <div className="flex flex-col gap-1.5 max-w-2xl">
                  <h1 className="font-headline text-xl md:text-2xl lg:text-3xl font-bold text-[#00463b] tracking-tight">
                    {activity.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-y-1.5 gap-x-4 text-[#3f4946] text-xs sm:text-[13px] mt-1">
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[#00463b] text-[18px]">
                        calendar_today
                      </span>
                      <span>{activity.dateRange}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[#059669] text-[18px]">
                        verified
                      </span>
                      <span>
                        Trưởng nhóm:{' '}
                        <strong className="text-[#0b1c30]">{activity.organizerName}</strong> (
                        {activity.organizerPhone})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Aggregate Stats */}
                <div className="grid grid-cols-2 gap-4 bg-[#eff4ff] p-3.5 md:p-4 rounded-xl shrink-0">
                  <div className="flex flex-col">
                    <span className="font-mono-num text-[10px] sm:text-[11px] text-[#3f4946] uppercase font-semibold">
                      Tổng chi phí
                    </span>
                    <span className="font-mono-num text-[17px] md:text-[20px] text-[#00463b] font-bold">
                      {formatVnd(activity.totalCost)}
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="font-mono-num text-[10px] sm:text-[11px] text-[#3f4946] uppercase font-semibold">
                      Tiến độ thu nợ
                    </span>
                    <span className="font-mono-num text-[17px] md:text-[20px] text-[#059669] font-bold">
                      {activity.settledCount} / {activity.totalMembers} bạn
                    </span>
                    <div className="w-full bg-[#e5eeff] h-1.5 rounded-full overflow-hidden mt-1.5">
                      <div
                        className="bg-[#059669] h-full rounded-full transition-all duration-300"
                        style={{ width: `${progressRatio}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* MEMBER IDENTITY SELECTOR */}
            <section className="flex flex-col gap-3 bg-white rounded-xl p-3.5 md:p-6 shadow-sm border border-[#E2E8F0]/50">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#00463b] text-[20px]">group</span>
                <h2 className="font-headline text-base md:text-[20px] text-[#0b1c30] font-semibold">
                  Chọn để thanh toán đúng phần của mình
                </h2>
              </div>

              <div
                id="member-selector-grid"
                className="overflow-x-auto flex gap-2.5 pt-2 pb-1 md:grid md:grid-cols-6"
              >
                {activity.members.map((m) => {
                  const isActive = m.id === selectedMember.id;
                  const oweVal = m.netBalance < 0 ? m.netBalance : 0;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMemberId(m.id)}
                      className={`member-chip group relative flex flex-col items-center text-center p-2.5 rounded-xl transition-all duration-200 shrink-0 min-w-[115px] md:min-w-0 min-h-[128px] cursor-pointer ${
                        isActive
                          ? 'bg-[#F0FDF9] shadow-md ring-2 ring-[#00463b]'
                          : 'bg-[#eff4ff] hover:bg-[#e5eeff]'
                      }`}
                    >
                      {isActive && (
                        <div className="absolute -top-2 bg-[#00463b] text-white text-[10px] font-mono-num font-bold px-2 py-0.5 rounded-full">
                          ĐANG CHỌN
                        </div>
                      )}
                      <div className="relative mt-1">
                        <div
                          className={`w-12 h-12 rounded-full font-headline flex items-center justify-center font-bold ${
                            m.role === 'organizer'
                              ? 'bg-[#0d5f52] text-white'
                              : isActive
                              ? 'bg-[#00463b] text-white'
                              : 'bg-[#d5e0f8] text-[#111c2d]'
                          }`}
                        >
                          {m.initials}
                        </div>
                        {m.paidStatus === 'settled' && (
                          <span className="absolute -bottom-1 -right-1 bg-[#059669] text-white rounded-full p-0.5">
                            <span className="material-symbols-outlined text-[12px] block">
                              check
                            </span>
                          </span>
                        )}
                      </div>
                      <span className="font-semibold text-[13px] text-[#0b1c30] mt-2 truncate w-full">
                        {m.name}
                      </span>
                      <span
                        className={`font-mono-num text-[10px] font-medium ${
                          m.role === 'organizer' || m.paidStatus === 'settled' || m.paidStatus === 'paid'
                            ? 'text-[#059669]'
                            : 'text-[#E11D48]'
                        }`}
                      >
                        {m.role === 'organizer'
                          ? 'Trưởng nhóm'
                          : m.paidStatus === 'settled' || m.paidStatus === 'paid'
                          ? 'Đã thanh toán'
                          : 'Chưa thanh toán'}
                      </span>
                      <span
                        className={`font-mono-num text-xs font-semibold mt-0.5 ${
                          m.netBalance >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                        }`}
                      >
                        {m.netBalance > 0
                          ? `+${formatVnd(m.netBalance)}`
                          : oweVal < 0
                          ? formatVnd(oweVal)
                          : '0 ₫'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2-COLUMN MAIN ACTION AREA */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
              {/* LEFT 5 COLS: 1-TOUCH VIETQR CARD */}
              <div className="lg:col-span-5 flex flex-col gap-4">
                <div className="bg-white rounded-xl shadow-lg p-4 md:p-6 flex flex-col gap-4 border border-[#E2E8F0]/60">
                  <div className="bg-[#F0FDF9] rounded-xl p-4 flex flex-col items-center justify-center text-center">
                    <span className="font-mono-num text-[11px] text-[#3f4946] uppercase tracking-wider">
                      Số tiền của{' '}
                      <strong id="current-member-name" className="text-[#00463b]">
                        {selectedMember.name}
                      </strong>
                    </span>
                    <div className="flex items-baseline gap-1 mt-1">
                      <span
                        id="current-debt-amount"
                        className={`font-headline text-3xl md:text-[38px] font-bold tabular-nums ${
                          rawOweAmount > 0 ? 'text-[#E11D48]' : 'text-[#059669]'
                        }`}
                      >
                        {formatNumberVnd(rawOweAmount)}
                      </span>
                      <span
                        className={`font-mono-num text-xl font-semibold ${
                          rawOweAmount > 0 ? 'text-[#E11D48]' : 'text-[#059669]'
                        }`}
                      >
                        ₫
                      </span>
                    </div>
                  </div>

                  {/* VietQR Frame */}
                  <div className="bg-white rounded-xl p-3 md:p-4 shadow-inner flex flex-col items-center border border-[#E2E8F0]">
                    <div className="flex items-center justify-between w-full px-1 mb-2">
                      <span className="font-mono-num text-[11px] text-[#00463b] font-bold flex items-center gap-1">
                        <span className="material-symbols-outlined text-[16px]">
                          account_balance
                        </span>
                        {activity.bankName}
                      </span>
                      <span className="font-mono-num text-[10px] text-[#3f4946] uppercase">
                        Napas 247 QuickPay
                      </span>
                    </div>

                    <div className="relative w-48 h-48 sm:w-52 sm:h-52 bg-white p-2 rounded-lg shadow-sm flex items-center justify-center">
                      <QrCodeGraphic sizeClass="w-full h-full" />
                    </div>

                    <div className="w-full flex flex-col gap-2 mt-3 pt-3 border-t border-[#E2E8F0]/60">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#3f4946]">Chủ tài khoản:</span>
                        <span className="font-semibold text-[#0b1c30] uppercase">
                          {activity.bankHolder}
                        </span>
                      </div>

                      <div className="flex items-center justify-between bg-[#eff4ff] px-3 py-2 rounded-lg gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className="font-mono-num text-[10px] text-[#3f4946] uppercase">
                            Số tài khoản {activity.bankName}
                          </span>
                          <span className="font-mono-num text-sm text-[#00463b] font-bold truncate">
                            {activity.bankAccount}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(activity.bankAccount);
                            onNotify('Đã sao chép Số tài khoản!', 'content_copy', 'success');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white text-[#00463b] hover:bg-[#F0FDF9] shadow-sm flex items-center gap-1 text-xs font-semibold shrink-0 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]">content_copy</span>
                          <span>Chép STK</span>
                        </button>
                      </div>

                      <div className="flex items-center justify-between bg-[#eff4ff] px-3 py-2 rounded-lg gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className="font-mono-num text-[10px] text-[#3f4946] uppercase">
                            Nội dung chuyển khoản
                          </span>
                          <span className="font-mono-num text-sm text-[#00463b] font-bold truncate">
                            {transferNote}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(transferNote);
                            onNotify('Đã sao chép Nội dung chuyển khoản!', 'content_copy', 'success');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white text-[#00463b] hover:bg-[#F0FDF9] shadow-sm flex items-center gap-1 text-xs font-semibold shrink-0 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]">content_copy</span>
                          <span>Chép ND</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(
                        `${activity.bankName} ${activity.bankAccount} - ${formatVnd(rawOweAmount)} - ${transferNote}`
                      );
                      onNotify(
                        `Đã sao chép lệnh chuyển ${formatVnd(rawOweAmount)} cho App Ngân Hàng!`,
                        'check_circle',
                        'success'
                      );
                    }}
                    className="w-full min-h-[46px] py-3 px-4 rounded-lg bg-[#0d5f52] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#00463b] transition-all shadow-md cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[20px]">open_in_new</span>
                    <span>Mở App Ngân Hàng Tự Động Điền</span>
                  </button>
                </div>
              </div>

              {/* RIGHT 7 COLS: ITEMIZED BILL BREAKDOWN & RECEIPTS */}
              <div className="lg:col-span-7 flex flex-col gap-4">
                <div className="bg-white rounded-xl shadow-sm p-4 md:p-6 flex flex-col gap-4 border border-[#E2E8F0]/60">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 gap-2 border-b border-[#E2E8F0]/60">
                    <h3
                      id="breakdown-title"
                      className="font-headline text-lg md:text-[20px] font-semibold text-[#0b1c30]"
                    >
                      Vì sao phần chi của {selectedMember.name} là{' '}
                      {formatVnd(selectedMember.shouldPay)}?
                    </h3>
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F0FDF9] text-[#059669] font-mono-num text-[11px] font-semibold self-start sm:self-auto">
                      <span className="material-symbols-outlined text-[14px]">fact_check</span>
                      {memberBreakdownItems.length} khoản tham gia
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    {memberBreakdownItems.map((it) => (
                      <div
                        key={it.id}
                        className={`p-2.5 sm:p-3 rounded-lg transition-colors flex items-center justify-between gap-2 ${
                          it.hasAlcohol
                            ? 'bg-[#FFFBEB]/70 border border-[#B45309]/20'
                            : 'hover:bg-[#eff4ff]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                              it.hasAlcohol
                                ? 'bg-[#ffdcc3] text-[#603100]'
                                : 'bg-[#e5eeff] text-[#00463b]'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[18px]">{it.icon}</span>
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-sm text-[#0b1c30] truncate">
                                {it.name}
                              </span>
                              {it.hasAlcohol && (
                                <span className="px-1.5 py-0.5 rounded bg-[#B45309]/20 text-[#B45309] font-mono-num text-[10px]">
                                  Tách riêng
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[#3f4946] text-xs">
                              <span className="font-mono-num text-[10px] bg-[#dce9ff] px-1.5 py-0.5 rounded">
                                {it.invoiceCode}
                              </span>
                              <span>
                                Tổng: {formatVnd(it.totalAmount)} • Chia {it.participantCount} người
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0 whitespace-nowrap pl-2">
                          <span className="font-mono-num text-sm text-[#0b1c30] font-bold">
                            {formatVnd(it.share)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Verification Bar */}
                  <div className="bg-[#eff4ff] rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-[#059669] text-[24px]">
                        calculate
                      </span>
                      <div className="flex flex-col">
                        <span className="font-semibold text-sm text-[#0b1c30]" style={{ display: 'none' }}>
                          Tổng phần chi đã đối soát
                        </span>
                        <span className="text-xs text-[#3f4946]">
                          Đã trừ khoản ứng trước ({formatVnd(selectedMember.advancePaid)})
                        </span>
                      </div>
                    </div>
                    <span
                      id="breakdown-total-calc"
                      className="font-mono-num text-lg font-bold text-[#00463b]"
                    >
                      = {formatVnd(selectedMember.shouldPay)}
                    </span>
                  </div>

                  {/* Original Receipt Evidence Photos: only render images returned by the API. */}
                  {evidencePhotos.length > 0 && <div className="pt-2">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[#00463b] text-[18px]">
                          photo_library
                        </span>
                        <span className="font-semibold text-sm text-[#0b1c30]">
                          Ảnh gốc hóa đơn đã quét OCR ({EVIDENCE_PHOTOS.length} ảnh tiêu biểu)
                        </span>
                      </div>
                    </div>

                    <div className="overflow-x-auto flex gap-2.5 sm:grid sm:grid-cols-3 pb-1">
                      {evidencePhotos.map((photo) => (
                        <div
                          key={photo.label}
                          onClick={() => setZoomPhoto(photo)}
                          className="group relative rounded-lg overflow-hidden bg-[#e5eeff] shadow-sm cursor-pointer aspect-video shrink-0 w-[180px] sm:w-auto"
                        >
                          {!imgErrors[photo.label] ? (
                            <img
                              src={photo.src}
                              alt={photo.alt}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setImgErrors((prev) => ({ ...prev, [photo.label]: true }))
                              }
                              className="w-full h-full object-cover transition-transform group-hover:scale-105"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center bg-[#F0FDF9] text-[#00463b] p-2">
                              <span className="material-symbols-outlined text-[24px]">
                                receipt_long
                              </span>
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-[#0b1c30]/85 via-transparent to-transparent flex items-end p-2">
                            <span className="text-white font-mono-num text-[11px] font-semibold">
                              {photo.label}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>}
                </div>
              </div>
            </div>

            {/* PUBLIC TRANSPARENCY LEADERBOARD */}
            <section className="bg-white rounded-xl p-4 md:p-6 lg:p-8 shadow-sm flex flex-col gap-4 border border-[#E2E8F0]/60">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#00463b] text-[22px]">balance</span>
                <h3 className="font-headline text-lg md:text-[20px] font-semibold text-[#0b1c30]">
                  Bảng Công Khai Minh Bạch Cả Nhóm
                </h3>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#e5eeff]">
                <table className="w-full text-left min-w-[640px]">
                  <thead>
                    <tr className="bg-[#eff4ff] text-[#3f4946] font-mono-num text-[11px] uppercase">
                      <th className="py-3 px-4 rounded-l-lg">Thành viên</th>
                      <th className="py-3 px-4">Đã ứng trước</th>
                      <th className="py-3 px-4">Phần tiền chịu</th>
                      <th className="py-3 px-4">Số dư ròng (Net)</th>
                      <th className="py-3 px-4 rounded-r-lg text-right">Trạng thái hoàn tất</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5eeff] text-sm">
                    {activity.members.map((m) => {
                      const isSelected = m.id === selectedMember.id;
                      return (
                        <tr
                          key={m.id}
                          onClick={() => setSelectedMemberId(m.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-[#F0FDF9]/70' : 'hover:bg-[#eff4ff]'
                          }`}
                        >
                          <td className="py-3.5 px-4 font-semibold text-[#0b1c30] flex items-center gap-2.5">
                            <div
                              className={`w-8 h-8 rounded-full font-bold text-xs flex items-center justify-center shrink-0 ${
                                m.role === 'organizer'
                                  ? 'bg-[#0d5f52] text-white'
                                  : isSelected
                                  ? 'bg-[#00463b] text-white'
                                  : 'bg-[#d5e0f8] text-[#111c2d]'
                              }`}
                            >
                              {m.initials}
                            </div>
                            <span>{m.name}</span>
                            {isSelected && (
                              <span className="text-[11px] font-mono-num text-[#00463b] bg-[#a9f0df]/40 px-1.5 py-0.5 rounded">
                                Đang chọn
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-mono-num text-[#0b1c30]">
                            {formatVnd(m.advancePaid)}
                          </td>
                          <td className="py-3.5 px-4 font-mono-num text-[#3f4946]">
                            {formatVnd(m.shouldPay)}
                          </td>
                          <td
                            className={`py-3.5 px-4 font-mono-num font-bold ${
                              m.netBalance >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                            }`}
                          >
                            {m.netBalance > 0 ? `+${formatVnd(m.netBalance)}` : formatVnd(m.netBalance)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            {m.role === 'organizer' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F0FDF9] text-[#059669] font-mono-num text-[11px] font-semibold">
                                <span className="material-symbols-outlined text-[14px]">
                                  done_all
                                </span>
                                Đã ứng tiền
                              </span>
                            ) : m.paidStatus === 'paid' || m.paidStatus === 'settled' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F0FDF9] text-[#059669] font-mono-num text-[11px] font-semibold">
                                <span className="material-symbols-outlined text-[14px]">check</span>
                                Đã thanh toán
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFF1F2] text-[#E11D48] font-mono-num text-[11px] font-bold">
                                <span className="material-symbols-outlined text-[14px]">
                                  pending
                                </span>
                                Chờ chuyển khoản
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Receipt Photo Zoom Lightbox */}
      {zoomPhoto && (
        <div
          className="fixed inset-0 z-50 modal-backdrop flex items-center justify-center p-4"
          onClick={() => setZoomPhoto(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[#00463b] text-white flex items-center justify-between">
              <span className="font-mono-num text-sm font-semibold">{zoomPhoto.label}</span>
              <button
                type="button"
                onClick={() => setZoomPhoto(null)}
                className="w-8 h-8 rounded-lg hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <img
              src={zoomPhoto.src}
              alt={zoomPhoto.alt}
              referrerPolicy="no-referrer"
              className="w-full max-h-[75vh] object-contain bg-slate-900"
            />
          </div>
        </div>
      )}
    </div>
  );
};
