'use client';

import React, { memo } from 'react';
import {
  AudioLines, BookOpen, Check, Clock3, ExternalLink, Flame, HelpCircle, MessageSquareWarning, Sparkles, UserPlus,
} from 'lucide-react';
import type { ArticleRecord, ParagraphRecord, SignalType } from '@/lib/db';

interface ArticleReaderProps {
  article: ArticleRecord | null;
  paragraphs: ParagraphRecord[];
  activeParagraphId: string | null;
  markedCount: number;
  userSignals: Record<string, SignalType[]>;
  isFollowingAuthor: boolean;
  isLoading: boolean;
  error: string | null;
  pendingSignalId: string | null;
  onRetry: () => void;
  onToggleFollowAuthor: () => void;
  onSelectParagraph: (paragraph: ParagraphRecord) => void;
  onToggleSignal: (paragraph: ParagraphRecord, signalType: SignalType) => void;
  onOpenShareModal: () => void;
}

const SIGNALS = [
  { type: 'resonance', label: '共鸣', Icon: Flame, count: 'resonance_count' },
  { type: 'confused', label: '疑惑', Icon: HelpCircle, count: 'confused_count' },
  { type: 'debate', label: '杠一下', Icon: MessageSquareWarning, count: 'debate_count' },
] as const;
const EMPTY_SIGNALS: SignalType[] = [];

const Paragraph = memo(function Paragraph({
  paragraph, index, isActive, signals, pendingSignalId, onSelect, onSignal,
}: {
  paragraph: ParagraphRecord; index: number; isActive: boolean; signals: SignalType[];
  pendingSignalId: string | null;
  onSelect: ArticleReaderProps['onSelectParagraph']; onSignal: ArticleReaderProps['onToggleSignal'];
}) {
  return (
    <section className="reader-paragraph" data-active={isActive} aria-label={`第 ${index + 1} 段`}>
      <div className="reader-paragraph-header">
        <span><i />第 {index + 1} 段{signals.length > 0 && <Check size={13} aria-label="已点亮" />}</span>
        <button type="button" className="reader-paragraph-open" onClick={() => onSelect(paragraph)}
          aria-label={`查看第 ${index + 1} 段同频`}>
          <AudioLines size={17} aria-hidden="true" />看同频
        </button>
      </div>
      <div className="reader-paragraph-copy">
        {paragraph.content.split('\n').filter(Boolean).map((line, index) => <p key={index}>{line}</p>)}
      </div>
      <div className="reader-signal-row" aria-label="段落信号">
        {SIGNALS.map(({ type, label, Icon, count }) => (
          <button type="button" key={type} data-signal={type} aria-pressed={signals.includes(type)}
            disabled={pendingSignalId === type} aria-label={`第 ${index + 1} 段 ${label}`}
            onClick={() => onSignal(paragraph, type)}>
            <Icon size={17} aria-hidden="true" /><span>{label}</span><small>{paragraph[count]}</small>
          </button>
        ))}
      </div>
    </section>
  );
});

export default function ArticleReader({
  article, paragraphs, activeParagraphId, markedCount, userSignals, isFollowingAuthor, isLoading, error,
  pendingSignalId, onRetry, onToggleFollowAuthor, onSelectParagraph, onToggleSignal, onOpenShareModal,
}: ArticleReaderProps) {
  if (!article) {
    return (
      <div className="reader-empty" role="status">
        <BookOpen size={32} aria-hidden="true" />
        <p>{error || (isLoading ? '正在打开精选文章…' : '暂无文章，打开书架导入一篇吧。')}</p>
        {error && <button className="reader-secondary-button" type="button" onClick={onRetry}>重新加载</button>}
      </div>
    );
  }
  const readingMinutes = Math.max(1, Math.ceil(paragraphs.reduce((sum, item) => sum + item.content.length, 0) / 380));

  return (
    <article className="reader-article">
      <header className="reader-article-header">
        <div className="reader-article-meta">
          <span>{article.is_prewarmed ? '精选阅读' : '导入文章'}</span>
          <span><Clock3 size={14} aria-hidden="true" />约 {readingMinutes} 分钟</span>
        </div>
        <h1>{article.title}</h1>
        <div className="reader-author">
          <span className="reader-avatar" aria-hidden="true">{Array.from(article.author_name)[0]}</span>
          <div className="reader-author-copy"><strong>{article.author_name}</strong><small>{article.author_badge || '知乎答主'}</small></div>
          <button type="button" className="reader-secondary-button" aria-pressed={isFollowingAuthor} onClick={onToggleFollowAuthor}>
            {isFollowingAuthor ? <Check size={16} aria-hidden="true" /> : <UserPlus size={16} aria-hidden="true" />}
            {isFollowingAuthor ? '已关注' : '关注'}
          </button>
        </div>
      </header>

      <div className="reader-body">
        <div className="reader-body-heading">
          <h2>正文</h2>
          <span>共 {paragraphs.length} 段</span>
        </div>
        {paragraphs.map((paragraph, index) => (
          <Paragraph key={paragraph.id} paragraph={paragraph} index={index}
            isActive={paragraph.id === activeParagraphId} signals={userSignals[paragraph.id] ?? EMPTY_SIGNALS}
            pendingSignalId={pendingSignalId?.startsWith(`${paragraph.id}:`) ? pendingSignalId.slice(paragraph.id.length + 1) : null}
            onSelect={onSelectParagraph} onSignal={onToggleSignal} />
        ))}
        {article.source_url && <div className="reader-source">
          <a href={article.source_url} target="_blank" rel="noreferrer">
            查看知乎原文<ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>}
      </div>

      <footer className="reader-share">
        <div>
          <strong>{markedCount >= 3 ? '共振彩蛋已解锁' : '阅读共振进度'}</strong>
          <p>已点亮 {markedCount} 段 · {markedCount >= 3 ? '可生成你的分享卡' : '点亮 3 段解锁彩蛋'}</p>
        </div>
        <button type="button" className="reader-main-button" onClick={onOpenShareModal}>
          <Sparkles size={17} aria-hidden="true" />共振卡
        </button>
      </footer>
    </article>
  );
}
