import type { ParagraphRecord } from './db';

const SENSITIVE_WORDS = [
  '傻逼',
  '脑残',
  '去死',
  '智障',
  '垃圾人',
  'fuck',
  'shit',
  'bitch',
  '色情',
  '赌博',
  '毒品',
  '法轮功',
  '刷单',
  '加微信',
  'vx:',
  '代开发票',
];

export interface CapsuleValidationResult {
  ok: boolean;
  cleaned: string;
  charCount: number;
  error?: string;
}

export function validateCapsuleContent(raw: string): CapsuleValidationResult {
  const cleaned = raw.replace(/\r?\n/g, ' ').trim();
  const charCount = Array.from(cleaned).length;

  if (!cleaned || charCount === 0) {
    return {
      ok: false,
      cleaned,
      charCount,
      error: '批注内容不能为空，写下你的真实想法吧～',
    };
  }

  if (charCount > 140) {
    return {
      ok: false,
      cleaned,
      charCount,
      error: `批注内容不能超过 140 字（当前 ${charCount} 字），请精简后再封存。`,
    };
  }

  const lower = cleaned.toLowerCase();
  const hit = SENSITIVE_WORDS.find((word) => lower.includes(word));
  if (hit) {
    return {
      ok: false,
      cleaned,
      charCount,
      error: `批注包含敏感词或广告引流内容（「${hit}」），请调整表达后再封存。`,
    };
  }

  return { ok: true, cleaned, charCount };
}

export function distillParagraphFallback(content: string): string {
  const cleaned = content.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  const sentences = cleaned
    .split(/(?<=[。！？；])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const cues = [
    '本质',
    '核心',
    '关键',
    '其实',
    '因为',
    '所以',
    '在于',
    '真正',
    '需要',
    '如何',
    '意味着',
    '不是',
    '而是',
    '越',
  ];

  let best = sentences[0] || cleaned;
  let bestScore = -1;

  for (const s of sentences) {
    let score = 0;
    for (const cue of cues) {
      if (s.includes(cue)) score += 3;
    }
    const len = Array.from(s).length;
    if (len >= 14 && len <= 44) score += 4;
    else if (len > 44 && len <= 65) score += 2;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }

  let result = best.replace(/[；，、]+$/, '');
  const chars = Array.from(result);
  if (chars.length > 44) {
    const sub = chars.slice(0, 44).join('');
    const lastComma = Math.max(sub.lastIndexOf('，'), sub.lastIndexOf('：'), sub.lastIndexOf('；'));
    if (lastComma >= 14) {
      result = sub.slice(0, lastComma);
    } else {
      result = sub;
    }
  }
  if (!/[。！？]$/.test(result)) {
    result += '。';
  }
  return result;
}

export function extractCoreKeywords(text: string): string[] {
  const cleaned = text.replace(/[^\u4e00-\u9fa5a-zA-Z0-9\s]/g, ' ');
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (tokens.length > 0) {
    return tokens.slice(0, 4);
  }
  const snippet = text.slice(0, 12).trim();
  return snippet ? [snippet] : ['深度阅读'];
}

export function buildOfflineDemoSynthesis(
  paragraph: ParagraphRecord,
  articleTitle: string,
  deepMode: boolean
): {
  supportQuote: string;
  supportAuthor: string;
  counterQuote: string;
  counterAuthor: string;
} {
  const keywords = extractCoreKeywords(paragraph.content);
  const focus = keywords[0] || '该段落论点';
  const excerpt =
    paragraph.content.length > 26
      ? `${paragraph.content.slice(0, 26)}…`
      : paragraph.content;

  if (deepMode) {
    return {
      supportQuote: `围绕「${focus}」的深层延伸：在《${articleTitle.slice(0, 14)}》这一语境下，真正稀缺的不是结论，而是把「${excerpt}」拆解成可验证的日常体验。`,
      supportAuthor: '离线思辨合成 · 顺向深读视角',
      counterQuote: `围绕「${focus}」的反思提醒：若把这一判断推向极端，需警惕忽略现实执行成本与个体差异，建议结合具体场景做边界校验。`,
      counterAuthor: '离线思辨合成 · 逆向校验视角',
    };
  }

  return {
    supportQuote: `从「${focus}」切入，这段话点出了被日常忽略的底层逻辑，值得停下来把自身经验放进去对照。`,
    supportAuthor: '本地规则拼装 · 补充视角',
    counterQuote: `换个角度看「${focus}」：结论成立的前提往往隐含了特定语境，若迁移到高并发或高压场景可能会出现相反结果。`,
    counterAuthor: '本地规则拼装 · 反思视角',
  };
}
