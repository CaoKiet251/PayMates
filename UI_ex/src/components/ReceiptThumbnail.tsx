import React, { useState } from 'react';
import { Receipt } from '../types';
import { formatVnd } from '../utils/ledger';

interface ReceiptThumbnailProps {
  receipt: Receipt;
  onClick: (receipt: Receipt) => void;
  compact?: boolean;
}

export const ReceiptThumbnail: React.FC<ReceiptThumbnailProps> = ({
  receipt,
  onClick,
  compact = true,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(receipt.imageUrl) && !imgFailed;

  return (
    <button
      type="button"
      onClick={() => onClick(receipt)}
      className={`group relative rounded-lg overflow-hidden bg-surface-container shadow-sm cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-primary transition-transform active:scale-[0.98] ${
        compact ? 'aspect-video shrink-0 w-[176px] sm:w-auto' : 'aspect-[4/3] w-full'
      }`}
    >
      {showImage ? (
        <img
          src={receipt.imageUrl}
          alt={receipt.imageAlt}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-slate-surface via-surface-container-low to-emerald-surface p-2.5 flex flex-col justify-between border border-slate-border/70">
          <div className="flex items-center justify-between gap-1">
            <span className="font-label-caps text-[10px] font-bold text-primary bg-primary-fixed/60 px-1.5 py-0.5 rounded">
              {receipt.code}
            </span>
            <span className="material-symbols-outlined text-[16px] text-settled-teal">
              receipt_long
            </span>
          </div>
          <div className="my-auto py-1">
            <p className="font-title-md text-[11px] font-bold text-on-surface line-clamp-1">
              {receipt.merchant}
            </p>
            <p className="font-data-mono-md text-xs font-bold text-primary mt-0.5">
              {formatVnd(receipt.totalAmount)}
            </p>
          </div>
          <div className="h-3" />
        </div>
      )}

      <div className="absolute inset-0 bg-gradient-to-t from-on-surface/85 via-on-surface/15 to-transparent flex items-end justify-between p-2">
        <span className="text-on-primary font-label-caps text-[11px] font-semibold truncate">
          {receipt.title}
        </span>
        <span className="material-symbols-outlined text-on-primary/90 text-[15px] shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
          zoom_in
        </span>
      </div>
    </button>
  );
};
