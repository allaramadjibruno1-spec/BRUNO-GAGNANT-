import type {
  FootballApiStatus,
  FootballMatchesResponse,
  FootballNewsResponse,
  FootballStandingsResponse,
  MatchDayFilter,
  MatchPrediction,
} from '../types';
import { buildAuthHeadersAsync } from './vipApi';

export async function fetchFootballStatus(signal?: AbortSignal): Promise<FootballApiStatus> {
  try {
    const response = await fetch('/api/football/status', { signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as FootballApiStatus;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      status: 'unavailable',
      syncInProgress: false,
      lastSyncAt: null,
      nextSyncAt: null,
      lastNewMatchesCount: 0,
      activeSources: [],
      stats: {
        totalStoredMatches: 0,
        liveMatchesCount: 0,
        todayMatchesCount: 0,
        tomorrowMatchesCount: 0,
        upcomingMatchesCount: 0,
        predictionsGeneratedCount: 0,
        verifiedPredictionsCount: 0,
        validatedPredictionsCount: 0,
        standingsTeamsCount: 0,
        newsArticlesCount: 0,
      },
      newsConnected: false,
      updatedAt: new Date().toISOString(),
    };
  }
}

export async function fetchFootballMatches(
  day: MatchDayFilter,
  signal?: AbortSignal,
  pastDate?: string
): Promise<FootballMatchesResponse> {
  try {
    const headers = await buildAuthHeadersAsync();
    let endpoint = '/api/football/live';
    if (day !== 'en_direct') {
      const params = new URLSearchParams({ day });
      if (day === 'hier' && pastDate && pastDate.trim()) {
        params.set('pastDate', pastDate.trim());
      }
      endpoint = `/api/football/matches?${params.toString()}`;
    }
    const response = await fetch(endpoint, {
      credentials: 'same-origin',
      headers,
      signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as FootballMatchesResponse;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      status: 'unavailable',
      dayFilter: day,
      dateRangeLabel: '',
      lastSyncAt: null,
      activeProviders: [],
      message: 'Données indisponibles : impossible de joindre le serveur.',
      matches: [],
    };
  }
}

export async function fetchMatchesByIds(
  ids: string[],
  signal?: AbortSignal
): Promise<MatchPrediction[]> {
  if (ids.length === 0) return [];
  try {
    const headers = await buildAuthHeadersAsync();
    const response = await fetch(
      `/api/football/matches/by-ids?ids=${encodeURIComponent(ids.join(','))}`,
      { credentials: 'same-origin', headers, signal }
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const json = (await response.json()) as { matches?: MatchPrediction[] };
    return Array.isArray(json.matches) ? json.matches : [];
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return [];
  }
}

export async function fetchCompetitionStandings(
  competitionSlug: string,
  signal?: AbortSignal
): Promise<FootballStandingsResponse> {
  try {
    const response = await fetch(
      `/api/football/standings?league=${encodeURIComponent(competitionSlug)}`,
      { signal }
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as FootballStandingsResponse;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      status: 'unavailable',
      competitionSlug,
      competitionLabel: competitionSlug,
      updatedAt: null,
      standings: [],
    };
  }
}

export async function fetchSportsNews(signal?: AbortSignal): Promise<FootballNewsResponse> {
  try {
    const response = await fetch('/api/football/news', { signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as FootballNewsResponse;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      status: 'unavailable',
      sources: [],
      updatedAt: new Date().toISOString(),
      message: 'Données indisponibles : impossible de récupérer les actualités sportives.',
      articles: [],
    };
  }
}

export async function triggerServerSync(): Promise<{
  skipped: boolean;
  message: string;
  status?: FootballApiStatus;
}> {
  try {
    const headers = await buildAuthHeadersAsync();
    const response = await fetch('/api/football/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
    });
    const json = (await response.json().catch(() => ({}))) as {
      skipped?: boolean;
      message?: string;
      error?: string;
      status?: FootballApiStatus;
    };
    if (!response.ok) {
      return {
        skipped: true,
        message: json.error || 'Synchronisation réservée à l’administrateur.',
      };
    }
    return {
      skipped: Boolean(json.skipped),
      message: json.message || 'Synchronisation terminée.',
      status: json.status,
    };
  } catch {
    return {
      skipped: true,
      message: 'Impossible de lancer une actualisation pour le moment.',
    };
  }
}
