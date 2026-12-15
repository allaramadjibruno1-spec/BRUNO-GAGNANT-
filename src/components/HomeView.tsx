import React from 'react';
import { ArrowRight, Trophy, Newspaper, Lightbulb, UserCheck } from 'lucide-react';
import {
  DataAvailabilityStatus,
  FootballApiStatus,
  MatchPrediction,
  NavSection,
  NewsArticle,
  StrategyTip,
} from '../types';
import { HERO_IMAGE } from '../data/appData';
import { BrandLogo } from './BrandLogo';
import { ResilientImage } from './ResilientImage';
import { TeamLogo } from './TeamLogo';

interface HomeViewProps {
  onNavigate: (section: NavSection) => void;
  apiStatus: FootballApiStatus | null;
  footballStatus: DataAvailabilityStatus;
  matches: MatchPrediction[];
  isUpcomingFallback?: boolean;
  newsStatus: DataAvailabilityStatus;
  articles: NewsArticle[];
  featuredTip: StrategyTip;
  totalTipsCount: number;
  onSelectMatch: (match: MatchPrediction) => void;
  onSelectArticle: (article: NewsArticle) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onNavigate,
  apiStatus,
  footballStatus,
  matches,
  isUpcomingFallback = false,
  newsStatus,
  articles,
  featuredTip,
  totalTipsCount,
  onSelectMatch,
  onSelectArticle,
}) => {
  const safeMatches = Array.isArray(matches) ? matches : [];
  const safeArticles = Array.isArray(articles) ? articles : [];

  // Prefer a scheduled or live match with a generated prediction as the featured spotlight
  const featuredMatch =
    safeMatches.find((m) => m?.analysis?.sufficientData && m.statusCode !== 'FINISHED') ??
    safeMatches.find((m) => m?.analysis?.sufficientData) ??
    safeMatches[0] ??
    null;

  const leadArticle = safeArticles[0] ?? null;
  const isFootballLive = footballStatus === 'connected' && featuredMatch !== null;
  const isNewsLive = newsStatus === 'connected' && leadArticle !== null;
  const spotlightLabel = isUpcomingFallback ? 'Prochaine affiche' : 'Affiche du jour';

  const todayFormatted = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Paris',
  }).format(new Date());

  const stats = apiStatus?.stats;
  const activeSourceNames = Array.isArray(apiStatus?.activeSources)
    ? apiStatus.activeSources
        .filter((s) => s.configured && s.status === 'ok')
        .map((s) => s.name)
    : [];

  return (
    <div className="space-y-10 sm:space-y-14">
      {/* Hero Split Showcase with BRUNO GAGNANT Identity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-10 flex flex-col justify-between">
          <div>
            <div className="mb-7 pb-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <BrandLogo size="lg" showTagline />
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 capitalize">
                {todayFormatted}
              </span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold tracking-tight text-[#0F1F18] dark:text-white leading-[1.1] text-balance">
              Matchs du jour, analyses automatiques et pronostics fondés sur les chiffres réels.
            </h1>

            <p className="mt-4 text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              BRUNO GAGNANT collecte automatiquement les rencontres des grands championnats, leurs classements officiels et leurs résultats réels pour calculer des analyses fiables sur Android et ordinateur, sans aucune saisie manuelle.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('football')}
              className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <span>Voir les matchs du jour</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('astuces')}
              className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0F1F18] dark:text-slate-100 text-sm font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <span>Calculateur & astuces</span>
            </button>
          </div>
        </div>

        {/* Visual Hero Frame — Strictly Real Data or Clear Unavailable State */}
        <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 min-h-[300px] lg:min-h-full bg-slate-900">
          <ResilientImage
            src={HERO_IMAGE}
            alt="Stade européen illuminé avant le coup d'envoi"
            className="w-full h-full object-cover lg:absolute lg:inset-0"
            fallbackLabel="Stade BRUNO GAGNANT"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/15" />

          <div className="absolute inset-x-0 bottom-0 p-6 sm:p-7 text-white">
            {footballStatus === 'loading' || (apiStatus?.syncInProgress && !featuredMatch) ? (
              <div>
                <p className="text-xs font-medium text-emerald-300">Collecte automatique en cours</p>
                <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight">
                  Synchronisation des rencontres...
                </h2>
              </div>
            ) : isFootballLive ? (
              <div>
                <p className="text-xs font-medium text-emerald-300">
                  {spotlightLabel} · {featuredMatch.competitionLabel} · {featuredMatch.kickoff}
                </p>
                <h2 className="mt-1.5 font-display text-xl sm:text-2xl font-bold tracking-tight flex flex-wrap items-center gap-2">
                  <TeamLogo
                    logoUrl={featuredMatch.homeLogo}
                    teamName={featuredMatch.homeTeam}
                    size="xs"
                    className="bg-white/95 border-white/40"
                  />
                  <span>{featuredMatch.homeTeam}</span>
                  <span className="text-emerald-300 font-normal">—</span>
                  <span>{featuredMatch.awayTeam}</span>
                  <TeamLogo
                    logoUrl={featuredMatch.awayLogo}
                    teamName={featuredMatch.awayTeam}
                    size="xs"
                    className="bg-white/95 border-white/40"
                  />
                </h2>
                <p className="mt-2 text-sm text-slate-200">
                  {featuredMatch.analysis.vipLocked ? (
                    <span className="text-amber-300 font-semibold">
                      Sélection VIP verrouillée · Réservée aux abonnés VIP actifs
                    </span>
                  ) : featuredMatch.analysis.sufficientData && featuredMatch.analysis.primaryPick ? (
                    <>
                      Pronostic :{' '}
                      <strong className="text-white">{featuredMatch.analysis.primaryPick}</strong>
                      {featuredMatch.analysis.confidenceScore !== null && (
                        <>
                          {' '}
                          · Confiance{' '}
                          <span className="font-mono-data text-amber-300 font-semibold">
                            {featuredMatch.analysis.confidenceScore} %
                          </span>
                        </>
                      )}
                    </>
                  ) : (
                    <span>Pronostic : Données indisponibles</span>
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => onSelectMatch(featuredMatch)}
                  className="mt-4 inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-white text-[#0F1F18] hover:bg-emerald-50 text-sm font-semibold transition-colors duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <span>Lire l’analyse complète</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div>
                <p className="text-xs font-medium text-amber-300">Affiche du jour</p>
                <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight">
                  Données indisponibles
                </h2>
                <p className="mt-2 text-sm text-slate-200 leading-relaxed">
                  Aucune rencontre n’est disponible pour la journée en cours. Consultez les prochains jours dans la rubrique Football.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('football')}
                  className="mt-4 inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-white text-[#0F1F18] hover:bg-emerald-50 text-sm font-semibold transition-colors duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <span>Ouvrir la rubrique Football</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 4-Column Real Database Metrics Strip */}
      <section aria-label="Synthèse automatique" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Matchs aujourd’hui / demain
          </p>
          <p className="mt-2 font-mono-data text-xl sm:text-2xl font-bold text-[#0F1F18] dark:text-white">
            {stats
              ? `${stats.todayMatchesCount} / ${stats.tomorrowMatchesCount}`
              : 'Données indisponibles'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats ? `${stats.upcomingMatchesCount} à venir ensuite` : 'Synchronisation automatique'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Analyses calculées
          </p>
          <p className="mt-2 font-mono-data text-xl sm:text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {stats ? `${stats.predictionsGeneratedCount} matchs` : 'Données indisponibles'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats && stats.standingsTeamsCount > 0
              ? `Sur ${stats.standingsTeamsCount} équipes classées`
              : 'Données officielles requises'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Sources actives (0 FCFA)
          </p>
          <p className="mt-2 font-mono-data text-xl sm:text-2xl font-bold text-[#0F1F18] dark:text-white">
            {activeSourceNames.length > 0 ? `${activeSourceNames.length} sources` : 'En attente'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            {activeSourceNames.length > 0 ? activeSourceNames.join(' · ') : 'Connexion en cours'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Actualités & stratégies
          </p>
          <p className="mt-2 font-mono-data text-xl sm:text-2xl font-bold text-[#0F1F18] dark:text-white">
            {stats ? `${stats.newsArticlesCount} actus · ${totalTipsCount} guides` : `${totalTipsCount} guides`}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Mises à jour automatiques
          </p>
        </div>
      </section>

      {/* Direct Navigation Cards Across All 4 Core Sections */}
      <section aria-labelledby="home-rubriques-title" className="space-y-5">
        <div>
          <h2
            id="home-rubriques-title"
            className="font-display text-2xl font-bold tracking-tight text-[#0F1F18] dark:text-white"
          >
            À la une dans vos rubriques
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Accédez directement aux rencontres analysées, aux actualités sportives, aux stratégies et à votre compte.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Card 1: Football */}
          <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-3 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>
                  Rubrique Football{featuredMatch ? ` · ${featuredMatch.competitionLabel}` : ''}
                </span>
                <Trophy className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              </div>

              {isFootballLive ? (
                <>
                  <h3 className="mt-3 font-display text-lg sm:text-xl font-bold text-[#0F1F18] dark:text-white flex flex-wrap items-center gap-2">
                    <TeamLogo logoUrl={featuredMatch.homeLogo} teamName={featuredMatch.homeTeam} size="sm" />
                    <span>{featuredMatch.homeTeam}</span>
                    <span className="text-slate-400 font-normal text-base">vs</span>
                    <span>{featuredMatch.awayTeam}</span>
                    <TeamLogo logoUrl={featuredMatch.awayLogo} teamName={featuredMatch.awayTeam} size="sm" />
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {featuredMatch.dateLabel} à {featuredMatch.kickoff} · {featuredMatch.matchStatus}
                    {featuredMatch.homeScore !== null && featuredMatch.awayScore !== null
                      ? ` (${featuredMatch.homeScore} - ${featuredMatch.awayScore})`
                      : ''}
                  </p>
                  <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-sm">
                    <span className="font-semibold text-emerald-800 dark:text-emerald-400 truncate">
                      {featuredMatch.analysis.vipLocked
                        ? 'Sélection VIP verrouillée'
                        : featuredMatch.analysis.primaryPick ?? 'Données indisponibles'}
                    </span>
                    {featuredMatch.analysis.confidenceScore !== null && (
                      <span className="font-mono-data font-bold text-[#0F1F18] dark:text-white shrink-0">
                        {featuredMatch.analysis.confidenceScore} %
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <h3 className="mt-3 font-display text-xl font-bold text-[#0F1F18] dark:text-white">
                    Données indisponibles
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Ouvrez la rubrique Football pour consulter les rencontres de demain, des prochains jours ou les résultats récents.
                  </p>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('football')}
              className="mt-5 inline-flex items-center justify-between w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white transition-colors cursor-pointer"
            >
              <span>Ouvrir la rubrique Football</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </article>

          {/* Card 2: Actualités */}
          <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-3 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>
                  Rubrique Actualités{leadArticle ? ` · ${leadArticle.sourceName}` : ''}
                </span>
                <Newspaper className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              </div>

              {isNewsLive ? (
                <>
                  <h3 className="mt-3 font-display text-xl font-bold text-[#0F1F18] dark:text-white line-clamp-2">
                    {leadArticle.title}
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                    {leadArticle.excerpt}
                  </p>
                  <p className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    {leadArticle.category} · {leadArticle.publishedAt}
                  </p>
                </>
              ) : (
                <>
                  <h3 className="mt-3 font-display text-xl font-bold text-[#0F1F18] dark:text-white">
                    Données indisponibles
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Les flux d’actualités sportives sont en cours de chargement ou momentanément inaccessibles.
                  </p>
                </>
              )}
            </div>

            <div className="mt-5 flex flex-wrap gap-2.5">
              {isNewsLive && (
                <button
                  type="button"
                  onClick={() => onSelectArticle(leadArticle)}
                  className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>Lire l’article</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('actualites')}
                className="flex-1 inline-flex items-center justify-between min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Toutes les infos</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </article>

          {/* Card 3: Astuces */}
          <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-3 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Rubrique Astuces · {featuredTip.category}</span>
                <Lightbulb className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              </div>
              <h3 className="mt-3 font-display text-xl font-bold text-[#0F1F18] dark:text-white">
                {featuredTip.title}
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {featuredTip.summary}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('astuces')}
              className="mt-5 inline-flex items-center justify-between w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white transition-colors cursor-pointer"
            >
              <span>Découvrir les stratégies</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </article>

          {/* Card 4: Mon compte */}
          <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-3 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Rubrique Mon compte · Espace personnel</span>
                <UserCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              </div>
              <h3 className="mt-3 font-display text-xl font-bold text-[#0F1F18] dark:text-white">
                Gérer votre profil, votre capital et vos favoris
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Configurez votre club favori, votre budget de référence pour le calculateur de mise, le thème clair ou sombre et vos matchs suivis.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('compte')}
              className="mt-5 inline-flex items-center justify-between w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white transition-colors cursor-pointer"
            >
              <span>Accéder à Mon compte</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </article>
        </div>
      </section>
    </div>
  );
};
