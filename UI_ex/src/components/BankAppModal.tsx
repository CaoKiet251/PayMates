import React, { useState } from 'react';
import { BankAccountInfo, ComputedMemberLedger } from '../types';
import { formatVnd } from '../utils/ledger';

interface BankAppModalProps {
  isOpen: boolean;
  ledger: ComputedMemberLedger;
  bank: BankAccountInfo;
  onCopy: (value: string, message: string) => void;
  onConfirmPaid: (memberId: string) => void;
  onClose: () => void;
}

const BANK_APPS = [
  { name: 'Techcombank Mobile', scheme: 'TCB', color: 'bg-rose-600' },
  { name: 'Vietcombank Digibank', scheme: 'VCB', color: 'bg-emerald-700' },
  { name: 'MB Bank App', scheme: 'MB', color: 'bg-blue-700' },
  { name: 'TPBank App', scheme: 'TPB', color: 'bg-purple-700' },
  { name: 'ACB ONE', scheme: 'ACB', color: 'bg-sky-700' },
  { name: 'MoMo QuickPay', scheme: 'MOMO', color: 'bg-pink-600' },
];

export const BankAppModal: React.FC<BankAppModalProps> = ({
  isOpen,
  ledger,
  bank,
  onCopy,
  onConfirmPaid,
  onClose,
}) => {
  const [selectedApp, setSelectedApp] = useState<string>('Techcombank Mobile');

  if (!isOpen) return null;

  const { member, amountToPay } = ledger;

  const handleLaunchBank = (appName: string) => {
    setSelectedApp(appName);
    onCopy(
      `${bank.accountNumber}`,
      `Đã sao chép STK & chuẩn bị thông tin cho ${appName}`
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Mở ứng dụng ngân hàng chuyển khoản"
    >
      <div
        className="bg-surface-container-lowest rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[22px]">
              account_balance
            </span>
            <h3 className="font-headline-sm text-base font-bold text-on-surface">
              Chuyển khoản nhanh Napas 247
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-surface-container-low text-on-surface flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          {/* Summary */}
          <div className="bg-emerald-surface rounded-xl p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs text-on-surface-variant">
              <span>Người chuyển:</span>
              <strong className="text-on-surface">{member.name}</strong>
            </div>
            <div className="flex items-center justify-between text-xs text-on-surface-variant">
              <span>Số tiền chính xác:</span>
              <strong className="font-data-mono-md text-base text-debt-coral font-bold">
                {formatVnd(amountToPay)}
              </strong>
            </div>
            <div className="flex items-center justify-between text-xs text-on-surface-variant">
              <span>Người nhận ({bank.bankName}):</span>
              <strong className="text-on-surface">{bank.accountHolder}</strong>
            </div>
            <div className="flex items-center justify-between text-xs text-on-surface-variant">
              <span>Số tài khoản:</span>
              <button
                type="button"
                onClick={() =>
                  onCopy(bank.accountNumber, 'Đã sao chép Số tài khoản')
                }
                className="font-data-mono-md font-bold text-primary hover:underline cursor-pointer flex items-center gap-1"
              >
                {bank.accountNumber}
                <span className="material-symbols-outlined text-[14px]">
                  content_copy
                </span>
              </button>
            </div>
            <div className="flex items-center justify-between text-xs text-on-surface-variant">
              <span>Nội dung CK:</span>
              <button
                type="button"
                onClick={() =>
                  onCopy(member.transferNote, 'Đã sao chép Nội dung CK')
                }
                className="font-data-mono-md font-bold text-primary hover:underline cursor-pointer flex items-center gap-1"
              >
                {member.transferNote}
                <span className="material-symbols-outlined text-[14px]">
                  content_copy
                </span>
              </button>
            </div>
          </div>

          {/* App selector */}
          <div>
            <p className="text-xs font-semibold text-on-surface-variant mb-2">
              Chọn ứng dụng ngân hàng của bạn để điền sẵn thông tin:
            </p>
            <div className="grid grid-cols-2 gap-2">
              {BANK_APPS.map((app) => (
                <button
                  key={app.scheme}
                  type="button"
                  onClick={() => handleLaunchBank(app.name)}
                  className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                    selectedApp === app.name
                      ? 'border-primary bg-emerald-surface/70 shadow-xs'
                      : 'border-slate-border hover:bg-surface-container-low'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg ${app.color} text-white font-label-caps text-[10px] font-bold flex items-center justify-center shrink-0`}
                  >
                    {app.scheme}
                  </span>
                  <span className="text-xs font-semibold text-on-surface truncate">
                    {app.name}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Confirm Action */}
          <button
            type="button"
            onClick={() => {
              onConfirmPaid(member.id);
              onClose();
            }}
            className="w-full py-3 px-4 rounded-xl bg-settled-teal text-white font-title-md text-sm font-bold flex items-center justify-center gap-2 hover:bg-emerald-deep transition-colors shadow-md cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">
              check_circle
            </span>
            <span>Xác nhận {member.name} đã chuyển khoản xong</span>
          </button>
        </div>
      </div>
    </div>
  );
};
