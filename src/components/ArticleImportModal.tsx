'use client';

import React, { useId, useState } from 'react';
import { ChevronDown, FileText, Sparkles } from 'lucide-react';
import ModalSheet, { sheetPrimaryButton, sheetSecondaryButton } from '@/components/ModalSheet';
import { appFetch } from '@/lib/app-fetch';
import type { ArticleRecord, ParagraphRecord } from '@/lib/db';

interface ArticleImportModalProps {
  isOpen: boolean;
  demoMode: boolean;
  sessionId: string;
  authMode: 'zhihu' | 'demo' | 'guest';
  standalone?: boolean;
  onClose: () => void;
  onParsed: (article: ArticleRecord, paragraphs: ParagraphRecord[]) => void;
}

const SAMPLE_ARTICLE = {
  url: 'https://www.zhihu.com/question/660000099/answer/350000099',
  title: '当我们在深夜读一篇长回答时，我们究竟在寻找什么？',
  author_name: '夜读观察室',
  raw_content: `短视频把一切信息切成了 15 秒的刺激碎片，但人类大脑深处依然保留着对长文本叙事的渴望。只是现代人太累了，面对三千字长文时常常还没读完第一屏就失去了耐心。

如果阅读不再是一场孤零零的单机跋涉，而是在每一段拐角处都能看到前人留下的微弱信号灯：有人在这里拍案叫绝，有人在这里打了个问号，也有人留下了反驳的注脚——整篇文章就突然有了立体感。

真正好的 AI 伴读不是抢着帮你总结中心思想，而是在你停下来思考的那十秒钟里，默默把跨越时空的同频声音推到你手边。`,
};

const fieldClass =
  'min-h-11 w-full rounded-xl border border-[#dce2d5] bg-[#fdfcf8] px-3 py-2.5 text-base text-[var(--reader-ink,#20392f)] placeholder:text-[#577065] focus:border-[var(--reader-accent,#28624e)] focus:outline-none focus:ring-1 focus:ring-[var(--reader-accent,#28624e)]';

export default function ArticleImportModal({
  isOpen,
  demoMode,
  sessionId,
  authMode,
  standalone = false,
  onClose,
  onParsed,
}: ArticleImportModalProps) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [authorName, setAuthorName] = useState('');
  const [rawContent, setRawContent] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const formId = useId();
  const titleId = `${formId}-title`;
  const contentId = `${formId}-content`;
  const urlId = `${formId}-url`;
  const authorId = `${formId}-author`;

  function fillSample() {
    setUrl(standalone ? '' : SAMPLE_ARTICLE.url);
    setTitle(SAMPLE_ARTICLE.title);
    setAuthorName(SAMPLE_ARTICLE.author_name);
    setRawContent(SAMPLE_ARTICLE.raw_content);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await appFetch('/api/article/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          title,
          author_name: authorName,
          raw_content: rawContent,
          demoMode,
          sessionId,
        }),
      });
      const data = (await res.json()) as {
        article?: ArticleRecord;
        paragraphs?: ParagraphRecord[];
        error?: string;
      };

      if (!res.ok || !data.article || !data.paragraphs) {
        setError(data.error || '解析失败，请检查输入内容');
        return;
      }

      onParsed(data.article, data.paragraphs);
      onClose();
    } catch {
      setError(standalone ? '导入失败，请重试。' : '网络请求失败，请重试。');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ModalSheet
      isOpen={isOpen}
      title="导入文章"
      icon={<FileText className="size-5" />}
      size="lg"
      onClose={onClose}
      busy={isSubmitting}
      footer={(
        <div>
          {error && <p role="alert" className="mb-2 text-sm text-rose-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={isSubmitting} className={sheetSecondaryButton}>
              取消
            </button>
            <button type="submit" form={formId} disabled={isSubmitting} className={`${sheetPrimaryButton} flex-1 sm:flex-none sm:px-5`}>
              {isSubmitting ? '正在导入…' : '导入并阅读'}
            </button>
          </div>
        </div>
      )}
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        <p className="rounded-xl border border-[#dce2d5] bg-[#edf1e8] px-3 py-2.5 text-sm leading-relaxed text-[#3d574b]">
          {standalone && '导入的文章保留在本次会话。'}
          {!standalone && authMode === 'zhihu' && '导入的文章仅在你的知乎账号下可见。'}
          {!standalone && authMode === 'demo' && '演示账号导入的文章在退出网站或退出登录时清除。'}
          {!standalone && authMode === 'guest' && '访客导入的文章仅本次访问可见。授权正式知乎账号后，导入文章会私密保存。'}
        </p>
        <div>
          <label htmlFor={titleId} className="mb-1.5 block text-sm font-medium text-slate-700">
            文章标题 <span className="font-normal text-slate-500">（选填）</span>
          </label>
          <input id={titleId} type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="留空时从首段生成标题" className={fieldClass} />
        </div>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <label htmlFor={contentId} className="text-sm font-medium text-slate-700">文章正文</label>
            <button
              type="button"
              onClick={fillSample}
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm font-medium text-[var(--reader-accent,#28624e)] hover:bg-[#edf1e8] active:bg-[#dce7dc] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--reader-accent,#28624e)]"
            >
              <Sparkles className="size-4" aria-hidden="true" />
              填入示例
            </button>
          </div>
          <textarea
            id={contentId}
            value={rawContent}
            onChange={(e) => setRawContent(e.target.value)}
            rows={6}
            placeholder="粘贴文章正文，用空行分隔段落"
            className={`${fieldClass} min-h-[120px] resize-y leading-relaxed`}
          />
        </div>
        <details className="group rounded-xl border border-[#dce2d5]">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 text-sm font-medium text-[#3d574b] active:bg-[#e8ede2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--reader-accent,#28624e)] [&::-webkit-details-marker]:hidden">
            原文链接和答主（选填）
            <ChevronDown className="size-4 text-slate-500 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="grid grid-cols-1 gap-3 px-3 pb-3 sm:grid-cols-2">
            <div>
              <label htmlFor={urlId} className="mb-1.5 block text-sm font-medium text-slate-700">知乎原文链接</label>
              <input id={urlId} type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.zhihu.com/…" className={fieldClass} />
            </div>
          <div>
              <label htmlFor={authorId} className="mb-1.5 block text-sm font-medium text-slate-700">答主名称</label>
              <input id={authorId} type="text" value={authorName} onChange={(e) => setAuthorName(e.target.value)} className={fieldClass} />
            </div>
          </div>
        </details>
      </form>
    </ModalSheet>
  );
}
