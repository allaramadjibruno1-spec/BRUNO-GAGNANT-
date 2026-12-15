import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  EligibleExactScoreMatch,
  ExactScoreConfidenceLevel,
  ExactScoreItem,
  ExactScorePerformanceStats,
  ExactScoresFeedResponse,
  ExactScoreStatus,
  LeagueCategory,
  MatchLifecycleStatus,
} from '../types.ts';
import { getDatabase, getLatestSyncRun } from './database.ts';
import {
  formatFrenchDateLabel,
  formatParisKickoff,
  mapCompetitionLabelFrench,
} from './normalize.ts';

const VALID_CONFIDENCE_LEVELS: ReadonlySet<ExactScoreConfidenceLevel> = new Set([
  'Élevée',
  'Modérée',
  'Prudence',
]);

const MAX_SCORE_VALUE = 15;
const MIN_ANALYSIS_LENGTH = 10;
const MAX_ANALYSIS_LENGTH = 1500;

interface ExactScoreJoinedRow {
  id: string;
  match_id: string;
  predicted_home_score: number;
  predicted_away_score: number;
  detailed_analysis: string;
  confidence_level: ExactScoreConfidenceLevel;
  confidence_score: number | null;
  status: ExactScoreStatus;
  locked_before_kickoff: number;
  created_by_uid: string;
  created_by_email: string;
  settled_at: string | null;
  created_at: string;
  updated_at: string;
  paris_date: string;
  utc_date: string;
  league_category: Exclude<LeagueCategory, 'Toutes'>;
  competition_slug: string;
  competition_label: string;
  home_team: string;
  away_team: string;
  home_logo: string | null;
  away_logo: string | null;
  status_code: MatchLifecycleStatus;
  status_label: string;
  clock: string | null;
  home_score: number | null;
  away_score: number | null;
}

interface MatchLookupRow {
  id: string;
  paris_date: string;
  utc_date: string;
  league_category: Exclude<LeagueCategory, 'Toutes'>;
  competition_slug: string;
  competition_label: string;
  home_team: string;
  away_team: string;
  home_logo: string | null;
  away_logo: string | null;
  status_code: MatchLifecycleStatus;
  status_label: string;
  clock: string | null;
  home_score: number | null;
  away_score: number | null;
}

export function ensureExactScoresTable(dbOverride?: DatabaseSync): void {
  const db = dbOverride ?? getDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS exact_score_predictions (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL UNIQUE,
      predicted_home_score INTEGER NOT NULL,
      predicted_away_score INTEGER NOT NULL,
      detailed_analysis TEXT NOT NULL,
      confidence_level TEXT NOT NULL,
      confidence_score INTEGER,
      status TEXT NOT NULL DEFAULT 'pending',
      locked_before_kickoff INTEGER NOT NULL DEFAULT 1,
      created_by_uid TEXT NOT NULL,
      created_by_email TEXT NOT NULL,
      settled_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_exact_scores_status ON exact_score_predictions(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_exact_scores_match ON exact_score_predictions(match_id);
  `);
}

function parseScoreInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value >= 0 && value <= MAX_SCORE_VALUE ? value : null;
  }
  if (typeof value === 'string' && /^\d{1,2}$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isInteger(parsed) && parsed >= 0 && parsed <= MAX_SCORE_VALUE ? parsed : null;
  }
  return null;
}

function parseConfidenceScore(
  value: unknown
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null };
  }
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d{1,3}$/.test(value.trim())
      ? Number.parseInt(value.trim(), 10)
      : Number.NaN;
  if (!Number.isInteger(num) || num < 1 || num > 95) {
    return {
      ok: false,
      error:
        'L’indice de confiance doit être un entier compris entre 1 % et 95 % (aucun score exact n’est garanti).',
    };
  }
  return { ok: true, value: num };
}

function parseConfidenceLevel(value: unknown): ExactScoreConfidenceLevel | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim() as ExactScoreConfidenceLevel;
  return VALID_CONFIDENCE_LEVELS.has(trimmed) ? trimmed : null;
}

function isMatchKickoffLocked(
  statusCode: MatchLifecycleStatus,
  utcDate: string,
  nowMs = Date.now()
): boolean {
  if (statusCode !== 'SCHEDULED') return true;
  const kickoffMs = Date.parse(utcDate);
  if (!Number.isFinite(kickoffMs)) return true;
  return kickoffMs <= nowMs;
}

/**
 * Automatically settles all pending exact-score predictions strictly from confirmed
 * official match results in the SQLite `matches` table.
 * - FINISHED with integer home_score & away_score => 'won' (exact match) or 'lost'
 * - POSTPONED => 'cancelled'
 */
export function settleExactScorePredictions(
  nowIso = new Date().toISOString(),
  dbOverride?: DatabaseSync
): {
  settledCount: number;
  wonCount: number;
  lostCount: number;
  cancelledCount: number;
} {
  ensureExactScoresTable(dbOverride);
  const db = dbOverride ?? getDatabase();

  const pendingRows = db
    .prepare(
      `
      SELECT
        es.id,
        es.predicted_home_score,
        es.predicted_away_score,
        m.status_code,
        m.home_score,
        m.away_score
      FROM exact_score_predictions es
      INNER JOIN matches m ON m.id = es.match_id
      WHERE es.status = 'pending'
      `
    )
    .all() as unknown as Array<{
    id: string;
    predicted_home_score: number;
    predicted_away_score: number;
    status_code: MatchLifecycleStatus;
    home_score: number | null;
    away_score: number | null;
  }>;

  let settledCount = 0;
  let wonCount = 0;
  let lostCount = 0;
  let cancelledCount = 0;

  const updateStmt = db.prepare(
    `
    UPDATE exact_score_predictions
    SET status = ?, settled_at = ?, updated_at = ?
    WHERE id = ? AND status = 'pending'
    `
  );

  for (const row of pendingRows) {
    if (
      row.status_code === 'FINISHED' &&
      Number.isInteger(row.home_score) &&
      Number.isInteger(row.away_score)
    ) {
      const nextStatus: ExactScoreStatus =
        row.home_score === row.predicted_home_score &&
        row.away_score === row.predicted_away_score
          ? 'won'
          : 'lost';
      const changes = updateStmt.run(nextStatus, nowIso, nowIso, row.id).changes;
      if (changes > 0) {
        settledCount += 1;
        if (nextStatus === 'won') wonCount += 1;
        else lostCount += 1;
      }
    } else if (row.status_code === 'POSTPONED') {
      const changes = updateStmt.run('cancelled', nowIso, nowIso, row.id).changes;
      if (changes > 0) {
        settledCount += 1;
        cancelledCount += 1;
      }
    }
  }

  return { settledCount, wonCount, lostCount, cancelledCount };
}

function mapJoinedRowToItem(
  row: ExactScoreJoinedRow,
  canAccessVip: boolean,
  nowMs: number
): ExactScoreItem {
  const kickoffLocked = isMatchKickoffLocked(row.status_code, row.utc_date, nowMs);
  const dateLabel = formatFrenchDateLabel(row.paris_date);
  const kickoff = formatParisKickoff(row.utc_date);
  const competitionLabel = mapCompetitionLabelFrench(row.competition_slug, row.competition_label);
  const scoreLabel = `${row.predicted_home_score} - ${row.predicted_away_score}`;

  if (!canAccessVip) {
    return {
      id: row.id,
      matchId: row.match_id,
      parisDate: row.paris_date,
      utcDate: row.utc_date,
      dateLabel,
      kickoff,
      league: row.league_category,
      competitionLabel,
      homeTeam: row.home_team,
      awayTeam: row.away_team,
      homeLogo: row.home_logo ?? null,
      awayLogo: row.away_logo ?? null,
      matchStatusCode: row.status_code,
      matchStatusLabel: row.status_label,
      matchClock: row.clock ?? null,
      actualHomeScore: row.home_score,
      actualAwayScore: row.away_score,
      status: row.status,
      locked: true,
      kickoffLocked,
      predictedHomeScore: null,
      predictedAwayScore: null,
      predictedScoreLabel: null,
      detailedAnalysis: null,
      confidenceLevel: null,
      confidenceScore: null,
      settledAt: row.settled_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  return {
    id: row.id,
    matchId: row.match_id,
    parisDate: row.paris_date,
    utcDate: row.utc_date,
    dateLabel,
    kickoff,
    league: row.league_category,
    competitionLabel,
    homeTeam: row.home_team,
    awayTeam: row.away_team,
    homeLogo: row.home_logo ?? null,
    awayLogo: row.away_logo ?? null,
    matchStatusCode: row.status_code,
    matchStatusLabel: row.status_label,
    matchClock: row.clock ?? null,
    actualHomeScore: row.home_score,
    actualAwayScore: row.away_score,
    status: row.status,
    locked: false,
    kickoffLocked,
    predictedHomeScore: row.predicted_home_score,
    predictedAwayScore: row.predicted_away_score,
    predictedScoreLabel: scoreLabel,
    detailedAnalysis: row.detailed_analysis,
    confidenceLevel: row.confidence_level,
    confidenceScore: row.confidence_score,
    settledAt: row.settled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function queryAllJoinedRows(dbOverride?: DatabaseSync): ExactScoreJoinedRow[] {
  ensureExactScoresTable(dbOverride);
  const db = dbOverride ?? getDatabase();
  return db
    .prepare(
      `
      SELECT
        es.id,
        es.match_id,
        es.predicted_home_score,
        es.predicted_away_score,
        es.detailed_analysis,
        es.confidence_level,
        es.confidence_score,
        es.status,
        es.locked_before_kickoff,
        es.created_by_uid,
        es.created_by_email,
        es.settled_at,
        es.created_at,
        es.updated_at,
        m.paris_date,
        m.utc_date,
        m.league_category,
        m.competition_slug,
        m.competition_label,
        m.home_team,
        m.away_team,
        m.home_logo,
        m.away_logo,
        m.status_code,
        m.status_label,
        m.clock,
        m.home_score,
        m.away_score
      FROM exact_score_predictions es
      INNER JOIN matches m ON m.id = es.match_id
      ORDER BY m.utc_date ASC
      `
    )
    .all() as unknown as ExactScoreJoinedRow[];
}

function computeStats(rows: ExactScoreJoinedRow[]): ExactScorePerformanceStats {
  let pending = 0;
  let won = 0;
  let lost = 0;
  let cancelled = 0;

  for (const row of rows) {
    if (row.status === 'pending') pending += 1;
    else if (row.status === 'won') won += 1;
    else if (row.status === 'lost') lost += 1;
    else if (row.status === 'cancelled') cancelled += 1;
  }

  const settled = won + lost;
  const winRatePct = settled > 0 ? Math.round((won / settled) * 1000) / 10 : null;

  return {
    total: rows.length,
    pending,
    won,
    lost,
    cancelled,
    settled,
    winRatePct,
  };
}

export function getExactScoresFeedForContext(
  context: {
    canAccessVip: boolean;
    viewerRole: 'visitor' | 'user' | 'admin';
    activePlanName: string | null;
  },
  dbOverride?: DatabaseSync
): ExactScoresFeedResponse {
  ensureExactScoresTable(dbOverride);
  settleExactScorePredictions(undefined, dbOverride);

  const rows = queryAllJoinedRows(dbOverride);
  const nowMs = Date.now();
  const stats = computeStats(rows);

  const activeRows = rows
    .filter((row) => row.status === 'pending')
    .sort((a, b) => a.utc_date.localeCompare(b.utc_date));

  const historyRows = rows
    .filter((row) => row.status !== 'pending')
    .sort((a, b) => {
      const aTime = a.settled_at ?? a.utc_date;
      const bTime = b.settled_at ?? b.utc_date;
      return bTime.localeCompare(aTime);
    });

  const latestSync = dbOverride ? null : getLatestSyncRun();

  return {
    status: 'connected',
    canAccessVip: context.canAccessVip,
    viewerRole: context.viewerRole,
    activePlanName: context.activePlanName,
    lastSyncAt: latestSync?.finishedAt ?? null,
    stats,
    activePredictions: activeRows.map((row) => mapJoinedRowToItem(row, context.canAccessVip, nowMs)),
    historyPredictions: historyRows.map((row) =>
      mapJoinedRowToItem(row, context.canAccessVip, nowMs)
    ),
  };
}

/**
 * Returns real upcoming SCHEDULED matches whose kickoff is still strictly in the future
 * and that do not yet have an exact-score prediction.
 */
export function listEligibleMatchesForExactScore(
  nowMs = Date.now(),
  dbOverride?: DatabaseSync
): EligibleExactScoreMatch[] {
  ensureExactScoresTable(dbOverride);
  const db = dbOverride ?? getDatabase();

  const rows = db
    .prepare(
      `
      SELECT
        m.id,
        m.paris_date,
        m.utc_date,
        m.league_category,
        m.competition_slug,
        m.competition_label,
        m.home_team,
        m.away_team,
        m.home_logo,
        m.away_logo,
        m.status_code,
        m.status_label,
        m.clock,
        m.home_score,
        m.away_score
      FROM matches m
      LEFT JOIN exact_score_predictions es ON es.match_id = m.id
      WHERE m.status_code = 'SCHEDULED'
        AND es.id IS NULL
      ORDER BY m.utc_date ASC
      LIMIT 120
      `
    )
    .all() as unknown as MatchLookupRow[];

  return rows
    .filter((row) => {
      const kickoffMs = Date.parse(row.utc_date);
      return Number.isFinite(kickoffMs) && kickoffMs > nowMs;
    })
    .map((row) => ({
      matchId: row.id,
      parisDate: row.paris_date,
      utcDate: row.utc_date,
      dateLabel: formatFrenchDateLabel(row.paris_date),
      kickoff: formatParisKickoff(row.utc_date),
      league: row.league_category,
      competitionLabel: mapCompetitionLabelFrench(row.competition_slug, row.competition_label),
      homeTeam: row.home_team,
      awayTeam: row.away_team,
      homeLogo: row.home_logo ?? null,
      awayLogo: row.away_logo ?? null,
    }));
}

export function createExactScorePrediction(
  input: {
    matchId: unknown;
    predictedHomeScore: unknown;
    predictedAwayScore: unknown;
    detailedAnalysis: unknown;
    confidenceLevel: unknown;
    confidenceScore?: unknown;
    adminUid: string;
    adminEmail: string;
    nowMs?: number;
  },
  dbOverride?: DatabaseSync
): { ok: true; item: ExactScoreItem } | { ok: false; statusCode: number; error: string } {
  ensureExactScoresTable(dbOverride);
  const db = dbOverride ?? getDatabase();
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const matchId = typeof input.matchId === 'string' ? input.matchId.trim() : '';
  if (!matchId || matchId.length > 140) {
    return { ok: false, statusCode: 400, error: 'Sélectionnez un match officiel valide.' };
  }

  const homeScore = parseScoreInteger(input.predictedHomeScore);
  const awayScore = parseScoreInteger(input.predictedAwayScore);
  if (homeScore === null || awayScore === null) {
    return {
      ok: false,
      statusCode: 400,
      error: `Le score exact doit contenir deux entiers compris entre 0 et ${MAX_SCORE_VALUE}.`,
    };
  }

  const detailedAnalysis =
    typeof input.detailedAnalysis === 'string' ? input.detailedAnalysis.trim() : '';
  if (
    detailedAnalysis.length < MIN_ANALYSIS_LENGTH ||
    detailedAnalysis.length > MAX_ANALYSIS_LENGTH
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: `L’analyse détaillée doit contenir entre ${MIN_ANALYSIS_LENGTH} et ${MAX_ANALYSIS_LENGTH} caractères.`,
    };
  }

  const confidenceLevel = parseConfidenceLevel(input.confidenceLevel);
  if (!confidenceLevel) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Niveau de confiance invalide (Élevée, Modérée ou Prudence requis).',
    };
  }

  const parsedConfidence = parseConfidenceScore(input.confidenceScore);
  if (!parsedConfidence.ok) {
    return { ok: false, statusCode: 400, error: parsedConfidence.error };
  }

  const matchRow = db
    .prepare(
      `
      SELECT
        id, paris_date, utc_date, league_category,
        competition_slug, competition_label, home_team, away_team,
        home_logo, away_logo, status_code, status_label, clock, home_score, away_score
      FROM matches
      WHERE id = ?
      `
    )
    .get(matchId) as unknown as MatchLookupRow | undefined;

  if (!matchRow) {
    return {
      ok: false,
      statusCode: 404,
      error: 'Match introuvable dans la base officielle. Aucun match fictif ne peut être ajouté.',
    };
  }

  if (matchRow.status_code !== 'SCHEDULED') {
    return {
      ok: false,
      statusCode: 400,
      error:
        'Impossible d’ajouter un score exact sur un match déjà commencé, terminé ou reporté.',
    };
  }

  const kickoffMs = Date.parse(matchRow.utc_date);
  if (!Number.isFinite(kickoffMs) || kickoffMs <= nowMs) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Coup d’envoi déjà dépassé : aucun pronostic rétroactif n’est autorisé.',
    };
  }

  const existing = db
    .prepare('SELECT id FROM exact_score_predictions WHERE match_id = ?')
    .get(matchId) as unknown as { id: string } | undefined;
  if (existing) {
    return {
      ok: false,
      statusCode: 409,
      error: 'Un pronostic de score exact existe déjà pour cette rencontre.',
    };
  }

  const id = `es_${crypto.randomBytes(8).toString('hex')}`;

  db.prepare(
    `
    INSERT INTO exact_score_predictions (
      id, match_id, predicted_home_score, predicted_away_score,
      detailed_analysis, confidence_level, confidence_score,
      status, locked_before_kickoff, created_by_uid, created_by_email,
      settled_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?, NULL, ?, ?)
    `
  ).run(
    id,
    matchRow.id,
    homeScore,
    awayScore,
    detailedAnalysis,
    confidenceLevel,
    parsedConfidence.value,
    input.adminUid,
    input.adminEmail,
    nowIso,
    nowIso
  );

  const createdRow = queryAllJoinedRows(dbOverride).find((r) => r.id === id);
  if (!createdRow) {
    return { ok: false, statusCode: 500, error: 'Impossible de relire le pronostic créé.' };
  }

  return {
    ok: true,
    item: mapJoinedRowToItem(createdRow, true, nowMs),
  };
}

export function updateExactScorePrediction(
  input: {
    id: string;
    predictedHomeScore?: unknown;
    predictedAwayScore?: unknown;
    detailedAnalysis?: unknown;
    confidenceLevel?: unknown;
    confidenceScore?: unknown;
    status?: unknown;
    nowMs?: number;
  },
  dbOverride?: DatabaseSync
): { ok: true; item: ExactScoreItem } | { ok: false; statusCode: number; error: string } {
  ensureExactScoresTable(dbOverride);
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  settleExactScorePredictions(nowIso, dbOverride);

  const db = dbOverride ?? getDatabase();
  const existing = queryAllJoinedRows(dbOverride).find((r) => r.id === input.id);
  if (!existing) {
    return { ok: false, statusCode: 404, error: 'Pronostic de score exact introuvable.' };
  }

  const kickoffLocked = isMatchKickoffLocked(existing.status_code, existing.utc_date, nowMs);

  let nextHomeScore = existing.predicted_home_score;
  let nextAwayScore = existing.predicted_away_score;

  if (input.predictedHomeScore !== undefined) {
    const parsedHome = parseScoreInteger(input.predictedHomeScore);
    if (parsedHome === null) {
      return {
        ok: false,
        statusCode: 400,
        error: `Score domicile invalide (entier entre 0 et ${MAX_SCORE_VALUE}).`,
      };
    }
    nextHomeScore = parsedHome;
  }

  if (input.predictedAwayScore !== undefined) {
    const parsedAway = parseScoreInteger(input.predictedAwayScore);
    if (parsedAway === null) {
      return {
        ok: false,
        statusCode: 400,
        error: `Score extérieur invalide (entier entre 0 et ${MAX_SCORE_VALUE}).`,
      };
    }
    nextAwayScore = parsedAway;
  }

  const scoreChanged =
    nextHomeScore !== existing.predicted_home_score ||
    nextAwayScore !== existing.predicted_away_score;

  if (scoreChanged && (kickoffLocked || existing.status !== 'pending')) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Le score exact est verrouillé dès le coup d’envoi et ne peut plus être modifié.',
    };
  }

  let nextAnalysis = existing.detailed_analysis;
  if (input.detailedAnalysis !== undefined) {
    const trimmed =
      typeof input.detailedAnalysis === 'string' ? input.detailedAnalysis.trim() : '';
    if (trimmed.length < MIN_ANALYSIS_LENGTH || trimmed.length > MAX_ANALYSIS_LENGTH) {
      return {
        ok: false,
        statusCode: 400,
        error: `L’analyse détaillée doit contenir entre ${MIN_ANALYSIS_LENGTH} et ${MAX_ANALYSIS_LENGTH} caractères.`,
      };
    }
    nextAnalysis = trimmed;
  }

  let nextConfidenceLevel = existing.confidence_level;
  if (input.confidenceLevel !== undefined) {
    const parsedLevel = parseConfidenceLevel(input.confidenceLevel);
    if (!parsedLevel) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Niveau de confiance invalide (Élevée, Modérée ou Prudence requis).',
      };
    }
    nextConfidenceLevel = parsedLevel;
  }

  let nextConfidenceScore = existing.confidence_score;
  if (input.confidenceScore !== undefined) {
    const parsedScore = parseConfidenceScore(input.confidenceScore);
    if (!parsedScore.ok) {
      return { ok: false, statusCode: 400, error: parsedScore.error };
    }
    nextConfidenceScore = parsedScore.value;
  }

  let nextStatus: ExactScoreStatus = existing.status;
  let nextSettledAt: string | null = existing.settled_at;

  if (input.status !== undefined && input.status !== existing.status) {
    if (input.status === 'won' || input.status === 'lost') {
      return {
        ok: false,
        statusCode: 400,
        error:
          'Les statuts Gagné et Perdu sont calculés automatiquement à partir du score final officiel uniquement.',
      };
    }
    if (input.status === 'cancelled') {
      if (existing.status !== 'pending' || existing.status_code === 'FINISHED') {
        return {
          ok: false,
          statusCode: 400,
          error: 'Un pronostic déjà réglé sur un match terminé ne peut pas être annulé.',
        };
      }
      nextStatus = 'cancelled';
      nextSettledAt = nowIso;
    } else {
      return {
        ok: false,
        statusCode: 400,
        error: 'Transition de statut non autorisée.',
      };
    }
  }

  db.prepare(
    `
    UPDATE exact_score_predictions
    SET
      predicted_home_score = ?,
      predicted_away_score = ?,
      detailed_analysis = ?,
      confidence_level = ?,
      confidence_score = ?,
      status = ?,
      settled_at = ?,
      updated_at = ?
    WHERE id = ?
    `
  ).run(
    nextHomeScore,
    nextAwayScore,
    nextAnalysis,
    nextConfidenceLevel,
    nextConfidenceScore,
    nextStatus,
    nextSettledAt,
    nowIso,
    existing.id
  );

  const updatedRow = queryAllJoinedRows(dbOverride).find((r) => r.id === existing.id);
  if (!updatedRow) {
    return { ok: false, statusCode: 500, error: 'Impossible de relire le pronostic modifié.' };
  }

  return {
    ok: true,
    item: mapJoinedRowToItem(updatedRow, true, nowMs),
  };
}

export function deleteExactScorePrediction(
  id: string,
  dbOverride?: DatabaseSync
): { ok: true; deletedId: string; matchId: string } | { ok: false; statusCode: number; error: string } {
  ensureExactScoresTable(dbOverride);
  const db = dbOverride ?? getDatabase();
  const existing = db
    .prepare('SELECT id, match_id FROM exact_score_predictions WHERE id = ?')
    .get(id) as unknown as { id: string; match_id: string } | undefined;

  if (!existing) {
    return { ok: false, statusCode: 404, error: 'Pronostic de score exact introuvable.' };
  }

  db.prepare('DELETE FROM exact_score_predictions WHERE id = ?').run(id);
  return { ok: true, deletedId: existing.id, matchId: existing.match_id };
}
