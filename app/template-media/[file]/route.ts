import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { getSqlRunner } from '@/lib/db/connect';
import { resolvePublicTemplateAsset } from '@/lib/prompts/template-assets';
import { getRenderStore, RenderObjectNotFound } from '@/lib/renders/store';

/**
 * `GET /template-media/{ast_...}.webp` — downscaled (max 320px) inline WebP preview of a non-person
 * image asset inserted into a published public template (outfit, prop, character, scene).
 *
 * Original master files stay private; downloads/person references/external undisclosed creator assets
 * are rejected with 404.
 */
export const dynamic = 'force-dynamic';

const FILE = /^(ast_[0-9a-f]{32})\.webp$/;
const PRIVATE = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};
const PUBLIC = {
  'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
  'Content-Disposition': 'inline',
  'X-Content-Type-Options': 'nosniff',
};

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const match = FILE.exec(file);
  if (!match) return new NextResponse(null, { status: 404, headers: PRIVATE });

  const assetId = match[1]!;
  try {
    const sql = await getSqlRunner();
    if (!sql) return new NextResponse(null, { status: 503, headers: PRIVATE });
    const object = await resolvePublicTemplateAsset(sql, assetId);
    if (!object) return new NextResponse(null, { status: 404, headers: PRIVATE });

    const bytes = await (await getRenderStore()).read(object.key);
    const thumb = await sharp(bytes, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();

    return new NextResponse(new Uint8Array(thumb), {
      headers: {
        ...PUBLIC,
        'Content-Type': 'image/webp',
        'Content-Length': String(thumb.byteLength),
      },
    });
  } catch (error) {
    if (error instanceof RenderObjectNotFound) {
      return new NextResponse(null, { status: 404, headers: PRIVATE });
    }
    return new NextResponse(null, { status: 503, headers: PRIVATE });
  }
}
