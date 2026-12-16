import '@/app/globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { fontVariables } from '@/app/fonts';
import { isLoomLabOpen } from '@/lib/loom/access';

export const dynamic = 'force-dynamic';

export const viewport: Viewport = { themeColor: '#09090B' };

export const metadata: Metadata = {
  title: 'TWINGS LOOM — 4-Variant Live Lab',
  applicationName: 'TWINGS LOOM',
  manifest: '/loom/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/brand/loom-icon.ico', type: 'image/x-icon' },
      { url: '/brand/loom-icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/brand/loom-icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/brand/loom-icon.ico',
    apple: '/brand/loom-icon-192.png',
  },
  robots: { index: false, follow: false },
};

export default function LoomRootLayout({ children }: { children: ReactNode }) {
  if (!isLoomLabOpen()) notFound();
  return (
    <html lang="ko" className={fontVariables}>
      <head>
        <link rel="stylesheet" href="/fonts/geist/geist.css" />
        <link rel="stylesheet" href="/fonts/pretendard/pretendard-dynamic-subset.css" />
        <link rel="stylesheet" href="/fonts/pretendard/pretendard-hangul-mono.css" />
      </head>
      <body className="bg-white text-[#09090B] antialiased">{children}</body>
    </html>
  );
}
