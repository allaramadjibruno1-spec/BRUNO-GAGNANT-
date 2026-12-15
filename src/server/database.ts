import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import type {
  AutomationStats,
  FormResult,
  LeagueCategory,
  MarketPredictionItem,
  MatchAutoAnalysis,
  MatchLifecycleStatus,
  MatchPrediction,
  NewsArticle,
  PredictionEvaluationStatus,
  SecurityAuditLogEntry,
  TeamStandingSnapshot,
} from '../types.ts';
import {
  addDaysToParisDate,
  formatFrenchDateLabel,
  formatParisKickoff,
  getParisIsoDate,
  isSafePublicHttpsUrl,
  statusPriority,
} from './normalize.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DATA_DIR = path.resolve(__dirname, '..', '..', 'data');
export const DB_PATH = path.resolve(DATA_DIR, 'bruno_gagnant.db');

export function enforceDatabaseFilePermissions(): void {
  try {
    if (fs.existsSync(DATA_DIR)) {
      fs.chmodSync(DATA_DIR, 0o700);
    }
  } catch {
    // Ignore on filesystems that disallow chmod
  }
  for (const suffix of ['', '-wal', '-shm']) {
    const filePath = `${DB_PATH}${suffix}`;
    try {
      if (fs.existsSync(filePath)) {
        fs.chmodSync(filePath, 0o600);
      }
    } catch {
      // Ignore on filesystems that disallow chmod
    }
  }
}

export interface RawMatchInput {
  id: string;
  parisDate: string;
  utcDate: string;
  competitionSlug: string;
  competitionLabel: string;
  league: Exclude<LeagueCategory, 'Toutes'>;
  stadium: string | null;
  homeTeam: string;
  awayTeam: string;
  homeLogo?: string | null;
  awayLogo?: string | null;
  homeKey: string;
  awayKey: string;
  statusCode: MatchLifecycleStatus;
  matchStatus: string;
  clock: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homeForm: FormResult[] | null;
  awayForm: FormResult[] | null;
  sourceName: string;
  sourcePriority: number;
}

export interface StoredStandingInput extends TeamStandingSnapshot {
  teamKey: string;
}

export interface StoredPredictionInput {
  matchId: string;
  lockedBeforeKickoff: boolean;
  sufficientData: boolean;
  insufficiencyReason: string | null;
  homeWinProb: number | null;
  drawProb: number | null;
  awayWinProb: number | null;
  expectedHomeGoals: number | null;
  expectedAwayGoals: number | null;
  primaryPick: string | null;
  primaryMarket: string | null;
  confidenceScore: number | null;
  confidenceLevel: 'Élevée' | 'Modérée' | 'Prudence' | null;
  markets: MarketPredictionItem[];
  tacticalAnalysis: string[];
  homeStats: TeamStandingSnapshot | null;
  awayStats: TeamStandingSnapshot | null;
  overallEvaluation: PredictionEvaluationStatus;
}

export interface SyncRunRecord {
  runType: 'full' | 'live' | 'manual';
  startedAt: string;
  finishedAt: string;
  status: 'ok' | 'partial' | 'error';
  sourcesOk: string[];
  sourcesFailed: string[];
  matchesSynced: number;
  newMatchesDetected: number;
  predictionsGenerated: number;
  resultsVerified: number;
  summaryMessage: string;
}

let dbInstance: DatabaseSync | null = null;
const onCloseCallbacks: Array<() => void> = [];

export function registerOnDatabaseClose(cb: () => void): void {
  onCloseCallbacks.push(cb);
}

export function closeDatabase(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // Ignore close error if already closed
    }
    dbInstance = null;
  }
  for (const cb of onCloseCallbacks) {
    try {
      cb();
    } catch {
      // Ignore callback error
    }
  }
}

export interface WalCheckpointResult {
  ok: boolean;
  busy: number;
  logFrames: number;
  checkpointedFrames: number;
}

/**
 * Safely checkpoints committed WAL frames back into the primary SQLite database file
 * and truncates the -wal file when no active reader/writer holds a lock.
 * Never throws or interrupts ongoing transactions.
 */
export function checkpointDatabaseWal(): WalCheckpointResult {
  try {
    const db = getDatabase();
    const row = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as
      | { busy?: number; log?: number; checkpointed?: number }
      | undefined;
    enforceDatabaseFilePermissions();
    const busy = Number(row?.busy ?? 0);
    return {
      ok: busy === 0,
      busy,
      logFrames: Number(row?.log ?? 0),
      checkpointedFrames: Number(row?.checkpointed ?? 0),
    };
  } catch {
    return { ok: false, busy: 1, logFrames: 0, checkpointedFrames: 0 };
  }
}

export function getDatabase(): DatabaseSync {
  if (dbInstance) return dbInstance;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  enforceDatabaseFilePermissions();

  db.exec(`
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      paris_date TEXT NOT NULL,
      utc_date TEXT NOT NULL,
      competition_slug TEXT NOT NULL,
      competition_label TEXT NOT NULL,
      league_category TEXT NOT NULL,
      stadium TEXT,
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      home_key TEXT NOT NULL,
      away_key TEXT NOT NULL,
      status_code TEXT NOT NULL,
      status_label TEXT NOT NULL,
      clock TEXT,
      home_score INTEGER,
      away_score INTEGER,
      home_form_json TEXT,
      away_form_json TEXT,
      sources_json TEXT NOT NULL,
      source_priority INTEGER NOT NULL DEFAULT 1,
      first_seen_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_matches_paris_date ON matches(paris_date);
    CREATE INDEX IF NOT EXISTS idx_matches_status ON matches(status_code);
    CREATE INDEX IF NOT EXISTS idx_matches_comp ON matches(competition_slug);

    CREATE TABLE IF NOT EXISTS team_standings (
      competition_slug TEXT NOT NULL,
      team_key TEXT NOT NULL,
      team_name TEXT NOT NULL,
      rank INTEGER NOT NULL,
      played INTEGER NOT NULL,
      wins INTEGER NOT NULL,
      draws INTEGER NOT NULL,
      losses INTEGER NOT NULL,
      goals_for INTEGER NOT NULL,
      goals_against INTEGER NOT NULL,
      goal_diff INTEGER NOT NULL,
      points INTEGER NOT NULL,
      form_json TEXT,
      source_name TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (competition_slug, team_key)
    );

    CREATE TABLE IF NOT EXISTS predictions (
      match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
      locked_before_kickoff INTEGER NOT NULL DEFAULT 0,
      sufficient_data INTEGER NOT NULL DEFAULT 0,
      insufficiency_reason TEXT,
      home_win_prob REAL,
      draw_prob REAL,
      away_win_prob REAL,
      expected_home_goals REAL,
      expected_away_goals REAL,
      primary_pick TEXT,
      primary_market TEXT,
      confidence_score INTEGER,
      confidence_level TEXT,
      markets_json TEXT NOT NULL,
      analysis_json TEXT NOT NULL,
      home_stats_json TEXT,
      away_stats_json TEXT,
      overall_evaluation TEXT NOT NULL DEFAULT 'unavailable',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS news_articles (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      category TEXT NOT NULL,
      published_at TEXT NOT NULL,
      published_ts INTEGER NOT NULL,
      author TEXT,
      image_path TEXT,
      url TEXT,
      paragraphs_json TEXT NOT NULL,
      source_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_news_published_ts ON news_articles(published_ts DESC);

    CREATE TABLE IF NOT EXISTS sync_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_type TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL,
      status TEXT NOT NULL,
      sources_ok_json TEXT NOT NULL,
      sources_failed_json TEXT NOT NULL,
      matches_synced INTEGER NOT NULL,
      new_matches_detected INTEGER NOT NULL,
      predictions_generated INTEGER NOT NULL,
      results_verified INTEGER NOT NULL,
      summary_message TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      actor_user_id TEXT,
      actor_email TEXT,
      ip_address TEXT,
      target_id TEXT,
      outcome TEXT NOT NULL,
      details TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_created ON security_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_event ON security_audit_logs(event_type);
  `);

  // Safe additive migration for team logo columns (preserves all existing SQLite rows)
  const matchColumns = db
    .prepare('PRAGMA table_info(matches)')
    .all() as Array<{ name?: string }>;
  const existingCols = new Set(matchColumns.map((col) => String(col.name ?? '')));
  if (!existingCols.has('home_logo')) {
    db.exec('ALTER TABLE matches ADD COLUMN home_logo TEXT;');
  }
  if (!existingCols.has('away_logo')) {
    db.exec('ALTER TABLE matches ADD COLUMN away_logo TEXT;');
  }

  dbInstance = db;
  enforceDatabaseFilePermissions();
  return db;
}

export function recordSecurityAuditEvent(input: {
  eventType: string;
  actorUserId?: string | null;
  actorEmail?: string | null;
  ipAddress?: string | null;
  targetId?: string | null;
  outcome: 'ok' | 'blocked' | 'error';
  details?: string | null;
}): void {
  try {
    const db = getDatabase();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO security_audit_logs (
        event_type, actor_user_id, actor_email, ip_address, target_id, outcome, details, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      input.eventType.slice(0, 64),
      input.actorUserId ? input.actorUserId.slice(0, 64) : null,
      input.actorEmail ? input.actorEmail.slice(0, 120).toLowerCase() : null,
      input.ipAddress ? input.ipAddress.slice(0, 64) : null,
      input.targetId ? input.targetId.slice(0, 120) : null,
      input.outcome,
      input.details ? input.details.slice(0, 280) : null,
      now
    );

    // Keep audit table bounded to the latest 500 security events
    db.prepare(
      `DELETE FROM security_audit_logs
       WHERE id NOT IN (SELECT id FROM security_audit_logs ORDER BY id DESC LIMIT 500)`
    ).run();
  } catch {
    // Audit logging must never crash request handling
  }
}

export function listSecurityAuditLogs(limit = 60): SecurityAuditLogEntry[] {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, event_type, actor_user_id, actor_email, ip_address, target_id, outcome, details, created_at
       FROM security_audit_logs
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(safeLimit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: Number(r.id),
    eventType: String(r.event_type),
    actorUserId: r.actor_user_id ? String(r.actor_user_id) : null,
    actorEmail: r.actor_email ? String(r.actor_email) : null,
    ipAddress: r.ip_address ? String(r.ip_address) : null,
    targetId: r.target_id ? String(r.target_id) : null,
    outcome:
      r.outcome === 'blocked' || r.outcome === 'error'
        ? (r.outcome as 'blocked' | 'error')
        : 'ok',
    details: r.details ? String(r.details) : null,
    createdAt: String(r.created_at),
  }));
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function sanitizeLogoUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed && isSafePublicHttpsUrl(trimmed) ? trimmed : null;
}

export function upsertMatch(input: RawMatchInput): { isNew: boolean } {
  const db = getDatabase();
  const now = new Date().toISOString();
  const safeHomeLogo = sanitizeLogoUrl(input.homeLogo);
  const safeAwayLogo = sanitizeLogoUrl(input.awayLogo);

  const existing = db
    .prepare(
      `SELECT id, utc_date, competition_slug, competition_label, league_category, stadium,
              home_team, away_team, home_logo, away_logo, status_code, status_label, clock,
              home_score, away_score, home_form_json, away_form_json,
              sources_json, source_priority
       FROM matches WHERE id = ?`
    )
    .get(input.id) as Record<string, unknown> | undefined;

  if (!existing) {
    db.prepare(
      `INSERT INTO matches (
        id, paris_date, utc_date, competition_slug, competition_label, league_category,
        stadium, home_team, away_team, home_logo, away_logo, home_key, away_key,
        status_code, status_label, clock, home_score, away_score,
        home_form_json, away_form_json, sources_json, source_priority,
        first_seen_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      input.id,
      input.parisDate,
      input.utcDate,
      input.competitionSlug,
      input.competitionLabel,
      input.league,
      input.stadium,
      input.homeTeam,
      input.awayTeam,
      safeHomeLogo,
      safeAwayLogo,
      input.homeKey,
      input.awayKey,
      input.statusCode,
      input.matchStatus,
      input.clock,
      input.homeScore,
      input.awayScore,
      input.homeForm ? JSON.stringify(input.homeForm) : null,
      input.awayForm ? JSON.stringify(input.awayForm) : null,
      JSON.stringify([input.sourceName]),
      input.sourcePriority,
      now,
      now
    );
    return { isNew: true };
  }

  const prevSources = safeJsonParse<string[]>(existing.sources_json, []);
  const mergedSources = Array.from(new Set([...prevSources, input.sourceName]));

  const prevStatus = String(existing.status_code) as MatchLifecycleStatus;
  const prevPriority = Number(existing.source_priority ?? 0);
  const incomingStatusPrio = statusPriority(input.statusCode);
  const existingStatusPrio = statusPriority(prevStatus);
  // Advance lifecycle status (e.g. SCHEDULED -> LIVE -> FINISHED) from any source,
  // but when status priority is equal (e.g. LIVE -> LIVE), only allow equal/higher priority
  // sources to overwrite detailed live status/clock/score so lower-priority feeds never wipe ESPN clocks.
  const useNewStatus =
    incomingStatusPrio > existingStatusPrio ||
    (incomingStatusPrio === existingStatusPrio && input.sourcePriority >= prevPriority);
  const useNewMetadata = input.sourcePriority >= prevPriority;

  const nextStatusCode = useNewStatus ? input.statusCode : prevStatus;
  const nextStatusLabel = useNewStatus
    ? input.matchStatus
    : String(existing.status_label);
  const nextClock = useNewStatus
    ? input.clock
    : (existing.clock as string | null);

  const nextHomeScore =
    useNewStatus && input.homeScore !== null
      ? input.homeScore
      : (existing.home_score as number | null);
  const nextAwayScore =
    useNewStatus && input.awayScore !== null
      ? input.awayScore
      : (existing.away_score as number | null);

  const nextHomeLogo = safeHomeLogo ?? sanitizeLogoUrl(existing.home_logo as string | null);
  const nextAwayLogo = safeAwayLogo ?? sanitizeLogoUrl(existing.away_logo as string | null);

  const nextHomeForm =
    input.homeForm && input.homeForm.length > 0
      ? JSON.stringify(input.homeForm)
      : (existing.home_form_json as string | null);
  const nextAwayForm =
    input.awayForm && input.awayForm.length > 0
      ? JSON.stringify(input.awayForm)
      : (existing.away_form_json as string | null);

  db.prepare(
    `UPDATE matches SET
      utc_date = ?,
      competition_slug = ?,
      competition_label = ?,
      league_category = ?,
      stadium = ?,
      home_team = ?,
      away_team = ?,
      home_logo = ?,
      away_logo = ?,
      status_code = ?,
      status_label = ?,
      clock = ?,
      home_score = ?,
      away_score = ?,
      home_form_json = ?,
      away_form_json = ?,
      sources_json = ?,
      source_priority = ?,
      updated_at = ?
     WHERE id = ?`
  ).run(
    useNewMetadata ? input.utcDate : String(existing.utc_date),
    useNewMetadata ? input.competitionSlug : String(existing.competition_slug),
    useNewMetadata ? input.competitionLabel : String(existing.competition_label),
    useNewMetadata ? input.league : String(existing.league_category),
    input.stadium ?? (existing.stadium as string | null),
    useNewMetadata ? input.homeTeam : String(existing.home_team),
    useNewMetadata ? input.awayTeam : String(existing.away_team),
    nextHomeLogo,
    nextAwayLogo,
    nextStatusCode,
    nextStatusLabel,
    nextClock,
    nextHomeScore,
    nextAwayScore,
    nextHomeForm,
    nextAwayForm,
    JSON.stringify(mergedSources),
    Math.max(input.sourcePriority, Number(existing.source_priority ?? 0)),
    now,
    input.id
  );

  return { isNew: false };
}

export function upsertStanding(standing: StoredStandingInput): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO team_standings (
      competition_slug, team_key, team_name, rank, played, wins, draws, losses,
      goals_for, goals_against, goal_diff, points, form_json, source_name, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(competition_slug, team_key) DO UPDATE SET
      team_name = excluded.team_name,
      rank = excluded.rank,
      played = excluded.played,
      wins = excluded.wins,
      draws = excluded.draws,
      losses = excluded.losses,
      goals_for = excluded.goals_for,
      goals_against = excluded.goals_against,
      goal_diff = excluded.goal_diff,
      points = excluded.points,
      form_json = COALESCE(excluded.form_json, team_standings.form_json),
      source_name = excluded.source_name,
      updated_at = excluded.updated_at`
  ).run(
    standing.competitionSlug,
    standing.teamKey,
    standing.teamName,
    standing.rank,
    standing.played,
    standing.wins,
    standing.draws,
    standing.losses,
    standing.goalsFor,
    standing.goalsAgainst,
    standing.goalDiff,
    standing.points,
    standing.form ? JSON.stringify(standing.form) : null,
    standing.sourceName,
    now
  );
}

export function getStandingForTeam(
  competitionSlug: string,
  teamKey: string
): TeamStandingSnapshot | null {
  const db = getDatabase();
  let row = db
    .prepare(
      `SELECT competition_slug, team_name, rank, played, wins, draws, losses,
              goals_for, goals_against, goal_diff, points, form_json, source_name
       FROM team_standings
       WHERE competition_slug = ? AND team_key = ?`
    )
    .get(competitionSlug, teamKey) as Record<string, unknown> | undefined;

  // Fallback for European cup matches (e.g. Champions League): check domestic league stats if cup standing absent
  if (!row) {
    row = db
      .prepare(
        `SELECT competition_slug, team_name, rank, played, wins, draws, losses,
                goals_for, goals_against, goal_diff, points, form_json, source_name
         FROM team_standings
         WHERE team_key = ?
         ORDER BY played DESC
         LIMIT 1`
      )
      .get(teamKey) as Record<string, unknown> | undefined;
  }

  if (!row) return null;

  return {
    competitionSlug: String(row.competition_slug),
    teamName: String(row.team_name),
    rank: Number(row.rank),
    played: Number(row.played),
    wins: Number(row.wins),
    draws: Number(row.draws),
    losses: Number(row.losses),
    goalsFor: Number(row.goals_for),
    goalsAgainst: Number(row.goals_against),
    goalDiff: Number(row.goal_diff),
    points: Number(row.points),
    form: safeJsonParse<FormResult[] | null>(row.form_json, null),
    sourceName: String(row.source_name),
  };
}

export function getStandingsByCompetition(competitionSlug: string): TeamStandingSnapshot[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT competition_slug, team_name, rank, played, wins, draws, losses,
              goals_for, goals_against, goal_diff, points, form_json, source_name
       FROM team_standings
       WHERE competition_slug = ?
       ORDER BY rank ASC, points DESC, goal_diff DESC`
    )
    .all(competitionSlug) as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    competitionSlug: String(row.competition_slug),
    teamName: String(row.team_name),
    rank: Number(row.rank),
    played: Number(row.played),
    wins: Number(row.wins),
    draws: Number(row.draws),
    losses: Number(row.losses),
    goalsFor: Number(row.goals_for),
    goalsAgainst: Number(row.goals_against),
    goalDiff: Number(row.goal_diff),
    points: Number(row.points),
    form: safeJsonParse<FormResult[] | null>(row.form_json, null),
    sourceName: String(row.source_name),
  }));
}

export function getCompetitionAverageGoalsPerTeam(competitionSlug: string): number | null {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT SUM(goals_for) as total_goals, SUM(played) as total_played, COUNT(*) as team_count
       FROM team_standings
       WHERE competition_slug = ? AND played > 0`
    )
    .get(competitionSlug) as Record<string, unknown> | undefined;

  if (!row || Number(row.team_count ?? 0) < 4 || Number(row.total_played ?? 0) === 0) {
    return null;
  }
  return Number(row.total_goals) / Number(row.total_played);
}

export function getStoredPredictionRow(matchId: string): {
  lockedBeforeKickoff: boolean;
  sufficientData: boolean;
  primaryPick: string | null;
  primaryMarket: string | null;
  markets: MarketPredictionItem[];
  overallEvaluation: PredictionEvaluationStatus;
} | null {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT locked_before_kickoff, sufficient_data, primary_pick, primary_market,
              markets_json, overall_evaluation
       FROM predictions WHERE match_id = ?`
    )
    .get(matchId) as Record<string, unknown> | undefined;

  if (!row) return null;
  return {
    lockedBeforeKickoff: Boolean(row.locked_before_kickoff),
    sufficientData: Boolean(row.sufficient_data),
    primaryPick: (row.primary_pick as string | null) ?? null,
    primaryMarket: (row.primary_market as string | null) ?? null,
    markets: safeJsonParse<MarketPredictionItem[]>(row.markets_json, []),
    overallEvaluation: String(row.overall_evaluation) as PredictionEvaluationStatus,
  };
}

export function upsertPrediction(input: StoredPredictionInput): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO predictions (
      match_id, locked_before_kickoff, sufficient_data, insufficiency_reason,
      home_win_prob, draw_prob, away_win_prob, expected_home_goals, expected_away_goals,
      primary_pick, primary_market, confidence_score, confidence_level,
      markets_json, analysis_json, home_stats_json, away_stats_json,
      overall_evaluation, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(match_id) DO UPDATE SET
      locked_before_kickoff = MAX(predictions.locked_before_kickoff, excluded.locked_before_kickoff),
      sufficient_data = excluded.sufficient_data,
      insufficiency_reason = excluded.insufficiency_reason,
      home_win_prob = excluded.home_win_prob,
      draw_prob = excluded.draw_prob,
      away_win_prob = excluded.away_win_prob,
      expected_home_goals = excluded.expected_home_goals,
      expected_away_goals = excluded.expected_away_goals,
      primary_pick = excluded.primary_pick,
      primary_market = excluded.primary_market,
      confidence_score = excluded.confidence_score,
      confidence_level = excluded.confidence_level,
      markets_json = excluded.markets_json,
      analysis_json = excluded.analysis_json,
      home_stats_json = excluded.home_stats_json,
      away_stats_json = excluded.away_stats_json,
      overall_evaluation = excluded.overall_evaluation,
      updated_at = excluded.updated_at`
  ).run(
    input.matchId,
    input.lockedBeforeKickoff ? 1 : 0,
    input.sufficientData ? 1 : 0,
    input.insufficiencyReason,
    input.homeWinProb,
    input.drawProb,
    input.awayWinProb,
    input.expectedHomeGoals,
    input.expectedAwayGoals,
    input.primaryPick,
    input.primaryMarket,
    input.confidenceScore,
    input.confidenceLevel,
    JSON.stringify(input.markets),
    JSON.stringify(input.tacticalAnalysis),
    input.homeStats ? JSON.stringify(input.homeStats) : null,
    input.awayStats ? JSON.stringify(input.awayStats) : null,
    input.overallEvaluation,
    now,
    now
  );
}

export function updatePredictionEvaluationOnly(
  matchId: string,
  markets: MarketPredictionItem[],
  overallEvaluation: PredictionEvaluationStatus
): void {
  const db = getDatabase();
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE predictions
     SET markets_json = ?, overall_evaluation = ?, updated_at = ?
     WHERE match_id = ?`
  ).run(JSON.stringify(markets), overallEvaluation, now, matchId);
}

function mapMatchRow(row: Record<string, unknown>): MatchPrediction {
  const sufficient = Boolean(row.sufficient_data);
  const analysis: MatchAutoAnalysis = {
    sufficientData: sufficient,
    insufficiencyReason:
      (row.insufficiency_reason as string | null) ??
      (sufficient
        ? null
        : 'Données statistiques insuffisantes pour établir un pronostic vérifiable.'),
    lockedBeforeKickoff: Boolean(row.locked_before_kickoff),
    homeWinProb:
      row.home_win_prob !== null && row.home_win_prob !== undefined
        ? Number(row.home_win_prob)
        : null,
    drawProb:
      row.draw_prob !== null && row.draw_prob !== undefined ? Number(row.draw_prob) : null,
    awayWinProb:
      row.away_win_prob !== null && row.away_win_prob !== undefined
        ? Number(row.away_win_prob)
        : null,
    expectedHomeGoals:
      row.expected_home_goals !== null && row.expected_home_goals !== undefined
        ? Number(row.expected_home_goals)
        : null,
    expectedAwayGoals:
      row.expected_away_goals !== null && row.expected_away_goals !== undefined
        ? Number(row.expected_away_goals)
        : null,
    primaryPick: (row.primary_pick as string | null) ?? null,
    primaryMarket: (row.primary_market as string | null) ?? null,
    confidenceScore:
      row.confidence_score !== null && row.confidence_score !== undefined
        ? Number(row.confidence_score)
        : null,
    confidenceLevel:
      (row.confidence_level as 'Élevée' | 'Modérée' | 'Prudence' | null) ?? null,
    markets: safeJsonParse<MarketPredictionItem[]>(row.markets_json, []),
    tacticalAnalysis: safeJsonParse<string[]>(row.analysis_json, []),
    homeStats: safeJsonParse<TeamStandingSnapshot | null>(row.home_stats_json, null),
    awayStats: safeJsonParse<TeamStandingSnapshot | null>(row.away_stats_json, null),
    overallEvaluation:
      (row.overall_evaluation as PredictionEvaluationStatus | null) ?? 'unavailable',
  };

  const parisDate = String(row.paris_date);
  const utcDate = String(row.utc_date);

  return {
    id: String(row.id),
    parisDate,
    utcDate,
    dateLabel: formatFrenchDateLabel(parisDate),
    kickoff: formatParisKickoff(utcDate),
    league: String(row.league_category) as Exclude<LeagueCategory, 'Toutes'>,
    competitionSlug: String(row.competition_slug),
    competitionLabel: String(row.competition_label),
    stadium: (row.stadium as string | null) ?? null,
    homeTeam: String(row.home_team),
    awayTeam: String(row.away_team),
    homeLogo: sanitizeLogoUrl(row.home_logo as string | null),
    awayLogo: sanitizeLogoUrl(row.away_logo as string | null),
    statusCode: String(row.status_code) as MatchLifecycleStatus,
    matchStatus: String(row.status_label),
    clock: (row.clock as string | null) ?? null,
    homeScore:
      row.home_score !== null && row.home_score !== undefined ? Number(row.home_score) : null,
    awayScore:
      row.away_score !== null && row.away_score !== undefined ? Number(row.away_score) : null,
    homeForm: safeJsonParse<FormResult[] | null>(row.home_form_json, null),
    awayForm: safeJsonParse<FormResult[] | null>(row.away_form_json, null),
    sources: safeJsonParse<string[]>(row.sources_json, []),
    analysis,
    updatedAt: String(row.updated_at),
  };
}

export function queryMatchesByDateRange(
  startParisDate: string,
  endParisDate: string
): MatchPrediction[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT m.*,
              p.locked_before_kickoff, p.sufficient_data, p.insufficiency_reason,
              p.home_win_prob, p.draw_prob, p.away_win_prob,
              p.expected_home_goals, p.expected_away_goals,
              p.primary_pick, p.primary_market, p.confidence_score, p.confidence_level,
              p.markets_json, p.analysis_json, p.home_stats_json, p.away_stats_json,
              p.overall_evaluation
       FROM matches m
       LEFT JOIN predictions p ON p.match_id = m.id
       WHERE m.paris_date >= ? AND m.paris_date <= ?
       ORDER BY m.paris_date ASC, m.utc_date ASC`
    )
    .all(startParisDate, endParisDate) as Array<Record<string, unknown>>;

  return rows.map(mapMatchRow);
}

export function queryLiveMatches(
  startParisDate: string,
  endParisDate: string
): MatchPrediction[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT m.*,
              p.locked_before_kickoff, p.sufficient_data, p.insufficiency_reason,
              p.home_win_prob, p.draw_prob, p.away_win_prob,
              p.expected_home_goals, p.expected_away_goals,
              p.primary_pick, p.primary_market, p.confidence_score, p.confidence_level,
              p.markets_json, p.analysis_json, p.home_stats_json, p.away_stats_json,
              p.overall_evaluation
       FROM matches m
       LEFT JOIN predictions p ON p.match_id = m.id
       WHERE m.status_code = 'LIVE'
         AND m.paris_date >= ?
         AND m.paris_date <= ?
       ORDER BY m.utc_date ASC`
    )
    .all(startParisDate, endParisDate) as Array<Record<string, unknown>>;

  return rows.map(mapMatchRow);
}

export function hasActiveLiveOrKickoffWindowMatches(nowMs: number = Date.now()): boolean {
  const db = getDatabase();
  const yesterday = addDaysToParisDate(-1);
  const today = getParisIsoDate();
  const rows = db
    .prepare(
      `SELECT status_code, utc_date
       FROM matches
       WHERE paris_date >= ? AND paris_date <= ?
         AND status_code IN ('LIVE', 'SCHEDULED')`
    )
    .all(yesterday, today) as Array<{ status_code?: string; utc_date?: string }>;

  for (const row of rows) {
    if (row.status_code === 'LIVE') return true;
    const kickoffMs = row.utc_date ? Date.parse(String(row.utc_date)) : Number.NaN;
    if (
      Number.isFinite(kickoffMs) &&
      nowMs >= kickoffMs - 10 * 60 * 1000 &&
      nowMs <= kickoffMs + 135 * 60 * 1000
    ) {
      return true;
    }
  }
  return false;
}

export function queryFinishedMatchesByDateRange(
  startParisDate: string,
  endParisDate: string
): MatchPrediction[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT m.*,
              p.locked_before_kickoff, p.sufficient_data, p.insufficiency_reason,
              p.home_win_prob, p.draw_prob, p.away_win_prob,
              p.expected_home_goals, p.expected_away_goals,
              p.primary_pick, p.primary_market, p.confidence_score, p.confidence_level,
              p.markets_json, p.analysis_json, p.home_stats_json, p.away_stats_json,
              p.overall_evaluation
       FROM matches m
       LEFT JOIN predictions p ON p.match_id = m.id
       WHERE m.paris_date >= ?
         AND m.paris_date <= ?
         AND m.status_code = 'FINISHED'
         AND m.home_score IS NOT NULL
         AND m.away_score IS NOT NULL
       ORDER BY m.paris_date DESC, m.utc_date DESC`
    )
    .all(startParisDate, endParisDate) as Array<Record<string, unknown>>;

  return rows.map(mapMatchRow);
}

export function getPastFinishedDateSummary(
  startParisDate: string,
  endParisDate: string
): Record<string, number> {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT paris_date, COUNT(*) as match_count
       FROM matches
       WHERE paris_date >= ?
         AND paris_date <= ?
         AND status_code = 'FINISHED'
         AND home_score IS NOT NULL
         AND away_score IS NOT NULL
       GROUP BY paris_date`
    )
    .all(startParisDate, endParisDate) as Array<{ paris_date?: string; match_count?: number }>;

  const counts: Record<string, number> = {};
  for (const row of rows) {
    if (row.paris_date) {
      counts[String(row.paris_date)] = Number(row.match_count ?? 0);
    }
  }
  return counts;
}

export function queryMatchesByIds(ids: string[]): MatchPrediction[] {
  const cleanIds = ids
    .filter((id) => typeof id === 'string' && /^[a-z0-9_-]{4,140}$/i.test(id))
    .slice(0, 40);
  if (cleanIds.length === 0) return [];

  const db = getDatabase();
  const placeholders = cleanIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT m.*,
              p.locked_before_kickoff, p.sufficient_data, p.insufficiency_reason,
              p.home_win_prob, p.draw_prob, p.away_win_prob,
              p.expected_home_goals, p.expected_away_goals,
              p.primary_pick, p.primary_market, p.confidence_score, p.confidence_level,
              p.markets_json, p.analysis_json, p.home_stats_json, p.away_stats_json,
              p.overall_evaluation
       FROM matches m
       LEFT JOIN predictions p ON p.match_id = m.id
       WHERE m.id IN (${placeholders})
       ORDER BY m.paris_date ASC, m.utc_date ASC`
    )
    .all(...cleanIds) as Array<Record<string, unknown>>;

  return rows.map(mapMatchRow);
}

export function getAllMatchesForAnalysisWindow(
  startParisDate: string,
  endParisDate: string
): Array<{
  id: string;
  utcDate: string;
  competitionSlug: string;
  homeTeam: string;
  awayTeam: string;
  homeKey: string;
  awayKey: string;
  statusCode: MatchLifecycleStatus;
  homeScore: number | null;
  awayScore: number | null;
  homeForm: FormResult[] | null;
  awayForm: FormResult[] | null;
}> {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, utc_date, competition_slug, home_team, away_team, home_key, away_key,
              status_code, home_score, away_score, home_form_json, away_form_json
       FROM matches
       WHERE paris_date >= ? AND paris_date <= ?`
    )
    .all(startParisDate, endParisDate) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    utcDate: String(r.utc_date),
    competitionSlug: String(r.competition_slug),
    homeTeam: String(r.home_team),
    awayTeam: String(r.away_team),
    homeKey: String(r.home_key),
    awayKey: String(r.away_key),
    statusCode: String(r.status_code) as MatchLifecycleStatus,
    homeScore: r.home_score !== null && r.home_score !== undefined ? Number(r.home_score) : null,
    awayScore: r.away_score !== null && r.away_score !== undefined ? Number(r.away_score) : null,
    homeForm: safeJsonParse<FormResult[] | null>(r.home_form_json, null),
    awayForm: safeJsonParse<FormResult[] | null>(r.away_form_json, null),
  }));
}

export function upsertNewsArticles(articles: Array<NewsArticle & { publishedTs: number }>): void {
  const db = getDatabase();
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO news_articles (
      id, title, excerpt, category, published_at, published_ts,
      author, image_path, url, paragraphs_json, source_name, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      excerpt = excluded.excerpt,
      category = excluded.category,
      published_at = excluded.published_at,
      published_ts = excluded.published_ts,
      image_path = COALESCE(excluded.image_path, news_articles.image_path),
      url = excluded.url,
      paragraphs_json = excluded.paragraphs_json,
      source_name = excluded.source_name,
      updated_at = excluded.updated_at`
  );

  for (const a of articles) {
    stmt.run(
      a.id,
      a.title,
      a.excerpt,
      a.category,
      a.publishedAt,
      a.publishedTs,
      a.author,
      a.imagePath,
      a.url,
      JSON.stringify(a.paragraphs),
      a.sourceName,
      now
    );
  }

  db.exec(
    `DELETE FROM news_articles
     WHERE id NOT IN (
       SELECT id FROM news_articles
       ORDER BY published_ts DESC, updated_at DESC
       LIMIT 150
     )`
  );
}

export function queryLatestNews(limit = 24): NewsArticle[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, title, excerpt, category, published_at, author, image_path, url, paragraphs_json, source_name
       FROM news_articles
       ORDER BY published_ts DESC
       LIMIT ?`
    )
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    excerpt: String(r.excerpt),
    category: String(r.category),
    publishedAt: String(r.published_at),
    readTime: null,
    author: (r.author as string | null) ?? null,
    imagePath: (r.image_path as string | null) ?? null,
    imageAlt: String(r.title),
    url: (r.url as string | null) ?? null,
    paragraphs: safeJsonParse<string[]>(r.paragraphs_json, []),
    sourceName: String(r.source_name),
  }));
}

export function recordSyncRun(run: SyncRunRecord): void {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO sync_runs (
      run_type, started_at, finished_at, status,
      sources_ok_json, sources_failed_json,
      matches_synced, new_matches_detected, predictions_generated, results_verified, summary_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    run.runType,
    run.startedAt,
    run.finishedAt,
    run.status,
    JSON.stringify(run.sourcesOk),
    JSON.stringify(run.sourcesFailed),
    run.matchesSynced,
    run.newMatchesDetected,
    run.predictionsGenerated,
    run.resultsVerified,
    run.summaryMessage
  );

  // Keep sync_runs table bounded to the latest 60 runs
  db.prepare(
    `DELETE FROM sync_runs
     WHERE id NOT IN (SELECT id FROM sync_runs ORDER BY id DESC LIMIT 60)`
  ).run();
}

export function getLatestSyncRun(): {
  finishedAt: string;
  newMatchesDetected: number;
  sourcesOk: string[];
  sourcesFailed: string[];
} | null {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT finished_at, new_matches_detected, sources_ok_json, sources_failed_json
       FROM sync_runs
       ORDER BY id DESC
       LIMIT 1`
    )
    .get() as Record<string, unknown> | undefined;

  if (!row) return null;
  return {
    finishedAt: String(row.finished_at),
    newMatchesDetected: Number(row.new_matches_detected ?? 0),
    sourcesOk: safeJsonParse<string[]>(row.sources_ok_json, []),
    sourcesFailed: safeJsonParse<string[]>(row.sources_failed_json, []),
  };
}

export function getAutomationStats(): AutomationStats {
  const db = getDatabase();
  const today = getParisIsoDate();
  const tomorrow = addDaysToParisDate(1);
  const plus4 = addDaysToParisDate(4);

  const count = (sql: string, ...params: (string | number)[]): number => {
    const row = db.prepare(sql).get(...params) as { c?: number } | undefined;
    return Number(row?.c ?? 0);
  };

  const yesterday = addDaysToParisDate(-1);

  return {
    totalStoredMatches: count('SELECT COUNT(*) as c FROM matches'),
    liveMatchesCount: count(
      "SELECT COUNT(*) as c FROM matches WHERE status_code = 'LIVE' AND paris_date >= ? AND paris_date <= ?",
      yesterday,
      today
    ),
    todayMatchesCount: count('SELECT COUNT(*) as c FROM matches WHERE paris_date = ?', today),
    tomorrowMatchesCount: count('SELECT COUNT(*) as c FROM matches WHERE paris_date = ?', tomorrow),
    upcomingMatchesCount: count(
      'SELECT COUNT(*) as c FROM matches WHERE paris_date > ? AND paris_date <= ?',
      tomorrow,
      plus4
    ),
    predictionsGeneratedCount: count(
      'SELECT COUNT(*) as c FROM predictions WHERE sufficient_data = 1'
    ),
    verifiedPredictionsCount: count(
      "SELECT COUNT(*) as c FROM predictions WHERE overall_evaluation IN ('won', 'lost')"
    ),
    validatedPredictionsCount: count(
      "SELECT COUNT(*) as c FROM predictions WHERE overall_evaluation = 'won'"
    ),
    standingsTeamsCount: count('SELECT COUNT(*) as c FROM team_standings'),
    newsArticlesCount: count('SELECT COUNT(*) as c FROM news_articles'),
  };
}
