'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Clock,
  ExternalLink,
  Flame,
  HelpCircle,
  MessageSquareQuote,
  MessageSquareWarning,
  Moon,
  Send,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { ParagraphRecord, SignalType, TimeCapsuleRecord } from '@/lib/db';
import { KANSHAN_ASSETS, type KanshanState } from '@/lib/fsm';
import type { ResolvedViewpointResponse } from '@/lib/zhihu';
import { getAssetUrl, hasGif } from '@/lib/app-fetch';

interface KanshanPodProps {
  kanshanState: KanshanState;
  bubbleText: string;
  activeParagraph: ParagraphRecord | null;
  paragraphSummary?: string | null;
  paragraphSummarySource?: 'agnes' | 'local' | null;
  articleSourceUrl?: string;
  capsules: TimeCapsuleRecord[];
  viewpoint: ResolvedViewpointResponse | null;
  isQuerying: boolean;
  demoMode: boolean;
  standalone: boolean;
  queryError: string | null;
  onRead: () => void;
  onRetry: () => void;
  onTriggerSleepyPreview: () => void;
  onWakeFromSleepy: () => void;
  onCreateCapsule: (signalType: SignalType, content: string) => Promise<{ ok: boolean; error?: string }>;
  onDeepZhida: () => void;
}

const SIGNAL_META: Record<
  SignalType,
  {
    label: string;
    badgeClass: string;
    composerActiveClass: string;
    composerIdleClass: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  resonance: {
    label: '共鸣',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    composerActiveClass: 'border-rose-300 bg-rose-50 text-rose-700 ring-1 ring-rose-300',
    composerIdleClass:
      'border-slate-200 bg-white text-slate-500 hover:border-rose-200 hover:bg-rose-50/50 hover:text-rose-600',
    Icon: Flame,
  },
  confused: {
    label: '疑惑',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    composerActiveClass: 'border-amber-300 bg-amber-50 text-amber-800 ring-1 ring-amber-300',
    composerIdleClass:
      'border-slate-200 bg-white text-slate-500 hover:border-amber-200 hover:bg-amber-50/50 hover:text-amber-700',
    Icon: HelpCircle,
  },
  debate: {
    label: '杠一下',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    composerActiveClass:
      'border-indigo-300 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-300',
    composerIdleClass:
      'border-slate-200 bg-white text-slate-500 hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700',
    Icon: MessageSquareWarning,
  },
};

function tierLabel(viewpoint: ResolvedViewpointResponse): string {
  switch (viewpoint.tier_used) {
    case 'L1_prewarmed_cache':
      return 'L1 预热缓存 · 0 额度';
    case 'L2_zhihu_search':
      return 'L2 知乎搜索即时拼装';
    case 'L3_zhihu_zhida':
      return 'L3 知乎直答深度提炼';
    case 'agnes_ai':
      return 'Agnes AI · 实时思辨提炼';
    case 'offline_demo_fallback':
      return '离线演示模式（Demo Fallback）';
  }
}

export default function KanshanPod({
  kanshanState,
  bubbleText,
  activeParagraph,
  paragraphSummary,
  paragraphSummarySource,
  articleSourceUrl,
  capsules,
  viewpoint,
  isQuerying,
  demoMode,
  standalone,
  queryError,
  onRead,
  onRetry,
  onTriggerSleepyPreview,
  onWakeFromSleepy,
  onCreateCapsule,
  onDeepZhida,
}: KanshanPodProps) {
  const [gifFailed, setGifFailed] = useState<Partial<Record<KanshanState, boolean>>>({});
  const [draftSignal, setDraftSignal] = useState<SignalType>('resonance');
  const [draftContent, setDraftContent] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  const asset = KANSHAN_ASSETS[kanshanState];
  const useFallbackSvg = reduceMotion || !hasGif(asset.gifFileName) || Boolean(gifFailed[kanshanState]);
  const stageUrl = useFallbackSvg ? getAssetUrl(asset.fallbackSvgPath)
    : standalone ? getAssetUrl(asset.gifPath) : `/api/companion/${kanshanState.toLowerCase()}`;
  const charCount = Array.from(draftContent.trim()).length;

  useEffect(() => {
    setSubmitError(null);
    setDraftContent('');
  }, [activeParagraph?.id]);

  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduceMotion(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  async function handleSubmitCapsule(e: React.FormEvent) {
    e.preventDefault();
    if (!activeParagraph || isSubmitting) return;
    setSubmitError(null);

    if (charCount === 0) {
      setSubmitError('先写下一句不超过 140 字的真实想法再封存吧～');
      return;
    }
    if (charCount > 140) {
      setSubmitError(`批注不能超过 140 字（当前 ${charCount} 字）`);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await onCreateCapsule(draftSignal, draftContent);
      if (res.ok) {
        setDraftContent('');
      } else {
        setSubmitError(res.error || '封存失败，请稍后重试');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <aside className="pod-layout" aria-label="看山同频舱伴读">
      <button className="pod-back reader-paragraph-open" type="button" onClick={onRead}><ArrowLeft size={17} />返回阅读</button>
      <header className="pod-stage">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={stageUrl}
          src={stageUrl}
          width={82} height={82} alt="" decoding="async" loading="lazy"
          onError={() => {
            if (!useFallbackSvg) setGifFailed((prev) => ({ ...prev, [kanshanState]: true }));
          }}
        />
        <div className="pod-stage-copy">
          <div><h2>看山同频</h2><span>{asset.badgeText}</span></div>
          <p role="status">{bubbleText}</p>
        </div>
        <button type="button" className="pod-rest" title="休息状态"
          onClick={kanshanState === 'SLEEPY' ? onWakeFromSleepy : onTriggerSleepyPreview}
          aria-label={kanshanState === 'SLEEPY' ? '唤醒看山' : '让看山打个盹'}>
          <Moon size={17} aria-hidden="true" />
        </button>
      </header>

      <div className="pod-content space-y-4" aria-busy={isQuerying}>
        {!activeParagraph ? (
          <div className="py-8 text-center">
            <Sparkles className="mx-auto mb-2 h-8 w-8 text-[#0066FF]/40" />
            <p className="text-sm font-medium text-slate-700">尚未选中段落</p>
            <p className="mt-1 text-sm text-slate-600">
              在正文选择「看同频」或点亮信号灯，即可查看该段的摘要和批注。
            </p>
          </div>
        ) : queryError ? (
          <div className="reader-empty" role="alert">
            <p>{queryError}</p><button type="button" className="reader-secondary-button" onClick={onRetry}>重试</button>
          </div>
        ) : isQuerying ? (
          <div className="reader-empty" role="status">
            <p>正在打捞第 {activeParagraph.seq_index + 1} 段的同频信号…</p>
          </div>
        ) : (
          <>
            {/* Active Paragraph AI Summary */}
            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
              <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span>第 {activeParagraph.seq_index + 1} 段 · {paragraphSummarySource === 'agnes' ? 'AI 摘要' : '段落摘要'}</span>
                  {paragraphSummarySource === 'agnes' && (
                    <span className="rounded-full bg-[#EBF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#0066FF]">
                      Agnes 2.5 Flash
                    </span>
                  )}
                </span>
                <span>{capsules.length} 只时间胶囊</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-700">
                {paragraphSummary || '本段暂无摘要。'}
              </p>
            </div>

            {/* Upper Drawer: Time Capsules */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {standalone ? '时间胶囊与本机批注' : '打开知友的时间胶囊'}
                </h3>
                {isQuerying && (
                  <span className="text-[11px] font-medium text-[#0066FF]">打捞中…</span>
                )}
              </div>

              <div className="space-y-2.5">
                {capsules.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                    这一段还没有时间胶囊，成为第一位封存思考的人吧！
                  </p>
                ) : (
                  capsules.map((cap) => {
                    const meta = SIGNAL_META[cap.signal_type] || SIGNAL_META.resonance;
                    const Icon = meta.Icon;
                    return (
                      <div
                        key={cap.id}
                        className="rounded-xl border border-slate-200/70 bg-slate-50/50 p-3"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                            {cap.is_verified_zhihu === 1 && (
                              <BadgeCheck className="h-3.5 w-3.5 text-[#0066FF]" />
                            )}
                            {cap.reader_alias}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}
                          >
                            <Icon className="h-2.5 w-2.5" />
                            {meta.label}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-700">{cap.content}</p>
                        {cap.created_at && <div className="mt-1.5 flex items-center gap-1 text-xs text-slate-500">
                          <Clock className="h-2.5 w-2.5" />
                          <span>{cap.created_at.replace('T', ' ').slice(0, 16)}</span>
                        </div>}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Capsule Composer (<= 140 chars + sensitive filter) */}
              <form
                onSubmit={handleSubmitCapsule}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
              >
                <div className="mb-2 grid gap-2">
                  <label htmlFor="pod-capsule-content" className="text-sm font-semibold text-slate-700">投递我的时间胶囊</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['resonance', 'confused', 'debate'] as SignalType[]).map((st) => {
                      const meta = SIGNAL_META[st];
                      const Icon = meta.Icon;
                      const active = draftSignal === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setDraftSignal(st)}
                          className={`inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-xs font-medium transition ${
                            active ? meta.composerActiveClass : meta.composerIdleClass
                          }`}
                        >
                          <Icon className="h-2.5 w-2.5" />
                          {meta.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <textarea
                  id="pod-capsule-content"
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  rows={2}
                  maxLength={160}
                  placeholder={standalone ? '写下这一段的想法（最多 140 字），保存在这台设备。'
                    : '写下这一段的想法（最多 140 字），留给下一位知友。'}
                  className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 placeholder:text-slate-500 focus:border-[#2d6552] focus:outline-none focus:ring-2 focus:ring-[#2d6552]/10"
                />

                {submitError && (
                  <p className="mt-1.5 text-[11px] font-medium text-rose-600">{submitError}</p>
                )}

                <div className="mt-2 flex items-center justify-between">
                  <span
                    className={`text-[11px] ${
                      charCount > 140 ? 'font-semibold text-rose-600' : 'text-slate-400'
                    }`}
                  >
                    {charCount} / 140 字
                  </span>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="reader-main-button"
                  >
                    <Send className="h-3 w-3" />
                    {isSubmitting ? '封存中…' : '封存胶囊'}
                  </button>
                </div>
              </form>
            </section>

            {/* Lower Drawer: 站内高赞观点 */}
            <section className="space-y-2.5 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <MessageSquareQuote className="h-3.5 w-3.5 text-[#0066FF]" />
                  {standalone ? '收录与演示观点' : '站内高赞观点'}
                </h3>
                {viewpoint && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      viewpoint.mode === 'offline_demo'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {standalone ? '离线数据' : tierLabel(viewpoint)}
                  </span>
                )}
              </div>

              {(viewpoint?.api_error || viewpoint?.quota_warning || viewpoint?.api_notice) && (
                <div
                  className={`flex items-start gap-2 rounded-xl border p-2.5 text-[11px] leading-relaxed ${
                    viewpoint.api_error || viewpoint.quota_warning
                      ? 'border-amber-200 bg-amber-50/80 text-amber-900'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>
                    {viewpoint.api_error || viewpoint.quota_warning || viewpoint.api_notice}
                  </span>
                </div>
              )}

              {viewpoint && (
                <div className="grid grid-cols-1 gap-2.5">
                  <div className="rounded-xl border border-blue-200/70 bg-[#EBF3FF]/45 p-3">
                    <div className="mb-1 flex items-center justify-between text-[11px] font-bold text-[#0066FF]">
                      <span>{standalone ? '视角一' : '知乎高赞观点 #1'}</span>
                      {articleSourceUrl && (
                        <a
                          href={articleSourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 font-normal text-slate-400 hover:text-[#0066FF]"
                        >
                          原帖出处
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-700">
                      “{viewpoint.support_quote}”
                    </p>
                    <div className="mt-1.5 text-right text-[11px] font-medium text-slate-600">
                      —— {viewpoint.support_author}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                    <div className="mb-1 flex items-center justify-between text-[11px] font-bold text-slate-700">
                      <span>{standalone ? '视角二' : '知乎高赞观点 #2'}</span>
                      {articleSourceUrl && (
                        <a
                          href={articleSourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 font-normal text-slate-400 hover:text-[#0066FF]"
                        >
                          原帖出处
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-700">
                      “{viewpoint.counter_quote}”
                    </p>
                    <div className="mt-1.5 text-right text-[11px] font-medium text-slate-600">
                      —— {viewpoint.counter_author}
                    </div>
                  </div>
                </div>
              )}

              {/* Manual Tier 3 Zhihu Zhida Trigger */}
              {!standalone && <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-400">
                  今日直答额度：{viewpoint?.zhida_used_today ?? 0} /{' '}
                  {viewpoint?.zhida_daily_limit ?? 80}
                  {demoMode ? '（离线演示）' : ''}
                </span>
                <button
                  type="button"
                  onClick={onDeepZhida}
                  disabled={isQuerying}
                  className="reader-secondary-button"
                >
                  <Zap className="h-3 w-3" />
                  深度全网思辨提炼
                </button>
              </div>}
            </section>
          </>
        )}
      </div>
    </aside>
  );
}
