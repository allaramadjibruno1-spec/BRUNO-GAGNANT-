import type {
  FormResult,
  MarketPredictionItem,
  MatchLifecycleStatus,
  PredictionEvaluationStatus,
  TeamStandingSnapshot,
} from '../types.ts';
import type { StoredPredictionInput } from './database.ts';
import {
  getCompetitionAverageGoalsPerTeam,
  getStandingForTeam,
  getStoredPredictionRow,
  updatePredictionEvaluationOnly,
  upsertPrediction,
} from './database.ts';

const MIN_MATCHES_FOR_PREDICTION = 5;

function factorial(n: number): number {
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

function poissonPmf(k: number, lambda: number): number {
  return (Math.pow(lambda, k) * Math.exp(-lambda)) / factorial(k);
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function computeFormFactor(form: FormResult[] | null): number {
  if (!form || form.length === 0) return 1.0;
  let pts = 0;
  for (const r of form) {
    if (r === 'V') pts += 3;
    else if (r === 'N') pts += 1;
  }
  const maxPts = form.length * 3;
  const ratio = pts / maxPts; // 0.0 to 1.0, neutral is 0.5
  return 0.92 + ratio * 0.16; // 0.92 to 1.08 subtle factual adjustment
}

function formatFormText(form: FormResult[] | null): string {
  if (!form || form.length === 0) return 'non communiquée';
  return form.join('-');
}

function evaluateSingleMarket(
  market: MarketPredictionItem['market'],
  selection: string,
  homeTeam: string,
  awayTeam: string,
  homeScore: number,
  awayScore: number
): PredictionEvaluationStatus {
  const totalGoals = homeScore + awayScore;

  if (market === '1N2') {
    if (selection.includes('Match nul')) {
      return homeScore === awayScore ? 'won' : 'lost';
    }
    if (selection.includes(homeTeam)) {
      return homeScore > awayScore ? 'won' : 'lost';
    }
    if (selection.includes(awayTeam)) {
      return awayScore > homeScore ? 'won' : 'lost';
    }
    return 'unavailable';
  }

  if (market === 'Double chance') {
    if (selection.startsWith('1N')) {
      return homeScore >= awayScore ? 'won' : 'lost';
    }
    if (selection.startsWith('N2')) {
      return awayScore >= homeScore ? 'won' : 'lost';
    }
    if (selection.startsWith('12')) {
      return homeScore !== awayScore ? 'won' : 'lost';
    }
    return 'unavailable';
  }

  if (market === 'Plus/Moins de buts') {
    if (selection.includes('Plus de 1,5')) return totalGoals >= 2 ? 'won' : 'lost';
    if (selection.includes('Plus de 2,5')) return totalGoals >= 3 ? 'won' : 'lost';
    if (selection.includes('Moins de 2,5')) return totalGoals <= 2 ? 'won' : 'lost';
    if (selection.includes('Moins de 3,5')) return totalGoals <= 3 ? 'won' : 'lost';
    return 'unavailable';
  }

  if (market === 'BTTS') {
    const bothScored = homeScore > 0 && awayScore > 0;
    if (selection.startsWith('Oui')) return bothScored ? 'won' : 'lost';
    if (selection.startsWith('Non')) return !bothScored ? 'won' : 'lost';
    return 'unavailable';
  }

  return 'unavailable';
}

export function analyzeAndPersistMatch(match: {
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
}): { generated: boolean; verified: boolean } {
  const existingPred = getStoredPredictionRow(match.id);
  const isFinished =
    match.statusCode === 'FINISHED' &&
    match.homeScore !== null &&
    match.awayScore !== null;
  const kickoffMs = new Date(match.utcDate).getTime();
  const hasAlreadyStarted =
    match.statusCode === 'LIVE' ||
    match.statusCode === 'FINISHED' ||
    (Number.isFinite(kickoffMs) && kickoffMs <= Date.now());

  // If a pre-match prediction was already locked before kickoff, NEVER overwrite it;
  // only verify it automatically once the official final score arrives.
  if (existingPred && existingPred.lockedBeforeKickoff && existingPred.sufficientData) {
    if (isFinished && existingPred.overallEvaluation === 'pending') {
      const evaluatedMarkets: MarketPredictionItem[] = existingPred.markets.map((m) => ({
        ...m,
        evaluation: evaluateSingleMarket(
          m.market,
          m.selection,
          match.homeTeam,
          match.awayTeam,
          match.homeScore!,
          match.awayScore!
        ),
      }));

      const primaryMatch = evaluatedMarkets.find(
        (m) => m.market === existingPred.primaryMarket
      );
      const overall: PredictionEvaluationStatus =
        primaryMatch?.evaluation ?? 'unavailable';

      updatePredictionEvaluationOnly(match.id, evaluatedMarkets, overall);
      return { generated: false, verified: overall === 'won' || overall === 'lost' };
    }
    return { generated: false, verified: false };
  }

  // Never generate retroactive predictions for matches that already started or finished
  // before the system observed them pre-kickoff.
  if (hasAlreadyStarted) {
    if (!existingPred || existingPred.sufficientData) {
      upsertPrediction({
        matchId: match.id,
        lockedBeforeKickoff: false,
        sufficientData: false,
        insufficiencyReason: isFinished
          ? 'Match déjà terminé lors de la première collecte : aucun pronostic rétroactif n’est généré.'
          : 'Match déjà commencé lors de la première collecte : aucun pronostic après coup d’envoi n’est généré.',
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
        homeStats: getStandingForTeam(match.competitionSlug, match.homeKey),
        awayStats: getStandingForTeam(match.competitionSlug, match.awayKey),
        overallEvaluation: 'unavailable',
      });
    }
    return { generated: false, verified: false };
  }

  const homeStats: TeamStandingSnapshot | null = getStandingForTeam(
    match.competitionSlug,
    match.homeKey
  );
  const awayStats: TeamStandingSnapshot | null = getStandingForTeam(
    match.competitionSlug,
    match.awayKey
  );

  // Strict Data Sufficiency Check: NEVER invent statistics or predictions
  if (
    !homeStats ||
    !awayStats ||
    homeStats.played < MIN_MATCHES_FOR_PREDICTION ||
    awayStats.played < MIN_MATCHES_FOR_PREDICTION
  ) {
    const missingDetails: string[] = [];
    if (!homeStats || homeStats.played < MIN_MATCHES_FOR_PREDICTION) {
      missingDetails.push(
        `${match.homeTeam} (${homeStats ? `${homeStats.played} matchs` : 'classement absent'})`
      );
    }
    if (!awayStats || awayStats.played < MIN_MATCHES_FOR_PREDICTION) {
      missingDetails.push(
        `${match.awayTeam} (${awayStats ? `${awayStats.played} matchs` : 'classement absent'})`
      );
    }

    upsertPrediction({
      matchId: match.id,
      lockedBeforeKickoff: false,
      sufficientData: false,
      insufficiencyReason: `Données insuffisantes (minimum ${MIN_MATCHES_FOR_PREDICTION} matchs officiels requis par équipe) : ${missingDetails.join(', ')}.`,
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
      homeStats,
      awayStats,
      overallEvaluation: 'unavailable',
    });
    return { generated: false, verified: false };
  }

  // Compute factual goal averages from real standings
  const homeAvgFor = homeStats.goalsFor / homeStats.played;
  const homeAvgAgainst = homeStats.goalsAgainst / homeStats.played;
  const awayAvgFor = awayStats.goalsFor / awayStats.played;
  const awayAvgAgainst = awayStats.goalsAgainst / awayStats.played;

  const leagueAvg =
    getCompetitionAverageGoalsPerTeam(match.competitionSlug) ??
    Math.max(1.0, (homeAvgFor + homeAvgAgainst + awayAvgFor + awayAvgAgainst) / 4);

  const homeForm = match.homeForm ?? homeStats.form;
  const awayForm = match.awayForm ?? awayStats.form;

  const homeAttack = homeAvgFor / leagueAvg;
  const awayDefense = awayAvgAgainst / leagueAvg;
  const awayAttack = awayAvgFor / leagueAvg;
  const homeDefense = homeAvgAgainst / leagueAvg;

  // Home advantage factor calibrated with real recent form
  const lambdaHome = clamp(
    homeAttack * awayDefense * leagueAvg * 1.12 * computeFormFactor(homeForm),
    0.35,
    3.6
  );
  const lambdaAway = clamp(
    awayAttack * homeDefense * leagueAvg * 0.90 * computeFormFactor(awayForm),
    0.3,
    3.2
  );

  // Exact Poisson score matrix up to 7 goals per side
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over15 = 0;
  let over25 = 0;
  let over35 = 0;
  let bttsYes = 0;

  for (let h = 0; h <= 7; h++) {
    const pH = poissonPmf(h, lambdaHome);
    for (let a = 0; a <= 7; a++) {
      const pA = poissonPmf(a, lambdaAway);
      const p = pH * pA;
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p;

      if (h + a >= 2) over15 += p;
      if (h + a >= 3) over25 += p;
      if (h + a >= 4) over35 += p;
      if (h >= 1 && a >= 1) bttsYes += p;
    }
  }

  // Normalize 1N2 sum to 100%
  const sum1N2 = homeWin + draw + awayWin || 1;
  const pHome = homeWin / sum1N2;
  const pDraw = draw / sum1N2;
  const pAway = awayWin / sum1N2;
  const pUnder25 = Math.max(0, 1 - over25);
  const pUnder35 = Math.max(0, 1 - over35);
  const pBttsNo = Math.max(0, 1 - bttsYes);

  // 1. 1N2 market
  let pick1N2: string;
  let prob1N2: number;
  if (pHome >= pAway && pHome >= pDraw) {
    pick1N2 = `Victoire ${match.homeTeam}`;
    prob1N2 = pHome;
  } else if (pAway > pHome && pAway >= pDraw) {
    pick1N2 = `Victoire ${match.awayTeam}`;
    prob1N2 = pAway;
  } else {
    pick1N2 = 'Match nul';
    prob1N2 = pDraw;
  }

  // 2. Double Chance market
  const p1N = pHome + pDraw;
  const pN2 = pAway + pDraw;
  const p12 = pHome + pAway;
  let pickDC: string;
  let probDC: number;
  if (p1N >= pN2 && p1N >= p12) {
    pickDC = `1N (${match.homeTeam} ou nul)`;
    probDC = p1N;
  } else if (pN2 >= p1N && pN2 >= p12) {
    pickDC = `N2 (Nul ou ${match.awayTeam})`;
    probDC = pN2;
  } else {
    pickDC = `12 (${match.homeTeam} ou ${match.awayTeam})`;
    probDC = p12;
  }

  // 3. Over/Under goals market
  let pickOU: string;
  let probOU: number;
  if (over25 >= 0.56) {
    pickOU = 'Plus de 2,5 buts';
    probOU = over25;
  } else if (pUnder25 >= 0.56) {
    pickOU = 'Moins de 2,5 buts';
    probOU = pUnder25;
  } else if (over15 >= 0.72) {
    pickOU = 'Plus de 1,5 buts';
    probOU = over15;
  } else {
    pickOU = 'Moins de 3,5 buts';
    probOU = pUnder35;
  }

  // 4. BTTS market
  let pickBtts: string;
  let probBtts: number;
  if (bttsYes >= 0.54) {
    pickBtts = 'Oui (les deux équipes marquent)';
    probBtts = bttsYes;
  } else {
    pickBtts = 'Non (au moins une cage inviolée)';
    probBtts = pBttsNo;
  }

  const markets: MarketPredictionItem[] = [
    {
      market: '1N2',
      selection: pick1N2,
      probability: Math.round(prob1N2 * 100),
      evaluation: 'pending',
    },
    {
      market: 'Double chance',
      selection: pickDC,
      probability: Math.round(probDC * 100),
      evaluation: 'pending',
    },
    {
      market: 'Plus/Moins de buts',
      selection: pickOU,
      probability: Math.round(probOU * 100),
      evaluation: 'pending',
    },
    {
      market: 'BTTS',
      selection: pickBtts,
      probability: Math.round(probBtts * 100),
      evaluation: 'pending',
    },
  ];

  // Choose primary recommendation: prefer strong direct 1N2 (>= 55%), otherwise highest probability market
  let primaryItem = markets[0];
  if (prob1N2 >= 0.55) {
    primaryItem = markets[0];
  } else {
    primaryItem = [...markets].sort((a, b) => b.probability - a.probability)[0];
  }

  // Objective Confidence Score (0-100) strictly derived from real data quality & probability edge
  const sampleQuality = clamp(Math.min(homeStats.played, awayStats.played) / 15, 0.35, 1.0);
  const probStrength = clamp(primaryItem.probability / 100, 0.35, 0.92);
  const formBonus = homeForm && awayForm ? 0.06 : 0;
  const rawConfidence = Math.round(
    clamp((probStrength * 0.65 + sampleQuality * 0.29 + formBonus) * 100, 35, 92)
  );
  const confidenceLevel: 'Élevée' | 'Modérée' | 'Prudence' =
    rawConfidence >= 72 ? 'Élevée' : rawConfidence >= 58 ? 'Modérée' : 'Prudence';

  // Factual French analysis bullets referencing ONLY real database figures
  const tacticalAnalysis: string[] = [
    `${match.homeTeam} est ${homeStats.rank}e avec ${homeStats.points} pts en ${homeStats.played} matchs (${homeStats.wins}V, ${homeStats.draws}N, ${homeStats.losses}D ; ${homeStats.goalsFor} buts marqués, ${homeStats.goalsAgainst} encaissés).`,
    `${match.awayTeam} est ${awayStats.rank}e avec ${awayStats.points} pts en ${awayStats.played} matchs (${awayStats.wins}V, ${awayStats.draws}N, ${awayStats.losses}D ; ${awayStats.goalsFor} buts marqués, ${awayStats.goalsAgainst} encaissés).`,
    `Moyennes observées cette saison : ${homeAvgFor.toFixed(2)} but(s)/match pour ${match.homeTeam} contre ${awayAvgAgainst.toFixed(2)} encaissé(s) par ${match.awayTeam} ; projection Poisson : ${lambdaHome.toFixed(2)} — ${lambdaAway.toFixed(2)} buts attendus.`,
  ];

  if (homeForm || awayForm) {
    tacticalAnalysis.push(
      `Forme récente vérifiée : ${match.homeTeam} (${formatFormText(homeForm)}) face à ${match.awayTeam} (${formatFormText(awayForm)}).`
    );
  }

  // Evaluate immediately only if a previously pending match just finished
  let overallEval: PredictionEvaluationStatus = 'pending';
  let finalMarkets = markets;
  if (isFinished) {
    finalMarkets = markets.map((m) => ({
      ...m,
      evaluation: evaluateSingleMarket(
        m.market,
        m.selection,
        match.homeTeam,
        match.awayTeam,
        match.homeScore!,
        match.awayScore!
      ),
    }));
    const pEval = finalMarkets.find((m) => m.market === primaryItem.market);
    overallEval = pEval?.evaluation ?? 'unavailable';
  }

  const record: StoredPredictionInput = {
    matchId: match.id,
    lockedBeforeKickoff: match.statusCode === 'SCHEDULED',
    sufficientData: true,
    insufficiencyReason: null,
    homeWinProb: Math.round(pHome * 100),
    drawProb: Math.round(pDraw * 100),
    awayWinProb: Math.round(pAway * 100),
    expectedHomeGoals: Number(lambdaHome.toFixed(2)),
    expectedAwayGoals: Number(lambdaAway.toFixed(2)),
    primaryPick: primaryItem.selection,
    primaryMarket: primaryItem.market,
    confidenceScore: rawConfidence,
    confidenceLevel,
    markets: finalMarkets,
    tacticalAnalysis,
    homeStats,
    awayStats,
    overallEvaluation: overallEval,
  };

  upsertPrediction(record);
  return { generated: true, verified: overallEval === 'won' || overallEval === 'lost' };
}
