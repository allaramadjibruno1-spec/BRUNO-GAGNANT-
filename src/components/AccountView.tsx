import React, { useEffect, useState } from 'react';
import {
  Save,
  RotateCcw,
  Sun,
  Moon,
  ArrowRight,
  Check,
  Crown,
  User,
  LogIn,
  LogOut,
  UserPlus,
  ShieldCheck,
} from 'lucide-react';
import {
  AuthSessionState,
  MatchPrediction,
  NavSection,
  NewsArticle,
  UserProfile,
} from '../types';
import { DEFAULT_USER_PROFILE } from '../data/appData';
import { logoutAccount, updateUserProfile } from '../services/vipApi';
import { TeamLogo } from './TeamLogo';

interface AccountViewProps {
  profile: UserProfile;
  onUpdateProfile: (next: UserProfile) => void;
  onResetProfile: () => void;
  selectedMatches: MatchPrediction[];
  savedArticles: NewsArticle[];
  masteredTipsCount: number;
  totalTipsCount: number;
  onNavigate: (section: NavSection) => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
  onOpenArticle: (article: NewsArticle) => void;
  onOpenMatch: (match: MatchPrediction) => void;
  authSession: AuthSessionState | null;
  onAuthSessionChange?: (next: AuthSessionState) => void;
}

const CLUB_OPTIONS = [
  'Paris SG',
  'Olympique de Marseille',
  'AS Monaco',
  'Olympique Lyonnais',
  'LOSC Lille',
  'RC Lens',
  'Stade Rennais',
  'OGC Nice',
];

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'BG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export const AccountView: React.FC<AccountViewProps> = ({
  profile,
  onUpdateProfile,
  onResetProfile,
  selectedMatches,
  savedArticles,
  masteredTipsCount,
  totalTipsCount,
  onNavigate,
  onOpenAuth,
  onOpenArticle,
  onOpenMatch,
  authSession,
  onAuthSessionChange,
}) => {
  const isAuthenticated = Boolean(authSession?.authenticated && authSession.user);
  const authenticatedUser = isAuthenticated ? authSession?.user ?? null : null;

  const [draft, setDraft] = useState<UserProfile>(profile);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [profileSaveError, setProfileSaveError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Sync displayed name/email ONLY with an authenticated user; clear personal fields for visitors
  useEffect(() => {
    if (isAuthenticated && authenticatedUser) {
      setDraft((prev) => ({
        ...prev,
        fullName: authenticatedUser.fullName || '',
        email: authenticatedUser.email || '',
      }));
    } else {
      setDraft((prev) => ({
        ...prev,
        fullName: '',
        email: '',
      }));
    }
  }, [isAuthenticated, authenticatedUser?.fullName, authenticatedUser?.email]);

  const formatSubDate = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/Paris',
    }).format(d);
  };

  const handleOpenAuthFlow = (mode: 'login' | 'register') => {
    if (onOpenAuth) {
      onOpenAuth(mode);
      return;
    }
    onNavigate('vip');
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const nextSession = await logoutAccount();
      if (nextSession) {
        onAuthSessionChange?.(nextSession);
      }
    } finally {
      setLoggingOut(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaveError(null);

    const sanitizedNext: UserProfile = isAuthenticated
      ? {
          ...draft,
          email: authenticatedUser?.email || draft.email,
        }
      : {
          ...draft,
          fullName: '',
          email: '',
        };

    onUpdateProfile(sanitizedNext);

    if (isAuthenticated && authSession && !authSession.needsAdminEmailVerification) {
      setSavingProfile(true);
      const res = await updateUserProfile({
        fullName: sanitizedNext.fullName,
        phone: authSession.user?.phone ?? undefined,
      });
      setSavingProfile(false);
      if (!res.ok) {
        setProfileSaveError(res.error);
        return;
      }
      onAuthSessionChange?.(res.session);
    }

    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2600);
  };

  const handleThemeSwitch = (theme: 'light' | 'dark') => {
    const next = { ...draft, theme };
    setDraft(next);
    onUpdateProfile(next);
  };

  const handleNotificationToggle = (key: keyof UserProfile['notifications']) => {
    const next: UserProfile = {
      ...draft,
      notifications: {
        ...draft.notifications,
        [key]: !draft.notifications[key],
      },
    };
    setDraft(next);
    onUpdateProfile(next);
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F1F18] dark:text-white">
            Mon compte
          </h1>
          <p className="mt-1 text-sm sm:text-base text-slate-600 dark:text-slate-300">
            {isAuthenticated
              ? 'Profil membre, abonnement VIP, préférences d’affichage et éléments suivis.'
              : 'Statut visiteur, accès Connexion / Inscription et préférences locales de cet appareil.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onResetProfile();
            setDraft({
              ...DEFAULT_USER_PROFILE,
              fullName: isAuthenticated && authenticatedUser ? authenticatedUser.fullName : '',
              email: isAuthenticated && authenticatedUser ? authenticatedUser.email : '',
            });
          }}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap self-start sm:self-auto cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          <span>Réinitialiser les préférences</span>
        </button>
      </div>

      {/* Espace Mon abonnement / Statut de session */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-[#0F1F18] dark:text-white flex items-center gap-2">
              <Crown className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <span>Mon abonnement VIP</span>
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {isAuthenticated && authenticatedUser
                ? `Connecté en tant que ${authenticatedUser.email}`
                : 'Statut actuel : Visiteur (non connecté). Connectez-vous ou créez un compte pour gérer votre abonnement VIP.'}
            </p>
          </div>

          {isAuthenticated ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('vip')}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Gérer mon abonnement VIP</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>{loggingOut ? 'Déconnexion...' : 'Déconnexion'}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleOpenAuthFlow('login')}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                <span>Connexion</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenAuthFlow('register')}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0F1F18] dark:text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                <span>Inscription</span>
              </button>
            </div>
          )}
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-sm">
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Statut</dt>
            <dd className="mt-1 font-display font-bold text-[#0F1F18] dark:text-white">
              {!isAuthenticated
                ? 'Visiteur'
                : authenticatedUser?.role === 'admin'
                ? 'Administrateur (Accès complet)'
                : authSession?.subscription.isVipActive
                ? `${authSession.subscription.planName} · Actif (${authSession.subscription.daysRemaining} j restants)`
                : authSession?.subscription.status === 'expired'
                ? `${authSession.subscription.planName} · Expiré`
                : 'Membre gratuit (Aucun abonnement VIP)'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Date d’activation</dt>
            <dd className="mt-1 font-mono-data text-xs sm:text-sm font-semibold text-[#0F1F18] dark:text-white">
              {isAuthenticated ? formatSubDate(authSession?.subscription.activatedAt ?? null) : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Date d’expiration</dt>
            <dd className="mt-1 font-mono-data text-xs sm:text-sm font-semibold text-[#0F1F18] dark:text-white">
              {isAuthenticated ? formatSubDate(authSession?.subscription.expiresAt ?? null) : '—'}
            </dd>
          </div>
        </dl>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Profile Identity & Local Preferences Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-6"
        >
          {isAuthenticated && authenticatedUser ? (
            <div className="flex items-center gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div
                aria-hidden="true"
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-emerald-700 dark:bg-emerald-500 text-white dark:text-slate-950 font-display text-lg sm:text-xl font-extrabold flex items-center justify-center shrink-0 select-none"
              >
                {getInitials(authenticatedUser.fullName || authenticatedUser.email)}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F1F18] dark:text-white truncate">
                    {authenticatedUser.fullName || authenticatedUser.email}
                  </h2>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{authenticatedUser.role === 'admin' ? 'Administrateur' : 'Membre'}</span>
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                  {authenticatedUser.email}
                </p>
              </div>
            </div>
          ) : (
            <div className="pb-5 border-b border-slate-100 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-4">
                <div
                  aria-hidden="true"
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
                >
                  <User className="w-7 h-7" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F1F18] dark:text-white">
                    Visiteur
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Vous n’êtes pas connecté. Aucune donnée personnelle n’est enregistrée tant que vous ne créez pas de compte.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleOpenAuthFlow('login')}
                  className="flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F1F18] hover:bg-emerald-900 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Connexion</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAuthFlow('register')}
                  className="flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0F1F18] dark:text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Inscription</span>
                </button>
              </div>
            </div>
          )}

          {isAuthenticated && authenticatedUser ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="profile-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Nom complet
                </label>
                <input
                  id="profile-name"
                  type="text"
                  required
                  value={draft.fullName}
                  onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-email"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Adresse e-mail (compte connecté)
                </label>
                <input
                  id="profile-email"
                  type="email"
                  readOnly
                  value={authenticatedUser.email}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white opacity-75 cursor-not-allowed"
                />
              </div>
            </div>
          ) : (
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1F18] dark:text-white">
                Préférences locales de cet appareil
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Ces réglages restent uniquement sur votre navigateur (sans compte requis).
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="profile-club"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Club favori
              </label>
              <select
                id="profile-club"
                value={draft.favoriteClub}
                onChange={(e) => setDraft({ ...draft, favoriteClub: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {CLUB_OPTIONS.map((club) => (
                  <option key={club} value={club}>
                    {club}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="profile-bankroll"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Capital de référence (€)
              </label>
              <input
                id="profile-bankroll"
                type="number"
                min={10}
                max={100000}
                step={10}
                value={draft.bankroll}
                onChange={(e) =>
                  setDraft({ ...draft, bankroll: Math.max(10, Number(e.target.value)) })
                }
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono-data text-sm font-semibold text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>
                {savingProfile
                  ? 'Enregistrement...'
                  : isAuthenticated
                  ? 'Enregistrer les modifications'
                  : 'Enregistrer les préférences'}
              </span>
            </button>

            {profileSaveError && (
              <span role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                {profileSaveError}
              </span>
            )}

            {savedFeedback && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                {isAuthenticated ? 'Profil mis à jour' : 'Préférences enregistrées'}
              </span>
            )}
          </div>
        </form>

        {/* Preferences & Activity Summary */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
            <h2 className="font-display text-lg font-bold text-[#0F1F18] dark:text-white">
              Préférences d’utilisation
            </h2>

            <div>
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                Apparence de l’application
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleThemeSwitch('light')}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    draft.theme === 'light'
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Sun className="w-4 h-4" aria-hidden="true" />
                  <span>Mode clair</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleThemeSwitch('dark')}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    draft.theme === 'dark'
                      ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Moon className="w-4 h-4" aria-hidden="true" />
                  <span>Mode sombre</span>
                </button>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Alertes personnalisées
              </span>

              {(
                [
                  { key: 'dailyMatches', label: 'Matchs du jour dès publication' },
                  { key: 'preMatchAlerts', label: 'Compositions officielles avant-match' },
                  { key: 'majorNews', label: 'Actualités sportives majeures' },
                ] as const
              ).map((item) => {
                const enabled = draft.notifications[item.key];
                return (
                  <div key={item.key} className="flex items-center justify-between gap-3">
                    <span className="text-sm text-slate-700 dark:text-slate-200">{item.label}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      onClick={() => handleNotificationToggle(item.key)}
                      className={`min-w-[52px] h-7 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
                        enabled ? 'bg-emerald-700 dark:bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#0F1F18] dark:text-white">
                Votre suivi personnel
              </h2>
              <span className="font-mono-data text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                {masteredTipsCount}/{totalTipsCount} astuces validées
              </span>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Matchs suivis ({selectedMatches.length})
              </p>
              {selectedMatches.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate('football')}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-left text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                >
                  <span>Aucun match suivi — ouvrir Football</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onOpenMatch(m)}
                      className="w-full min-h-[44px] py-2.5 flex items-center justify-between gap-2 text-left hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <TeamLogo logoUrl={m.homeLogo} teamName={m.homeTeam} size="xs" />
                        <span className="text-sm font-semibold text-[#0F1F18] dark:text-white truncate">
                          {m.homeTeam} — {m.awayTeam}
                        </span>
                      </span>
                      <span className="font-mono-data text-xs font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                        {m.kickoff}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Articles enregistrés ({savedArticles.length})
              </p>
              {savedArticles.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate('actualites')}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-left text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                >
                  <span>Aucun article enregistré — voir les Actualités</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {savedArticles.map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => onOpenArticle(art)}
                      className="w-full min-h-[44px] py-2.5 text-left text-sm font-medium text-[#0F1F18] dark:text-white hover:text-emerald-700 dark:hover:text-emerald-400 truncate block cursor-pointer"
                    >
                      {art.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
