import React from 'react';
import { User } from 'lucide-react';
import { NavSection } from '../types';
import { BrandLogo } from './BrandLogo';

interface HeaderProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  selectedCount: number;
  isAuthenticated?: boolean;
  userName: string;
}

const DESKTOP_NAV_ITEMS: { id: NavSection; label: string }[] = [
  { id: 'accueil', label: 'Accueil' },
  { id: 'football', label: 'Football' },
  { id: 'scores_exacts', label: 'Scores exacts' },
  { id: 'vip', label: 'VIP' },
  { id: 'actualites', label: 'Actualités' },
  { id: 'astuces', label: 'Astuces' },
];

export const Header: React.FC<HeaderProps> = ({
  activeSection,
  onNavigate,
  selectedCount,
  isAuthenticated = false,
  userName,
}) => {
  const firstName =
    isAuthenticated && typeof userName === 'string' && userName.trim()
      ? userName.trim().split(' ')[0]
      : '';
  const mobileLabel = isAuthenticated ? firstName || 'Compte' : 'Visiteur';
  const desktopLabel = isAuthenticated ? 'Mon compte' : 'Visiteur';

  return (
    <header className="border-b border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 md:sticky md:top-0 md:z-30 md:backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-3 md:gap-8">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('accueil')}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-lg py-1 whitespace-nowrap shrink-0 min-w-0 cursor-pointer"
          aria-label="BRUNO GAGNANT — Retour à l'accueil"
        >
          <BrandLogo size="sm" />
        </button>

        {/* Zone 2: Desktop Single-Line Text Navigation */}
        <nav className="hidden md:flex items-center gap-4 lg:gap-7" aria-label="Navigation principale">
          {DESKTOP_NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-2 text-sm font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-md px-1 ${
                  isActive
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F1F18] dark:hover:text-white'
                }`}
              >
                {item.label}
                {item.id === 'football' && selectedCount > 0 && (
                  <span className="ml-1.5 font-mono-data text-xs text-amber-700 dark:text-amber-400">
                    ({selectedCount})
                  </span>
                )}
                <span
                  className={`absolute bottom-0 left-1 right-1 h-0.5 rounded-full transition-transform duration-150 origin-center ${
                    isActive
                      ? 'bg-emerald-700 dark:bg-emerald-400 scale-x-100'
                      : 'bg-transparent scale-x-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('compte')}
            aria-label={isAuthenticated ? 'Ouvrir Mon compte' : 'Statut Visiteur — Ouvrir Mon compte'}
            className={`inline-flex items-center gap-1.5 sm:gap-2 min-h-[44px] px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
              activeSection === 'compte'
                ? 'bg-emerald-800 text-white dark:bg-emerald-500 dark:text-slate-950'
                : 'bg-[#0F1F18] text-white hover:bg-emerald-900 dark:bg-slate-800 dark:hover:bg-emerald-700'
            }`}
          >
            <User className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{desktopLabel}</span>
            <span className="sm:hidden max-w-[84px] truncate">{mobileLabel}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
