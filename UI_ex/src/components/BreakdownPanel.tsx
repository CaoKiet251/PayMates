import React from 'react';
import { ComputedMemberLedger, ExpenseItem, Receipt } from '../types';
import {
  formatCompactK,
  formatNumberVnd,
  formatVnd,
} from '../utils/ledger';
import { ReceiptThumbnail } from './ReceiptThumbnail';

interface BreakdownPanelProps {
  ledger: ComputedMemberLedger;
  receipts: Receipt[];
  onSelectReceipt: (receipt: Receipt) => void;
  onViewAllReceipts: () => void;
  onInspectExpense: (expense: ExpenseItem) => void;
}

export const BreakdownPanel: React.FC<BreakdownPanelProps> = ({
  ledger,
  receipts,
  onSelectReceipt,
  onViewAllReceipts,
  onInspectExpense,
}) => {
  const { member, items, totalShare, totalAdvanced, amountToPay, rawNet } =
    ledger;

  const isLeader = Boolean(member.isLeader);
  const formulaTerms = items.map((i) => formatCompactK(i.memberShare));
  const formulaText =
    formulaTerms.length > 0 ? formulaTerms.join(' + ') : '0 ₫';

  const displayTargetAmount = isLeader
    ? `+${formatNumberVnd(Math.max(0, rawNet))} ₫`
    : member.settled
    ? '0 ₫'
    : `${formatNumberVnd(amountToPay)} ₫`;

  const displayTitle = isLeader
    ? `Chi tiết chi tiêu của ${member.name} (Đã ứng ${formatVnd(totalAdvanced)})`
    : member.settled
    ? `Chi tiết phần chi của ${member.name} (Đã hoàn tất ${formatVnd(totalShare)})`
    : `Vì sao số tiền của bạn là ${formatNumberVnd(amountToPay)} ₫?`;

  const previewReceipts = receipts.slice(0, 3);

  return (
    <div className="bg-surface-container-lowest rounded-xl shadow-sm p-4 md:p-6 flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-1 gap-2">
        <div>
          <h3 className="font-headline-sm text-lg md:text-xl text-on-surface font-semibold">
            {displayTitle}
          </h3>
        </div>
        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-surface text-settled-teal font-label-caps text-[11px] font-semibold self-start sm:self-auto whitespace-nowrap shrink-0">
          <span className="material-symbols-outlined text-[14px]">
            fact_check
          </span>
          {items.length} khoản tham gia
        </span>
      </div>

      {/* Breakdown list items */}
      {items.length === 0 ? (
        <div className="py-10 px-4 text-center rounded-xl bg-surface-container-low/60 text-on-surface-variant text-sm">
          Thành viên này chưa tham gia khoản chi nào trong chuyến đi.
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {items.map(({ expense, memberShare }) => {
            const isSpecial = Boolean(expense.isSpecialSplit);
            return (
              <button
                key={expense.id}
                type="button"
                onClick={() => onInspectExpense(expense)}
                className={`w-full text-left p-2.5 md:p-3 rounded-lg transition-colors flex items-center justify-between gap-2 md:gap-3 cursor-pointer ${
                  isSpecial
                    ? 'bg-clarification-bg/65 hover:bg-clarification-bg'
                    : 'hover:bg-surface-container-low'
                }`}
              >
                <div className="flex items-start gap-2.5 md:gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      isSpecial
                        ? 'bg-tertiary-fixed text-tertiary'
                        : 'bg-surface-container text-primary'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {expense.icon}
                    </span>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`font-title-md text-sm text-on-surface truncate ${
                          isSpecial ? 'font-semibold' : 'font-medium'
                        }`}
                      >
                        {expense.title}
                      </span>
                      {expense.specialTag && (
                        <span className="px-1.5 py-0.5 rounded bg-clarification-amber/20 text-clarification-amber font-label-caps text-[10px] font-semibold shrink-0 whitespace-nowrap">
                          {expense.specialTag}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 md:gap-2 text-on-surface-variant font-body-sm text-[11px] md:text-xs mt-0.5">
                      <span className="font-label-caps text-[10px] bg-surface-container-high text-on-surface px-1.5 py-0.5 rounded font-semibold">
                        {expense.receiptCode}
                      </span>
                      <span
                        className={
                          isSpecial
                            ? 'text-clarification-amber font-medium'
                            : ''
                        }
                      >
                        {expense.specialReason || expense.subtitle}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 whitespace-nowrap pl-2">
                  <span
                    className={`font-data-mono-md text-sm ${
                      isSpecial
                        ? 'text-primary font-bold'
                        : 'text-on-surface font-semibold'
                    }`}
                  >
                    {formatVnd(memberShare)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Mathematical verification bar */}
      <div className="bg-surface-container-low rounded-xl p-3.5 md:p-4 flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-settled-teal text-[22px] shrink-0">
              calculate
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-title-md text-xs sm:text-sm text-on-surface font-semibold">
                Tổng cộng kiểm toán (Phần tiền chịu)
              </span>
              <span className="font-body-sm text-[11px] sm:text-xs text-on-surface-variant break-words">
                {formulaText} ={' '}
                <strong className="text-on-surface">
                  {formatVnd(totalShare)}
                </strong>
              </span>
            </div>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <span
              className={`font-data-mono-lg text-lg md:text-xl font-bold ${
                !isLeader && !member.settled && rawNet < 0
                  ? 'text-debt-coral'
                  : 'text-settled-teal'
              }`}
            >
              {totalAdvanced > 0 || member.settled
                ? formatVnd(totalShare)
                : `= ${displayTargetAmount}`}
            </span>
          </div>
        </div>

        {(totalAdvanced > 0 || member.settled) && (
          <div className="pt-2 border-t border-outline-variant/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            {totalAdvanced > 0 ? (
              <span className="text-on-surface-variant">
                Trừ tiền đã ứng trước:{' '}
                <strong className="font-data-mono-md text-primary">
                  -{formatVnd(totalAdvanced)}
                </strong>
              </span>
            ) : (
              <span className="text-settled-teal font-medium">
                Đã chuyển khoản thanh toán đủ {formatVnd(totalShare)}
              </span>
            )}
            <span className="font-data-mono-md font-bold text-sm">
              {isLeader ? (
                <span className="text-settled-teal">
                  Còn thu về: {displayTargetAmount}
                </span>
              ) : member.settled ? (
                <span className="text-settled-teal">Số dư cần trả: 0 ₫</span>
              ) : (
                <span className="text-debt-coral">
                  Số tiền cần chuyển: {displayTargetAmount}
                </span>
              )}
            </span>
          </div>
        )}
      </div>

      {/* ORIGINAL RECEIPT EVIDENCE OCR PREVIEW */}
      <div className="pt-1">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-1.5">
            <span className="material-symbols-outlined text-primary text-[18px]">
              photo_library
            </span>
            <span className="font-title-md text-sm text-on-surface font-semibold">
              Ảnh gốc hóa đơn đã quét OCR ({receipts.length} ảnh)
            </span>
          </div>
          <button
            type="button"
            onClick={onViewAllReceipts}
            className="text-primary hover:text-settled-teal font-body-sm text-xs md:text-sm font-medium flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
          >
            <span>Xem cả {receipts.length} hóa đơn</span>
            <span className="material-symbols-outlined text-[16px]">
              chevron_right
            </span>
          </button>
        </div>

        <div className="overflow-x-auto flex gap-2.5 sm:grid sm:grid-cols-3 pb-1 -mx-1 px-1 no-scrollbar">
          {previewReceipts.map((rec) => (
            <ReceiptThumbnail
              key={rec.id}
              receipt={rec}
              onClick={onSelectReceipt}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
