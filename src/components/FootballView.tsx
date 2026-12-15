import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Check,
  ChevronRight,
  X,
  ReceiptText,
  RefreshCw,
  AlertCircle,
  Table2,
  CalendarDays,
  Lock,
  Crown,
} from 'lucide-react';
import {
  DataAvailabilityStatus,
  FootballApiStatus,
  FormResult,
  LeagueCategory,
  MatchDayFilter,
  MatchPrediction,
  PastResultDateOption,
  PredictionEvaluationStatus,
  TeamStandingSnapshot,
} from '../types';
import { fetchCompetitionStandings } from '../services/footballApi';
import { TeamLogo } from './TeamLogo';

interface FootballViewProps {
  apiStatus: FootballApiStatus | null;
  status: DataAvailabilityStatus;
  statusMessage?: string;
  dateRangeLabel: string;
  dayFilter: MatchDayFilter;
  onChangeDayFilter: (day: MatchDayFilter) => void;
  pastDateFilter?: string;
  onChangePastDateFilter?: (pastDate: string) => void;
  availablePastDates?: PastResultDateOption[];
  minPastDate?: string | null;
  maxPastDate?: string | null;
  onSyncNow: () => void;
  isManualSyncing: boolean;
  syncFeedback: string | null;
  matches: MatchPrediction[];
  trackedMatches: MatchPrediction[];
  selectedMatchIds: string[];
  onToggleMatchSelection: (matchId: string) => void;
  onClearSelection: () => void;
  userBankroll: number;
  activeMatchDetail: MatchPrediction | null;
  onOpenMatchDetail: (match: MatchPrediction | null) => void;
  onOpenVip?: () => void;
}

const DAY_OPTIONS: { id: MatchDayFilter; label: string }[] = [
  { id: 'en_direct', label: 'Matchs en direct' },
  { id: 'hier', label: 'Résultats passés' },
  { id: 'aujourd_hui', label: 'Aujourd’hui' },
  { id: 'demain', label: 'Demain' },
  { id: 'prochains_jours', label: 'Prochains jours' },
];

const LEAGUE_OPTIONS: LeagueCategory[] = [
  'Toutes',
  'Ligue 1',
  'Premier League',
  'La Liga',
  'Serie A',
  'Bundesliga',
  'Europe',
];

const STANDINGS_COMPETITIONS = [
  { slug: 'fra.1', label: 'Ligue 1' },
  { slug: 'eng.1', label: 'Premier League' },
  { slug: 'esp.1', label: 'La Liga' },
  { slug: 'ita.1', label: 'Serie A' },
  { slug: 'ger.1', label: 'Bundesliga' },
  { slug: 'uefa.champions', label: 'Ligue des Champions' },
];

const FormStrip: React.FC<{ form: FormResult[]; label: string }> = ({ form, label }) => {
  const colorMap: Record<FormResult, string> = {
    V: 'bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950',
    N: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
    D: 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200',
  };
  return (
    <div className="flex items-center gap-1" aria-label={`Forme récente de ${label}`}>
      {form.map((res, idx) => (
        <span
          key={idx}
          className={`w-5 h-5 rounded text-[10px] font-mono-data font-bold flex items-center justify-center ${colorMap[res]}`}
        >
          {res}
        </span>
      ))}
    </div>
  );
};


function evaluationLabel(evalStatus: PredictionEvaluationStatus): {
  text: string;
  className: string;
} | null {
  if (evalStatus === 'won') {
    return {
      text: 'Pronostic validé',
      className: 'text-emerald-700 dark:text-emerald-400 font-semibold',
    };
  }
  if (evalStatus === 'lost') {
    return {
      text: 'Pronostic non validé',
      className: 'text-rose-700 dark:text-rose-400 font-semibold',
    };
  }
  return null;
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return 'En cours';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'En cours';
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Europe/Paris',
  }).format(parsed);
}

export const FootballView: React.FC<FootballViewProps> = ({
  apiStatus,
  status,
  statusMessage,
  dateRangeLabel,
  dayFilter,
  onChangeDayFilter,
  pastDateFilter = 'all_recent',
  onChangePastDateFilter,
  availablePastDates = [],
  minPastDate = null,
  maxPastDate = null,
  onSyncNow,
  isManualSyncing,
  syncFeedback,
  matches,
  trackedMatches,
  selectedMatchIds,
  onToggleMatchSelection,
  onClearSelection,
  userBankroll,
  activeMatchDetail,
  onOpenMatchDetail,
  onOpenVip,
}) => {
  const [subTab, setSubTab] = useState<'matchs' | 'classements'>('matchs');
  const [leagueFilter, setLeagueFilter] = useState<LeagueCategory>('Toutes');
  const [query, setQuery] = useState('');
  const [isCouponOpen, setIsCouponOpen] = useState(false);

  // Standings state
  const [standingsSlug, setStandingsSlug] = useState<string>('fra.1');
  const [standingsRows, setStandingsRows] = useState<TeamStandingSnapshot[]>([]);
  const [standingsStatus, setStandingsStatus] = useState<DataAvailabilityStatus>('loading');

  useEffect(() => {
    if (subTab !== 'classements') return;
    const controller = new AbortController();
    setStandingsStatus('loading');
    fetchCompetitionStandings(standingsSlug, controller.signal)
      .then((res) => {
        setStandingsRows(res.standings);
        setStandingsStatus(res.status);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setStandingsRows([]);
        setStandingsStatus('unavailable');
      });
    return () => controller.abort();
  }, [subTab, standingsSlug]);

  const isLiveView = dayFilter === 'en_direct';
  const isPastResultsView = dayFilter === 'hier';
  const liveCountBadge = apiStatus?.stats.liveMatchesCount ?? 0;

  const recentTotalCount = useMemo(
    () => availablePastDates.reduce((sum, item) => sum + item.count, 0),
    [availablePastDates]
  );

  const filteredMatches = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return matches.filter((m) => {
      if (isLiveView && m.statusCode !== 'LIVE') {
        return false;
      }
      if (
        isPastResultsView &&
        (m.statusCode !== 'FINISHED' || m.homeScore === null || m.awayScore === null)
      ) {
        return false;
      }
      const matchLeague = leagueFilter === 'Toutes' || m.league === leagueFilter;
      const matchQuery =
        !normalized ||
        m.homeTeam.toLowerCase().includes(normalized) ||
        m.awayTeam.toLowerCase().includes(normalized) ||
        m.competitionLabel.toLowerCase().includes(normalized) ||
        (m.analysis.primaryPick &&
          m.analysis.primaryPick.toLowerCase().includes(normalized));
      return matchLeague && matchQuery;
    });
  }, [matches, leagueFilter, query, isLiveView, isPastResultsView]);

  const selectedMatches = trackedMatches;

  const suggestedStake = Math.max(5, Math.round(userBankroll * 0.03));

  return (
    <div className="space-y-6">
      {/* Page Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F1F18] dark:text-white">
            Football : matchs, analyses et résultats
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {dateRangeLabel ? `${dateRangeLabel} · ` : ''}
            Dernière mise à jour automatique :{' '}
            <span className="font-mono-data font-semibold">
              {formatSyncTime(apiStatus?.lastSyncAt ?? null)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onSyncNow}
            disabled={isManualSyncing || apiStatus?.syncInProgress}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold text-[#0F1F18] dark:text-slate-100 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw
              className={`w-4 h-4 ${isManualSyncing || apiStatus?.syncInProgress ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Actualiser</span>
          </button>

          {selectedMatches.length > 0 && (
            <button
              type="button"
              onClick={() => setIsCouponOpen(true)}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <ReceiptText className="w-4 h-4" aria-hidden="true" />
              <span>Ma sélection ({selectedMatches.length})</span>
            </button>
          )}
        </div>
      </div>

      {syncFeedback && (
        <p
          role="status"
          className="text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl px-4 py-2.5"
        >
          {syncFeedback}
        </p>
      )}

      {/* Mode Switch: Matchs vs Classements */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSubTab('matchs')}
          className={`inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            subTab === 'matchs'
              ? 'bg-[#0F1F18] text-white dark:bg-emerald-500 dark:text-slate-950'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <CalendarDays className="w-4 h-4" aria-hidden="true" />
          <span>Rencontres & pronostics</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('classements')}
          className={`inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            subTab === 'classements'
              ? 'bg-[#0F1F18] text-white dark:bg-emerald-500 dark:text-slate-950'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <Table2 className="w-4 h-4" aria-hidden="true" />
          <span>Classements officiels</span>
        </button>
      </div>

      {subTab === 'classements' ? (
        <section className="space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto max-w-full scrollbar-none pb-1">
            {STANDINGS_COMPETITIONS.map((c) => (
              <button
                key={c.slug}
                type="button"
                onClick={() => setStandingsSlug(c.slug)}
                className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  standingsSlug === c.slug
                    ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {standingsStatus === 'loading' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Chargement du classement officiel...
            </div>
          ) : standingsRows.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center">
              <p className="font-display text-lg font-bold text-[#0F1F18] dark:text-white">
                Données indisponibles
              </p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Aucun classement officiel disponible pour cette compétition actuellement.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/50">
                      <th className="py-3 px-4 font-semibold">#</th>
                      <th className="py-3 px-4 font-semibold">Équipe</th>
                      <th className="py-3 px-3 font-semibold text-right">J</th>
                      <th className="py-3 px-3 font-semibold text-right">V</th>
                      <th className="py-3 px-3 font-semibold text-right">N</th>
                      <th className="py-3 px-3 font-semibold text-right">D</th>
                      <th className="py-3 px-3 font-semibold text-right">BM / BE</th>
                      <th className="py-3 px-3 font-semibold text-right">Diff</th>
                      <th className="py-3 px-4 font-semibold text-right">Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {standingsRows.map((row) => (
                      <tr
                        key={`${row.competitionSlug}-${row.teamName}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-3 px-4 font-mono-data font-bold text-slate-500 dark:text-slate-400">
                          {row.rank}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#0F1F18] dark:text-white whitespace-nowrap">
                          {row.teamName}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-data text-slate-600 dark:text-slate-300">
                          {row.played}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-data text-slate-600 dark:text-slate-300">
                          {row.wins}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-data text-slate-600 dark:text-slate-300">
                          {row.draws}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-data text-slate-600 dark:text-slate-300">
                          {row.losses}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-data text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {row.goalsFor} / {row.goalsAgainst}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-data text-slate-600 dark:text-slate-300">
                          {row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-data font-extrabold text-[#0F1F18] dark:text-white">
                          {row.points}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                Source officielle : {standingsRows[0]?.sourceName} · Ces statistiques alimentent directement le moteur d’analyse automatique.
              </div>
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Filters Toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Day Segmented Control */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto max-w-full scrollbar-none">
                {DAY_OPTIONS.map((opt) => {
                  const isLiveTab = opt.id === 'en_direct';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeDayFilter(opt.id)}
                      className={`inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        dayFilter === opt.id
                          ? 'bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {isLiveTab && (
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            liveCountBadge > 0
                              ? 'bg-rose-600 animate-pulse'
                              : 'bg-slate-400 dark:bg-slate-500'
                          }`}
                        />
                      )}
                      <span>{opt.label}</span>
                      {isLiveTab && liveCountBadge > 0 && (
                        <span className="font-mono-data text-xs font-bold text-rose-700 dark:text-rose-400">
                          ({liveCountBadge})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Search Input */}
              <div className="relative w-full lg:w-72">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Rechercher une équipe..."
                  aria-label="Rechercher une équipe ou une compétition"
                  className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {/* League Filter Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto max-w-full scrollbar-none pt-1">
              {LEAGUE_OPTIONS.map((league) => (
                <button
                  key={league}
                  type="button"
                  onClick={() => setLeagueFilter(league)}
                  className={`min-h-[42px] px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    leagueFilter === league
                      ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  {league}
                </button>
              ))}
            </div>

            {/* Previous-Days Navigator — ONLY shown in "Résultats passés" */}
            {isPastResultsView && onChangePastDateFilter && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Consulter les résultats officiels des jours précédents (fuseau Europe/Paris)
                  </p>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Autre date :</span>
                    <input
                      type="date"
                      value={
                        pastDateFilter !== 'all_recent' && /^\d{4}-\d{2}-\d{2}$/.test(pastDateFilter)
                          ? pastDateFilter
                          : maxPastDate ?? ''
                      }
                      min={minPastDate ?? undefined}
                      max={maxPastDate ?? undefined}
                      aria-label="Choisir une date passée pour les résultats"
                      onChange={(e) => {
                        const chosen = e.target.value.trim();
                        if (chosen) {
                          onChangePastDateFilter(chosen);
                        }
                      }}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono-data text-[#0F1F18] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto max-w-full scrollbar-none pb-0.5">
                  <button
                    type="button"
                    onClick={() => onChangePastDateFilter('all_recent')}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      pastDateFilter === 'all_recent'
                        ? 'border-[#0F1F18] bg-[#0F1F18] text-white dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    7 derniers jours{recentTotalCount > 0 ? ` (${recentTotalCount})` : ''}
                  </button>

                  {availablePastDates.map((d) => {
                    const isSelectedDay = pastDateFilter === d.isoDate;
                    return (
                      <button
                        key={d.isoDate}
                        type="button"
                        onClick={() => onChangePastDateFilter(d.isoDate)}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isSelectedDay
                            ? 'border-[#0F1F18] bg-[#0F1F18] text-white dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                        }`}
                      >
                        {d.shortLabel}
                        <span className="ml-1.5 font-mono-data opacity-75">({d.count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Matches List / Availability States */}
          {status === 'loading' || (apiStatus?.syncInProgress && matches.length === 0) ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
              <p className="font-display text-lg font-bold text-[#0F1F18] dark:text-white">
                {isLiveView
                  ? 'Vérification des matchs en direct...'
                  : isPastResultsView
                  ? 'Chargement des résultats officiels terminés...'
                  : 'Collecte et analyse automatique en cours...'}
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {isLiveView
                  ? 'Actualisation des scores et statuts officiels en temps réel depuis la source sportive.'
                  : isPastResultsView
                  ? 'Récupération des scores finaux réels depuis la source sportive configurée.'
                  : 'Récupération des rencontres, classements et résultats depuis les sources gratuites.'}
              </p>
            </div>
          ) : status === 'unavailable' || status === 'error' ? (
            <div
              role="status"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-10 space-y-4"
            >
              <div className="flex items-start gap-3">
                <AlertCircle
                  className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <h2 className="font-display text-xl font-extrabold text-[#0F1F18] dark:text-white">
                    {isLiveView
                      ? 'Matchs en direct indisponibles'
                      : isPastResultsView
                      ? 'Résultats passés indisponibles'
                      : 'Données indisponibles'}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                    {statusMessage ||
                      (isLiveView
                        ? 'Impossible de joindre la source sportive en direct pour le moment. Aucun match, score ou chronomètre fictif n’est affiché.'
                        : isPastResultsView
                        ? 'Impossible de récupérer les résultats officiels pour cette période. Aucun match ni score fictif n’est affiché.'
                        : 'Aucune source sportive n’a pu être contactée pour le moment. Aucune rencontre fictive n’est générée.')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={onSyncNow}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {isLiveView || isPastResultsView ? 'Réessayer' : 'Relancer la synchronisation'}
                  </span>
                </button>
                {isPastResultsView && onChangePastDateFilter && pastDateFilter !== 'all_recent' && (
                  <button
                    type="button"
                    onClick={() => onChangePastDateFilter('all_recent')}
                    className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-slate-100 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <span>Voir les 7 derniers jours</span>
                  </button>
                )}
              </div>
            </div>
          ) : filteredMatches.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
              <p className="font-display text-lg font-bold text-[#0F1F18] dark:text-white">
                {isLiveView
                  ? 'Aucun match en direct actuellement'
                  : isPastResultsView
                  ? 'Aucun résultat officiel terminé sur cette période'
                  : 'Aucune rencontre programmée pour ces critères'}
              </p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {isLiveView
                  ? leagueFilter !== 'Toutes' || query.trim() !== ''
                    ? 'Aucune rencontre en cours ne correspond au championnat ou à la recherche sélectionnée.'
                    : 'Les rencontres apparaissent automatiquement ici dès le coup d’envoi officiel (actualisation toutes les 60 s).'
                  : isPastResultsView
                  ? 'Aucune rencontre officiellement terminée n’a été enregistrée pour cette date ou ce championnat. Sélectionnez une autre journée précédente.'
                  : 'Essayez une autre journée (Demain, Prochains jours ou Résultats passés) ou réinitialisez les filtres.'}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                {isLiveView && leagueFilter === 'Toutes' && query.trim() === '' && (
                  <button
                    type="button"
                    onClick={() => onChangeDayFilter('aujourd_hui')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F1F18] dark:bg-emerald-500 text-white dark:text-slate-950 text-sm font-semibold hover:opacity-90 cursor-pointer"
                  >
                    Voir les matchs d’aujourd’hui
                  </button>
                )}
                {isPastResultsView && onChangePastDateFilter && pastDateFilter !== 'all_recent' && (
                  <button
                    type="button"
                    onClick={() => onChangePastDateFilter('all_recent')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F1F18] dark:bg-emerald-500 text-white dark:text-slate-950 text-sm font-semibold hover:opacity-90 cursor-pointer"
                  >
                    Voir les 7 derniers jours
                  </button>
                )}
                {(leagueFilter !== 'Toutes' || query.trim() !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setLeagueFilter('Toutes');
                      setQuery('');
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 cursor-pointer"
                  >
                    Afficher tous les championnats
                  </button>
                )}
              </div>
            </div>
          ) : isLiveView ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full bg-rose-600 animate-pulse"
                  />
                  <span>
                    <strong className="font-mono-data text-[#0F1F18] dark:text-white">
                      {filteredMatches.length}
                    </strong>{' '}
                    {filteredMatches.length > 1 ? 'matchs en direct' : 'match en direct'}
                  </span>
                </span>
                <span>Scores et chronomètres officiels · Actualisation automatique toutes les 60 s</span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {filteredMatches.map((match) => {
                  const isSelected = selectedMatchIds.includes(match.id);
                  const hasScore = match.homeScore !== null && match.awayScore !== null;
                  const isPause =
                    match.matchStatus === 'Mi-temps' ||
                    match.matchStatus.startsWith('Pause');

                  return (
                    <article
                      key={match.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col justify-between"
                    >
                      <div>
                        {/* Competition, Kickoff & Official Live Status + Real Clock */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="min-w-0 truncate">
                            <strong className="font-semibold text-[#0F1F18] dark:text-slate-200">
                              {match.competitionLabel}
                            </strong>{' '}
                            · Coup d’envoi{' '}
                            <span className="font-mono-data">{match.kickoff}</span>
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold shrink-0 ${
                              isPause
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`w-2 h-2 rounded-full ${
                                isPause ? 'bg-amber-500' : 'bg-rose-600 animate-pulse'
                              }`}
                            />
                            <span>{match.matchStatus}</span>
                            {match.clock && (
                              <span className="font-mono-data font-extrabold text-[#0F1F18] dark:text-white">
                                · {match.clock}
                              </span>
                            )}
                          </span>
                        </div>

                        {/* Live Official Scoreboard with Real Team Logos */}
                        <div className="mt-4 py-4 border-y border-slate-100 dark:border-slate-800 grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
                          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                            <TeamLogo logoUrl={match.homeLogo} teamName={match.homeTeam} />
                            <p
                              className="font-display text-sm sm:text-base font-extrabold text-[#0F1F18] dark:text-white leading-snug truncate"
                              title={match.homeTeam}
                            >
                              {match.homeTeam}
                            </p>
                          </div>

                          <div
                            className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 flex items-center gap-1.5 sm:gap-2 font-mono-data text-lg sm:text-2xl font-extrabold text-[#0F1F18] dark:text-white shrink-0"
                            aria-label={
                              hasScore
                                ? `Score en direct ${match.homeTeam} ${match.homeScore} à ${match.awayScore} ${match.awayTeam}`
                                : `Score en direct indisponible pour ${match.homeTeam} contre ${match.awayTeam}`
                            }
                          >
                            {hasScore ? (
                              <>
                                <span>{match.homeScore}</span>
                                <span className="text-slate-400 dark:text-slate-500 text-sm sm:text-base">-</span>
                                <span>{match.awayScore}</span>
                              </>
                            ) : (
                              <span className="text-slate-500 dark:text-slate-400 text-base">—</span>
                            )}
                          </div>

                          <div className="flex items-center justify-end gap-2 sm:gap-2.5 min-w-0">
                            <p
                              className="font-display text-sm sm:text-base font-extrabold text-[#0F1F18] dark:text-white leading-snug text-right truncate"
                              title={match.awayTeam}
                            >
                              {match.awayTeam}
                            </p>
                            <TeamLogo logoUrl={match.awayLogo} teamName={match.awayTeam} />
                          </div>
                        </div>

                        {/* Pre-match prediction summary if unlocked and available */}
                        {match.analysis.vipLocked ? (
                          <div className="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                              <Lock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                              <span>Sélection VIP verrouillée</span>
                            </span>
                            {onOpenVip && (
                              <button
                                type="button"
                                onClick={onOpenVip}
                                className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                              >
                                Voir le VIP
                              </button>
                            )}
                          </div>
                        ) : (
                          match.analysis.sufficientData &&
                          match.analysis.primaryPick && (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-slate-600 dark:text-slate-300">
                                Pronostic figé :{' '}
                                <strong className="text-[#0F1F18] dark:text-white">
                                  {match.analysis.primaryPick}
                                </strong>
                              </span>
                              {match.analysis.confidenceScore !== null && (
                                <span className="font-mono-data font-bold text-emerald-700 dark:text-emerald-400">
                                  {match.analysis.confidenceScore} %
                                </span>
                              )}
                            </div>
                          )
                        )}

                        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                          Source{match.sources.length > 1 ? 's' : ''} : {match.sources.join(' · ')}
                          {match.stadium ? ` · ${match.stadium}` : ''}
                        </p>
                      </div>

                      {/* Action Row */}
                      <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenMatchDetail(match)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <span>Détails du match</span>
                          <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleMatchSelection(match.id)}
                          className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                              : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-slate-100 hover:bg-emerald-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {isSelected ? (
                            <>
                              <Check className="w-4 h-4" aria-hidden="true" />
                              <span>Suivi</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-4 h-4" aria-hidden="true" />
                              <span>Suivre</span>
                            </>
                          )}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : isPastResultsView ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                <span>
                  <strong className="font-mono-data text-[#0F1F18] dark:text-white">
                    {filteredMatches.length}
                  </strong>{' '}
                  {filteredMatches.length > 1
                    ? 'rencontres officiellement terminées'
                    : 'rencontre officiellement terminée'}
                </span>
                <span>Scores finaux officiels · Heure Europe/Paris</span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {filteredMatches.map((match) => {
                  const isSelected = selectedMatchIds.includes(match.id);
                  const evalInfo = evaluationLabel(match.analysis.overallEvaluation);
                  const homeWon =
                    match.homeScore !== null &&
                    match.awayScore !== null &&
                    match.homeScore > match.awayScore;
                  const awayWon =
                    match.homeScore !== null &&
                    match.awayScore !== null &&
                    match.awayScore > match.homeScore;

                  return (
                    <article
                      key={match.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col justify-between"
                    >
                      <div>
                        {/* Competition, Date & Official Finished Status */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="min-w-0 truncate">
                            <strong className="font-semibold text-[#0F1F18] dark:text-slate-200">
                              {match.competitionLabel}
                            </strong>{' '}
                            · {match.dateLabel} ·{' '}
                            <span className="font-mono-data">{match.kickoff}</span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-400 shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                            <span>Terminé</span>
                          </span>
                        </div>

                        {/* Official Scoreboard with Real Team Logos */}
                        <div className="mt-4 py-4 border-y border-slate-100 dark:border-slate-800 grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
                          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                            <TeamLogo logoUrl={match.homeLogo} teamName={match.homeTeam} />
                            <p
                              className={`font-display text-sm sm:text-base leading-snug truncate ${
                                homeWon
                                  ? 'font-extrabold text-[#0F1F18] dark:text-white'
                                  : 'font-semibold text-slate-700 dark:text-slate-300'
                              }`}
                              title={match.homeTeam}
                            >
                              {match.homeTeam}
                            </p>
                          </div>

                          <div
                            className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 flex items-center gap-1.5 sm:gap-2 font-mono-data text-lg sm:text-2xl font-extrabold text-[#0F1F18] dark:text-white shrink-0"
                            aria-label={`Score final ${match.homeTeam} ${match.homeScore} à ${match.awayScore} ${match.awayTeam}`}
                          >
                            <span className={homeWon ? 'text-emerald-700 dark:text-emerald-400' : ''}>
                              {match.homeScore}
                            </span>
                            <span className="text-slate-400 dark:text-slate-500 text-sm sm:text-base">-</span>
                            <span className={awayWon ? 'text-emerald-700 dark:text-emerald-400' : ''}>
                              {match.awayScore}
                            </span>
                          </div>

                          <div className="flex items-center justify-end gap-2 sm:gap-2.5 min-w-0">
                            <p
                              className={`font-display text-sm sm:text-base leading-snug text-right truncate ${
                                awayWon
                                  ? 'font-extrabold text-[#0F1F18] dark:text-white'
                                  : 'font-semibold text-slate-700 dark:text-slate-300'
                              }`}
                              title={match.awayTeam}
                            >
                              {match.awayTeam}
                            </p>
                            <TeamLogo logoUrl={match.awayLogo} teamName={match.awayTeam} />
                          </div>
                        </div>

                        {/* Optional verified prediction summary (respecting VIP lock untouched) */}
                        {!match.analysis.vipLocked &&
                          match.analysis.sufficientData &&
                          match.analysis.primaryPick && (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-slate-600 dark:text-slate-300">
                                Pronostic :{' '}
                                <strong className="text-[#0F1F18] dark:text-white">
                                  {match.analysis.primaryPick}
                                </strong>
                              </span>
                              {evalInfo && <span className={evalInfo.className}>{evalInfo.text}</span>}
                            </div>
                          )}

                        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                          Source{match.sources.length > 1 ? 's' : ''} : {match.sources.join(' · ')}
                          {match.stadium ? ` · ${match.stadium}` : ''}
                        </p>
                      </div>

                      {/* Action Row */}
                      <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenMatchDetail(match)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <span>Détails du match</span>
                          <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleMatchSelection(match.id)}
                          className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                              : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-slate-100 hover:bg-emerald-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {isSelected ? (
                            <>
                              <Check className="w-4 h-4" aria-hidden="true" />
                              <span>Suivi</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-4 h-4" aria-hidden="true" />
                              <span>Suivre</span>
                            </>
                          )}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {filteredMatches.map((match) => {
                const isSelected = selectedMatchIds.includes(match.id);
                const hasScore = match.homeScore !== null && match.awayScore !== null;
                const evalInfo = evaluationLabel(match.analysis.overallEvaluation);

                return (
                  <article
                    key={match.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col justify-between"
                  >
                    <div>
                      {/* Clean unboxed metadata row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="min-w-0 truncate">
                          {match.competitionLabel} · {match.dateLabel} ·{' '}
                          <span className="font-mono-data font-semibold text-[#0F1F18] dark:text-slate-200">
                            {match.kickoff}
                          </span>
                        </span>
                        <span
                          className={`font-semibold shrink-0 ${
                            match.statusCode === 'LIVE'
                              ? 'text-amber-700 dark:text-amber-400'
                              : match.statusCode === 'FINISHED'
                              ? 'text-slate-700 dark:text-slate-200'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {match.matchStatus}
                        </span>
                      </div>

                      {/* Teams with Real Logos, Scores, Rankings & Recent Form */}
                      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                        <div className="min-w-0">
                          <div className="flex items-center justify-between sm:justify-start gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <TeamLogo logoUrl={match.homeLogo} teamName={match.homeTeam} />
                              <p
                                className="font-display text-base sm:text-lg font-bold text-[#0F1F18] dark:text-white truncate"
                                title={match.homeTeam}
                              >
                                {match.homeTeam}
                              </p>
                            </div>
                            {hasScore && (
                              <span className="font-mono-data text-xl font-extrabold text-[#0F1F18] dark:text-white shrink-0">
                                {match.homeScore}
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            {match.analysis.homeStats && (
                              <span className="font-mono-data">
                                {match.analysis.homeStats.rank}e · {match.analysis.homeStats.points} pts
                              </span>
                            )}
                            {match.homeForm && (
                              <FormStrip form={match.homeForm} label={match.homeTeam} />
                            )}
                          </div>
                        </div>

                        <div className="min-w-0 sm:text-right">
                          <div className="flex items-center justify-between sm:justify-end gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0 sm:flex-row-reverse">
                              <TeamLogo logoUrl={match.awayLogo} teamName={match.awayTeam} />
                              <p
                                className="font-display text-base sm:text-lg font-bold text-[#0F1F18] dark:text-white truncate"
                                title={match.awayTeam}
                              >
                                {match.awayTeam}
                              </p>
                            </div>
                            {hasScore && (
                              <span className="font-mono-data text-xl font-extrabold text-[#0F1F18] dark:text-white shrink-0 sm:order-first">
                                {match.awayScore}
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center sm:justify-end gap-2 text-xs text-slate-500 dark:text-slate-400">
                            {match.awayForm && (
                              <FormStrip form={match.awayForm} label={match.awayTeam} />
                            )}
                            {match.analysis.awayStats && (
                              <span className="font-mono-data">
                                {match.analysis.awayStats.rank}e · {match.analysis.awayStats.points} pts
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Automated Prediction, Locked VIP Preview, or Explicit Unavailable State */}
                      {match.analysis.vipLocked ? (
                        <div className="mt-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <Lock
                              className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <div>
                              <p className="text-xs font-bold text-[#0F1F18] dark:text-white">
                                {match.analysis.requiredPlan === 'vip3'
                                  ? 'Sélection Haute Confiance · VIP 3 / VIP 4'
                                  : 'Sélection VIP verrouillée · Dès VIP 1'}
                              </p>
                              <p className="text-xs text-slate-600 dark:text-slate-300">
                                {match.analysis.requiredPlan === 'vip3'
                                  ? 'Réservée aux abonnés VIP 3, VIP 4 et administrateurs.'
                                  : 'Réservée aux abonnés VIP actifs (dès VIP 1) et administrateurs.'}
                              </p>
                            </div>
                          </div>
                          {onOpenVip && (
                            <button
                              type="button"
                              onClick={onOpenVip}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0F1F18] hover:bg-emerald-900 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Voir le VIP</span>
                            </button>
                          )}
                        </div>
                      ) : match.analysis.sufficientData && match.analysis.primaryPick ? (
                        <div className="mt-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-4">
                            <div>
                              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                {match.analysis.isVipSelection
                                  ? `Sélection VIP · ${match.analysis.primaryMarket}`
                                  : `Pronostic automatique · ${match.analysis.primaryMarket}`}
                              </p>
                              <p className="mt-0.5 text-base font-bold text-emerald-800 dark:text-emerald-400">
                                {match.analysis.primaryPick}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Confiance {match.analysis.confidenceLevel?.toLowerCase()}
                              </p>
                              <p className="font-mono-data text-lg font-extrabold text-[#0F1F18] dark:text-white">
                                {match.analysis.confidenceScore} %
                              </p>
                            </div>
                          </div>

                          {/* Probability breakdown 1 / N / 2 */}
                          {match.analysis.homeWinProb !== null &&
                            match.analysis.drawProb !== null &&
                            match.analysis.awayWinProb !== null && (
                              <p className="text-xs text-slate-600 dark:text-slate-300 font-mono-data">
                                Probabilités 1N2 : Dom. {match.analysis.homeWinProb}% · Nul{' '}
                                {match.analysis.drawProb}% · Ext. {match.analysis.awayWinProb}%
                              </p>
                            )}

                          {evalInfo && <p className={`text-xs ${evalInfo.className}`}>{evalInfo.text}</p>}
                        </div>
                      ) : (
                        <div className="mt-4">
                          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                            Pronostic : Données indisponibles
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            {match.analysis.insufficiencyReason ??
                              'Statistiques officielles insuffisantes pour établir un pronostic.'}
                          </p>
                        </div>
                      )}

                      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                        Source{match.sources.length > 1 ? 's' : ''} : {match.sources.join(' · ')}
                        {match.stadium ? ` · ${match.stadium}` : ''}
                      </p>
                    </div>

                    {/* Action Row */}
                    <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenMatchDetail(match)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>Voir l’analyse complète</span>
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleMatchSelection(match.id)}
                        className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                            : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F1F18] dark:text-slate-100 hover:bg-emerald-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isSelected ? (
                          <>
                            <Check className="w-4 h-4" aria-hidden="true" />
                            <span>Suivi</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-4 h-4" aria-hidden="true" />
                            <span>Suivre</span>
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Detailed Match Analysis Modal */}
      {activeMatchDetail && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="match-detail-title"
          onClick={() => onOpenMatchDetail(null)}
        >
          <div
            className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {activeMatchDetail.competitionLabel} · {activeMatchDetail.dateLabel} ·{' '}
                  {activeMatchDetail.kickoff} · {activeMatchDetail.matchStatus}
                  {activeMatchDetail.statusCode === 'LIVE' && activeMatchDetail.clock
                    ? ` (${activeMatchDetail.clock})`
                    : ''}
                </p>
                <h2
                  id="match-detail-title"
                  className="mt-1.5 font-display text-lg sm:text-2xl font-extrabold text-[#0F1F18] dark:text-white flex flex-wrap items-center gap-2"
                >
                  <TeamLogo
                    logoUrl={activeMatchDetail.homeLogo}
                    teamName={activeMatchDetail.homeTeam}
                    size="sm"
                  />
                  <span>{activeMatchDetail.homeTeam}</span>
                  <span className="font-mono-data text-emerald-700 dark:text-emerald-400">
                    {activeMatchDetail.homeScore !== null && activeMatchDetail.awayScore !== null
                      ? `${activeMatchDetail.homeScore} — ${activeMatchDetail.awayScore}`
                      : '—'}
                  </span>
                  <span>{activeMatchDetail.awayTeam}</span>
                  <TeamLogo
                    logoUrl={activeMatchDetail.awayLogo}
                    teamName={activeMatchDetail.awayTeam}
                    size="sm"
                  />
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {activeMatchDetail.stadium ?? 'Stade non communiqué'} · Sources :{' '}
                  {activeMatchDetail.sources.join(', ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenMatchDetail(null)}
                aria-label="Fermer l'analyse"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {activeMatchDetail.analysis.vipLocked ? (
              <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3">
                <p className="font-display text-base font-bold text-[#0F1F18] dark:text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                  <span>
                    {activeMatchDetail.analysis.requiredPlan === 'vip3'
                      ? 'Sélection Haute Confiance · Réservée VIP 3 / VIP 4'
                      : 'Sélection VIP verrouillée · Accessible dès VIP 1'}
                  </span>
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeMatchDetail.analysis.requiredPlan === 'vip3'
                    ? 'Ce match fait partie des sélections VIP haute confiance (≥ 86 %). Activez une formule VIP 3 (5 000 FCFA) ou VIP 4 (30 000 FCFA), ou connectez-vous en tant qu’administrateur, pour débloquer les 4 marchés et l’analyse détaillée.'
                    : 'Ce match fait partie des sélections VIP. Activez un abonnement dès VIP 1 (1N2 & Double chance), VIP 2 (4 marchés complets), VIP 3 ou VIP 4 (avec xG), ou connectez-vous en tant qu’administrateur.'}
                </p>
                {onOpenVip && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenMatchDetail(null);
                      onOpenVip();
                    }}
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                  >
                    <Crown className="w-4 h-4" aria-hidden="true" />
                    <span>Accéder à l’espace VIP</span>
                  </button>
                )}
              </div>
            ) : activeMatchDetail.analysis.sufficientData && activeMatchDetail.analysis.primaryPick ? (
              <>
                {/* Primary Recommendation & Confidence */}
                <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                      {activeMatchDetail.analysis.isVipSelection
                        ? `Sélection VIP (${activeMatchDetail.analysis.primaryMarket})`
                        : `Pronostic principal (${activeMatchDetail.analysis.primaryMarket})`}
                      {activeMatchDetail.analysis.lockedBeforeKickoff
                        ? ' · Figé avant le coup d’envoi'
                        : ''}
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#0F1F18] dark:text-white">
                      {activeMatchDetail.analysis.primaryPick}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs text-emerald-800 dark:text-emerald-300">
                      Confiance {activeMatchDetail.analysis.confidenceLevel?.toLowerCase()}
                    </p>
                    <p className="font-mono-data text-2xl font-extrabold text-emerald-800 dark:text-emerald-300">
                      {activeMatchDetail.analysis.confidenceScore} %
                    </p>
                  </div>
                </div>

                {/* All 4 Markets Breakdown */}
                <div>
                  <h3 className="font-display text-base font-bold text-[#0F1F18] dark:text-white">
                    Tous les marchés analysés
                  </h3>
                  <div className="mt-2.5 divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {activeMatchDetail.analysis.markets.map((mkt) => {
                      const ev = evaluationLabel(mkt.evaluation);
                      return (
                        <div
                          key={mkt.market}
                          className="px-4 py-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-900"
                        >
                          <div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {mkt.market}
                            </p>
                            <p className="text-sm font-bold text-[#0F1F18] dark:text-white">
                              {mkt.selection}
                            </p>
                            {ev && <p className={`text-xs mt-0.5 ${ev.className}`}>{ev.text}</p>}
                          </div>
                          <span className="font-mono-data text-sm font-extrabold text-emerald-700 dark:text-emerald-400 shrink-0">
                            {mkt.probability} %
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Factual Statistical Analysis */}
                <div>
                  <h3 className="font-display text-base font-bold text-[#0F1F18] dark:text-white">
                    Analyse basée sur les statistiques officielles
                  </h3>
                  <ul className="mt-2.5 space-y-2.5">
                    {activeMatchDetail.analysis.tacticalAnalysis.map((point, idx) => (
                      <li
                        key={idx}
                        className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed flex gap-2.5"
                      >
                        <span className="font-mono-data text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                          0{idx + 1}.
                        </span>
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            ) : (
              <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
                <p className="font-display text-base font-bold text-[#0F1F18] dark:text-white">
                  Pronostic : Données indisponibles
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeMatchDetail.analysis.insufficiencyReason ??
                    'Les statistiques officielles disponibles ne suffisent pas pour calculer un pronostic fiable.'}
                </p>
              </div>
            )}

            <div className="pt-2 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onToggleMatchSelection(activeMatchDetail.id)}
                className="flex-1 min-h-[46px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {selectedMatchIds.includes(activeMatchDetail.id)
                  ? 'Retirer de ma sélection'
                  : 'Ajouter à ma sélection'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Personal Selection Sheet */}
      {isCouponOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="coupon-title"
          onClick={() => setIsCouponOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl max-h-[85vh] overflow-y-auto p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

            <div className="flex items-center justify-between gap-4">
              <div>
                <h2
                  id="coupon-title"
                  className="font-display text-xl font-extrabold text-[#0F1F18] dark:text-white"
                >
                  Ma sélection ({selectedMatches.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Budget de référence : <span className="font-mono-data">{userBankroll} €</span> ·
                  Mise prudente conseillée (3 %) :{' '}
                  <span className="font-mono-data">{suggestedStake} €</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCouponOpen(false)}
                aria-label="Fermer ma sélection"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {selectedMatches.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <div className="flex items-center -space-x-1 shrink-0">
                      <TeamLogo logoUrl={item.homeLogo} teamName={item.homeTeam} size="xs" />
                      <TeamLogo logoUrl={item.awayLogo} teamName={item.awayTeam} size="xs" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F1F18] dark:text-white truncate">
                        {item.homeTeam} — {item.awayTeam}
                      </p>
                      <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium truncate">
                        {item.analysis.primaryPick ?? 'Données indisponibles'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleMatchSelection(item.id)}
                    aria-label={`Retirer ${item.homeTeam} - ${item.awayTeam}`}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  onClearSelection();
                  setIsCouponOpen(false);
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Vider
              </button>
              <button
                type="button"
                onClick={() => setIsCouponOpen(false)}
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
