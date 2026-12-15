import crypto from 'node:crypto';
import type {
  AuthSessionState,
  AuthenticatedUser,
  MatchDayFilter,
  MatchPrediction,
  VipPlanId,
  VipPredictionItem,
  VipPredictionsFeedResponse,
} from '../types.ts';
import { getStoredMatchesForFilter } from './syncScheduler.ts';
import {
  WHATSAPP_OFFICIAL_DISPLAY,
  WHATSAPP_OFFICIAL_E164_DIGITS,
  VIP_PLANS,
  VIP_PLAN_BY_ID,
  approvePaymentRequestByAdmin,
  createFirstAdminAtomically,
  createPaymentRequestRecord,
  createUserRecord,
  createUserSession,
  deleteSessionToken,
  ensureVipTables,
  expireOutdatedSubscriptions,
  findUserBySessionToken,
  getLatestSubscriptionForUser,
  getPaymentRequestsForUser,
  getUserByEmail,
  hasAnyAdminAccount,
  isAdminBootstrapPermanentlyLocked,
  listAllPaymentRequestsForAdmin,
  listAllUsersForAdmin,
  promoteOrSyncAdminUser,
  rejectPaymentRequestByAdmin,
  revokeUserSubscriptionByAdmin,
  verifyPassword,
  type StoredUserRecord,
} from './vipDatabase.ts';

const DEFAULT_ADMIN_EMAIL = 'allaramadjibruno1@gmail.com';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function getConfiguredAdminEmail(): string {
  return (process.env.ADMIN_EMAIL?.trim() || DEFAULT_ADMIN_EMAIL).toLowerCase();
}

function getConfiguredAdminPasscode(): string | null {
  const val = process.env.ADMIN_PASSCODE?.trim();
  return val && val.length >= 6 ? val : null;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isAdminBootstrapAvailable(): boolean {
  ensureVipTables();
  // Bootstrap is permanently unavailable once locked in SQLite, once any admin exists,
  // when ADMIN_PASSCODE is configured, or when explicitly disabled.
  if (process.env.DISABLE_ADMIN_BOOTSTRAP === 'true') return false;
  if (getConfiguredAdminPasscode()) return false;
  if (isAdminBootstrapPermanentlyLocked()) return false;
  return !hasAnyAdminAccount();
}

export function buildAuthSessionState(user: StoredUserRecord | null): AuthSessionState {
  ensureVipTables();
  expireOutdatedSubscriptions();

  if (!user) {
    return {
      authenticated: false,
      user: null,
      subscription: {
        status: 'none',
        planId: null,
        planName: null,
        priceFcfa: null,
        activatedAt: null,
        expiresAt: null,
        daysRemaining: 0,
        isVipActive: false,
      },
      canAccessVip: false,
      paymentRequests: [],
      adminBootstrapAvailable: isAdminBootstrapAvailable(),
      whatsappDisplay: WHATSAPP_OFFICIAL_DISPLAY,
      whatsappDigits: WHATSAPP_OFFICIAL_E164_DIGITS,
    };
  }

  const subscription = getLatestSubscriptionForUser(user.id);
  const canAccessVip = user.role === 'admin' || subscription.isVipActive;
  const authUser: AuthenticatedUser = {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    createdAt: user.createdAt,
  };

  return {
    authenticated: true,
    user: authUser,
    subscription,
    canAccessVip,
    paymentRequests: getPaymentRequestsForUser(user.id),
    adminBootstrapAvailable: false,
    whatsappDisplay: WHATSAPP_OFFICIAL_DISPLAY,
    whatsappDigits: WHATSAPP_OFFICIAL_E164_DIGITS,
  };
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length >= 20 ? token : null;
}

export function resolveAuthenticatedUserFromToken(rawToken: string | null | undefined): StoredUserRecord | null {
  if (!rawToken || rawToken.length < 20) return null;
  return findUserBySessionToken(rawToken);
}

export function resolveAuthenticatedUser(authHeader: string | undefined): StoredUserRecord | null {
  const token = extractBearerToken(authHeader);
  if (!token) return null;
  return findUserBySessionToken(token);
}

export function registerStandardUser(input: {
  email: string;
  fullName: string;
  phone?: string;
  password: string;
}): { ok: boolean; error?: string; token?: string; session?: AuthSessionState } {
  ensureVipTables();
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  const phone = input.phone?.trim() || null;

  if (!EMAIL_REGEX.test(email)) {
    return { ok: false, error: 'Adresse e-mail invalide.' };
  }
  if (email === getConfiguredAdminEmail()) {
    return {
      ok: false,
      error: 'Cette adresse e-mail est réservée à l’administration officielle.',
    };
  }
  if (fullName.length < 2 || fullName.length > 80) {
    return { ok: false, error: 'Veuillez saisir un nom complet valide (2 à 80 caractères).' };
  }
  if (input.password.length < 8 || input.password.length > 128) {
    return { ok: false, error: 'Le mot de passe doit contenir au moins 8 caractères.' };
  }
  if (getUserByEmail(email)) {
    return { ok: false, error: 'Un compte existe déjà avec cette adresse e-mail.' };
  }

  // Standard registration ALWAYS creates role = 'user' (never 'admin', never active VIP)
  const user = createUserRecord({
    email,
    fullName,
    phone,
    passwordPlain: input.password,
    role: 'user',
  });
  const { token } = createUserSession(user.id);
  return { ok: true, token, session: buildAuthSessionState(user) };
}

export function loginUserWithCredentials(input: {
  email: string;
  password: string;
}): { ok: boolean; error?: string; token?: string; session?: AuthSessionState } {
  ensureVipTables();
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (!EMAIL_REGEX.test(email) || !password) {
    return { ok: false, error: 'Identifiants invalides.' };
  }

  // Server-side ADMIN_PASSCODE override when configured via environment secret
  const envAdminPasscode = getConfiguredAdminPasscode();
  const envAdminEmail = getConfiguredAdminEmail();
  if (envAdminPasscode && email === envAdminEmail && constantTimeEquals(password, envAdminPasscode)) {
    const adminUser = promoteOrSyncAdminUser(envAdminEmail, 'Administrateur BRUNO GAGNANT', password);
    const { token } = createUserSession(adminUser.id);
    return { ok: true, token, session: buildAuthSessionState(adminUser) };
  }

  const existing = getUserByEmail(email);
  if (!existing) {
    return { ok: false, error: 'Adresse e-mail ou mot de passe incorrect.' };
  }

  // If ADMIN_PASSCODE is explicitly configured, reject non-matching passwords for the configured admin email
  if (envAdminPasscode && existing.role === 'admin' && existing.email === envAdminEmail) {
    return { ok: false, error: 'Adresse e-mail ou mot de passe incorrect.' };
  }

  if (!verifyPassword(password, existing.passwordHash)) {
    return { ok: false, error: 'Adresse e-mail ou mot de passe incorrect.' };
  }

  const { token } = createUserSession(existing.id);
  return { ok: true, token, session: buildAuthSessionState(existing) };
}

export function claimFirstRunAdminAccount(input: {
  email: string;
  fullName: string;
  password: string;
}): { ok: boolean; error?: string; token?: string; session?: AuthSessionState } {
  ensureVipTables();
  if (!isAdminBootstrapAvailable()) {
    return {
      ok: false,
      error: 'L’initialisation administrateur est définitivement verrouillée.',
    };
  }

  const officialAdminEmail = getConfiguredAdminEmail();
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim() || 'Administrateur BRUNO GAGNANT';
  if (!EMAIL_REGEX.test(email)) {
    return { ok: false, error: 'Adresse e-mail administrateur invalide.' };
  }
  if (email !== officialAdminEmail) {
    return {
      ok: false,
      error: 'Seule l’adresse officielle administrateur est autorisée pour l’initialisation.',
    };
  }
  if (input.password.length < 8 || input.password.length > 128) {
    return { ok: false, error: 'Le mot de passe administrateur doit contenir au moins 8 caractères.' };
  }
  const created = createFirstAdminAtomically({
    email,
    officialAdminEmail,
    fullName,
    phone: WHATSAPP_OFFICIAL_DISPLAY,
    passwordPlain: input.password,
  });
  if (!created.ok) {
    return { ok: false, error: created.error };
  }
  const { token } = createUserSession(created.user.id);
  return { ok: true, token, session: buildAuthSessionState(created.user) };
}

export function logoutByRawToken(rawToken: string | null | undefined): void {
  if (rawToken && rawToken.length >= 20) {
    deleteSessionToken(rawToken);
  }
}

export function logoutByHeader(authHeader: string | undefined): void {
  const token = extractBearerToken(authHeader);
  if (token) deleteSessionToken(token);
}

export function submitManualPaymentRequest(
  user: StoredUserRecord,
  input: {
    planId: string;
    whatsappContact?: string;
    paymentReference?: string;
    userNote?: string;
  }
): { ok: boolean; error?: string; session?: AuthSessionState } {
  ensureVipTables();
  const planId = input.planId as VipPlanId;
  if (!VIP_PLAN_BY_ID[planId]) {
    return { ok: false, error: 'Formule VIP invalide.' };
  }

  // Prevent spam: block duplicate pending requests for the same user & plan
  const existingRequests = getPaymentRequestsForUser(user.id);
  if (existingRequests.some((r) => r.status === 'pending' && r.planId === planId)) {
    return {
      ok: false,
      error: 'Vous avez déjà une demande en attente pour cette formule. Contactez WhatsApp pour finaliser la validation.',
    };
  }

  // Strictly creates a 'pending' request — NEVER activates VIP on user submission!
  createPaymentRequestRecord({
    userId: user.id,
    planId,
    whatsappContact: input.whatsappContact?.slice(0, 40) || user.phone,
    paymentReference: input.paymentReference?.slice(0, 80) || null,
    userNote: input.userNote?.slice(0, 240) || null,
  });

  return { ok: true, session: buildAuthSessionState(user) };
}

export type EffectiveVipTier = 'none' | VipPlanId | 'admin';

const EFFECTIVE_TIER_RANK: Record<EffectiveVipTier, number> = {
  none: 0,
  vip1: 1,
  vip2: 2,
  vip3: 3,
  vip4: 4,
  admin: 5,
};

const VIP1_ALLOWED_MARKETS = new Set(['1N2', 'Double chance']);

export function resolveEffectiveVipTier(session: AuthSessionState): EffectiveVipTier {
  // Official Administrator ALWAYS retains permanent, unrestricted access without a paid subscription
  if (session.user?.role === 'admin') {
    return 'admin';
  }
  if (session.subscription.isVipActive && session.subscription.planId) {
    return session.subscription.planId;
  }
  return 'none';
}

function stripPoissonXgFromAnalysis(lines: string[]): string[] {
  return lines.map((line) =>
    line.replace(/\s*;\s*projection Poisson\s*:[^.]*\.?/i, '.').replace(/\.{2,}$/, '.')
  );
}

/**
 * Determine which real analyzed matches belong to the VIP selection vs Free selection.
 * Uses only verifiable real matches stored in SQLite (zero invented fixtures or picks).
 */
export function classifyVipTier(match: MatchPrediction): {
  isVip: boolean;
  minimumPlan: VipPlanId | null;
  tierLabel: string;
} {
  const score = match.analysis.confidenceScore ?? 0;
  if (!match.analysis.sufficientData || !match.analysis.primaryPick) {
    return { isVip: false, minimumPlan: null, tierLabel: 'Gratuit' };
  }
  if (score >= 86) {
    return { isVip: true, minimumPlan: 'vip3', tierLabel: 'Sélection VIP Haute Confiance' };
  }
  if (score >= 82) {
    return { isVip: true, minimumPlan: 'vip1', tierLabel: 'Sélection VIP' };
  }
  return { isVip: false, minimumPlan: null, tierLabel: 'Pronostic Gratuit' };
}

/**
 * Server-side tier projection applied identically across /api/vip/predictions,
 * /api/football/matches, and /api/football/matches/by-ids:
 * - none (visitor / free / expired / pending): ALL VIP matches locked (0 leak).
 * - vip1: unlocks standard VIP (82–85%), strictly limited to 1N2 & Double chance markets + basic standings analysis, no xG.
 * - vip2: unlocks standard VIP (82–85%), all 4 markets + full factual analysis (without Poisson xG).
 * - vip3: unlocks ALL VIP matches including High Confidence (>= 86%), all 4 markets + full factual analysis (without Poisson xG).
 * - vip4 & admin: unrestricted full access (all VIP matches, 4 markets, full analysis, and Poisson xG projections).
 */
function projectVipAnalysisForTier(
  match: MatchPrediction,
  tier: EffectiveVipTier,
  classification: { isVip: boolean; minimumPlan: VipPlanId | null; tierLabel: string }
): {
  locked: boolean;
  requiredPlan: VipPlanId | null;
  tierLabel: string;
  analysis: MatchPrediction['analysis'];
} {
  const minPlan: VipPlanId = classification.minimumPlan ?? 'vip1';
  const requiredRank = EFFECTIVE_TIER_RANK[minPlan];
  const userRank = EFFECTIVE_TIER_RANK[tier];

  if (userRank < requiredRank) {
    return {
      locked: true,
      requiredPlan: minPlan,
      tierLabel: minPlan === 'vip3' ? 'Sélection VIP Haute Confiance (VIP 3+)' : 'Sélection VIP',
      analysis: {
        ...match.analysis,
        lockedBeforeKickoff: false,
        homeWinProb: null,
        drawProb: null,
        awayWinProb: null,
        expectedHomeGoals: null,
        expectedAwayGoals: null,
        primaryPick: null,
        primaryMarket: null,
        confidenceScore: null,
        confidenceLevel: null,
        markets: [],
        tacticalAnalysis: [],
        overallEvaluation: 'unavailable',
        isVipSelection: true,
        vipLocked: true,
        requiredPlan: minPlan,
      },
    };
  }

  // Admin & VIP 4: complete unrestricted access including Poisson xG projections
  if (tier === 'admin' || tier === 'vip4') {
    return {
      locked: false,
      requiredPlan: null,
      tierLabel: classification.tierLabel,
      analysis: {
        ...match.analysis,
        isVipSelection: true,
        vipLocked: false,
        requiredPlan: null,
      },
    };
  }

  // VIP 3 & VIP 2: all 4 markets + 4 factual analysis bullets, without Poisson xG numbers
  if (tier === 'vip3' || tier === 'vip2') {
    return {
      locked: false,
      requiredPlan: null,
      tierLabel: classification.tierLabel,
      analysis: {
        ...match.analysis,
        expectedHomeGoals: null,
        expectedAwayGoals: null,
        tacticalAnalysis: stripPoissonXgFromAnalysis(match.analysis.tacticalAnalysis),
        isVipSelection: true,
        vipLocked: false,
        requiredPlan: null,
      },
    };
  }

  // VIP 1: standard VIP matches (82–85%), strictly 1N2 & Double chance markets + basic standings context (first 2 bullets), no xG
  const vip1Markets = match.analysis.markets.filter((m) => VIP1_ALLOWED_MARKETS.has(m.market));
  const primaryAllowed =
    match.analysis.primaryMarket && VIP1_ALLOWED_MARKETS.has(match.analysis.primaryMarket);
  const fallbackPrimary = [...vip1Markets].sort((a, b) => b.probability - a.probability)[0];

  return {
    locked: false,
    requiredPlan: null,
    tierLabel: classification.tierLabel,
    analysis: {
      ...match.analysis,
      expectedHomeGoals: null,
      expectedAwayGoals: null,
      primaryPick: primaryAllowed ? match.analysis.primaryPick : (fallbackPrimary?.selection ?? null),
      primaryMarket: primaryAllowed ? match.analysis.primaryMarket : (fallbackPrimary?.market ?? null),
      markets: vip1Markets,
      tacticalAnalysis: stripPoissonXgFromAnalysis(match.analysis.tacticalAnalysis.slice(0, 2)),
      isVipSelection: true,
      vipLocked: false,
      requiredPlan: null,
    },
  };
}

/**
 * Enforces identical server-side VIP redaction & tier differentiation across
 * /api/football/matches and /api/football/matches/by-ids so no user can bypass their plan level.
 */
export function applyVipAccessMaskToMatches(
  matches: MatchPrediction[],
  tierOrAccess: EffectiveVipTier | boolean
): MatchPrediction[] {
  const effectiveTier: EffectiveVipTier =
    typeof tierOrAccess === 'boolean' ? (tierOrAccess ? 'admin' : 'none') : tierOrAccess;

  return matches.map((match) => {
    const classification = classifyVipTier(match);
    if (!classification.isVip) {
      return {
        ...match,
        analysis: {
          ...match.analysis,
          isVipSelection: false,
          vipLocked: false,
          requiredPlan: null,
        },
      };
    }

    const projected = projectVipAnalysisForTier(match, effectiveTier, classification);
    return {
      ...match,
      analysis: projected.analysis,
    };
  });
}

/**
 * Server-side protected VIP predictions feed with real 4-tier differentiation.
 * - Visitors, free users, pending payments, and expired subscribers receive:
 *   1. Real free predictions (complete)
 *   2. Locked previews of VIP selections with ALL picks, markets, probabilities, xG, and analysis STRIPPED on the server.
 * - VIP 1 / VIP 2 / VIP 3 / VIP 4 receive strictly the data authorized by their active plan.
 * - Administrators always receive complete unrestricted VIP selections.
 */
export interface VipFeedViewerContext {
  effectiveTier: EffectiveVipTier;
  canAccessVip: boolean;
  viewerRole: 'visitor' | 'user' | 'admin';
  activePlanName: string | null;
}

export function getProtectedVipPredictionsFeedForContext(
  dayFilter: MatchDayFilter,
  context: VipFeedViewerContext
): VipPredictionsFeedResponse {
  const { effectiveTier, canAccessVip, viewerRole, activePlanName } = context;
  const stored = getStoredMatchesForFilter(dayFilter);

  const freePredictions: VipPredictionItem[] = [];
  const vipPredictions: VipPredictionItem[] = [];

  for (const match of stored.matches) {
    if (!match.analysis.sufficientData || !match.analysis.primaryPick) continue;

    const classification = classifyVipTier(match);
    if (!classification.isVip) {
      freePredictions.push({
        matchId: match.id,
        dateLabel: match.dateLabel,
        kickoff: match.kickoff,
        competitionLabel: match.competitionLabel,
        league: match.league,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        homeLogo: match.homeLogo ?? null,
        awayLogo: match.awayLogo ?? null,
        statusCode: match.statusCode,
        matchStatus: match.matchStatus,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        accessTier: 'free',
        tierLabel: classification.tierLabel,
        locked: false,
        requiredPlan: null,
        primaryPick: match.analysis.primaryPick,
        primaryMarket: match.analysis.primaryMarket,
        confidenceScore: match.analysis.confidenceScore,
        confidenceLevel: match.analysis.confidenceLevel,
        markets: match.analysis.markets,
        tacticalAnalysis: match.analysis.tacticalAnalysis,
        expectedHomeGoals: match.analysis.expectedHomeGoals,
        expectedAwayGoals: match.analysis.expectedAwayGoals,
        overallEvaluation: match.analysis.overallEvaluation,
        sources: match.sources,
      });
    } else {
      const projected = projectVipAnalysisForTier(match, effectiveTier, classification);
      vipPredictions.push({
        matchId: match.id,
        dateLabel: match.dateLabel,
        kickoff: match.kickoff,
        competitionLabel: match.competitionLabel,
        league: match.league,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        homeLogo: match.homeLogo ?? null,
        awayLogo: match.awayLogo ?? null,
        statusCode: match.statusCode,
        matchStatus: match.matchStatus,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        accessTier: 'vip',
        tierLabel: projected.tierLabel,
        locked: projected.locked,
        requiredPlan: projected.requiredPlan,
        primaryPick: projected.analysis.primaryPick,
        primaryMarket: projected.analysis.primaryMarket,
        confidenceScore: projected.analysis.confidenceScore,
        confidenceLevel: projected.analysis.confidenceLevel,
        markets: projected.analysis.markets,
        tacticalAnalysis: projected.analysis.tacticalAnalysis,
        expectedHomeGoals: projected.analysis.expectedHomeGoals,
        expectedAwayGoals: projected.analysis.expectedAwayGoals,
        overallEvaluation: projected.analysis.overallEvaluation,
        sources: match.sources,
      });
    }
  }

  // Sort VIP selections cleanly by kickoff time
  vipPredictions.sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  freePredictions.sort((a, b) => a.kickoff.localeCompare(b.kickoff));

  return {
    status: stored.status,
    dayFilter,
    dateRangeLabel: stored.dateRangeLabel,
    lastSyncAt: stored.lastSyncAt,
    canAccessVip,
    viewerRole,
    activePlanName,
    freePredictions,
    vipPredictions,
  };
}

export function getProtectedVipPredictionsFeed(
  dayFilter: MatchDayFilter,
  user: StoredUserRecord | null
): VipPredictionsFeedResponse {
  ensureVipTables();
  expireOutdatedSubscriptions();

  const sessionState = buildAuthSessionState(user);
  return getProtectedVipPredictionsFeedForContext(dayFilter, {
    effectiveTier: resolveEffectiveVipTier(sessionState),
    canAccessVip: sessionState.canAccessVip,
    viewerRole: user ? user.role : 'visitor',
    activePlanName: sessionState.subscription.isVipActive ? sessionState.subscription.planName : null,
  });
}

export function getAdminVipOverview() {
  ensureVipTables();
  expireOutdatedSubscriptions();
  const requests = listAllPaymentRequestsForAdmin();
  const users = listAllUsersForAdmin();

  return {
    plans: VIP_PLANS,
    pendingRequestsCount: requests.filter((r) => r.status === 'pending').length,
    activeSubscribersCount: users.filter((u) => u.subscription.isVipActive).length,
    expiredSubscribersCount: users.filter((u) => u.subscription.status === 'expired').length,
    paymentRequests: requests,
    users,
  };
}

export {
  VIP_PLANS,
  WHATSAPP_OFFICIAL_DISPLAY,
  WHATSAPP_OFFICIAL_E164_DIGITS,
  approvePaymentRequestByAdmin,
  rejectPaymentRequestByAdmin,
  revokeUserSubscriptionByAdmin,
  expireOutdatedSubscriptions,
};
