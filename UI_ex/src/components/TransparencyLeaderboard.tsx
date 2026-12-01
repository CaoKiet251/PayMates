import React, { useState } from 'react';
import { ComputedMemberLedger } from '../types';
import { formatSignedVnd, formatVnd } from '../utils/ledger';

interface TransparencyLeaderboardProps {
  ledgers: ComputedMemberLedger[];
  selectedMemberId: string;
  onSelectMember: (id: string) => void;
}

type StatusFilter = 'all' | 'pending' | 'settled';

export const TransparencyLeaderboard: React.FC<
  TransparencyLeaderboardProps
> = ({ ledgers, selectedMemberId, onSelectMember }) => {
  const [filter, setFilter] = useState<StatusFilter>('all');

  const filteredLedgers = ledgers.filter((item) => {
    if (filter === 'pending') {
      return !item.member.isLeader && !item.member.settled && item.rawNet < 0;
    }
    if (filter === 'settled') {
      return item.member.isLeader || item.member.settled || item.rawNet >= 0;
    }
    return true;
  });

  return (
    <section className="bg-surface-container-lowest rounded-xl p-4 md:p-6 lg:p-8 shadow-sm flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-primary text-[22px]">
            balance
          </span>
          <h3 className="font-headline-sm text-lg md:text-xl text-on-surface font-semibold">
            Bảng Công Khai Minh Bạch Cả Nhóm
          </h3>
        </div>

        {/* Interactive Filter Segmented Control */}
        <div className="flex items-center gap-1 p-1 bg-surface-container-low rounded-lg self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === 'all'
                ? 'bg-surface-container-lowest text-primary shadow-sm font-semibold'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Tất cả ({ledgers.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === 'pending'
                ? 'bg-surface-container-lowest text-debt-coral shadow-sm font-semibold'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Chờ trả (
            {
              ledgers.filter(
                (l) => !l.member.isLeader && !l.member.settled && l.rawNet < 0
              ).length
            }
            )
          </button>
          <button
            type="button"
            onClick={() => setFilter('settled')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === 'settled'
                ? 'bg-surface-container-lowest text-settled-teal shadow-sm font-semibold'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Đã xong (
            {
              ledgers.filter(
                (l) => l.member.isLeader || l.member.settled || l.rawNet >= 0
              ).length
            }
            )
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-surface-container">
        <table className="w-full text-left min-w-[660px]">
          <thead>
            <tr className="bg-surface-container-low text-on-surface-variant font-label-caps text-[11px] uppercase tracking-wider">
              <th className="py-3 px-4">Thành viên</th>
              <th className="py-3 px-4">Đã ứng trước</th>
              <th className="py-3 px-4">Phần tiền chịu</th>
              <th className="py-3 px-4">Số dư ròng (Net)</th>
              <th className="py-3 px-4 text-right">Trạng thái hoàn tất</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container font-body-md text-sm">
            {filteredLedgers.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="py-8 text-center text-on-surface-variant text-sm"
                >
                  Không có thành viên nào trong bộ lọc này.
                </td>
              </tr>
            ) : (
              filteredLedgers.map((item) => {
                const { member, totalAdvanced, totalShare, rawNet, amountToPay } =
                  item;
                const isSelected = member.id === selectedMemberId;
                const isLeader = Boolean(member.isLeader);
                const isUrgent = !isLeader && !member.settled && rawNet < 0;

                const netToDisplay = isLeader
                  ? rawNet
                  : member.settled
                  ? 0
                  : -amountToPay;

                return (
                  <tr
                    key={member.id}
                    onClick={() => onSelectMember(member.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-emerald-surface/80 hover:bg-emerald-surface'
                        : 'hover:bg-surface-container-low/80'
                    }`}
                  >
                    <td className="py-3.5 px-4 font-title-md text-on-surface">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-8 h-8 rounded-full font-bold text-xs flex items-center justify-center shrink-0 ${
                            isLeader
                              ? 'bg-primary-container text-on-primary'
                              : isSelected
                              ? 'bg-primary text-on-primary'
                              : 'bg-secondary-container text-on-secondary-fixed'
                          }`}
                        >
                          {member.initials}
                        </div>
                        <span
                          className={`truncate ${
                            isSelected ? 'text-primary font-bold' : 'font-semibold'
                          }`}
                        >
                          {member.name}
                        </span>
                        {isLeader && (
                          <span className="text-[11px] font-label-caps text-settled-teal bg-emerald-surface px-1.5 py-0.5 rounded shrink-0">
                            Trưởng nhóm
                          </span>
                        )}
                        {isSelected && (
                          <span className="text-[11px] font-label-caps text-primary bg-primary-fixed/60 px-1.5 py-0.5 rounded shrink-0">
                            Đang chọn
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-data-mono-md text-sm text-on-surface whitespace-nowrap">
                      {formatVnd(totalAdvanced)}
                    </td>
                    <td className="py-3.5 px-4 font-data-mono-md text-sm text-on-surface-variant whitespace-nowrap">
                      {formatVnd(totalShare)}
                    </td>
                    <td
                      className={`py-3.5 px-4 font-data-mono-md text-sm font-bold whitespace-nowrap ${
                        isLeader
                          ? 'text-settled-teal'
                          : isUrgent
                          ? 'text-debt-coral'
                          : 'text-settled-teal'
                      }`}
                    >
                      {formatSignedVnd(netToDisplay)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      {isLeader ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-surface text-settled-teal font-label-caps text-[11px] font-semibold">
                          <span className="material-symbols-outlined text-[14px]">
                            done_all
                          </span>
                          Đã ứng tiền
                        </span>
                      ) : member.settled ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-surface text-settled-teal font-label-caps text-[11px] font-semibold">
                          <span className="material-symbols-outlined text-[14px]">
                            check
                          </span>
                          {member.settledDate
                            ? `Đã chuyển ${member.settledDate}`
                            : 'Đã thanh toán xong'}
                        </span>
                      ) : member.id === 'annguyen' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-debt-coral-bg text-debt-coral font-label-caps text-[11px] font-bold">
                          <span className="material-symbols-outlined text-[14px]">
                            pending
                          </span>
                          Chờ chuyển khoản
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container text-on-surface-variant font-label-caps text-[11px] font-semibold">
                          Chưa hoàn tất
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
