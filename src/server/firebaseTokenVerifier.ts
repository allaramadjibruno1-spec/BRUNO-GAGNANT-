import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { UserRole, UserSubscriptionInfo, VipPlanId, VipSubscriptionStatus } from '../types.ts';
import { VIP_PLAN_BY_ID } from './vipDatabase.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.resolve(__dirname, '../../firebase-applet-config.json');

const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const OFFICIAL_ADMIN_EMAIL = 'allaramadjibruno1@gmail.com';
const SAFE_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  exp: number;
  rawToken: string;
}

export interface ResolvedFirebaseIdentity {
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  emailVerified: boolean;
  subscription: UserSubscriptionInfo;
  canAccessVip: boolean;
}

let cachedConfig: FirebaseAppletConfig | null = null;
let cachedJwks = new Map<string, crypto.KeyObject>();
let cachedJwksExpiresAt = 0;

export function getFirebaseServerConfig(): FirebaseAppletConfig | null {
  if (cachedConfig) return cachedConfig;
  try {
    if (!fs.existsSync(CONFIG_PATH)) return null;
    const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) as Partial<FirebaseAppletConfig>;
    if (
      typeof parsed.projectId === 'string' &&
      parsed.projectId.trim() &&
      parsed.projectId !== 'remixed-project-id'
    ) {
      cachedConfig = {
        projectId: parsed.projectId.trim(),
        firestoreDatabaseId:
          typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()
            ? parsed.firestoreDatabaseId.trim()
            : '(default)',
      };
      return cachedConfig;
    }
  } catch {
    // Config missing or unreadable
  }
  return null;
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return 3600;
  const sec = Number(match[1]);
  return Number.isFinite(sec) && sec >= 60 ? Math.min(sec, 21600) : 3600;
}

async function getGoogleJwksPublicKey(kid: string): Promise<crypto.KeyObject | null> {
  const now = Date.now();
  if (cachedJwks.size > 0 && now < cachedJwksExpiresAt && cachedJwks.has(kid)) {
    return cachedJwks.get(kid) ?? null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(GOOGLE_JWKS_URL, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return cachedJwks.get(kid) ?? null;

    const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
    const body = (await res.json()) as { keys?: Array<Record<string, unknown>> };
    const nextMap = new Map<string, crypto.KeyObject>();
    for (const jwk of body.keys ?? []) {
      const jwkKid = typeof jwk.kid === 'string' ? jwk.kid : '';
      if (!jwkKid) continue;
      try {
        const keyObj = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' });
        nextMap.set(jwkKid, keyObj);
      } catch {
        // Ignore malformed JWK entry
      }
    }
    if (nextMap.size > 0) {
      cachedJwks = nextMap;
      cachedJwksExpiresAt = now + maxAgeSec * 1000;
    }
    return cachedJwks.get(kid) ?? null;
  } catch {
    return cachedJwks.get(kid) ?? null;
  }
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Cryptographically verifies a Firebase Auth ID Token (JWT RS256) using Google's
 * public JWKS certificates — requires zero IAM permissions and zero firebase-admin SDK.
 */
export async function verifyFirebaseIdToken(rawToken: string | null | undefined): Promise<VerifiedFirebaseToken | null> {
  if (!rawToken) return null;
  const parts = rawToken.split('.');
  if (parts.length !== 3) return null;

  const config = getFirebaseServerConfig();
  if (!config) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string; typ?: string }>(headerB64);
  const payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  if (!header || !payload) return null;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) return null;

  const expectedIssuer = `https://securetoken.google.com/${config.projectId}`;
  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const iss = typeof payload.iss === 'string' ? payload.iss : '';
  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : 0;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : 0;
  const nowSec = Math.floor(Date.now() / 1000);

  if (aud !== config.projectId || iss !== expectedIssuer) return null;
  if (!SAFE_UID_REGEX.test(sub)) return null;
  if (exp <= nowSec || iat > nowSec + 60 || authTime > nowSec + 60) return null;

  const publicKey = await getGoogleJwksPublicKey(header.kid);
  if (!publicKey) return null;

  try {
    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
    const signature = Buffer.from(sigB64, 'base64url');
    const valid = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
    if (!valid) return null;
  } catch {
    return null;
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  const name = typeof payload.name === 'string' ? payload.name.trim() : null;

  return {
    uid: sub,
    email,
    emailVerified,
    name,
    exp,
    rawToken,
  };
}

function emptySubscription(): UserSubscriptionInfo {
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

function extractFirestoreString(fields: Record<string, Record<string, unknown>>, key: string): string | null {
  const f = fields[key];
  if (!f) return null;
  if (typeof f.stringValue === 'string') return f.stringValue;
  if (typeof f.timestampValue === 'string') return f.timestampValue;
  return null;
}

function extractFirestoreInt(fields: Record<string, Record<string, unknown>>, key: string): number | null {
  const f = fields[key];
  if (!f) return null;
  if (typeof f.integerValue === 'string' || typeof f.integerValue === 'number') {
    const n = Number(f.integerValue);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

async function fetchFirestoreDocWithUserToken(
  collectionName: string,
  docId: string,
  idToken: string
): Promise<Record<string, Record<string, unknown>> | null> {
  const config = getFirebaseServerConfig();
  if (!config || !SAFE_UID_REGEX.test(docId)) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    config.projectId
  )}/databases/${encodeURIComponent(config.firestoreDatabaseId)}/documents/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    return json.fields ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolves the caller's authoritative role and active VIP tier directly from Firestore
 * using the caller's own verified ID Token (strictly obeying firestore.rules, zero IAM).
 */
export async function resolveFirebaseIdentityFromBearer(
  rawBearerToken: string | null | undefined
): Promise<ResolvedFirebaseIdentity | null> {
  const verified = await verifyFirebaseIdToken(rawBearerToken);
  if (!verified) return null;

  const isBootstrappedAdmin =
    verified.emailVerified && verified.email === OFFICIAL_ADMIN_EMAIL;

  let isAdmin = isBootstrappedAdmin;
  if (!isAdmin && verified.emailVerified) {
    const adminDoc = await fetchFirestoreDocWithUserToken('admins', verified.uid, verified.rawToken);
    if (adminDoc) {
      isAdmin = true;
    }
  }

  let subscription = emptySubscription();
  if (!isAdmin) {
    const subFields = await fetchFirestoreDocWithUserToken(
      'vip_subscriptions',
      verified.uid,
      verified.rawToken
    );
    if (subFields) {
      const planId = (extractFirestoreString(subFields, 'planId') ?? '') as VipPlanId;
      const plan = VIP_PLAN_BY_ID[planId];
      const rawStatus = (extractFirestoreString(subFields, 'status') ?? 'none') as VipSubscriptionStatus;
      const activatedAt = extractFirestoreString(subFields, 'activatedAt');
      const expiresAt = extractFirestoreString(subFields, 'expiresAt');
      const priceFcfa = extractFirestoreInt(subFields, 'priceFcfa');

      const nowMs = Date.now();
      const expMs = expiresAt ? Date.parse(expiresAt) : 0;
      const isActuallyActive = rawStatus === 'active' && Number.isFinite(expMs) && expMs > nowMs;
      const effectiveStatus: VipSubscriptionStatus = isActuallyActive
        ? 'active'
        : rawStatus === 'revoked'
        ? 'revoked'
        : expiresAt
        ? 'expired'
        : 'none';
      const daysRemaining = isActuallyActive
        ? Math.max(1, Math.ceil((expMs - nowMs) / (24 * 60 * 60 * 1000)))
        : 0;

      subscription = {
        status: effectiveStatus,
        planId: plan ? plan.id : null,
        planName: plan ? plan.name : null,
        priceFcfa: priceFcfa ?? plan?.priceFcfa ?? null,
        activatedAt,
        expiresAt,
        daysRemaining,
        isVipActive: isActuallyActive,
      };
    }
  }

  const role: UserRole = isAdmin ? 'admin' : 'user';
  return {
    uid: verified.uid,
    email: verified.email,
    fullName: verified.name || verified.email || 'Membre',
    role,
    emailVerified: verified.emailVerified,
    subscription,
    canAccessVip: isAdmin || subscription.isVipActive,
  };
}
