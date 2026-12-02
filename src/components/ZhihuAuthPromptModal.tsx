'use client';

import React from 'react';
import { LogIn, ShieldCheck } from 'lucide-react';
import ModalSheet, { sheetPrimaryButton, sheetSecondaryButton } from '@/components/ModalSheet';

interface ZhihuAuthPromptModalProps {
  isOpen: boolean;
  authorName?: string | null;
  oauthConfigured: boolean;
  standalone?: boolean;
  isAuthorizing?: boolean;
  errorMessage?: string | null;
  onAuthorize: () => void;
  onDemoAuthorize: () => void;
  onClose: () => void;
}

export default function ZhihuAuthPromptModal({
  isOpen,
  authorName,
  oauthConfigured,
  standalone = false,
  isAuthorizing = false,
  errorMessage,
  onAuthorize,
  onDemoAuthorize,
  onClose,
}: ZhihuAuthPromptModalProps) {
  return (
    <ModalSheet
      isOpen={isOpen}
      title={oauthConfigured ? '知乎账号授权' : '演示授权'}
      icon={<ShieldCheck className="size-5" />}
      size="sm"
      busy={isAuthorizing}
      onClose={onClose}
      footer={(
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isAuthorizing} className={sheetSecondaryButton}>
            取消
          </button>
          <button
            type="button"
            onClick={oauthConfigured ? onAuthorize : onDemoAuthorize}
            disabled={isAuthorizing}
            className={`${sheetPrimaryButton} flex-1 sm:flex-none sm:px-5`}
          >
            <LogIn className="size-4" aria-hidden="true" />
            {isAuthorizing ? '授权中…' : oauthConfigured ? '前往知乎授权' : '演示授权并继续'}
          </button>
        </div>
      )}
    >
      <p className="break-words text-sm leading-relaxed text-[#3d574b]">
        {authorName
          ? `登录后即可关注答主「${authorName}」。`
          : '登录后可以关注答主，并在封存时间胶囊时显示账号身份。'}
      </p>
      {!oauthConfigured && (
        <p className="mt-3 rounded-xl border border-[#dce2d5] bg-[#edf1e8] px-3 py-2.5 text-sm leading-relaxed text-[#3d574b]">
          {standalone ? '当前使用本机演示账号，关注状态保存在本机。' : '当前服务提供演示授权，关注状态记录在本浏览器中。'}
        </p>
      )}
      {errorMessage && (
        <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">{errorMessage}</p>
      )}
    </ModalSheet>
  );
}
