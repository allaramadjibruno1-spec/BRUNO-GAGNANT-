import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AdminPaymentRequestItem,
  AdminUserSummary,
  UserRole,
  UserSubscriptionInfo,
  VipPaymentRequest,
  VipPaymentRequestStatus,
  VipPlanDefinition,
  VipPlanId,
  VipSubscriptionStatus,
} from '../types.ts';
import { getDatabase, registerOnDatabaseClose } from './database.ts';

export const WHATSAPP_OFFICIAL_DISPLAY = '+235 65 64 77 23';
export const WHATSAPP_OFFICIAL_E164_DIGITS = '23565647723';
export const SUBSCRIPTION_DURATION_DAYS = 30;

export const VIP_PLANS: VipPlanDefinition[] = [
  {
    id: 'vip1',
    name: 'VIP 1',
    tagline: 'Essentiel — Sélections haute confiance',
    priceFcfa: 2000,
    priceLabel: '2 000 FCFA',
    durationDays: 30,
    recommended: false,
    features: [
      'Accès complet aux pronostics VIP vérifiés du jour et de demain',
      'Sélection principale 1N2 et Double chance sur les matchs à forte confiance',
      'Expiration automatique claire après 30 jours sans reconduction forcée',
      'Activation rapide après validation manuelle du paiement via WhatsApp',
    ],
  },
  {
    id: 'vip2',
    name: 'VIP 2',
    tagline: 'Avancé — Analyse complète 4 marchés',
    priceFcfa: 3000,
    priceLabel: '3 000 FCFA',
    durationDays: 30,
    recommended: true,
    features: [
      'Tout le contenu VIP 1 sur l’ensemble des championnats suivis',
      'Accès intégral aux 4 marchés : 1N2, Double chance, Plus/Moins de buts et BTTS',
      'Probabilités chiffrées et explications statistiques basées sur les classements réels',
      'Vérification post-match automatique sur chaque sélection verrouillée',
    ],
  },
  {
    id: 'vip3',
    name: 'VIP 3',
    tagline: 'Expert — Combinés prioritaires & filtrage avancé',
    priceFcfa: 5000,
    priceLabel: '5 000 FCFA',
    durationDays: 30,
    recommended: false,
    features: [
      'Tout le contenu VIP 1 et VIP 2 sans restriction pendant 30 jours',
      'Sélections combinées prioritaires (2 à 3 matchs les mieux notés du calendrier)',
      'Indicateurs détaillés de forme récente et écart de niveau offensif/défensif',
      'Support prioritaire pour vos questions d’abonnement sur WhatsApp',
    ],
  },
  {
    id: 'vip4',
    name: 'VIP 4',
    tagline: 'Prestige — Accès intégral & suivi privilégié',
    priceFcfa: 30000,
    priceLabel: '30 000 FCFA',
    durationDays: 30,
    recommended: false,
    features: [
      'Accès intégral à toutes les sélections VIP 1, VIP 2 et VIP 3 pendant 30 jours',
      'Projection détaillée des buts attendus (xG) et lectures complètes avant coup d’envoi',
      'Accompagnement personnalisé et échanges directs avec l’administrateur BRUNO GAGNANT',
      'Priorité maximale sur les alertes et la validation de renouvellement',
    ],
  },
];

export const VIP_PLAN_BY_ID: Record<VipPlanId, VipPlanDefinition> = {
  vip1: VIP_PLANS[0],
  vip2: VIP_PLANS[1],
  vip3: VIP_PLANS[2],
  vip4: VIP_PLANS[3],
};

export interface StoredUserRecord {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
}

let vipSchemaInitialized = false;

registerOnDatabaseClose(() => {
  vipSchemaInitialized = false;
});

export function ensureVipTables(): void {
  if (vipSchemaInitialized) return;
  const db = getDatabase();

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

    CREATE TABLE IF NOT EXISTS user_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON user_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS vip_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL,
      price_fcfa INTEGER NOT NULL,
      status TEXT NOT NULL,
      activated_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      payment_request_id TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_vip_subs_user ON vip_subscriptions(user_id, status, expires_at DESC);

    CREATE TABLE IF NOT EXISTS vip_payment_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL,
      amount_fcfa INTEGER NOT NULL,
      whatsapp_contact TEXT,
      payment_reference TEXT,
      user_note TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT,
      reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_vip_pay_status ON vip_payment_requests(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_vip_pay_user ON vip_payment_requests(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS security_flags (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      locked_at TEXT NOT NULL,
      metadata_json TEXT
    );

    CREATE TRIGGER IF NOT EXISTS trg_lock_admin_bootstrap_no_delete
    BEFORE DELETE ON security_flags
    WHEN OLD.key = 'admin_bootstrap_locked' AND OLD.value = '1'
    BEGIN
      SELECT RAISE(ABORT, 'Verrou initialisation administrateur irréversible.');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_lock_admin_bootstrap_no_update
    BEFORE UPDATE ON security_flags
    WHEN OLD.key = 'admin_bootstrap_locked' AND OLD.value = '1' AND NEW.value != '1'
    BEGIN
      SELECT RAISE(ABORT, 'Verrou initialisation administrateur irréversible.');
    END;
  `);

  // If an admin account already exists, seal the irreversible lock immediately
  const existingAdmin = db
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`)
    .get() as { cnt?: number } | undefined;
  if (Number(existingAdmin?.cnt ?? 0) > 0) {
    db.prepare(
      `INSERT OR IGNORE INTO security_flags (key, value, locked_at, metadata_json)
       VALUES ('admin_bootstrap_locked', '1', ?, ?)`
    ).run(new Date().toISOString(), JSON.stringify({ reason: 'existing_admin_detected' }));
  }

  vipSchemaInitialized = true;
}

export function isAdminBootstrapPermanentlyLocked(): boolean {
  ensureVipTables();
  const db = getDatabase();
  const row = db
    .prepare(`SELECT value FROM security_flags WHERE key = 'admin_bootstrap_locked'`)
    .get() as { value?: string } | undefined;
  return row?.value === '1';
}

export function lockAdminBootstrapPermanently(reason: string): void {
  ensureVipTables();
  const db = getDatabase();
  db.prepare(
    `INSERT OR IGNORE INTO security_flags (key, value, locked_at, metadata_json)
     VALUES ('admin_bootstrap_locked', '1', ?, ?)`
  ).run(new Date().toISOString(), JSON.stringify({ reason }));
}

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derivedBuf = crypto.scryptSync(plain, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hasAnyAdminAccount(): boolean {
  ensureVipTables();
  const db = getDatabase();
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`)
    .get() as { cnt?: number } | undefined;
  return Number(row?.cnt ?? 0) > 0;
}

export function getUserByEmail(email: string): StoredUserRecord | null {
  ensureVipTables();
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT id, email, full_name, phone, password_hash, role, created_at
       FROM users
       WHERE LOWER(email) = LOWER(?)`
    )
    .get(email.trim()) as Record<string, unknown> | undefined;

  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    phone: row.phone ? String(row.phone) : null,
    passwordHash: String(row.password_hash),
    role: row.role === 'admin' ? 'admin' : 'user',
    createdAt: String(row.created_at),
  };
}

export function getUserById(userId: string): StoredUserRecord | null {
  ensureVipTables();
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT id, email, full_name, phone, password_hash, role, created_at
       FROM users
       WHERE id = ?`
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    phone: row.phone ? String(row.phone) : null,
    passwordHash: String(row.password_hash),
    role: row.role === 'admin' ? 'admin' : 'user',
    createdAt: String(row.created_at),
  };
}

export function createUserRecord(input: {
  email: string;
  fullName: string;
  phone: string | null;
  passwordPlain: string;
  role: UserRole;
}): StoredUserRecord {
  ensureVipTables();
  const db = getDatabase();
  const id = `usr_${crypto.randomBytes(10).toString('hex')}`;
  const now = new Date().toISOString();
  const cleanEmail = input.email.trim().toLowerCase();
  const passwordHash = hashPassword(input.passwordPlain);

  db.prepare(
    `INSERT INTO users (id, email, full_name, phone, password_hash, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, cleanEmail, input.fullName.trim(), input.phone?.trim() || null, passwordHash, input.role, now, now);

  return {
    id,
    email: cleanEmail,
    fullName: input.fullName.trim(),
    phone: input.phone?.trim() || null,
    passwordHash,
    role: input.role,
    createdAt: now,
  };
}

export function createFirstAdminAtomically(input: {
  email: string;
  officialAdminEmail: string;
  fullName: string;
  phone: string | null;
  passwordPlain: string;
}): { ok: true; user: StoredUserRecord } | { ok: false; error: string } {
  ensureVipTables();
  const db = getDatabase();
  const cleanEmail = input.email.trim().toLowerCase();
  const expectedEmail = input.officialAdminEmail.trim().toLowerCase();

  if (cleanEmail !== expectedEmail) {
    return {
      ok: false,
      error: 'Seule l’adresse officielle administrateur est autorisée pour cette opération.',
    };
  }

  const passwordHash = hashPassword(input.passwordPlain);
  const id = `usr_${crypto.randomBytes(10).toString('hex')}`;
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const lockRow = db
      .prepare(`SELECT value FROM security_flags WHERE key = 'admin_bootstrap_locked'`)
      .get() as { value?: string } | undefined;
    if (lockRow?.value === '1') {
      db.exec('ROLLBACK');
      return { ok: false, error: 'L’initialisation administrateur est définitivement verrouillée.' };
    }

    const adminRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`)
      .get() as { cnt?: number } | undefined;
    if (Number(adminRow?.cnt ?? 0) > 0) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'L’initialisation administrateur est définitivement verrouillée.' };
    }

    const emailRow = db
      .prepare(`SELECT id FROM users WHERE LOWER(email) = LOWER(?)`)
      .get(cleanEmail) as { id?: string } | undefined;
    if (emailRow) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'Un compte existe déjà avec cette adresse e-mail.' };
    }

    db.prepare(
      `INSERT INTO users (id, email, full_name, phone, password_hash, role, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'admin', ?, ?)`
    ).run(id, cleanEmail, input.fullName.trim(), input.phone?.trim() || null, passwordHash, now, now);

    // Seal irreversible lock in the exact same atomic transaction
    db.prepare(
      `INSERT INTO security_flags (key, value, locked_at, metadata_json)
       VALUES ('admin_bootstrap_locked', '1', ?, ?)`
    ).run(now, JSON.stringify({ reason: 'first_admin_created', adminUserId: id }));

    db.exec('COMMIT');
    return {
      ok: true,
      user: {
        id,
        email: cleanEmail,
        fullName: input.fullName.trim(),
        phone: input.phone?.trim() || null,
        passwordHash,
        role: 'admin',
        createdAt: now,
      },
    };
  } catch (err) {
    db.exec('ROLLBACK');
    return { ok: false, error: err instanceof Error ? err.message : 'Erreur lors de la création administrateur.' };
  }
}

export function promoteOrSyncAdminUser(email: string, fullName: string, passwordPlain: string): StoredUserRecord {
  ensureVipTables();
  const db = getDatabase();
  const existing = getUserByEmail(email);
  const now = new Date().toISOString();

  if (!existing) {
    const created = createUserRecord({
      email,
      fullName,
      phone: WHATSAPP_OFFICIAL_DISPLAY,
      passwordPlain,
      role: 'admin',
    });
    lockAdminBootstrapPermanently('env_admin_login');
    return created;
  }

  db.prepare(`UPDATE users SET role = 'admin', updated_at = ? WHERE id = ?`).run(now, existing.id);
  lockAdminBootstrapPermanently('env_admin_sync');
  return { ...existing, role: 'admin' };
}

export function createUserSession(userId: string): { token: string; expiresAt: string } {
  ensureVipTables();
  const db = getDatabase();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  // Clean up expired sessions opportunistically
  db.prepare(`DELETE FROM user_sessions WHERE expires_at <= ?`).run(now.toISOString());

  db.prepare(
    `INSERT INTO user_sessions (token_hash, user_id, created_at, expires_at)
     VALUES (?, ?, ?, ?)`
  ).run(tokenHash, userId, now.toISOString(), expires.toISOString());

  return { token: rawToken, expiresAt: expires.toISOString() };
}

export function findUserBySessionToken(rawToken: string): StoredUserRecord | null {
  ensureVipTables();
  if (!rawToken || rawToken.length < 20) return null;
  const db = getDatabase();
  const tokenHash = hashSessionToken(rawToken);
  const nowIso = new Date().toISOString();

  const row = db
    .prepare(
      `SELECT u.id, u.email, u.full_name, u.phone, u.password_hash, u.role, u.created_at, s.expires_at
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (String(row.expires_at) <= nowIso) {
    db.prepare(`DELETE FROM user_sessions WHERE token_hash = ?`).run(tokenHash);
    return null;
  }

  return {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    phone: row.phone ? String(row.phone) : null,
    passwordHash: String(row.password_hash),
    role: row.role === 'admin' ? 'admin' : 'user',
    createdAt: String(row.created_at),
  };
}

export function deleteSessionToken(rawToken: string): void {
  ensureVipTables();
  const db = getDatabase();
  db.prepare(`DELETE FROM user_sessions WHERE token_hash = ?`).run(hashSessionToken(rawToken));
}

/**
 * Automatically expires every active VIP subscription whose expires_at <= current UTC time.
 */
export function expireOutdatedSubscriptions(nowIso: string = new Date().toISOString()): number {
  ensureVipTables();
  const db = getDatabase();
  const res = db
    .prepare(
      `UPDATE vip_subscriptions
       SET status = 'expired', updated_at = ?
       WHERE status = 'active' AND expires_at <= ?`
    )
    .run(nowIso, nowIso);
  return Number(res.changes ?? 0);
}

export function getLatestSubscriptionForUser(userId: string): UserSubscriptionInfo {
  ensureVipTables();
  const now = new Date();
  const nowIso = now.toISOString();
  expireOutdatedSubscriptions(nowIso);

  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT id, plan_id, price_fcfa, status, activated_at, expires_at
       FROM vip_subscriptions
       WHERE user_id = ?
       ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, expires_at DESC
       LIMIT 1`
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!row) {
    return {
      status: 'none',
      planId: null,
      planName: null,
      priceFcfa: null,
      activatedAt: null,
      expiresAt: null,
      daysRemaining: 0,
      isVipActive: false,
    };
  }

  const planId = String(row.plan_id) as VipPlanId;
  const plan = VIP_PLAN_BY_ID[planId];
  const rawStatus = String(row.status) as VipSubscriptionStatus;
  const expiresAt = String(row.expires_at);
  const isActuallyActive = rawStatus === 'active' && expiresAt > nowIso;
  const effectiveStatus: VipSubscriptionStatus = isActuallyActive
    ? 'active'
    : rawStatus === 'revoked'
    ? 'revoked'
    : 'expired';

  const msRemaining = isActuallyActive ? new Date(expiresAt).getTime() - now.getTime() : 0;
  const daysRemaining = isActuallyActive ? Math.max(1, Math.ceil(msRemaining / (24 * 60 * 60 * 1000))) : 0;

  return {
    status: effectiveStatus,
    planId: plan ? plan.id : null,
    planName: plan ? plan.name : planId.toUpperCase(),
    priceFcfa: Number(row.price_fcfa),
    activatedAt: String(row.activated_at),
    expiresAt,
    daysRemaining,
    isVipActive: isActuallyActive,
  };
}

export function createPaymentRequestRecord(input: {
  userId: string;
  planId: VipPlanId;
  whatsappContact: string | null;
  paymentReference: string | null;
  userNote: string | null;
}): VipPaymentRequest {
  ensureVipTables();
  const db = getDatabase();
  const plan = VIP_PLAN_BY_ID[input.planId];
  const id = `pay_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO vip_payment_requests (
      id, user_id, plan_id, amount_fcfa, whatsapp_contact, payment_reference, user_note, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(
    id,
    input.userId,
    plan.id,
    plan.priceFcfa,
    input.whatsappContact?.trim() || null,
    input.paymentReference?.trim() || null,
    input.userNote?.trim() || null,
    now
  );

  return {
    id,
    planId: plan.id,
    planName: plan.name,
    amountFcfa: plan.priceFcfa,
    whatsappContact: input.whatsappContact?.trim() || null,
    paymentReference: input.paymentReference?.trim() || null,
    userNote: input.userNote?.trim() || null,
    status: 'pending',
    adminNote: null,
    createdAt: now,
    reviewedAt: null,
  };
}

export function getPaymentRequestsForUser(userId: string): VipPaymentRequest[] {
  ensureVipTables();
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, plan_id, amount_fcfa, whatsapp_contact, payment_reference, user_note,
              status, admin_note, created_at, reviewed_at
       FROM vip_payment_requests
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const planId = String(r.plan_id) as VipPlanId;
    return {
      id: String(r.id),
      planId,
      planName: VIP_PLAN_BY_ID[planId]?.name ?? planId.toUpperCase(),
      amountFcfa: Number(r.amount_fcfa),
      whatsappContact: r.whatsapp_contact ? String(r.whatsapp_contact) : null,
      paymentReference: r.payment_reference ? String(r.payment_reference) : null,
      userNote: r.user_note ? String(r.user_note) : null,
      status: String(r.status) as VipPaymentRequestStatus,
      adminNote: r.admin_note ? String(r.admin_note) : null,
      createdAt: String(r.created_at),
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
    };
  });
}

export function listAllPaymentRequestsForAdmin(): AdminPaymentRequestItem[] {
  ensureVipTables();
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT r.id, r.user_id, u.full_name, u.email, r.plan_id, r.amount_fcfa,
              r.whatsapp_contact, r.payment_reference, r.user_note, r.status,
              r.admin_note, r.created_at, r.reviewed_at
       FROM vip_payment_requests r
       JOIN users u ON u.id = r.user_id
       ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC
       LIMIT 100`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const planId = String(r.plan_id) as VipPlanId;
    return {
      id: String(r.id),
      userId: String(r.user_id),
      userName: String(r.full_name),
      userEmail: String(r.email),
      planId,
      planName: VIP_PLAN_BY_ID[planId]?.name ?? planId.toUpperCase(),
      amountFcfa: Number(r.amount_fcfa),
      whatsappContact: r.whatsapp_contact ? String(r.whatsapp_contact) : null,
      paymentReference: r.payment_reference ? String(r.payment_reference) : null,
      userNote: r.user_note ? String(r.user_note) : null,
      status: String(r.status) as VipPaymentRequestStatus,
      adminNote: r.admin_note ? String(r.admin_note) : null,
      createdAt: String(r.created_at),
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
    };
  });
}

export function listAllUsersForAdmin(): AdminUserSummary[] {
  ensureVipTables();
  expireOutdatedSubscriptions();
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, email, full_name, phone, role, created_at
       FROM users
       ORDER BY created_at DESC
       LIMIT 150`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((u) => {
    const id = String(u.id);
    return {
      id,
      email: String(u.email),
      fullName: String(u.full_name),
      phone: u.phone ? String(u.phone) : null,
      role: u.role === 'admin' ? 'admin' : 'user',
      createdAt: String(u.created_at),
      subscription: getLatestSubscriptionForUser(id),
    };
  });
}

export function approvePaymentRequestOnDb(
  db: DatabaseSync,
  input: {
    requestId: string;
    adminUserId: string;
    adminNote: string | null;
  }
): { ok: true; userId: string } | { ok: false; error: string } {
  const now = new Date();
  const activatedAt = now.toISOString();
  const expiresAt = new Date(
    now.getTime() + SUBSCRIPTION_DURATION_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  const subId = `sub_${crypto.randomBytes(8).toString('hex')}`;

  let inTransaction = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    inTransaction = true;

    const reqRow = db
      .prepare(
        `SELECT id, user_id, plan_id, amount_fcfa, status
         FROM vip_payment_requests
         WHERE id = ?`
      )
      .get(input.requestId) as Record<string, unknown> | undefined;

    if (!reqRow) {
      db.exec('ROLLBACK');
      inTransaction = false;
      return { ok: false, error: 'Demande de paiement introuvable.' };
    }
    if (String(reqRow.status) !== 'pending') {
      db.exec('ROLLBACK');
      inTransaction = false;
      return { ok: false, error: 'Cette demande a déjà été traitée.' };
    }

    const userId = String(reqRow.user_id);
    const planId = String(reqRow.plan_id) as VipPlanId;
    const plan = VIP_PLAN_BY_ID[planId];
    if (!plan) {
      db.exec('ROLLBACK');
      inTransaction = false;
      return { ok: false, error: 'Formule VIP invalide.' };
    }

    // Atomic conditional transition: prevents double-approval under concurrent requests
    const claimRes = db
      .prepare(
        `UPDATE vip_payment_requests
         SET status = 'approved', admin_note = ?, reviewed_by = ?, reviewed_at = ?
         WHERE id = ? AND status = 'pending'`
      )
      .run(
        input.adminNote?.trim() || 'Paiement confirmé par l’administrateur.',
        input.adminUserId,
        activatedAt,
        input.requestId
      );

    if (Number(claimRes.changes ?? 0) !== 1) {
      db.exec('ROLLBACK');
      inTransaction = false;
      return { ok: false, error: 'Cette demande a déjà été traitée.' };
    }

    // Expire any previous active subscription for this user cleanly before activating the newly validated plan
    db.prepare(
      `UPDATE vip_subscriptions
       SET status = 'expired', updated_at = ?
       WHERE user_id = ? AND status = 'active'`
    ).run(activatedAt, userId);

    db.prepare(
      `INSERT INTO vip_subscriptions (
        id, user_id, plan_id, price_fcfa, status, activated_at, expires_at,
        approved_by, payment_request_id, updated_at
      ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
    ).run(
      subId,
      userId,
      plan.id,
      plan.priceFcfa,
      activatedAt,
      expiresAt,
      input.adminUserId,
      input.requestId,
      activatedAt
    );

    db.exec('COMMIT');
    inTransaction = false;
    return { ok: true, userId };
  } catch (err) {
    if (inTransaction) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error if transaction was already aborted by SQLite
      }
    }
    return { ok: false, error: err instanceof Error ? err.message : 'Erreur lors de la validation.' };
  }
}

export function approvePaymentRequestByAdmin(input: {
  requestId: string;
  adminUserId: string;
  adminNote: string | null;
}): { ok: boolean; error?: string; subscription?: UserSubscriptionInfo } {
  ensureVipTables();
  const db = getDatabase();
  const outcome = approvePaymentRequestOnDb(db, input);
  if (!outcome.ok) {
    return outcome;
  }
  return {
    ok: true,
    subscription: getLatestSubscriptionForUser(outcome.userId),
  };
}

export function rejectPaymentRequestOnDb(
  db: DatabaseSync,
  input: {
    requestId: string;
    adminUserId: string;
    adminNote: string | null;
  }
): { ok: boolean; error?: string } {
  const nowIso = new Date().toISOString();
  let inTransaction = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    inTransaction = true;

    const reqRow = db
      .prepare(`SELECT id, status FROM vip_payment_requests WHERE id = ?`)
      .get(input.requestId) as Record<string, unknown> | undefined;

    if (!reqRow) {
      db.exec('ROLLBACK');
      inTransaction = false;
      return { ok: false, error: 'Demande de paiement introuvable.' };
    }
    if (String(reqRow.status) !== 'pending') {
      db.exec('ROLLBACK');
      inTransaction = false;
      return { ok: false, error: 'Cette demande a déjà été traitée.' };
    }

    const updateRes = db
      .prepare(
        `UPDATE vip_payment_requests
         SET status = 'rejected', admin_note = ?, reviewed_by = ?, reviewed_at = ?
         WHERE id = ? AND status = 'pending'`
      )
      .run(
        input.adminNote?.trim() || 'Paiement non confirmé.',
        input.adminUserId,
        nowIso,
        input.requestId
      );

    if (Number(updateRes.changes ?? 0) !== 1) {
      db.exec('ROLLBACK');
      inTransaction = false;
      return { ok: false, error: 'Cette demande a déjà été traitée.' };
    }

    db.exec('COMMIT');
    inTransaction = false;
    return { ok: true };
  } catch (err) {
    if (inTransaction) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error if transaction was already aborted by SQLite
      }
    }
    return { ok: false, error: err instanceof Error ? err.message : 'Erreur lors du refus.' };
  }
}

export function rejectPaymentRequestByAdmin(input: {
  requestId: string;
  adminUserId: string;
  adminNote: string | null;
}): { ok: boolean; error?: string } {
  ensureVipTables();
  const db = getDatabase();
  return rejectPaymentRequestOnDb(db, input);
}

export function revokeUserSubscriptionByAdmin(userId: string): { ok: boolean; changed: number } {
  ensureVipTables();
  const db = getDatabase();
  const nowIso = new Date().toISOString();
  const res = db
    .prepare(
      `UPDATE vip_subscriptions
       SET status = 'revoked', updated_at = ?
       WHERE user_id = ? AND status = 'active'`
    )
    .run(nowIso, userId);
  return { ok: true, changed: Number(res.changes ?? 0) };
}
