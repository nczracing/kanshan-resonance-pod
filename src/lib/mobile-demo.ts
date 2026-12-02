import { sanitizeClientSessionId } from './auth';
import type { ArticleRecord, ParagraphRecord, SignalType, TimeCapsuleRecord, ViewpointCacheRecord } from './db';
import { buildOfflineDemoSynthesis, distillParagraphFallback, validateCapsuleContent } from './mobile-demo-logic';
import { normalizeParagraphTextPreservingBreaks, splitIntoSectionAwareParagraphs } from './text';
import type { ResolvedViewpointResponse, ZhihuRuntimeStatus } from './zhihu';

interface MobileDemoArticle {
  article: ArticleRecord;
  paragraphs: ParagraphRecord[];
}

type Viewpoint = Pick<ViewpointCacheRecord,
  'support_quote' | 'support_author' | 'counter_quote' | 'counter_author' | 'source_tier'
>;

export interface MobileDemoSeed {
  articles: MobileDemoArticle[];
  capsules: Record<string, TimeCapsuleRecord[]>;
  viewpoints: Record<string, Viewpoint>;
}

interface LocalActivity {
  signalDeltas: Partial<Record<SignalType, number>>;
  capsules: TimeCapsuleRecord[];
}

const ACTIVITY_KEY = 'kanshan_mobile_activity_v1';
const DEMO_SESSION_KEY = 'kanshan_mobile_demo_session_v1';
const DEMO_USER = { uid: 'demo', name: '本机体验用户', badge: '离线体验', isDemo: true };

const RUNTIME_STATUS: ZhihuRuntimeStatus = {
  zhihuApiKeyConfigured: false,
  zhihuOAuthConfigured: false,
  agnesConfigured: false,
  agnesModel: '',
  defaultDemoFallback: true,
  zhidaUsedToday: 0,
  zhidaDailyGuardLimit: 80,
};

const CAPSULE_LIMIT = 30;
const SIGNALS: SignalType[] = ['resonance', 'confused', 'debate'];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isSignal(value: unknown): value is SignalType {
  return SIGNALS.includes(value as SignalType);
}

function checkAbort(signal?: AbortSignal | null) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('已取消请求', 'AbortError');
}

async function fingerprint(text: string, digits: number): Promise<string> {
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash).subarray(0, digits / 2), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

function sourceUrl(value: unknown): string | null {
  const url = readString(value);
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

/** In-process API for the installed app and the standalone browser preview. */
export function createMobileDemoFetch(seed: MobileDemoSeed) {
  const imports = new Map<string, MobileDemoArticle>();
  const temporaryActivity = new Map<string, LocalActivity>();
  const seedParagraphs = new Map(seed.articles.flatMap(({ paragraphs }) =>
    paragraphs.map((paragraph) => [paragraph.id, paragraph] as const)
  ));
  const seededArticles = new Map(seed.articles.map((bundle) => [bundle.article.id, bundle]));

  let activity: Record<string, LocalActivity> = {};
  let isDemoUser = false;
  let currentSession: string | null = null;
  try {
    const stored = JSON.parse(globalThis.localStorage.getItem(ACTIVITY_KEY) ?? '{}');
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) activity = stored;
  } catch {
    // Reading and writing this session still work on browsers that block localStorage.
  }
  try {
    isDemoUser = globalThis.sessionStorage.getItem(DEMO_SESSION_KEY) === '1';
  } catch {
    // A temporary profile is still available for this session.
  }

  function ownerKey(sessionId: string | null) {
    return sessionId ? `${isDemoUser ? 'demo' : 'guest'}:${sessionId}` : null;
  }

  function clearSession(sessionId: string | null): number {
    if (!sessionId) return 0;
    if (currentSession === sessionId) currentSession = null;
    let deleted = 0;
    imports.forEach((bundle, id) => {
      if (bundle.article.owner_key !== `demo:${sessionId}` &&
          bundle.article.owner_key !== `guest:${sessionId}`) return;
      for (const paragraph of bundle.paragraphs) temporaryActivity.delete(paragraph.id);
      imports.delete(id);
      deleted += 1;
    });
    return deleted;
  }

  function findParagraph(id: string): ParagraphRecord | undefined {
    const bundled = seedParagraphs.get(id);
    if (bundled) return bundled;
    const imported = imports.get(id.slice(0, id.lastIndexOf('_')));
    if (imported?.article.owner_key !== ownerKey(currentSession)) return undefined;
    return imported?.paragraphs.find((paragraph) => paragraph.id === id);
  }

  function readActivity(id: string): LocalActivity | undefined {
    return seedParagraphs.has(id) ? activity[id] : temporaryActivity.get(id);
  }

  function writeActivity(id: string, next: LocalActivity) {
    if (!seedParagraphs.has(id)) {
      temporaryActivity.set(id, next);
      return;
    }
    activity[id] = next;
    try {
      globalThis.localStorage.setItem(ACTIVITY_KEY, JSON.stringify(activity));
    } catch {
      // Keep the current session live if persistent storage is full or restricted.
    }
  }

  function withActivity(paragraph: ParagraphRecord): ParagraphRecord {
    const changes = readActivity(paragraph.id)?.signalDeltas;
    if (!changes) return paragraph;
    return {
      ...paragraph,
      resonance_count: Math.max(0, paragraph.resonance_count + (changes.resonance ?? 0)),
      confused_count: Math.max(0, paragraph.confused_count + (changes.confused ?? 0)),
      debate_count: Math.max(0, paragraph.debate_count + (changes.debate ?? 0)),
    };
  }

  function updateActivity(paragraph: ParagraphRecord, signal: SignalType, delta: number, capsule?: TimeCapsuleRecord) {
    const previous = readActivity(paragraph.id);
    const nextTotal = withActivity(paragraph)[`${signal}_count`] + delta;
    const signalDeltas = {
      ...previous?.signalDeltas,
      [signal]: Math.max(0, nextTotal) - paragraph[`${signal}_count`],
    };
    const capsules = previous?.capsules ?? [];
    writeActivity(paragraph.id, {
      capsules: capsule ? [capsule, ...capsules].slice(0, CAPSULE_LIMIT) : capsules,
      signalDeltas,
    });
  }

  function readCapsules(id: string) {
    return [...(readActivity(id)?.capsules ?? []), ...(seed.capsules[id] ?? [])].slice(0, CAPSULE_LIMIT);
  }

  function auth(action: string | null): Response {
    if (action === 'login') return json({ error: '知乎授权请使用联网服务。', oauthConfigured: false }, 400);
    if (action === 'demo_login' || action === 'logout') {
      isDemoUser = action === 'demo_login';
      try {
        if (isDemoUser) globalThis.sessionStorage.setItem(DEMO_SESSION_KEY, '1');
        else globalThis.sessionStorage.removeItem(DEMO_SESSION_KEY);
      } catch {
        // Use the in-memory profile for this session.
      }
    }
    return json({ ok: true, authenticated: isDemoUser, user: isDemoUser ? DEMO_USER : null, oauthConfigured: false });
  }

  async function parseArticle(params: URLSearchParams, method: string, body: Record<string, unknown>, signal?: AbortSignal | null) {
    const sessionId = sanitizeClientSessionId(params.get('sessionId') || readString(body.sessionId));
    if (method === 'DELETE' || (method === 'POST' && params.get('action') === 'clear_ephemeral')) {
      return json({ ok: true, deleted: clearSession(sessionId) });
    }
    if (method !== 'GET' && method !== 'POST') return json({ error: '文章操作无效。' }, 405);

    currentSession = sessionId;
    const owner = ownerKey(sessionId);
    const personal = Array.from(imports.values()).filter((item) => item.article.owner_key === owner);
    const visible = [...seed.articles, ...personal.reverse()];
    if (method === 'GET') {
      const id = params.get('id');
      if (!id) return json({ articles: visible.map((item) => item.article), runtimeStatus: RUNTIME_STATUS });
      const bundled = seededArticles.get(id);
      const imported = imports.get(id);
      const record = bundled ?? (imported?.article.owner_key === owner ? imported : undefined);
      if (!record) return json({ error: '未找到指定文章。' }, 404);
      return json({ article: record.article, paragraphs: record.paragraphs.map(withActivity), runtimeStatus: RUNTIME_STATUS });
    }

    if (!owner) return json({ error: '缺少会话标识，请重新打开应用后重试。' }, 400);
    const url = sourceUrl(body.url);
    if (url === null) return json({ error: '请填写有效的网页链接，或留空。' }, 400);
    const existing = url ? visible.find((item) => item.article.source_url === url) : undefined;
    if (existing) return json({ article: existing.article, paragraphs: existing.paragraphs.map(withActivity),
      isNew: false, isEphemeral: Boolean(existing.article.is_ephemeral), mode: 'offline_demo' });

    const raw = readString(body.raw_content);
    if (!raw) return json({ error: '请粘贴正文。离线版支持粘贴解析，链接可作为来源。', needsRawContent: true }, 400);
    if (normalizeParagraphTextPreservingBreaks(raw).length < 12) {
      return json({ error: '请输入至少 12 字的完整正文。' }, 400);
    }
    if (!globalThis.crypto?.subtle) return json({ error: '当前浏览器不支持生成段落指纹，请使用较新的浏览器。' }, 400);

    const blocks = splitIntoSectionAwareParagraphs(raw);
    const firstParagraph = blocks[0];
    const title = readString(body.title) || (firstParagraph.length > 28 ? `${firstParagraph.slice(0, 28)}…` : firstParagraph);
    const articleId = `art_${await fingerprint(`${owner}:${url || title}`.toLowerCase(), 12)}`;
    const uniqueBlocks = Array.from(new Set(blocks));
    const paragraphs = await Promise.all(uniqueBlocks.map(async (content, index): Promise<ParagraphRecord> => ({
      id: `${articleId}_${await fingerprint(content, 16)}`,
      article_id: articleId,
      seq_index: index,
      content,
      resonance_count: 0,
      confused_count: 0,
      debate_count: 0,
    })));
    checkAbort(signal);
    if (ownerKey(currentSession) !== owner) return json({ error: '会话已更换，请重新导入文章。' }, 409);

    const previous = imports.get(articleId);
    const keepIds = new Set(paragraphs.map((paragraph) => paragraph.id));
    for (const oldParagraph of previous?.paragraphs ?? []) {
      if (keepIds.has(oldParagraph.id)) continue;
      const oldActivity = temporaryActivity.get(oldParagraph.id);
      if (oldActivity?.capsules.length) {
        const target = paragraphs[Math.min(oldParagraph.seq_index, paragraphs.length - 1)];
        const targetActivity = temporaryActivity.get(target.id);
        const moved = oldActivity.capsules.map((capsule) => ({ ...capsule, paragraph_id: target.id }));
        temporaryActivity.set(target.id, {
          signalDeltas: targetActivity?.signalDeltas ?? {},
          capsules: [...(targetActivity?.capsules ?? []), ...moved].sort((a, b) => b.id - a.id).slice(0, CAPSULE_LIMIT),
        });
      }
      temporaryActivity.delete(oldParagraph.id);
    }

    const article: ArticleRecord = {
      id: articleId,
      title,
      author_name: readString(body.author_name) || '同频共读投稿',
      author_badge: readString(body.author_badge) || '本地导入',
      source_url: url,
      is_prewarmed: 0,
      owner_key: owner,
      is_ephemeral: 1,
      active_readers_count: 1,
      created_at: previous?.article.created_at ?? new Date().toISOString(),
    };
    imports.set(articleId, { article, paragraphs });
    return json({ article, paragraphs: paragraphs.map(withActivity), isNew: !previous, isEphemeral: true, mode: 'offline_demo' });
  }

  function resonance(paragraph: ParagraphRecord, body: Record<string, unknown>): Response {
    const delta = body.signalDelta === -1 ? -1 : (body.signalDelta === 1 || body.incrementSignal === true ? 1 : 0);
    if (delta && isSignal(body.signalType)) updateActivity(paragraph, body.signalType, delta);

    const deep = body.forceDeepZhida === true;
    const cached = deep ? undefined : seed.viewpoints[paragraph.id];
    let quotes = cached;
    if (!quotes) {
      const article = (seededArticles.get(paragraph.article_id) ?? imports.get(paragraph.article_id))?.article;
      const local = buildOfflineDemoSynthesis(paragraph, article?.title ?? '长文共读', deep);
      quotes = {
        support_quote: local.supportQuote,
        support_author: local.supportAuthor,
        counter_quote: local.counterQuote,
        counter_author: local.counterAuthor,
        source_tier: 'prewarmed',
      };
    }
    const viewpoint: ResolvedViewpointResponse = {
      ...quotes,
      tier_used: cached ? 'L1_prewarmed_cache' : 'offline_demo_fallback',
      mode: 'offline_demo',
      latency_ms: 0,
      zhida_used_today: 0,
      zhida_daily_limit: RUNTIME_STATUS.zhidaDailyGuardLimit,
      api_notice: cached ? '随应用收录的离线观点缓存。' : '本机规则生成的阅读参考。',
    };
    return json({ paragraph: withActivity(paragraph), paragraphSummary: distillParagraphFallback(paragraph.content),
      paragraphSummarySource: 'local', capsules: readCapsules(paragraph.id), viewpoint });
  }

  function createCapsule(paragraph: ParagraphRecord, body: Record<string, unknown>): Response {
    const signal = body.signalType ?? 'resonance';
    if (!isSignal(signal)) return json({ error: '无效的信号类型。' }, 400);
    const validation = validateCapsuleContent(readString(body.content));
    if (!validation.ok) return json({ error: validation.error, charCount: validation.charCount }, 400);

    const now = new Date();
    const previousId = readActivity(paragraph.id)?.capsules[0]?.id ?? 0;
    const capsule: TimeCapsuleRecord = {
      id: Math.max(now.getTime(), previousId + 1),
      paragraph_id: paragraph.id,
      signal_type: signal,
      content: validation.cleaned,
      reader_alias: readString(body.readerAlias).slice(0, 40) || (isDemoUser ? DEMO_USER.name : '我的本机批注'),
      is_verified_zhihu: 0,
      created_at: now.toISOString(),
    };
    updateActivity(paragraph, signal, 1, capsule);
    return json({ capsule, capsules: readCapsules(paragraph.id), paragraph: withActivity(paragraph) });
  }

  return async function mobileDemoFetch(input: string, init?: RequestInit): Promise<Response> {
    checkAbort(init?.signal);
    const { pathname, searchParams } = new URL(input, 'https://kanshan.internal');
    const method = init?.method?.toUpperCase() ?? 'GET';
    let body: Record<string, unknown> = {};
    try {
      if (typeof init?.body === 'string') body = JSON.parse(init.body) ?? {};
    } catch {
      return json({ error: '请求内容无法读取。' }, 400);
    }
    if (pathname === '/api/auth/zhihu' && method === 'GET') return auth(searchParams.get('action'));
    if (pathname === '/api/article/parse') return parseArticle(searchParams, method, body, init?.signal);
    const isResonance = pathname === '/api/resonance/query' && (method === 'POST' || method === 'GET');
    const isCapsule = pathname === '/api/capsule/create' && method === 'POST';
    if (isResonance || isCapsule) {
      const id = readString(body.paragraphId) || searchParams.get('paragraphId');
      if (!id) return json({ error: '请先选择一个段落。' }, 400);
      const paragraph = findParagraph(id);
      if (!paragraph) return json({ error: '未找到对应的段落。' }, 404);

      if (isCapsule) return createCapsule(paragraph, body);
      if (method === 'GET') {
        body = {
          signalType: searchParams.get('signalType'),
          signalDelta: Number(searchParams.get('signalDelta')),
          incrementSignal: searchParams.get('incrementSignal') === 'true',
          forceDeepZhida: searchParams.get('forceDeepZhida') === 'true',
        };
      }
      return resonance(paragraph, body);
    }
    return json({ error: '离线应用没有此接口。' }, 404);
  };
}
