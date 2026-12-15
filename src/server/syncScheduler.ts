import type {
  FootballApiStatus,
  FootballMatchesResponse,
  FootballNewsResponse,
  FootballStandingsResponse,
  MatchDayFilter,
  MatchPrediction,
  PastResultDateOption,
  SourceHealthItem,
} from '../types.ts';
import {
  checkpointDatabaseWal,
  getAllMatchesForAnalysisWindow,
  getAutomationStats,
  getLatestSyncRun,
  getPastFinishedDateSummary,
  getStandingsByCompetition,
  hasActiveLiveOrKickoffWindowMatches,
  queryFinishedMatchesByDateRange,
  queryLatestNews,
  queryLiveMatches,
  queryMatchesByDateRange,
  queryMatchesByIds,
  recordSyncRun,
  upsertMatch,
  upsertNewsArticles,
  upsertStanding,
} from './database.ts';
import {
  addDaysToParisDate,
  formatFrenchDateLabel,
  formatFrenchShortDateLabel,
  getParisIsoDate,
  isValidIsoDate,
  mapCompetitionLabelFrench,
} from './normalize.ts';
import { analyzeAndPersistMatch } from './predictionEngine.ts';
import { settleExactScorePredictions } from './exactScoresService.ts';
import {
  fetchFreeFrenchSportsNews,
  fetchFromEspn,
  fetchFromFootballDataOrg,
  fetchFromOpenLigaDb,
  fetchFromTheSportsDb,
  type SourceFetchResult,
} from './sources.ts';
import { expireOutdatedSubscriptions } from './vipDatabase.ts';

const FULL_SYNC_INTERVAL_MS = 2 * 60 * 60 * 1000; // Every 2 hours (12 times/day)
const LIVE_SYNC_INTERVAL_MS = 20 * 60 * 1000; // Every 20 minutes baseline sync
const LIVE_WATCH_INTERVAL_MS = 90 * 1000; // Every 90s ONLY while matches are LIVE or in kickoff window
const LIVE_REFRESH_COOLDOWN_MS = 45 * 1000; // 45s minimum between upstream live refreshes (protects free sources)
const LIVE_UI_POLL_SECONDS = 60;
const MANUAL_SYNC_COOLDOWN_MS = 60 * 1000; // 60s cooldown on manual trigger to protect free quotas

let isSyncing = false;
let lastSyncAt: string | null = null;
let nextSyncAt: string | null = null;
let lastManualSyncMs = 0;
let lastNewMatchesCount = 0;
let lastNewsSources: string[] = [];
let schedulerStarted = false;

interface LiveRefreshOutcome {
  ok: boolean;
  refreshedAt: string | null;
  error: string | null;
  sourcesOk: string[];
}

let lastLiveRefreshMs = 0;
let lastLiveRefreshOutcome: LiveRefreshOutcome = {
  ok: true,
  refreshedAt: null,
  error: null,
  sourcesOk: [],
};
let inFlightLiveRefresh: Promise<LiveRefreshOutcome> | null = null;

let lastSourceHealth: SourceHealthItem[] = [
  {
    id: 'espn',
    name: 'ESPN Soccer',
    freeTier: 'Gratuit · Sans clé',
    configured: true,
    status: 'ok',
    lastMatchesCount: 0,
    lastError: null,
  },
  {
    id: 'openligadb',
    name: 'OpenLigaDB',
    freeTier: 'Open-source · Sans clé',
    configured: true,
    status: 'ok',
    lastMatchesCount: 0,
    lastError: null,
  },
  {
    id: 'thesportsdb',
    name: 'TheSportsDB',
    freeTier: 'Gratuit v1 · Clé publique',
    configured: true,
    status: 'ok',
    lastMatchesCount: 0,
    lastError: null,
  },
  {
    id: 'football-data',
    name: 'Football-Data.org (v4)',
    freeTier: 'Gratuit sans CB (jeton optionnel)',
    configured: Boolean(process.env.FOOTBALL_DATA_API_KEY?.trim()),
    status: process.env.FOOTBALL_DATA_API_KEY?.trim() ? 'ok' : 'unconfigured',
    lastMatchesCount: 0,
    lastError: null,
  },
];

const PAST_DAYS_AUTO_WINDOW = 7;
const PAST_DAYS_MAX_LOOKBACK = 30;
const PAST_DATE_CACHE_TTL_MS = 15 * 60 * 1000;
const PAST_DATE_CACHE_MAX_ENTRIES = 60;

interface PastDateFetchCacheEntry {
  fetchedAt: number;
  ok: boolean;
  error: string | null;
}

const pastDateFetchCache = new Map<string, PastDateFetchCacheEntry>();
const inFlightPastDateFetches = new Map<string, Promise<PastDateFetchCacheEntry>>();

function buildSyncDateWindow(runType: 'full' | 'live' | 'manual'): string[] {
  if (runType === 'live') {
    // Yesterday + today + tomorrow for rapid live score & post-match result updates
    return [addDaysToParisDate(-1), getParisIsoDate(), addDaysToParisDate(1)];
  }
  // Full discovery window: last 7 days (past results) + today + J+1..J+4
  const pastDates: string[] = [];
  for (let offset = -PAST_DAYS_AUTO_WINDOW; offset <= -1; offset += 1) {
    pastDates.push(addDaysToParisDate(offset));
  }
  return [
    ...pastDates,
    getParisIsoDate(),
    addDaysToParisDate(1),
    addDaysToParisDate(2),
    addDaysToParisDate(3),
    addDaysToParisDate(4),
  ];
}

export async function runAutonomousSync(
  runType: 'full' | 'live' | 'manual'
): Promise<{ skipped: boolean; message: string; matchesSynced: number; newMatches: number }> {
  if (isSyncing) {
    return {
      skipped: true,
      message: 'Synchronisation déjà en cours.',
      matchesSynced: 0,
      newMatches: 0,
    };
  }

  if (runType === 'manual' && Date.now() - lastManualSyncMs < MANUAL_SYNC_COOLDOWN_MS) {
    return {
      skipped: true,
      message: 'Actualisation récente déjà effectuée. Patientez quelques secondes.',
      matchesSynced: 0,
      newMatches: 0,
    };
  }

  isSyncing = true;
  if (runType === 'manual') lastManualSyncMs = Date.now();

  const startedAt = new Date().toISOString();
  const includeStandings = runType !== 'live';
  const parisDates = buildSyncDateWindow(runType);
  const parisDatesSet = new Set(parisDates);
  const dateFrom = parisDates[0];
  const dateTo = parisDates[parisDates.length - 1];

  try {
    const includeTheSportsDb = runType !== 'live';
    const sourcePromises: Promise<SourceFetchResult>[] = [
      fetchFromEspn(parisDates, includeStandings),
      fetchFromOpenLigaDb(parisDatesSet, includeStandings),
      includeTheSportsDb
        ? fetchFromTheSportsDb(parisDatesSet)
        : Promise.resolve({
            sourceId: 'thesportsdb',
            sourceName: 'TheSportsDB',
            freeTier: 'Gratuit v1 · Clé publique',
            configured: true,
            ok: true,
            matches: [],
            standings: [],
            error: null,
          }),
      fetchFromFootballDataOrg(dateFrom, dateTo, includeStandings),
    ];

    const [sourceResults, newsResult] = await Promise.all([
      Promise.all(sourcePromises),
      runType !== 'live'
        ? fetchFreeFrenchSportsNews()
        : Promise.resolve({ articles: [], sourcesOk: lastNewsSources }),
    ]);

    const prevHealthById = new Map(lastSourceHealth.map((item) => [item.id, item]));

    // Update source health status (preserve previous TheSportsDB snapshot on lightweight live ticks)
    lastSourceHealth = sourceResults.map((res) => {
      if (res.sourceId === 'thesportsdb' && !includeTheSportsDb) {
        const previous = prevHealthById.get('thesportsdb');
        if (previous) return previous;
      }
      return {
        id: res.sourceId,
        name: res.sourceName,
        freeTier: res.freeTier,
        configured: res.configured,
        status: !res.configured ? 'unconfigured' : res.ok ? 'ok' : 'degraded',
        lastMatchesCount: res.matches.length,
        lastError: res.error,
      };
    });

    // 1. Persist standings first so prediction engine has fresh season statistics
    for (const res of sourceResults) {
      for (const st of res.standings) {
        upsertStanding(st);
      }
    }

    // 2. Persist & deduplicate matches across all sources
    let matchesSynced = 0;
    let newMatchesDetected = 0;
    for (const res of sourceResults) {
      for (const match of res.matches) {
        const { isNew } = upsertMatch(match);
        matchesSynced += 1;
        if (isNew) newMatchesDetected += 1;
      }
    }

    // 3. Persist real French sports news articles
    if (newsResult.articles.length > 0) {
      upsertNewsArticles(newsResult.articles);
      lastNewsSources = newsResult.sourcesOk;
    }

    // 4. Run autonomous analysis & post-match verification for all matches in the window
    const storedWindowMatches = getAllMatchesForAnalysisWindow(dateFrom, dateTo);
    let predictionsGenerated = 0;
    let resultsVerified = 0;
    for (const m of storedWindowMatches) {
      const outcome = analyzeAndPersistMatch(m);
      if (outcome.generated) predictionsGenerated += 1;
      if (outcome.verified) resultsVerified += 1;
    }

    // 4b. Automatically settle VIP exact-score predictions from confirmed official final scores
    settleExactScorePredictions();

    // 5. Automatically expire VIP subscriptions past their 30-day term
    expireOutdatedSubscriptions();

    const finishedAt = new Date().toISOString();
    lastSyncAt = finishedAt;
    nextSyncAt = new Date(Date.now() + LIVE_SYNC_INTERVAL_MS).toISOString();
    lastNewMatchesCount = newMatchesDetected;

    const sourcesOk = sourceResults.filter((s) => s.configured && s.ok).map((s) => s.sourceName);
    const sourcesFailed = sourceResults
      .filter((s) => s.configured && !s.ok)
      .map((s) => s.sourceName);

    const status =
      sourcesOk.length === 0 ? 'error' : sourcesFailed.length > 0 ? 'partial' : 'ok';
    const summaryMessage = `Sync ${runType} : ${matchesSynced} relevés (${newMatchesDetected} nouveaux matchs), ${predictionsGenerated} analyses générées, ${resultsVerified} résultats vérifiés.`;

    recordSyncRun({
      runType,
      startedAt,
      finishedAt,
      status,
      sourcesOk,
      sourcesFailed,
      matchesSynced,
      newMatchesDetected,
      predictionsGenerated,
      resultsVerified,
      summaryMessage,
    });

    // Compact WAL safely after full/manual syncs once all writes have completed
    if (runType === 'full' || runType === 'manual') {
      checkpointDatabaseWal();
    }

    console.log(`[BRUNO GAGNANT AUTO] ${summaryMessage}`);
    return {
      skipped: false,
      message: summaryMessage,
      matchesSynced,
      newMatches: newMatchesDetected,
    };
  } catch (err) {
    const finishedAt = new Date().toISOString();
    const msg = err instanceof Error ? err.message : 'Erreur de synchronisation';
    recordSyncRun({
      runType,
      startedAt,
      finishedAt,
      status: 'error',
      sourcesOk: [],
      sourcesFailed: ['all'],
      matchesSynced: 0,
      newMatchesDetected: 0,
      predictionsGenerated: 0,
      resultsVerified: 0,
      summaryMessage: msg,
    });
    return { skipped: false, message: msg, matchesSynced: 0, newMatches: 0 };
  } finally {
    isSyncing = false;
  }
}

function hydrateStateFromDatabase(): void {
  const latestRun = getLatestSyncRun();
  if (!latestRun) return;

  lastSyncAt = latestRun.finishedAt;
  lastNewMatchesCount = latestRun.newMatchesDetected;
  const okSet = new Set(latestRun.sourcesOk);
  const failedSet = new Set(latestRun.sourcesFailed);

  lastSourceHealth = lastSourceHealth.map((item) => {
    if (!item.configured) return item;
    if (okSet.has(item.name)) {
      return { ...item, status: 'ok', lastError: null };
    }
    if (failedSet.has(item.name)) {
      return { ...item, status: 'degraded' };
    }
    return item;
  });
}

export function startAutonomousScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  // Immediately restore last persisted sync timestamp & source status from SQLite
  hydrateStateFromDatabase();
  nextSyncAt = new Date(Date.now() + LIVE_SYNC_INTERVAL_MS).toISOString();

  // Non-blocking initial sync on boot
  void runAutonomousSync('full');

  // Smart live-only watcher: runs every 90s ONLY if matches are currently LIVE or near kickoff
  const liveWatchTimer = setInterval(() => {
    if (!isSyncing && hasActiveLiveOrKickoffWindowMatches()) {
      void refreshLiveMatchesFromSources(false);
    }
  }, LIVE_WATCH_INTERVAL_MS);
  liveWatchTimer.unref();

  // Baseline live & post-match sync every 20 minutes
  const liveTimer = setInterval(() => {
    void runAutonomousSync('live');
  }, LIVE_SYNC_INTERVAL_MS);
  liveTimer.unref();

  // Full schedule discovery, standings & news refresh every 2 hours
  const fullTimer = setInterval(() => {
    void runAutonomousSync('full');
  }, FULL_SYNC_INTERVAL_MS);
  fullTimer.unref();
}

export async function refreshLiveMatchesFromSources(
  force = false
): Promise<LiveRefreshOutcome> {
  const nowMs = Date.now();
  if (!force && lastLiveRefreshMs > 0 && nowMs - lastLiveRefreshMs < LIVE_REFRESH_COOLDOWN_MS) {
    return lastLiveRefreshOutcome;
  }
  if (inFlightLiveRefresh) {
    return inFlightLiveRefresh;
  }

  const task = (async (): Promise<LiveRefreshOutcome> => {
    const yesterday = addDaysToParisDate(-1);
    const today = getParisIsoDate();
    const parisDates = [yesterday, today];
    const parisDatesSet = new Set(parisDates);

    try {
      const results = await Promise.all([
        fetchFromEspn(parisDates, false),
        fetchFromOpenLigaDb(parisDatesSet, false),
        fetchFromFootballDataOrg(yesterday, today, false),
      ]);

      const configuredResults = results.filter((r) => r.configured);
      const sourcesOk = configuredResults.filter((r) => r.ok).map((r) => r.sourceName);
      const anyOk = sourcesOk.length > 0;
      const firstError =
        configuredResults.find((r) => !r.ok && r.error)?.error ??
        'Aucune source sportive n’a répondu pour les matchs en direct.';

      // Update source health snapshots for queried live sources
      const resById = new Map(results.map((r) => [r.sourceId, r]));
      lastSourceHealth = lastSourceHealth.map((item) => {
        const fresh = resById.get(item.id);
        if (!fresh || !fresh.configured) return item;
        return {
          ...item,
          status: fresh.ok ? 'ok' : 'degraded',
          lastMatchesCount: fresh.matches.length,
          lastError: fresh.error,
        };
      });

      for (const res of results) {
        for (const match of res.matches) {
          upsertMatch(match);
        }
      }

      // Immediately verify predictions for any match that just transitioned LIVE -> FINISHED
      const storedWindow = getAllMatchesForAnalysisWindow(yesterday, today);
      for (const m of storedWindow) {
        if (m.statusCode === 'FINISHED' || m.statusCode === 'LIVE') {
          analyzeAndPersistMatch(m);
        }
      }

      const refreshedAt = new Date().toISOString();
      if (anyOk) {
        lastSyncAt = refreshedAt;
      }

      const outcome: LiveRefreshOutcome = {
        ok: anyOk,
        refreshedAt: anyOk ? refreshedAt : lastLiveRefreshOutcome.refreshedAt,
        error: anyOk ? null : firstError,
        sourcesOk,
      };
      lastLiveRefreshMs = Date.now();
      lastLiveRefreshOutcome = outcome;
      return outcome;
    } catch (err) {
      const outcome: LiveRefreshOutcome = {
        ok: false,
        refreshedAt: lastLiveRefreshOutcome.refreshedAt,
        error:
          err instanceof Error
            ? err.message
            : 'Erreur réseau lors de l’actualisation des matchs en direct.',
        sourcesOk: [],
      };
      lastLiveRefreshMs = Date.now();
      lastLiveRefreshOutcome = outcome;
      return outcome;
    } finally {
      inFlightLiveRefresh = null;
    }
  })();

  inFlightLiveRefresh = task;
  return task;
}

export function getStoredMatchesByIds(ids: string[]): MatchPrediction[] {
  return queryMatchesByIds(ids);
}

export function getAutonomousStatus(): FootballApiStatus {
  const stats = getAutomationStats();
  const anyOk = lastSourceHealth.some((s) => s.configured && s.status === 'ok');
  return {
    status: anyOk || stats.totalStoredMatches > 0 ? 'connected' : 'unavailable',
    syncInProgress: isSyncing,
    lastSyncAt,
    nextSyncAt,
    lastNewMatchesCount,
    activeSources: lastSourceHealth,
    stats,
    newsConnected: stats.newsArticlesCount > 0 || lastNewsSources.length > 0,
    updatedAt: new Date().toISOString(),
  };
}

function buildAvailablePastDates(yesterday: string, sevenDaysAgo: string): PastResultDateOption[] {
  const countsByDate = getPastFinishedDateSummary(sevenDaysAgo, yesterday);
  const options: PastResultDateOption[] = [];
  for (let offset = -1; offset >= -PAST_DAYS_AUTO_WINDOW; offset -= 1) {
    const isoDate = addDaysToParisDate(offset);
    options.push({
      isoDate,
      label: offset === -1 ? `Hier (${formatFrenchShortDateLabel(isoDate)})` : formatFrenchDateLabel(isoDate),
      shortLabel: offset === -1 ? 'Hier' : formatFrenchShortDateLabel(isoDate),
      count: countsByDate[isoDate] ?? 0,
    });
  }
  return options;
}

function prunePastDateCache(now: number = Date.now()): void {
  for (const [key, entry] of pastDateFetchCache.entries()) {
    if (now - entry.fetchedAt > PAST_DATE_CACHE_TTL_MS) {
      pastDateFetchCache.delete(key);
    }
  }
  if (pastDateFetchCache.size > PAST_DATE_CACHE_MAX_ENTRIES) {
    const excess = pastDateFetchCache.size - PAST_DATE_CACHE_MAX_ENTRIES;
    let removed = 0;
    for (const key of pastDateFetchCache.keys()) {
      pastDateFetchCache.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

async function syncPastDateOnDemand(isoDate: string): Promise<PastDateFetchCacheEntry> {
  const now = Date.now();
  const cached = pastDateFetchCache.get(isoDate);
  if (cached && now - cached.fetchedAt < PAST_DATE_CACHE_TTL_MS) {
    return cached;
  }

  const existingPromise = inFlightPastDateFetches.get(isoDate);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async (): Promise<PastDateFetchCacheEntry> => {
    try {
      const dateSet = new Set([isoDate]);
      const results = await Promise.all([
        fetchFromEspn([isoDate], false),
        fetchFromOpenLigaDb(dateSet, false),
        fetchFromFootballDataOrg(isoDate, isoDate, false),
      ]);

      for (const res of results) {
        for (const match of res.matches) {
          upsertMatch(match);
        }
      }

      // Run post-match verification for any synced matches on that date
      const storedForDay = getAllMatchesForAnalysisWindow(isoDate, isoDate);
      for (const m of storedForDay) {
        analyzeAndPersistMatch(m);
      }

      const configuredResults = results.filter((r) => r.configured);
      const anyOk = configuredResults.some((r) => r.ok);
      const firstError =
        configuredResults.find((r) => !r.ok && r.error)?.error ??
        'Aucune source sportive n’a répondu pour cette date.';

      const entry: PastDateFetchCacheEntry = {
        fetchedAt: Date.now(),
        ok: anyOk,
        error: anyOk ? null : firstError,
      };
      prunePastDateCache();
      pastDateFetchCache.set(isoDate, entry);
      return entry;
    } catch (err) {
      const entry: PastDateFetchCacheEntry = {
        fetchedAt: Date.now(),
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Erreur lors de la récupération des résultats passés.',
      };
      prunePastDateCache();
      pastDateFetchCache.set(isoDate, entry);
      return entry;
    } finally {
      inFlightPastDateFetches.delete(isoDate);
    }
  })();

  inFlightPastDateFetches.set(isoDate, task);
  return task;
}

export function getStoredMatchesForFilter(
  dayFilter: MatchDayFilter,
  pastDateParam?: string
): FootballMatchesResponse {
  const today = getParisIsoDate();
  const activeProviders = lastSourceHealth
    .filter((s) => s.configured && s.status === 'ok')
    .map((s) => s.name);

  if (dayFilter === 'en_direct') {
    const yesterday = addDaysToParisDate(-1);
    const liveMatches = queryLiveMatches(yesterday, today);
    if (activeProviders.length === 0 && !lastLiveRefreshOutcome.ok && !isSyncing) {
      return {
        status: 'error',
        dayFilter: 'en_direct',
        dateRangeLabel: 'En direct maintenant',
        lastSyncAt: lastLiveRefreshOutcome.refreshedAt ?? lastSyncAt,
        activeProviders: [],
        refreshIntervalSeconds: LIVE_UI_POLL_SECONDS,
        message:
          'Impossible de récupérer les matchs en direct depuis la source sportive configurée. Aucun score ni chronomètre fictif n’est affiché.',
        matches: [],
      };
    }

    return {
      status: 'connected',
      dayFilter: 'en_direct',
      dateRangeLabel: 'En direct maintenant',
      lastSyncAt: lastLiveRefreshOutcome.refreshedAt ?? lastSyncAt,
      activeProviders,
      refreshIntervalSeconds: LIVE_UI_POLL_SECONDS,
      matches: liveMatches,
    };
  }

  if (dayFilter === 'hier') {
    const yesterday = addDaysToParisDate(-1);
    const sevenDaysAgo = addDaysToParisDate(-PAST_DAYS_AUTO_WINDOW);
    const minPastDate = addDaysToParisDate(-PAST_DAYS_MAX_LOOKBACK);
    const availablePastDates = buildAvailablePastDates(yesterday, sevenDaysAgo);
    const normalizedParam = typeof pastDateParam === 'string' ? pastDateParam.trim() : '';

    let startDate = yesterday;
    let endDate = yesterday;
    let selectedPastDate = yesterday;
    let dateRangeLabel = formatFrenchDateLabel(yesterday);

    if (normalizedParam === 'all_recent') {
      startDate = sevenDaysAgo;
      endDate = yesterday;
      selectedPastDate = 'all_recent';
      dateRangeLabel = `${formatFrenchDateLabel(sevenDaysAgo)} — ${formatFrenchDateLabel(yesterday)}`;
    } else if (normalizedParam) {
      if (
        !isValidIsoDate(normalizedParam) ||
        normalizedParam >= today ||
        normalizedParam < minPastDate
      ) {
        return {
          status: 'error',
          dayFilter: 'hier',
          dateRangeLabel: 'Date non valide',
          lastSyncAt,
          activeProviders,
          selectedPastDate: normalizedParam,
          minPastDate,
          maxPastDate: yesterday,
          availablePastDates,
          message: `Veuillez sélectionner une date passée valide entre le ${formatFrenchDateLabel(minPastDate)} et le ${formatFrenchDateLabel(yesterday).replace(/\.$/, '')}.`,
          matches: [],
        };
      }
      startDate = normalizedParam;
      endDate = normalizedParam;
      selectedPastDate = normalizedParam;
      dateRangeLabel = formatFrenchDateLabel(normalizedParam);
    }

    const finishedMatches = queryFinishedMatchesByDateRange(startDate, endDate);

    if (finishedMatches.length === 0 && activeProviders.length === 0 && !isSyncing) {
      return {
        status: 'unavailable',
        dayFilter: 'hier',
        dateRangeLabel,
        lastSyncAt,
        activeProviders: [],
        selectedPastDate,
        minPastDate,
        maxPastDate: yesterday,
        availablePastDates,
        message:
          'Données indisponibles : aucune source sportive en direct n’a répondu lors de la dernière synchronisation.',
        matches: [],
      };
    }

    return {
      status: 'connected',
      dayFilter: 'hier',
      dateRangeLabel,
      lastSyncAt,
      activeProviders,
      selectedPastDate,
      minPastDate,
      maxPastDate: yesterday,
      availablePastDates,
      matches: finishedMatches,
    };
  }

  let startDate = today;
  let endDate = today;
  let dateRangeLabel = formatFrenchDateLabel(today);

  if (dayFilter === 'demain') {
    startDate = addDaysToParisDate(1);
    endDate = startDate;
    dateRangeLabel = formatFrenchDateLabel(startDate);
  } else if (dayFilter === 'prochains_jours') {
    startDate = addDaysToParisDate(2);
    endDate = addDaysToParisDate(4);
    dateRangeLabel = `${formatFrenchDateLabel(startDate)} — ${formatFrenchDateLabel(endDate)}`;
  }

  const matches = queryMatchesByDateRange(startDate, endDate);

  if (matches.length === 0 && activeProviders.length === 0 && !isSyncing) {
    return {
      status: 'unavailable',
      dayFilter,
      dateRangeLabel,
      lastSyncAt,
      activeProviders: [],
      message:
        'Données indisponibles : aucune source sportive en direct n’a répondu lors de la dernière synchronisation.',
      matches: [],
    };
  }

  return {
    status: 'connected',
    dayFilter,
    dateRangeLabel,
    lastSyncAt,
    activeProviders,
    matches,
  };
}

export async function getPastResultsForFilter(
  pastDateParam?: string
): Promise<FootballMatchesResponse> {
  const normalizedParam = typeof pastDateParam === 'string' ? pastDateParam.trim() : '';
  const today = getParisIsoDate();
  const yesterday = addDaysToParisDate(-1);
  const minPastDate = addDaysToParisDate(-PAST_DAYS_MAX_LOOKBACK);

  // If a specific valid past date is requested and not yet cached/populated with logos, fetch on-demand
  if (
    normalizedParam &&
    normalizedParam !== 'all_recent' &&
    isValidIsoDate(normalizedParam) &&
    normalizedParam < today &&
    normalizedParam >= minPastDate
  ) {
    const storedBefore = queryFinishedMatchesByDateRange(normalizedParam, normalizedParam);
    const hasLogos = storedBefore.some((m) => Boolean(m.homeLogo || m.awayLogo));
    if (storedBefore.length === 0 || !hasLogos) {
      const fetchOutcome = await syncPastDateOnDemand(normalizedParam);
      const after = getStoredMatchesForFilter('hier', normalizedParam);
      if (!fetchOutcome.ok && after.matches.length === 0) {
        return {
          ...after,
          status: 'error',
          message:
            'Impossible de récupérer les résultats officiels pour cette date depuis la source sportive configurée. Réessayez dans un instant.',
        };
      }
      return after;
    }
  }

  return getStoredMatchesForFilter('hier', normalizedParam || undefined);
}

export async function getLiveMatchesForFilter(): Promise<FootballMatchesResponse> {
  const outcome = await refreshLiveMatchesFromSources(false);
  const response = getStoredMatchesForFilter('en_direct');
  if (!outcome.ok) {
    return {
      ...response,
      status: 'error',
      activeProviders: outcome.sourcesOk,
      message:
        'Impossible d’actualiser les matchs en direct depuis la source sportive configurée. Aucun score ni chronomètre fictif n’est affiché.',
      matches: [],
    };
  }
  return {
    ...response,
    lastSyncAt: outcome.refreshedAt ?? response.lastSyncAt,
    activeProviders: outcome.sourcesOk.length > 0 ? outcome.sourcesOk : response.activeProviders,
  };
}

export function getStoredStandingsForCompetition(
  competitionSlug: string
): FootballStandingsResponse {
  const allowedSlugs = [
    'fra.1',
    'eng.1',
    'esp.1',
    'ita.1',
    'ger.1',
    'ger.2',
    'uefa.champions',
    'uefa.europa',
  ];
  const safeSlug = allowedSlugs.includes(competitionSlug) ? competitionSlug : 'fra.1';
  const standings = getStandingsByCompetition(safeSlug);

  return {
    status: standings.length > 0 ? 'connected' : 'unavailable',
    competitionSlug: safeSlug,
    competitionLabel: mapCompetitionLabelFrench(safeSlug, safeSlug),
    updatedAt: lastSyncAt,
    standings,
  };
}

export function getStoredSportsNews(): FootballNewsResponse {
  const articles = queryLatestNews(24);
  if (articles.length === 0) {
    return {
      status: 'unavailable',
      sources: [],
      updatedAt: new Date().toISOString(),
      message: 'Données indisponibles : aucune actualité sportive chargée pour le moment.',
      articles: [],
    };
  }

  const sources = Array.from(new Set(articles.map((a) => a.sourceName)));
  return {
    status: 'connected',
    sources,
    updatedAt: lastSyncAt ?? new Date().toISOString(),
    articles,
  };
}
