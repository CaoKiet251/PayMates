import React from 'react';
import { QrCodeGraphic } from './QrCodeGraphic';

interface VietQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  amountText: string;
  payerText: string;
  bankName?: string;
  accountNumber?: string;
  accountHolder?: string;
  memo?: string;
  onNotify: (msg: string, icon?: string) => void;
}

export const VietQrModal: React.FC<VietQrModalProps> = ({
  isOpen,
  onClose,
  amountText,
  payerText,
  bankName = 'Techcombank',
  accountNumber = '19036888209888',
  accountHolder = 'NGUYEN MINH TRI',
  memo = 'PAYMATES DALAT',
  onNotify,
}) => {
  if (!isOpen) return null;

  const formattedAccount = accountNumber.replace(/(\d{4})(?=\d)/g, '$1 ');

  const handleCopy = (value: string, label: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    onNotify(`Đã sao chép ${label}!`, 'content_copy');
  };

  const handleDownloadQr = () => {
    const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 380" width="320" height="380"><rect width="320" height="380" fill="#ffffff" rx="16"/><text x="160" y="34" font-family="sans-serif" font-size="14" font-weight="bold" fill="#00463b" text-anchor="middle">${bankName.toUpperCase()} - VIETQR NAPAS 247</text><rect x="60" y="56" width="200" height="200" fill="#f0fdf9" rx="12"/><rect x="75" y="71" width="50" height="50" fill="none" stroke="#00463b" stroke-width="8"/><rect x="89" y="85" width="22" height="22" fill="#00463b"/><rect x="195" y="71" width="50" height="50" fill="none" stroke="#00463b" stroke-width="8"/><rect x="209" y="85" width="22" height="22" fill="#00463b"/><rect x="75" y="191" width="50" height="50" fill="none" stroke="#00463b" stroke-width="8"/><rect x="89" y="205" width="22" height="22" fill="#00463b"/><text x="160" y="290" font-family="monospace" font-size="18" font-weight="bold" fill="#00463b" text-anchor="middle">${amountText}</text><text x="160" y="318" font-family="sans-serif" font-size="12" fill="#545f73" text-anchor="middle">${accountHolder} • ${accountNumber}</text><text x="160" y="344" font-family="monospace" font-size="11" fill="#B45309" text-anchor="middle">${memo}</text></svg>`;
    const blob = new Blob([svgContent], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VietQR-${accountNumber}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Đã tải hình ảnh VietQR về thiết bị!', 'download');
    setTimeout(onClose, 700);
  };

  return (
    <div
      className="fixed inset-0 z-50 modal-backdrop flex items-center justify-center p-4 transition-all duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl max-w-md w-full shadow-2xl overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#00463b] px-4 sm:px-6 py-4 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]">qr_code_2</span>
            </div>
            <div>
              <h3 className="font-headline text-[18px] sm:text-[20px] font-semibold leading-tight text-white">
                Mã VietQR Quyết Toán
              </h3>
              <p className="font-mono-num text-[11px] text-[#8fd6c6]">
                Tự động điền số tiền &amp; nội dung
              </p>
            </div>
          </div>
          <button
            aria-label="Đóng"
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="p-4 sm:p-6 flex flex-col items-center">
          <div className="p-4 bg-white rounded-xl shadow-md border border-[#E2E8F0] flex flex-col items-center text-center w-full max-w-xs">
            <div className="flex items-center justify-between w-full pb-2 mb-2 border-b border-[#E2E8F0]/60">
              <span className="font-mono-num text-[11px] text-[#545f73] font-bold uppercase">
                {bankName}
              </span>
              <span className="font-mono-num text-[10px] text-[#00463b] px-2 py-0.5 rounded-full bg-[#F0FDF9] font-semibold">
                NAPAS 247
              </span>
            </div>

            <div className="relative w-48 h-48 sm:w-52 sm:h-52 bg-white p-2 rounded-lg flex items-center justify-center">
              <QrCodeGraphic sizeClass="w-full h-full" />
            </div>

            <div className="mt-3 flex flex-col items-center">
              <span className="font-headline text-[20px] text-[#00463b] font-bold tabular-nums">
                {amountText}
              </span>
              <span className="font-mono-num text-[11px] text-[#545f73] mt-0.5">
                {payerText}
              </span>
            </div>
          </div>

          <div className="w-full mt-4 p-3 sm:p-4 bg-[#F8FAFC] rounded-xl flex flex-col gap-2 text-left border border-[#E2E8F0] text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#545f73]">Chủ tài khoản:</span>
              <span className="text-[#0F172A] font-semibold">{accountHolder}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#545f73]">Số tài khoản:</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono-num text-[14px] text-[#00463b] font-bold">
                  {formattedAccount}
                </span>
                <button
                  aria-label="Sao chép số tài khoản"
                  type="button"
                  onClick={() => handleCopy(accountNumber, `Số tài khoản ${bankName}`)}
                  className="text-[#545f73] hover:text-[#00463b] transition-colors p-1 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">content_copy</span>
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#545f73]">Ngân hàng:</span>
              <span className="text-[#0b1c30]">{bankName}</span>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-[#545f73]">Cú pháp nạp:</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono-num text-xs text-[#B45309] font-semibold bg-[#FFFBEB] px-2 py-0.5 rounded">
                  {memo}
                </span>
                <button
                  aria-label="Sao chép cú pháp"
                  type="button"
                  onClick={() => handleCopy(memo, 'Cú pháp chuyển khoản')}
                  className="text-[#545f73] hover:text-[#00463b] transition-colors p-1 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">content_copy</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full mt-4">
            <button
              type="button"
              onClick={() => handleCopy(accountNumber, `STK ${bankName} ${accountNumber}`)}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-[#e5eeff] text-[#0b1c30] font-semibold text-xs hover:bg-[#dce9ff] transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">copy_all</span>
              <span>Sao chép STK</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadQr}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-[#00463b] text-white font-semibold text-xs hover:bg-[#0d5f52] transition-colors shadow-sm cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>
              <span>Lưu ảnh QR</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
