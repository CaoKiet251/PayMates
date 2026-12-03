import React, { useEffect, useState } from 'react';
import { paymatesApi, type ApiSummary, type BalanceLine } from '../api';
import { Activity } from '../types';
import { formatNumberVnd, formatVnd } from '../data/seedData';
import { vietQrAccountNumber, vietQrImage, vietQrMemo, vietQrPayload } from '../vietqr';

interface PublicViewScreenProps {
  activity: Activity;
  hasWorkspaceSession: boolean;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

export const PublicViewScreen: React.FC<PublicViewScreenProps> = ({
  activity,
  hasWorkspaceSession,
  onNotify,
}) => {
  const payer = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('payer') : null;
  const returnHref = hasWorkspaceSession ? `/app/activities/${encodeURIComponent(activity.id)}` : '/app';
  const returnLabel = hasWorkspaceSession ? 'Quay lại hoạt động' : 'Đăng nhập';
  const eligibleMembers = activity.members.filter(({ active }) => active !== false);
  const defaultMember = eligibleMembers.find(({ id }) => id === payer);
  const [selectedMemberId, setSelectedMemberId] = useState(defaultMember?.id ?? '');
  const [zoomPhoto, setZoomPhoto] = useState<{ src: string; label: string; alt: string } | null>(null);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});
  const [explanation, setExplanation] = useState<{
    memberId: string; lines?: BalanceLine[]; error?: string; paymentReady?: boolean;
    member?: ApiSummary['members'][number];
  }>();
  const selectedMember = eligibleMembers.find(({ id }) => id === selectedMemberId);

  useEffect(() => {
    if (!selectedMemberId) return;
    const request = new AbortController();
    void paymatesApi.summary(activity.id, selectedMemberId, request.signal, 'public').then((result) => {
      if (!request.signal.aborted) setExplanation({ memberId: selectedMemberId, lines: result.breakdown ?? [], paymentReady: result.paymentReady,
        member: result.members.find(({ id }) => id === selectedMemberId) });
    }).catch((cause) => {
      if (!request.signal.aborted) setExplanation({ memberId: selectedMemberId, error: cause instanceof Error ? cause.message : 'Chưa tải được phần chia.' });
    });
    return () => request.abort();
  }, [activity.id, selectedMemberId]);

  async function openEvidence(invoice: Activity['invoices'][number]) {
    try {
      const { url } = await paymatesApi.receiptImage(activity.id, invoice.id);
      setZoomPhoto({ src: url, label: invoice.code || invoice.title, alt: invoice.title });
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Chưa mở được ảnh hóa đơn.', 'error', 'error');
    }
  }

  const evidencePhotos = activity.invoices
    .filter((invoice) => Boolean(invoice.imageUrl))
    .map((invoice) => ({
      src: invoice.imageUrl as string,
      label: invoice.code || invoice.title,
      alt: invoice.title,
    }));
  const savedImages = activity.invoices.filter(({ hasImage }) => hasImage);

  if (!selectedMember && eligibleMembers.length) {
    return <main className="min-h-screen bg-[#f8f9ff] px-4 py-10 text-[#0b1c30]">
      <section className="mx-auto max-w-xl space-y-4 rounded-2xl bg-white p-5 shadow-sm">
        <a href={returnHref} className="text-sm font-semibold text-[#00463b] underline">{returnLabel}</a>
        <h1 className="text-2xl font-bold">{activity.title}</h1>
        <h2 className="text-lg font-semibold">Bạn là ai trong nhóm?</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {eligibleMembers.map(({ id, name }) => <button key={id} type="button" className="min-h-11 rounded-xl border border-[#c8dfd8] px-3 text-[#00463b]"
            onClick={() => setSelectedMemberId(id)}>{name}</button>)}
        </div>
      </section>
    </main>;
  }

  if (!selectedMember) {
    return (
      <div className="min-h-screen bg-[#f8f9ff] flex items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <span className="material-symbols-outlined text-4xl text-slate-400">group_off</span>
          <h2 className="mt-3 text-lg font-semibold text-slate-900">Chưa có thành viên</h2>
          <p className="mt-2 text-sm text-slate-500">Activity này chưa có dữ liệu thành viên để đối soát.</p>
          <a href={returnHref} className="mt-5 inline-flex rounded-xl bg-[#00463b] px-5 py-2.5 text-sm font-semibold text-white">
            {returnLabel}
          </a>
        </div>
      </div>
    );
  }

  const currentExplanation = explanation?.memberId === selectedMember.id ? explanation : undefined;
  const memberBreakdownItems = (currentExplanation?.lines ?? []).map((line) => ({
    ...line, id: line.receiptId + '-' + line.itemId, hasAlcohol: false,
    icon: 'receipt_long',
  }));

  const balance = currentExplanation?.member ?? selectedMember;
  const rawOweAmount = balance.amountDue ?? 0;
  const transferNote = vietQrMemo(activity.id, selectedMember.id);
  const accountNumber = vietQrAccountNumber(activity.bankAccount);
  const isClosed = activity.status === 'settlement' || activity.status === 'completed';
  const payload = currentExplanation?.paymentReady && accountNumber && activity.bankHolder.trim() ? vietQrPayload({
    bankName: activity.bankName, bankAccount: accountNumber, amount: rawOweAmount, memo: transferNote,
  }) : null;

  const copyPaymentDetails = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onNotify(`Đã sao chép ${label}.`, 'content_copy', 'success');
    } catch {
      onNotify('Không thể sao chép tự động. Bạn có thể chọn văn bản để sao chép.', 'error', 'error');
    }
  };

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
              href={returnHref}
              className="inline-flex min-h-11 items-center gap-1.5 px-3 md:px-3.5 rounded-lg bg-[#0d5f52] text-white font-semibold text-xs md:text-[13px] hover:bg-[#00463b] transition-all shadow-sm"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">{hasWorkspaceSession ? 'arrow_back' : 'login'}</span>
              <span>{returnLabel}</span>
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
                  Đang xem phần của {selectedMember.name}
                </h2>
                <button type="button" onClick={() => setSelectedMemberId('')} className="ml-auto text-sm text-[#00463b] underline">Đổi người</button>
              </div>

              <div
                id="member-selector-grid"
                className="overflow-x-auto flex gap-2.5 pt-2 pb-1 md:grid md:grid-cols-6"
              >
                {eligibleMembers.map((m) => {
                  const isActive = m.id === selectedMember.id;
                  const oweVal = -(m.amountDue ?? 0);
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
                          oweVal < 0 ? 'text-[#E11D48]' : 'text-[#059669]'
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
                      {activity.status === 'completed' || activity.paymentReady ? 'Còn phải trả của' : 'Công nợ tạm tính của'}{' '}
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
                        {balance.amountDue === undefined ? '—' : formatNumberVnd(rawOweAmount)}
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

                  {payload && accountNumber ? (
                    <>
                      <div className="flex flex-col items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4">
                        <div className="flex w-full items-center justify-between gap-2 text-xs font-semibold text-[#00463b]">
                          <span>{activity.bankName}</span>
                          <span>VietQR NAPAS 247</span>
                        </div>
                        <img src={vietQrImage(payload)} alt="Mã VietQR chuyển khoản quyết toán" width={208} height={208} className="h-48 w-48 sm:h-52 sm:w-52" />
                        <p className="text-center text-xs text-[#545f73]">Quét mã bằng ứng dụng ngân hàng và kiểm tra tên người nhận, số tiền trước khi xác nhận.</p>
                        <dl className="grid w-full gap-2 rounded-lg bg-[#eff4ff] p-3 text-sm">
                          <div className="flex justify-between gap-3"><dt>Chủ tài khoản</dt><dd className="text-right font-semibold">{activity.bankHolder}</dd></div>
                          <div className="flex justify-between gap-3"><dt>Số tài khoản</dt><dd className="select-all font-mono font-semibold">{accountNumber}</dd></div>
                          <div className="flex justify-between gap-3"><dt>Nội dung chuyển khoản</dt><dd className="select-all text-right font-mono">{transferNote}</dd></div>
                        </dl>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyPaymentDetails(
                          [activity.bankName, accountNumber, activity.bankHolder, formatVnd(rawOweAmount), transferNote].join('\n'),
                          'thông tin chuyển khoản',
                        )}
                        className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#0d5f52] px-4 py-3 text-sm font-semibold text-white shadow-md hover:bg-[#00463b]"
                      >
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">content_copy</span>
                        Sao chép thông tin chuyển khoản
                      </button>
                    </>
                  ) : (
                    <p className="rounded-lg bg-[#F8FAFC] p-3 text-center text-sm text-[#545f73]">
                      {!isClosed ? 'Hoạt động đang diễn ra. VietQR sẽ hiện sau khi người tổ chức kết thúc hoạt động.'
                        : balance.amountDue === undefined ? 'Chưa tải được số tiền quyết toán.'
                        : !currentExplanation?.member && activity.paymentReady ? 'Đang kiểm tra số tiền để tạo VietQR…'
                        : rawOweAmount <= 0 ? 'Thành viên không còn khoản phải trả.' : !activity.paymentReady
                        ? 'Mã chuyển khoản sẽ hiện sau khi các hóa đơn được kiểm tra và duyệt.'
                        : 'Người tổ chức cần lưu tài khoản nhận chuyển khoản hợp lệ để tạo mã VietQR.'}
                    </p>
                  )}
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
                      {formatVnd(balance.shouldPay)}?
                    </h3>
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F0FDF9] text-[#059669] font-mono-num text-[11px] font-semibold self-start sm:self-auto">
                      <span className="material-symbols-outlined text-[14px]">fact_check</span>
                      {memberBreakdownItems.length} khoản tham gia
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    {!currentExplanation?.lines && <p role="status" className="text-sm text-slate-600">{currentExplanation?.error || 'Đang tải phần chia…'}</p>}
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
                                {it.receiptCode}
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

                  <dl className="grid grid-cols-2 gap-1 rounded-lg bg-[#eff4ff] p-3 text-sm">
                    <dt>Phần chi</dt><dd className="text-right">{formatVnd(balance.shouldPay)}</dd>
                    <dt>Đã ứng</dt><dd className="text-right">−{formatVnd(balance.advancePaid)}</dd>
                    <dt>Đã thanh toán</dt><dd className="text-right">−{formatVnd(balance.amountPaid ?? 0)}</dd>
                    <dt className="font-semibold">{activity.status === 'completed' || activity.paymentReady ? 'Còn phải trả' : 'Tạm tính'}</dt>
                    <dd id="breakdown-total-calc" className="text-right font-bold text-[#00463b]">{formatVnd(rawOweAmount)}</dd>
                  </dl>

                  {savedImages.length > 0 && <div className="space-y-2">
                    <h4 className="text-sm font-semibold">Ảnh gốc hóa đơn</h4>
                    {savedImages.map((invoice) => <button key={invoice.id} type="button" className="mr-2 rounded-lg bg-[#eff4ff] px-2 py-1.5 text-sm text-[#00463b]"
                      onClick={() => void openEvidence(invoice)}>{invoice.title}</button>)}
                  </div>}

                  {/* Original Receipt Evidence Photos: only render images returned by the API. */}
                  {evidencePhotos.length > 0 && <div className="pt-2">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[#00463b] text-[18px]">
                          photo_library
                        </span>
                        <span className="font-semibold text-sm text-[#0b1c30]">
                          Ảnh gốc hóa đơn đã quét OCR ({evidencePhotos.length} ảnh tiêu biểu)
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
                            {m.paidStatus !== 'unpaid' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F0FDF9] text-[#059669] font-mono-num text-[11px] font-semibold">
                                <span className="material-symbols-outlined text-[14px]">check</span>
                                Không còn nợ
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
