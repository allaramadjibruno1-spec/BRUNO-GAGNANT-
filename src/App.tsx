/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type {
  AuthSessionState,
  DataAvailabilityStatus,
  FootballApiStatus,
  MatchDayFilter,
  MatchPrediction,
  NavSection,
  NewsArticle,
  PastResultDateOption,
  UserProfile,
} from './types';
import { DEFAULT_USER_PROFILE, TIPS_DATA } from './data/appData';
import { auth } from './firebase';
import {
  buildVisitorSessionState,
  loadFirebaseSessionState,
} from './services/firebaseVipService';
import {
  fetchFootballMatches,
  fetchFootballStatus,
  fetchMatchesByIds,
  fetchSportsNews,
  triggerServerSync,
} from './services/footballApi';
import { Header } from './components/Header';
import { MobileBottomNav } from './components/MobileBottomNav';
import { HomeView } from './components/HomeView';
import { FootballView } from './components/FootballView';
import { ExactScoresView } from './components/ExactScoresView';
import { VipView } from './components/VipView';
import { NewsView } from './components/NewsView';
import { TipsView } from './components/TipsView';
import { AccountView } from './components/AccountView';

const STORAGE_KEYS = {
  profile: 'bruno_gagnant_profile_v2',
  selectedMatches: 'bruno_gagnant_selected_matches_v2',
  savedArticles: 'bruno_gagnant_saved_articles_v2',
  masteredTips: 'bruno_gagnant_mastered_tips_v2',
};

function readProfileStorage(): UserProfile {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.profile);
    if (!raw) return DEFAULT_USER_PROFILE;
    const parsed = JSON.parse(raw) as Partial<UserProfile> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_USER_PROFILE;
    }
    const rawNotif =
      parsed.notifications && typeof parsed.notifications === 'object'
        ? parsed.notifications
        : DEFAULT_USER_PROFILE.notifications;
    const rawFullName =
      typeof parsed.fullName === 'string' ? parsed.fullName.trim() : '';
    const rawEmail =
      typeof parsed.email === 'string' ? parsed.email.trim() : '';
    const isLegacyFakeName =
      rawFullName.toLowerCase() === 'membre bruno gagnant';
    const isLegacyFakeEmail =
      rawEmail.toLowerCase() === 'membre@brunogagnant.fr';
    return {
      fullName: rawFullName && !isLegacyFakeName ? rawFullName : DEFAULT_USER_PROFILE.fullName,
      email: rawEmail && !isLegacyFakeEmail ? rawEmail : DEFAULT_USER_PROFILE.email,
      favoriteClub:
        typeof parsed.favoriteClub === 'string' && parsed.favoriteClub.trim()
          ? parsed.favoriteClub
          : DEFAULT_USER_PROFILE.favoriteClub,
      preferredLeague:
        typeof parsed.preferredLeague === 'string' && parsed.preferredLeague.trim()
          ? parsed.preferredLeague
          : DEFAULT_USER_PROFILE.preferredLeague,
      bankroll:
        typeof parsed.bankroll === 'number' && Number.isFinite(parsed.bankroll) && parsed.bankroll > 0
          ? parsed.bankroll
          : DEFAULT_USER_PROFILE.bankroll,
      riskProfile:
        parsed.riskProfile === 'prudent' ||
        parsed.riskProfile === 'equilibre' ||
        parsed.riskProfile === 'dynamique'
          ? parsed.riskProfile
          : DEFAULT_USER_PROFILE.riskProfile,
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      notifications: {
        dailyMatches:
          typeof rawNotif.dailyMatches === 'boolean'
            ? rawNotif.dailyMatches
            : DEFAULT_USER_PROFILE.notifications.dailyMatches,
        preMatchAlerts:
          typeof rawNotif.preMatchAlerts === 'boolean'
            ? rawNotif.preMatchAlerts
            : DEFAULT_USER_PROFILE.notifications.preMatchAlerts,
        majorNews:
          typeof rawNotif.majorNews === 'boolean'
            ? rawNotif.majorNews
            : DEFAULT_USER_PROFILE.notifications.majorNews,
      },
    };
  } catch {
    return DEFAULT_USER_PROFILE;
  }
}

function readStringArrayStorage(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('accueil');
  const [profile, setProfile] = useState<UserProfile>(() => readProfileStorage());
  const [selectedMatchIds, setSelectedMatchIds] = useState<string[]>(() =>
    readStringArrayStorage(STORAGE_KEYS.selectedMatches)
  );
  const [savedArticleIds, setSavedArticleIds] = useState<string[]>(() =>
    readStringArrayStorage(STORAGE_KEYS.savedArticles)
  );
  const [masteredTipIds, setMasteredTipIds] = useState<string[]>(() =>
    readStringArrayStorage(STORAGE_KEYS.masteredTips)
  );

  // Autonomous Server Status & Firebase Auth / VIP Session (Auth Readiness Gate)
  const [apiStatus, setApiStatus] = useState<FootballApiStatus | null>(null);
  const [authSession, setAuthSession] = useState<AuthSessionState | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Live Football Matches State
  const [dayFilter, setDayFilter] = useState<MatchDayFilter>('aujourd_hui');
  const [pastDateFilter, setPastDateFilter] = useState<string>('all_recent');
  const [availablePastDates, setAvailablePastDates] = useState<PastResultDateOption[]>([]);
  const [pastDateBounds, setPastDateBounds] = useState<{ min: string | null; max: string | null }>({
    min: null,
    max: null,
  });
  const [footballStatus, setFootballStatus] = useState<DataAvailabilityStatus>('loading');
  const [dateRangeLabel, setDateRangeLabel] = useState<string>('');
  const [footballMessage, setFootballMessage] = useState<string | undefined>(undefined);
  const [matches, setMatches] = useState<MatchPrediction[]>([]);
  const [homeFootballStatus, setHomeFootballStatus] = useState<DataAvailabilityStatus>('loading');
  const [homeMatches, setHomeMatches] = useState<MatchPrediction[]>([]);
  const [homeIsUpcomingFallback, setHomeIsUpcomingFallback] = useState(false);
  const [trackedMatches, setTrackedMatches] = useState<MatchPrediction[]>([]);
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  // Live Sports News State
  const [newsStatus, setNewsStatus] = useState<DataAvailabilityStatus>('loading');
  const [newsSources, setNewsSources] = useState<string[]>([]);
  const [newsMessage, setNewsMessage] = useState<string | undefined>(undefined);
  const [articles, setArticles] = useState<NewsArticle[]>([]);

  const [activeMatchDetail, setActiveMatchDetail] = useState<MatchPrediction | null>(null);
  const [activeArticleModal, setActiveArticleModal] = useState<NewsArticle | null>(null);
  const [vipAuthIntent, setVipAuthIntent] = useState<{
    mode: 'login' | 'register';
    nonce: number;
  } | null>(null);

  const loadStatus = useCallback(async (signal?: AbortSignal) => {
    try {
      const st = await fetchFootballStatus(signal);
      setApiStatus(st);
      return st;
    } catch {
      return null;
    }
  }, []);

  const loadMatches = useCallback(
    async (
      day: MatchDayFilter,
      signal?: AbortSignal,
      pastDate?: string,
      silent = false
    ) => {
      if (!silent) {
        setFootballStatus('loading');
      }
      try {
        const res = await fetchFootballMatches(
          day,
          signal,
          day === 'hier' ? pastDate : undefined
        );
        setFootballStatus(res.status);
        setDateRangeLabel(res.dateRangeLabel);
        setFootballMessage(res.message);
        setMatches(res.matches);
        if (day === 'hier') {
          if (Array.isArray(res.availablePastDates)) {
            setAvailablePastDates(res.availablePastDates);
          }
          setPastDateBounds({
            min: res.minPastDate ?? null,
            max: res.maxPastDate ?? null,
          });
        }
        if (day === 'aujourd_hui' && res.status === 'connected' && res.matches.length > 0) {
          setHomeFootballStatus('connected');
          setHomeMatches(res.matches);
          setHomeIsUpcomingFallback(false);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setFootballStatus('error');
        setFootballMessage('Données indisponibles : impossible de joindre le serveur.');
        setMatches([]);
      }
    },
    []
  );

  const loadHomeFeaturedMatches = useCallback(async (signal?: AbortSignal) => {
    try {
      const todayRes = await fetchFootballMatches('aujourd_hui', signal);
      if (todayRes.status === 'connected' && todayRes.matches.length > 0) {
        setHomeFootballStatus('connected');
        setHomeMatches(todayRes.matches);
        setHomeIsUpcomingFallback(false);
        return;
      }
      if (todayRes.status === 'connected') {
        const upcomingRes = await fetchFootballMatches('prochains_jours', signal);
        setHomeFootballStatus(upcomingRes.status);
        setHomeMatches(upcomingRes.matches);
        setHomeIsUpcomingFallback(upcomingRes.matches.length > 0);
        return;
      }
      setHomeFootballStatus(todayRes.status);
      setHomeMatches([]);
      setHomeIsUpcomingFallback(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setHomeFootballStatus('error');
      setHomeMatches([]);
      setHomeIsUpcomingFallback(false);
    }
  }, []);

  const loadNews = useCallback(async (signal?: AbortSignal) => {
    setNewsStatus('loading');
    try {
      const res = await fetchSportsNews(signal);
      setNewsStatus(res.status);
      setNewsSources(res.sources);
      setNewsMessage(res.message);
      setArticles(res.articles);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setNewsStatus('error');
      setNewsSources([]);
      setNewsMessage('Données indisponibles : impossible de joindre le serveur.');
      setArticles([]);
    }
  }, []);

  // Subscribe to Firebase Authentication state (Auth Readiness Gate)
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser) {
        if (!active) return;
        setAuthSession(buildVisitorSessionState());
        setAuthReady(true);
        return;
      }
      void loadFirebaseSessionState(fbUser)
        .then((session) => {
          if (!active) return;
          setAuthSession(session);
          setAuthReady(true);
        })
        .catch(() => {
          if (!active) return;
          setAuthSession(buildVisitorSessionState());
          setAuthReady(true);
        });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Load status and matches once auth readiness settles, or when day filter / VIP tier changes
  useEffect(() => {
    if (!authReady) return;
    const controller = new AbortController();
    void loadStatus(controller.signal);
    void loadMatches(
      dayFilter,
      controller.signal,
      dayFilter === 'hier' ? pastDateFilter : undefined
    );
    return () => controller.abort();
  }, [
    authReady,
    dayFilter,
    pastDateFilter,
    loadMatches,
    loadStatus,
    authSession?.authenticated,
    authSession?.canAccessVip,
    authSession?.subscription.planId,
    authSession?.user?.role,
  ]);

  // Keep HomeView spotlight hydrated independently from FootballView dayFilter
  useEffect(() => {
    if (!authReady) return;
    const controller = new AbortController();
    void loadHomeFeaturedMatches(controller.signal);
    return () => controller.abort();
  }, [
    authReady,
    loadHomeFeaturedMatches,
    authSession?.authenticated,
    authSession?.canAccessVip,
    authSession?.subscription.planId,
    authSession?.user?.role,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    void loadNews(controller.signal);
    return () => controller.abort();
  }, [loadNews]);

  // Keep user's followed matches hydrated across all dates directly from SQLite
  useEffect(() => {
    if (!authReady) return;
    if (selectedMatchIds.length === 0) {
      setTrackedMatches([]);
      return;
    }
    const controller = new AbortController();
    fetchMatchesByIds(selectedMatchIds, controller.signal)
      .then((rows) => {
        setTrackedMatches(rows);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      });
    return () => controller.abort();
  }, [
    authReady,
    selectedMatchIds,
    apiStatus?.lastSyncAt,
    authSession?.authenticated,
    authSession?.canAccessVip,
    authSession?.subscription.planId,
    authSession?.user?.role,
  ]);

  // If initial server boot sync is still running, poll briefly until fresh data lands
  useEffect(() => {
    if (!apiStatus?.syncInProgress) return;
    const timer = window.setTimeout(async () => {
      const next = await loadStatus();
      if (next && !next.syncInProgress) {
        await Promise.all([
          loadMatches(dayFilter, undefined, dayFilter === 'hier' ? pastDateFilter : undefined),
          loadHomeFeaturedMatches(),
          loadNews(),
        ]);
      }
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [apiStatus?.syncInProgress, dayFilter, pastDateFilter, loadHomeFeaturedMatches, loadMatches, loadNews, loadStatus]);

  // Keep open match detail modal synchronized when live scores or clocks update
  useEffect(() => {
    setActiveMatchDetail((current) => {
      if (!current) return null;
      const updated = matches.find((m) => m.id === current.id);
      return updated ?? current;
    });
  }, [matches]);

  // Dedicated 60-second silent auto-refresh ONLY while viewing "Matchs en direct"
  useEffect(() => {
    if (!authReady || activeSection !== 'football' || dayFilter !== 'en_direct') return;
    const interval = window.setInterval(() => {
      void loadMatches('en_direct', undefined, undefined, true);
      void loadStatus();
    }, 60 * 1000);
    return () => window.clearInterval(interval);
  }, [authReady, activeSection, dayFilter, loadMatches, loadStatus]);

  // Periodic background UI refresh every 5 minutes to pick up autonomous server updates
  useEffect(() => {
    const interval = window.setInterval(() => {
      void loadStatus();
      void loadMatches(
        dayFilter,
        undefined,
        dayFilter === 'hier' ? pastDateFilter : undefined,
        dayFilter === 'en_direct'
      );
      void loadHomeFeaturedMatches();
      void loadNews();
    }, 5 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [dayFilter, pastDateFilter, loadHomeFeaturedMatches, loadMatches, loadNews, loadStatus]);

  const handleSyncNow = async () => {
    setIsManualSyncing(true);
    setSyncFeedback(null);
    const activePastDate = dayFilter === 'hier' ? pastDateFilter : undefined;
    if (authSession?.user?.role === 'admin') {
      const res = await triggerServerSync();
      if (res.status) setApiStatus(res.status);
      setSyncFeedback(res.message);
      await Promise.all([
        loadMatches(dayFilter, undefined, activePastDate),
        loadHomeFeaturedMatches(),
        loadNews(),
      ]);
    } else {
      await Promise.all([
        loadStatus(),
        loadMatches(dayFilter, undefined, activePastDate),
        loadHomeFeaturedMatches(),
        loadNews(),
      ]);
      setSyncFeedback('Données actualisées depuis le serveur autonome.');
    }
    setIsManualSyncing(false);
    window.setTimeout(() => setSyncFeedback(null), 5000);
  };

  // Sync light/dark theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (profile.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [profile.theme]);

  // Persist user state
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
    } catch {
      // Ignore storage quota errors
    }
  }, [profile]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.selectedMatches,
        JSON.stringify(selectedMatchIds)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [selectedMatchIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.savedArticles,
        JSON.stringify(savedArticleIds)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [savedArticleIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.masteredTips,
        JSON.stringify(masteredTipIds)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [masteredTipIds]);

  const handleNavigate = (section: NavSection) => {
    setActiveSection(section);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenAuth = (mode: 'login' | 'register') => {
    setVipAuthIntent({ mode, nonce: Date.now() });
    setActiveSection('vip');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleMatchSelection = (matchId: string) => {
    setSelectedMatchIds((prev) =>
      prev.includes(matchId) ? prev.filter((id) => id !== matchId) : [...prev, matchId]
    );
  };

  const handleToggleSaveArticle = (articleId: string) => {
    setSavedArticleIds((prev) =>
      prev.includes(articleId) ? prev.filter((id) => id !== articleId) : [...prev, articleId]
    );
  };

  const handleToggleMasteredTip = (tipId: string) => {
    setMasteredTipIds((prev) =>
      prev.includes(tipId) ? prev.filter((id) => id !== tipId) : [...prev, tipId]
    );
  };

  const selectedMatches = useMemo(() => {
    if (trackedMatches.length > 0) return trackedMatches;
    return matches.filter((m) => selectedMatchIds.includes(m.id));
  }, [trackedMatches, matches, selectedMatchIds]);

  const savedArticles = useMemo(
    () => articles.filter((a) => savedArticleIds.includes(a.id)),
    [articles, savedArticleIds]
  );

  const featuredTip = TIPS_DATA[0];

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip bg-[#F6F7F5] dark:bg-slate-950 text-[#0F1F18] dark:text-slate-100 transition-colors duration-150">
      <Header
        activeSection={activeSection}
        onNavigate={handleNavigate}
        selectedCount={selectedMatches.length}
        isAuthenticated={Boolean(authSession?.authenticated)}
        userName={authSession?.authenticated ? authSession.user?.fullName || '' : ''}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-10 pb-24 md:pb-12">
        {activeSection === 'accueil' && (
          <HomeView
            onNavigate={handleNavigate}
            apiStatus={apiStatus}
            footballStatus={homeFootballStatus}
            matches={homeMatches}
            isUpcomingFallback={homeIsUpcomingFallback}
            newsStatus={newsStatus}
            articles={articles}
            featuredTip={featuredTip}
            totalTipsCount={TIPS_DATA.length}
            onSelectMatch={(match) => {
              setActiveSection('football');
              setActiveMatchDetail(match);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSelectArticle={(article) => {
              setActiveSection('actualites');
              setActiveArticleModal(article);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {activeSection === 'football' && (
          <FootballView
            apiStatus={apiStatus}
            status={footballStatus}
            statusMessage={footballMessage}
            dateRangeLabel={dateRangeLabel}
            dayFilter={dayFilter}
            onChangeDayFilter={setDayFilter}
            pastDateFilter={pastDateFilter}
            onChangePastDateFilter={setPastDateFilter}
            availablePastDates={availablePastDates}
            minPastDate={pastDateBounds.min}
            maxPastDate={pastDateBounds.max}
            onSyncNow={() => void handleSyncNow()}
            isManualSyncing={isManualSyncing}
            syncFeedback={syncFeedback}
            matches={matches}
            trackedMatches={selectedMatches}
            selectedMatchIds={selectedMatchIds}
            onToggleMatchSelection={handleToggleMatchSelection}
            onClearSelection={() => setSelectedMatchIds([])}
            userBankroll={profile.bankroll}
            activeMatchDetail={activeMatchDetail}
            onOpenMatchDetail={setActiveMatchDetail}
            onOpenVip={() => handleNavigate('vip')}
          />
        )}

        {activeSection === 'scores_exacts' && (
          <ExactScoresView
            authSession={authSession}
            onOpenVip={() => handleNavigate('vip')}
            onOpenAuth={handleOpenAuth}
          />
        )}

        {activeSection === 'vip' && (
          <VipView
            authSession={authSession}
            onAuthSessionChange={(next) => setAuthSession(next)}
            dayFilter={dayFilter === 'en_direct' ? 'aujourd_hui' : dayFilter}
            onChangeDayFilter={setDayFilter}
            authIntent={vipAuthIntent}
          />
        )}

        {activeSection === 'actualites' && (
          <NewsView
            status={newsStatus}
            sources={newsSources}
            statusMessage={newsMessage}
            onRefresh={() => void handleSyncNow()}
            articles={articles}
            savedArticleIds={savedArticleIds}
            onToggleSaveArticle={handleToggleSaveArticle}
            activeArticle={activeArticleModal}
            onOpenArticle={setActiveArticleModal}
          />
        )}

        {activeSection === 'astuces' && (
          <TipsView
            tips={TIPS_DATA}
            masteredTipIds={masteredTipIds}
            onToggleMasteredTip={handleToggleMasteredTip}
            defaultBankroll={profile.bankroll}
            defaultRisk={profile.riskProfile}
          />
        )}

        {activeSection === 'compte' && (
          <AccountView
            profile={profile}
            onUpdateProfile={setProfile}
            onResetProfile={() => setProfile(DEFAULT_USER_PROFILE)}
            selectedMatches={selectedMatches}
            savedArticles={savedArticles}
            masteredTipsCount={masteredTipIds.length}
            totalTipsCount={TIPS_DATA.length}
            onNavigate={handleNavigate}
            onOpenAuth={handleOpenAuth}
            onOpenArticle={(article) => {
              setActiveSection('actualites');
              setActiveArticleModal(article);
            }}
            onOpenMatch={(match) => {
              setActiveSection('football');
              setActiveMatchDetail(match);
            }}
            authSession={authSession}
            onAuthSessionChange={(next) => setAuthSession(next)}
          />
        )}
      </main>

      <footer className="hidden md:block border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p>BRUNO GAGNANT · Collecte et analyse football automatiques sur données réelles.</p>
          <p>Les pronostics sportifs comportent une part d’aléa. Jouez de façon responsable.</p>
        </div>
      </footer>

      <MobileBottomNav
        activeSection={activeSection}
        onNavigate={handleNavigate}
        selectedCount={selectedMatches.length}
      />
    </div>
  );
}
