import React, { useState } from 'react';
import { paymatesApi } from '../api';
import { Activity, Invoice, ScreenId } from '../types';
import { formatNumberVnd, formatVnd } from '../data/seedData';
import { ShellLayout } from '../components/ShellLayout';
import { invoiceAllocationLines, memberShare } from '../invoice-allocation';

interface InvoiceDetailScreenProps {
  userName: string;
  activity: Activity;
  invoice: Invoice;
  onNavigate: (screen: ScreenId) => void;
  onOpenAgent: () => void;
  onLogout: () => void;
  onToggleItemParticipant: (
    activityId: string,
    invoiceId: string,
    itemId: string,
    memberId: string
  ) => void;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

export const InvoiceDetailScreen: React.FC<InvoiceDetailScreenProps> = ({
  userName,
  activity,
  invoice,
  onNavigate,
  onOpenAgent,
  onLogout,
  onToggleItemParticipant,
  onNotify,
}) => {
  const [mobileView, setMobileView] = useState<'alloc' | 'receipt'>('alloc');
  const [zoomOpen, setZoomOpen] = useState(false);
  const [evidence, setEvidence] = useState<{ receiptId: string; url: string }>();
  const [loadingEvidence, setLoadingEvidence] = useState(false);
  async function openEvidence() {
    setLoadingEvidence(true);
    try {
      const { url } = await paymatesApi.receiptImage(activity.id, invoice.id);
      setEvidence({ receiptId: invoice.id, url });
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Chưa mở được ảnh hóa đơn.', 'error', 'error');
    } finally {
      setLoadingEvidence(false);
    }
  }

  const allocationLines = invoiceAllocationLines(invoice);
  const memberObligations = activity.members.map((m) => {
    const share = allocationLines.reduce((sum, line) => sum + (memberShare(line, m.id) ?? 0), 0);
    const isPayer = m.id === invoice.payerId;
    return {
      ...m,
      invoiceShare: share,
      isPayer,
      netForInvoice: (isPayer ? invoice.amount : 0) - share,
    };
  });

  const handleDownloadReceiptText = () => {
    const lines = [
      `${invoice.merchantName || invoice.title}`,
      `${invoice.merchantAddress || ''}`,
      `${invoice.code} • ${invoice.timestamp || ''}`,
      '------------------------------------',
      ...invoice.items.map((it, i) => `${i + 1}. ${it.name}: ${formatVnd(it.amount)}`),
      '------------------------------------',
      `TỔNG CỘNG: ${formatVnd(invoice.amount)}`,
      `Người trả trước: ${invoice.payerName}`,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoice.code.replace(/\s+/g, '_')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Đã tải chứng từ đối soát hóa đơn!', 'download', 'success');
  };

  return (
    <ShellLayout
      activeTab="activities"
      userName={userName}
      onNavigate={onNavigate}
      onOpenAgent={onOpenAgent}
      onLogout={onLogout}
      onNotify={(msg) => onNotify(msg)}
      breadcrumb={
        <>
          <span>{activity.title}</span>
          <span>/</span>
          <span className="text-[#00463b] font-semibold">{invoice.code}</span>
        </>
      }
    >
      {/* Sub-Header & Navigation Toolbar */}
      <section className="w-full px-4 sm:px-6 lg:px-8 py-3.5 bg-white border-b border-[#E2E8F0] shadow-xs">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <a
            href="#chi-tiet-hoat-dong"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('activity-detail');
            }}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#00463b] hover:text-[#0d5f52] transition-colors group cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px] transition-transform group-hover:-translate-x-1">
              arrow_back
            </span>
            <span>Quay lại Chi tiết hoạt động</span>
          </a>
          <span className="text-xs text-[#545f73] font-mono-num">
            {invoice.merchantName || invoice.code} • {invoice.timestamp || 'Đã đối soát'}
          </span>
        </div>

        <div className="max-w-7xl mx-auto pt-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-[#00463b] flex items-center justify-center text-white shadow-md shrink-0">
              <span className="material-symbols-outlined text-[24px]">{invoice.icon}</span>
            </div>
            <div>
              <h1 className="text-lg sm:text-2xl font-bold font-headline text-[#0b1c30] tracking-tight">
                {invoice.title}
              </h1>
              <p className="text-xs text-[#545f73]">
                Tổng thanh toán:{' '}
                <strong className="font-mono-num text-[#00463b]">{formatVnd(invoice.amount)}</strong>{' '}
                • Người trả trước: <strong>{invoice.payerName}</strong>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Mobile Segmented Tabs */}
      <div className="lg:hidden w-full px-4 pt-4">
        <div className="max-w-7xl mx-auto grid grid-cols-2 p-1 bg-[#e5eeff] rounded-xl gap-1 text-xs font-semibold text-center">
          <button
            type="button"
            onClick={() => setMobileView('alloc')}
            className={`py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              mobileView === 'alloc'
                ? 'bg-white text-[#00463b] shadow-xs font-semibold'
                : 'text-[#545f73]'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">restaurant_menu</span>
            <span>Món &amp; Nghĩa vụ ({invoice.items.length} món)</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileView('receipt')}
            className={`py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              mobileView === 'receipt'
                ? 'bg-white text-[#00463b] shadow-xs font-semibold'
                : 'text-[#545f73]'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">document_scanner</span>
            <span>Hóa đơn gốc (OCR)</span>
          </button>
        </div>
      </div>

      {(invoice.hasImage || invoice.imageUrl) && <div className="mx-auto max-w-7xl space-y-2 px-4 pt-4">
        {invoice.hasImage && <button type="button" onClick={() => void openEvidence()} disabled={loadingEvidence}
          className="rounded-lg bg-[#e4f3ee] px-3 py-2 text-sm font-semibold text-[#00463b]">{loadingEvidence ? 'Đang mở ảnh…' : 'Xem ảnh gốc hóa đơn'}</button>}
        {(evidence?.receiptId === invoice.id ? evidence.url : invoice.imageUrl) && <img referrerPolicy="no-referrer" alt="Ảnh gốc hóa đơn"
          src={evidence?.receiptId === invoice.id ? evidence.url : invoice.imageUrl} className="max-h-[65dvh] max-w-full rounded-lg object-contain" />}
      </div>}
      {/* Main 12-Col Workspace */}
      <div className="w-full px-4 sm:px-6 lg:px-8 py-5 max-w-7xl mx-auto pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          {/* Right/Main 7 cols: Item Breakdown & Settlement Table */}
          <section
            className={`lg:col-span-7 flex flex-col gap-5 order-1 lg:order-2 ${
              mobileView === 'alloc' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            {/* Card 1: Dish & Allocation */}
            <div className="bg-white rounded-xl shadow-sm border border-[#E2E8F0] p-4 sm:p-5 flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E2E8F0]">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#00463b] text-[20px]">
                    fastfood
                  </span>
                  <h3 className="text-sm sm:text-base text-[#0b1c30] font-bold">
                    Danh Sách Món &amp; Phân Bổ ({invoice.items.length} Món)
                  </h3>
                </div>
                <span className="text-[11px] text-[#545f73]">
                  Chạm vào tên thành viên để điều chỉnh phân bổ
                </span>
              </div>

              <div className="flex flex-col gap-2.5">
                {invoice.items.map((item, idx) => {
                  const pCount = item.participantIds.length;
                  const isSpecial =
                    item.hasAlcohol || item.participantIds.length < activity.members.length;

                  return (
                    <div
                      key={item.id}
                      className={`p-3 rounded-lg transition-colors flex flex-col gap-2.5 border ${
                        isSpecial
                          ? 'bg-amber-50/70 border-amber-200/80 shadow-xs'
                          : 'bg-[#eff4ff] hover:bg-[#e5eeff]/70 border-[#E2E8F0]/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${
                              isSpecial
                                ? 'bg-[#B45309] text-white'
                                : 'bg-[#a9f0df] text-[#00201b]'
                            }`}
                          >
                            {idx + 1}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm text-[#0b1c30] font-bold leading-snug">
                              {item.name}
                            </h4>
                            <span
                              className={`text-xs block mt-0.5 ${
                                isSpecial ? 'text-[#B45309] font-medium' : 'text-[#545f73]'
                              }`}
                            >
                              {item.shares ? 'Số tiền từng người' : `Chia ${pCount} người`}
                            </span>
                          </div>
                        </div>
                        <span
                          className={`font-mono-num text-sm sm:text-base font-bold shrink-0 text-right whitespace-nowrap ${
                            isSpecial ? 'text-[#B45309]' : 'text-[#0b1c30]'
                          }`}
                        >
                          {formatVnd(item.amount)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pl-8 sm:pl-9">
                        {activity.members.map((m) => {
                          const ids = item.participantIds.length ? item.participantIds : invoice.participantIds;
                          const included = ids.includes(m.id);
                          const amount = item.shares?.find(({ personId }) => personId === m.id)?.amount;
                          if (item.shares && amount === undefined) return null;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              disabled={activity.canEditReceipts === false || Boolean(item.shares)}
                              onClick={() =>
                                onToggleItemParticipant(activity.id, invoice.id, item.id, m.id)
                              }
                              className={`px-2 py-0.5 rounded text-xs flex items-center gap-1 shadow-xs border transition-all cursor-pointer disabled:cursor-default ${
                                included
                                  ? 'bg-white text-[#0b1c30] border-[#00463b]/25'
                                  : 'bg-slate-200/70 text-slate-400 border-slate-300 line-through opacity-70'
                              }`}
                            >
                              <span
                                className={`w-4 h-4 rounded-full text-[9px] flex items-center justify-center font-bold ${
                                  included
                                    ? m.role === 'organizer'
                                      ? 'bg-[#00463b] text-white'
                                      : 'bg-[#545f73] text-white'
                                    : 'bg-slate-300 text-slate-500'
                                }`}
                              >
                                {m.initials}
                              </span>
                              <span>{m.name}{amount !== undefined && ` · ${formatVnd(amount)}`}</span>
                            </button>
                          );
                        })}
                        {item.shares && activity.canEditReceipts !== false && (
                          <button type="button" className="px-1 text-xs font-semibold text-[#00463b] underline" onClick={onOpenAgent}>Chỉnh cách chia</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Card 2: Member Settlement Obligations for this Invoice */}
            <div className="bg-white rounded-xl shadow-sm border border-[#E2E8F0] p-4 sm:p-5 flex flex-col gap-3.5">
              <div className="flex items-center gap-2 pb-2.5 border-b border-[#E2E8F0]">
                <span className="material-symbols-outlined text-[#00463b] text-[20px]">
                  account_balance
                </span>
                <h3 className="text-sm sm:text-base text-[#0b1c30] font-bold">
                  Nghĩa Vụ Chi Trả Từng Thành Viên
                </h3>
              </div>

              <div className="overflow-x-auto custom-scrollbar -mx-2 sm:mx-0">
                <table className="w-full text-left border-collapse min-w-[500px]">
                  <thead>
                    <tr className="bg-[#eff4ff] text-[#545f73] font-mono-num text-xs">
                      <th className="py-2.5 px-3 rounded-l-lg font-semibold">Thành viên</th>
                      <th className="py-2.5 px-3 text-right font-semibold">Phải chịu</th>
                      <th className="py-2.5 px-3 text-center rounded-r-lg font-semibold">
                        Trạng thái
                      </th>
                    </tr>
                  </thead>
                  <tbody className="text-[#0b1c30] text-xs sm:text-sm divide-y divide-[#E2E8F0]/50">
                    {memberObligations.map((m) => (
                      <tr
                        key={m.id}
                        className={`transition-colors ${
                          m.isPayer
                            ? 'bg-[#F0FDF9]/60 hover:bg-[#F0FDF9]'
                            : m.paidStatus === 'unpaid'
                            ? 'bg-amber-50/40 hover:bg-amber-50/80'
                            : 'hover:bg-[#eff4ff]/60'
                        }`}
                      >
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                m.isPayer
                                  ? 'bg-[#00463b] text-white'
                                  : m.paidStatus === 'unpaid'
                                  ? 'bg-[#B45309]/20 text-[#B45309]'
                                  : 'bg-[#d5e0f8] text-[#586377]'
                              }`}
                            >
                              {m.initials}
                            </div>
                            <div>
                              <span className="font-semibold text-[#0b1c30] block leading-tight">
                                {m.name}
                              </span>
                              {m.isPayer && (
                                <span className="font-mono-num text-[10px] text-[#059669] font-semibold block">
                                  Người trả trước
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <span
                            className={`font-mono-num font-bold block ${
                              m.paidStatus === 'unpaid'
                                ? 'text-[#B45309]'
                                : 'text-[#0b1c30]'
                            }`}
                          >
                            {formatVnd(m.invoiceShare)}
                          </span>
                          {m.isPayer && (
                            <span className="text-[10px] text-[#545f73] block">
                              (Đã ứng {formatVnd(invoice.amount)})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {m.isPayer ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#a9f0df] text-[#00201b]">
                              Nhận lại {formatVnd(Math.max(0, invoice.amount - m.invoiceShare))}
                            </span>
                          ) : m.paidStatus === 'unpaid' ? (
                            <button
                              type="button"
                              onClick={() =>
                                onNotify(`Đã gửi nhắc nợ qua Zalo tới ${m.name}!`, 'send', 'success')
                              }
                              className="px-2.5 py-1 rounded-md bg-[#B45309] text-white text-[10px] font-semibold hover:opacity-90 shadow-xs cursor-pointer"
                            >
                              Nhắc chuyển
                            </button>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#F0FDF9] text-[#059669]">
                              Đã chuyển khoản
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Left 5 cols: Thermal Paper Receipt & Quick Audit */}
          <aside
            className={`lg:col-span-5 flex flex-col gap-5 order-2 lg:order-1 ${
              mobileView === 'receipt' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="bg-white rounded-xl shadow-sm border border-[#E2E8F0] p-4 sm:p-5 flex flex-col gap-3.5">
              <div className="flex items-center justify-between pb-2.5 border-b border-[#E2E8F0]">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#00463b] text-[20px]">
                    document_scanner
                  </span>
                  <h3 className="text-sm sm:text-base text-[#0b1c30] font-bold">
                    Chứng Từ Gốc (OCR)
                  </h3>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoomOpen(true)}
                    title="Phóng to xem ảnh scan"
                    className="p-1.5 rounded-md hover:bg-[#e5eeff] text-[#545f73] hover:text-[#0b1c30] transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]">zoom_in</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadReceiptText}
                    title="Tải tệp chứng từ"
                    className="p-1.5 rounded-md hover:bg-[#e5eeff] text-[#545f73] hover:text-[#0b1c30] transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]">download</span>
                  </button>
                </div>
              </div>

              {/* Thermal Paper Representation */}
              <div className="relative bg-amber-50/70 p-4 rounded-lg shadow-inner flex flex-col border border-amber-100 font-mono-num">
                {/* Top Jagged Edge */}
                <div className="w-full h-2 mb-2 opacity-25 flex overflow-hidden">
                  <svg className="w-full h-full fill-current text-[#545f73]" preserveAspectRatio="none" viewBox="0 0 100 10">
                    <polygon points="0,0 2,10 4,0 6,10 8,0 10,10 12,0 14,10 16,0 18,10 20,0 22,10 24,0 26,10 28,0 30,10 32,0 34,10 36,0 38,10 40,0 42,10 44,0 46,10 48,0 50,10 52,0 54,10 56,0 58,10 60,0 62,10 64,0 66,10 68,0 70,10 72,0 74,10 76,0 78,10 80,0 82,10 84,0 86,10 88,0 90,10 92,0 94,10 96,0 98,10 100,0" />
                  </svg>
                </div>

                <div className="flex flex-col gap-2 text-[#3f4946] text-xs">
                  <div className="text-center pb-2 border-b border-dashed border-[#545f73]/30">
                    <span className="text-sm font-bold text-[#0b1c30] block tracking-wider uppercase font-headline">
                      {invoice.merchantName || invoice.title}
                    </span>
                    {invoice.merchantAddress && (
                      <span className="text-[11px] text-[#545f73] block">
                        {invoice.merchantAddress}
                      </span>
                    )}
                    <span className="text-[10px] text-[#545f73] block pt-0.5">
                      {invoice.code} • {invoice.timestamp || 'Đã xác thực OCR'}
                    </span>
                  </div>

                  <div className="py-1.5 space-y-1.5 text-[#0b1c30] border-b border-dashed border-[#545f73]/30 text-xs">
                    {invoice.items.map((it, idx) => (
                      <div
                        key={it.id}
                        className={`flex justify-between items-center gap-1 ${
                          it.hasAlcohol ? 'text-[#B45309] font-medium' : ''
                        }`}
                      >
                        <span className="truncate">
                          {idx + 1}. {it.name}
                        </span>
                        <span className="font-semibold text-right shrink-0">
                          {formatNumberVnd(it.amount)} đ
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-1 flex justify-between items-baseline font-bold">
                    <span className="text-xs uppercase text-[#0b1c30]">TỔNG CỘNG:</span>
                    <span className="text-sm sm:text-base text-[#00463b] font-bold">
                      {formatVnd(invoice.amount)}
                    </span>
                  </div>
                  <div className="pt-1 text-center text-[#545f73] text-[10px]">
                    <span>Đã thanh toán qua VietQR Napas ({activity.bankName})</span>
                  </div>
                </div>

                {/* Bottom Jagged Edge */}
                <div className="w-full h-2 mt-2 opacity-25 flex overflow-hidden rotate-180">
                  <svg className="w-full h-full fill-current text-[#545f73]" preserveAspectRatio="none" viewBox="0 0 100 10">
                    <polygon points="0,0 2,10 4,0 6,10 8,0 10,10 12,0 14,10 16,0 18,10 20,0 22,10 24,0 26,10 28,0 30,10 32,0 34,10 36,0 38,10 40,0 42,10 44,0 46,10 48,0 50,10 52,0 54,10 56,0 58,10 60,0 62,10 64,0 66,10 68,0 70,10 72,0 74,10 76,0 78,10 80,0 82,10 84,0 86,10 88,0 90,10 92,0 94,10 96,0 98,10 100,0" />
                  </svg>
                </div>
              </div>
            </div>

            {/* Quick Payer Audit Card */}
            <div className="bg-white rounded-xl shadow-sm border border-[#E2E8F0] p-4 flex flex-col gap-2">
              <span className="font-mono-num text-[11px] uppercase text-[#545f73] font-semibold">
                Đối soát nguồn chi
              </span>
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-[#00463b] text-white flex items-center justify-center font-bold text-xs shadow-xs">
                    {activity.members.find((m) => m.id === invoice.payerId)?.initials || 'MT'}
                  </div>
                  <div>
                    <p className="text-xs sm:text-sm text-[#0b1c30] font-bold">
                      {invoice.payerName} (Người trả trước)
                    </p>
                    <p className="text-[11px] text-[#545f73]">
                      Đã thanh toán toàn bộ {formatVnd(invoice.amount)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setZoomOpen(true)}
                  className="px-2.5 py-1 text-xs rounded-lg bg-[#eff4ff] hover:bg-[#e5eeff] text-[#00463b] font-medium transition-colors cursor-pointer"
                >
                  Xem bill
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Receipt Zoom Lightbox */}
      {zoomOpen && (
        <div
          className="fixed inset-0 z-50 modal-backdrop flex items-center justify-center p-4"
          onClick={() => setZoomOpen(false)}
        >
          <div
            className="bg-amber-50 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-amber-200 font-mono-num relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomOpen(false)}
              className="absolute top-3 right-3 w-8 h-8 rounded-lg hover:bg-amber-200/50 flex items-center justify-center text-[#0b1c30] cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
            <div className="text-center pb-3 border-b border-dashed border-slate-400">
              <h4 className="font-bold text-base text-[#0b1c30]">
                {invoice.merchantName || invoice.title}
              </h4>
              <p className="text-xs text-[#545f73]">{invoice.code}</p>
            </div>
            <div className="py-3 space-y-2 text-xs text-[#0b1c30] border-b border-dashed border-slate-400">
              {invoice.items.map((it, i) => (
                <div key={it.id} className="flex justify-between gap-2">
                  <span>
                    {i + 1}. {it.name}
                  </span>
                  <span className="font-bold shrink-0">{formatVnd(it.amount)}</span>
                </div>
              ))}
            </div>
            <div className="pt-3 flex justify-between font-bold text-base text-[#00463b]">
              <span>TỔNG CỘNG:</span>
              <span>{formatVnd(invoice.amount)}</span>
            </div>
          </div>
        </div>
      )}
    </ShellLayout>
  );
};
