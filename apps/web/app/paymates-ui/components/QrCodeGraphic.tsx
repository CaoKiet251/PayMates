import React from 'react';

interface QrCodeGraphicProps {
  sizeClass?: string;
  accentColor?: string;
}

export const QrCodeGraphic: React.FC<QrCodeGraphicProps> = ({
  sizeClass = 'w-48 h-48',
  accentColor = '#0D5F52',
}) => {
  return (
    <svg className={`${sizeClass} text-[#0b1c30]`} fill="currentColor" viewBox="0 0 160 160">
      <rect fill="none" height="40" rx="4" stroke={accentColor} strokeWidth="8" width="40" x="10" y="10" />
      <rect fill={accentColor} height="16" rx="2" width="16" x="22" y="22" />
      <rect fill="none" height="40" rx="4" stroke={accentColor} strokeWidth="8" width="40" x="110" y="10" />
      <rect fill={accentColor} height="16" rx="2" width="16" x="122" y="22" />
      <rect fill="none" height="40" rx="4" stroke={accentColor} strokeWidth="8" width="40" x="10" y="110" />
      <rect fill={accentColor} height="16" rx="2" width="16" x="22" y="122" />

      <rect fill={accentColor} height="8" width="8" x="60" y="15" />
      <rect fill={accentColor} height="8" width="18" x="75" y="15" />
      <rect fill={accentColor} height="8" width="15" x="60" y="32" />
      <rect fill={accentColor} height="18" width="8" x="85" y="32" />
      <rect fill={accentColor} height="20" width="8" x="15" y="60" />
      <rect fill={accentColor} height="8" width="16" x="30" y="70" />
      <rect fill={accentColor} height="8" width="12" x="110" y="60" />
      <rect fill={accentColor} height="8" width="18" x="130" y="70" />
      <rect fill={accentColor} height="15" width="8" x="110" y="90" />
      <rect fill={accentColor} height="8" width="15" x="60" y="110" />
      <rect fill={accentColor} height="8" width="20" x="85" y="120" />
      <rect fill={accentColor} height="20" width="20" x="125" y="115" />
      <rect fill={accentColor} height="8" width="10" x="105" y="138" />
      <rect fill={accentColor} height="10" width="10" x="14" y="88" />
      <rect fill={accentColor} height="8" width="14" x="34" y="94" />

      <circle cx="80" cy="80" fill="#ffffff" r="14" />
      <circle cx="80" cy="80" fill={accentColor} r="11" />
      <text
        fill="#FFFFFF"
        fontFamily="Space Grotesk, sans-serif"
        fontSize="10"
        fontWeight="bold"
        textAnchor="middle"
        x="80"
        y="84"
      >
        PM
      </text>
    </svg>
  );
};
