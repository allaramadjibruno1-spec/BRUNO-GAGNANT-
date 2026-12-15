import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SqliteBackupInfo } from '../types.ts';
import {
  DATA_DIR,
  DB_PATH,
  checkpointDatabaseWal,
  closeDatabase,
  enforceDatabaseFilePermissions,
  getDatabase,
} from './database.ts';
import { ensureVipTables } from './vipDatabase.ts';

export const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
export const RESTORE_CONFIRMATION_PHRASE = 'CONFIRMER RESTAURATION';
const MAX_RETAINED_BACKUPS = 10;
const AUTO_BACKUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // Every 6 hours
const BACKUP_FILENAME_REGEX = /^bruno_gagnant_\d{8}_\d{6}_[a-f0-9]{6}\.db$/;

const REQUIRED_RESTORE_TABLES = [
  'matches',
  'predictions',
  'team_standings',
  'news_articles',
  'users',
  'vip_subscriptions',
  'vip_payment_requests',
];

function ensureBackupsDir(): void {
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true, mode: 0o700 });
  }
  try {
    fs.chmodSync(BACKUPS_DIR, 0o700);
  } catch {
    // Ignore on restricted filesystems
  }
}

export function isValidBackupFilename(filename: string): boolean {
  return BACKUP_FILENAME_REGEX.test(filename);
}

export function resolveSafeBackupPath(filename: string): string | null {
  if (!isValidBackupFilename(filename)) return null;
  ensureBackupsDir();
  const resolved = path.resolve(BACKUPS_DIR, filename);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function buildBackupFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getUTCFullYear();
  const m = pad(now.getUTCMonth() + 1);
  const d = pad(now.getUTCDate());
  const hh = pad(now.getUTCHours());
  const mm = pad(now.getUTCMinutes());
  const ss = pad(now.getUTCSeconds());
  const suffix = crypto.randomBytes(3).toString('hex');
  return `bruno_gagnant_${y}${m}${d}_${hh}${mm}${ss}_${suffix}.db`;
}

function inspectSqliteFile(filePath: string): {
  integrityOk: boolean;
  hasRequiredTables: boolean;
  counts: SqliteBackupInfo['counts'];
} {
  let conn: DatabaseSync | null = null;
  try {
    conn = new DatabaseSync(filePath, { readOnly: true });
    const integrityRow = conn.prepare('PRAGMA integrity_check').get() as
      | { integrity_check?: string }
      | undefined;
    const integrityOk = integrityRow?.integrity_check === 'ok';

    const existingTables = new Set(
      (
        conn
          .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
          .all() as Array<{ name?: string }>
      ).map((r) => String(r.name ?? ''))
    );

    const hasRequiredTables = REQUIRED_RESTORE_TABLES.every((t) => existingTables.has(t));
    if (!integrityOk || !hasRequiredTables) {
      return { integrityOk, hasRequiredTables, counts: null };
    }

    const countTable = (table: string): number => {
      const row = conn!.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as
        | { c?: number }
        | undefined;
      return Number(row?.c ?? 0);
    };

    return {
      integrityOk: true,
      hasRequiredTables: true,
      counts: {
        matches: countTable('matches'),
        predictions: countTable('predictions'),
        team_standings: countTable('team_standings'),
        news_articles: countTable('news_articles'),
        users: countTable('users'),
        vip_subscriptions: countTable('vip_subscriptions'),
        vip_payment_requests: countTable('vip_payment_requests'),
      },
    };
  } catch {
    return { integrityOk: false, hasRequiredTables: false, counts: null };
  } finally {
    if (conn) {
      try {
        conn.close();
      } catch {
        // Ignore
      }
    }
  }
}

function pruneOldBackups(): void {
  ensureBackupsDir();
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => isValidBackupFilename(f))
    .map((f) => {
      const full = path.resolve(BACKUPS_DIR, f);
      const stat = fs.statSync(full);
      return { filename: f, full, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const old of files.slice(MAX_RETAINED_BACKUPS)) {
    try {
      fs.unlinkSync(old.full);
    } catch {
      // Ignore cleanup error
    }
  }
}

/**
 * Performs an atomic, online SQLite snapshot using VACUUM INTO without interrupting reads
 * and enforces 0600 permissions on the resulting standalone backup file.
 */
export function createSqliteBackup(): {
  ok: true;
  backup: SqliteBackupInfo;
} | {
  ok: false;
  error: string;
} {
  ensureBackupsDir();
  const filename = buildBackupFilename();
  const targetPath = resolveSafeBackupPath(filename);
  if (!targetPath) {
    return { ok: false, error: 'Nom de sauvegarde invalide.' };
  }

  try {
    const db = getDatabase();
    ensureVipTables();
    // VACUUM INTO creates a clean, consistent, compacted standalone SQLite file from WAL mode
    const escapedPath = targetPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}'`);

    try {
      fs.chmodSync(targetPath, 0o600);
    } catch {
      // Ignore on restricted filesystems
    }
    enforceDatabaseFilePermissions();

    const inspection = inspectSqliteFile(targetPath);
    if (!inspection.integrityOk || !inspection.hasRequiredTables) {
      try {
        fs.unlinkSync(targetPath);
      } catch {
        // Ignore
      }
      return { ok: false, error: 'La vérification d’intégrité de la sauvegarde a échoué.' };
    }

    const stat = fs.statSync(targetPath);
    pruneOldBackups();
    checkpointDatabaseWal();

    return {
      ok: true,
      backup: {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        integrityOk: true,
        counts: inspection.counts,
      },
    };
  } catch (err) {
    try {
      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
    } catch {
      // Ignore
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde SQLite.',
    };
  }
}

export function listSqliteBackups(): SqliteBackupInfo[] {
  ensureBackupsDir();
  const entries = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => isValidBackupFilename(f))
    .map((filename) => {
      const full = path.resolve(BACKUPS_DIR, filename);
      const stat = fs.statSync(full);
      const inspection = inspectSqliteFile(full);
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        integrityOk: inspection.integrityOk && inspection.hasRequiredTables,
        counts: inspection.counts,
        mtimeMs: stat.mtimeMs,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  return entries.map(({ mtimeMs: _ignored, ...rest }) => rest);
}

/**
 * Ensures at least one recent verified backup exists on startup and schedules periodic backups every 6 hours.
 */
let backupSchedulerStarted = false;

export function startAutomaticBackupScheduler(): void {
  if (backupSchedulerStarted) return;
  backupSchedulerStarted = true;

  try {
    const existing = listSqliteBackups();
    const newestMs = existing[0] ? new Date(existing[0].createdAt).getTime() : 0;
    if (!existing[0] || Date.now() - newestMs >= AUTO_BACKUP_INTERVAL_MS) {
      createSqliteBackup();
    }
  } catch {
    // Non-fatal on boot
  }

  const timer = setInterval(() => {
    createSqliteBackup();
  }, AUTO_BACKUP_INTERVAL_MS);
  timer.unref();
}

/**
 * Restores a verified SQLite backup onto the active database.
 * NEVER overwrites the active DB without exact confirmation phrase,
 * validates backup integrity first, creates an automatic pre-restore safety snapshot,
 * and rolls back automatically if reopening fails.
 */
export function restoreSqliteBackup(input: {
  filename: string;
  confirmPhrase: string;
}): {
  ok: true;
  restoredFilename: string;
  safetyBackupFilename: string;
  counts: SqliteBackupInfo['counts'];
} | {
  ok: false;
  error: string;
} {
  if (input.confirmPhrase.trim() !== RESTORE_CONFIRMATION_PHRASE) {
    return {
      ok: false,
      error: `Confirmation explicite requise : saisissez exactement "${RESTORE_CONFIRMATION_PHRASE}".`,
    };
  }

  const backupPath = resolveSafeBackupPath(input.filename);
  if (!backupPath || !fs.existsSync(backupPath)) {
    return { ok: false, error: 'Fichier de sauvegarde introuvable ou invalide.' };
  }

  const preCheck = inspectSqliteFile(backupPath);
  if (!preCheck.integrityOk || !preCheck.hasRequiredTables) {
    return {
      ok: false,
      error: 'Restauration refusée : le fichier sélectionné est corrompu ou incomplet.',
    };
  }

  // Always take a fresh pre-restore safety snapshot before touching the live DB
  const safety = createSqliteBackup();
  if (!safety.ok) {
    return {
      ok: false,
      error: `Impossible de créer la sauvegarde de sécurité préalable : ${safety.error}`,
    };
  }
  const safetyPath = resolveSafeBackupPath(safety.backup.filename)!;

  try {
    // Close active SQLite handle cleanly
    closeDatabase();

    // Remove stale WAL/SHM files before replacing primary DB file
    for (const suffix of ['-wal', '-shm']) {
      const walPath = `${DB_PATH}${suffix}`;
      if (fs.existsSync(walPath)) {
        fs.unlinkSync(walPath);
      }
    }

    // Copy verified backup into temporary sibling then rename atomically onto DB_PATH
    const tmpTarget = `${DB_PATH}.restoring`;
    fs.copyFileSync(backupPath, tmpTarget);
    try {
      fs.chmodSync(tmpTarget, 0o600);
    } catch {
      // Ignore
    }
    fs.renameSync(tmpTarget, DB_PATH);
    enforceDatabaseFilePermissions();

    // Reopen and verify live restored database immediately
    const reopened = getDatabase();
    ensureVipTables();
    const checkRow = reopened.prepare('PRAGMA integrity_check').get() as
      | { integrity_check?: string }
      | undefined;
    if (checkRow?.integrity_check !== 'ok') {
      throw new Error('Échec de la vérification après restauration.');
    }

    const postCheck = inspectSqliteFile(DB_PATH);
    return {
      ok: true,
      restoredFilename: input.filename,
      safetyBackupFilename: safety.backup.filename,
      counts: postCheck.counts,
    };
  } catch (err) {
    // Roll back immediately from pre-restore safety backup
    try {
      closeDatabase();
      for (const suffix of ['-wal', '-shm']) {
        const walPath = `${DB_PATH}${suffix}`;
        if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      }
      fs.copyFileSync(safetyPath, DB_PATH);
      enforceDatabaseFilePermissions();
      getDatabase();
      ensureVipTables();
    } catch {
      // Best-effort rollback
    }
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Restauration annulée et base restaurée à son état précédent : ${err.message}`
          : 'Restauration annulée suite à une erreur interne.',
    };
  }
}
