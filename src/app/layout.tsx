import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '看山同频舱 · 知乎灵魂共振器',
  icons: { icon: '/assets/kanshan/placeholders/idle.svg' },
  description:
    '知乎黑客松 S3 赛道 02（AI × 陪伴与交互）—— 段落级跨时空知友批注漂流瓶、站内高赞观点对照与 6 状态刘看山同频伴读舱',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#f5f4ed',
  interactiveWidget: 'resizes-content',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased selection:bg-[#d4e7d7] selection:text-[#20392f]">
        {children}
      </body>
    </html>
  );
}
