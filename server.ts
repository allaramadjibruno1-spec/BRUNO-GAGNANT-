import 'dotenv/config';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RESTORE_CONFIRMATION_PHRASE,
  createSqliteBackup,
  listSqliteBackups,
  resolveSafeBackupPath,
  restoreSqliteBackup,
  startAutomaticBackupScheduler,
} from './src/server/backupService.ts';
import {
  enforceDatabaseFilePermissions,
  getDatabase,
  listSecurityAuditLogs,
  recordSecurityAuditEvent,
} from './src/server/database.ts';
import {
  getAutonomousStatus,
  getLiveMatchesForFilter,
  getPastResultsForFilter,
  getStoredMatchesByIds,
  getStoredMatchesForFilter,
  getStoredSportsNews,
  getStoredStandingsForCompetition,
  runAutonomousSync,
  startAutonomousScheduler,
} from './src/server/syncScheduler.ts';
import { resolveFirebaseIdentityFromBearer } from './src/server/firebaseTokenVerifier.ts';
import {
  createExactScorePrediction,
  deleteExactScorePrediction,
  ensureExactScoresTable,
  getExactScoresFeedForContext,
  listEligibleMatchesForExactScore,
  updateExactScorePrediction,
} from './src/server/exactScoresService.ts';
import { ensureVipTables, type StoredUserRecord } from './src/server/vipDatabase.ts';
import {
  VIP_PLANS,
  WHATSAPP_OFFICIAL_DISPLAY,
  WHATSAPP_OFFICIAL_E164_DIGITS,
  applyVipAccessMaskToMatches,
  approvePaymentRequestByAdmin,
  buildAuthSessionState,
  claimFirstRunAdminAccount,
  extractBearerToken,
  getAdminVipOverview,
  getProtectedVipPredictionsFeedForContext,
  loginUserWithCredentials,
  logoutByRawToken,
  registerStandardUser,
  rejectPaymentRequestByAdmin,
  resolveAuthenticatedUserFromToken,
  resolveEffectiveVipTier,
  revokeUserSubscriptionByAdmin,
  submitManualPaymentRequest,
  type EffectiveVipTier,
} from './src/server/vipService.ts';
import type { MatchDayFilter } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    void handler(req, res, next).catch(next);
  };
}

// Reversible auth storage toggle: defaults to Firebase Auth + Firestore, can fall back to SQLite via AUTH_STORAGE_MODE=sqlite
const AUTH_STORAGE_MODE: 'firebase' | 'sqlite' =
  process.env.AUTH_STORAGE_MODE === 'sqlite' ? 'sqlite' : 'firebase';

// Production-by-default safeguard: Vite dev mode ONLY runs when explicitly launched in development.
const isExplicitDev =
  process.env.NODE_ENV === 'development' || process.env.npm_lifecycle_event === 'dev';
const isProduction = process.env.NODE_ENV === 'production' || !isExplicitDev;

const SESSION_COOKIE_NAME = 'bg_session';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days

const ALLOWED_DAY_FILTERS: MatchDayFilter[] = [
  'en_direct',
  'hier',
  'aujourd_hui',
  'demain',
  'prochains_jours',
];

function parseDayFilter(raw: unknown): MatchDayFilter {
  if (typeof raw === 'string' && ALLOWED_DAY_FILTERS.includes(raw as MatchDayFilter)) {
    return raw as MatchDayFilter;
  }
  return 'aujourd_hui';
}

// --- Bounded Rate Limiter with Automatic Periodic Cleanup ---
interface RateEntry {
  count: number;
  resetAt: number;
}

const RATE_LIMIT_MAX_KEYS = 5000;
const rateBuckets = new Map<string, RateEntry>();

function pruneRateBuckets(now: number = Date.now()): void {
  for (const [key, entry] of rateBuckets.entries()) {
    if (now >= entry.resetAt) {
      rateBuckets.delete(key);
    }
  }
  if (rateBuckets.size > RATE_LIMIT_MAX_KEYS) {
    const excess = rateBuckets.size - RATE_LIMIT_MAX_KEYS;
    let removed = 0;
    for (const key of rateBuckets.keys()) {
      rateBuckets.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

const ratePruneTimer = setInterval(() => pruneRateBuckets(), 5 * 60 * 1000);
ratePruneTimer.unref();

function checkRateLimit(scope: string, ip: string, maxAttempts: number, windowMs: number): boolean {
  const now = Date.now();
  const key = `${scope}:${ip}`;
  const entry = rateBuckets.get(key);
  if (!entry || now >= entry.resetAt) {
    if (rateBuckets.size >= RATE_LIMIT_MAX_KEYS) {
      pruneRateBuckets(now);
    }
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxAttempts) return false;
  entry.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

// --- HTTPS, Cookie & CSRF Helpers ---
function getForwardedProto(req: Request): string {
  const raw = req.headers['x-forwarded-proto'];
  if (typeof raw === 'string' && raw.trim()) {
    return raw.split(',')[0].trim().toLowerCase();
  }
  return req.protocol.toLowerCase();
}

function isHttpsRequest(req: Request): boolean {
  return req.secure || getForwardedProto(req) === 'https';
}

function getExpectedHost(req: Request): string {
  const forwardedHost = req.headers['x-forwarded-host'];
  const raw =
    typeof forwardedHost === 'string' && forwardedHost.trim()
      ? forwardedHost.split(',')[0].trim()
      : req.headers.host || '';
  return raw.toLowerCase();
}

function isSafeHostHeader(host: string): boolean {
  return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host);
}

function parseCookieHeader(header: string | undefined, name: string): string | null {
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const secureTransport = isProduction || isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (secureTransport) {
    // SameSite=None; Secure; Partitioned supports both top-level HTTPS and AI Studio iframe preview
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Strict');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secureTransport = isProduction || isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (secureTransport) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Strict');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function extractRequestToken(req: Request): { token: string | null; viaCookie: boolean } {
  const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken && cookieToken.length >= 20) {
    return { token: cookieToken, viaCookie: true };
  }
  const bearerToken = extractBearerToken(req.headers.authorization);
  if (bearerToken) {
    return { token: bearerToken, viaCookie: false };
  }
  return { token: null, viaCookie: false };
}

function resolveRequestUser(req: Request): StoredUserRecord | null {
  if (AUTH_STORAGE_MODE !== 'sqlite') {
    return null;
  }
  const { token } = extractRequestToken(req);
  return resolveAuthenticatedUserFromToken(token);
}

interface ResolvedRequestAccess {
  authenticated: boolean;
  uid: string | null;
  email: string | null;
  role: 'visitor' | 'user' | 'admin';
  effectiveTier: EffectiveVipTier;
  canAccessVip: boolean;
  activePlanName: string | null;
}

async function resolveRequestAccess(req: Request): Promise<ResolvedRequestAccess> {
  if (AUTH_STORAGE_MODE === 'firebase') {
    const bearer = extractBearerToken(req.headers.authorization);
    if (!bearer) {
      return {
        authenticated: false,
        uid: null,
        email: null,
        role: 'visitor',
        effectiveTier: 'none',
        canAccessVip: false,
        activePlanName: null,
      };
    }
    const identity = await resolveFirebaseIdentityFromBearer(bearer);
    if (!identity) {
      return {
        authenticated: false,
        uid: null,
        email: null,
        role: 'visitor',
        effectiveTier: 'none',
        canAccessVip: false,
        activePlanName: null,
      };
    }
    const effectiveTier: EffectiveVipTier =
      identity.role === 'admin'
        ? 'admin'
        : identity.subscription.isVipActive && identity.subscription.planId
        ? identity.subscription.planId
        : 'none';

    return {
      authenticated: true,
      uid: identity.uid,
      email: identity.email,
      role: identity.role,
      effectiveTier,
      canAccessVip: identity.canAccessVip,
      activePlanName: identity.subscription.isVipActive ? identity.subscription.planName : null,
    };
  }

  // Reversible SQLite fallback when AUTH_STORAGE_MODE=sqlite
  const user = resolveRequestUser(req);
  const session = buildAuthSessionState(user);
  return {
    authenticated: Boolean(user),
    uid: user?.id ?? null,
    email: user?.email ?? null,
    role: user ? user.role : 'visitor',
    effectiveTier: resolveEffectiveVipTier(session),
    canAccessVip: session.canAccessVip,
    activePlanName: session.subscription.isVipActive ? session.subscription.planName : null,
  };
}

// --- Path Blocking (Dev & Production) ---
function isSensitiveInternalPath(rawUrl: string): boolean {
  const pathOnly = rawUrl.split('?')[0] ?? '';
  let decoded = pathOnly;
  try {
    decoded = decodeURIComponent(pathOnly);
  } catch {
    return true;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return true;
  const normalized = path.posix.normalize(decoded).toLowerCase();

  if (
    normalized === '/data' ||
    normalized.startsWith('/data/') ||
    normalized === '/src/server' ||
    normalized.startsWith('/src/server/') ||
    normalized === '/server.ts' ||
    normalized === '/server.js' ||
    normalized.endsWith('.db') ||
    normalized.endsWith('.db-wal') ||
    normalized.endsWith('.db-shm') ||
    normalized.endsWith('.sqlite') ||
    normalized.endsWith('.sqlite3') ||
    normalized === '/.env' ||
    normalized.startsWith('/.env.') ||
    normalized.startsWith('/.git') ||
    normalized.startsWith('/.aistudio') ||
    normalized.includes('/../')
  ) {
    return true;
  }

  // In production, permanently block all Vite dev endpoints and raw source/module paths
  if (
    isProduction &&
    (normalized.startsWith('/@vite') ||
      normalized.startsWith('/@react-refresh') ||
      normalized.startsWith('/@fs/') ||
      normalized.startsWith('/@id/') ||
      normalized === '/src' ||
      normalized.startsWith('/src/') ||
      normalized.startsWith('/node_modules/') ||
      normalized.endsWith('.map'))
  ) {
    return true;
  }

  return false;
}

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://accounts.google.com https://*.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' https: data:",
  "connect-src 'self' https://firestore.googleapis.com wss://firestore.googleapis.com https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://accounts.google.com",
  "frame-src 'self' https://still-triode-nbcxw.firebaseapp.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  'upgrade-insecure-requests',
].join('; ');

const DEV_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://*.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' https: data:",
  "connect-src 'self' ws: wss: https://firestore.googleapis.com wss://firestore.googleapis.com https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://accounts.google.com",
  "frame-src 'self' https://still-triode-nbcxw.firebaseapp.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

async function startServer() {
  // Initialize SQLite database schema (football + VIP + security tables), enforce 0600,
  // and launch autonomous football sync & automated SQLite backup schedulers.
  getDatabase();
  ensureVipTables();
  ensureExactScoresTable();
  enforceDatabaseFilePermissions();
  startAutonomousScheduler();
  startAutomaticBackupScheduler();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Strict security headers, HTTPS redirection in production, HSTS, CSP & internal path block
  app.use((req, res, next) => {
    const explicitForwardedProto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
        : '';
    if (isProduction && explicitForwardedProto === 'http') {
      const host = getExpectedHost(req);
      if (!host || !isSafeHostHeader(host)) {
        res.status(400).type('text/plain').send('En-tête Host invalide.');
        return;
      }
      res.redirect(308, `https://${host}${req.originalUrl}`);
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', isProduction ? PRODUCTION_CSP : DEV_CSP);

    if (isProduction || isHttpsRequest(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }

    if (isSensitiveInternalPath(req.originalUrl || req.url)) {
      res.status(403).type('text/plain').send('Accès interdit.');
      return;
    }
    next();
  });

  // Anti-cache + CSRF Origin/Header guard on API routes
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Cookie, Authorization');

    const method = req.method.toUpperCase();
    if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
      const originHeader = req.headers.origin;
      const expectedHost = getExpectedHost(req);

      if (typeof originHeader === 'string' && originHeader.trim()) {
        try {
          const originUrl = new URL(originHeader);
          if (expectedHost && originUrl.host.toLowerCase() !== expectedHost) {
            recordSecurityAuditEvent({
              eventType: 'csrf_origin_blocked',
              ipAddress: getClientIp(req),
              targetId: req.path,
              outcome: 'blocked',
              details: `Origin rejetée : ${originUrl.host}`,
            });
            res.status(403).json({ error: 'Origine de requête non autorisée.' });
            return;
          }
        } catch {
          res.status(403).json({ error: 'En-tête Origin invalide.' });
          return;
        }
      } else {
        // If authenticated via cookie without an Origin header, require explicit X-Requested-With header
        const { viaCookie } = extractRequestToken(req);
        const xrw = String(req.headers['x-requested-with'] || '');
        if (viaCookie && xrw !== 'BrunoGagnant' && xrw !== 'XMLHttpRequest') {
          recordSecurityAuditEvent({
            eventType: 'csrf_header_blocked',
            ipAddress: getClientIp(req),
            targetId: req.path,
            outcome: 'blocked',
            details: 'En-tête X-Requested-With absent sur requête cookie.',
          });
          res.status(403).json({ error: 'En-tête de sécurité requis.' });
          return;
        }
      }
    }

    next();
  });

  app.use(express.json({ limit: '32kb' }));

  // --- Autonomous Football & News Routes (preserved + server-side VIP redaction) ---
  app.get('/api/football/status', (_req, res) => {
    res.json(getAutonomousStatus());
  });

  app.get('/api/football/live', asyncRoute(async (req, res) => {
    const access = await resolveRequestAccess(req);
    const live = await getLiveMatchesForFilter();
    res.json({
      ...live,
      matches: applyVipAccessMaskToMatches(live.matches, access.effectiveTier),
    });
  }));

  app.get('/api/football/matches', asyncRoute(async (req, res) => {
    const dayFilter = parseDayFilter(req.query.day);
    const access = await resolveRequestAccess(req);
    const pastDateParam =
      dayFilter === 'hier' && typeof req.query.pastDate === 'string'
        ? req.query.pastDate.trim().slice(0, 20)
        : undefined;
    const stored =
      dayFilter === 'en_direct'
        ? await getLiveMatchesForFilter()
        : dayFilter === 'hier'
        ? await getPastResultsForFilter(pastDateParam)
        : getStoredMatchesForFilter(dayFilter);
    res.json({
      ...stored,
      matches: applyVipAccessMaskToMatches(stored.matches, access.effectiveTier),
    });
  }));

  app.get('/api/football/matches/by-ids', asyncRoute(async (req, res) => {
    const raw = typeof req.query.ids === 'string' ? req.query.ids : '';
    const ids = raw
      .split(',')
      .map((item) => item.trim())
      .filter((item) => /^[a-z0-9_-]{4,140}$/i.test(item))
      .slice(0, 40);
    const access = await resolveRequestAccess(req);
    res.json({
      matches: applyVipAccessMaskToMatches(getStoredMatchesByIds(ids), access.effectiveTier),
    });
  }));

  app.get('/api/football/standings', (req, res) => {
    const league = typeof req.query.league === 'string' ? req.query.league.trim() : 'fra.1';
    res.json(getStoredStandingsForCompetition(league));
  });

  app.get('/api/football/news', (_req, res) => {
    res.json(getStoredSportsNews());
  });

  // Manual football sync is strictly protected by Administrator authentication
  // (Autonomous background scheduler continues running automatically every 20 min / 2 h)
  app.post('/api/football/sync', asyncRoute(async (req, res) => {
    const access = await resolveRequestAccess(req);
    if (!access.authenticated || !access.uid) {
      res.status(401).json({ error: 'Authentification administrateur requise pour lancer une synchronisation manuelle.' });
      return;
    }
    if (access.role !== 'admin') {
      recordSecurityAuditEvent({
        eventType: 'admin_sync_denied',
        actorUserId: access.uid,
        actorEmail: access.email,
        ipAddress: getClientIp(req),
        outcome: 'blocked',
        details: 'Tentative de synchronisation manuelle par un compte non administrateur.',
      });
      res.status(403).json({ error: 'Action réservée exclusivement à l’administrateur.' });
      return;
    }

    const result = await runAutonomousSync('manual');
    recordSecurityAuditEvent({
      eventType: 'admin_sync_triggered',
      actorUserId: access.uid,
      actorEmail: access.email,
      ipAddress: getClientIp(req),
      outcome: 'ok',
      details: result.message,
    });
    res.json({
      ...result,
      status: getAutonomousStatus(),
    });
  }));

  // --- VIP Plans & Server-Protected Predictions (active in both Firebase and SQLite modes) ---
  app.get('/api/vip/plans', (_req, res) => {
    res.json({
      plans: VIP_PLANS,
      whatsappDisplay: WHATSAPP_OFFICIAL_DISPLAY,
      whatsappDigits: WHATSAPP_OFFICIAL_E164_DIGITS,
      authStorageMode: AUTH_STORAGE_MODE,
    });
  });

  app.get('/api/vip/predictions', asyncRoute(async (req, res) => {
    const dayFilter = parseDayFilter(req.query.day);
    const access = await resolveRequestAccess(req);
    res.json(
      getProtectedVipPredictionsFeedForContext(dayFilter, {
        effectiveTier: access.effectiveTier,
        canAccessVip: access.canAccessVip,
        viewerRole: access.role,
        activePlanName: access.activePlanName,
      })
    );
  }));

  // --- 100% VIP Exact Scores Feed (strict server-side VIP redaction) ---
  app.get('/api/exact-scores', asyncRoute(async (req, res) => {
    const access = await resolveRequestAccess(req);
    res.json(
      getExactScoresFeedForContext({
        canAccessVip: access.canAccessVip,
        viewerRole: access.role,
        activePlanName: access.activePlanName,
      })
    );
  }));

  // --- Legacy SQLite Auth, Admin Bootstrap & VIP Management Routes ---
  // Strictly disabled when AUTH_STORAGE_MODE === 'firebase' so no parallel SQLite admin,
  // account, session cookie, or VIP mutation can ever be created while Firebase is active.
  if (AUTH_STORAGE_MODE === 'sqlite') {
    app.get('/api/auth/me', (req, res) => {
      const user = resolveRequestUser(req);
      res.json(buildAuthSessionState(user));
    });

    app.post('/api/auth/register', (req, res) => {
      const ip = getClientIp(req);
      if (!checkRateLimit('auth', ip, 25, 15 * 60 * 1000)) {
        recordSecurityAuditEvent({
          eventType: 'auth_rate_limited',
          ipAddress: ip,
          targetId: '/api/auth/register',
          outcome: 'blocked',
          details: 'Trop de tentatives d’inscription.',
        });
        res.status(429).json({ error: 'Trop de tentatives. Veuillez réessayer dans quelques minutes.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const email = typeof body.email === 'string' ? body.email : '';
      const result = registerStandardUser({
        email,
        fullName: typeof body.fullName === 'string' ? body.fullName : '',
        phone: typeof body.phone === 'string' ? body.phone : undefined,
        password: typeof body.password === 'string' ? body.password : '',
      });
      if (!result.ok || !result.token || !result.session) {
        recordSecurityAuditEvent({
          eventType: 'auth_register_failed',
          actorEmail: email,
          ipAddress: ip,
          outcome: 'blocked',
          details: result.error ?? 'Inscription refusée.',
        });
        res.status(400).json({ error: result.error });
        return;
      }
      setSessionCookie(req, res, result.token);
      recordSecurityAuditEvent({
        eventType: 'auth_register_success',
        actorUserId: result.session.user?.id ?? null,
        actorEmail: result.session.user?.email ?? email,
        ipAddress: ip,
        outcome: 'ok',
        details: 'Nouveau compte membre gratuit créé.',
      });
      // Raw session token is NEVER exposed in JSON body (transmitted strictly via HttpOnly cookie)
      res.status(201).json({ session: result.session });
    });

    app.post('/api/auth/login', (req, res) => {
      const ip = getClientIp(req);
      if (!checkRateLimit('auth', ip, 25, 15 * 60 * 1000)) {
        recordSecurityAuditEvent({
          eventType: 'auth_rate_limited',
          ipAddress: ip,
          targetId: '/api/auth/login',
          outcome: 'blocked',
          details: 'Trop de tentatives de connexion.',
        });
        res.status(429).json({ error: 'Trop de tentatives. Veuillez réessayer dans quelques minutes.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const email = typeof body.email === 'string' ? body.email : '';
      const result = loginUserWithCredentials({
        email,
        password: typeof body.password === 'string' ? body.password : '',
      });
      if (!result.ok || !result.token || !result.session) {
        recordSecurityAuditEvent({
          eventType: 'auth_login_failed',
          actorEmail: email,
          ipAddress: ip,
          outcome: 'blocked',
          details: 'Identifiants invalides.',
        });
        res.status(401).json({ error: result.error });
        return;
      }
      setSessionCookie(req, res, result.token);
      recordSecurityAuditEvent({
        eventType: 'auth_login_success',
        actorUserId: result.session.user?.id ?? null,
        actorEmail: result.session.user?.email ?? email,
        ipAddress: ip,
        outcome: 'ok',
        details: `Connexion réussie (${result.session.user?.role ?? 'user'}).`,
      });
      res.json({ session: result.session });
    });

    app.post('/api/auth/admin-bootstrap', (req, res) => {
      const ip = getClientIp(req);
      if (!checkRateLimit('auth', ip, 10, 15 * 60 * 1000)) {
        recordSecurityAuditEvent({
          eventType: 'auth_rate_limited',
          ipAddress: ip,
          targetId: '/api/auth/admin-bootstrap',
          outcome: 'blocked',
          details: 'Trop de tentatives d’initialisation administrateur.',
        });
        res.status(429).json({ error: 'Trop de tentatives. Veuillez réessayer dans quelques minutes.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const email = typeof body.email === 'string' ? body.email : '';
      const result = claimFirstRunAdminAccount({
        email,
        fullName: typeof body.fullName === 'string' ? body.fullName : '',
        password: typeof body.password === 'string' ? body.password : '',
      });
      if (!result.ok || !result.token || !result.session) {
        recordSecurityAuditEvent({
          eventType: 'admin_bootstrap_blocked',
          actorEmail: email,
          ipAddress: ip,
          outcome: 'blocked',
          details: result.error ?? 'Initialisation administrateur refusée.',
        });
        res.status(403).json({ error: result.error });
        return;
      }
      setSessionCookie(req, res, result.token);
      recordSecurityAuditEvent({
        eventType: 'admin_bootstrap_success',
        actorUserId: result.session.user?.id ?? null,
        actorEmail: result.session.user?.email ?? email,
        ipAddress: ip,
        outcome: 'ok',
        details: 'Compte administrateur officiel créé et initialisation définitivement verrouillée.',
      });
      res.status(201).json({ session: result.session });
    });

    app.post('/api/auth/logout', (req, res) => {
      const user = resolveRequestUser(req);
      const { token } = extractRequestToken(req);
      logoutByRawToken(token);
      clearSessionCookie(req, res);
      if (user) {
        recordSecurityAuditEvent({
          eventType: 'auth_logout',
          actorUserId: user.id,
          actorEmail: user.email,
          ipAddress: getClientIp(req),
          outcome: 'ok',
          details: 'Session fermée proprement.',
        });
      }
      res.json({ ok: true });
    });

    app.get('/api/vip/my-subscription', (req, res) => {
      const user = resolveRequestUser(req);
      if (!user) {
        res.status(401).json({ error: 'Connexion requise pour consulter votre abonnement.' });
        return;
      }
      res.json(buildAuthSessionState(user));
    });

    app.post('/api/vip/payment-requests', (req, res) => {
      const ip = getClientIp(req);
      if (!checkRateLimit('payment', ip, 15, 15 * 60 * 1000)) {
        res.status(429).json({ error: 'Trop de demandes envoyées. Veuillez patienter quelques minutes.' });
        return;
      }
      const user = resolveRequestUser(req);
      if (!user) {
        res.status(401).json({ error: 'Connectez-vous pour enregistrer une demande de paiement VIP.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = submitManualPaymentRequest(user, {
        planId: typeof body.planId === 'string' ? body.planId : '',
        whatsappContact: typeof body.whatsappContact === 'string' ? body.whatsappContact : undefined,
        paymentReference: typeof body.paymentReference === 'string' ? body.paymentReference : undefined,
        userNote: typeof body.userNote === 'string' ? body.userNote : undefined,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      recordSecurityAuditEvent({
        eventType: 'vip_payment_request_created',
        actorUserId: user.id,
        actorEmail: user.email,
        ipAddress: ip,
        targetId: typeof body.planId === 'string' ? body.planId : null,
        outcome: 'ok',
        details: 'Demande de paiement enregistrée en attente (aucune activation automatique).',
      });
      res.status(201).json({ session: result.session });
    });

    function requireAdmin(req: Request, res: Response): StoredUserRecord | null {
      const user = resolveRequestUser(req);
      if (!user) {
        res.status(401).json({ error: 'Authentification requise.' });
        return null;
      }
      if (user.role !== 'admin') {
        res.status(403).json({ error: 'Accès réservé exclusivement à l’administrateur.' });
        return null;
      }
      return user;
    }

    app.get('/api/admin/vip/overview', (req, res) => {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      res.json(getAdminVipOverview());
    });

    app.post('/api/admin/vip/requests/:id/approve', (req, res) => {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const requestId = req.params.id?.trim() ?? '';
      if (!/^pay_[a-f0-9]{16}$/.test(requestId)) {
        res.status(400).json({ error: 'Identifiant de demande invalide.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const adminNote = typeof body.adminNote === 'string' ? body.adminNote.slice(0, 240) : null;

      const outcome = approvePaymentRequestByAdmin({
        requestId,
        adminUserId: admin.id,
        adminNote,
      });
      if (!outcome.ok) {
        res.status(400).json({ error: outcome.error });
        return;
      }
      recordSecurityAuditEvent({
        eventType: 'admin_payment_approved',
        actorUserId: admin.id,
        actorEmail: admin.email,
        ipAddress: getClientIp(req),
        targetId: requestId,
        outcome: 'ok',
        details: `Paiement validé · Abonnement ${outcome.subscription?.planName ?? 'VIP'} activé 30 jours.`,
      });
      res.json({ ok: true, subscription: outcome.subscription, overview: getAdminVipOverview() });
    });

    app.post('/api/admin/vip/requests/:id/reject', (req, res) => {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const requestId = req.params.id?.trim() ?? '';
      if (!/^pay_[a-f0-9]{16}$/.test(requestId)) {
        res.status(400).json({ error: 'Identifiant de demande invalide.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const adminNote = typeof body.adminNote === 'string' ? body.adminNote.slice(0, 240) : null;

      const outcome = rejectPaymentRequestByAdmin({
        requestId,
        adminUserId: admin.id,
        adminNote,
      });
      if (!outcome.ok) {
        res.status(400).json({ error: outcome.error });
        return;
      }
      recordSecurityAuditEvent({
        eventType: 'admin_payment_rejected',
        actorUserId: admin.id,
        actorEmail: admin.email,
        ipAddress: getClientIp(req),
        targetId: requestId,
        outcome: 'ok',
        details: 'Demande de paiement refusée par l’administrateur.',
      });
      res.json({ ok: true, overview: getAdminVipOverview() });
    });

    app.post('/api/admin/vip/subscriptions/:userId/revoke', (req, res) => {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const targetUserId = req.params.userId?.trim() ?? '';
      if (!/^usr_[a-f0-9]{20}$/.test(targetUserId)) {
        res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
        return;
      }
      const outcome = revokeUserSubscriptionByAdmin(targetUserId);
      recordSecurityAuditEvent({
        eventType: 'admin_subscription_revoked',
        actorUserId: admin.id,
        actorEmail: admin.email,
        ipAddress: getClientIp(req),
        targetId: targetUserId,
        outcome: 'ok',
        details: `Révocation abonnement (${outcome.changed} modifié).`,
      });
      res.json({ ...outcome, overview: getAdminVipOverview() });
    });
  } else {
    // Firebase mode: block every legacy SQLite auth, admin-bootstrap, and VIP route cleanly
    app.all(
      [
        '/api/auth',
        '/api/auth/*',
        '/api/vip/my-subscription',
        '/api/vip/payment-requests',
        '/api/admin/vip',
        '/api/admin/vip/*',
      ],
      (req, res) => {
        const ip = getClientIp(req);
        if (checkRateLimit('legacy_route_audit', ip, 10, 15 * 60 * 1000)) {
          recordSecurityAuditEvent({
            eventType: 'legacy_sqlite_route_blocked',
            ipAddress: ip,
            targetId: req.path.slice(0, 120),
            outcome: 'blocked',
            details: `Route SQLite désactivée en mode Firebase (${req.method}).`,
          });
        }
        res.status(404).json({ error: 'Route API introuvable.' });
      }
    );
  }

  // Async admin guard supporting both Firebase Auth (default) and SQLite fallback
  async function requireAdminAccess(req: Request, res: Response): Promise<{ id: string; email: string } | null> {
    const access = await resolveRequestAccess(req);
    if (!access.authenticated || !access.uid) {
      res.status(401).json({ error: 'Authentification requise.' });
      return null;
    }
    if (access.role !== 'admin') {
      res.status(403).json({ error: 'Accès réservé exclusivement à l’administrateur.' });
      return null;
    }
    return { id: access.uid, email: access.email ?? 'admin' };
  }

  // SQLite Backup & Admin-Only Verified Restore Routes
  app.get('/api/admin/backups', asyncRoute(async (req, res) => {
    const admin = await requireAdminAccess(req, res);
    if (!admin) return;
    res.json({
      backups: listSqliteBackups(),
      confirmationPhrase: RESTORE_CONFIRMATION_PHRASE,
    });
  }));

  app.post('/api/admin/backups/create', asyncRoute(async (req, res) => {
    const admin = await requireAdminAccess(req, res);
    if (!admin) return;
    const ip = getClientIp(req);
    if (!checkRateLimit('admin_backup', ip, 20, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Trop de sauvegardes demandées en peu de temps.' });
      return;
    }
    const created = createSqliteBackup();
    if (!created.ok) {
      recordSecurityAuditEvent({
        eventType: 'admin_backup_created',
        actorUserId: admin.id,
        actorEmail: admin.email,
        ipAddress: ip,
        outcome: 'error',
        details: created.error,
      });
      res.status(500).json({ error: created.error });
      return;
    }
    recordSecurityAuditEvent({
      eventType: 'admin_backup_created',
      actorUserId: admin.id,
      actorEmail: admin.email,
      ipAddress: ip,
      targetId: created.backup.filename,
      outcome: 'ok',
      details: `Sauvegarde SQLite vérifiée (${created.backup.sizeBytes} octets).`,
    });
    res.status(201).json({
      ok: true,
      backup: created.backup,
      backups: listSqliteBackups(),
    });
  }));

  app.get('/api/admin/backups/:filename/download', asyncRoute(async (req, res) => {
    const admin = await requireAdminAccess(req, res);
    if (!admin) return;
    const filename = req.params.filename?.trim() ?? '';
    const safePath = resolveSafeBackupPath(filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Sauvegarde introuvable.' });
      return;
    }
    recordSecurityAuditEvent({
      eventType: 'admin_backup_downloaded',
      actorUserId: admin.id,
      actorEmail: admin.email,
      ipAddress: getClientIp(req),
      targetId: filename,
      outcome: 'ok',
      details: 'Téléchargement sauvegarde SQLite par l’administrateur.',
    });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.sendFile(safePath);
  }));

  app.post('/api/admin/backups/:filename/restore', asyncRoute(async (req, res) => {
    const admin = await requireAdminAccess(req, res);
    if (!admin) return;
    const ip = getClientIp(req);
    if (!checkRateLimit('admin_restore', ip, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Trop de tentatives de restauration.' });
      return;
    }
    const filename = req.params.filename?.trim() ?? '';
    const body = (req.body ?? {}) as Record<string, unknown>;
    const confirmPhrase = typeof body.confirmPhrase === 'string' ? body.confirmPhrase : '';

    const outcome = restoreSqliteBackup({ filename, confirmPhrase });
    if (!outcome.ok) {
      recordSecurityAuditEvent({
        eventType: 'admin_backup_restore_blocked',
        actorUserId: admin.id,
        actorEmail: admin.email,
        ipAddress: ip,
        targetId: filename,
        outcome: 'blocked',
        details: outcome.error,
      });
      res.status(400).json({ error: outcome.error });
      return;
    }

    recordSecurityAuditEvent({
      eventType: 'admin_backup_restored',
      actorUserId: admin.id,
      actorEmail: admin.email,
      ipAddress: ip,
      targetId: outcome.restoredFilename,
      outcome: 'ok',
      details: `Base restaurée (copie de sécurité préalable : ${outcome.safetyBackupFilename}).`,
    });
    res.json({
      ...outcome,
      backups: listSqliteBackups(),
    });
  }));

  app.get('/api/admin/security-logs', asyncRoute(async (req, res) => {
    const admin = await requireAdminAccess(req, res);
    if (!admin) return;
    res.json({ logs: listSecurityAuditLogs(60) });
  }));

  // --- Admin-Only Management Routes for 100% VIP Exact Scores ---
  app.get('/api/admin/exact-scores/eligible-matches', asyncRoute(async (req, res) => {
    const admin = await requireAdminAccess(req, res);
    if (!admin) return;
    res.json({ matches: listEligibleMatchesForExactScore() });
  }));

  app.post('/api/admin/exact-scores', asyncRoute(async (req, res) => {
    const admin = await requireAdminAccess(req, res);
    if (!admin) return;
    const ip = getClientIp(req);
    if (!checkRateLimit('admin_exact_scores', ip, 60, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Trop de requêtes administrateur. Patientez quelques instants.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = createExactScorePrediction({
      matchId: body.matchId,
      predictedHomeScore: body.predictedHomeScore,
      predictedAwayScore: body.predictedAwayScore,
      detailedAnalysis: body.detailedAnalysis,
      confidenceLevel: body.confidenceLevel,
      confidenceScore: body.confidenceScore,
      adminUid: admin.id,
      adminEmail: admin.email,
    });

    if (!result.ok) {
      recordSecurityAuditEvent({
        eventType: 'admin_exact_score_create_blocked',
        actorUserId: admin.id,
        actorEmail: admin.email,
        ipAddress: ip,
        targetId: typeof body.matchId === 'string' ? body.matchId.slice(0, 120) : null,
        outcome: 'blocked',
        details: result.error,
      });
      res.status(result.statusCode).json({ error: result.error });
      return;
    }

    recordSecurityAuditEvent({
      eventType: 'admin_exact_score_created',
      actorUserId: admin.id,
      actorEmail: admin.email,
      ipAddress: ip,
      targetId: result.item.id,
      outcome: 'ok',
      details: `${result.item.homeTeam} vs ${result.item.awayTeam} (${result.item.predictedScoreLabel})`,
    });
    res.status(201).json({ ok: true, item: result.item });
  }));

  app.put('/api/admin/exact-scores/:id', asyncRoute(async (req, res) => {
    const admin = await requireAdminAccess(req, res);
    if (!admin) return;
    const ip = getClientIp(req);
    if (!checkRateLimit('admin_exact_scores', ip, 60, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Trop de requêtes administrateur. Patientez quelques instants.' });
      return;
    }

    const id = req.params.id?.trim() ?? '';
    if (!/^es_[a-f0-9]{16}$/.test(id)) {
      res.status(400).json({ error: 'Identifiant de pronostic invalide.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = updateExactScorePrediction({
      id,
      predictedHomeScore: body.predictedHomeScore,
      predictedAwayScore: body.predictedAwayScore,
      detailedAnalysis: body.detailedAnalysis,
      confidenceLevel: body.confidenceLevel,
      confidenceScore: body.confidenceScore,
      status: body.status,
    });

    if (!result.ok) {
      recordSecurityAuditEvent({
        eventType: 'admin_exact_score_update_blocked',
        actorUserId: admin.id,
        actorEmail: admin.email,
        ipAddress: ip,
        targetId: id,
        outcome: 'blocked',
        details: result.error,
      });
      res.status(result.statusCode).json({ error: result.error });
      return;
    }

    recordSecurityAuditEvent({
      eventType: 'admin_exact_score_updated',
      actorUserId: admin.id,
      actorEmail: admin.email,
      ipAddress: ip,
      targetId: result.item.id,
      outcome: 'ok',
      details: `Mis à jour : ${result.item.homeTeam} vs ${result.item.awayTeam} (${result.item.status})`,
    });
    res.json({ ok: true, item: result.item });
  }));

  app.delete('/api/admin/exact-scores/:id', asyncRoute(async (req, res) => {
    const admin = await requireAdminAccess(req, res);
    if (!admin) return;
    const ip = getClientIp(req);
    if (!checkRateLimit('admin_exact_scores', ip, 60, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Trop de requêtes administrateur. Patientez quelques instants.' });
      return;
    }

    const id = req.params.id?.trim() ?? '';
    if (!/^es_[a-f0-9]{16}$/.test(id)) {
      res.status(400).json({ error: 'Identifiant de pronostic invalide.' });
      return;
    }

    const result = deleteExactScorePrediction(id);
    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }

    recordSecurityAuditEvent({
      eventType: 'admin_exact_score_deleted',
      actorUserId: admin.id,
      actorEmail: admin.email,
      ipAddress: ip,
      targetId: result.deletedId,
      outcome: 'ok',
      details: `Pronostic score exact supprimé (match ${result.matchId}).`,
    });
    res.json({ ok: true, deletedId: result.deletedId });
  }));

  // Never serve SPA index.html for unknown /api/* routes
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Route API introuvable.' });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        fs: {
          deny: ['.env', '.env.*', '*.db', '*.db-wal', '*.db-shm', 'data/**', 'src/server/**', 'server.ts'],
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { dotfiles: 'deny', index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Centralized Express error middleware (prevents hung requests and stack trace leaks)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const isJsonSyntaxError =
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: unknown }).status === 400;
    if (isJsonSyntaxError) {
      res.status(400).json({ error: 'Corps de requête JSON invalide.' });
      return;
    }
    console.error(
      '[BRUNO GAGNANT] Unhandled route error:',
      req.method,
      req.path,
      err instanceof Error ? err.message : 'Erreur interne'
    );
    if (req.path.startsWith('/api/')) {
      res.status(500).json({ error: 'Erreur interne du serveur.' });
      return;
    }
    res.status(500).type('text/plain').send('Erreur interne du serveur.');
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `BRUNO GAGNANT autonomous server listening on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : 'Erreur fatale');
  process.exit(1);
});
