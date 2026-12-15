import type {
  EligibleExactScoreMatch,
  ExactScoreConfidenceLevel,
  ExactScoreItem,
  ExactScoresFeedResponse,
  ExactScoreStatus,
} from '../types';
import { buildAuthHeadersAsync } from './vipApi';

export async function fetchExactScoresFeed(signal?: AbortSignal): Promise<ExactScoresFeedResponse> {
  const headers = await buildAuthHeadersAsync();
  const res = await fetch('/api/exact-scores', {
    credentials: 'same-origin',
    headers,
    signal,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as ExactScoresFeedResponse;
}

export async function fetchEligibleExactScoreMatches(
  signal?: AbortSignal
): Promise<{ ok: true; matches: EligibleExactScoreMatch[] } | { ok: false; error: string }> {
  const headers = await buildAuthHeadersAsync();
  const res = await fetch('/api/admin/exact-scores/eligible-matches', {
    credentials: 'same-origin',
    headers,
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as {
    matches?: EligibleExactScoreMatch[];
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.matches)) {
    return {
      ok: false,
      error: data.error || 'Impossible de charger les matchs officiels à venir.',
    };
  }
  return { ok: true, matches: data.matches };
}

export async function createAdminExactScore(input: {
  matchId: string;
  predictedHomeScore: number;
  predictedAwayScore: number;
  detailedAnalysis: string;
  confidenceLevel: ExactScoreConfidenceLevel;
  confidenceScore: number | null;
}): Promise<{ ok: true; item: ExactScoreItem } | { ok: false; error: string }> {
  const headers = await buildAuthHeadersAsync({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/admin/exact-scores', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as { item?: ExactScoreItem; error?: string };
  if (!res.ok || !data.item) {
    return {
      ok: false,
      error: data.error || 'Impossible d’ajouter le pronostic de score exact.',
    };
  }
  return { ok: true, item: data.item };
}

export async function updateAdminExactScore(
  id: string,
  input: {
    predictedHomeScore?: number;
    predictedAwayScore?: number;
    detailedAnalysis?: string;
    confidenceLevel?: ExactScoreConfidenceLevel;
    confidenceScore?: number | null;
    status?: ExactScoreStatus;
  }
): Promise<{ ok: true; item: ExactScoreItem } | { ok: false; error: string }> {
  const headers = await buildAuthHeadersAsync({ 'Content-Type': 'application/json' });
  const res = await fetch(`/api/admin/exact-scores/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as { item?: ExactScoreItem; error?: string };
  if (!res.ok || !data.item) {
    return {
      ok: false,
      error: data.error || 'Impossible de modifier ce pronostic de score exact.',
    };
  }
  return { ok: true, item: data.item };
}

export async function deleteAdminExactScore(
  id: string
): Promise<{ ok: true; deletedId: string } | { ok: false; error: string }> {
  const headers = await buildAuthHeadersAsync();
  const res = await fetch(`/api/admin/exact-scores/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as { deletedId?: string; error?: string };
  if (!res.ok || !data.deletedId) {
    return {
      ok: false,
      error: data.error || 'Impossible de supprimer ce pronostic.',
    };
  }
  return { ok: true, deletedId: data.deletedId };
}
