'use client';

interface RekapLogoIconProps {
  className?: string;
  theme?: 'light' | 'dark';
}

export function RekapLogoIcon({
  className = 'h-8 w-auto',
  theme = 'light',
}: RekapLogoIconProps) {
  const barFill = '#0B162C';
  const barStroke = theme === 'dark' ? 'rgba(226, 232, 240, 0.55)' : 'none';

  return (
    <svg
      width="38"
      height="30"
      viewBox="0 0 120 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Logo RekapView"
      className={`${className} shrink-0`}
    >
      <rect
        x="4"
        y="20"
        width="46"
        height="12"
        rx="6"
        fill={barFill}
        stroke={barStroke}
        strokeWidth={theme === 'dark' ? 2.5 : 0}
      />
      <rect
        x="4"
        y="42"
        width="46"
        height="12"
        rx="6"
        fill={barFill}
        stroke={barStroke}
        strokeWidth={theme === 'dark' ? 2.5 : 0}
      />
      <rect
        x="4"
        y="64"
        width="46"
        height="12"
        rx="6"
        fill={barFill}
        stroke={barStroke}
        strokeWidth={theme === 'dark' ? 2.5 : 0}
      />
      <path
        d="M48 6C52 3 57 3 62 6L108 36C116 41 116 55 108 60L62 90C57 93 52 93 48 90C43 87 43 79 50 75C57 71 57 65 50 61C43 57 43 53 50 49C57 45 57 39 50 35C43 31 43 27 50 23C57 19 57 11 48 6Z"
        fill="#1F54DE"
      />
      <path
        d="M68 35L91 48L68 61V35Z"
        fill={theme === 'dark' ? '#0B162C' : '#F4F6FA'}
      />
    </svg>
  );
}

interface RekapLogoProps {
  className?: string;
  iconClassName?: string;
  textClassName?: string;
  theme?: 'light' | 'dark';
}

export function RekapLogo({
  className = '',
  iconClassName = 'h-8 w-auto',
  textClassName = 'text-2xl',
  theme = 'light',
}: RekapLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2 sm:gap-3 select-none shrink-0 ${className}`}>
      <RekapLogoIcon className={iconClassName} theme={theme} />
      <span
        className={`font-bold tracking-tight leading-none whitespace-nowrap ${textClassName}`}
      >
        <span className={theme === 'dark' ? 'text-white' : 'text-[#0B162C]'}>
          Rekap
        </span>
        <span className="text-[#1F54DE]">View</span>
      </span>
    </div>
  );
}
