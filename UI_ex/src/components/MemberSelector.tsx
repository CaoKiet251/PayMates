import React from 'react';
import { ComputedMemberLedger } from '../types';
import { formatNumberVnd, formatSignedVnd } from '../utils/ledger';

interface MemberSelectorProps {
  ledgers: ComputedMemberLedger[];
  selectedMemberId: string;
  onSelectMember: (id: string) => void;
}

export const MemberSelector: React.FC<MemberSelectorProps> = ({
  ledgers,
  selectedMemberId,
  onSelectMember,
}) => {
  return (
    <section className="flex flex-col gap-3 bg-surface-container-lowest rounded-xl p-3.5 md:p-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-primary text-[20px]">
            group
          </span>
          <h2 className="font-headline-sm text-base md:text-xl text-on-surface font-semibold">
            Chọn để thanh toán đúng phần của mình
          </h2>
        </div>
      </div>

      <div className="overflow-x-auto flex gap-2.5 pt-2.5 pb-1 -mx-2 px-2 md:mx-0 md:px-0 md:grid md:grid-cols-6 no-scrollbar">
        {ledgers.map(({ member, rawNet, amountToPay }) => {
          const isSelected = member.id === selectedMemberId;
          const isLeader = Boolean(member.isLeader);
          const isSettled = !isLeader && member.settled;
          const owesMoney = !isLeader && !member.settled && rawNet < 0;
          const isUrgent = owesMoney && member.id === 'annguyen';

          let statusLabel = 'Đã thanh toán';
          let statusColorClass = 'text-settled-teal font-medium';
          let amountText = '0 ₫';
          let amountColorClass = 'text-settled-teal font-semibold';

          if (isLeader) {
            statusLabel = 'Trưởng nhóm';
            amountText = formatSignedVnd(rawNet);
          } else if (owesMoney) {
            statusLabel = isUrgent ? 'Chưa thanh toán' : 'Cần hoàn tất';
            statusColorClass = isUrgent
              ? 'text-debt-coral font-bold'
              : 'text-debt-coral font-medium';
            amountText = `-${formatNumberVnd(amountToPay)} ₫`;
            amountColorClass = isUrgent
              ? 'text-debt-coral font-bold'
              : 'text-debt-coral font-semibold';
          } else if (isSettled) {
            statusLabel = member.settledDate
              ? `Đã chuyển ${member.settledDate}`
              : 'Đã thanh toán';
            amountText = '0 ₫';
          }

          return (
            <button
              key={member.id}
              type="button"
              onClick={() => onSelectMember(member.id)}
              className={`group relative flex flex-col items-center text-center p-2.5 rounded-xl transition-all duration-200 shrink-0 min-w-[114px] md:min-w-0 min-h-[128px] cursor-pointer ${
                isSelected
                  ? 'bg-emerald-surface shadow-md ring-2 ring-primary'
                  : 'bg-surface-container-low hover:bg-surface-container'
              } ${isSettled && !isSelected ? 'opacity-90' : ''}`}
            >
              {isSelected && (
                <div className="absolute -top-2.5 bg-primary text-on-primary text-[10px] font-label-caps font-bold px-2 py-0.5 rounded-full whitespace-nowrap">
                  ĐANG CHỌN
                </div>
              )}

              <div className="relative mt-0.5">
                <div
                  className={`w-12 h-12 rounded-full font-headline-sm flex items-center justify-center font-bold text-base ${
                    isLeader
                      ? 'bg-primary-container text-on-primary'
                      : isUrgent
                      ? 'bg-primary text-on-primary shadow-inner'
                      : isSettled
                      ? 'bg-surface-container-high text-on-surface-variant'
                      : 'bg-secondary-container text-on-secondary-fixed'
                  }`}
                >
                  {member.initials}
                </div>

                {isLeader && (
                  <span
                    className="absolute -bottom-1 -right-1 bg-settled-teal text-on-primary rounded-full p-0.5"
                    title="Trưởng nhóm đã ứng"
                  >
                    <span className="material-symbols-outlined text-[12px] block">
                      workspace_premium
                    </span>
                  </span>
                )}
                {isUrgent && !isSettled && (
                  <span
                    className="absolute -bottom-1 -right-1 bg-debt-coral text-on-primary rounded-full p-0.5"
                    title="Chưa thanh toán"
                  >
                    <span className="material-symbols-outlined text-[12px] block">
                      priority_high
                    </span>
                  </span>
                )}
                {isSettled && (
                  <span
                    className="absolute -bottom-1 -right-1 bg-settled-teal text-on-primary rounded-full p-0.5"
                    title="Đã thanh toán"
                  >
                    <span className="material-symbols-outlined text-[12px] block">
                      check
                    </span>
                  </span>
                )}
              </div>

              <span
                className={`font-title-md text-sm mt-2 truncate w-full ${
                  isUrgent && !isSettled
                    ? 'text-primary font-bold'
                    : 'text-on-surface font-semibold'
                }`}
              >
                {member.name}
              </span>
              <span
                className={`font-label-caps text-[10px] leading-4 mt-0.5 truncate w-full ${statusColorClass}`}
              >
                {statusLabel}
              </span>
              <span
                className={`font-data-mono-md text-xs mt-0.5 whitespace-nowrap ${amountColorClass}`}
              >
                {amountText}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
