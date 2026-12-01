import React, { useMemo } from 'react';
import QRCode from 'qrcode';
import { BankAccountInfo, ComputedMemberLedger } from '../types';
import {
  buildVietQrPayload,
  formatNumberVnd,
  formatVnd,
} from '../utils/ledger';

interface VietQrCardProps {
  ledger: ComputedMemberLedger;
  bank: BankAccountInfo;
  onCopy: (value: string, message: string) => void;
  onToggleSettled: (memberId: string) => void;
  onOpenBankSheet: () => void;
}

export const VietQrCard: React.FC<VietQrCardProps> = ({
  ledger,
  bank,
  onCopy,
  onToggleSettled,
  onOpenBankSheet,
}) => {
  const { member, amountToPay, rawNet, totalAdvanced, totalShare } = ledger;
  const isLeader = Boolean(member.isLeader);
  const isSettled = !isLeader && member.settled;
  const owesMoney = !isLeader && !member.settled && rawNet < 0;

  const qrMatrix = useMemo(() => {
    const payload = buildVietQrPayload(
      bank.bankBin,
      bank.accountNumber,
      owesMoney ? amountToPay : 0,
      member.transferNote
    );
    const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    const data = qr.modules.data;
    const cells: { x: number; y: number }[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Leave small clear center for the PM badge
        const centerMin = Math.floor(size / 2) - 3;
        const centerMax = Math.floor(size / 2) + 3;
        if (x >= centerMin && x <= centerMax && y >= centerMin && y <= centerMax) {
          continue;
        }
        if (data[y * size + x]) {
          cells.push({ x, y });
        }
      }
    }
    return { size, cells };
  }, [bank.bankBin, bank.accountNumber, owesMoney, amountToPay, member.transferNote]);

  const handleDownloadQr = () => {
    const payload = buildVietQrPayload(
      bank.bankBin,
      bank.accountNumber,
      owesMoney ? amountToPay : 0,
      member.transferNote
    );
    QRCode.toDataURL(
      payload,
      {
        width: 600,
        margin: 2,
        color: { dark: '#0D5F52', light: '#FFFFFF' },
      },
      (err, url) => {
        if (err || !url) return;
        const link = document.createElement('a');
        link.href = url;
        link.download = `VietQR_${member.transferNote.replace(/\s+/g, '_')}.png`;
        link.click();
        onCopy(member.transferNote, `Đã tải ảnh mã VietQR cho ${member.name}`);
      }
    );
  };

  return (
    <div className="bg-surface-container-lowest rounded-xl shadow-lg p-4 md:p-6 flex flex-col gap-4 relative overflow-hidden">
      {/* Total display */}
      <div className="bg-emerald-surface rounded-xl p-4 flex flex-col items-center justify-center text-center">
        <span className="font-label-caps text-[11px] leading-4 tracking-[0.06em] font-semibold text-on-surface-variant uppercase">
          {isLeader ? 'Số tiền thu về của ' : 'Số tiền của '}
          <span className="font-bold text-primary">{member.name}</span>
        </span>
        <div className="flex items-baseline gap-1 mt-1">
          {isLeader ? (
            <>
              <span className="font-display-lg text-3xl md:text-[40px] md:leading-[48px] text-settled-teal font-bold tracking-tight">
                +{formatNumberVnd(Math.max(0, rawNet))}
              </span>
              <span className="font-data-mono-lg text-xl text-settled-teal font-semibold">
                ₫
              </span>
            </>
          ) : (
            <>
              <span
                className={`font-display-lg text-3xl md:text-[40px] md:leading-[48px] font-bold tracking-tight ${
                  owesMoney ? 'text-debt-coral' : 'text-settled-teal'
                }`}
              >
                {formatNumberVnd(amountToPay)}
              </span>
              <span
                className={`font-data-mono-lg text-xl font-semibold ${
                  owesMoney ? 'text-debt-coral' : 'text-settled-teal'
                }`}
              >
                ₫
              </span>
            </>
          )}
        </div>
        {isLeader && (
          <span className="text-xs text-on-surface-variant mt-1">
            Đã ứng {formatVnd(totalAdvanced)} · Phần chịu {formatVnd(totalShare)}
          </span>
        )}
        {isSettled && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-settled-teal mt-1">
            <span className="material-symbols-outlined text-[15px]">verified</span>
            Đã quyết toán xong {member.settledDate ? `ngày ${member.settledDate}` : ''}
          </span>
        )}
      </div>

      {/* VietQR Visual Box */}
      <div className="bg-surface-container-lowest rounded-xl p-3 md:p-4 shadow-inner flex flex-col items-center relative border border-slate-border">
        <div className="flex items-center justify-between w-full px-1 md:px-2 mb-2">
          <span className="font-label-caps text-[11px] text-primary font-bold flex items-center gap-1">
            <span className="material-symbols-outlined text-[16px]">account_balance</span>
            {bank.bankName}
          </span>
          <span className="font-label-caps text-[11px] text-on-surface-variant uppercase tracking-wider">
            {bank.networkLabel}
          </span>
        </div>

        {/* High-Precision Scannable VietQR Frame */}
        <div className="relative w-48 h-48 sm:w-56 sm:h-56 bg-surface-container-lowest p-2 sm:p-3 rounded-lg shadow-sm flex flex-col items-center justify-center">
          <svg
            className={`w-44 h-44 sm:w-48 sm:h-48 transition-opacity duration-200 ${
              isSettled || isLeader ? 'opacity-45' : 'opacity-100'
            }`}
            viewBox={`0 0 ${qrMatrix.size} ${qrMatrix.size}`}
            role="img"
            aria-label={`Mã VietQR chuyển khoản cho ${member.name}`}
          >
            <rect width={qrMatrix.size} height={qrMatrix.size} fill="#FFFFFF" />
            {qrMatrix.cells.map((cell) => (
              <rect
                key={`${cell.x}-${cell.y}`}
                x={cell.x}
                y={cell.y}
                width={1}
                height={1}
                fill="#0D5F52"
                rx={0.12}
              />
            ))}
            <circle
              cx={qrMatrix.size / 2}
              cy={qrMatrix.size / 2}
              r={qrMatrix.size * 0.095}
              fill="#FFFFFF"
            />
            <circle
              cx={qrMatrix.size / 2}
              cy={qrMatrix.size / 2}
              r={qrMatrix.size * 0.075}
              fill="#0D5F52"
            />
            <text
              x={qrMatrix.size / 2}
              y={qrMatrix.size / 2 + qrMatrix.size * 0.026}
              fill="#FFFFFF"
              fontFamily="Space Grotesk, sans-serif"
              fontSize={qrMatrix.size * 0.072}
              fontWeight="700"
              textAnchor="middle"
            >
              PM
            </text>
          </svg>

          {(isSettled || isLeader) && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="bg-surface-container-lowest/95 border border-settled-teal/30 shadow-md rounded-xl px-3 py-1.5 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-settled-teal text-[18px]">
                  {isLeader ? 'workspace_premium' : 'check_circle'}
                </span>
                <span className="font-title-md text-xs font-bold text-primary whitespace-nowrap">
                  {isLeader ? 'Trưởng nhóm nhận tiền' : 'Đã hoàn tất'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Bank Details list */}
        <div className="w-full flex flex-col gap-2 mt-3 pt-3 border-t border-slate-border/60">
          <div className="flex items-center justify-between text-xs sm:text-sm">
            <span className="text-on-surface-variant">Chủ tài khoản:</span>
            <span className="font-title-md font-semibold text-on-surface uppercase">
              {bank.accountHolder}
            </span>
          </div>

          <div className="flex items-center justify-between bg-surface-container-low px-3 py-2 rounded-lg gap-2">
            <div className="flex flex-col min-w-0">
              <span className="font-label-caps text-[10px] leading-4 text-on-surface-variant uppercase tracking-wider font-semibold">
                Số tài khoản {bank.bankName}
              </span>
              <span className="font-data-mono-md text-sm text-primary font-bold tracking-wider truncate">
                {bank.accountNumber}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                onCopy(bank.accountNumber, 'Đã sao chép Số tài khoản')
              }
              className="px-2.5 py-1.5 rounded-lg bg-surface-container-lowest text-primary hover:bg-emerald-surface active:scale-95 transition-all shadow-sm flex items-center gap-1 font-body-sm shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]">
                content_copy
              </span>
              <span className="text-xs font-semibold">Chép STK</span>
            </button>
          </div>

          <div className="flex items-center justify-between bg-surface-container-low px-3 py-2 rounded-lg gap-2">
            <div className="flex flex-col min-w-0">
              <span className="font-label-caps text-[10px] leading-4 text-on-surface-variant uppercase tracking-wider font-semibold">
                Nội dung chuyển khoản
              </span>
              <span className="font-data-mono-md text-sm text-primary font-bold tracking-wide truncate">
                {member.transferNote}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                onCopy(member.transferNote, 'Đã sao chép Nội dung chuyển khoản')
              }
              className="px-2.5 py-1.5 rounded-lg bg-surface-container-lowest text-primary hover:bg-emerald-surface active:scale-95 transition-all shadow-sm flex items-center gap-1 font-body-sm shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]">
                content_copy
              </span>
              <span className="text-xs font-semibold">Chép ND</span>
            </button>
          </div>
        </div>
      </div>

      {/* Action CTAs */}
      <div className="flex flex-col gap-2 pt-1">
        {owesMoney ? (
          <>
            <button
              type="button"
              onClick={onOpenBankSheet}
              className="w-full min-h-[48px] py-3 px-4 rounded-lg bg-primary-container text-on-primary font-title-md text-sm font-semibold flex items-center justify-center gap-2 hover:bg-primary active:scale-[0.99] transition-all shadow-md text-center cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">
                open_in_new
              </span>
              <span>Mở App Ngân Hàng Tự Động Điền</span>
            </button>
          </>
        ) : (
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleDownloadQr}
              className="flex-1 min-h-[44px] py-2.5 px-4 rounded-lg bg-surface-container-low text-primary hover:bg-surface-container font-title-md text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px]">
                qr_code_2
              </span>
              <span>Tải ảnh VietQR nhóm</span>
            </button>
            {!isLeader && (
              <button
                type="button"
                onClick={() => onToggleSettled(member.id)}
                className="min-h-[44px] py-2.5 px-4 rounded-lg bg-surface-container-low text-on-surface-variant hover:bg-debt-coral-bg hover:text-debt-coral font-title-md text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px]">
                  undo
                </span>
                <span>Đánh dấu chưa trả</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
