export type NavSection =
  | 'accueil'
  | 'football'
  | 'scores_exacts'
  | 'vip'
  | 'actualites'
  | 'astuces'
  | 'compte';

export type MatchDayFilter = 'en_direct' | 'hier' | 'aujourd_hui' | 'demain' | 'prochains_jours';

export type LeagueCategory =
  | 'Toutes'
  | 'Ligue 1'
  | 'Premier League'
  | 'La Liga'
  | 'Serie A'
  | 'Bundesliga'
  | 'Europe';

export type FormResult = 'V' | 'N' | 'D';

export type MatchLifecycleStatus = 'SCHEDULED' | 'LIVE' | 'FINISHED' | 'POSTPONED';

export type PredictionEvaluationStatus = 'pending' | 'won' | 'lost' | 'unavailable';

export type DataAvailabilityStatus = 'loading' | 'connected' | 'unavailable' | 'error';

export interface TeamStandingSnapshot {
  competitionSlug: string;
  teamName: string;
  rank: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  form: FormResult[] | null;
  sourceName: string;
}

export interface MarketPredictionItem {
  market: '1N2' | 'Double chance' | 'Plus/Moins de buts' | 'BTTS';
  selection: string;
  probability: number;
  evaluation: PredictionEvaluationStatus;
}

export interface MatchAutoAnalysis {
  sufficientData: boolean;
  insufficiencyReason: string | null;
  lockedBeforeKickoff: boolean;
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
  isVipSelection?: boolean;
  vipLocked?: boolean;
  requiredPlan?: VipPlanId | null;
}

export interface MatchPrediction {
  id: string;
  parisDate: string;
  utcDate: string;
  dateLabel: string;
  kickoff: string;
  league: Exclude<LeagueCategory, 'Toutes'>;
  competitionSlug: string;
  competitionLabel: string;
  stadium: string | null;
  homeTeam: string;
  awayTeam: string;
  homeLogo?: string | null;
  awayLogo?: string | null;
  statusCode: MatchLifecycleStatus;
  matchStatus: string;
  clock: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homeForm: FormResult[] | null;
  awayForm: FormResult[] | null;
  sources: string[];
  analysis: MatchAutoAnalysis;
  updatedAt: string;
}

export interface SourceHealthItem {
  id: string;
  name: string;
  freeTier: string;
  configured: boolean;
  status: 'ok' | 'degraded' | 'unconfigured';
  lastMatchesCount: number;
  lastError: string | null;
}

export interface AutomationStats {
  totalStoredMatches: number;
  liveMatchesCount?: number;
  todayMatchesCount: number;
  tomorrowMatchesCount: number;
  upcomingMatchesCount: number;
  predictionsGeneratedCount: number;
  verifiedPredictionsCount: number;
  validatedPredictionsCount: number;
  standingsTeamsCount: number;
  newsArticlesCount: number;
}

export interface FootballApiStatus {
  status: 'connected' | 'unavailable';
  syncInProgress: boolean;
  lastSyncAt: string | null;
  nextSyncAt: string | null;
  lastNewMatchesCount: number;
  activeSources: SourceHealthItem[];
  stats: AutomationStats;
  newsConnected: boolean;
  updatedAt: string;
}

export interface PastResultDateOption {
  isoDate: string;
  label: string;
  shortLabel: string;
  count: number;
}

export interface FootballMatchesResponse {
  status: 'connected' | 'unavailable' | 'error';
  dayFilter: MatchDayFilter;
  dateRangeLabel: string;
  lastSyncAt: string | null;
  activeProviders: string[];
  message?: string;
  selectedPastDate?: string | null;
  minPastDate?: string | null;
  maxPastDate?: string | null;
  availablePastDates?: PastResultDateOption[];
  refreshIntervalSeconds?: number;
  matches: MatchPrediction[];
}

export interface FootballStandingsResponse {
  status: 'connected' | 'unavailable' | 'error';
  competitionSlug: string;
  competitionLabel: string;
  updatedAt: string | null;
  standings: TeamStandingSnapshot[];
}

export interface NewsArticle {
  id: string;
  title: string;
  excerpt: string;
  category: string;
  publishedAt: string;
  readTime: string | null;
  author: string | null;
  imagePath: string | null;
  imageAlt: string;
  url: string | null;
  paragraphs: string[];
  sourceName: string;
}

export interface FootballNewsResponse {
  status: 'connected' | 'unavailable' | 'error';
  sources: string[];
  updatedAt: string;
  message?: string;
  articles: NewsArticle[];
}

export type TipCategory = 'Toutes' | 'Gestion de capital' | 'Analyse tactique' | 'Psychologie';

export interface StrategyTip {
  id: string;
  orderLabel: string;
  title: string;
  category: Exclude<TipCategory, 'Toutes'>;
  level: 'Essentiel' | 'Intermédiaire' | 'Avancé';
  summary: string;
  steps: string[];
  practicalExample: string;
}

export interface UserProfile {
  fullName: string;
  email: string;
  favoriteClub: string;
  preferredLeague: Exclude<LeagueCategory, 'Toutes'>;
  bankroll: number;
  riskProfile: 'prudent' | 'equilibre' | 'dynamique';
  theme: 'light' | 'dark';
  notifications: {
    dailyMatches: boolean;
    preMatchAlerts: boolean;
    majorNews: boolean;
  };
}

export type UserRole = 'user' | 'admin';

export type VipPlanId = 'vip1' | 'vip2' | 'vip3' | 'vip4';

export type VipSubscriptionStatus = 'none' | 'active' | 'expired' | 'revoked';

export type VipPaymentRequestStatus = 'pending' | 'approved' | 'rejected';

export interface VipPlanDefinition {
  id: VipPlanId;
  name: string;
  tagline: string;
  priceFcfa: number;
  priceLabel: string;
  durationDays: number;
  recommended: boolean;
  features: string[];
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  createdAt: string;
}

export interface UserSubscriptionInfo {
  status: VipSubscriptionStatus;
  planId: VipPlanId | null;
  planName: string | null;
  priceFcfa: number | null;
  activatedAt: string | null;
  expiresAt: string | null;
  daysRemaining: number;
  isVipActive: boolean;
}

export interface VipPaymentRequest {
  id: string;
  planId: VipPlanId;
  planName: string;
  amountFcfa: number;
  whatsappContact: string | null;
  paymentReference: string | null;
  userNote: string | null;
  status: VipPaymentRequestStatus;
  adminNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface AuthSessionState {
  authenticated: boolean;
  user: AuthenticatedUser | null;
  subscription: UserSubscriptionInfo;
  canAccessVip: boolean;
  paymentRequests: VipPaymentRequest[];
  adminBootstrapAvailable: boolean;
  whatsappDisplay: string;
  whatsappDigits: string;
  emailVerified?: boolean;
  needsAdminEmailVerification?: boolean;
}

export interface VipPredictionItem {
  matchId: string;
  dateLabel: string;
  kickoff: string;
  competitionLabel: string;
  league: Exclude<LeagueCategory, 'Toutes'>;
  homeTeam: string;
  awayTeam: string;
  homeLogo?: string | null;
  awayLogo?: string | null;
  statusCode: MatchLifecycleStatus;
  matchStatus: string;
  homeScore: number | null;
  awayScore: number | null;
  accessTier: 'free' | 'vip';
  tierLabel: string;
  locked: boolean;
  requiredPlan?: VipPlanId | null;
  primaryPick: string | null;
  primaryMarket: string | null;
  confidenceScore: number | null;
  confidenceLevel: 'Élevée' | 'Modérée' | 'Prudence' | null;
  markets: MarketPredictionItem[];
  tacticalAnalysis: string[];
  expectedHomeGoals: number | null;
  expectedAwayGoals: number | null;
  overallEvaluation: PredictionEvaluationStatus;
  sources: string[];
}

export interface VipPredictionsFeedResponse {
  status: 'connected' | 'unavailable' | 'error';
  dayFilter: MatchDayFilter;
  dateRangeLabel: string;
  lastSyncAt: string | null;
  canAccessVip: boolean;
  viewerRole: 'visitor' | 'user' | 'admin';
  activePlanName: string | null;
  freePredictions: VipPredictionItem[];
  vipPredictions: VipPredictionItem[];
}

export interface AdminPaymentRequestItem extends VipPaymentRequest {
  userId: string;
  userName: string;
  userEmail: string;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  createdAt: string;
  subscription: UserSubscriptionInfo;
}

export interface AdminVipOverviewResponse {
  plans: VipPlanDefinition[];
  pendingRequestsCount: number;
  activeSubscribersCount: number;
  expiredSubscribersCount: number;
  paymentRequests: AdminPaymentRequestItem[];
  users: AdminUserSummary[];
}

export interface SqliteBackupInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  integrityOk: boolean;
  counts: {
    matches: number;
    predictions: number;
    team_standings: number;
    news_articles: number;
    users: number;
    vip_subscriptions: number;
    vip_payment_requests: number;
  } | null;
}

export interface SecurityAuditLogEntry {
  id: string | number;
  eventType: string;
  actorUserId: string | null;
  actorEmail: string | null;
  ipAddress: string | null;
  targetId: string | null;
  outcome: 'ok' | 'blocked' | 'error';
  details: string | null;
  createdAt: string;
}

export type ExactScoreStatus = 'pending' | 'won' | 'lost' | 'cancelled';

export type ExactScoreConfidenceLevel = 'Élevée' | 'Modérée' | 'Prudence';

export interface ExactScoreItem {
  id: string;
  matchId: string;
  parisDate: string;
  utcDate: string;
  dateLabel: string;
  kickoff: string;
  league: Exclude<LeagueCategory, 'Toutes'>;
  competitionLabel: string;
  homeTeam: string;
  awayTeam: string;
  homeLogo: string | null;
  awayLogo: string | null;
  matchStatusCode: MatchLifecycleStatus;
  matchStatusLabel: string;
  matchClock: string | null;
  actualHomeScore: number | null;
  actualAwayScore: number | null;
  status: ExactScoreStatus;
  locked: boolean;
  kickoffLocked: boolean;
  predictedHomeScore: number | null;
  predictedAwayScore: number | null;
  predictedScoreLabel: string | null;
  detailedAnalysis: string | null;
  confidenceLevel: ExactScoreConfidenceLevel | null;
  confidenceScore: number | null;
  settledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExactScorePerformanceStats {
  total: number;
  pending: number;
  won: number;
  lost: number;
  cancelled: number;
  settled: number;
  winRatePct: number | null;
}

export interface ExactScoresFeedResponse {
  status: 'connected' | 'unavailable' | 'error';
  canAccessVip: boolean;
  viewerRole: 'visitor' | 'user' | 'admin';
  activePlanName: string | null;
  lastSyncAt: string | null;
  stats: ExactScorePerformanceStats;
  activePredictions: ExactScoreItem[];
  historyPredictions: ExactScoreItem[];
}

export interface EligibleExactScoreMatch {
  matchId: string;
  parisDate: string;
  utcDate: string;
  dateLabel: string;
  kickoff: string;
  league: Exclude<LeagueCategory, 'Toutes'>;
  competitionLabel: string;
  homeTeam: string;
  awayTeam: string;
  homeLogo: string | null;
  awayLogo: string | null;
}



