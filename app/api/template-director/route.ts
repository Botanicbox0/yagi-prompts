import type { NextResponse } from 'next/server';
import { handleTemplateDirectorPost } from '@/lib/template-director/route-handler';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  return handleTemplateDirectorPost(request, { allowPendingForStaff: true });
}
