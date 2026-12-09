'use client';

import { useState } from 'react';

interface RekapLogoIconProps {
  className?: string;
}

export function RekapLogoIcon({ className = 'h-8 w-auto' }: RekapLogoIconProps) {
  const [imgError, setImgError] = useState(false);

  if (!imgError) {
    return (
      <img
        src="/logo.png"
        alt="Logo RekapView"
        width={38}
        height={30}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${className} object-contain shrink-0`}
      />
    );
  }

  return (
    <svg
      width="38"
      height="30"
      viewBox="0 0 120 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`${className} shrink-0`}
    >
      <rect x="4" y="20" width="46" height="12" rx="6" fill="#0B162C" />
      <rect x="4" y="42" width="46" height="12" rx="6" fill="#0B162C" />
      <rect x="4" y="64" width="46" height="12" rx="6" fill="#0B162C" />
      <path
        d="M48 6C52 3 57 3 62 6L108 36C116 41 116 55 108 60L62 90C57 93 52 93 48 90C43 87 43 79 50 75C57 71 57 65 50 61C43 57 43 53 50 49C57 45 57 39 50 35C43 31 43 27 50 23C57 19 57 11 48 6Z"
        fill="#1F54DE"
      />
      <path d="M68 35L91 48L68 61V35Z" fill="#F4F6FA" />
    </svg>
  );
}

interface RekapLogoProps {
  className?: string;
  theme?: 'light' | 'dark';
}

export function RekapLogo({ className = '', theme = 'light' }: RekapLogoProps) {
  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <RekapLogoIcon className="h-8 w-auto" />
      <span className="font-bold tracking-tight text-2xl leading-none whitespace-nowrap">
        <span className={theme === 'dark' ? 'text-white' : 'text-[#0B162C]'}>
          Rekap
        </span>
        <span className="text-[#1F54DE]">View</span>
      </span>
    </div>
  );
}
