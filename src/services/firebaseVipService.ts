import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  enableNetwork,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  OFFICIAL_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isFirestoreOfflineError,
  isFirestoreQuotaError,
} from '../firebase';
import type {
  AdminPaymentRequestItem,
  AdminUserSummary,
  AdminVipOverviewResponse,
  AuthSessionState,
  AuthenticatedUser,
  SecurityAuditLogEntry,
  UserRole,
  UserSubscriptionInfo,
  VipPaymentRequest,
  VipPaymentRequestStatus,
  VipPlanDefinition,
  VipPlanId,
  VipSubscriptionStatus,
} from '../types';

export const WHATSAPP_OFFICIAL_DISPLAY = '+235 65 64 77 23';
export const WHATSAPP_OFFICIAL_E164_DIGITS = '23565647723';
export const SUBSCRIPTION_DURATION_DAYS = 30;

export const FIREBASE_VIP_PLANS: VipPlanDefinition[] = [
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

const PLAN_BY_ID: Record<VipPlanId, VipPlanDefinition> = {
  vip1: FIREBASE_VIP_PLANS[0],
  vip2: FIREBASE_VIP_PLANS[1],
  vip3: FIREBASE_VIP_PLANS[2],
  vip4: FIREBASE_VIP_PLANS[3],
};

const PHONE_REGEX = /^[+0-9\s\-()]{6,32}$/;

function generateSafeId(prefix: 'pay' | 'log'): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function timestampToIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: unknown }).toDate === 'function') {
    try {
      return ((val as { toDate: () => Date }).toDate()).toISOString();
    } catch {
      return null;
    }
  }
  if (typeof val === 'string') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function sanitizeFullName(raw: string | null | undefined, email: string): string {
  const cleaned = (raw ?? '').trim().slice(0, 100);
  if (cleaned.length >= 2) return cleaned;
  const fallback = (email.split('@')[0] || 'Membre').replace(/[^a-zA-Z0-9\s\-_]/g, ' ').trim();
  return fallback.length >= 2 ? fallback.slice(0, 100) : 'Membre Bruno';
}

function sanitizeOptionalPhone(raw: string | null | undefined): string | null {
  const cleaned = (raw ?? '').trim().slice(0, 32);
  if (!cleaned) return null;
  return PHONE_REGEX.test(cleaned) ? cleaned : null;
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

export function buildVisitorSessionState(): AuthSessionState {
  return {
    authenticated: false,
    user: null,
    subscription: emptySubscription(),
    canAccessVip: false,
    paymentRequests: [],
    adminBootstrapAvailable: false,
    whatsappDisplay: WHATSAPP_OFFICIAL_DISPLAY,
    whatsappDigits: WHATSAPP_OFFICIAL_E164_DIGITS,
    emailVerified: false,
    needsAdminEmailVerification: false,
  };
}

function mapSubscriptionDoc(data: Record<string, unknown> | undefined): UserSubscriptionInfo {
  if (!data) return emptySubscription();
  const planId = String(data.planId || '') as VipPlanId;
  const plan = PLAN_BY_ID[planId];
  const rawStatus = String(data.status || 'none') as VipSubscriptionStatus;
  const activatedAt = timestampToIso(data.activatedAt);
  const expiresAt = timestampToIso(data.expiresAt);
  const nowMs = Date.now();
  const expMs = expiresAt ? new Date(expiresAt).getTime() : 0;
  const isActuallyActive = rawStatus === 'active' && expMs > nowMs;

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

  return {
    status: effectiveStatus,
    planId: plan ? plan.id : null,
    planName: plan ? plan.name : planId ? planId.toUpperCase() : null,
    priceFcfa: typeof data.priceFcfa === 'number' ? data.priceFcfa : plan?.priceFcfa ?? null,
    activatedAt,
    expiresAt,
    daysRemaining,
    isVipActive: isActuallyActive,
  };
}

function mapPaymentRequestDoc(data: Record<string, unknown>, fallbackId: string): VipPaymentRequest {
  const planId = String(data.planId || 'vip1') as VipPlanId;
  const plan = PLAN_BY_ID[planId];
  return {
    id: typeof data.id === 'string' ? data.id : fallbackId,
    planId,
    planName: plan ? plan.name : planId.toUpperCase(),
    amountFcfa: typeof data.amountFcfa === 'number' ? data.amountFcfa : plan?.priceFcfa ?? 0,
    whatsappContact: typeof data.whatsappContact === 'string' ? data.whatsappContact : null,
    paymentReference: typeof data.paymentReference === 'string' ? data.paymentReference : null,
    userNote: typeof data.userNote === 'string' ? data.userNote : null,
    status: (typeof data.status === 'string' ? data.status : 'pending') as VipPaymentRequestStatus,
    adminNote: typeof data.adminNote === 'string' ? data.adminNote : null,
    createdAt: timestampToIso(data.createdAt) ?? new Date().toISOString(),
    reviewedAt: timestampToIso(data.reviewedAt),
  };
}

async function withTransientOfflineRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (!isFirestoreOfflineError(err) || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      try {
        await enableNetwork(db);
      } catch {
        // Ignore network enable errors and retry after brief backoff
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 800));
    }
  }
}

export function translateFirebaseAuthError(err: unknown): string {
  if (isFirestoreQuotaError(err)) {
    return 'Quota quotidien Firestore atteint (réinitialisation automatique demain à minuit, heure du Pacifique).';
  }
  if (isFirestoreOfflineError(err)) {
    return 'Connexion à la base Firebase momentanément interrompue. Vérifiez votre connexion Internet puis réessayez.';
  }
  const code =
    typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Adresse e-mail ou mot de passe incorrect.';
    case 'auth/email-already-in-use':
      return 'Un compte existe déjà avec cette adresse e-mail. Utilisez « Se connecter » ou Google.';
    case 'auth/weak-password':
      return 'Le mot de passe est trop faible (6 caractères minimum requis par Firebase, 8 recommandés).';
    case 'auth/invalid-email':
      return 'Adresse e-mail invalide.';
    case 'auth/too-many-requests':
      return 'Trop de tentatives récentes. Veuillez patienter quelques minutes avant de réessayer.';
    case 'auth/popup-closed-by-user':
      return 'Fenêtre de connexion Google fermée avant la fin.';
    case 'auth/popup-blocked':
      return 'La fenêtre de connexion Google a été bloquée par le navigateur. Autorisez les popups puis réessayez.';
    case 'auth/operation-not-allowed':
      return 'La connexion par e-mail/mot de passe n’est pas encore activée dans votre console Firebase (Authentication → Sign-in method → E-mail/Mot de passe). En attendant, utilisez Google.';
    case 'auth/network-request-failed':
      return 'Erreur réseau : impossible de joindre Firebase Authentication.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Impossible de finaliser l’authentification.';
  }
}

async function fetchServerNowMs(): Promise<number> {
  try {
    const res = await fetch('/api/football/status', { method: 'GET' });
    const dateHeader = res.headers.get('date');
    if (dateHeader) {
      const parsed = Date.parse(dateHeader);
      if (Number.isFinite(parsed) && parsed > 1700000000000) {
        return parsed;
      }
    }
  } catch {
    // Fallback to local clock
  }
  return Date.now();
}

async function appendAuditLogSafe(input: {
  eventType:
    | 'auth_login_success'
    | 'auth_logout'
    | 'payment_request_submitted'
    | 'payment_approved'
    | 'payment_rejected'
    | 'subscription_revoked'
    | 'admin_action';
  targetId?: string | null;
  outcome?: 'ok' | 'blocked';
  details: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const logId = generateSafeId('log');
  const details = input.details.trim().slice(0, 240) || 'Événement enregistré.';
  const payload: Record<string, unknown> = {
    id: logId,
    eventType: input.eventType,
    actorUserId: user.uid,
    outcome: input.outcome ?? 'ok',
    details,
    createdAt: serverTimestamp(),
  };
  const cleanTarget = input.targetId?.trim().slice(0, 128);
  if (cleanTarget) {
    payload.targetId = cleanTarget;
  }
  try {
    await setDoc(doc(db, 'security_audit_logs', logId), payload);
  } catch {
    // Non-blocking audit log best-effort
  }
}

/**
 * Ensures /users/{uid} and (for verified official admin) /admins/{uid} exist cleanly
 * while respecting every immutable rule in firestore.rules.
 */
async function ensureProfileAndResolveRole(
  fbUser: FirebaseUser,
  hint?: { fullName?: string; phone?: string }
): Promise<{
  user: AuthenticatedUser;
  needsAdminEmailVerification: boolean;
}> {
  const email = (fbUser.email ?? '').trim().toLowerCase();
  const isOfficialAdminEmail = email === OFFICIAL_ADMIN_EMAIL;
  const isVerifiedOfficialAdmin = isOfficialAdminEmail && fbUser.emailVerified;

  // Guard: If the official admin signed up via Email/Password and has NOT verified email yet,
  // do NOT create /users/{uid} with role='user' (because role is immutable in firestore.rules!).
  if (isOfficialAdminEmail && !fbUser.emailVerified) {
    return {
      user: {
        id: fbUser.uid,
        email,
        fullName: sanitizeFullName(hint?.fullName ?? fbUser.displayName, email),
        phone: sanitizeOptionalPhone(hint?.phone),
        role: 'user',
        createdAt: fbUser.metadata.creationTime ?? new Date().toISOString(),
      },
      needsAdminEmailVerification: true,
    };
  }

  // 1. Bootstrap /admins/{uid} for verified official admin (idempotent)
  let adminRegistered = isVerifiedOfficialAdmin;
  if (isVerifiedOfficialAdmin) {
    const adminRef = doc(db, 'admins', fbUser.uid);
    try {
      await withTransientOfflineRetry(async () => {
        const adminSnap = await getDoc(adminRef);
        if (!adminSnap.exists()) {
          await setDoc(adminRef, {
            uid: fbUser.uid,
            email,
            createdAt: serverTimestamp(),
          });
        }
      });
      adminRegistered = true;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${fbUser.uid}`);
    }
  } else if (fbUser.emailVerified) {
    try {
      const adminSnap = await withTransientOfflineRetry(() => getDoc(doc(db, 'admins', fbUser.uid)));
      adminRegistered = adminSnap.exists();
    } catch {
      adminRegistered = false;
    }
  }

  // 2. Ensure /users/{uid} exists
  const userRef = doc(db, 'users', fbUser.uid);
  let userData: Record<string, unknown> | undefined;
  try {
    await withTransientOfflineRetry(async () => {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        userData = snap.data() as Record<string, unknown>;
      } else {
        const targetRole: UserRole = isVerifiedOfficialAdmin ? 'admin' : 'user';
        const cleanName = sanitizeFullName(hint?.fullName ?? fbUser.displayName, email);
        const cleanPhone = sanitizeOptionalPhone(hint?.phone);
        const newDoc: Record<string, unknown> = {
          uid: fbUser.uid,
          email,
          fullName: cleanName,
          role: targetRole,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanPhone) {
          newDoc.phone = cleanPhone;
        }
        await setDoc(userRef, newDoc);
        userData = {
          uid: fbUser.uid,
          email,
          fullName: cleanName,
          phone: cleanPhone ?? undefined,
          role: targetRole,
          createdAt: new Date().toISOString(),
        };
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${fbUser.uid}`);
  }

  const effectiveRole: UserRole = adminRegistered ? 'admin' : 'user';
  return {
    user: {
      id: fbUser.uid,
      email: typeof userData?.email === 'string' ? userData.email : email,
      fullName:
        typeof userData?.fullName === 'string'
          ? userData.fullName
          : sanitizeFullName(fbUser.displayName, email),
      phone: typeof userData?.phone === 'string' ? userData.phone : null,
      role: effectiveRole,
      createdAt: timestampToIso(userData?.createdAt) ?? new Date().toISOString(),
    },
    needsAdminEmailVerification: false,
  };
}

export async function loadFirebaseSessionState(
  fbUser: FirebaseUser | null,
  hint?: { fullName?: string; phone?: string }
): Promise<AuthSessionState> {
  if (!fbUser || !fbUser.email) {
    return buildVisitorSessionState();
  }

  const { user, needsAdminEmailVerification } = await ensureProfileAndResolveRole(fbUser, hint);

  // Read own subscription (/vip_subscriptions/{uid})
  let subscription = emptySubscription();
  try {
    const subSnap = await withTransientOfflineRetry(() =>
      getDoc(doc(db, 'vip_subscriptions', fbUser.uid))
    );
    if (subSnap.exists()) {
      subscription = mapSubscriptionDoc(subSnap.data() as Record<string, unknown>);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `vip_subscriptions/${fbUser.uid}`);
  }

  // List own payment requests (scoped query strictly required by Query Trust rule!)
  const paymentRequests: VipPaymentRequest[] = [];
  try {
    const q = query(
      collection(db, 'vip_payment_requests'),
      where('userId', '==', fbUser.uid),
      limit(25)
    );
    const reqSnaps = await withTransientOfflineRetry(() => getDocs(q));
    reqSnaps.forEach((docSnap) => {
      paymentRequests.push(
        mapPaymentRequestDoc(docSnap.data() as Record<string, unknown>, docSnap.id)
      );
    });
    paymentRequests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'vip_payment_requests');
  }

  const canAccessVip = user.role === 'admin' || subscription.isVipActive;

  return {
    authenticated: true,
    user,
    subscription,
    canAccessVip,
    paymentRequests,
    adminBootstrapAvailable: false,
    whatsappDisplay: WHATSAPP_OFFICIAL_DISPLAY,
    whatsappDigits: WHATSAPP_OFFICIAL_E164_DIGITS,
    emailVerified: fbUser.emailVerified,
    needsAdminEmailVerification,
  };
}

export async function signInWithGoogleFirebase(): Promise<
  { ok: true; session: AuthSessionState } | { ok: false; error: string }
> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    const session = await loadFirebaseSessionState(cred.user);
    void appendAuditLogSafe({
      eventType: 'auth_login_success',
      details: `Connexion Google (${session.user?.role ?? 'user'}).`,
    });
    return { ok: true, session };
  } catch (err) {
    return { ok: false, error: translateFirebaseAuthError(err) };
  }
}

export async function registerWithEmailFirebase(input: {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
}): Promise<{ ok: true; session: AuthSessionState; notice?: string } | { ok: false; error: string }> {
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  if (fullName.length < 2 || fullName.length > 100) {
    return { ok: false, error: 'Veuillez saisir un nom complet valide (2 à 100 caractères).' };
  }
  if (input.password.length < 8 || input.password.length > 128) {
    return { ok: false, error: 'Le mot de passe doit contenir au moins 8 caractères.' };
  }
  const cleanPhone = input.phone?.trim() || '';
  if (cleanPhone && !PHONE_REGEX.test(cleanPhone)) {
    return { ok: false, error: 'Format de numéro WhatsApp invalide (ex. +235 65 00 11 22).' };
  }

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, input.password);
    try {
      await updateProfile(cred.user, { displayName: fullName });
    } catch {
      // Non-blocking displayName update
    }

    let verificationSent = false;
    try {
      await sendEmailVerification(cred.user);
      verificationSent = true;
    } catch {
      // Non-blocking if rate-limited
    }

    const session = await loadFirebaseSessionState(cred.user, {
      fullName,
      phone: cleanPhone || undefined,
    });
    void appendAuditLogSafe({
      eventType: 'auth_login_success',
      details: 'Création compte e-mail/mot de passe.',
    });

    const notice =
      session.needsAdminEmailVerification
        ? 'Compte administrateur créé : cliquez sur le lien reçu par e-mail (ou connectez-vous avec Google) pour activer vos droits administrateur vérifiés.'
        : verificationSent
        ? 'Compte créé avec succès. Un e-mail de vérification vous a été envoyé.'
        : undefined;

    return { ok: true, session, notice };
  } catch (err) {
    return { ok: false, error: translateFirebaseAuthError(err) };
  }
}

export async function loginWithEmailFirebase(input: {
  email: string;
  password: string;
}): Promise<{ ok: true; session: AuthSessionState } | { ok: false; error: string }> {
  const email = input.email.trim().toLowerCase();
  if (!email || !input.password) {
    return { ok: false, error: 'Veuillez renseigner votre e-mail et votre mot de passe.' };
  }
  try {
    const cred = await signInWithEmailAndPassword(auth, email, input.password);
    const session = await loadFirebaseSessionState(cred.user);
    void appendAuditLogSafe({
      eventType: 'auth_login_success',
      details: `Connexion e-mail/mot de passe (${session.user?.role ?? 'user'}).`,
    });
    return { ok: true, session };
  } catch (err) {
    return { ok: false, error: translateFirebaseAuthError(err) };
  }
}

export async function resendVerificationEmailFirebase(): Promise<
  { ok: true; message: string } | { ok: false; error: string }
> {
  const user = auth.currentUser;
  if (!user) return { ok: false, error: 'Aucun compte connecté.' };
  try {
    await sendEmailVerification(user);
    return {
      ok: true,
      message: 'E-mail de vérification renvoyé. Ouvrez votre boîte mail puis cliquez sur « Actualiser mon statut ».',
    };
  } catch (err) {
    return { ok: false, error: translateFirebaseAuthError(err) };
  }
}

export async function refreshCurrentFirebaseUser(): Promise<AuthSessionState> {
  const user = auth.currentUser;
  if (!user) return buildVisitorSessionState();
  await user.reload();
  await user.getIdToken(true);
  return loadFirebaseSessionState(auth.currentUser);
}

export async function sendPasswordResetFirebase(
  email: string
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Saisissez votre adresse e-mail avant de demander la réinitialisation.' };
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      ok: true,
      message: 'Si un compte existe avec cette adresse, un lien de réinitialisation vient d’être envoyé.',
    };
  } catch (err) {
    return { ok: false, error: translateFirebaseAuthError(err) };
  }
}

export async function logoutFirebase(): Promise<AuthSessionState> {
  try {
    await appendAuditLogSafe({
      eventType: 'auth_logout',
      details: 'Déconnexion utilisateur.',
    });
  } catch {
    // Best-effort
  }
  try {
    await signOut(auth);
  } catch {
    // Best-effort
  }
  return buildVisitorSessionState();
}

export async function updateFirebaseUserProfile(input: {
  fullName: string;
  phone?: string;
}): Promise<{ ok: true; session: AuthSessionState } | { ok: false; error: string }> {
  const user = auth.currentUser;
  if (!user) return { ok: false, error: 'Connexion requise.' };

  const fullName = input.fullName.trim().slice(0, 100);
  if (fullName.length < 2) {
    return { ok: false, error: 'Le nom complet doit contenir au moins 2 caractères.' };
  }
  const cleanPhone = input.phone?.trim() ?? '';
  if (cleanPhone && !PHONE_REGEX.test(cleanPhone)) {
    return { ok: false, error: 'Format de téléphone invalide.' };
  }

  const updatePayload: Record<string, unknown> = {
    fullName,
    updatedAt: serverTimestamp(),
  };
  if (cleanPhone) {
    updatePayload.phone = cleanPhone;
  }

  try {
    await updateDoc(doc(db, 'users', user.uid), updatePayload);
    const session = await loadFirebaseSessionState(user);
    return { ok: true, session };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      return { ok: false, error: translateFirebaseAuthError(err) };
    }
    return { ok: false, error: 'Impossible de mettre à jour votre profil pour le moment.' };
  }
}

export async function submitFirebasePaymentRequest(input: {
  planId: VipPlanId;
  whatsappContact?: string;
  paymentReference?: string;
  userNote?: string;
}): Promise<{ ok: true; session: AuthSessionState } | { ok: false; error: string }> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    return { ok: false, error: 'Connectez-vous pour enregistrer une demande de paiement VIP.' };
  }

  const plan = PLAN_BY_ID[input.planId];
  if (!plan) {
    return { ok: false, error: 'Formule VIP invalide.' };
  }

  // Check duplicate pending request for same plan
  try {
    const existingQ = query(
      collection(db, 'vip_payment_requests'),
      where('userId', '==', user.uid),
      limit(25)
    );
    const existingSnaps = await getDocs(existingQ);
    let hasPendingSamePlan = false;
    existingSnaps.forEach((snap) => {
      const d = snap.data() as Record<string, unknown>;
      if (d.status === 'pending' && d.planId === plan.id) {
        hasPendingSamePlan = true;
      }
    });
    if (hasPendingSamePlan) {
      return {
        ok: false,
        error:
          'Vous avez déjà une demande en attente pour cette formule. Contactez WhatsApp pour finaliser la validation.',
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'vip_payment_requests');
  }

  const requestId = generateSafeId('pay');
  const wa = (input.whatsappContact ?? '').trim().slice(0, 40);
  const ref = (input.paymentReference ?? '').trim().slice(0, 80);
  const note = (input.userNote ?? '').trim().slice(0, 240);

  if (wa && wa.length < 6) {
    return { ok: false, error: 'Veuillez saisir un numéro WhatsApp valide (6 caractères minimum).' };
  }

  const docData: Record<string, unknown> = {
    id: requestId,
    userId: user.uid,
    userEmail: user.email.trim().toLowerCase(),
    planId: plan.id,
    amountFcfa: plan.priceFcfa,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (wa.length >= 6) docData.whatsappContact = wa;
  if (ref.length >= 1) docData.paymentReference = ref;
  if (note.length >= 1) docData.userNote = note;

  try {
    await setDoc(doc(db, 'vip_payment_requests', requestId), docData);
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      return { ok: false, error: translateFirebaseAuthError(err) };
    }
    handleFirestoreError(err, OperationType.CREATE, `vip_payment_requests/${requestId}`);
  }

  void appendAuditLogSafe({
    eventType: 'payment_request_submitted',
    targetId: requestId,
    outcome: 'ok',
    details: `Demande ${plan.name} (${plan.priceLabel}) soumise en attente.`,
  });

  const session = await loadFirebaseSessionState(user);
  return { ok: true, session };
}

export async function fetchFirebaseAdminOverview(): Promise<AdminVipOverviewResponse | null> {
  const user = auth.currentUser;
  if (!user) return null;

  try {
    const [usersSnap, reqsSnap, subsSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(150))),
      getDocs(query(collection(db, 'vip_payment_requests'), limit(100))),
      getDocs(query(collection(db, 'vip_subscriptions'), limit(150))),
    ]);

    const subByUserId = new Map<string, UserSubscriptionInfo>();
    subsSnap.forEach((docSnap) => {
      subByUserId.set(docSnap.id, mapSubscriptionDoc(docSnap.data() as Record<string, unknown>));
    });

    const userNameById = new Map<string, string>();
    const users: AdminUserSummary[] = [];
    usersSnap.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const uid = typeof d.uid === 'string' ? d.uid : docSnap.id;
      const fullName = typeof d.fullName === 'string' ? d.fullName : 'Membre';
      userNameById.set(uid, fullName);
      users.push({
        id: uid,
        email: typeof d.email === 'string' ? d.email : '',
        fullName,
        phone: typeof d.phone === 'string' ? d.phone : null,
        role: d.role === 'admin' ? 'admin' : 'user',
        createdAt: timestampToIso(d.createdAt) ?? new Date().toISOString(),
        subscription: subByUserId.get(uid) ?? emptySubscription(),
      });
    });
    users.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const paymentRequests: AdminPaymentRequestItem[] = [];
    reqsSnap.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const base = mapPaymentRequestDoc(d, docSnap.id);
      const userId = typeof d.userId === 'string' ? d.userId : '';
      const userEmail = typeof d.userEmail === 'string' ? d.userEmail : '';
      paymentRequests.push({
        ...base,
        userId,
        userEmail,
        userName: userNameById.get(userId) ?? (userEmail || 'Membre'),
      });
    });
    paymentRequests.sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return b.createdAt.localeCompare(a.createdAt);
    });

    return {
      plans: FIREBASE_VIP_PLANS,
      pendingRequestsCount: paymentRequests.filter((r) => r.status === 'pending').length,
      activeSubscribersCount: users.filter((u) => u.subscription.isVipActive).length,
      expiredSubscribersCount: users.filter((u) => u.subscription.status === 'expired').length,
      paymentRequests,
      users,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_overview');
  }
}

/**
 * Atomic payment approval via Firestore WriteBatch:
 * Updates /vip_payment_requests/{requestId} -> 'approved' AND creates/updates
 * /vip_subscriptions/{userId} -> 'active' (30 days) in a single atomic commit
 * strictly validated by Pillar 7 getAfter() rules in firestore.rules.
 */
export async function approveFirebasePaymentRequest(
  requestId: string,
  adminNote?: string
): Promise<{ ok: true; overview: AdminVipOverviewResponse } | { ok: false; error: string }> {
  const admin = auth.currentUser;
  if (!admin) return { ok: false, error: 'Authentification administrateur requise.' };

  try {
    const reqRef = doc(db, 'vip_payment_requests', requestId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) {
      return { ok: false, error: 'Demande de paiement introuvable.' };
    }
    const reqData = reqSnap.data() as Record<string, unknown>;
    if (reqData.status !== 'pending') {
      return { ok: false, error: 'Cette demande a déjà été traitée.' };
    }

    const targetUserId = String(reqData.userId || '');
    const planId = String(reqData.planId || '') as VipPlanId;
    const plan = PLAN_BY_ID[planId];
    if (!targetUserId || !plan) {
      return { ok: false, error: 'Données de demande invalides.' };
    }

    const subRef = doc(db, 'vip_subscriptions', targetUserId);
    const existingSubSnap = await getDoc(subRef);

    // Align expiresAt with server HTTP clock to prevent client clock skew against the 31-day ceiling rule
    const serverNowMs = await fetchServerNowMs();
    const expiresAtTs = Timestamp.fromMillis(
      serverNowMs + SUBSCRIPTION_DURATION_DAYS * 24 * 60 * 60 * 1000
    );

    const cleanNote = (adminNote ?? '').trim().slice(0, 240);
    const reqUpdate: Record<string, unknown> = {
      status: 'approved',
      reviewedBy: admin.uid,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanNote.length >= 1) {
      reqUpdate.adminNote = cleanNote;
    }

    const batch = writeBatch(db);
    batch.update(reqRef, reqUpdate);

    if (existingSubSnap.exists()) {
      batch.update(subRef, {
        planId: plan.id,
        priceFcfa: plan.priceFcfa,
        status: 'active',
        activatedAt: serverTimestamp(),
        expiresAt: expiresAtTs,
        approvedBy: admin.uid,
        paymentRequestId: requestId,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(subRef, {
        userId: targetUserId,
        planId: plan.id,
        priceFcfa: plan.priceFcfa,
        status: 'active',
        activatedAt: serverTimestamp(),
        expiresAt: expiresAtTs,
        approvedBy: admin.uid,
        paymentRequestId: requestId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    void appendAuditLogSafe({
      eventType: 'payment_approved',
      targetId: requestId,
      outcome: 'ok',
      details: `Paiement validé · ${plan.name} activé 30 jours pour ${String(reqData.userEmail || targetUserId)}.`,
    });

    const overview = await fetchFirebaseAdminOverview();
    if (!overview) {
      return { ok: false, error: 'Validation effectuée, mais impossible de rafraîchir le tableau admin.' };
    }
    return { ok: true, overview };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      return { ok: false, error: translateFirebaseAuthError(err) };
    }
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Validation refusée par Firestore : ${err.message}`
          : 'Impossible de valider cette demande.',
    };
  }
}

export async function rejectFirebasePaymentRequest(
  requestId: string,
  adminNote?: string
): Promise<{ ok: true; overview: AdminVipOverviewResponse } | { ok: false; error: string }> {
  const admin = auth.currentUser;
  if (!admin) return { ok: false, error: 'Authentification administrateur requise.' };

  try {
    const reqRef = doc(db, 'vip_payment_requests', requestId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) {
      return { ok: false, error: 'Demande de paiement introuvable.' };
    }
    if ((reqSnap.data() as Record<string, unknown>).status !== 'pending') {
      return { ok: false, error: 'Cette demande a déjà été traitée.' };
    }

    const cleanNote = (adminNote ?? '').trim().slice(0, 240);
    const updateData: Record<string, unknown> = {
      status: 'rejected',
      reviewedBy: admin.uid,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanNote.length >= 1) {
      updateData.adminNote = cleanNote;
    }

    await updateDoc(reqRef, updateData);

    void appendAuditLogSafe({
      eventType: 'payment_rejected',
      targetId: requestId,
      outcome: 'ok',
      details: cleanNote || 'Demande de paiement refusée par l’administrateur.',
    });

    const overview = await fetchFirebaseAdminOverview();
    if (!overview) {
      return { ok: false, error: 'Refus enregistré, mais impossible de rafraîchir la vue admin.' };
    }
    return { ok: true, overview };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      return { ok: false, error: translateFirebaseAuthError(err) };
    }
    return { ok: false, error: 'Impossible de refuser cette demande pour le moment.' };
  }
}

export async function revokeFirebaseUserSubscription(
  targetUserId: string
): Promise<{ ok: true; overview: AdminVipOverviewResponse } | { ok: false; error: string }> {
  const admin = auth.currentUser;
  if (!admin) return { ok: false, error: 'Authentification administrateur requise.' };

  try {
    const subRef = doc(db, 'vip_subscriptions', targetUserId);
    const snap = await getDoc(subRef);
    if (!snap.exists() || (snap.data() as Record<string, unknown>).status !== 'active') {
      return { ok: false, error: 'Aucun abonnement actif à révoquer pour cet utilisateur.' };
    }

    await updateDoc(subRef, {
      status: 'revoked',
      approvedBy: admin.uid,
      updatedAt: serverTimestamp(),
    });

    void appendAuditLogSafe({
      eventType: 'subscription_revoked',
      targetId: targetUserId,
      outcome: 'ok',
      details: `Abonnement VIP révoqué immédiatement par l’administrateur.`,
    });

    const overview = await fetchFirebaseAdminOverview();
    if (!overview) {
      return { ok: false, error: 'Abonnement révoqué, mais impossible de rafraîchir le tableau.' };
    }
    return { ok: true, overview };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      return { ok: false, error: translateFirebaseAuthError(err) };
    }
    return { ok: false, error: 'Impossible de révoquer cet abonnement.' };
  }
}

export async function fetchFirebaseSecurityLogs(): Promise<SecurityAuditLogEntry[]> {
  if (!auth.currentUser) return [];
  try {
    const snaps = await getDocs(query(collection(db, 'security_audit_logs'), limit(60)));
    const logs: SecurityAuditLogEntry[] = [];
    let idx = 0;
    snaps.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      idx += 1;
      logs.push({
        id: typeof d.id === 'string' ? d.id : `${docSnap.id}_${idx}`,
        eventType: typeof d.eventType === 'string' ? d.eventType : 'event',
        actorUserId: typeof d.actorUserId === 'string' ? d.actorUserId : null,
        actorEmail: typeof d.actorUserId === 'string' ? d.actorUserId : null,
        ipAddress: null,
        targetId: typeof d.targetId === 'string' ? d.targetId : null,
        outcome: d.outcome === 'blocked' ? 'blocked' : 'ok',
        details: typeof d.details === 'string' ? d.details : null,
        createdAt: timestampToIso(d.createdAt) ?? new Date().toISOString(),
      });
    });
    logs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return logs;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'security_audit_logs');
  }
}
