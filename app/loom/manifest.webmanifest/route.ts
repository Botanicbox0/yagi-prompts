import { NextResponse } from 'next/server';
import { isLoomLabOpen } from '@/lib/loom/access';

export const dynamic = 'force-dynamic';

/**
 * Dedicated standalone Web App Manifest for TWINGS LOOM (`/loom`).
 * Enables installing/launching LOOM as an isolated desktop app with its own icon (no Chrome badge)
 * while staying strictly 404 in Vercel production (`isLoomLabOpen()`).
 */
export function GET() {
  if (!isLoomLabOpen()) {
    return new NextResponse(null, {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  }
  const manifest = {
    id: '/loom',
    name: 'TWINGS LOOM',
    short_name: 'LOOM',
    description: 'TWINGS 4-Variant Live Prototyping & Unit Economics Studio',
    start_url: '/loom',
    scope: '/loom',
    display: 'standalone',
    orientation: 'any',
    background_color: '#09090B',
    theme_color: '#09090B',
    icons: [
      { src: '/brand/loom-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: '/brand/loom-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  };
  return NextResponse.json(manifest, {
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
