import crypto from 'node:crypto';
import type { MatchLifecycleStatus, NewsArticle } from '../types.ts';
import type { RawMatchInput, StoredStandingInput } from './database.ts';
import {
  buildCanonicalMatchId,
  isSafePublicHttpUrl,
  mapCompetitionLabelFrench,
  mapCompetitionToCategory,
  normalizeTeamKey,
  parseEnglishFormString,
  toParisIsoDateFromUtc,
} from './normalize.ts';

export interface SourceFetchResult {
  sourceId: string;
  sourceName: string;
  freeTier: string;
  configured: boolean;
  ok: boolean;
  matches: RawMatchInput[];
  standings: StoredStandingInput[];
  error: string | null;
}

const ESPN_LEAGUES = [
  { slug: 'fra.1', label: 'Ligue 1' },
  { slug: 'eng.1', label: 'Premier League' },
  { slug: 'esp.1', label: 'La Liga' },
  { slug: 'ita.1', label: 'Serie A' },
  { slug: 'ger.1', label: 'Bundesliga' },
  { slug: 'uefa.champions', label: 'Ligue des Champions UEFA' },
  { slug: 'uefa.europa', label: 'Ligue Europa UEFA' },
] as const;

const THESPORTSDB_LEAGUES = [
  { id: '4334', slug: 'fra.1', label: 'Ligue 1' },
  { id: '4328', slug: 'eng.1', label: 'Premier League' },
  { id: '4335', slug: 'esp.1', label: 'La Liga' },
  { id: '4332', slug: 'ita.1', label: 'Serie A' },
  { id: '4331', slug: 'ger.1', label: 'Bundesliga' },
  { id: '4480', slug: 'uefa.champions', label: 'Ligue des Champions UEFA' },
] as const;

const FOOTBALL_DATA_COMPETITIONS: Record<string, string> = {
  FL1: 'fra.1',
  PL: 'eng.1',
  PD: 'esp.1',
  SA: 'ita.1',
  BL1: 'ger.1',
  CL: 'uefa.champions',
};

const DEFAULT_FRENCH_RSS_FEEDS = [
  { name: 'Franceinfo Sport', url: 'https://www.francetvinfo.fr/sports/foot.rss' },
  { name: 'RMC Sport', url: 'https://rmcsport.bfmtv.com/rss/football/' },
  { name: 'Foot Mercato', url: 'https://www.footmercato.net/flux-rss' },
];

const REQUEST_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'BrunoGagnant/2.0 (Autonomous Football Tracker)',
};

function sanitizeTeamLogo(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed && isSafePublicHttpUrl(trimmed) ? trimmed : null;
}

function parseNonNegativeScore(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isInteger(num) && num >= 0 ? num : null;
}

export function sanitizeLiveClock(raw: unknown, allowClock: boolean): string | null {
  if (!allowClock || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (
    upper === 'HT' ||
    upper === 'FT' ||
    upper === 'AET' ||
    upper === 'PEN' ||
    upper === 'NS' ||
    upper === '--' ||
    upper === '0' ||
    upper === "0'" ||
    upper === '00:00'
  ) {
    return null;
  }
  // Accept strictly real numeric match clocks supplied by the source (e.g. 12', 45'+2', 90'+4', 67:15)
  if (/^\d{1,3}'(?:\+\d{1,2}')?$/.test(trimmed) || /^\d{1,3}:\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function mapEspnStatus(
  typeName: string,
  state: string,
  completed?: boolean,
  period?: number
): {
  code: MatchLifecycleStatus;
  label: string;
  showClock: boolean;
} {
  const upper = (typeName || '').toUpperCase();
  const normalizedState = (state || '').toLowerCase();

  if (
    upper.includes('POSTPONED') ||
    upper.includes('CANCELED') ||
    upper.includes('CANCELLED') ||
    upper.includes('ABANDONED') ||
    upper.includes('SUSPENDED') ||
    upper.includes('DELAYED') ||
    upper.includes('FORFEIT')
  ) {
    return { code: 'POSTPONED', label: 'Reporté', showClock: false };
  }

  if (
    upper === 'STATUS_FINAL_PEN' ||
    upper.includes('FINAL_PEN') ||
    upper.includes('FULL_TIME_PEN')
  ) {
    return { code: 'FINISHED', label: 'Terminé (t.a.b.)', showClock: false };
  }

  if (
    upper === 'STATUS_FINAL_AET' ||
    upper.includes('FINAL_AET') ||
    upper.includes('FULL_TIME_AET')
  ) {
    return { code: 'FINISHED', label: 'Terminé (a.p.)', showClock: false };
  }

  if (
    upper.includes('FULL_TIME') ||
    upper.includes('FINAL') ||
    (normalizedState === 'post' && completed === true)
  ) {
    return { code: 'FINISHED', label: 'Terminé', showClock: false };
  }

  if (
    normalizedState === 'in' ||
    upper === 'STATUS_FIRST_HALF' ||
    upper === 'STATUS_SECOND_HALF' ||
    upper === 'STATUS_HALFTIME' ||
    upper === 'STATUS_HALFTIME_ET' ||
    upper === 'STATUS_IN_PROGRESS' ||
    upper.includes('OVERTIME') ||
    upper.includes('EXTRA_TIME') ||
    upper.includes('SHOOTOUT')
  ) {
    if (upper === 'STATUS_HALFTIME_ET') {
      return { code: 'LIVE', label: 'Pause prolongations', showClock: false };
    }
    if (upper.includes('HALFTIME')) {
      return { code: 'LIVE', label: 'Mi-temps', showClock: false };
    }
    if (upper.includes('END_OF_REGULATION') || upper.includes('END_OF_PERIOD')) {
      return { code: 'LIVE', label: 'Pause', showClock: false };
    }
    if (upper.includes('SHOOTOUT') || upper.includes('PENALT')) {
      return { code: 'LIVE', label: 'Tirs au but', showClock: false };
    }
    if (
      upper.includes('OVERTIME') ||
      upper.includes('EXTRA_TIME') ||
      upper.endsWith('_ET')
    ) {
      return { code: 'LIVE', label: 'Prolongations', showClock: true };
    }
    if (upper.includes('FIRST_HALF')) {
      return { code: 'LIVE', label: '1re mi-temps', showClock: true };
    }
    if (upper.includes('SECOND_HALF')) {
      return { code: 'LIVE', label: '2e mi-temps', showClock: true };
    }
    if (period === 1) {
      return { code: 'LIVE', label: '1re mi-temps', showClock: true };
    }
    if (period === 2) {
      return { code: 'LIVE', label: '2e mi-temps', showClock: true };
    }
    if (period === 3 || period === 4) {
      return { code: 'LIVE', label: 'Prolongations', showClock: true };
    }
    if (typeof period === 'number' && period >= 5) {
      return { code: 'LIVE', label: 'Tirs au but', showClock: false };
    }
    return { code: 'LIVE', label: 'En cours', showClock: true };
  }

  return { code: 'SCHEDULED', label: 'À venir', showClock: false };
}

function getCurrentEuropeanSeasonYear(): number {
  const now = new Date();
  const month = now.getUTCMonth() + 1;
  const year = now.getUTCFullYear();
  return month >= 7 ? year : year - 1;
}

export async function fetchFromEspn(
  parisDates: string[],
  includeStandings: boolean
): Promise<SourceFetchResult> {
  const matches: RawMatchInput[] = [];
  const standings: StoredStandingInput[] = [];
  const errors: string[] = [];

  // Fetch scoreboards across dates and major competitions in controlled batches
  for (const league of ESPN_LEAGUES) {
    const datePromises = parisDates.map(async (isoDate) => {
      const compactDate = isoDate.replace(/-/g, '');
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.slug}/scoreboard?dates=${compactDate}`;
      try {
        const res = await fetch(url, {
          headers: REQUEST_HEADERS,
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          events?: Array<{
            id?: string;
            date?: string;
            competitions?: Array<{
              venue?: { fullName?: string; address?: { city?: string } };
              status?: {
                displayClock?: string;
                period?: number;
                type?: { name?: string; state?: string; completed?: boolean };
              };
              competitors?: Array<{
                homeAway?: 'home' | 'away';
                score?: string;
                form?: string;
                team?: {
                  displayName?: string;
                  shortDisplayName?: string;
                  logo?: string;
                };
              }>;
            }>;
          }>;
        };

        const events = Array.isArray(json.events) ? json.events : [];
        for (const ev of events) {
          const comp = ev.competitions?.[0];
          if (!comp || !ev.date || !Array.isArray(comp.competitors)) continue;
          const homeComp = comp.competitors.find((c) => c.homeAway === 'home');
          const awayComp = comp.competitors.find((c) => c.homeAway === 'away');
          if (!homeComp?.team?.displayName || !awayComp?.team?.displayName) continue;

          const homeTeam = homeComp.team.displayName.trim();
          const awayTeam = awayComp.team.displayName.trim();
          const parisDate = toParisIsoDateFromUtc(ev.date);
          const mappedStatus = mapEspnStatus(
            comp.status?.type?.name ?? 'STATUS_SCHEDULED',
            comp.status?.type?.state ?? 'pre',
            comp.status?.type?.completed,
            comp.status?.period
          );
          const clock = sanitizeLiveClock(comp.status?.displayClock, mappedStatus.showClock);

          const allowScore =
            mappedStatus.code === 'FINISHED' || mappedStatus.code === 'LIVE';
          const parsedHome = allowScore ? parseNonNegativeScore(homeComp.score) : null;
          const parsedAway = allowScore ? parseNonNegativeScore(awayComp.score) : null;

          const venueParts = [comp.venue?.fullName, comp.venue?.address?.city].filter(Boolean);
          const compLabel = mapCompetitionLabelFrench(league.slug, league.label);

          matches.push({
            id: buildCanonicalMatchId(parisDate, homeTeam, awayTeam),
            parisDate,
            utcDate: ev.date,
            competitionSlug: league.slug,
            competitionLabel: compLabel,
            league: mapCompetitionToCategory(league.slug, compLabel),
            stadium: venueParts.length > 0 ? venueParts.join(', ') : null,
            homeTeam,
            awayTeam,
            homeLogo: sanitizeTeamLogo(homeComp.team.logo),
            awayLogo: sanitizeTeamLogo(awayComp.team.logo),
            homeKey: normalizeTeamKey(homeTeam),
            awayKey: normalizeTeamKey(awayTeam),
            statusCode: mappedStatus.code,
            matchStatus: mappedStatus.label,
            clock,
            homeScore: parsedHome,
            awayScore: parsedAway,
            homeForm: parseEnglishFormString(homeComp.form),
            awayForm: parseEnglishFormString(awayComp.form),
            sourceName: 'ESPN Soccer',
            sourcePriority: 3,
          });
        }
      } catch (e) {
        errors.push(`${league.slug}/${isoDate}: ${e instanceof Error ? e.message : 'erreur'}`);
      }
    });

    await Promise.all(datePromises);
  }

  if (includeStandings) {
    await Promise.all(
      ESPN_LEAGUES.map(async (league) => {
        const url = `https://site.api.espn.com/apis/v2/sports/soccer/${league.slug}/standings`;
        try {
          const res = await fetch(url, {
            headers: REQUEST_HEADERS,
            signal: AbortSignal.timeout(7000),
          });
          if (!res.ok) return;
          const json = (await res.json()) as {
            children?: Array<{
              standings?: {
                entries?: Array<{
                  team?: { displayName?: string };
                  stats?: Array<{ name?: string; value?: number }>;
                }>;
              };
            }>;
          };

          const entries = json.children?.[0]?.standings?.entries ?? [];
          entries.forEach((entry, index) => {
            const teamName = entry.team?.displayName?.trim();
            if (!teamName || !Array.isArray(entry.stats)) return;
            const getStat = (name: string): number => {
              const found = entry.stats?.find((s) => s.name === name);
              return typeof found?.value === 'number' && Number.isFinite(found.value)
                ? found.value
                : 0;
            };
            const played = getStat('gamesPlayed');
            if (played <= 0) return;

            const goalsFor = getStat('pointsFor');
            const goalsAgainst = getStat('pointsAgainst');
            const rank = getStat('rank') || index + 1;

            standings.push({
              competitionSlug: league.slug,
              teamKey: normalizeTeamKey(teamName),
              teamName,
              rank,
              played,
              wins: getStat('wins'),
              draws: getStat('ties'),
              losses: getStat('losses'),
              goalsFor,
              goalsAgainst,
              goalDiff: goalsFor - goalsAgainst,
              points: getStat('points'),
              form: null,
              sourceName: 'ESPN Soccer',
            });
          });
        } catch (e) {
          errors.push(`standings/${league.slug}: ${e instanceof Error ? e.message : 'erreur'}`);
        }
      })
    );
  }

  return {
    sourceId: 'espn',
    sourceName: 'ESPN Soccer',
    freeTier: 'Gratuit · Sans clé',
    configured: true,
    ok: matches.length > 0 || standings.length > 0 || errors.length === 0,
    matches,
    standings,
    error: matches.length === 0 && errors.length > 0 ? errors[0] : null,
  };
}

export async function fetchFromOpenLigaDb(
  parisDatesSet: Set<string>,
  includeStandings: boolean
): Promise<SourceFetchResult> {
  const matches: RawMatchInput[] = [];
  const standings: StoredStandingInput[] = [];
  const seasonYear = getCurrentEuropeanSeasonYear();
  const leagues = [
    { shortcut: 'bl1', slug: 'ger.1', label: 'Bundesliga' },
    { shortcut: 'bl2', slug: 'ger.2', label: '2. Bundesliga' },
  ];

  try {
    for (const league of leagues) {
      const matchRes = await fetch(`https://api.openligadb.de/getmatchdata/${league.shortcut}`, {
        headers: REQUEST_HEADERS,
        signal: AbortSignal.timeout(7000),
      });
      if (matchRes.ok) {
        const rows = (await matchRes.json()) as Array<{
          matchDateTimeUTC?: string;
          matchIsFinished?: boolean;
          team1?: { teamName?: string; teamIconUrl?: string };
          team2?: { teamName?: string; teamIconUrl?: string };
          location?: { locationStadium?: string; locationCity?: string } | null;
          matchResults?: Array<{
            resultTypeID?: number;
            pointsTeam1?: number;
            pointsTeam2?: number;
          }>;
        }>;

        if (Array.isArray(rows)) {
          for (const item of rows) {
            if (!item.matchDateTimeUTC || !item.team1?.teamName || !item.team2?.teamName) {
              continue;
            }
            const parisDate = toParisIsoDateFromUtc(item.matchDateTimeUTC);
            if (!parisDatesSet.has(parisDate)) continue;

            const homeTeam = item.team1.teamName.trim();
            const awayTeam = item.team2.teamName.trim();
            const finalResult =
              item.matchResults?.find((r) => r.resultTypeID === 2) ??
              (item.matchIsFinished
                ? item.matchResults?.[item.matchResults.length - 1]
                : undefined);

            const isFinished = Boolean(item.matchIsFinished);
            const matchStartMs = new Date(item.matchDateTimeUTC).getTime();
            const nowMs = Date.now();
            const parsedHome = parseNonNegativeScore(finalResult?.pointsTeam1);
            const parsedAway = parseNonNegativeScore(finalResult?.pointsTeam2);
            const hasHalftimeResult = Boolean(
              item.matchResults?.some((r) => r.resultTypeID === 1)
            );
            const hasLiveScore = parsedHome !== null && parsedAway !== null;
            const isPastKickoff = Number.isFinite(matchStartMs) && nowMs >= matchStartMs;
            // Never guess LIVE without real score entries from OpenLigaDB
            const isLikelyLive =
              !isFinished &&
              hasLiveScore &&
              isPastKickoff &&
              nowMs <= matchStartMs + 125 * 60 * 1000;
            const isPastAwaitingScore =
              !isFinished && isPastKickoff && !isLikelyLive;

            const statusCode: MatchLifecycleStatus =
              isFinished && hasLiveScore
                ? 'FINISHED'
                : isLikelyLive
                ? 'LIVE'
                : 'SCHEDULED';
            const matchStatus =
              statusCode === 'FINISHED'
                ? 'Terminé'
                : isLikelyLive
                ? hasHalftimeResult
                  ? '2e mi-temps'
                  : 'En cours'
                : isPastAwaitingScore
                ? 'Score en attente'
                : 'À venir';

            const venueParts = [
              item.location?.locationStadium,
              item.location?.locationCity,
            ].filter(Boolean);

            matches.push({
              id: buildCanonicalMatchId(parisDate, homeTeam, awayTeam),
              parisDate,
              utcDate: item.matchDateTimeUTC,
              competitionSlug: league.slug,
              competitionLabel: league.label,
              league: 'Bundesliga',
              stadium: venueParts.length > 0 ? venueParts.join(', ') : null,
              homeTeam,
              awayTeam,
              homeLogo: sanitizeTeamLogo(item.team1.teamIconUrl),
              awayLogo: sanitizeTeamLogo(item.team2.teamIconUrl),
              homeKey: normalizeTeamKey(homeTeam),
              awayKey: normalizeTeamKey(awayTeam),
              statusCode,
              matchStatus,
              clock: null,
              homeScore: statusCode === 'FINISHED' || isLikelyLive ? parsedHome : null,
              awayScore: statusCode === 'FINISHED' || isLikelyLive ? parsedAway : null,
              homeForm: null,
              awayForm: null,
              sourceName: 'OpenLigaDB',
              sourcePriority: 2,
            });
          }
        }
      }

      if (includeStandings) {
        const tableRes = await fetch(
          `https://api.openligadb.de/getbltable/${league.shortcut}/${seasonYear}`,
          {
            headers: REQUEST_HEADERS,
            signal: AbortSignal.timeout(7000),
          }
        );
        if (tableRes.ok) {
          const tableRows = (await tableRes.json()) as Array<{
            teamName?: string;
            matches?: number;
            won?: number;
            draw?: number;
            lost?: number;
            goals?: number;
            opponentGoals?: number;
            goalDiff?: number;
            points?: number;
          }>;
          if (Array.isArray(tableRows)) {
            tableRows.forEach((row, idx) => {
              if (!row.teamName || !row.matches || row.matches <= 0) return;
              standings.push({
                competitionSlug: league.slug,
                teamKey: normalizeTeamKey(row.teamName),
                teamName: row.teamName.trim(),
                rank: idx + 1,
                played: row.matches,
                wins: row.won ?? 0,
                draws: row.draw ?? 0,
                losses: row.lost ?? 0,
                goalsFor: row.goals ?? 0,
                goalsAgainst: row.opponentGoals ?? 0,
                goalDiff: row.goalDiff ?? (row.goals ?? 0) - (row.opponentGoals ?? 0),
                points: row.points ?? 0,
                form: null,
                sourceName: 'OpenLigaDB',
              });
            });
          }
        }
      }
    }

    return {
      sourceId: 'openligadb',
      sourceName: 'OpenLigaDB',
      freeTier: 'Open-source · Sans clé',
      configured: true,
      ok: true,
      matches,
      standings,
      error: null,
    };
  } catch (e) {
    return {
      sourceId: 'openligadb',
      sourceName: 'OpenLigaDB',
      freeTier: 'Open-source · Sans clé',
      configured: true,
      ok: false,
      matches,
      standings,
      error: e instanceof Error ? e.message : 'Erreur réseau OpenLigaDB',
    };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchFromTheSportsDb(
  parisDatesSet: Set<string>
): Promise<SourceFetchResult> {
  const matches: RawMatchInput[] = [];
  const errors: string[] = [];

  for (const league of THESPORTSDB_LEAGUES) {
    const endpoints = [
      `https://www.thesportsdb.com/api/v1/json/123/eventsnextleague.php?id=${league.id}`,
      `https://www.thesportsdb.com/api/v1/json/123/eventspastleague.php?id=${league.id}`,
    ];

    for (const endpoint of endpoints) {
      try {
        const res = await fetch(endpoint, {
          headers: REQUEST_HEADERS,
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) {
          await sleep(250);
          continue;
        }
        const json = (await res.json()) as {
            events?: Array<{
              strTimestamp?: string | null;
              dateEvent?: string | null;
              strTime?: string | null;
              strHomeTeam?: string | null;
              strAwayTeam?: string | null;
              strHomeTeamBadge?: string | null;
              strAwayTeamBadge?: string | null;
              strVenue?: string | null;
              strStatus?: string | null;
              intHomeScore?: string | number | null;
              intAwayScore?: string | number | null;
            }> | null;
          };

          const events = Array.isArray(json.events) ? json.events : [];
          for (const ev of events) {
            if (!ev.strHomeTeam || !ev.strAwayTeam) continue;
            const utcRaw = ev.strTimestamp
              ? ev.strTimestamp.endsWith('Z')
                ? ev.strTimestamp
                : `${ev.strTimestamp}Z`
              : ev.dateEvent
              ? `${ev.dateEvent}T${ev.strTime || '12:00:00'}Z`
              : null;
            if (!utcRaw) continue;

            const parisDate = toParisIsoDateFromUtc(utcRaw);
            if (!parisDatesSet.has(parisDate)) continue;

            const homeTeam = ev.strHomeTeam.trim();
            const awayTeam = ev.strAwayTeam.trim();
            const st = (ev.strStatus ?? 'NS').toUpperCase();
            const isFinished =
              st === 'FT' || st === 'MATCH FINISHED' || st === 'AET' || st === 'PEN';
            const isPostponed =
              st === 'PST' || st === 'POSTPONED' || st === 'CANC' || st === 'ABD' || st === 'AWD';
            const isLive =
              st === '1H' ||
              st === '2H' ||
              st === 'HT' ||
              st === 'ET' ||
              st === 'BT' ||
              st === 'P' ||
              st === 'LIVE';

            const statusCode: MatchLifecycleStatus = isPostponed
              ? 'POSTPONED'
              : isFinished
              ? 'FINISHED'
              : isLive
              ? 'LIVE'
              : 'SCHEDULED';
            const matchStatus =
              statusCode === 'FINISHED'
                ? st === 'PEN'
                  ? 'Terminé (t.a.b.)'
                  : st === 'AET'
                  ? 'Terminé (a.p.)'
                  : 'Terminé'
                : statusCode === 'POSTPONED'
                ? 'Reporté'
                : statusCode === 'LIVE'
                ? st === '1H'
                  ? '1re mi-temps'
                  : st === 'HT'
                  ? 'Mi-temps'
                  : st === '2H'
                  ? '2e mi-temps'
                  : st === 'ET'
                  ? 'Prolongations'
                  : st === 'BT'
                  ? 'Pause'
                  : st === 'P'
                  ? 'Tirs au but'
                  : 'En cours'
                : 'À venir';

            const allowScore = statusCode === 'FINISHED' || statusCode === 'LIVE';
            const hs = allowScore ? parseNonNegativeScore(ev.intHomeScore) : null;
            const as = allowScore ? parseNonNegativeScore(ev.intAwayScore) : null;

            matches.push({
              id: buildCanonicalMatchId(parisDate, homeTeam, awayTeam),
              parisDate,
              utcDate: utcRaw,
              competitionSlug: league.slug,
              competitionLabel: league.label,
              league: mapCompetitionToCategory(league.slug, league.label),
              stadium: ev.strVenue?.trim() || null,
              homeTeam,
              awayTeam,
              homeLogo: sanitizeTeamLogo(ev.strHomeTeamBadge),
              awayLogo: sanitizeTeamLogo(ev.strAwayTeamBadge),
              homeKey: normalizeTeamKey(homeTeam),
              awayKey: normalizeTeamKey(awayTeam),
              statusCode,
              matchStatus,
              clock: null,
              homeScore: hs,
              awayScore: as,
              homeForm: null,
              awayForm: null,
              sourceName: 'TheSportsDB',
              sourcePriority: 1,
            });
          }
        await sleep(250);
      } catch (e) {
        errors.push(`${league.slug}: ${e instanceof Error ? e.message : 'erreur'}`);
      }
    }
  }

  return {
    sourceId: 'thesportsdb',
    sourceName: 'TheSportsDB',
    freeTier: 'Gratuit v1 · Clé publique',
    configured: true,
    ok: matches.length > 0 || errors.length === 0,
    matches,
    standings: [],
    error: matches.length === 0 && errors.length > 0 ? errors[0] : null,
  };
}

export async function fetchFromFootballDataOrg(
  dateFrom: string,
  dateTo: string,
  includeStandings: boolean
): Promise<SourceFetchResult> {
  const token = process.env.FOOTBALL_DATA_API_KEY?.trim();
  if (!token) {
    return {
      sourceId: 'football-data',
      sourceName: 'Football-Data.org (v4)',
      freeTier: 'Gratuit sans CB (jeton optionnel)',
      configured: false,
      ok: false,
      matches: [],
      standings: [],
      error: null,
    };
  }

  const matches: RawMatchInput[] = [];
  const standings: StoredStandingInput[] = [];

  try {
    const url = `https://api.football-data.org/v4/matches?dateFrom=${encodeURIComponent(
      dateFrom
    )}&dateTo=${encodeURIComponent(dateTo)}`;
    const res = await fetch(url, {
      headers: {
        'X-Auth-Token': token,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      matches?: Array<{
        utcDate?: string;
        status?: string;
        venue?: string | null;
        competition?: { code?: string; name?: string };
        homeTeam?: { name?: string; shortName?: string; crest?: string };
        awayTeam?: { name?: string; shortName?: string; crest?: string };
        score?: { fullTime?: { home: number | null; away: number | null } };
      }>;
    };

    const rawList = Array.isArray(json.matches) ? json.matches : [];
    for (const m of rawList) {
      if (!m.utcDate || !m.homeTeam?.name || !m.awayTeam?.name) continue;
      const code = m.competition?.code ?? '';
      const slug = (FOOTBALL_DATA_COMPETITIONS[code] ?? code.toLowerCase()) || 'europe';
      const compLabel = mapCompetitionLabelFrench(slug, m.competition?.name ?? 'Compétition');
      const parisDate = toParisIsoDateFromUtc(m.utcDate);
      const homeTeam = m.homeTeam.shortName || m.homeTeam.name;
      const awayTeam = m.awayTeam.shortName || m.awayTeam.name;

      const st = (m.status ?? 'SCHEDULED').toUpperCase();
      const statusCode: MatchLifecycleStatus =
        st === 'FINISHED'
          ? 'FINISHED'
          : st === 'IN_PLAY' || st === 'PAUSED' || st === 'LIVE'
          ? 'LIVE'
          : st === 'POSTPONED' || st === 'CANCELLED' || st === 'SUSPENDED'
          ? 'POSTPONED'
          : 'SCHEDULED';
      const matchStatus =
        statusCode === 'FINISHED'
          ? 'Terminé'
          : statusCode === 'LIVE'
          ? st === 'PAUSED'
            ? 'Pause'
            : 'En cours'
          : statusCode === 'POSTPONED'
          ? 'Reporté'
          : 'À venir';

      const allowScore = statusCode === 'FINISHED' || statusCode === 'LIVE';
      matches.push({
        id: buildCanonicalMatchId(parisDate, homeTeam, awayTeam),
        parisDate,
        utcDate: m.utcDate,
        competitionSlug: slug,
        competitionLabel: compLabel,
        league: mapCompetitionToCategory(slug, compLabel),
        stadium: m.venue ?? null,
        homeTeam,
        awayTeam,
        homeLogo: sanitizeTeamLogo(m.homeTeam.crest),
        awayLogo: sanitizeTeamLogo(m.awayTeam.crest),
        homeKey: normalizeTeamKey(homeTeam),
        awayKey: normalizeTeamKey(awayTeam),
        statusCode,
        matchStatus,
        clock: null,
        homeScore: allowScore ? parseNonNegativeScore(m.score?.fullTime?.home) : null,
        awayScore: allowScore ? parseNonNegativeScore(m.score?.fullTime?.away) : null,
        homeForm: null,
        awayForm: null,
        sourceName: 'Football-Data.org',
        sourcePriority: 4,
      });
    }

    if (includeStandings) {
      // Respect Football-Data.org free rate limit (10 req/min) by querying top 5 domestic leagues
      const codes = ['FL1', 'PL', 'PD', 'SA', 'BL1'] as const;
      for (const code of codes) {
        try {
          const stRes = await fetch(
            `https://api.football-data.org/v4/competitions/${code}/standings`,
            {
              headers: { 'X-Auth-Token': token, Accept: 'application/json' },
              signal: AbortSignal.timeout(7000),
            }
          );
          if (!stRes.ok) continue;
          const stJson = (await stRes.json()) as {
            standings?: Array<{
              type?: string;
              table?: Array<{
                position?: number;
                playedGames?: number;
                won?: number;
                draw?: number;
                lost?: number;
                points?: number;
                goalsFor?: number;
                goalsAgainst?: number;
                goalDifference?: number;
                form?: string | null;
                team?: { name?: string; shortName?: string };
              }>;
            }>;
          };
          const totalTable = stJson.standings?.find((s) => s.type === 'TOTAL')?.table ?? [];
          const slug = FOOTBALL_DATA_COMPETITIONS[code];
          for (const row of totalTable) {
            const teamName = row.team?.shortName || row.team?.name;
            if (!teamName || !row.playedGames || row.playedGames <= 0) continue;
            standings.push({
              competitionSlug: slug,
              teamKey: normalizeTeamKey(teamName),
              teamName,
              rank: row.position ?? 0,
              played: row.playedGames,
              wins: row.won ?? 0,
              draws: row.draw ?? 0,
              losses: row.lost ?? 0,
              goalsFor: row.goalsFor ?? 0,
              goalsAgainst: row.goalsAgainst ?? 0,
              goalDiff: row.goalDifference ?? 0,
              points: row.points ?? 0,
              form: parseEnglishFormString(row.form),
              sourceName: 'Football-Data.org',
            });
          }
        } catch {
          // Keep partial standings from other sources
        }
      }
    }

    return {
      sourceId: 'football-data',
      sourceName: 'Football-Data.org (v4)',
      freeTier: 'Gratuit sans CB (actif)',
      configured: true,
      ok: true,
      matches,
      standings,
      error: null,
    };
  } catch (e) {
    return {
      sourceId: 'football-data',
      sourceName: 'Football-Data.org (v4)',
      freeTier: 'Gratuit sans CB (actif)',
      configured: true,
      ok: false,
      matches,
      standings,
      error: e instanceof Error ? e.message : 'Erreur Football-Data.org',
    };
  }
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractImageFromRssItem(itemXml: string): string | null {
  const enclosure = itemXml.match(/<enclosure[^>]+url=["']([^"']+)["']/i)?.[1];
  const media = itemXml.match(/<media:content[^>]+url=["']([^"']+)["']/i)?.[1];
  const candidate = enclosure || media || null;
  if (candidate && isSafePublicHttpUrl(candidate)) {
    return candidate;
  }
  return null;
}

function parseRssFeed(
  xml: string,
  sourceName: string
): Array<NewsArticle & { publishedTs: number }> {
  const items = xml.match(/<item[\s\S]*?<\/item>/gi) ?? [];
  const results: Array<NewsArticle & { publishedTs: number }> = [];

  for (const itemXml of items.slice(0, 10)) {
    const title = decodeXmlEntities(itemXml.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '');
    if (!title) continue;

    const description = decodeXmlEntities(
      itemXml.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ?? ''
    );
    const rawLink = decodeXmlEntities(itemXml.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? '');
    const safeUrl = rawLink && isSafePublicHttpUrl(rawLink) ? rawLink : null;
    const pubDateRaw = decodeXmlEntities(
      itemXml.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? ''
    );
    const rawCategory = decodeXmlEntities(
      itemXml.match(/<category>([\s\S]*?)<\/category>/i)?.[1] ?? ''
    );

    const parsedDate = pubDateRaw ? new Date(pubDateRaw) : null;
    const validDate = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
    const publishedAt = new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Paris',
    }).format(validDate);

    const lowerTitle = `${title} ${rawCategory}`.toLowerCase();
    const category = lowerTitle.includes('ligue 1') || lowerTitle.includes('psg') || lowerTitle.includes('om') || lowerTitle.includes('ol')
      ? 'Ligue 1'
      : lowerTitle.includes('mercato') || lowerTitle.includes('transfert')
      ? 'Mercato'
      : lowerTitle.includes('bleus') || lowerTitle.includes('équipe de france')
      ? 'Équipe de France'
      : 'Football Europe';

    const id = crypto
      .createHash('sha256')
      .update(`${sourceName}::${safeUrl ?? title}`)
      .digest('hex')
      .slice(0, 16);

    results.push({
      id,
      title,
      excerpt: description || 'Consultez l’article complet sur le site de la source officielle.',
      category,
      publishedAt,
      publishedTs: validDate.getTime(),
      readTime: null,
      author: sourceName,
      imagePath: extractImageFromRssItem(itemXml),
      imageAlt: title,
      url: safeUrl,
      paragraphs: description ? [description] : [],
      sourceName,
    });
  }

  return results;
}

export async function fetchFreeFrenchSportsNews(): Promise<{
  articles: Array<NewsArticle & { publishedTs: number }>;
  sourcesOk: string[];
}> {
  const customFeed = process.env.SPORTS_NEWS_FEED_URL?.trim();
  const feeds: Array<{ name: string; url: string }> = [];

  if (customFeed && isSafePublicHttpUrl(customFeed)) {
    try {
      feeds.push({ name: new URL(customFeed).hostname, url: customFeed });
    } catch {
      // Ignore invalid custom URL
    }
  } else {
    feeds.push(...DEFAULT_FRENCH_RSS_FEEDS);
  }

  const allArticles: Array<NewsArticle & { publishedTs: number }> = [];
  const sourcesOk: string[] = [];

  await Promise.all(
    feeds.map(async (feed) => {
      try {
        const res = await fetch(feed.url, {
          headers: {
            Accept: 'application/rss+xml, application/xml, text/xml, application/json',
            'User-Agent': 'BrunoGagnant/2.0',
          },
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) return;
        const xml = await res.text();
        const parsed = parseRssFeed(xml, feed.name);
        if (parsed.length > 0) {
          sourcesOk.push(feed.name);
          allArticles.push(...parsed);
        }
      } catch {
        // Ignore transient RSS feed timeout
      }
    })
  );

  // Deduplicate by normalized title
  const seenTitles = new Set<string>();
  const deduped = allArticles
    .sort((a, b) => b.publishedTs - a.publishedTs)
    .filter((art) => {
      const key = art.title.toLowerCase().slice(0, 60);
      if (seenTitles.has(key)) return false;
      seenTitles.add(key);
      return true;
    });

  return { articles: deduped.slice(0, 24), sourcesOk };
}
