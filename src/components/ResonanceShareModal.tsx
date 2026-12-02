'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Share2, Sparkles } from 'lucide-react';
import ModalSheet, { sheetPrimaryButton, sheetSecondaryButton } from '@/components/ModalSheet';
import { getAssetUrl } from '@/lib/app-fetch';
import type { ArticleRecord, ParagraphRecord } from '@/lib/db';
import { KANSHAN_ASSETS } from '@/lib/fsm';

interface ResonanceShareModalProps {
  isOpen: boolean;
  article: ArticleRecord | null;
  highlightedParagraphs: ParagraphRecord[];
  highlightCount?: number;
  standalone?: boolean;
  onClose: () => void;
}

interface Poster {
  file: File;
  previewUrl: string;
}

interface ImageBridge {
  sharePng(dataUrl: string, filename: string): void;
  savePng(dataUrl: string, filename: string): void;
}

function getImageBridge() {
  return typeof window === 'undefined'
    ? undefined
    : (window as Window & { KanshanAndroid?: ImageBridge }).KanshanAndroid;
}

function getQrDestination(articleId: string, sourceUrl: string, isFeatured: boolean, standalone: boolean) {
  if (!isFeatured) return null;

  const page = new URL(window.location.href);
  if (!standalone && !['localhost', '127.0.0.1', '[::1]'].includes(page.hostname)) {
    page.search = '';
    page.hash = '';
    page.searchParams.set('article', articleId);
    return { url: page.href, label: '扫码共读' };
  }

  try {
    const source = new URL(sourceUrl);
    if (source.protocol === 'https:' && (source.hostname === 'zhihu.com' || source.hostname.endsWith('.zhihu.com'))) {
      source.search = '';
      return { url: source.href, label: '知乎原文' };
    }
  } catch {
    // Demo material may have no public source link.
  }
  return null;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function ResonanceShareModal({
  isOpen,
  article,
  highlightedParagraphs,
  highlightCount = highlightedParagraphs.length,
  standalone = false,
  onClose,
}: ResonanceShareModalProps) {
  const [poster, setPoster] = useState<Poster | null>(null);
  const [renderError, setRenderError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'complete' | 'manual'>('idle');
  const [renderAttempt, setRenderAttempt] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);
  const copyFieldRef = useRef<HTMLTextAreaElement>(null);

  const articleId = article?.id;
  const title = article?.title ?? '';
  const author = article?.author_name ?? '';
  const authorBadge = article?.author_badge;
  const sourceUrl = article?.source_url ?? '';
  const isFeatured = article?.is_prewarmed === 1;
  const count = article?.active_readers_count ?? 0;
  const quote = highlightedParagraphs[0]?.content || '在看山同频舱阅读长文，记录想留给后来读者的思考。';
  const excerpt = Array.from(quote).slice(0, 140).join('');
  const posterQuote = excerpt.length < quote.length ? `${excerpt}…` : excerpt;
  const copyText = `我在「看山同频舱」读了 ${author} 的《${title}》。\n\n摘录一段：\n「${posterQuote}」\n\n#看山同频舱 #同频共振卡`;

  useEffect(() => {
    setPoster(null);
    setRenderError(false);
    setActionError(null);
    setCopyStatus('idle');
    if (!isOpen || !articleId) return;

    let cancelled = false;
    let previewUrl = '';
    const qr = getQrDestination(articleId, sourceUrl, isFeatured, standalone);
    const filename = `kanshan-resonance-${articleId.replace(/[^a-z0-9_-]/gi, '-').slice(0, 80)}.png`;

    void import('./ResonancePoster')
      .then(({ createResonancePoster }) => createResonancePoster({
        title,
        author: authorBadge ? `${author} · ${authorBadge}` : author,
        quote: posterQuote,
        highlightCount,
        footerNote: standalone ? '看山同频舱 · 本机阅读' : `${count.toLocaleString('zh-CN')} 位同频知友`,
        mascotUrl: getAssetUrl(KANSHAN_ASSETS.IDLE.fallbackSvgPath),
        qr,
      }))
      .then((blob) => {
        if (cancelled) return;
        previewUrl = URL.createObjectURL(blob);
        setPoster({ file: new File([blob], filename, { type: 'image/png' }), previewUrl });
      })
      .catch(() => {
        if (!cancelled) setRenderError(true);
      });

    return () => {
      cancelled = true;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [articleId, author, authorBadge, count, highlightCount, isFeatured, isOpen, posterQuote, renderAttempt, sourceUrl, standalone, title]);

  useEffect(() => {
    if (copyStatus === 'manual') {
      copyFieldRef.current?.focus();
      copyFieldRef.current?.select();
    }
  }, [copyStatus]);

  const bridge = standalone ? getImageBridge() : undefined;
  const supportsFileShare = Boolean(poster && typeof navigator.share === 'function' && navigator.canShare?.({ files: [poster.file] }));
  const canShare = Boolean(bridge?.sharePng || supportsFileShare);
  const actionIcons = canShare ? 'hidden min-[360px]:inline-block' : '';

  async function handleSave() {
    if (!poster) return;
    setActionError(null);
    try {
      if (bridge?.savePng) {
        bridge.savePng(await readDataUrl(poster.file), poster.file.name);
        return;
      }

      const link = document.createElement('a');
      link.download = poster.file.name;
      link.href = poster.previewUrl;
      document.body.append(link);
      link.click();
      link.remove();
    } catch {
      setActionError('海报保存失败，请重试。');
    }
  }

  async function handleShare() {
    if (!poster) return;
    setActionError(null);
    try {
      if (bridge?.sharePng) {
        bridge.sharePng(await readDataUrl(poster.file), poster.file.name);
      } else if (supportsFileShare) {
        await navigator.share({ title: '看山同频共振卡', files: [poster.file] });
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setActionError('暂时无法打开分享，请保存海报后再发送。');
      }
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopyStatus('complete');
      return;
    } catch {
      // Older WebViews may only offer selection-based clipboard access.
    }

    const text = document.createElement('textarea');
    const trigger = document.activeElement;
    text.value = copyText;
    text.setAttribute('readonly', '');
    text.style.cssText = 'position:absolute;opacity:0;pointer-events:none;';
    contentRef.current?.append(text);
    text.select();
    try {
      setCopyStatus(document.execCommand('copy') ? 'complete' : 'manual');
    } catch {
      setCopyStatus('manual');
    } finally {
      text.remove();
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    }
  }

  return (
    <ModalSheet
      isOpen={isOpen && Boolean(article)}
      title="同频共振卡"
      icon={<Sparkles className="size-5" />}
      onClose={onClose}
      footer={(
        <div>
          {actionError && <p className="mb-2 text-sm text-rose-700" role="alert">{actionError}</p>}
          <div className={`grid gap-2 ${canShare ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {canShare && (
              <button type="button" onClick={() => void handleShare()} disabled={!poster} className={`${sheetPrimaryButton} !gap-1.5 !px-2`}>
                <Share2 className={`size-4 ${actionIcons}`} aria-hidden="true" />
                分享海报
              </button>
            )}
            <button type="button" onClick={() => void handleSave()} disabled={!poster} className={`${canShare ? sheetSecondaryButton : sheetPrimaryButton} !gap-1.5 !px-2`}>
              <Download className={`size-4 ${actionIcons}`} aria-hidden="true" />
              保存海报
            </button>
            <button type="button" onClick={() => void handleCopy()} className={`${sheetSecondaryButton} !gap-1.5 !px-2`}>
              {copyStatus === 'complete'
                ? <Check className={`size-4 text-emerald-700 ${actionIcons}`} aria-hidden="true" />
                : <Copy className={`size-4 ${actionIcons}`} aria-hidden="true" />}
              {copyStatus === 'complete' ? '已复制' : '复制文案'}
            </button>
          </div>
        </div>
      )}
    >
      <div ref={contentRef}>
        {poster ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={poster.previewUrl} alt={`《${title}》共振卡，已点亮 ${highlightCount} 段。摘录：${posterQuote}`} className="block h-auto w-full rounded-2xl border border-[#dce2d5]" />
        ) : (
          <div className="flex min-h-[156px] flex-col items-center justify-center gap-3 rounded-2xl border border-[#dce2d5] bg-[#edf1e8] p-4 text-center text-sm text-[#3d574b]">
            <p role="status">{renderError ? '海报生成失败。' : '正在生成海报…'}</p>
            {renderError && (
              <button type="button" onClick={() => setRenderAttempt((attempt) => attempt + 1)} className={sheetSecondaryButton}>重新生成</button>
            )}
          </div>
        )}
        {copyStatus === 'manual' && (
          <label className="mt-3 block text-sm text-slate-700">
            长按选择并复制文案
            <textarea ref={copyFieldRef} readOnly value={copyText} rows={5} className="mt-1 block w-full rounded-xl border border-slate-200 p-3 text-base" />
          </label>
        )}
        <span className="sr-only" role="status">{copyStatus === 'complete' ? '文案已复制' : ''}</span>
      </div>
    </ModalSheet>
  );
}
