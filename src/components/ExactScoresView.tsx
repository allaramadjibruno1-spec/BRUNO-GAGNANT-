import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Crown,
  Edit3,
  History,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AuthSessionState,
  EligibleExactScoreMatch,
  ExactScoreConfidenceLevel,
  ExactScoreItem,
  ExactScoresFeedResponse,
  ExactScoreStatus,
} from '../types';
import {
  createAdminExactScore,
  deleteAdminExactScore,
  fetchEligibleExactScoreMatches,
  fetchExactScoresFeed,
  updateAdminExactScore,
} from '../services/exactScoresApi';
import { TeamLogo } from './TeamLogo';

interface ExactScoresViewProps {
  authSession: AuthSessionState | null;
  onOpenVip: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  initialFeed?: ExactScoresFeedResponse | null;
}

type SubTab = 'actifs' | 'historique' | 'admin';

const CONFIDENCE_OPTIONS: ExactScoreConfidenceLevel[] = ['Élevée', 'Modérée', 'Prudence'];

function getStatusMeta(status: ExactScoreStatus): {
  label: string;
  badgeClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  switch (status) {
    case 'won':
      return {
        label: 'Gagné',
        badgeClass:
          'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
        Icon: CheckCircle2,
      };
    case 'lost':
      return {
        label: 'Perdu',
        badgeClass:
          'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
        Icon: XCircle,
      };
    case 'cancelled':
      return {
        label: 'Annulé',
        badgeClass:
          'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        Icon: AlertCircle,
      };
    default:
      return {
        label: 'En attente',
        badgeClass:
          'bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
        Icon: Clock,
      };
  }
}

function getConfidenceClass(level: ExactScoreConfidenceLevel | null): string {
  switch (level) {
    case 'Élevée':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'Modérée':
      return 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-300';
    case 'Prudence':
      return 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200';
    default:
      return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  }
}

export const ExactScoresView: React.FC<ExactScoresViewProps> = ({
  authSession,
  onOpenVip,
  onOpenAuth,
  initialFeed = null,
}) => {
  const isAuthenticated = Boolean(authSession?.authenticated);
  const isAdmin = Boolean(authSession?.authenticated && authSession.user?.role === 'admin');
  const isExpiredVip = Boolean(
    authSession?.authenticated &&
      !authSession.canAccessVip &&
      (authSession.subscription.status === 'expired' || authSession.subscription.status === 'revoked')
  );

  const [feed, setFeed] = useState<ExactScoresFeedResponse | null>(initialFeed);
  const [loading, setLoading] = useState<boolean>(!initialFeed);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<SubTab>('actifs');

  // Admin state
  const [eligibleMatches, setEligibleMatches] = useState<EligibleExactScoreMatch[]>([]);
  const [loadingEligible, setLoadingEligible] = useState(false);
  const [selectedMatchId, setSelectedMatchId] = useState('');
  const [homeScoreInput, setHomeScoreInput] = useState('2');
  const [awayScoreInput, setAwayScoreInput] = useState('1');
  const [confidenceLevelInput, setConfidenceLevelInput] =
    useState<ExactScoreConfidenceLevel>('Modérée');
  const [confidenceScoreInput, setConfidenceScoreInput] = useState('68');
  const [analysisInput, setAnalysisInput] = useState('');
  const [submittingCreate, setSubmittingCreate] = useState(false);
  const [adminNotice, setAdminNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(
    null
  );

  // Admin edit & delete state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editHomeScore, setEditHomeScore] = useState('0');
  const [editAwayScore, setEditAwayScore] = useState('0');
  const [editConfidenceLevel, setEditConfidenceLevel] =
    useState<ExactScoreConfidenceLevel>('Modérée');
  const [editConfidenceScore, setEditConfidenceScore] = useState('');
  const [editAnalysis, setEditAnalysis] = useState('');
  const [editCancelMatch, setEditCancelMatch] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadFeed = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const data = await fetchExactScoresFeed(signal);
      if (signal?.aborted) return;
      setFeed(data);
    } catch (err) {
      if (signal?.aborted) return;
      setErrorMessage(
        err instanceof Error
          ? 'Impossible de charger la rubrique Scores Exacts pour le moment.'
          : 'Erreur réseau lors du chargement.'
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  const loadEligibleMatches = useCallback(async (signal?: AbortSignal) => {
    if (!isAdmin) return;
    setLoadingEligible(true);
    try {
      const res = await fetchEligibleExactScoreMatches(signal);
      if (signal?.aborted) return;
      if (res.ok) {
        setEligibleMatches(res.matches);
        setSelectedMatchId((prev) => {
          if (prev && res.matches.some((m) => m.matchId === prev)) return prev;
          return res.matches[0]?.matchId ?? '';
        });
      }
    } catch {
      // Ignore silent abort errors
    } finally {
      if (!signal?.aborted) setLoadingEligible(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    const controller = new AbortController();
    void loadFeed(controller.signal);
    return () => controller.abort();
  }, [
    loadFeed,
    authSession?.authenticated,
    authSession?.canAccessVip,
    authSession?.user?.id,
    authSession?.user?.role,
  ]);

  useEffect(() => {
    if (!isAdmin) {
      if (subTab === 'admin') setSubTab('actifs');
      return;
    }
    const controller = new AbortController();
    void loadEligibleMatches(controller.signal);
    return () => controller.abort();
  }, [isAdmin, subTab, loadEligibleMatches]);

  const canAccessVip = Boolean(feed?.canAccessVip);
  const stats = feed?.stats ?? {
    total: 0,
    pending: 0,
    won: 0,
    lost: 0,
    cancelled: 0,
    settled: 0,
    winRatePct: null,
  };
  const activePredictions = feed?.activePredictions ?? [];
  const historyPredictions = feed?.historyPredictions ?? [];

  const handleStartEdit = (item: ExactScoreItem) => {
    setAdminNotice(null);
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setEditHomeScore(item.predictedHomeScore !== null ? String(item.predictedHomeScore) : '0');
    setEditAwayScore(item.predictedAwayScore !== null ? String(item.predictedAwayScore) : '0');
    setEditConfidenceLevel(item.confidenceLevel ?? 'Modérée');
    setEditConfidenceScore(item.confidenceScore !== null ? String(item.confidenceScore) : '');
    setEditAnalysis(item.detailedAnalysis ?? '');
    setEditCancelMatch(false);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setAdminNotice(null);

    if (!selectedMatchId) {
      setAdminNotice({ type: 'error', text: 'Veuillez sélectionner un match officiel à venir.' });
      return;
    }

    const parsedHome = Number.parseInt(homeScoreInput, 10);
    const parsedAway = Number.parseInt(awayScoreInput, 10);
    const parsedConf =
      confidenceScoreInput.trim() === '' ? null : Number.parseInt(confidenceScoreInput.trim(), 10);

    setSubmittingCreate(true);
    try {
      const res = await createAdminExactScore({
        matchId: selectedMatchId,
        predictedHomeScore: parsedHome,
        predictedAwayScore: parsedAway,
        detailedAnalysis: analysisInput.trim(),
        confidenceLevel: confidenceLevelInput,
        confidenceScore: parsedConf,
      });

      if (!res.ok) {
        setAdminNotice({ type: 'error', text: res.error });
        return;
      }

      setAdminNotice({
        type: 'ok',
        text: `Pronostic publié : ${res.item.homeTeam} vs ${res.item.awayTeam} (${res.item.predictedScoreLabel}).`,
      });
      setAnalysisInput('');
      setHomeScoreInput('2');
      setAwayScoreInput('1');
      await Promise.all([loadFeed(), loadEligibleMatches()]);
    } finally {
      setSubmittingCreate(false);
    }
  };

  const handleSaveEdit = async (item: ExactScoreItem) => {
    if (!isAdmin) return;
    setAdminNotice(null);
    setSavingEdit(true);

    try {
      const scoreLocked = item.kickoffLocked || item.status !== 'pending';
      const parsedConf =
        editConfidenceScore.trim() === '' ? null : Number.parseInt(editConfidenceScore.trim(), 10);

      const payload: {
        predictedHomeScore?: number;
        predictedAwayScore?: number;
        detailedAnalysis?: string;
        confidenceLevel?: ExactScoreConfidenceLevel;
        confidenceScore?: number | null;
        status?: ExactScoreStatus;
      } = {
        detailedAnalysis: editAnalysis.trim(),
        confidenceLevel: editConfidenceLevel,
        confidenceScore: parsedConf,
      };

      if (!scoreLocked) {
        payload.predictedHomeScore = Number.parseInt(editHomeScore, 10);
        payload.predictedAwayScore = Number.parseInt(editAwayScore, 10);
      }

      if (editCancelMatch && item.status === 'pending' && item.matchStatusCode !== 'FINISHED') {
        payload.status = 'cancelled';
      }

      const res = await updateAdminExactScore(item.id, payload);
      if (!res.ok) {
        setAdminNotice({ type: 'error', text: res.error });
        return;
      }

      setEditingId(null);
      setAdminNotice({
        type: 'ok',
        text: `Pronostic mis à jour : ${res.item.homeTeam} vs ${res.item.awayTeam}.`,
      });
      await loadFeed();
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    if (!isAdmin) return;
    setAdminNotice(null);
    setDeletingId(id);
    try {
      const res = await deleteAdminExactScore(id);
      if (!res.ok) {
        setAdminNotice({ type: 'error', text: res.error });
        return;
      }
      setConfirmDeleteId(null);
      if (editingId === id) setEditingId(null);
      setAdminNotice({ type: 'ok', text: 'Pronostic de score exact supprimé.' });
      await Promise.all([loadFeed(), loadEligibleMatches()]);
    } finally {
      setDeletingId(null);
    }
  };

  const renderPredictionCard = (item: ExactScoreItem) => {
    const statusMeta = getStatusMeta(item.status);
    const StatusIcon = statusMeta.Icon;
    const isEditingThis = isAdmin && editingId === item.id;
    const isConfirmingDelete = isAdmin && confirmDeleteId === item.id;
    const scoreEditDisabled = item.kickoffLocked || item.status !== 'pending';

    return (
      <article
        key={item.id}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden transition-colors"
      >
        {/* Top Metadata Header */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50/90 dark:bg-slate-950/60 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-bold text-[#0F1F18] dark:text-white truncate">
              {item.competitionLabel}
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
              ·
            </span>
            <span className="font-medium">
              {item.dateLabel} · {item.kickoff}
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold shrink-0 ${statusMeta.badgeClass}`}
          >
            <StatusIcon className="w-3.5 h-3.5 shrink-0" />
            {statusMeta.label}
          </span>
        </div>

        {/* Main Match Row */}
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center justify-between sm:justify-start gap-3 flex-1 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0 flex-1 sm:flex-initial">
                <TeamLogo logoUrl={item.homeLogo} teamName={item.homeTeam} size="md" />
                <span className="font-bold text-sm sm:text-base text-[#0F1F18] dark:text-white truncate">
                  {item.homeTeam}
                </span>
              </div>

              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-1 shrink-0">
                vs
              </span>

              <div className="flex items-center justify-end sm:justify-start gap-2.5 min-w-0 flex-1 sm:flex-initial">
                <span className="font-bold text-sm sm:text-base text-[#0F1F18] dark:text-white truncate text-right sm:text-left">
                  {item.awayTeam}
                </span>
                <TeamLogo logoUrl={item.awayLogo} teamName={item.awayTeam} size="md" />
              </div>
            </div>

            {/* Official live or final score when available */}
            {(item.matchStatusCode === 'FINISHED' || item.matchStatusCode === 'LIVE') &&
              item.actualHomeScore !== null &&
              item.actualAwayScore !== null && (
                <div className="inline-flex items-center gap-2 self-start sm:self-center px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                  <span>
                    {item.matchStatusCode === 'LIVE'
                      ? item.matchClock
                        ? `En direct (${item.matchClock})`
                        : 'En direct'
                      : 'Score final officiel'}
                  </span>
                  <span className="font-mono-data text-sm font-bold text-[#0F1F18] dark:text-white">
                    {item.actualHomeScore} - {item.actualAwayScore}
                  </span>
                </div>
              )}
          </div>

          {/* 100% VIP Protected Content Area */}
          {item.locked ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#0F1F18] text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-white">
                    Score exact verrouillé — 100 % réservé aux abonnés VIP
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {isExpiredVip
                      ? 'Votre abonnement VIP est expiré. Renouvelez votre accès pour consulter le score exact proposé et l’analyse détaillée.'
                      : 'Souscrivez un abonnement VIP actif pour débloquer le score exact proposé, le niveau de confiance et l’analyse complète.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onOpenVip}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                >
                  <Crown className="w-4 h-4" aria-hidden="true" />
                  Souscrire VIP
                </button>
                {!isAuthenticated && (
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="inline-flex items-center justify-center min-h-[44px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Connexion
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="px-3.5 py-2 rounded-xl bg-[#0F1F18] dark:bg-emerald-600 text-white flex items-center gap-2">
                    <Target className="w-4 h-4 text-emerald-400 dark:text-white shrink-0" />
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-200 dark:text-emerald-50">
                      Score exact
                    </span>
                    <span className="font-mono-data text-lg font-extrabold tracking-tight text-white">
                      {item.predictedScoreLabel}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {item.confidenceLevel && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${getConfidenceClass(
                        item.confidenceLevel
                      )}`}
                    >
                      Confiance : {item.confidenceLevel}
                      {item.confidenceScore !== null ? ` (${item.confidenceScore} %)` : ''}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    Verrouillé avant coup d’envoi
                  </span>
                </div>
              </div>

              {item.detailedAnalysis && (
                <div className="pt-2 border-t border-emerald-200/60 dark:border-emerald-900/50">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-400 mb-1">
                    Analyse détaillée
                  </p>
                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                    {item.detailedAnalysis}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Admin Controls per Card */}
          {isAdmin && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Gestion administrateur · ID {item.id}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => (isEditingThis ? setEditingId(null) : handleStartEdit(item))}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-600 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {isEditingThis ? 'Fermer l’édition' : 'Modifier'}
                  </button>

                  {!isConfirmingDelete ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setConfirmDeleteId(item.id);
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleConfirmDelete(item.id)}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                      >
                        {deletingId === item.id ? 'Suppression…' : 'Confirmer la suppression'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="inline-flex items-center min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Annuler
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {isEditingThis && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Score {item.homeTeam}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={15}
                        disabled={scoreEditDisabled}
                        value={editHomeScore}
                        onChange={(e) => setEditHomeScore(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono-data disabled:opacity-55"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Score {item.awayTeam}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={15}
                        disabled={scoreEditDisabled}
                        value={editAwayScore}
                        onChange={(e) => setEditAwayScore(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono-data disabled:opacity-55"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Niveau de confiance
                      </label>
                      <select
                        value={editConfidenceLevel}
                        onChange={(e) =>
                          setEditConfidenceLevel(e.target.value as ExactScoreConfidenceLevel)
                        }
                        className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                      >
                        {CONFIDENCE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Indice % (optionnel, 1–95)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={95}
                        placeholder="Ex. 68"
                        value={editConfidenceScore}
                        onChange={(e) => setEditConfidenceScore(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono-data"
                      />
                    </div>
                  </div>

                  {scoreEditDisabled && (
                    <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">
                      Le score exact est verrouillé après le coup d’envoi ou une fois le match réglé.
                      Seule la note d’analyse peut encore être ajustée.
                    </p>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Analyse détaillée ({editAnalysis.trim().length} / 1500)
                    </label>
                    <textarea
                      rows={3}
                      value={editAnalysis}
                      onChange={(e) => setEditAnalysis(e.target.value)}
                      className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                  </div>

                  {item.status === 'pending' && item.matchStatusCode !== 'FINISHED' && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editCancelMatch}
                        onChange={(e) => setEditCancelMatch(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-emerald-700"
                      />
                      Marquer comme Annulé (match reporté ou interrompu officiellement)
                    </label>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={() => void handleSaveEdit(item)}
                      className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold disabled:opacity-60 cursor-pointer"
                    >
                      {savingEdit ? 'Enregistrement…' : 'Enregistrer les modifications'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-2xl bg-[#0F1F18] text-white p-5 sm:p-7 border border-emerald-900/50 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold uppercase tracking-wider">
              <Crown className="w-3.5 h-3.5" aria-hidden="true" />
              100 % VIP · Scores Exacts
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              SCORES EXACTS
            </h1>
            <p className="text-sm text-slate-200 leading-relaxed">
              Sélections exclusives de scores exacts adossées uniquement aux matchs officiels à
              venir, verrouillées avant le coup d’envoi et réglées automatiquement sur les scores
              finaux confirmés.
            </p>
          </div>

          <div className="rounded-xl bg-white/5 border border-white/10 p-4 sm:min-w-[280px] space-y-3">
            {isAdmin ? (
              <>
                <div className="flex items-center gap-2 text-emerald-300 text-xs font-bold uppercase tracking-wider">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  Accès Administrateur
                </div>
                <p className="text-xs text-slate-300">
                  Accès complet aux scores exacts, analyses, gestion des publications et suivi des
                  performances.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab(subTab === 'admin' ? 'actifs' : 'admin')}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" aria-hidden="true" />
                  {subTab === 'admin' ? 'Voir la vue VIP' : 'Gérer les scores exacts'}
                </button>
              </>
            ) : canAccessVip ? (
              <>
                <div className="flex items-center gap-2 text-emerald-300 text-xs font-bold uppercase tracking-wider">
                  <Crown className="w-4 h-4" aria-hidden="true" />
                  Accès VIP Actif
                </div>
                <p className="text-xs text-slate-200">
                  Formule active :{' '}
                  <span className="font-bold text-white">
                    {feed?.activePlanName || authSession?.subscription.planName || 'Abonné VIP'}
                  </span>
                </p>
                <p className="text-xs text-slate-300">
                  Tous les scores exacts et analyses détaillées sont débloqués pour votre compte.
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-amber-300 text-xs font-bold uppercase tracking-wider">
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  {isExpiredVip ? 'Abonnement VIP expiré' : 'Accès 100 % VIP requis'}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {isAuthenticated
                    ? 'Les scores exacts proposés sont réservés aux membres VIP actifs.'
                    : 'Statut Visiteur : connectez-vous ou souscrivez un abonnement VIP pour débloquer les scores exacts.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onOpenVip}
                    className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                  >
                    <Crown className="w-4 h-4" aria-hidden="true" />
                    Devenir VIP
                  </button>
                  {!isAuthenticated && (
                    <button
                      type="button"
                      onClick={() => onOpenAuth('login')}
                      className="inline-flex items-center justify-center min-h-[44px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Connexion
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Responsible Play Disclaimer */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex items-start gap-3">
        <AlertCircle
          className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <strong className="text-[#0F1F18] dark:text-white">Transparence :</strong> le score exact
          est l’un des marchés les plus exigeants du football. Aucun score exact n’est garanti à
          100 % ; chaque sélection est publiée uniquement avant le coup d’envoi et évaluée
          automatiquement sur le score final officiel.
        </p>
      </div>

      {/* Performance KPIs */}
      <section aria-label="Suivi des performances Scores Exacts">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total publiés
            </p>
            <p className="mt-1 font-mono-data text-xl font-extrabold text-[#0F1F18] dark:text-white">
              {stats.total}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              En attente
            </p>
            <p className="mt-1 font-mono-data text-xl font-extrabold text-amber-700 dark:text-amber-400">
              {stats.pending}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Gagnés
            </p>
            <p className="mt-1 font-mono-data text-xl font-extrabold text-emerald-700 dark:text-emerald-400">
              {stats.won}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400">
              Perdus
            </p>
            <p className="mt-1 font-mono-data text-xl font-extrabold text-rose-700 dark:text-rose-400">
              {stats.lost}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Annulés
            </p>
            <p className="mt-1 font-mono-data text-xl font-extrabold text-slate-600 dark:text-slate-300">
              {stats.cancelled}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
              Réussite
            </p>
            <p className="mt-1 font-mono-data text-xl font-extrabold text-emerald-800 dark:text-emerald-300">
              {stats.winRatePct !== null ? `${stats.winRatePct} %` : '—'}
            </p>
          </div>
        </div>
      </section>

      {/* Sub-Navigation & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filtres Scores Exacts"
          className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'actifs'}
            onClick={() => setSubTab('actifs')}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
              subTab === 'actifs'
                ? 'bg-[#0F1F18] text-white dark:bg-emerald-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Target className="w-4 h-4 shrink-0" />
            En attente ({activePredictions.length})
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'historique'}
            onClick={() => setSubTab('historique')}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
              subTab === 'historique'
                ? 'bg-[#0F1F18] text-white dark:bg-emerald-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <History className="w-4 h-4 shrink-0" />
            Historique réglé ({historyPredictions.length})
          </button>

          {isAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'admin'}
              onClick={() => setSubTab('admin')}
              className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                subTab === 'admin'
                  ? 'bg-emerald-700 text-white'
                  : 'text-emerald-800 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              Gestion administrateur
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => {
            void loadFeed();
            if (isAdmin) void loadEligibleMatches();
          }}
          className="inline-flex items-center gap-2 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-600 transition-colors disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualiser
        </button>
      </div>

      {/* Global Feedback Banners */}
      {errorMessage && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-800 dark:text-rose-200 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isAdmin && adminNotice && (
        <div
          className={`rounded-xl border p-4 text-sm font-medium flex items-center gap-2.5 ${
            adminNotice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
          }`}
        >
          {adminNotice.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{adminNotice.text}</span>
        </div>
      )}

      {/* Admin Creation Panel */}
      {isAdmin && subTab === 'admin' && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold text-[#0F1F18] dark:text-white flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                Publier un pronostic de score exact (100 % VIP)
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                Sélectionnez exclusivement un match officiel à venir avant son coup d’envoi. Le
                score exact sera automatiquement verrouillé au coup d’envoi et évalué dès le score
                final officiel.
              </p>
            </div>

            {loadingEligible ? (
              <p className="text-sm text-slate-500">Chargement des matchs officiels à venir…</p>
            ) : eligibleMatches.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-4 text-sm text-slate-600 dark:text-slate-300">
                Aucun nouveau match officiel programmé disponible pour le moment (tous les matchs à
                venir sont déjà publiés ou la prochaine synchronisation football est en attente).
              </div>
            ) : (
              <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="exact-score-match"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Match officiel à venir ({eligibleMatches.length} disponibles)
                  </label>
                  <select
                    id="exact-score-match"
                    value={selectedMatchId}
                    onChange={(e) => setSelectedMatchId(e.target.value)}
                    className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium text-[#0F1F18] dark:text-white"
                  >
                    {eligibleMatches.map((m) => (
                      <option key={m.matchId} value={m.matchId}>
                        {m.dateLabel} · {m.kickoff} — {m.competitionLabel} : {m.homeTeam} vs{' '}
                        {m.awayTeam}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label
                      htmlFor="exact-score-home"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Buts domicile
                    </label>
                    <input
                      id="exact-score-home"
                      type="number"
                      min={0}
                      max={15}
                      required
                      value={homeScoreInput}
                      onChange={(e) => setHomeScoreInput(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-mono-data font-bold"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="exact-score-away"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Buts extérieur
                    </label>
                    <input
                      id="exact-score-away"
                      type="number"
                      min={0}
                      max={15}
                      required
                      value={awayScoreInput}
                      onChange={(e) => setAwayScoreInput(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-mono-data font-bold"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="exact-score-confidence-level"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Niveau de confiance
                    </label>
                    <select
                      id="exact-score-confidence-level"
                      value={confidenceLevelInput}
                      onChange={(e) =>
                        setConfidenceLevelInput(e.target.value as ExactScoreConfidenceLevel)
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold"
                    >
                      {CONFIDENCE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="exact-score-confidence-pct"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Indice % (1–95, opt.)
                    </label>
                    <input
                      id="exact-score-confidence-pct"
                      type="number"
                      min={1}
                      max={95}
                      placeholder="Ex. 68"
                      value={confidenceScoreInput}
                      onChange={(e) => setConfidenceScoreInput(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-data"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="exact-score-analysis"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Analyse détaillée ({analysisInput.trim().length} / 1500 caractères)
                  </label>
                  <textarea
                    id="exact-score-analysis"
                    rows={4}
                    required
                    minLength={10}
                    maxLength={1500}
                    placeholder="Expliquez la dynamique offensive/défensive, le contexte tactique et pourquoi ce scénario de score exact est retenu…"
                    value={analysisInput}
                    onChange={(e) => setAnalysisInput(e.target.value)}
                    className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span>Aperçu score exact :</span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#0F1F18] text-white font-mono-data font-bold">
                      {homeScoreInput || '0'} - {awayScoreInput || '0'}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingCreate}
                    className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <PlusCircle className="w-4 h-4" />
                    {submittingCreate ? 'Publication…' : 'Publier le score exact VIP'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Admin Full List for Quick Edit / Delete */}
          <div className="space-y-3">
            <h3 className="text-base font-extrabold text-[#0F1F18] dark:text-white">
              Tous les pronostics publiés ({activePredictions.length + historyPredictions.length})
            </h3>
            {activePredictions.length + historyPredictions.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-sm text-slate-500">
                Aucun pronostic de score exact publié pour le moment.
              </div>
            ) : (
              <div className="space-y-4">
                {[...activePredictions, ...historyPredictions].map(renderPredictionCard)}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Active Predictions Tab */}
      {subTab === 'actifs' && (
        <section className="space-y-4" aria-label="Pronostics de scores exacts en attente">
          {loading && !feed ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              Chargement des pronostics de scores exacts…
            </div>
          ) : activePredictions.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 mx-auto flex items-center justify-center">
                <Target className="w-6 h-6 text-emerald-700 dark:text-emerald-400" />
              </div>
              <h2 className="text-base font-bold text-[#0F1F18] dark:text-white">
                Aucun pronostic de score exact en attente actuellement
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                Les prochains scores exacts seront publiés ici avant le coup d’envoi des rencontres
                officielles sélectionnées par l’équipe BRUNO GAGNANT.
              </p>
              {!canAccessVip && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={onOpenVip}
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold transition-colors cursor-pointer"
                  >
                    <Crown className="w-4 h-4" />
                    Découvrir les offres VIP
                  </button>
                </div>
              )}
            </div>
          ) : (
            activePredictions.map(renderPredictionCard)
          )}
        </section>
      )}

      {/* Settled History Tab */}
      {subTab === 'historique' && (
        <section className="space-y-4" aria-label="Historique des scores exacts réglés">
          {loading && !feed ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              Chargement de l’historique réglé…
            </div>
          ) : historyPredictions.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 mx-auto flex items-center justify-center">
                <History className="w-6 h-6 text-slate-500" />
              </div>
              <h2 className="text-base font-bold text-[#0F1F18] dark:text-white">
                Aucun pronostic réglé dans l’historique pour le moment
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                Dès qu’un match associé à un pronostic de score exact est officiellement terminé ou
                reporté, son résultat (Gagné, Perdu ou Annulé) apparaît automatiquement ici.
              </p>
            </div>
          ) : (
            historyPredictions.map(renderPredictionCard)
          )}
        </section>
      )}
    </div>
  );
};
