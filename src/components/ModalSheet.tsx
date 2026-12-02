'use client';

import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalSheetProps {
  isOpen: boolean;
  title: string;
  icon?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  footer?: React.ReactNode;
  busy?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

const sheetWidths = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' };
const buttonBase =
  'inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--reader-accent,#28624e)] disabled:opacity-50';

export const sheetPrimaryButton = `${buttonBase} bg-[var(--reader-accent,#28624e)] text-[#fbfaf5] hover:bg-[#235441] active:bg-[#1a4737]`;
export const sheetSecondaryButton = `${buttonBase} border border-[#dce2d5] bg-[#f0f2ea] text-[var(--reader-ink,#20392f)] hover:bg-[#e8ede2] active:bg-[#dce7dc]`;

export default function ModalSheet({
  isOpen,
  title,
  icon,
  size = 'md',
  footer,
  busy = false,
  onClose,
  children,
}: ModalSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const closeRef = useRef({ onClose, busy });
  const pressedOutside = useRef(false);
  const headingId = useId();

  useEffect(() => {
    closeRef.current = { onClose, busy };
  }, [onClose, busy]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    const opener = document.activeElement;
    const rootStyle = document.documentElement.style;
    const previousOverflow = rootStyle.overflow;
    const viewport = window.visualViewport;
    const updateViewport = () => {
      const height = viewport?.height ?? window.innerHeight;
      const top = viewport?.offsetTop ?? 0;
      const bottom = Math.max(0, window.innerHeight - height - top);

      dialog.style.setProperty('--sheet-height', `${height}px`);
      dialog.style.setProperty('--sheet-top', `${top}px`);
      dialog.style.setProperty('--sheet-bottom', `${bottom}px`);
      if (bottom > 120) dialog.style.setProperty('--sheet-safe-bottom', '0px');
      else dialog.style.removeProperty('--sheet-safe-bottom');
    };
    const handleBack = (event: Event) => {
      if (!dialog.open || event.defaultPrevented) return;
      event.preventDefault();
      if (!closeRef.current.busy) closeRef.current.onClose();
    };

    rootStyle.overflow = 'hidden';
    updateViewport();
    dialog.showModal();
    headingRef.current?.focus({ preventScroll: true });
    window.addEventListener('kanshan:back', handleBack);
    window.addEventListener('resize', updateViewport);
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);

    return () => {
      window.removeEventListener('kanshan:back', handleBack);
      window.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      dialog.close();
      rootStyle.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      className={`fixed inset-x-0 bottom-[var(--sheet-bottom,0px)] top-[var(--sheet-top,0px)] m-auto mb-0 w-full max-w-none max-h-[calc(var(--sheet-height,100vh)-max(12px,env(safe-area-inset-top,0px)))] overflow-hidden overscroll-none rounded-t-[24px] border border-[#dce2d5] bg-[var(--reader-surface,#fbfaf5)] p-0 text-[var(--reader-ink,#20392f)] shadow-[0_24px_70px_rgba(24,54,42,.22)] backdrop:bg-[#18362a]/50 sm:mb-auto sm:w-[calc(100%-2rem)] sm:max-h-[calc(var(--sheet-height,100vh)-2rem)] sm:rounded-[24px] ${sheetWidths[size]}`}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === event.currentTarget && !busy) onClose();
        pressedOutside.current = false;
      }}
    >
      <div className="flex max-h-[inherit] min-h-0 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[#dce2d5] py-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(.75rem,env(safe-area-inset-right))] sm:py-3 sm:pl-6 sm:pr-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#e6eee4] text-[var(--reader-accent,#28624e)]">{icon}</span>}
            <h2 ref={headingRef} id={headingId} tabIndex={-1} className="break-words text-base font-bold outline-none sm:text-lg">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="关闭"
            className="flex size-11 shrink-0 items-center justify-center rounded-xl text-[#496459] hover:bg-[#e8ede2] active:bg-[#dce7dc] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--reader-accent,#28624e)] disabled:opacity-50"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>
        <div className={`min-h-0 overflow-y-auto overscroll-contain pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-4 sm:px-6 ${footer ? 'pb-4' : 'pb-[calc(1rem+var(--sheet-safe-bottom,env(safe-area-inset-bottom,0px)))]'}`}>
          {children}
        </div>
        {footer && (
          <footer className="shrink-0 border-t border-[#dce2d5] pt-3 pb-[calc(.75rem+var(--sheet-safe-bottom,env(safe-area-inset-bottom,0px)))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 sm:pb-3">
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  );
}
