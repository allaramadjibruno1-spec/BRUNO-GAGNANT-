import { auth, getFirebaseIdToken } from '../firebase';
import {
  approveFirebasePaymentRequest,
  fetchFirebaseAdminOverview,
  fetchFirebaseSecurityLogs,
  loadFirebaseSessionState,
  loginWithEmailFirebase,
  logoutFirebase,
  refreshCurrentFirebaseUser,
  registerWithEmailFirebase,
  rejectFirebasePaymentRequest,
  resendVerificationEmailFirebase,
  revokeFirebaseUserSubscription,
  sendPasswordResetFirebase,
  signInWithGoogleFirebase,
  submitFirebasePaymentRequest,
  updateFirebaseUserProfile,
} from './firebaseVipService';
import type {
  AdminVipOverviewResponse,
  AuthSessionState,
  MatchDayFilter,
  SecurityAuditLogEntry,
  SqliteBackupInfo,
  VipPlanDefinition,
  VipPlanId,
  VipPredictionsFeedResponse,
} from '../types';

export function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'X-Requested-With': 'BrunoGagnant',
    ...(extra ?? {}),
  };
}

/**
 * Builds authenticated headers including the active Firebase ID Token (Bearer JWT)
 * verified cryptographically on the Express server via Google JWKS.
 */
export async function buildAuthHeadersAsync(
  extra?: Record<string, string>
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'BrunoGagnant',
    ...(extra ?? {}),
  };
  const idToken = await getFirebaseIdToken();
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}

export async function fetchAuthSession(): Promise<AuthSessionState> {
  return loadFirebaseSessionState(auth.currentUser);
}

export async function signInWithGoogle(): Promise<
  { ok: true; session: AuthSessionState } | { ok: false; error: string }
> {
  return signInWithGoogleFirebase();
}

export async function registerAccount(input: {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
}): Promise<{ ok: true; session: AuthSessionState; notice?: string } | { ok: false; error: string }> {
  return registerWithEmailFirebase(input);
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<{ ok: true; session: AuthSessionState } | { ok: false; error: string }> {
  return loginWithEmailFirebase(input);
}

export async function resendVerificationEmail(): Promise<
  { ok: true; message: string } | { ok: false; error: string }
> {
  return resendVerificationEmailFirebase();
}

export async function refreshAuthSession(): Promise<AuthSessionState> {
  return refreshCurrentFirebaseUser();
}

export async function sendPasswordReset(
  email: string
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  return sendPasswordResetFirebase(email);
}

export async function updateUserProfile(input: {
  fullName: string;
  phone?: string;
}): Promise<{ ok: true; session: AuthSessionState } | { ok: false; error: string }> {
  return updateFirebaseUserProfile(input);
}

export async function logoutAccount(): Promise<AuthSessionState | null> {
  return logoutFirebase();
}

export async function fetchVipPlans(signal?: AbortSignal): Promise<{
  plans: VipPlanDefinition[];
  whatsappDisplay: string;
  whatsappDigits: string;
  authStorageMode?: 'firebase' | 'sqlite';
}> {
  const res = await fetch('/api/vip/plans', { credentials: 'same-origin', signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as {
    plans: VipPlanDefinition[];
    whatsappDisplay: string;
    whatsappDigits: string;
    authStorageMode?: 'firebase' | 'sqlite';
  };
}

export async function fetchVipPredictionsFeed(
  day: MatchDayFilter,
  signal?: AbortSignal
): Promise<VipPredictionsFeedResponse> {
  const headers = await buildAuthHeadersAsync();
  const res = await fetch(`/api/vip/predictions?day=${encodeURIComponent(day)}`, {
    credentials: 'same-origin',
    headers,
    signal,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as VipPredictionsFeedResponse;
}

export async function createVipPaymentRequest(input: {
  planId: VipPlanId;
  whatsappContact?: string;
  paymentReference?: string;
  userNote?: string;
}): Promise<{ ok: true; session: AuthSessionState } | { ok: false; error: string }> {
  return submitFirebasePaymentRequest(input);
}

export async function fetchAdminVipOverview(): Promise<AdminVipOverviewResponse | null> {
  return fetchFirebaseAdminOverview();
}

export async function adminApprovePaymentRequest(
  requestId: string,
  adminNote?: string
): Promise<{ ok: true; overview: AdminVipOverviewResponse } | { ok: false; error: string }> {
  return approveFirebasePaymentRequest(requestId, adminNote);
}

export async function adminRejectPaymentRequest(
  requestId: string,
  adminNote?: string
): Promise<{ ok: true; overview: AdminVipOverviewResponse } | { ok: false; error: string }> {
  return rejectFirebasePaymentRequest(requestId, adminNote);
}

export async function adminRevokeUserSubscription(
  userId: string
): Promise<{ ok: true; overview: AdminVipOverviewResponse } | { ok: false; error: string }> {
  return revokeFirebaseUserSubscription(userId);
}

export async function fetchAdminBackups(signal?: AbortSignal): Promise<{
  backups: SqliteBackupInfo[];
  confirmationPhrase: string;
} | null> {
  const headers = await buildAuthHeadersAsync();
  const res = await fetch('/api/admin/backups', {
    credentials: 'same-origin',
    headers,
    signal,
  });
  if (!res.ok) return null;
  return (await res.json()) as { backups: SqliteBackupInfo[]; confirmationPhrase: string };
}

export async function adminCreateBackup(): Promise<
  { ok: true; backup: SqliteBackupInfo; backups: SqliteBackupInfo[] } | { ok: false; error: string }
> {
  try {
    const headers = await buildAuthHeadersAsync({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/admin/backups/create', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
    });
    const json = (await res.json()) as {
      backup?: SqliteBackupInfo;
      backups?: SqliteBackupInfo[];
      error?: string;
    };
    if (!res.ok || !json.backup || !json.backups) {
      return { ok: false, error: json.error || 'Sauvegarde impossible.' };
    }
    return { ok: true, backup: json.backup, backups: json.backups };
  } catch {
    return { ok: false, error: 'Erreur réseau lors de la sauvegarde.' };
  }
}

export async function adminDownloadBackup(
  filename: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const headers = await buildAuthHeadersAsync();
    const res = await fetch(`/api/admin/backups/${encodeURIComponent(filename)}/download`, {
      credentials: 'same-origin',
      headers,
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: errJson.error || 'Téléchargement impossible.' };
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Erreur réseau lors du téléchargement.' };
  }
}

export async function adminRestoreBackup(
  filename: string,
  confirmPhrase: string
): Promise<
  | {
      ok: true;
      restoredFilename: string;
      safetyBackupFilename: string;
      backups: SqliteBackupInfo[];
    }
  | { ok: false; error: string }
> {
  try {
    const headers = await buildAuthHeadersAsync({ 'Content-Type': 'application/json' });
    const res = await fetch(`/api/admin/backups/${encodeURIComponent(filename)}/restore`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ confirmPhrase }),
    });
    const json = (await res.json()) as {
      restoredFilename?: string;
      safetyBackupFilename?: string;
      backups?: SqliteBackupInfo[];
      error?: string;
    };
    if (!res.ok || !json.restoredFilename || !json.safetyBackupFilename || !json.backups) {
      return { ok: false, error: json.error || 'Restauration refusée.' };
    }
    return {
      ok: true,
      restoredFilename: json.restoredFilename,
      safetyBackupFilename: json.safetyBackupFilename,
      backups: json.backups,
    };
  } catch {
    return { ok: false, error: 'Erreur réseau lors de la restauration.' };
  }
}

export async function fetchAdminSecurityLogs(
  signal?: AbortSignal
): Promise<SecurityAuditLogEntry[]> {
  const [firestoreLogs, serverLogs] = await Promise.all([
    fetchFirebaseSecurityLogs().catch(() => [] as SecurityAuditLogEntry[]),
    (async () => {
      try {
        const headers = await buildAuthHeadersAsync();
        const res = await fetch('/api/admin/security-logs', {
          credentials: 'same-origin',
          headers,
          signal,
        });
        if (!res.ok) return [] as SecurityAuditLogEntry[];
        const json = (await res.json()) as { logs?: SecurityAuditLogEntry[] };
        return Array.isArray(json.logs) ? json.logs : [];
      } catch {
        return [] as SecurityAuditLogEntry[];
      }
    })(),
  ]);

  const merged = [...firestoreLogs, ...serverLogs];
  merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return merged.slice(0, 80);
}

export function buildWhatsappPaymentUrl(
  digits: string,
  plan?: { name: string; priceLabel: string } | null,
  userEmail?: string | null
): string {
  const cleanDigits = digits.replace(/\D/g, '') || '23565647723';
  const text = plan
    ? `Bonjour BRUNO GAGNANT, je souhaite souscrire à l'abonnement ${plan.name} (${plan.priceLabel} / 30 jours)${
        userEmail ? ` pour le compte ${userEmail}` : ''
      }. Merci de m'envoyer les informations de paiement.`
    : `Bonjour BRUNO GAGNANT, je souhaite obtenir les informations de paiement pour activer un abonnement VIP (30 jours)${
        userEmail ? ` pour le compte ${userEmail}` : ''
      }.`;
  return `https://wa.me/${cleanDigits}?text=${encodeURIComponent(text)}`;
}
