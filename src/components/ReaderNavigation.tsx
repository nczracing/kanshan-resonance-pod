'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight, AudioLines, BookOpen, Check, ExternalLink,
  LibraryBig, Plus, Radio, Settings2, Sparkles, UserRound, Wifi, WifiOff,
} from 'lucide-react';
import ModalSheet from '@/components/ModalSheet';
import { getAssetUrl } from '@/lib/app-fetch';
import type { ArticleRecord } from '@/lib/db';

interface ReaderNavigationProps {
  articles: ArticleRecord[];
  article: ArticleRecord | null;
  panel: 'read' | 'pod';
  markedCount: number;
  hasParagraph: boolean;
  standalone: boolean;
  demoMode: boolean;
  liveAvailable: boolean;
  authLabel?: string;
  onRead: () => void;
  onPod: () => void;
  onShare: () => void;
  onImport: () => void;
  onAuth: () => void;
  onToggleMode: () => void;
  onSelect: (id: string) => Promise<boolean>;
}

const SERVER_STORAGE = 'kanshan_online_address';

export default function ReaderNavigation({
  articles, article, panel, markedCount, hasParagraph, standalone, demoMode,
  liveAvailable, authLabel, onRead, onPod, onShare, onImport, onAuth, onToggleMode, onSelect,
}: ReaderNavigationProps) {
  const [overlay, setOverlay] = useState<'shelf' | 'settings' | null>(null);
  const [loadingId, setLoadingId] = useState('');
  const [shelfError, setShelfError] = useState(false);
  const [server, setServer] = useState('');
  const [serverError, setServerError] = useState('');
  const readingList = articles.filter((item) => item.is_prewarmed === 1);
  const imported = articles.filter((item) => item.is_prewarmed !== 1);

  useEffect(() => {
    if (!standalone) return;
    try {
      setServer(localStorage.getItem(SERVER_STORAGE) ?? '');
    } catch {
      // Storage can be unavailable in private browsing.
    }
  }, [standalone]);

  async function selectArticle(id: string) {
    if (id === article?.id) {
      setOverlay(null);
      onRead();
      return;
    }
    setLoadingId(id);
    setShelfError(false);
    try {
      const loaded = await onSelect(id);
      if (loaded) setOverlay(null);
      else setShelfError(true);
    } finally {
      setLoadingId('');
    }
  }

  function openOnline(event: React.FormEvent) {
    event.preventDefault();
    setServerError('');
    try {
      const address = new URL(server.trim());
      if (address.protocol !== 'https:' || address.username || address.password) throw new Error();
      try {
        localStorage.setItem(SERVER_STORAGE, address.href);
      } catch {
        // Opening the address still works without storage.
      }
      const bridge = (window as Window & { KanshanAndroid?: { openHttpsUrl?: (url: string) => void } }).KanshanAndroid;
      if (bridge?.openHttpsUrl) bridge.openHttpsUrl(address.href);
      else window.open(address.href, '_blank', 'noopener,noreferrer');
    } catch {
      setServerError('请输入已部署的 HTTPS 服务地址。');
    }
  }

  return (
    <>
      <header className="reader-topbar">
        <div className="reader-topbar-inner">
          <button className="reader-brand" type="button" onClick={onRead} aria-label="看山同频舱，返回阅读">
            <span className="reader-brand-icon"><Radio size={20} aria-hidden="true" /></span>
            <span>看山同频舱</span>
          </button>
          <div className="reader-top-actions">
            <button type="button" className="reader-nav-button" onClick={() => { setShelfError(false); setOverlay('shelf'); }}>
              <LibraryBig size={18} aria-hidden="true" /><span>书架</span>
            </button>
            <button type="button" className="reader-nav-button reader-desktop-action" onClick={onImport}>
              <Plus size={18} aria-hidden="true" /><span>导入</span>
            </button>
            <button type="button" className="reader-nav-button reader-desktop-action" onClick={onShare} disabled={!article}>
              <Sparkles size={18} aria-hidden="true" /><span>共振卡 {markedCount}/3</span>
            </button>
            <button type="button" className="reader-nav-button reader-settings-button" onClick={() => setOverlay('settings')} aria-label="设置">
              <Settings2 size={19} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <nav className="reader-dock" aria-label="阅读工具">
        <button type="button" onClick={onRead} aria-current={panel === 'read' ? 'page' : undefined}>
          <span className="reader-dock-icon"><BookOpen size={20} aria-hidden="true" /></span><span>阅读</span>
        </button>
        <button type="button" onClick={onPod} aria-current={panel === 'pod' ? 'page' : undefined}>
          <span className="reader-dock-icon"><AudioLines size={21} aria-hidden="true" />{hasParagraph && <i />}</span><span>同频</span>
        </button>
        <button type="button" onClick={onShare} disabled={!article}>
          <span className="reader-dock-icon"><Sparkles size={20} aria-hidden="true" /></span>
          <span>共振卡{markedCount > 0 && <small>{markedCount}/3</small>}</span>
        </button>
      </nav>

      <ModalSheet
        isOpen={overlay === 'shelf'}
        title="文章书架"
        icon={<LibraryBig size={17} aria-hidden="true" />}
        onClose={() => setOverlay(null)}
        footer={<button type="button" className="reader-main-button w-full" onClick={() => { setOverlay(null); onImport(); }}>
          <Plus size={18} aria-hidden="true" />导入文章
        </button>}
      >
        {[
          { label: '精选阅读', items: readingList },
          { label: standalone || !authLabel ? '本次导入' : '我的导入', items: imported },
        ].filter(({ items }) => items.length > 0).map(({ label, items }) => (
          <section key={label} className="reader-shelf-group">
            <h3>{label}</h3>
            {items.map((item) => (
              <button type="button" key={item.id} className="reader-shelf-item"
                aria-current={item.id === article?.id ? 'true' : undefined}
                disabled={Boolean(loadingId)} onClick={() => void selectArticle(item.id)}>
                <span><strong>{item.title}</strong><small>{item.author_name}</small></span>
                {item.id === article?.id ? <Check size={18} aria-hidden="true" /> :
                  (loadingId === item.id ? <small>加载中</small> : <ArrowRight size={17} aria-hidden="true" />)}
              </button>
            ))}
          </section>
        ))}
        {articles.length === 0 && <p className="reader-sheet-note">暂无可阅读文章。</p>}
        {shelfError && <p className="reader-error" role="alert">文章加载失败，请重试。</p>}
      </ModalSheet>

      <ModalSheet isOpen={overlay === 'settings'} title="设置" icon={<Settings2 size={17} aria-hidden="true" />}
        onClose={() => setOverlay(null)}>
        <div className="reader-settings">
          <div className="reader-settings-row">
            {demoMode ? <WifiOff size={19} aria-hidden="true" /> : <Wifi size={19} aria-hidden="true" />}
            <div><strong>{demoMode ? '离线演示' : '在线模式'}</strong>
              <p>{standalone ? '精选文章、摘要和批注保存在当前设备。' :
                (liveAvailable ? '切换知乎实时检索与演示数据。' : '当前服务未配置知乎实时检索，使用演示数据。')}</p>
            </div>
            {!standalone && liveAvailable && <button type="button" className="reader-secondary-button" onClick={onToggleMode}>切换</button>}
          </div>
          <button type="button" className="reader-settings-row reader-settings-link" onClick={() => { setOverlay(null); onAuth(); }}>
            <UserRound size={19} aria-hidden="true" />
            <div><strong>{authLabel || (standalone ? '演示身份' : '知乎授权')}</strong>
              <p>{authLabel ? '退出当前身份' : (standalone ? '体验关注作者' : '登录后关注作者并保留私密导入')}</p>
            </div><ArrowRight size={17} aria-hidden="true" />
          </button>
          {standalone && <form className="reader-server-form" onSubmit={openOnline}>
            <label htmlFor="kanshan-online-url">在线服务地址</label>
            <p>用浏览器打开已部署的看山同频舱，使用服务端已配置的知乎和 Agnes AI 功能。</p>
            <div><input id="kanshan-online-url" type="url" inputMode="url" value={server}
              onChange={(event) => setServer(event.target.value)} placeholder="https://你的服务域名" autoCapitalize="none" />
              <button type="submit" className="reader-secondary-button" aria-label="打开在线服务"><ExternalLink size={17} aria-hidden="true" /></button></div>
            {serverError && <p className="reader-error" role="alert">{serverError}</p>}
          </form>}
        </div>
      </ModalSheet>
    </>
  );
}

export function CompanionBanner({
  standalone, demoMode, stateLabel, onOpen,
}: { standalone: boolean; demoMode: boolean; stateLabel: string; onOpen: () => void }) {
  return (
    <button className="reader-companion" type="button" onClick={onOpen} aria-label="打开看山同频舱，查看伴读状态">
      <span className="reader-companion-orbits" aria-hidden="true" />
      <span className="reader-companion-content">
        <span className="reader-companion-status"><i />{standalone || demoMode ? '离线演示' : '在线模式'}</span>
        <strong>和看山一起读</strong>
        <span className="reader-companion-link">{stateLabel}<ArrowRight size={14} aria-hidden="true" /></span>
      </span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={getAssetUrl('/assets/kanshan/placeholders/idle.svg')} width={106} height={106} alt="" />
    </button>
  );
}
