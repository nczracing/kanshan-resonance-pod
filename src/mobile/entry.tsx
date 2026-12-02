import React from 'react';
import { createRoot } from 'react-dom/client';
import HomePage from '@/app/page';
import { installMobileDemo } from '@/lib/app-fetch';

declare const KANSHAN_BUNDLED_GIFS: string[];
declare const KANSHAN_INLINE_ASSETS: Record<string, string>;

type DemoModule = typeof import('@/lib/mobile-demo');
type Seed = import('@/lib/mobile-demo').MobileDemoSeed;

let adapter: Promise<ReturnType<DemoModule['createMobileDemoFetch']>> | undefined;
installMobileDemo((input, init) => {
  adapter ??= Promise.all([
    import('@/lib/mobile-demo'),
    import('virtual:kanshan-demo-seed') as Promise<{ default: Seed }>,
  ]).then(([{ createMobileDemoFetch }, { default: seed }]) => createMobileDemoFetch(seed));
  return adapter.then((fetchDemo) => fetchDemo(input, init));
}, KANSHAN_BUNDLED_GIFS, KANSHAN_INLINE_ASSETS);

createRoot(document.getElementById('root')!).render(<HomePage />);
