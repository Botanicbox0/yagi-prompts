import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/viewer';
import { studioGeminiConfig } from '@/lib/brand-studio/enhancer/gemini';
import { TranslateTitleRequestSchema } from '@/lib/makers/format-ai-contract';
import { translateFormatTitle } from '@/lib/makers/format-ai';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

function notFound(): NextResponse {
  return new NextResponse(null, { status: 404, headers: HEADERS });
}

function sameOrigin(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' || site === 'none';
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();
  } catch {
    return notFound();
  }
  if (!sameOrigin(request)) return notFound();

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ ok: false, code: 'invalid' }, { status: 400, headers: HEADERS });
  }

  const parsed = TranslateTitleRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, code: 'invalid' }, { status: 400, headers: HEADERS });
  }

  const text = parsed.data.text.trim();
  const hasHangul = /[\uac00-\ud7af]/.test(text);
  const config = studioGeminiConfig(process.env);
  if (!config) {
    return NextResponse.json(
      {
        ok: false,
        code: 'api_key_missing',
        detectedLanguage: hasHangul ? 'ko' : 'en',
      },
      { status: 200, headers: HEADERS },
    );
  }

  const translated = await translateFormatTitle(text);
  if (!translated.ok) {
    return NextResponse.json(
      {
        ok: false,
        code: translated.code,
        detectedLanguage: translated.detectedLanguage,
      },
      { status: 200, headers: HEADERS },
    );
  }

  return NextResponse.json(translated, { headers: HEADERS });
}
