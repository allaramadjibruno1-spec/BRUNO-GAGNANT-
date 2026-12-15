import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  inverted?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showTagline = false,
  inverted = false,
}) => {
  const iconSizes = {
    sm: 'w-8 h-8',
    md: 'w-9 h-9',
    lg: 'w-14 h-14',
  };

  const titleClasses = {
    sm: 'text-base font-extrabold tracking-tight',
    md: 'text-lg font-extrabold tracking-tight',
    lg: 'text-2xl sm:text-3xl font-extrabold tracking-tight',
  };

  return (
    <div className="inline-flex items-center gap-3 shrink-0 select-none">
      <svg
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconSizes[size]} shrink-0`}
        aria-hidden="true"
      >
        <path
          d="M24 3L42 10.5V23.5C42 34.4 34.3 42.2 24 45C13.7 42.2 6 34.4 6 23.5V10.5L24 3Z"
          fill={inverted ? '#10B981' : '#064E3B'}
        />
        <path
          d="M24 6.2L38.8 12.4V23.4C38.8 32.4 32.5 38.9 24 41.5C15.5 38.9 9.2 32.4 9.2 23.4V12.4L24 6.2Z"
          stroke={inverted ? '#064E3B' : '#D97706'}
          strokeWidth="1.5"
          strokeOpacity="0.85"
        />
        <path
          d="M16.5 28.5V17.5H24.2C27.2 17.5 29.2 19 29.2 21.4C29.2 22.9 28.3 24.1 26.8 24.6C28.7 25.1 29.8 26.4 29.8 28.3C29.8 31 27.6 32.5 24.4 32.5H16.5V28.5Z"
          fill="#FFFFFF"
        />
        <path
          d="M20.3 20.6V23.4H23.7C24.9 23.4 25.6 22.9 25.6 22C25.6 21.1 24.9 20.6 23.7 20.6H20.3ZM20.3 26.1V29.4H24.1C25.4 29.4 26.2 28.8 26.2 27.7C26.2 26.7 25.4 26.1 24.1 26.1H20.3Z"
          fill={inverted ? '#10B981' : '#064E3B'}
        />
        <path
          d="M31.5 14.2L33.2 17.6L36.8 18.1L34.1 20.7L34.8 24.3L31.5 22.5L28.2 24.3L28.9 20.7L26.2 18.1L29.8 17.6L31.5 14.2Z"
          fill="#F59E0B"
        />
      </svg>

      <div className="flex flex-col leading-none">
        <span
          className={`font-display whitespace-nowrap ${titleClasses[size]} ${
            inverted ? 'text-white' : 'text-[#0F1F18] dark:text-slate-50'
          }`}
        >
          BRUNO <span className={inverted ? 'text-emerald-300' : 'text-emerald-700 dark:text-emerald-400'}>GAGNANT</span>
        </span>
        {showTagline && (
          <span
            className={`mt-1 text-xs font-medium tracking-normal ${
              inverted ? 'text-emerald-100/80' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Analyses football & stratégies
          </span>
        )}
      </div>
    </div>
  );
};
