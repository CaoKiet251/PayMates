import React, { useState } from 'react';
import { ExpenseItem, Member, Receipt } from '../types';
import { formatVnd } from '../utils/ledger';

interface ReceiptInspectorModalProps {
  receipts: Receipt[];
  expenses: ExpenseItem[];
  members: Member[];
  activeReceipt: Receipt | null;
  onSelectReceipt: (receipt: Receipt) => void;
  onClose: () => void;
}

export const ReceiptInspectorModal: React.FC<ReceiptInspectorModalProps> = ({
  receipts,
  expenses,
  members,
  activeReceipt,
  onSelectReceipt,
  onClose,
}) => {
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});

  if (!activeReceipt) return null;

  const relatedExpenses = expenses.filter(
    (e) => e.receiptId === activeReceipt.id
  );
  const showPhoto =
    Boolean(activeReceipt.imageUrl) && !imgErrors[activeReceipt.id];

  const getMemberName = (id: string) =>
    members.find((m) => m.id === id)?.name || id;

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Kiểm tra hóa đơn gốc OCR"
    >
      <div
        className="bg-surface-container-lowest rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-border"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-surface text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">
                document_scanner
              </span>
            </div>
            <div className="min-w-0">
              <h3 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface truncate">
                Đối soát hóa đơn gốc & Dữ liệu OCR
              </h3>
              <p className="text-xs text-on-surface-variant truncate">
                {activeReceipt.merchant} · {activeReceipt.date}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Đóng cửa sổ"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Receipt tabs */}
        <div className="px-4 sm:px-6 py-2.5 bg-surface-container-low border-b border-slate-border overflow-x-auto flex gap-2 no-scrollbar">
          {receipts.map((rec) => {
            const isActive = rec.id === activeReceipt.id;
            return (
              <button
                key={rec.id}
                type="button"
                onClick={() => onSelectReceipt(rec)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-primary text-on-primary shadow-sm font-semibold'
                    : 'bg-surface-container-lowest text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <span className="font-label-caps">{rec.code}</span>
                <span className="hidden sm:inline">
                  · {rec.title.replace(`${rec.code}: `, '')}
                </span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Left: Receipt Image or Styled Thermal Receipt Slip */}
          <div className="md:col-span-5 flex flex-col gap-3">
            <div className="rounded-xl overflow-hidden border border-slate-border bg-slate-surface aspect-[3/4] flex flex-col">
              {showPhoto ? (
                <img
                  src={activeReceipt.imageUrl}
                  alt={activeReceipt.imageAlt}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setImgErrors((prev) => ({
                      ...prev,
                      [activeReceipt.id]: true,
                    }))
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="flex-1 p-5 bg-white flex flex-col justify-between font-mono text-xs text-slate-text-strong">
                  <div>
                    <div className="text-center border-b border-dashed border-slate-300 pb-3 mb-3">
                      <p className="font-bold text-sm uppercase tracking-wide text-primary">
                        {activeReceipt.merchant}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {activeReceipt.date}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Chứng từ: {activeReceipt.code}
                      </p>
                    </div>
                    <div className="space-y-2.5">
                      {activeReceipt.ocrLines.map((line, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800">
                              {line.name}
                            </p>
                            <p className="text-slate-500">{line.qty}</p>
                          </div>
                          <span className="font-semibold whitespace-nowrap">
                            {formatVnd(line.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="border-t border-dashed border-slate-300 pt-3 mt-4 flex items-center justify-between font-bold text-sm text-primary">
                    <span>TỔNG CỘNG</span>
                    <span>{formatVnd(activeReceipt.totalAmount)}</span>
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between text-xs text-on-surface-variant px-1">
              <span>Độ chính xác quét OCR: {activeReceipt.ocrConfidence}</span>
              <span className="font-semibold text-primary">
                {activeReceipt.paidByText}
              </span>
            </div>
          </div>

          {/* Right: OCR Extracted Lines & Split Details */}
          <div className="md:col-span-7 flex flex-col gap-4">
            <div className="bg-emerald-surface rounded-xl p-4 flex items-center justify-between">
              <div>
                <span className="font-label-caps text-[10px] uppercase text-on-surface-variant font-semibold">
                  Tổng giá trị hóa đơn {activeReceipt.code}
                </span>
                <p className="font-display-lg text-2xl font-bold text-primary">
                  {formatVnd(activeReceipt.totalAmount)}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-lowest text-settled-teal text-xs font-semibold shadow-xs">
                <span className="material-symbols-outlined text-[15px]">
                  verified
                </span>
                Đã khớp sổ cái
              </span>
            </div>

            <div>
              <h4 className="font-title-md text-sm font-bold text-on-surface mb-2">
                Các mục được chia từ hóa đơn này ({relatedExpenses.length})
              </h4>
              <div className="space-y-2.5">
                {relatedExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="p-3 rounded-xl border border-slate-border bg-surface-container-low/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="material-symbols-outlined text-primary text-[18px]">
                          {exp.icon}
                        </span>
                        <span className="font-title-md text-sm font-semibold text-on-surface truncate">
                          {exp.title}
                        </span>
                      </div>
                      <span className="font-data-mono-md text-sm font-bold text-primary whitespace-nowrap">
                        {formatVnd(exp.totalAmount)}
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant mt-1">
                      {exp.specialReason || exp.subtitle}
                    </p>
                    <div className="mt-2 pt-2 border-t border-slate-border/60 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-on-surface-variant">
                      {exp.splits.map((s) => (
                        <span key={s.memberId} className="whitespace-nowrap">
                          {getMemberName(s.memberId)}:{' '}
                          <strong className="font-data-mono-md text-on-surface">
                            {formatVnd(s.amount)}
                          </strong>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
