import React from 'react';

interface SitebuLogoProps {
  className?: string;
}

export const SitebuLogo: React.FC<SitebuLogoProps> = ({ className = 'h-10 w-auto' }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="18 8 212 74"
      width="280"
      height="90"
      role="img"
      aria-label="Logo SITEBU"
      className={className}
    >
      {/* Huruf S */}
      <text
        x="24"
        y="64"
        fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
        fontSize="44"
        fontWeight="900"
        fill="#064E3B"
      >
        S
      </text>

      {/* Huruf I sebagai Batang Tebu Beruas */}
      {/* Daun */}
      <path d="M68 30 C80 28, 86 20, 84 14 C76 16, 70 22, 68 30 Z" fill="#A3E635" />
      {/* Ruas Atas */}
      <rect x="60" y="29" width="11" height="15" rx="3" fill="#10B981" />
      {/* Ruas Bawah */}
      <rect x="60" y="49" width="11" height="15" rx="3" fill="#10B981" />
      {/* Garis Tebang */}
      <line
        x1="55"
        y1="46.5"
        x2="76"
        y2="46.5"
        stroke="#FBBF24"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* Huruf TEBU */}
      <text
        x="84"
        y="64"
        fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
        fontSize="44"
        fontWeight="900"
        letterSpacing="2"
        fill="#064E3B"
      >
        TEBU
      </text>

      {/* Aksen Garis Digital Bawah */}
      <line
        x1="26"
        y1="74"
        x2="210"
        y2="74"
        stroke="#38BDF8"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="216" cy="74" r="3.5" fill="#38BDF8" />
    </svg>
  );
};
