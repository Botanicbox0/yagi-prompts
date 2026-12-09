import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { handleTemplateDirectorPost } from '@/lib/template-director/route-handler';

export const dynamic = 'force-dynamic';

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

/**
 * `POST /api/admin/prompts/qc/director` — Admin-only Stage-1 Template Director gateway for the QC board
 * on `admin.twings.app`. Conceals its existence (`404`) from non-admins.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin || !viewer.userId) {
    return new NextResponse(null, { status: 404, headers: HEADERS });
  }
  return handleTemplateDirectorPost(request, { allowPendingForStaff: true });
}
