import React from 'react';
import { Home, Trophy, Target, Crown, Newspaper, Lightbulb, User } from 'lucide-react';
import { NavSection } from '../types';

interface MobileBottomNavProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  selectedCount: number;
}

const MOBILE_TABS: {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'accueil', label: 'Accueil', icon: Home },
  { id: 'football', label: 'Foot', icon: Trophy },
  { id: 'scores_exacts', label: 'Scores', icon: Target },
  { id: 'vip', label: 'VIP', icon: Crown },
  { id: 'actualites', label: 'Actus', icon: Newspaper },
  { id: 'astuces', label: 'Astuces', icon: Lightbulb },
  { id: 'compte', label: 'Compte', icon: User },
];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeSection,
  onNavigate,
  selectedCount,
}) => {
  return (
    <nav
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe overflow-x-clip"
      aria-label="Navigation mobile"
    >
      <div className="grid grid-cols-7 h-16 items-center max-w-lg mx-auto px-1 gap-0.5">
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onNavigate(tab.id)}
              className={`relative flex flex-col items-center justify-center min-h-[48px] min-w-0 w-full px-0.5 rounded-xl transition-all duration-150 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 overflow-hidden ${
                isActive
                  ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50/80 dark:bg-emerald-950/45'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-0.5 rounded-full bg-emerald-700 dark:bg-emerald-400"
                />
              )}
              <div className="relative flex items-center justify-center">
                <Icon className="w-5 h-5 shrink-0" strokeWidth={isActive ? 2.4 : 1.8} />
                {tab.id === 'football' && selectedCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white font-mono-data text-[10px] font-semibold flex items-center justify-center leading-none">
                    {selectedCount}
                  </span>
                )}
              </div>
              <span
                className={`mt-1 text-[9.5px] sm:text-[11px] leading-none truncate max-w-full ${
                  isActive ? 'font-bold' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
