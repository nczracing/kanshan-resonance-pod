'use client';

import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ArticleReader from '@/components/ArticleReader';
import KanshanPod from '@/components/KanshanPod';
import ReaderNavigation, { CompanionBanner } from '@/components/ReaderNavigation';
import { appFetch, isStandalone } from '@/lib/app-fetch';
import type {
  ArticleRecord,
  ParagraphRecord,
  SignalType,
  TimeCapsuleRecord,
} from '@/lib/db';
import {
  FSM_TIMINGS,
  getGreetingBubble,
  getRandomSleepyDurationMs,
  getResonanceResultBubble,
  getSignalReceivedBubble,
  KANSHAN_ASSETS,
  type KanshanState,
} from '@/lib/fsm';
import type { ResolvedViewpointResponse, ZhihuRuntimeStatus } from '@/lib/zhihu';

interface AuthStatus {
  authenticated: boolean;
  user: { uid?: string; name: string; badge: string; isDemo?: boolean } | null;
  oauthConfigured: boolean;
}

const USER_SIGNALS_STORAGE_KEY = 'kanshan_user_signals_v1';
const FOLLOWED_AUTHORS_STORAGE_KEY = 'kanshan_followed_authors_v1';
const PENDING_FOLLOW_SESSION_KEY = 'kanshan_pending_follow_author_v1';
const LAST_ARTICLE_KEY = 'kanshan_last_article_v1';
const MOBILE_LAYOUT = '(max-width: 899px)';
const ArticleImportModal = lazy(() => import('@/components/ArticleImportModal'));
const ResonanceShareModal = lazy(() => import('@/components/ResonanceShareModal'));
const ZhihuAuthPromptModal = lazy(() => import('@/components/ZhihuAuthPromptModal'));

interface ResonanceResult {
  paragraph: ParagraphRecord;
  paragraphSummary?: string;
  paragraphSummarySource?: 'agnes' | 'local';
  capsules: TimeCapsuleRecord[];
  viewpoint: ResolvedViewpointResponse;
}

function createEphemeralSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function getArticleAuthorKey(article: ArticleRecord | null): string | null {
  if (!article) return null;
  if (article.author_name && article.author_name !== '知乎答主') {
    return `author:${article.author_name}`;
  }
  return `article_author:${article.id}`;
}

export default function HomePage() {
  const standalone = isStandalone();
  const [articles, setArticles] = useState<ArticleRecord[]>([]);
  const [currentArticle, setCurrentArticle] = useState<ArticleRecord | null>(null);
  const [paragraphs, setParagraphs] = useState<ParagraphRecord[]>([]);
  const [activeParagraph, setActiveParagraph] = useState<ParagraphRecord | null>(null);
  const [userSignals, setUserSignals] = useState<Record<string, SignalType[]>>({});
  const [paragraphSummary, setParagraphSummary] = useState<string | null>(null);
  const [paragraphSummarySource, setParagraphSummarySource] = useState<'agnes' | 'local' | null>(null);
  const [capsules, setCapsules] = useState<TimeCapsuleRecord[]>([]);
  const [viewpoint, setViewpoint] = useState<ResolvedViewpointResponse | null>(null);
  const [isQuerying, setIsQuerying] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const [panel, setPanel] = useState<'read' | 'pod'>('read');
  const [pendingSignal, setPendingSignal] = useState<string | null>(null);

  const [kanshanState, setKanshanState] = useState<KanshanState>('GREETING');
  const [bubbleText, setBubbleText] = useState<string>(KANSHAN_ASSETS.GREETING.defaultBubble);
  const [demoMode, setDemoMode] = useState<boolean>(true);
  const [runtimeStatus, setRuntimeStatus] = useState<ZhihuRuntimeStatus | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [followedAuthorsByUser, setFollowedAuthorsByUser] = useState<Record<string, string[]>>({});

  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalAuthorName, setAuthModalAuthorName] = useState<string | null>(null);
  const [pendingFollowAuthorKey, setPendingFollowAuthorKey] = useState<string | null>(null);
  const [isAuthorizing, setIsAuthorizing] = useState(false);
  const [authModalError, setAuthModalError] = useState<string | null>(null);
  const [ephemeralSessionId, setEphemeralSessionId] = useState<string>('');

  const fsmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sleepyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sleepyWakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kanshanStateRef = useRef<KanshanState>(kanshanState);
  const ephemeralSessionIdRef = useRef<string>('');
  const articlesRef = useRef<ArticleRecord[]>(articles);
  const articleRequestRef = useRef<AbortController | null>(null);
  const queryRequestRef = useRef<AbortController | null>(null);
  const querySequenceRef = useRef(0);
  const paragraphRef = useRef<ParagraphRecord | null>(null);
  const signalMutationRef = useRef(false);
  const readingScrollRef = useRef(0);
  const temporaryParagraphsRef = useRef(new Set<string>());
  const panelRef = useRef<'read' | 'pod'>('read');
  const nextScrollRef = useRef<number | null>(null);

  const openRead = useCallback(() => {
    if (panelRef.current === 'read') return;
    if (matchMedia(MOBILE_LAYOUT).matches) nextScrollRef.current = readingScrollRef.current;
    panelRef.current = 'read';
    setPanel('read');
  }, []);

  const openPod = useCallback(() => {
    if (!matchMedia(MOBILE_LAYOUT).matches) {
      document.getElementById('kanshan-pod')?.focus({ preventScroll: true });
      return;
    }
    if (panelRef.current === 'pod') return;
    readingScrollRef.current = window.scrollY;
    nextScrollRef.current = 0;
    panelRef.current = 'pod';
    setPanel('pod');
  }, []);

  useEffect(() => {
    const savedScroll = nextScrollRef.current;
    nextScrollRef.current = null;
    if (savedScroll !== null) window.scrollTo(0, savedScroll);
  }, [panel, currentArticle?.id]);

  useEffect(() => {
    const handleBack = (event: Event) => {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (panelRef.current === 'pod' && matchMedia(MOBILE_LAYOUT).matches) {
        event.preventDefault();
        openRead();
      }
    };
    window.addEventListener('kanshan:back', handleBack);
    return () => window.removeEventListener('kanshan:back', handleBack);
  }, [openRead]);

  useEffect(() => {
    kanshanStateRef.current = kanshanState;
  }, [kanshanState]);

  useEffect(() => {
    articlesRef.current = articles;
  }, [articles]);

  const getOrCreateSessionId = useCallback(() => {
    if (!ephemeralSessionIdRef.current) {
      const id = createEphemeralSessionId();
      ephemeralSessionIdRef.current = id;
      setEphemeralSessionId(id);
    }
    return ephemeralSessionIdRef.current;
  }, []);

  // Load persisted per-user signal toggles and followed authors from localStorage
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(USER_SIGNALS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, SignalType[]>;
        if (parsed && typeof parsed === 'object') {
          setUserSignals(parsed);
        }
      }
      const savedFollows = window.localStorage.getItem(FOLLOWED_AUTHORS_STORAGE_KEY);
      if (savedFollows) {
        const parsedFollows = JSON.parse(savedFollows) as Record<string, string[]>;
        if (parsedFollows && typeof parsedFollows === 'object') {
          setFollowedAuthorsByUser(parsedFollows);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistUserSignals = useCallback((next: Record<string, SignalType[]>) => {
    try {
      const persistent = Object.fromEntries(Object.entries(next)
        .filter(([id]) => !temporaryParagraphsRef.current.has(id)));
      window.localStorage.setItem(USER_SIGNALS_STORAGE_KEY, JSON.stringify(persistent));
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistFollowedAuthors = useCallback((next: Record<string, string[]>) => {
    try {
      window.localStorage.setItem(FOLLOWED_AUTHORS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const addFollowedAuthor = useCallback(
    (userName: string, authorKey: string) => {
      setFollowedAuthorsByUser((prev) => {
        const existing = prev[userName] ?? [];
        if (existing.includes(authorKey)) return prev;
        const next = { ...prev, [userName]: [...existing, authorKey] };
        persistFollowedAuthors(next);
        return next;
      });
    },
    [persistFollowedAuthors]
  );

  const toggleFollowedAuthor = useCallback(
    (userName: string, authorKey: string) => {
      setFollowedAuthorsByUser((prev) => {
        const existing = prev[userName] ?? [];
        const updated = existing.includes(authorKey)
          ? existing.filter((item) => item !== authorKey)
          : [...existing, authorKey];
        const next = { ...prev, [userName]: updated };
        persistFollowedAuthors(next);
        return next;
      });
    },
    [persistFollowedAuthors]
  );

  const clearFsmTimer = useCallback(() => {
    if (fsmTimerRef.current) {
      clearTimeout(fsmTimerRef.current);
      fsmTimerRef.current = null;
    }
  }, []);

  const clearSleepyWakeTimer = useCallback(() => {
    if (sleepyWakeTimerRef.current) {
      clearTimeout(sleepyWakeTimerRef.current);
      sleepyWakeTimerRef.current = null;
    }
  }, []);

  const enterSleepyMode = useCallback(() => {
    if (document.hidden || kanshanStateRef.current === 'CONFUSED' || kanshanStateRef.current === 'TYPING') return;
    clearFsmTimer();
    clearSleepyWakeTimer();
    if (sleepyTimerRef.current) {
      clearTimeout(sleepyTimerRef.current);
      sleepyTimerRef.current = null;
    }
    const durationMs = getRandomSleepyDurationMs();
    kanshanStateRef.current = 'SLEEPY';
    setKanshanState('SLEEPY');
    setBubbleText(KANSHAN_ASSETS.SLEEPY.defaultBubble);
    sleepyWakeTimerRef.current = setTimeout(() => {
      if (kanshanStateRef.current === 'SLEEPY') {
        kanshanStateRef.current = 'IDLE';
        setKanshanState('IDLE');
        setBubbleText(KANSHAN_ASSETS.IDLE.defaultBubble);
        if (sleepyTimerRef.current) clearTimeout(sleepyTimerRef.current);
        sleepyTimerRef.current = setTimeout(() => {
          if (kanshanStateRef.current === 'IDLE') {
            enterSleepyMode();
          }
        }, FSM_TIMINGS.SLEEPY_IDLE_MS);
      }
    }, durationMs);
  }, [clearFsmTimer, clearSleepyWakeTimer]);

  const resetSleepyTimer = useCallback(() => {
    if (document.hidden || kanshanStateRef.current === 'SLEEPY') return;
    if (sleepyTimerRef.current) {
      clearTimeout(sleepyTimerRef.current);
    }
    sleepyTimerRef.current = setTimeout(() => {
      if (kanshanStateRef.current === 'IDLE') {
        enterSleepyMode();
      }
    }, FSM_TIMINGS.SLEEPY_IDLE_MS);
  }, [enterSleepyMode]);

  const wakeFromSleepy = useCallback(() => {
    clearSleepyWakeTimer();
    if (kanshanStateRef.current === 'SLEEPY') {
      kanshanStateRef.current = 'IDLE';
      setKanshanState('IDLE');
      setBubbleText(KANSHAN_ASSETS.IDLE.defaultBubble);
    }
    resetSleepyTimer();
  }, [clearSleepyWakeTimer, resetSleepyTimer]);

  const triggerGreeting = useCallback(
    (readersCount: number) => {
      clearFsmTimer();
      clearSleepyWakeTimer();
      setKanshanState('GREETING');
      setBubbleText(standalone
        ? '嗨！我是看山。点「看同频」就能读到这段的摘要和批注。'
        : getGreetingBubble(readersCount));
      fsmTimerRef.current = setTimeout(() => {
        setKanshanState('IDLE');
        setBubbleText(KANSHAN_ASSETS.IDLE.defaultBubble);
      }, FSM_TIMINGS.GREETING_MS);
    },
    [clearFsmTimer, clearSleepyWakeTimer, standalone]
  );

  // Update the inactivity timer in the foreground without rescheduling it on every scroll event.
  useEffect(() => {
    resetSleepyTimer();
    let lastActivity = 0;

    const handlePassiveActivity = () => {
      if (Date.now() - lastActivity > 800) {
        lastActivity = Date.now();
        resetSleepyTimer();
      }
    };
    const handleVisibility = () => {
      if (document.hidden && sleepyTimerRef.current) {
        clearTimeout(sleepyTimerRef.current);
        sleepyTimerRef.current = null;
      } else {
        resetSleepyTimer();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        enterSleepyMode();
      }
    };

    window.addEventListener('pointerdown', handlePassiveActivity, { passive: true });
    window.addEventListener('scroll', handlePassiveActivity, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (sleepyTimerRef.current) clearTimeout(sleepyTimerRef.current);
      clearSleepyWakeTimer();
      window.removeEventListener('pointerdown', handlePassiveActivity);
      window.removeEventListener('scroll', handlePassiveActivity);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [clearSleepyWakeTimer, enterSleepyMode, resetSleepyTimer]);

  const showArticle = useCallback((article: ArticleRecord, rows: ParagraphRecord[]) => {
    querySequenceRef.current += 1;
    queryRequestRef.current?.abort();
    paragraphRef.current = null;
    setCurrentArticle(article);
    setParagraphs(rows);
    if (article.is_ephemeral) rows.forEach(({ id }) => temporaryParagraphsRef.current.add(id));
    setActiveParagraph(null);
    setIsQuerying(false);
    setQueryError(null);
    setParagraphSummary(null);
    setParagraphSummarySource(null);
    setCapsules([]);
    setViewpoint(null);
    readingScrollRef.current = 0;
    openRead();
    nextScrollRef.current = 0;
    try {
      if (!article.is_ephemeral) localStorage.setItem(LAST_ARTICLE_KEY, article.id);
    } catch {
      // Reading still works when storage is unavailable.
    }
    triggerGreeting(article.active_readers_count);
  }, [openRead, triggerGreeting]);

  const loadArticleById = useCallback(async (articleId: string) => {
    articleRequestRef.current?.abort();
    const request = new AbortController();
    articleRequestRef.current = request;
    try {
      const sid = getOrCreateSessionId();
      const res = await appFetch(
        `/api/article/parse?id=${encodeURIComponent(articleId)}&sessionId=${encodeURIComponent(sid)}`,
        { signal: request.signal },
      );
      if (!res.ok) return false;
      const data = await res.json() as { article: ArticleRecord; paragraphs: ParagraphRecord[] };
      if (request.signal.aborted) return false;
      showArticle(data.article, data.paragraphs);
      return true;
    } catch {
      return false;
    }
  }, [getOrCreateSessionId, showArticle]);

  useEffect(() => {
    getOrCreateSessionId();
    const handlePageHide = (event: PageTransitionEvent) => {
      const sid = ephemeralSessionIdRef.current;
      if (event.persisted || !sid || !articlesRef.current.some((article) => article.is_ephemeral === 1)) return;
      const url = `/api/article/parse?action=clear_ephemeral&sessionId=${encodeURIComponent(sid)}`;
      if (standalone) return; // Temporary imports exist only in the current app session.
      navigator.sendBeacon?.(url);
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [getOrCreateSessionId, standalone]);

  useEffect(() => {
    const request = new AbortController();
    setIsLoading(true);
    setLoadError(null);
    const sid = getOrCreateSessionId();

    async function bootstrapArticles() {
      try {
        const res = await appFetch(`/api/article/parse?sessionId=${encodeURIComponent(sid)}`, { signal: request.signal });
        if (!res.ok) throw new Error();
        const data = await res.json() as { articles: ArticleRecord[]; runtimeStatus: ZhihuRuntimeStatus };
        if (request.signal.aborted) return;
        setArticles(data.articles);
        setRuntimeStatus(data.runtimeStatus);
        setDemoMode(data.runtimeStatus.defaultDemoFallback);
        let saved: string | null = null;
        try { saved = localStorage.getItem(LAST_ARTICLE_KEY); } catch { /* Browsing still works. */ }
        const fromLink = new URLSearchParams(location.search).get('article');
        const target = data.articles.find(({ id }) => id === fromLink)
          ?? data.articles.find(({ id }) => id === saved)
          ?? data.articles[0];
        if (target && !(await loadArticleById(target.id))) throw new Error();
      } catch {
        if (!request.signal.aborted) setLoadError('精选文章暂时无法打开。');
      } finally {
        if (!request.signal.aborted) setIsLoading(false);
      }
    }

    async function bootstrapAuth() {
      try {
        const res = await appFetch('/api/auth/zhihu?action=status', { signal: request.signal });
        if (!res.ok) return;
        const data = await res.json() as AuthStatus;
        if (request.signal.aborted) return;
        setAuthStatus(data);
        if (data.authenticated && data.user?.name) {
          const pendingKey = sessionStorage.getItem(PENDING_FOLLOW_SESSION_KEY);
          if (pendingKey) {
            addFollowedAuthor(data.user.name, pendingKey);
            sessionStorage.removeItem(PENDING_FOLLOW_SESSION_KEY);
          }
        }
      } catch {
        // Reading is independent of optional authorization.
      }
    }

    void bootstrapArticles();
    void bootstrapAuth();
    return () => {
      request.abort();
      articleRequestRef.current?.abort();
      queryRequestRef.current?.abort();
      querySequenceRef.current += 1;
      clearFsmTimer();
      clearSleepyWakeTimer();
    };
  }, [addFollowedAuthor, bootstrapAttempt, clearFsmTimer, clearSleepyWakeTimer, getOrCreateSessionId, loadArticleById]);

  const queryParagraphResonance = useCallback(async ({
    paragraph, signalType, signalDelta, forceDeepZhida = false,
  }: {
    paragraph: ParagraphRecord; signalType?: SignalType; signalDelta?: 1 | -1; forceDeepZhida?: boolean;
  }) => {
    const sequence = ++querySequenceRef.current;
    queryRequestRef.current?.abort();
    const request = signalDelta ? undefined : new AbortController();
    queryRequestRef.current = request ?? null;
    paragraphRef.current = paragraph;
    setActiveParagraph(paragraph);
    setQueryError(null);
    setIsQuerying(true);
    setParagraphSummary(null);
    setParagraphSummarySource(null);
    setCapsules([]);
    setViewpoint(null);
    clearFsmTimer();
    clearSleepyWakeTimer();
    kanshanStateRef.current = 'CONFUSED';
    setKanshanState('CONFUSED');
    setBubbleText(signalType && signalDelta === 1 ? getSignalReceivedBubble(signalType) : '我来为你打捞这一段的同频信号。');
    const typing = setTimeout(() => {
      if (sequence !== querySequenceRef.current) return;
      kanshanStateRef.current = 'TYPING';
      setKanshanState('TYPING');
      setBubbleText(KANSHAN_ASSETS.TYPING.defaultBubble);
    }, 180);

    try {
      const res = await appFetch('/api/resonance/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: request?.signal,
        body: JSON.stringify({ paragraphId: paragraph.id, signalType, signalDelta, forceDeepZhida, demoMode }),
      });
      if (!res.ok) throw new Error();
      const result = await res.json() as ResonanceResult;
      if (signalDelta || sequence === querySequenceRef.current) {
        setParagraphs((rows) => rows.map((row) => row.id === result.paragraph.id ? result.paragraph : row));
      }
      if (sequence === querySequenceRef.current) {
        setActiveParagraph(result.paragraph);
        setParagraphSummary(result.paragraphSummary ?? null);
        setParagraphSummarySource(result.paragraphSummarySource ?? null);
        setCapsules(result.capsules);
        setViewpoint(result.viewpoint);
        setBubbleText(getResonanceResultBubble(result.capsules.length));
      }
      return true;
    } catch {
      if (sequence === querySequenceRef.current) {
        setQueryError('同频信号加载失败，请重试。');
        setBubbleText('信号有一点波动，等你再试一次。');
      }
      return false;
    } finally {
      clearTimeout(typing);
      if (sequence === querySequenceRef.current) {
        kanshanStateRef.current = 'IDLE';
        setKanshanState('IDLE');
        setIsQuerying(false);
        resetSleepyTimer();
      }
    }
  }, [clearFsmTimer, clearSleepyWakeTimer, demoMode, resetSleepyTimer]);

  const handleSelectParagraph = useCallback((paragraph: ParagraphRecord) => {
    openPod();
    if (paragraphRef.current?.id === paragraph.id && !queryError) return;
    void queryParagraphResonance({ paragraph });
  }, [openPod, queryError, queryParagraphResonance]);

  const handleToggleSignal = useCallback(async (paragraph: ParagraphRecord, type: SignalType) => {
    if (signalMutationRef.current) return;
    signalMutationRef.current = true;
    setPendingSignal(`${paragraph.id}:${type}`);
    const existing = userSignals[paragraph.id] ?? [];
    const wasLit = existing.includes(type);
    const ok = await queryParagraphResonance({ paragraph, signalType: type, signalDelta: wasLit ? -1 : 1 });
    if (ok) {
      const signals = wasLit ? existing.filter((item) => item !== type) : [...existing, type];
      const next = { ...userSignals };
      if (signals.length > 0) next[paragraph.id] = signals;
      else delete next[paragraph.id];
      setUserSignals(next);
      persistUserSignals(next);
    }
    signalMutationRef.current = false;
    setPendingSignal(null);
  }, [persistUserSignals, queryParagraphResonance, userSignals]);

  async function handleCreateCapsule(signalType: SignalType, content: string): Promise<{ ok: boolean; error?: string }> {
    const paragraph = paragraphRef.current;
    if (!paragraph) return { ok: false, error: '请先选择一个段落' };
    try {
      const res = await appFetch('/api/capsule/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paragraphId: paragraph.id, signalType, content }),
      });
      const data = await res.json() as { capsules?: TimeCapsuleRecord[]; paragraph?: ParagraphRecord; error?: string };
      if (!res.ok || !data.capsules || !data.paragraph) return { ok: false, error: data.error || '封存失败' };
      const updated = data.paragraph;
      setParagraphs((rows) => rows.map((row) => row.id === updated.id ? updated : row));
      if (paragraphRef.current?.id !== updated.id) return { ok: true };
      setCapsules(data.capsules);
      setActiveParagraph(updated);
      clearFsmTimer();
      setKanshanState('DRIBBLING');
      setBubbleText(standalone ? '收到！你的批注已保存在这台设备。' : KANSHAN_ASSETS.DRIBBLING.defaultBubble);
      fsmTimerRef.current = setTimeout(() => {
        setKanshanState('IDLE');
        setBubbleText(KANSHAN_ASSETS.IDLE.defaultBubble);
      }, FSM_TIMINGS.DRIBBLING_MS);
      return { ok: true };
    } catch {
      return { ok: false, error: '暂时无法封存，请稍后重试。' };
    }
  }

  const currentAuthorKey = getArticleAuthorKey(currentArticle);
  const isFollowingAuthor = Boolean(
    authStatus?.authenticated &&
      authStatus.user?.name &&
      currentAuthorKey &&
      (followedAuthorsByUser[authStatus.user.name] ?? []).includes(currentAuthorKey)
  );

  function handleToggleFollowAuthor() {
    if (!currentArticle || !currentAuthorKey) return;
    if (!authStatus?.authenticated || !authStatus.user?.name) {
      setPendingFollowAuthorKey(currentAuthorKey);
      setAuthModalAuthorName(currentArticle.author_name);
      setAuthModalError(null);
      setIsAuthModalOpen(true);
      return;
    }
    toggleFollowedAuthor(authStatus.user.name, currentAuthorKey);
  }

  const refreshVisibleArticles = useCallback(
    async (overrideSessionId?: string) => {
      const sid = overrideSessionId ?? getOrCreateSessionId();
      const res = await appFetch(
        `/api/article/parse?sessionId=${encodeURIComponent(sid)}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { articles: ArticleRecord[] };
      setArticles(data.articles);
      if (
        data.articles.length > 0 &&
        (!currentArticle || !data.articles.some((a) => a.id === currentArticle.id))
      ) {
        await loadArticleById(data.articles[0].id);
      }
    },
    [currentArticle, getOrCreateSessionId, loadArticleById]
  );

  async function handleZhihuLoginClick() {
    setAuthNotice(null);
    if (authStatus?.authenticated) {
      try {
        const logout = await appFetch('/api/auth/zhihu?action=logout');
        if (!logout.ok) throw new Error();
        const oldSid = ephemeralSessionIdRef.current;
        if (oldSid) {
          await appFetch(`/api/article/parse?sessionId=${encodeURIComponent(oldSid)}`, { method: 'DELETE' });
        }
        const nextSid = createEphemeralSessionId();
        ephemeralSessionIdRef.current = nextSid;
        setEphemeralSessionId(nextSid);
        setAuthStatus((prev) => (prev ? { ...prev, authenticated: false, user: null } : prev));
        await refreshVisibleArticles(nextSid);
      } catch {
        setAuthNotice('无法完成退出，请检查连接后重试。');
      }
      return;
    }

    setPendingFollowAuthorKey(null);
    setAuthModalAuthorName(null);
    setAuthModalError(null);
    setIsAuthModalOpen(true);
  }

  function handleOAuthAuthorize() {
    if (pendingFollowAuthorKey) {
      try {
        window.sessionStorage.setItem(PENDING_FOLLOW_SESSION_KEY, pendingFollowAuthorKey);
      } catch {
        // ignore sessionStorage errors
      }
    }
    window.location.href = '/api/auth/zhihu?action=login';
  }

  async function handleDemoAuthorize() {
    setIsAuthorizing(true);
    setAuthModalError(null);
    try {
      const res = await appFetch('/api/auth/zhihu?action=demo_login');
      const data = (await res.json()) as AuthStatus & { error?: string };
      if (!res.ok || !data.authenticated || !data.user) {
        setAuthModalError(data.error || '演示授权失败，请稍后重试。');
        return;
      }
      setAuthStatus({
        authenticated: true,
        user: data.user,
        oauthConfigured: data.oauthConfigured,
      });
      if (pendingFollowAuthorKey && data.user.name) {
        addFollowedAuthor(data.user.name, pendingFollowAuthorKey);
      }
      setPendingFollowAuthorKey(null);
      setIsAuthModalOpen(false);
      await refreshVisibleArticles();
    } catch {
      setAuthModalError('网络请求失败，请确认服务正常运行。');
    } finally {
      setIsAuthorizing(false);
    }
  }

  const authMode: 'zhihu' | 'demo' | 'guest' = authStatus?.authenticated
    ? authStatus.user?.isDemo
      ? 'demo'
      : 'zhihu'
    : 'guest';
  const litParagraphIds = useMemo(
    () =>
      paragraphs
        .filter((p) => (userSignals[p.id]?.length ?? 0) > 0)
        .map((p) => p.id),
    [paragraphs, userSignals]
  );

  const highlightedParagraphs = paragraphs.filter((p) =>
    litParagraphIds.includes(p.id)
  );

  const openShare = useCallback(() => setIsShareOpen(true), []);

  return (
    <div className="reader-shell" data-panel={panel}>
      <ReaderNavigation articles={articles} article={currentArticle} panel={panel} markedCount={litParagraphIds.length}
        hasParagraph={Boolean(activeParagraph)} standalone={standalone} demoMode={demoMode}
        liveAvailable={Boolean(runtimeStatus?.zhihuApiKeyConfigured)} authLabel={authStatus?.user?.name}
        onRead={openRead} onPod={openPod} onShare={openShare}
        onImport={() => { getOrCreateSessionId(); setIsImportOpen(true); }}
        onAuth={() => void handleZhihuLoginClick()} onToggleMode={() => {
          querySequenceRef.current += 1;
          queryRequestRef.current?.abort();
          setDemoMode((previous) => !previous);
          paragraphRef.current = null;
          setActiveParagraph(null);
          setIsQuerying(false);
          setQueryError(null);
          setKanshanState('IDLE');
          setBubbleText(KANSHAN_ASSETS.IDLE.defaultBubble);
        }}
        onSelect={loadArticleById} />
      {authNotice && <p className="reader-error reader-page-notice" role="alert">{authNotice}</p>}

      <main className="reader-workspace">
        <div className="reader-reading">
          <CompanionBanner standalone={standalone} demoMode={demoMode}
            stateLabel={KANSHAN_ASSETS[kanshanState].badgeText} onOpen={openPod} />
          <ArticleReader article={currentArticle} paragraphs={paragraphs}
            activeParagraphId={activeParagraph?.id ?? null} markedCount={litParagraphIds.length}
            userSignals={userSignals} isFollowingAuthor={isFollowingAuthor}
            isLoading={isLoading} error={loadError} pendingSignalId={pendingSignal}
            onRetry={() => setBootstrapAttempt((previous) => previous + 1)}
            onToggleFollowAuthor={handleToggleFollowAuthor} onSelectParagraph={handleSelectParagraph}
            onToggleSignal={handleToggleSignal} onOpenShareModal={openShare} />
          {queryError && panel === 'read' && <p className="reader-toast" role="status">{queryError}</p>}
        </div>
        <div id="kanshan-pod" className="reader-pod" tabIndex={-1}>
          <KanshanPod kanshanState={kanshanState} bubbleText={bubbleText} activeParagraph={activeParagraph}
            paragraphSummary={paragraphSummary} paragraphSummarySource={paragraphSummarySource}
            articleSourceUrl={currentArticle?.source_url} capsules={capsules} viewpoint={viewpoint}
            isQuerying={isQuerying} demoMode={demoMode} standalone={standalone} queryError={queryError}
            onRead={openRead} onRetry={() => {
              if (activeParagraph) void queryParagraphResonance({ paragraph: activeParagraph });
            }}
            onTriggerSleepyPreview={enterSleepyMode} onWakeFromSleepy={wakeFromSleepy}
            onCreateCapsule={handleCreateCapsule} onDeepZhida={() => {
              if (activeParagraph) void queryParagraphResonance({ paragraph: activeParagraph, signalType: 'debate', forceDeepZhida: true });
            }} />
        </div>
      </main>

      <Suspense fallback={<p className="reader-toast" role="status">正在打开…</p>}>
        {isImportOpen && <ArticleImportModal isOpen demoMode={demoMode} sessionId={ephemeralSessionId}
          authMode={authMode} standalone={standalone} onClose={() => setIsImportOpen(false)}
          onParsed={(article, parsedParagraphs) => {
            articleRequestRef.current?.abort();
            setArticles((previous) => [article, ...previous.filter((item) => item.id !== article.id)]);
            showArticle(article, parsedParagraphs);
          }} />}
        {isShareOpen && <ResonanceShareModal isOpen article={currentArticle} standalone={standalone}
          highlightedParagraphs={highlightedParagraphs.length ? highlightedParagraphs : paragraphs.slice(0, 1)}
          highlightCount={litParagraphIds.length} onClose={() => setIsShareOpen(false)} />}
        {isAuthModalOpen && <ZhihuAuthPromptModal isOpen authorName={authModalAuthorName} standalone={standalone}
          oauthConfigured={Boolean(authStatus?.oauthConfigured)} isAuthorizing={isAuthorizing} errorMessage={authModalError}
          onAuthorize={handleOAuthAuthorize} onDemoAuthorize={() => void handleDemoAuthorize()}
          onClose={() => {
            setIsAuthModalOpen(false);
            setPendingFollowAuthorKey(null);
            setAuthModalError(null);
          }} />}
      </Suspense>
    </div>
  );
}
