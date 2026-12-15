import React, { useEffect, useState } from 'react';

function getTeamMonogram(teamName: string): string {
  const words = teamName
    .replace(/[^a-zA-Z0-9\u00C0-\u024F\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'FC';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

export interface TeamLogoProps {
  logoUrl?: string | null;
  teamName: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md', { box: string; img: string; text: string }> = {
  xs: {
    box: 'w-6 h-6 rounded-lg p-0.5',
    img: 'w-4 h-4',
    text: 'text-[10px]',
  },
  sm: {
    box: 'w-7 h-7 sm:w-8 sm:h-8 rounded-lg p-1',
    img: 'w-5 h-5 sm:w-6 sm:h-6',
    text: 'text-[10px] sm:text-xs',
  },
  md: {
    box: 'w-8 h-8 sm:w-10 sm:h-10 rounded-xl p-1',
    img: 'w-6 h-6 sm:w-8 sm:h-8',
    text: 'text-[11px] sm:text-xs',
  },
};

export const TeamLogo: React.FC<TeamLogoProps> = ({
  logoUrl,
  teamName,
  size = 'md',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const normalizedUrl =
    typeof logoUrl === 'string' && /^https?:\/\//i.test(logoUrl.trim())
      ? logoUrl.trim()
      : null;

  useEffect(() => {
    setImgFailed(false);
  }, [normalizedUrl]);

  const dims = SIZE_CLASSES[size];

  if (!normalizedUrl || imgFailed) {
    return (
      <span
        aria-hidden="true"
        title={teamName}
        className={`${dims.box} ${dims.text} bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-mono-data font-bold flex items-center justify-center shrink-0 select-none ${className}`}
      >
        {getTeamMonogram(teamName)}
      </span>
    );
  }

  return (
    <span
      className={`${dims.box} bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center shrink-0 overflow-hidden ${className}`}
    >
      <img
        src={normalizedUrl}
        alt={`Logo ${teamName}`}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${dims.img} object-contain`}
      />
    </span>
  );
};
