import {
  getTodayZhidaCount,
  getViewpointCache,
  upsertViewpointCache,
  type ParagraphRecord,
  type SourceTier,
} from './db';
import {
  getAgnesConfig,
  summarizeParagraphWithAgnes,
  synthesizeViewpointsWithAgnes,
} from './agnes';
import {
  buildOfflineDemoSynthesis,
  distillParagraphFallback,
  extractCoreKeywords,
} from './mobile-demo-logic';

export { validateCapsuleContent, type CapsuleValidationResult } from './mobile-demo-logic';

export const DAILY_QUOTA_LIMITS = {
  SEARCH_LIMIT: 5000,
  ZHIDA_HARD_CAP: 80, // Strictly < 80 out of 100/day
  ZHIDA_PLATFORM_LIMIT: 100,
  HOT_LIMIT: 100,
} as const;

const ZHIHU_OPEN_BASE = 'https://developer.zhihu.com';

export function getZhihuAccessSecret(): string {
  return (
    process.env.ZHIHU_ACCESS_SECRET?.trim() ||
    process.env.ZHIHU_API_KEY?.trim() ||
    ''
  );
}

export function buildZhihuHeaders(accessSecret: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessSecret}`,
    'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
    'Content-Type': 'application/json',
  };
}

export interface ZhihuRuntimeStatus {
  zhihuApiKeyConfigured: boolean;
  zhihuOAuthConfigured: boolean;
  agnesConfigured: boolean;
  agnesModel: string;
  defaultDemoFallback: boolean;
  zhidaUsedToday: number;
  zhidaDailyGuardLimit: number;
}

export function getZhihuRuntimeStatus(): ZhihuRuntimeStatus {
  const oauthAppId =
    process.env.ZHIHU_OAUTH_APP_ID?.trim() || process.env.ZHIHU_CLIENT_ID?.trim();
  const oauthAppKey =
    process.env.ZHIHU_OAUTH_APP_KEY?.trim() || process.env.ZHIHU_CLIENT_SECRET?.trim();
  const agnesConfig = getAgnesConfig();

  return {
    zhihuApiKeyConfigured: Boolean(getZhihuAccessSecret()),
    zhihuOAuthConfigured: Boolean(oauthAppId && oauthAppKey),
    agnesConfigured: Boolean(agnesConfig),
    agnesModel:
      agnesConfig?.model ||
      process.env.AGNES_MODEL?.trim() ||
      'agnes-2.5-flash',
    defaultDemoFallback: process.env.DEMO_FALLBACK_MODE !== 'false',
    zhidaUsedToday: getTodayZhidaCount(),
    zhidaDailyGuardLimit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
  };
}

export interface ZhihuCommentInfo {
  Content: string;
}

export interface ZhihuSearchItem {
  Title: string;
  ContentType: string;
  ContentID: string;
  ContentText: string;
  Url: string;
  CommentCount: number;
  VoteUpCount: number;
  AuthorName: string;
  AuthorAvatar?: string;
  AuthorBadge?: string;
  AuthorBadgeText?: string;
  EditTime?: number;
  CommentInfoList?: ZhihuCommentInfo[];
  AuthorityLevel?: string;
  RankingScore?: number;
}

export interface ZhihuHotItem {
  Title: string;
  Url: string;
  ThumbnailUrl: string;
  Summary: string;
}

export interface ZhihuQuotaItem {
  APIID: string;
  APIName: string;
  TotalQuota: number;
  TotalUsed: number;
  RemainingQuota: number;
}

export function stripEmTags(text: string): string {
  return text.replace(/<\/?em>/gi, '').trim();
}

export async function searchZhihuContent(
  query: string,
  count = 10,
  accessSecretOverride?: string
): Promise<ZhihuSearchItem[]> {
  const accessSecret = accessSecretOverride?.trim() || getZhihuAccessSecret();
  if (!accessSecret) {
    throw new Error('ZHIHU_ACCESS_SECRET_MISSING');
  }

  const safeCount = Math.max(1, Math.min(10, count));
  const url = new URL(`${ZHIHU_OPEN_BASE}/api/v1/content/zhihu_search`);
  url.searchParams.set('Query', query);
  url.searchParams.set('Count', String(safeCount));

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: buildZhihuHeaders(accessSecret),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new Error(`ZHIHU_SEARCH_HTTP_${res.status}`);
  }

  const payload = (await res.json()) as {
    Code?: number;
    Message?: string;
    Data?: { Items?: ZhihuSearchItem[] };
  };

  if (payload.Code !== 0) {
    throw new Error(`ZHIHU_SEARCH_CODE_${payload.Code ?? 'UNKNOWN'}_${payload.Message ?? ''}`);
  }

  return (payload.Data?.Items ?? []).map((item) => ({
    ...item,
    Title: stripEmTags(item.Title || ''),
    ContentText: stripEmTags(item.ContentText || ''),
  }));
}

export async function fetchZhihuHotList(
  limit = 20,
  accessSecretOverride?: string
): Promise<ZhihuHotItem[]> {
  const accessSecret = accessSecretOverride?.trim() || getZhihuAccessSecret();
  if (!accessSecret) {
    throw new Error('ZHIHU_ACCESS_SECRET_MISSING');
  }

  const safeLimit = Math.max(1, Math.min(30, limit));
  const url = `${ZHIHU_OPEN_BASE}/api/v1/content/hot_list?Limit=${safeLimit}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildZhihuHeaders(accessSecret),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new Error(`ZHIHU_HOT_HTTP_${res.status}`);
  }

  const payload = (await res.json()) as {
    Code?: number;
    Message?: string;
    Data?: { Items?: ZhihuHotItem[] };
  };

  if (payload.Code !== 0) {
    throw new Error(`ZHIHU_HOT_CODE_${payload.Code ?? 'UNKNOWN'}`);
  }

  return payload.Data?.Items ?? [];
}

export async function fetchZhihuQuota(
  apiIds?: string[],
  accessSecretOverride?: string
): Promise<ZhihuQuotaItem[]> {
  const accessSecret = accessSecretOverride?.trim() || getZhihuAccessSecret();
  if (!accessSecret) {
    throw new Error('ZHIHU_ACCESS_SECRET_MISSING');
  }

  const url = new URL(`${ZHIHU_OPEN_BASE}/api/v1/quota`);
  if (apiIds && apiIds.length > 0) {
    url.searchParams.set('APIIDs', apiIds.join(','));
  }

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: buildZhihuHeaders(accessSecret),
    signal: AbortSignal.timeout(6000),
  });

  if (!res.ok) {
    throw new Error(`ZHIHU_QUOTA_HTTP_${res.status}`);
  }

  const payload = (await res.json()) as {
    Code?: number;
    Data?: ZhihuQuotaItem[];
  };
  if (payload.Code !== 0) {
    throw new Error(`ZHIHU_QUOTA_CODE_${payload.Code ?? 'UNKNOWN'}`);
  }
  return payload.Data ?? [];
}

const paragraphSummaryCache = new Map<string, string>();

export async function summarizeParagraphWithMeta(
  paragraphId: string,
  content: string,
  articleTitle?: string
): Promise<{ summary: string; source: 'agnes' | 'local' }> {
  const agnesCacheKey = `agnes:${paragraphId}`;
  const cachedAgnes = paragraphSummaryCache.get(agnesCacheKey);
  if (cachedAgnes) {
    return { summary: cachedAgnes, source: 'agnes' };
  }

  if (getAgnesConfig()) {
    const aiText = await summarizeParagraphWithAgnes(content, articleTitle);
    if (aiText) {
      paragraphSummaryCache.set(agnesCacheKey, aiText);
      return { summary: aiText, source: 'agnes' };
    }
  }

  const distilled = distillParagraphFallback(content);
  return { summary: distilled, source: 'local' };
}

export async function summarizeParagraphOneSentence(
  paragraphId: string,
  content: string,
  articleTitle?: string
): Promise<string> {
  const { summary } = await summarizeParagraphWithMeta(
    paragraphId,
    content,
    articleTitle
  );
  return summary;
}

export type ViewpointTierUsed =
  | 'L1_prewarmed_cache'
  | 'L2_zhihu_search'
  | 'L3_zhihu_zhida'
  | 'agnes_ai'
  | 'offline_demo_fallback';

export interface ResolvedViewpointResponse {
  support_quote: string;
  support_author: string;
  counter_quote: string;
  counter_author: string;
  source_tier: SourceTier;
  tier_used: ViewpointTierUsed;
  mode: 'live' | 'offline_demo';
  latency_ms: number;
  zhida_used_today: number;
  zhida_daily_limit: number;
  api_notice?: string;
  api_error?: string;
  quota_warning?: string;
}

async function fetchZhihuSearchAssembly(
  paragraph: ParagraphRecord,
  articleTitle: string
): Promise<{
  supportQuote: string;
  supportAuthor: string;
  counterQuote: string;
  counterAuthor: string;
}> {
  const query = `${articleTitle.slice(0, 22)} ${extractCoreKeywords(paragraph.content).join(' ')}`;
  const items = await searchZhihuContent(query, 5);
  if (items.length === 0) {
    throw new Error('ZHIHU_SEARCH_EMPTY_RESULT');
  }

  // Prioritize real CommentInfoList comments from the matched Zhihu posts
  const realComments: Array<{ quote: string; author: string }> = [];
  for (const item of items) {
    for (const c of item.CommentInfoList ?? []) {
      const text = stripEmTags(c.Content || '');
      if (text.length >= 10) {
        realComments.push({
          quote: text.slice(0, 130),
          author: `知乎原帖精选评论（来自《${item.Title.slice(0, 16)}》）`,
        });
      }
    }
  }

  if (realComments.length >= 2) {
    return {
      supportQuote: realComments[0].quote,
      supportAuthor: realComments[0].author,
      counterQuote: realComments[1].quote,
      counterAuthor: realComments[1].author,
    };
  }

  const first = items[0];
  const second = items[1] ?? items[0];
  return {
    supportQuote: (realComments[0]?.quote || first.ContentText || first.Title).slice(0, 130),
    supportAuthor:
      realComments[0]?.author ||
      `${first.AuthorName || '知乎答主'} · ${first.VoteUpCount} 赞同`,
    counterQuote: (second.ContentText || second.Title || first.ContentText).slice(0, 130),
    counterAuthor: `${second.AuthorName || '知乎答主'} · ${second.VoteUpCount} 赞同`,
  };
}

async function fetchZhihuZhidaSynthesis(
  paragraph: ParagraphRecord,
  articleTitle: string
): Promise<{
  supportQuote: string;
  supportAuthor: string;
  counterQuote: string;
  counterAuthor: string;
}> {
  const accessSecret = getZhihuAccessSecret();
  if (!accessSecret) {
    throw new Error('ZHIHU_ACCESS_SECRET_MISSING');
  }

  const prompt = `请针对文章《${articleTitle}》中的段落：「${paragraph.content}」，结合知乎站内高赞讨论，输出两行结果：\n第一行以"观点1："开头（不超过90字，补充或印证视角）；\n第二行以"观点2："开头（不超过90字，反思或不同立场视角）。`;

  const res = await fetch(`${ZHIHU_OPEN_BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: buildZhihuHeaders(accessSecret),
    body: JSON.stringify({
      model: 'zhida-fast-1p5',
      messages: [{ role: 'user', content: prompt }],
      stream: false,
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`ZHIHU_ZHIDA_HTTP_${res.status}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };

  if (data.error?.message) {
    throw new Error(`ZHIHU_ZHIDA_ERR_${data.error.message}`);
  }

  const raw = (data.choices?.[0]?.message?.content || '').trim();
  if (!raw) {
    throw new Error('ZHIHU_ZHIDA_EMPTY');
  }

  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const line1 = (lines.find((l) => l.startsWith('观点1')) || lines[0] || raw)
    .replace(/^观点1[：:]\s*/, '')
    .slice(0, 120);
  const line2 = (
    lines.find((l) => l.startsWith('观点2')) ||
    lines[1] ||
    '请结合具体语境与样本边界审慎验证该结论。'
  )
    .replace(/^观点2[：:]\s*/, '')
    .slice(0, 120);

  return {
    supportQuote: line1,
    supportAuthor: '知乎直答 · 站内高赞提炼 #1',
    counterQuote: line2,
    counterAuthor: '知乎直答 · 站内高赞提炼 #2',
  };
}

export async function resolveViewpointForParagraph(params: {
  paragraph: ParagraphRecord;
  articleTitle: string;
  forceDeepZhida?: boolean;
  demoMode?: boolean;
}): Promise<ResolvedViewpointResponse> {
  const start = Date.now();
  const { paragraph, articleTitle, forceDeepZhida = false } = params;
  const runtime = getZhihuRuntimeStatus();
  const useDemoMode = params.demoMode ?? runtime.defaultDemoFallback;
  const zhidaUsedToday = runtime.zhidaUsedToday;

  // 第一层：预热缓存池（承接 ~70% 请求，0 额度消耗）
  if (!forceDeepZhida) {
    const cached = getViewpointCache(paragraph.id);
    if (cached) {
      return {
        support_quote: cached.support_quote,
        support_author: cached.support_author,
        counter_quote: cached.counter_quote,
        counter_author: cached.counter_author,
        source_tier: cached.source_tier,
        tier_used: 'L1_prewarmed_cache',
        mode: useDemoMode ? 'offline_demo' : 'live',
        latency_ms: Math.max(1, Date.now() - start),
        zhida_used_today: zhidaUsedToday,
        zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
        api_notice: useDemoMode
          ? '离线演示模式（Demo Fallback）：命中 L1 本地预热缓存，0 额度消耗'
          : undefined,
      };
    }
  }

  // 第三层：仅当用户手动点击「深度全网思辨提炼」且当日直答计数器 < 80 时才触发
  if (forceDeepZhida) {
    if (zhidaUsedToday >= DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP) {
      const existing = getViewpointCache(paragraph.id);
      const fallback = existing ?? {
        support_quote: buildOfflineDemoSynthesis(paragraph, articleTitle, true).supportQuote,
        support_author: '额度保护兜底 · 顺向视角',
        counter_quote: buildOfflineDemoSynthesis(paragraph, articleTitle, true).counterQuote,
        counter_author: '额度保护兜底 · 反方视角',
        source_tier: 'prewarmed' as SourceTier,
      };
      return {
        support_quote: fallback.support_quote,
        support_author: fallback.support_author,
        counter_quote: fallback.counter_quote,
        counter_author: fallback.counter_author,
        source_tier: fallback.source_tier,
        tier_used: 'offline_demo_fallback',
        mode: 'offline_demo',
        latency_ms: Math.max(1, Date.now() - start),
        zhida_used_today: zhidaUsedToday,
        zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
        quota_warning: `今日知乎直答调用已达安全上限（${zhidaUsedToday}/${DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP}），已自动熔断保护并回退本地缓存。`,
      };
    }

    if (useDemoMode) {
      const agnesConfig = getAgnesConfig();
      if (agnesConfig) {
        const agnesDeep = await synthesizeViewpointsWithAgnes(
          paragraph.content,
          articleTitle,
          true
        );
        if (agnesDeep) {
          const saved = upsertViewpointCache({
            paragraphId: paragraph.id,
            supportQuote: agnesDeep.supportQuote,
            supportAuthor: agnesDeep.supportAuthor,
            counterQuote: agnesDeep.counterQuote,
            counterAuthor: agnesDeep.counterAuthor,
            sourceTier: 'prewarmed',
          });
          return {
            support_quote: saved.support_quote,
            support_author: saved.support_author,
            counter_quote: saved.counter_quote,
            counter_author: saved.counter_author,
            source_tier: saved.source_tier,
            tier_used: 'agnes_ai',
            mode: 'live',
            latency_ms: Math.max(1, Date.now() - start),
            zhida_used_today: zhidaUsedToday,
            zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
            api_notice: `已由 Agnes AI（${agnesConfig.model}）实时生成深度思辨观点。`,
          };
        }
      }

      const demoDeep = buildOfflineDemoSynthesis(paragraph, articleTitle, true);
      upsertViewpointCache({
        paragraphId: paragraph.id,
        supportQuote: demoDeep.supportQuote,
        supportAuthor: demoDeep.supportAuthor,
        counterQuote: demoDeep.counterQuote,
        counterAuthor: demoDeep.counterAuthor,
        sourceTier: 'prewarmed',
      });
      return {
        support_quote: demoDeep.supportQuote,
        support_author: demoDeep.supportAuthor,
        counter_quote: demoDeep.counterQuote,
        counter_author: demoDeep.counterAuthor,
        source_tier: 'prewarmed',
        tier_used: 'offline_demo_fallback',
        mode: 'offline_demo',
        latency_ms: Math.max(1, Date.now() - start),
        zhida_used_today: zhidaUsedToday,
        zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
        api_notice:
          '离线演示模式（Demo Fallback）：模拟直答深度思辨提炼，未消耗真实直答配额。',
      };
    }

    if (!runtime.zhihuApiKeyConfigured) {
      const agnesConfig = getAgnesConfig();
      if (agnesConfig) {
        const agnesDeep = await synthesizeViewpointsWithAgnes(
          paragraph.content,
          articleTitle,
          true
        );
        if (agnesDeep) {
          const saved = upsertViewpointCache({
            paragraphId: paragraph.id,
            supportQuote: agnesDeep.supportQuote,
            supportAuthor: agnesDeep.supportAuthor,
            counterQuote: agnesDeep.counterQuote,
            counterAuthor: agnesDeep.counterAuthor,
            sourceTier: 'prewarmed',
          });
          return {
            support_quote: saved.support_quote,
            support_author: saved.support_author,
            counter_quote: saved.counter_quote,
            counter_author: saved.counter_author,
            source_tier: saved.source_tier,
            tier_used: 'agnes_ai',
            mode: 'live',
            latency_ms: Math.max(1, Date.now() - start),
            zhida_used_today: zhidaUsedToday,
            zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
            api_notice: `已由 Agnes AI（${agnesConfig.model}）实时生成深度思辨观点。`,
          };
        }
      }

      const demoDeep = buildOfflineDemoSynthesis(paragraph, articleTitle, true);
      return {
        support_quote: demoDeep.supportQuote,
        support_author: demoDeep.supportAuthor,
        counter_quote: demoDeep.counterQuote,
        counter_author: demoDeep.counterAuthor,
        source_tier: 'prewarmed',
        tier_used: 'offline_demo_fallback',
        mode: 'offline_demo',
        latency_ms: Math.max(1, Date.now() - start),
        zhida_used_today: zhidaUsedToday,
        zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
        api_error:
          '未在 .env.local 检测到 ZHIHU_ACCESS_SECRET（或 ZHIHU_API_KEY），无法调用知乎直答接口，已显式降级为离线演示模式（Demo Fallback）。',
      };
    }

    try {
      const liveZhida = await fetchZhihuZhidaSynthesis(paragraph, articleTitle);
      const saved = upsertViewpointCache({
        paragraphId: paragraph.id,
        supportQuote: liveZhida.supportQuote,
        supportAuthor: liveZhida.supportAuthor,
        counterQuote: liveZhida.counterQuote,
        counterAuthor: liveZhida.counterAuthor,
        sourceTier: 'zhihu_zhida',
      });
      return {
        support_quote: saved.support_quote,
        support_author: saved.support_author,
        counter_quote: saved.counter_quote,
        counter_author: saved.counter_author,
        source_tier: saved.source_tier,
        tier_used: 'L3_zhihu_zhida',
        mode: 'live',
        latency_ms: Math.max(1, Date.now() - start),
        zhida_used_today: getTodayZhidaCount(),
        zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
      };
    } catch (err) {
      const agnesConfig = getAgnesConfig();
      if (agnesConfig) {
        const agnesDeep = await synthesizeViewpointsWithAgnes(
          paragraph.content,
          articleTitle,
          true
        );
        if (agnesDeep) {
          const saved = upsertViewpointCache({
            paragraphId: paragraph.id,
            supportQuote: agnesDeep.supportQuote,
            supportAuthor: agnesDeep.supportAuthor,
            counterQuote: agnesDeep.counterQuote,
            counterAuthor: agnesDeep.counterAuthor,
            sourceTier: 'prewarmed',
          });
          return {
            support_quote: saved.support_quote,
            support_author: saved.support_author,
            counter_quote: saved.counter_quote,
            counter_author: saved.counter_author,
            source_tier: saved.source_tier,
            tier_used: 'agnes_ai',
            mode: 'live',
            latency_ms: Math.max(1, Date.now() - start),
            zhida_used_today: zhidaUsedToday,
            zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
            api_notice: `知乎直答实时调用失败，已由 Agnes AI（${agnesConfig.model}）完成深度思辨提炼。`,
          };
        }
      }

      const demoDeep = buildOfflineDemoSynthesis(paragraph, articleTitle, true);
      return {
        support_quote: demoDeep.supportQuote,
        support_author: demoDeep.supportAuthor,
        counter_quote: demoDeep.counterQuote,
        counter_author: demoDeep.counterAuthor,
        source_tier: 'prewarmed',
        tier_used: 'offline_demo_fallback',
        mode: 'offline_demo',
        latency_ms: Math.max(1, Date.now() - start),
        zhida_used_today: zhidaUsedToday,
        zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
        api_error: `知乎直答实时调用失败（${err instanceof Error ? err.message : 'UNKNOWN'}），已降级至离线演示模式（Demo Fallback）。`,
      };
    }
  }

  // 第二层：未命中 L1 缓存时，调用知乎搜索即时拼装（严禁自动调用知乎直答）
  if (useDemoMode) {
    const agnesConfig = getAgnesConfig();
    if (agnesConfig) {
      const agnesViewpoints = await synthesizeViewpointsWithAgnes(
        paragraph.content,
        articleTitle,
        false
      );
      if (agnesViewpoints) {
        const saved = upsertViewpointCache({
          paragraphId: paragraph.id,
          supportQuote: agnesViewpoints.supportQuote,
          supportAuthor: agnesViewpoints.supportAuthor,
          counterQuote: agnesViewpoints.counterQuote,
          counterAuthor: agnesViewpoints.counterAuthor,
          sourceTier: 'prewarmed',
        });
        return {
          support_quote: saved.support_quote,
          support_author: saved.support_author,
          counter_quote: saved.counter_quote,
          counter_author: saved.counter_author,
          source_tier: saved.source_tier,
          tier_used: 'agnes_ai',
          mode: 'live',
          latency_ms: Math.max(1, Date.now() - start),
          zhida_used_today: zhidaUsedToday,
          zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
          api_notice: `已由 Agnes AI（${agnesConfig.model}）实时生成多维观点对照。`,
        };
      }
    }

    const demoSearch = buildOfflineDemoSynthesis(paragraph, articleTitle, false);
    const saved = upsertViewpointCache({
      paragraphId: paragraph.id,
      supportQuote: demoSearch.supportQuote,
      supportAuthor: demoSearch.supportAuthor,
      counterQuote: demoSearch.counterQuote,
      counterAuthor: demoSearch.counterAuthor,
      sourceTier: 'prewarmed',
    });
    return {
      support_quote: saved.support_quote,
      support_author: saved.support_author,
      counter_quote: saved.counter_quote,
      counter_author: saved.counter_author,
      source_tier: saved.source_tier,
      tier_used: 'offline_demo_fallback',
      mode: 'offline_demo',
      latency_ms: Math.max(1, Date.now() - start),
      zhida_used_today: zhidaUsedToday,
      zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
      api_notice:
        '离线演示模式（Demo Fallback）：未命中预热缓存，已通过本地语义规则即时拼装观点（0 额度消耗）。',
    };
  }

  if (!runtime.zhihuApiKeyConfigured) {
    const agnesConfig = getAgnesConfig();
    if (agnesConfig) {
      const agnesViewpoints = await synthesizeViewpointsWithAgnes(
        paragraph.content,
        articleTitle,
        false
      );
      if (agnesViewpoints) {
        const saved = upsertViewpointCache({
          paragraphId: paragraph.id,
          supportQuote: agnesViewpoints.supportQuote,
          supportAuthor: agnesViewpoints.supportAuthor,
          counterQuote: agnesViewpoints.counterQuote,
          counterAuthor: agnesViewpoints.counterAuthor,
          sourceTier: 'prewarmed',
        });
        return {
          support_quote: saved.support_quote,
          support_author: saved.support_author,
          counter_quote: saved.counter_quote,
          counter_author: saved.counter_author,
          source_tier: saved.source_tier,
          tier_used: 'agnes_ai',
          mode: 'live',
          latency_ms: Math.max(1, Date.now() - start),
          zhida_used_today: zhidaUsedToday,
          zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
          api_notice: `已由 Agnes AI（${agnesConfig.model}）实时生成多维观点对照。`,
        };
      }
    }

    const demoSearch = buildOfflineDemoSynthesis(paragraph, articleTitle, false);
    return {
      support_quote: demoSearch.supportQuote,
      support_author: demoSearch.supportAuthor,
      counter_quote: demoSearch.counterQuote,
      counter_author: demoSearch.counterAuthor,
      source_tier: 'prewarmed',
      tier_used: 'offline_demo_fallback',
      mode: 'offline_demo',
      latency_ms: Math.max(1, Date.now() - start),
      zhida_used_today: zhidaUsedToday,
      zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
      api_error:
        '未在 .env.local 检测到 ZHIHU_ACCESS_SECRET（或 ZHIHU_API_KEY），无法调用实时知乎搜索接口，已显式降级为离线演示模式（Demo Fallback）。',
    };
  }

  try {
    const liveSearch = await fetchZhihuSearchAssembly(paragraph, articleTitle);
    const saved = upsertViewpointCache({
      paragraphId: paragraph.id,
      supportQuote: liveSearch.supportQuote,
      supportAuthor: liveSearch.supportAuthor,
      counterQuote: liveSearch.counterQuote,
      counterAuthor: liveSearch.counterAuthor,
      sourceTier: 'zhihu_search',
    });
    return {
      support_quote: saved.support_quote,
      support_author: saved.support_author,
      counter_quote: saved.counter_quote,
      counter_author: saved.counter_author,
      source_tier: saved.source_tier,
      tier_used: 'L2_zhihu_search',
      mode: 'live',
      latency_ms: Math.max(1, Date.now() - start),
      zhida_used_today: zhidaUsedToday,
      zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
    };
  } catch (err) {
    const agnesConfig = getAgnesConfig();
    if (agnesConfig) {
      const agnesViewpoints = await synthesizeViewpointsWithAgnes(
        paragraph.content,
        articleTitle,
        false
      );
      if (agnesViewpoints) {
        const saved = upsertViewpointCache({
          paragraphId: paragraph.id,
          supportQuote: agnesViewpoints.supportQuote,
          supportAuthor: agnesViewpoints.supportAuthor,
          counterQuote: agnesViewpoints.counterQuote,
          counterAuthor: agnesViewpoints.counterAuthor,
          sourceTier: 'prewarmed',
        });
        return {
          support_quote: saved.support_quote,
          support_author: saved.support_author,
          counter_quote: saved.counter_quote,
          counter_author: saved.counter_author,
          source_tier: saved.source_tier,
          tier_used: 'agnes_ai',
          mode: 'live',
          latency_ms: Math.max(1, Date.now() - start),
          zhida_used_today: zhidaUsedToday,
          zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
          api_notice: `知乎搜索实时调用失败，已由 Agnes AI（${agnesConfig.model}）生成多维观点对照。`,
        };
      }
    }

    const demoSearch = buildOfflineDemoSynthesis(paragraph, articleTitle, false);
    return {
      support_quote: demoSearch.supportQuote,
      support_author: demoSearch.supportAuthor,
      counter_quote: demoSearch.counterQuote,
      counter_author: demoSearch.counterAuthor,
      source_tier: 'prewarmed',
      tier_used: 'offline_demo_fallback',
      mode: 'offline_demo',
      latency_ms: Math.max(1, Date.now() - start),
      zhida_used_today: zhidaUsedToday,
      zhida_daily_limit: DAILY_QUOTA_LIMITS.ZHIDA_HARD_CAP,
      api_error: `知乎搜索接口调用失败（${err instanceof Error ? err.message : 'UNKNOWN'}），已降级至离线演示模式（Demo Fallback）。`,
    };
  }
}
