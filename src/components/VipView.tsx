import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Crown,
  Database,
  Download,
  Lock,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  Unlock,
  UserCheck,
  Clock,
  XCircle,
  LogOut,
  ChevronRight,
} from 'lucide-react';
import type {
  AdminVipOverviewResponse,
  AuthSessionState,
  MatchDayFilter,
  SecurityAuditLogEntry,
  SqliteBackupInfo,
  VipPlanDefinition,
  VipPlanId,
  VipPredictionItem,
  VipPredictionsFeedResponse,
} from '../types';
import {
  adminApprovePaymentRequest,
  adminCreateBackup,
  adminDownloadBackup,
  adminRejectPaymentRequest,
  adminRestoreBackup,
  adminRevokeUserSubscription,
  buildWhatsappPaymentUrl,
  createVipPaymentRequest,
  fetchAdminBackups,
  fetchAdminSecurityLogs,
  fetchAdminVipOverview,
  fetchVipPlans,
  fetchVipPredictionsFeed,
  loginAccount,
  logoutAccount,
  refreshAuthSession,
  registerAccount,
  resendVerificationEmail,
  sendPasswordReset,
  signInWithGoogle,
} from '../services/vipApi';
import { TeamLogo } from './TeamLogo';

interface VipViewProps {
  authSession: AuthSessionState | null;
  onAuthSessionChange: (next: AuthSessionState) => void;
  dayFilter: MatchDayFilter;
  onChangeDayFilter: (day: MatchDayFilter) => void;
  authIntent?: { mode: 'login' | 'register'; nonce: number } | null;
}

const DAY_OPTIONS: { id: MatchDayFilter; label: string }[] = [
  { id: 'aujourd_hui', label: 'Aujourd’hui' },
  { id: 'demain', label: 'Demain' },
  { id: 'prochains_jours', label: 'Prochains jours' },
  { id: 'hier', label: 'Hier' },
];

function formatDateFrench(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Paris',
  }).format(d);
}

function formatFcfa(amount: number): string {
  return `${new Intl.NumberFormat('fr-FR').format(amount)} FCFA`;
}

function requestStatusText(status: 'pending' | 'approved' | 'rejected'): {
  label: string;
  className: string;
} {
  if (status === 'approved') {
    return { label: 'Validé · VIP activé', className: 'text-emerald-700 dark:text-emerald-400' };
  }
  if (status === 'rejected') {
    return { label: 'Refusé', className: 'text-rose-700 dark:text-rose-400' };
  }
  return { label: 'En attente de validation admin', className: 'text-amber-700 dark:text-amber-400' };
}

export const VipView: React.FC<VipViewProps> = ({
  authSession,
  onAuthSessionChange,
  dayFilter,
  onChangeDayFilter,
  authIntent = null,
}) => {
  const [plans, setPlans] = useState<VipPlanDefinition[]>([]);
  const [whatsappDisplay, setWhatsappDisplay] = useState('+235 65 64 77 23');
  const [whatsappDigits, setWhatsappDigits] = useState('23565647723');

  const [feed, setFeed] = useState<VipPredictionsFeedResponse | null>(null);
  const [feedLoading, setFeedLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'offres' | 'pronostics' | 'abonnement' | 'admin'>(
    'offres'
  );

  // Payment request form state
  const [selectedPlanForRequest, setSelectedPlanForRequest] = useState<VipPlanId>('vip2');
  const [whatsappContact, setWhatsappContact] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [userNote, setUserNote] = useState('');
  const [requestFeedback, setRequestFeedback] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [submittingRequest, setSubmittingRequest] = useState(false);

  // Auth form state (Firebase Google + Email/Password)
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authFullName, setAuthFullName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Admin panel state
  const [adminOverview, setAdminOverview] = useState<AdminVipOverviewResponse | null>(null);
  const [adminActionMsg, setAdminActionMsg] = useState<string | null>(null);
  const [adminNoteByReq, setAdminNoteByReq] = useState<Record<string, string>>({});
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  // Admin SQLite backup/restore & security audit log state
  const [backups, setBackups] = useState<SqliteBackupInfo[]>([]);
  const [restoreConfirmPhrase, setRestoreConfirmPhrase] = useState('CONFIRMER RESTAURATION');
  const [restoreTargetFile, setRestoreTargetFile] = useState<string | null>(null);
  const [restoreInputPhrase, setRestoreInputPhrase] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [securityLogs, setSecurityLogs] = useState<SecurityAuditLogEntry[]>([]);

  const isAdmin = authSession?.user?.role === 'admin';
  const isVipActive = Boolean(authSession?.subscription.isVipActive);
  const canAccessVip = Boolean(authSession?.canAccessVip);

  useEffect(() => {
    if (!authIntent) return;
    setAuthError(null);
    setAuthNotice(null);
    setAuthMode(authIntent.mode);
    setActiveTab('abonnement');
  }, [authIntent]);

  useEffect(() => {
    const controller = new AbortController();
    fetchVipPlans(controller.signal)
      .then((res) => {
        setPlans(res.plans);
        setWhatsappDisplay(res.whatsappDisplay);
        setWhatsappDigits(res.whatsappDigits);
      })
      .catch(() => {
        // Handled cleanly via state
      });
    return () => controller.abort();
  }, []);

  const loadVipFeed = useCallback(
    async (signal?: AbortSignal) => {
      setFeedLoading(true);
      try {
        const res = await fetchVipPredictionsFeed(dayFilter, signal);
        setFeed(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setFeed(null);
      } finally {
        setFeedLoading(false);
      }
    },
    [dayFilter]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadVipFeed(controller.signal);
    return () => controller.abort();
  }, [
    loadVipFeed,
    authSession?.authenticated,
    authSession?.canAccessVip,
    authSession?.subscription.planId,
    authSession?.user?.role,
  ]);

  const loadAdminOverview = useCallback(async () => {
    if (!isAdmin) {
      setAdminOverview(null);
      setBackups([]);
      setSecurityLogs([]);
      return;
    }
    const [data, backupRes, logs] = await Promise.all([
      fetchAdminVipOverview(),
      fetchAdminBackups(),
      fetchAdminSecurityLogs(),
    ]);
    setAdminOverview(data);
    if (backupRes) {
      setBackups(backupRes.backups);
      setRestoreConfirmPhrase(backupRes.confirmationPhrase);
    }
    setSecurityLogs(logs);
  }, [isAdmin]);

  useEffect(() => {
    void loadAdminOverview();
  }, [loadAdminOverview]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthSubmitting(true);
    const result = await signInWithGoogle();
    setAuthSubmitting(false);
    if (!result.ok) {
      setAuthError(result.error);
      return;
    }
    onAuthSessionChange(result.session);
    if (result.session.user?.role === 'admin') {
      setActiveTab('pronostics');
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    setAuthSubmitting(true);

    const result =
      authMode === 'register'
        ? await registerAccount({
            fullName: authFullName,
            email: authEmail,
            phone: authPhone,
            password: authPassword,
          })
        : await loginAccount({
            email: authEmail,
            password: authPassword,
          });

    setAuthSubmitting(false);
    if (!result.ok) {
      setAuthError(result.error);
      return;
    }
    setAuthPassword('');
    if ('notice' in result && typeof result.notice === 'string' && result.notice) {
      setAuthNotice(result.notice);
    }
    onAuthSessionChange(result.session);
    if (result.session.user?.role === 'admin') {
      setActiveTab('pronostics');
    }
  };

  const handlePasswordReset = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthSubmitting(true);
    const res = await sendPasswordReset(authEmail);
    setAuthSubmitting(false);
    if (!res.ok) {
      setAuthError(res.error);
      return;
    }
    setAuthNotice(res.message);
  };

  const handleResendVerification = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthSubmitting(true);
    const res = await resendVerificationEmail();
    setAuthSubmitting(false);
    if (!res.ok) {
      setAuthError(res.error);
      return;
    }
    setAuthNotice(res.message);
  };

  const handleRefreshVerificationStatus = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthSubmitting(true);
    try {
      const next = await refreshAuthSession();
      onAuthSessionChange(next);
      if (next.user?.role === 'admin') {
        setAuthNotice('Adresse vérifiée : accès administrateur activé.');
        setActiveTab('admin');
      } else if (next.needsAdminEmailVerification) {
        setAuthNotice('Adresse pas encore vérifiée : cliquez sur le lien reçu par e-mail puis réessayez.');
      }
    } catch {
      setAuthError('Impossible de vérifier le statut pour le moment.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setAuthNotice(null);
    setAuthError(null);
    const next = await logoutAccount();
    if (next) onAuthSessionChange(next);
    if (activeTab === 'admin') setActiveTab('offres');
  };

  const handlePaymentRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRequestFeedback(null);
    setSubmittingRequest(true);
    const res = await createVipPaymentRequest({
      planId: selectedPlanForRequest,
      whatsappContact,
      paymentReference,
      userNote,
    });
    setSubmittingRequest(false);

    if (!res.ok) {
      setRequestFeedback({ type: 'error', text: res.error });
      return;
    }

    onAuthSessionChange(res.session);
    setPaymentReference('');
    setUserNote('');
    setRequestFeedback({
      type: 'ok',
      text: 'Demande enregistrée en attente. Votre abonnement VIP sera activé uniquement après vérification effective du paiement par l’administrateur sur WhatsApp.',
    });
  };

  const handleAdminApprove = async (requestId: string) => {
    setBusyRequestId(requestId);
    setAdminActionMsg(null);
    const res = await adminApprovePaymentRequest(requestId, adminNoteByReq[requestId]);
    setBusyRequestId(null);
    if (!res.ok) {
      setAdminActionMsg(res.error);
      return;
    }
    setAdminOverview(res.overview);
    setAdminActionMsg('Paiement validé : abonnement VIP activé pour 30 jours.');
  };

  const handleAdminReject = async (requestId: string) => {
    setBusyRequestId(requestId);
    setAdminActionMsg(null);
    const res = await adminRejectPaymentRequest(requestId, adminNoteByReq[requestId]);
    setBusyRequestId(null);
    if (!res.ok) {
      setAdminActionMsg(res.error);
      return;
    }
    setAdminOverview(res.overview);
    setAdminActionMsg('Demande refusée : aucun abonnement activé.');
  };

  const handleAdminRevoke = async (userId: string) => {
    setAdminActionMsg(null);
    const res = await adminRevokeUserSubscription(userId);
    if (!res.ok) {
      setAdminActionMsg(res.error);
      return;
    }
    setAdminOverview(res.overview);
    setAdminActionMsg('Abonnement VIP révoqué immédiatement.');
  };

  const handleCreateBackup = async () => {
    setBackupBusy(true);
    setAdminActionMsg(null);
    const res = await adminCreateBackup();
    setBackupBusy(false);
    if (!res.ok) {
      setAdminActionMsg(res.error);
      return;
    }
    setBackups(res.backups);
    setAdminActionMsg(`Sauvegarde SQLite vérifiée créée : ${res.backup.filename}`);
    void fetchAdminSecurityLogs().then(setSecurityLogs);
  };

  const handleDownloadBackup = async (filename: string) => {
    setAdminActionMsg(null);
    const res = await adminDownloadBackup(filename);
    if (!res.ok) {
      setAdminActionMsg(res.error);
    }
  };

  const handleConfirmRestore = async (filename: string) => {
    setBackupBusy(true);
    setAdminActionMsg(null);
    const res = await adminRestoreBackup(filename, restoreInputPhrase);
    setBackupBusy(false);
    if (!res.ok) {
      setAdminActionMsg(res.error);
      return;
    }
    setBackups(res.backups);
    setRestoreTargetFile(null);
    setRestoreInputPhrase('');
    setAdminActionMsg(
      `Base restaurée depuis ${res.restoredFilename} (copie de sécurité créée : ${res.safetyBackupFilename}).`
    );
    void loadAdminOverview();
  };

  const officialWhatsappUrl = buildWhatsappPaymentUrl(
    whatsappDigits,
    plans.find((p) => p.id === selectedPlanForRequest) ?? null,
    authSession?.user?.email
  );

  const renderPredictionCard = (item: VipPredictionItem) => {
    const hasScore = item.homeScore !== null && item.awayScore !== null;

    return (
      <article
        key={item.matchId}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4"
      >
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="min-w-0 truncate">
              {item.competitionLabel} · {item.dateLabel} ·{' '}
              <span className="font-mono-data font-semibold text-[#0F1F18] dark:text-slate-200">
                {item.kickoff}
              </span>
            </span>
            <span
              className={`font-semibold shrink-0 ${
                item.accessTier === 'vip'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {item.tierLabel}
            </span>
          </div>

          <div className="mt-3 pb-3 border-b border-slate-100 dark:border-slate-800 grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <TeamLogo logoUrl={item.homeLogo} teamName={item.homeTeam} size="sm" />
              <h3
                className="font-display text-sm sm:text-base font-bold text-[#0F1F18] dark:text-white leading-snug truncate"
                title={item.homeTeam}
              >
                {item.homeTeam}
              </h3>
            </div>

            {hasScore ? (
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono-data text-sm sm:text-base font-extrabold text-[#0F1F18] dark:text-white shrink-0">
                {item.homeScore} - {item.awayScore}
              </span>
            ) : (
              <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0 px-1 text-center">
                {item.matchStatus}
              </span>
            )}

            <div className="flex items-center justify-end gap-2 min-w-0">
              <span
                className="font-display text-sm sm:text-base font-bold text-[#0F1F18] dark:text-white leading-snug text-right truncate"
                title={item.awayTeam}
              >
                {item.awayTeam}
              </span>
              <TeamLogo logoUrl={item.awayLogo} teamName={item.awayTeam} size="sm" />
            </div>
          </div>

          {item.locked ? (
            <div className="mt-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <Lock
                  className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#0F1F18] dark:text-white">
                    {item.requiredPlan === 'vip3'
                      ? 'Sélection Haute Confiance · Réservée VIP 3 / VIP 4'
                      : 'Sélection VIP verrouillée · Accessible dès VIP 1'}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.requiredPlan === 'vip3'
                      ? 'Ce match haute confiance (≥ 86 %) est inclus exclusivement dans les formules VIP 3 (5 000 FCFA) et VIP 4 (30 000 FCFA), ainsi que pour l’administrateur.'
                      : 'Pronostic principal, marchés (1N2 & Double chance dès VIP 1, 4 marchés complets dès VIP 2, projections xG en VIP 4) réservés aux abonnés VIP actifs.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (item.requiredPlan === 'vip3') {
                    setSelectedPlanForRequest('vip3');
                  }
                  setActiveTab('offres');
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#0F1F18] hover:bg-emerald-900 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {item.requiredPlan === 'vip3'
                    ? 'Débloquer avec VIP 3 ou VIP 4'
                    : 'Débloquer dès VIP 1'}
                </span>
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Sélection principale · {item.primaryMarket}
                  </p>
                  <p className="mt-0.5 text-base font-bold text-emerald-800 dark:text-emerald-400">
                    {item.primaryPick}
                  </p>
                </div>
                {item.confidenceScore !== null && (
                  <div className="text-right shrink-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Confiance</p>
                    <p className="font-mono-data text-lg font-extrabold text-[#0F1F18] dark:text-white">
                      {item.confidenceScore} %
                    </p>
                  </div>
                )}
              </div>

              {item.markets.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {item.markets.map((mkt) => (
                    <div
                      key={mkt.market}
                      className="flex items-center justify-between gap-2 text-xs py-1"
                    >
                      <span className="text-slate-600 dark:text-slate-300 truncate">
                        <strong className="font-semibold text-[#0F1F18] dark:text-white">
                          {mkt.market}
                        </strong>{' '}
                        : {mkt.selection}
                      </span>
                      <span className="font-mono-data font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                        {mkt.probability}%
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {item.expectedHomeGoals !== null && item.expectedAwayGoals !== null && (
                <p className="text-xs font-mono-data text-slate-500 dark:text-slate-400">
                  Buts attendus estimés : {item.homeTeam} {item.expectedHomeGoals} —{' '}
                  {item.expectedAwayGoals} {item.awayTeam}
                </p>
              )}

              {Array.isArray(item.tacticalAnalysis) && item.tacticalAnalysis.length > 0 && (
                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Analyse basée sur les statistiques officielles
                  </p>
                  <ul className="space-y-1.5">
                    {item.tacticalAnalysis.map((point, idx) => (
                      <li
                        key={idx}
                        className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed flex gap-2"
                      >
                        <span className="font-mono-data font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                          0{idx + 1}.
                        </span>
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Source{item.sources.length > 1 ? 's' : ''} : {item.sources.join(' · ')}
        </p>
      </article>
    );
  };

  return (
    <div className="space-y-8">
      {/* Page Header & Official WhatsApp Primary Action */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
              Espace VIP BRUNO GAGNANT · Validité 30 jours · Validation manuelle officielle
            </p>
            <h1
              className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F1F18] dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              Accédez aux pronostics VIP haute confiance sur données réelles
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Choisissez l’une des 4 formules mensuelles (30 jours), contactez notre numéro
              WhatsApp officiel pour recevoir les modalités de paiement, puis profitez de vos
              sélections complètes dès confirmation par l’administrateur.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
            <a
              href={officialWhatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 sm:px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>WhatsApp officiel · {whatsappDisplay}</span>
            </a>

            {!isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAuthNotice(null);
                  setAuthMode('login');
                  setActiveTab('abonnement');
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[#0F1F18] dark:text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span>
                  {authSession?.authenticated ? 'Mon espace membre' : 'Connexion Google / E-mail'}
                </span>
              </button>
            )}

            <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-right">
              Demande d’informations de paiement · Activation manuelle sécurisée
            </p>
          </div>
        </div>

        {/* Navigation Sub-Tabs */}
        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto max-w-full scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveTab('offres')}
              className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'offres'
                  ? 'bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Formules VIP (4)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pronostics')}
              className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'pronostics'
                  ? 'bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Pronostics VIP & Gratuits
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('abonnement')}
              className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'abonnement'
                  ? 'bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Mon abonnement
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'admin'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Validation admin
                {adminOverview && adminOverview.pendingRequestsCount > 0
                  ? ` (${adminOverview.pendingRequestsCount})`
                  : ''}
              </button>
            )}
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
            {canAccessVip ? (
              <>
                <Unlock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {isAdmin
                    ? 'Accès Administrateur complet'
                    : `Abonnement ${authSession?.subscription.planName} actif (${authSession?.subscription.daysRemaining} j restants)`}
                </span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4 text-slate-500" aria-hidden="true" />
                <span>
                  {authSession?.authenticated
                    ? authSession.subscription.status === 'expired'
                      ? 'Abonnement expiré · Aperçu verrouillé'
                      : 'Compte gratuit · Aperçu VIP verrouillé'
                    : 'Visiteur · Aperçu VIP verrouillé'}
                </span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* TAB 1: 4 OFFICIAL VIP PLANS + WHATSAPP PAYMENT FLOW */}
      {activeTab === 'offres' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
            {plans.map((plan) => {
              const planWhatsappUrl = buildWhatsappPaymentUrl(
                whatsappDigits,
                plan,
                authSession?.user?.email
              );
              const isCurrentPlan = isVipActive && authSession?.subscription.planId === plan.id;

              return (
                <article
                  key={plan.id}
                  className={`rounded-2xl p-6 flex flex-col justify-between border transition-colors ${
                    plan.recommended
                      ? 'bg-[#0F1F18] text-white border-emerald-800 dark:bg-slate-900 dark:border-amber-500/60'
                      : 'bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-white border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          plan.recommended
                            ? 'text-amber-300'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {plan.recommended ? 'Formule la plus choisie' : 'Validité 30 jours'}
                      </span>
                      {isCurrentPlan && (
                        <span className="font-semibold text-emerald-400">Actif</span>
                      )}
                    </div>

                    <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight">
                      {plan.name}
                    </h2>
                    <p
                      className={`mt-1 text-xs leading-relaxed ${
                        plan.recommended ? 'text-slate-300' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {plan.tagline}
                    </p>

                    <div className="mt-5 pb-5 border-b border-current/10">
                      <p className="font-mono-data text-2xl sm:text-3xl font-extrabold">
                        {plan.priceLabel}
                      </p>
                      <p
                        className={`mt-0.5 text-xs ${
                          plan.recommended ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Accès complet pendant {plan.durationDays} jours · Expiration automatique
                      </p>
                    </div>

                    <ul className="mt-5 space-y-2.5 text-xs sm:text-sm">
                      {plan.features.map((feat, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <Check
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              plan.recommended
                                ? 'text-amber-300'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span
                            className={
                              plan.recommended
                                ? 'text-slate-100 leading-snug'
                                : 'text-slate-700 dark:text-slate-300 leading-snug'
                            }
                          >
                            {feat}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 space-y-2.5 pt-4 border-t border-current/10">
                    <a
                      href={planWhatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
                        plan.recommended
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          : 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      }`}
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Payer via WhatsApp</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlanForRequest(plan.id);
                        setActiveTab('abonnement');
                      }}
                      className={`w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        plan.recommended
                          ? 'bg-white/10 hover:bg-white/20 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[#0F1F18] dark:text-white'
                      }`}
                    >
                      <span>Soumettre ma référence de paiement</span>
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* 3-Step Official Activation Process */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8">
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F1F18] dark:text-white">
              Comment fonctionne l’activation VIP sécurisée ?
            </h2>
            <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="space-y-1.5">
                <p className="font-mono-data text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  01. Contact WhatsApp officiel
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Cliquez sur le bouton WhatsApp (<strong>{whatsappDisplay}</strong>) pour demander
                  les coordonnées exactes de paiement correspondant à votre formule VIP.
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="font-mono-data text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  02. Déclaration de référence
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Une fois le règlement effectué, enregistrez votre demande dans{' '}
                  <strong>Mon abonnement</strong>. La demande reste en attente : aucun accès VIP
                  n’est activé sans contrôle effectif.
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="font-mono-data text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  03. Validation manuelle (30 jours)
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Dès vérification du paiement par l’administrateur, votre abonnement est activé
                  pour exactement <strong>30 jours</strong>, puis expire automatiquement à la date
                  d’échéance.
                </p>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: PROTECTED VIP PREDICTIONS & FREE PREDICTIONS */}
      {activeTab === 'pronostics' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto">
              {DAY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeDayFilter(opt.id)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    dayFilter === opt.id
                      ? 'bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {feed?.dateRangeLabel ? `${feed.dateRangeLabel} · ` : ''}
              Pronostics calculés uniquement sur données vérifiables
            </p>
          </div>

          {feedLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Chargement des sélections VIP et gratuites...
            </div>
          ) : !feed ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center">
              <p className="font-display text-lg font-bold text-[#0F1F18] dark:text-white">
                Données indisponibles
              </p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Impossible de charger les pronostics pour le moment.
              </p>
            </div>
          ) : (
            <div className="space-y-8">
              {/* VIP Section */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl font-extrabold text-[#0F1F18] dark:text-white">
                      Sélections VIP ({feed.vipPredictions.length})
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                      {feed.canAccessVip
                        ? 'Accès VIP actif : toutes les sélections complètes sont déverrouillées.'
                        : 'Aperçu verrouillé : activez un abonnement VIP validé pour révéler les sélections complètes.'}
                    </p>
                  </div>
                  {!feed.canAccessVip && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('offres')}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Voir les 4 formules VIP
                    </button>
                  )}
                </div>

                {feed.vipPredictions.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                    Aucune sélection VIP éligible pour cette journée (essayez Aujourd’hui, Demain
                    ou Prochains jours).
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {feed.vipPredictions.map(renderPredictionCard)}
                  </div>
                )}
              </section>

              {/* Free Predictions Section */}
              <section className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-extrabold text-[#0F1F18] dark:text-white">
                    Pronostics gratuits ({feed.freePredictions.length})
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                    Accessibles librement à tous les visiteurs et utilisateurs gratuits.
                  </p>
                </div>

                {feed.freePredictions.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                    Aucun pronostic gratuit disponible sur cette journée pour le moment.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {feed.freePredictions.map(renderPredictionCard)}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MON ABONNEMENT + ACCOUNT AUTH + MANUAL PAYMENT DECLARATION */}
      {activeTab === 'abonnement' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Account Sign-In / Subscription Card */}
          <div className="lg:col-span-6 space-y-6">
            {!authSession?.authenticated ? (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                <div>
                  <h2 className="font-display text-xl font-bold text-[#0F1F18] dark:text-white">
                    {authMode === 'login'
                      ? 'Connexion à votre espace VIP'
                      : 'Créer un compte membre gratuit'}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    Connectez-vous avec Google ou votre adresse e-mail pour suivre votre formule
                    VIP, vos dates d’activation et d’expiration, et vos paiements Mobile Money.
                  </p>
                </div>

                {/* Primary Google Sign-In */}
                <button
                  type="button"
                  disabled={authSubmitting}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full inline-flex items-center justify-center gap-2.5 min-h-[46px] px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0F1F18] dark:text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.14-4.06 1.14-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.1z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.62l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
                    />
                  </svg>
                  <span>{authSubmitting ? 'Connexion...' : 'Continuer avec Google'}</span>
                </button>

                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <span className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                  <span>ou par e-mail et mot de passe</span>
                  <span className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                </div>

                <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setAuthError(null);
                      setAuthNotice(null);
                    }}
                    className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      authMode === 'login'
                        ? 'bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Se connecter
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setAuthError(null);
                      setAuthNotice(null);
                    }}
                    className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      authMode === 'register'
                        ? 'bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Créer un compte
                  </button>
                </div>

                <form onSubmit={handleAuthSubmit} className="space-y-4">
                  {authMode === 'register' && (
                    <div>
                      <label
                        htmlFor="vip-auth-name"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Nom complet
                      </label>
                      <input
                        id="vip-auth-name"
                        type="text"
                        required
                        value={authFullName}
                        onChange={(e) => setAuthFullName(e.target.value)}
                        placeholder="Ex. Bruno Allaramadji"
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="vip-auth-email"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Adresse e-mail
                    </label>
                    <input
                      id="vip-auth-email"
                      type="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      placeholder="exemple@domaine.com"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  {authMode === 'register' && (
                    <div>
                      <label
                        htmlFor="vip-auth-phone"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Numéro WhatsApp (optionnel)
                      </label>
                      <input
                        id="vip-auth-phone"
                        type="tel"
                        value={authPhone}
                        onChange={(e) => setAuthPhone(e.target.value)}
                        placeholder="+235 ..."
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="vip-auth-password"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Mot de passe (8 caractères minimum)
                      </label>
                      {authMode === 'login' && (
                        <button
                          type="button"
                          disabled={authSubmitting}
                          onClick={() => void handlePasswordReset()}
                          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          Mot de passe oublié ?
                        </button>
                      )}
                    </div>
                    <input
                      id="vip-auth-password"
                      type="password"
                      required
                      minLength={8}
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  {authNotice && (
                    <p
                      role="status"
                      className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-800 dark:text-emerald-300 leading-relaxed"
                    >
                      {authNotice}
                    </p>
                  )}

                  {authError && (
                    <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-400 leading-relaxed">
                      {authError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={authSubmitting}
                    className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {authSubmitting
                      ? 'Vérification...'
                      : authMode === 'login'
                      ? 'Se connecter'
                      : 'Créer mon compte gratuit'}
                  </button>
                </form>
              </section>
            ) : (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {isAdmin ? 'Compte Administrateur' : 'Espace Mon abonnement'}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-bold text-[#0F1F18] dark:text-white">
                      {authSession.user?.fullName}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {authSession.user?.email}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Déconnexion</span>
                  </button>
                </div>

                {authSession.needsAdminEmailVerification && (
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3">
                    <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      Vérification e-mail requise pour activer le rôle Administrateur
                    </p>
                    <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                      Par sécurité Firestore, les droits administrateur officiels exigent une adresse
                      e-mail vérifiée. Cliquez sur le lien reçu par e-mail (ou connectez-vous via
                      Google) puis actualisez votre statut.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={authSubmitting}
                        onClick={() => void handleRefreshVerificationStatus()}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        J’ai vérifié · Actualiser
                      </button>
                      <button
                        type="button"
                        disabled={authSubmitting}
                        onClick={() => void handleResendVerification()}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-semibold hover:bg-amber-100/60 dark:hover:bg-amber-900/30 cursor-pointer disabled:opacity-60"
                      >
                        Renvoyer l’e-mail
                      </button>
                      <button
                        type="button"
                        disabled={authSubmitting}
                        onClick={() => void handleGoogleSignIn()}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        Continuer avec Google
                      </button>
                    </div>
                    {authNotice && (
                      <p role="status" className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        {authNotice}
                      </p>
                    )}
                    {authError && (
                      <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                        {authError}
                      </p>
                    )}
                  </div>
                )}

                {/* Subscription Status Grid */}
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Formule actuelle</dt>
                    <dd className="mt-1 font-display text-lg font-extrabold text-[#0F1F18] dark:text-white">
                      {isAdmin
                        ? 'Administrateur (Accès total)'
                        : authSession.subscription.planName
                        ? `${authSession.subscription.planName}${
                            authSession.subscription.priceFcfa
                              ? ` · ${formatFcfa(authSession.subscription.priceFcfa)}`
                              : ''
                          }`
                        : 'Gratuit (Aucun VIP actif)'}
                    </dd>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Statut</dt>
                    <dd
                      className={`mt-1 text-base font-bold ${
                        authSession.subscription.isVipActive || isAdmin
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : authSession.subscription.status === 'expired'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {isAdmin
                        ? 'Actif (Administration)'
                        : authSession.subscription.isVipActive
                        ? `Actif · ${authSession.subscription.daysRemaining} jour${
                            authSession.subscription.daysRemaining > 1 ? 's' : ''
                          } restant${authSession.subscription.daysRemaining > 1 ? 's' : ''}`
                        : authSession.subscription.status === 'expired'
                        ? 'Expiré (30 jours écoulés)'
                        : authSession.subscription.status === 'revoked'
                        ? 'Désactivé par l’administrateur'
                        : 'Aucun abonnement VIP actif'}
                    </dd>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Date d’activation</dt>
                    <dd className="mt-1 font-mono-data text-xs sm:text-sm font-semibold text-[#0F1F18] dark:text-white">
                      {formatDateFrench(authSession.subscription.activatedAt)}
                    </dd>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Date d’expiration</dt>
                    <dd className="mt-1 font-mono-data text-xs sm:text-sm font-semibold text-[#0F1F18] dark:text-white">
                      {formatDateFrench(authSession.subscription.expiresAt)}
                    </dd>
                  </div>
                </dl>

                {/* User Payment Requests History */}
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <h3 className="font-display text-sm font-bold text-[#0F1F18] dark:text-white">
                    Historique de vos demandes de paiement ({authSession.paymentRequests.length})
                  </h3>

                  {authSession.paymentRequests.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Aucune demande enregistrée. Contactez d’abord WhatsApp ({whatsappDisplay})
                      pour obtenir les modalités de paiement.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {authSession.paymentRequests.map((req) => {
                        const st = requestStatusText(req.status);
                        return (
                          <div key={req.id} className="py-3 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-sm">
                              <span className="font-bold text-[#0F1F18] dark:text-white">
                                {req.planName} · {formatFcfa(req.amountFcfa)}
                              </span>
                              <span className={`text-xs font-semibold ${st.className}`}>
                                {st.label}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Déclarée le {formatDateFrench(req.createdAt)}
                              {req.paymentReference ? ` · Réf. ${req.paymentReference}` : ''}
                            </p>
                            {req.adminNote && (
                              <p className="text-xs text-slate-600 dark:text-slate-300">
                                Note admin : {req.adminNote}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>

          {/* Right Column: Official WhatsApp + Submit Payment Request for Admin Validation */}
          <div className="lg:col-span-6 space-y-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
              <div>
                <h2 className="font-display text-xl font-bold text-[#0F1F18] dark:text-white">
                  Demander le paiement & déclarer votre règlement
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  L’activation VIP est exclusivement manuelle après réception réelle du paiement
                  vérifiée par l’administrateur. Aucune activation n’est accordée sur simple
                  déclaration.
                </p>
              </div>

              <a
                href={officialWhatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2.5 min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors"
              >
                <MessageCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Ouvrir WhatsApp ({whatsappDisplay}) pour les infos de paiement</span>
              </a>

              <form
                onSubmit={handlePaymentRequestSubmit}
                className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4"
              >
                <div>
                  <label
                    htmlFor="vip-req-plan"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Formule VIP choisie (30 jours)
                  </label>
                  <select
                    id="vip-req-plan"
                    value={selectedPlanForRequest}
                    onChange={(e) => setSelectedPlanForRequest(e.target.value as VipPlanId)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-semibold text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {p.priceLabel} / 30 jours
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="vip-req-wa"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Votre numéro WhatsApp utilisé pour l’échange
                  </label>
                  <input
                    id="vip-req-wa"
                    type="tel"
                    required
                    value={whatsappContact}
                    onChange={(e) => setWhatsappContact(e.target.value)}
                    placeholder="+235 ..."
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="vip-req-ref"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Référence ou identifiant de transaction (après paiement)
                  </label>
                  <input
                    id="vip-req-ref"
                    type="text"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="Ex. Réf. Mobile Money ou date/heure du transfert"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="vip-req-note"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Précision complémentaire (optionnel)
                  </label>
                  <input
                    id="vip-req-note"
                    type="text"
                    value={userNote}
                    onChange={(e) => setUserNote(e.target.value)}
                    placeholder="Nom de l’expéditeur ou moyen de paiement utilisé"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                {requestFeedback && (
                  <p
                    role="status"
                    className={`text-xs font-semibold leading-relaxed ${
                      requestFeedback.type === 'ok'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {requestFeedback.text}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={!authSession?.authenticated || submittingRequest}
                  className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0F1F18] hover:bg-emerald-900 dark:bg-slate-800 dark:hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {!authSession?.authenticated
                    ? 'Connectez-vous à gauche pour soumettre une demande'
                    : submittingRequest
                    ? 'Enregistrement...'
                    : 'Envoyer pour validation manuelle par l’administrateur'}
                </button>
              </form>
            </section>
          </div>
        </div>
      )}

      {/* TAB 4: ADMINISTRATOR MANUAL PAYMENT VALIDATION PANEL */}
      {activeTab === 'admin' && isAdmin && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Demandes en attente</p>
              <p className="mt-1 font-mono-data text-2xl font-extrabold text-amber-700 dark:text-amber-400">
                {adminOverview?.pendingRequestsCount ?? 0}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Abonnés VIP actifs</p>
              <p className="mt-1 font-mono-data text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
                {adminOverview?.activeSubscribersCount ?? 0}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Abonnements expirés</p>
              <p className="mt-1 font-mono-data text-2xl font-extrabold text-[#0F1F18] dark:text-white">
                {adminOverview?.expiredSubscribersCount ?? 0}
              </p>
            </div>
          </div>

          {adminActionMsg && (
            <p
              role="status"
              className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm font-semibold text-emerald-800 dark:text-emerald-300"
            >
              {adminActionMsg}
            </p>
          )}

          {/* Pending & Reviewed Payment Requests */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-[#0F1F18] dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span>Validation manuelle des paiements VIP</span>
              </h2>
              <button
                type="button"
                onClick={() => void loadAdminOverview()}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Rafraîchir
              </button>
            </div>

            {!adminOverview || adminOverview.paymentRequests.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Aucune demande de paiement enregistrée pour le moment.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {adminOverview.paymentRequests.map((req) => {
                  const st = requestStatusText(req.status);
                  return (
                    <div key={req.id} className="py-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-display text-base font-bold text-[#0F1F18] dark:text-white">
                            {req.userName} · {req.planName} ({formatFcfa(req.amountFcfa)})
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {req.userEmail}
                            {req.whatsappContact ? ` · WhatsApp ${req.whatsappContact}` : ''}
                            {req.paymentReference ? ` · Réf. ${req.paymentReference}` : ''}
                          </p>
                          {req.userNote && (
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                              Note utilisateur : {req.userNote}
                            </p>
                          )}
                          <p className="mt-1 text-xs text-slate-400">
                            Demandée le {formatDateFrench(req.createdAt)}
                          </p>
                        </div>

                        <span className={`text-xs font-semibold ${st.className}`}>{st.label}</span>
                      </div>

                      {req.status === 'pending' && (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                          <input
                            type="text"
                            value={adminNoteByReq[req.id] ?? ''}
                            onChange={(e) =>
                              setAdminNoteByReq((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="Note admin (ex. Paiement Mobile Money vérifié)"
                            className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F1F18] dark:text-white"
                          />
                          <button
                            type="button"
                            disabled={busyRequestId === req.id}
                            onClick={() => void handleAdminApprove(req.id)}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <UserCheck className="w-4 h-4" aria-hidden="true" />
                            <span>Valider et activer 30 j</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyRequestId === req.id}
                            onClick={() => void handleAdminReject(req.id)}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <XCircle className="w-4 h-4" aria-hidden="true" />
                            <span>Refuser</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Users & Subscriptions Directory */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-[#0F1F18] dark:text-white">
                Comptes et état des abonnements (expiration automatique 30 jours)
              </h2>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 font-semibold">Utilisateur</th>
                    <th className="py-3 px-4 font-semibold">Rôle</th>
                    <th className="py-3 px-4 font-semibold">Formule</th>
                    <th className="py-3 px-4 font-semibold">Activation</th>
                    <th className="py-3 px-4 font-semibold">Expiration</th>
                    <th className="py-3 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(adminOverview?.users ?? []).map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#0F1F18] dark:text-white">{u.fullName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{u.email}</p>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        {u.role === 'admin' ? 'Administrateur' : 'Membre'}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {u.subscription.isVipActive ? (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            {u.subscription.planName} ({u.subscription.daysRemaining} j)
                          </span>
                        ) : u.subscription.status === 'expired' ? (
                          <span className="text-rose-700 dark:text-rose-400 font-semibold">
                            {u.subscription.planName} (Expiré)
                          </span>
                        ) : (
                          <span className="text-slate-500">Gratuit</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-data text-xs text-slate-600 dark:text-slate-300">
                        {formatDateFrench(u.subscription.activatedAt)}
                      </td>
                      <td className="py-3 px-4 font-mono-data text-xs text-slate-600 dark:text-slate-300">
                        {formatDateFrench(u.subscription.expiresAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {u.subscription.isVipActive && u.role !== 'admin' && (
                          <button
                            type="button"
                            onClick={() => void handleAdminRevoke(u.id)}
                            className="text-xs font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            Révoquer
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Admin-Only SQLite Automatic Backups & Protected Restore */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#0F1F18] dark:text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <span>Sauvegardes SQLite automatiques & restauration sécurisée</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Sauvegarde automatique toutes les 6 h (permissions 0600, intégrité vérifiée). La
                  restauration exige une confirmation explicite et crée d’abord une copie de secours.
                </p>
              </div>
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleCreateBackup()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {backupBusy ? 'Traitement...' : 'Créer une sauvegarde'}
              </button>
            </div>

            {backups.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aucune sauvegarde disponible pour le moment.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {backups.map((b) => (
                  <div key={b.filename} className="py-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono-data text-xs font-semibold text-[#0F1F18] dark:text-white truncate">
                          {b.filename}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {formatDateFrench(b.createdAt)} · {Math.round(b.sizeBytes / 1024)} Ko
                          {b.counts
                            ? ` · ${b.counts.matches} matchs · ${b.counts.predictions} pronostics · ${b.counts.users} comptes`
                            : ''}
                          {' · '}
                          <span className={b.integrityOk ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-rose-600 font-semibold'}>
                            {b.integrityOk ? 'Intégrité OK' : 'Invalide'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleDownloadBackup(b.filename)}
                          className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Télécharger</span>
                        </button>
                        {b.integrityOk && (
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreTargetFile(restoreTargetFile === b.filename ? null : b.filename);
                              setRestoreInputPhrase('');
                            }}
                            className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Restaurer</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {restoreTargetFile === b.filename && (
                      <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 space-y-2">
                        <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                          Confirmation obligatoire : saisissez exactement{' '}
                          <span className="font-mono-data">{restoreConfirmPhrase}</span> pour
                          remplacer la base active (une sauvegarde préalable sera créée automatiquement).
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={restoreInputPhrase}
                            onChange={(e) => setRestoreInputPhrase(e.target.value)}
                            placeholder={restoreConfirmPhrase}
                            className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950 text-xs font-mono-data text-[#0F1F18] dark:text-white"
                          />
                          <button
                            type="button"
                            disabled={backupBusy || restoreInputPhrase.trim() !== restoreConfirmPhrase}
                            onClick={() => void handleConfirmRestore(b.filename)}
                            className="min-h-[40px] px-4 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                          >
                            Confirmer la restauration
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Admin-Only Security Audit Log */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <h2 className="font-display text-base font-bold text-[#0F1F18] dark:text-white">
                Journal d’audit sécurité ({securityLogs.length} derniers événements)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Date</th>
                    <th className="py-2.5 px-4 font-semibold">Événement</th>
                    <th className="py-2.5 px-4 font-semibold">Acteur</th>
                    <th className="py-2.5 px-4 font-semibold">Statut</th>
                    <th className="py-2.5 px-4 font-semibold">Détail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {securityLogs.slice(0, 20).map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-4 font-mono-data text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateFrench(log.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 font-mono-data font-semibold text-[#0F1F18] dark:text-white whitespace-nowrap">
                        {log.eventType}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        {log.actorEmail || log.ipAddress || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-semibold">
                        <span
                          className={
                            log.outcome === 'ok'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }
                        >
                          {log.outcome === 'ok' ? 'OK' : log.outcome === 'blocked' ? 'Bloqué' : 'Erreur'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        {log.details || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
