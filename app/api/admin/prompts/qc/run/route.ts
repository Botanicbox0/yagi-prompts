import { after, NextResponse } from 'next/server';
import { recordAdultAnswerFromForm } from '@/lib/account/adult-confirmation';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { isLocale } from '@/lib/i18n/config';
import { readSavedSelfie } from '@/lib/identity/selfie-service';
import { ORDER_EDIT_REFUSAL_STATUS, orderEditRefusal } from '@/lib/prompts/edits-closed';
import { deleteFailedInternalQcRun, purgeFailedInternalQcRuns } from '@/lib/prompts/qc-versions';
import { parseCustomTextInputsPayload } from '@/lib/prompts/text-inputs';
import { castFormPhotos } from '@/lib/renders/cast-form';
import { listJobOutputs } from '@/lib/recipes/repo';
import { loadRenderJob } from '@/lib/renders/repo';
import { runLiveRenderPass } from '@/lib/renders/runtime';
import { createRenderJob, type CreateRenderFailure } from '@/lib/renders/service';
import { renderHref } from '@/lib/renders/share';
import { getRenderStore } from '@/lib/renders/store';
import { parseDirectorSpecInput } from '@/lib/template-director/schema';
import { parseSelectedFrames } from '@/lib/twings/selective-frames';

/**
 * `/api/admin/prompts/qc/run` — Admin-only QC test runner & live status poller for `admin.twings.app`.
 *
 * Accepts the exact consumer `FormData` contract (`template`, `aspect`, `resolution`, `locale`,
 * `photo` / `selfieId`, `slot_look_ref`, `slot_prop_ref`, `slot_scene_ref`, `slot_pet`, `slot_partner`,
 * `partnerConsent`, `directorSpec`, `selectedFrames`) so admins can test `pending` and `published`
 * templates on the internal 480p Draft / 720p / 1080p Sunra lane straight from the QC board.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

const STATUS: Record<CreateRenderFailure, number> = {
  sign_in_required: 401,
  not_open: 403,
  not_found: 404,
  not_for_sale: 409,
  bad_aspect: 400,
  bad_resolution: 400,
  bad_photo: 400,
  photo_too_large: 413,
  rate_limited: 429,
  identity_required: 403,
  slot_missing: 400,
  bad_slot_photo: 400,
  bad_custom_audio: 400,
  partner_consent_required: 400,
  not_a_pet: 400,
  pet_check_unavailable: 503,
  pet_file_missing: 400,
  adult_confirmation_required: 400,
  adult_only: 403,
  adult_check_unavailable: 503,
  partner_not_one_person: 400,
  partner_unclear: 400,
  partner_minor: 400,
  partner_screen: 400,
  partner_check_unavailable: 503,
  text_input_required: 400,
  text_input_invalid: 400,
};

function refuse(status: 404 | 500): NextResponse {
  return new NextResponse(null, { status, headers: HEADERS });
}

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: HEADERS });
}

function sameOrigin(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin' && site !== 'none') return false;
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    const requestHost = request.headers.get('host') || new URL(request.url).host;
    return new URL(origin).host === requestHost;
  } catch {
    return false;
  }
}

export async function GET(request: Request): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin || !viewer.userId) return refuse(404);

  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!UUID_RE.test(id)) return refuse(404);

  const sql = await getSqlRunner();
  if (sql === null) return json({ ok: false, code: 'unavailable' }, 503);

  let job = await loadRenderJob(sql, id);
  if (!job || !job.isInternalTest) return refuse(404);

  if (job.status === 'queued' || job.status === 'running') {
    await runLiveRenderPass(
      sql,
      job.status === 'running' && job.providerTaskId
        ? { pollJobId: job.id, limit: 0 }
        : { jobId: job.id, limit: 1 },
    ).catch((error) => {
      console.error(`[admin-qc] status poll pass failed for ${job?.id}`, error);
    });
    job = (await loadRenderJob(sql, id)) ?? job;
  }

  const outputs =
    job.status === 'succeeded'
      ? (await listJobOutputs(sql, job.id)).map((item) => ({
          position: item.position,
          stepId: item.stepId,
          mime: item.mime,
        }))
      : [];

  return json(
    {
      ok: true,
      id: job.id,
      status: job.status,
      hasResult: job.status === 'succeeded' && Boolean(job.resultKey),
      outputs,
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
    },
    200,
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin || !viewer.userId) return refuse(404);

  const sql = await getSqlRunner();
  if (sql === null) return json({ ok: false, code: 'unavailable' }, 503);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, code: 'bad_request' }, 400);
  }

  let directorSpec = parseDirectorSpecInput(form.get('directorSpec'));
  if (directorSpec === null) {
    const rawPromptNote = form.get('promptNote');
    if (typeof rawPromptNote === 'string' && rawPromptNote.trim().length > 0) {
      directorSpec = parseDirectorSpecInput({
        userMessage: rawPromptNote.trim().slice(0, 1000),
        audioMode: 'ambient',
      });
    }
  }

  const editRefusal = await orderEditRefusal(sql, form, directorSpec);
  if (editRefusal) return json({ ok: false, code: editRefusal }, ORDER_EDIT_REFUSAL_STATUS[editRefusal]);

  const photo = form.get('photo');
  const rawLocale = form.get('locale');
  const store = await getRenderStore();
  const selfieId = String(form.get('selfieId') ?? '').trim();
  const uploadedPhoto =
    photo instanceof File && photo.size > 0
      ? { bytes: new Uint8Array(await photo.arrayBuffer()), mime: photo.type }
      : null;

  const read = !uploadedPhoto && selfieId ? await readSavedSelfie(sql, store, viewer.userId, selfieId) : null;
  if (read && !read.ok) {
    return json({ ok: false, code: read.code }, read.code === 'selfie_file_missing' ? 409 : 400);
  }
  const saved = read?.ok ? read.photo : null;
  const cast = await castFormPhotos(form);
  const primary = uploadedPhoto ?? saved ?? (selfieId ? null : cast.slots.pet ?? null);

  await recordAdultAnswerFromForm(sql, viewer.userId, form);

  const outcome = await createRenderJob({ sql, store }, viewer, {
    templateSlug: String(form.get('template') ?? ''),
    aspect: String(form.get('aspect') ?? ''),
    photo: primary,
    selfieId: saved ? selfieId : undefined,
    slots: cast.slots,
    partnerConsent: cast.partnerConsent,
    locale: typeof rawLocale === 'string' && isLocale(rawLocale) ? rawLocale : null,
    holdForIdentity: false,
    resolution: typeof form.get('resolution') === 'string' ? String(form.get('resolution')) : null,
    selectedFrames: parseSelectedFrames(form.get('selectedFrames')),
    directorSpec,
    customTextInputs: parseCustomTextInputsPayload(form.get('customTextInputs')),
  });
  if (!outcome.ok) return json(outcome, STATUS[outcome.code]);

  if (!outcome.held) {
    after(async () => {
      try {
        await runLiveRenderPass(sql, { jobId: outcome.id, limit: 1 });
      } catch (error) {
        console.error(`[admin-qc] pass after enqueue failed for ${outcome.id}`, error);
      }
    });
  }

  return json(
    {
      ok: true,
      id: outcome.id,
      renderDetailHref: `/admin/renders/${outcome.id}`,
      publicRenderHref: renderHref(outcome.id),
      held: outcome.held,
    },
    201,
  );
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin || !viewer.userId) return refuse(404);
  if (!sameOrigin(request)) return json({ ok: false, code: 'forbidden' }, 403);

  const sql = await getSqlRunner();
  if (sql === null) return json({ ok: false, code: 'unavailable' }, 503);
  const store = await getRenderStore();

  const queryId = new URL(request.url).searchParams.get('id')?.trim() ?? '';
  let body: Record<string, unknown> | null = null;
  if (!queryId) {
    try {
      const parsed = await request.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      body = null;
    }
  }

  const singleId =
    queryId || (typeof body?.renderId === 'string' ? body.renderId.trim() : '');
  if (singleId) {
    if (!UUID_RE.test(singleId)) {
      return json({ ok: false, code: 'invalid' }, 400);
    }
    const outcome = await deleteFailedInternalQcRun(sql, store, singleId);
    if (outcome.ok) {
      return json(
        { ok: true, deletedId: outcome.renderId, cleanedKeys: outcome.cleanedKeys },
        200,
      );
    }
    if (outcome.code === 'notFound') return json({ ok: false, code: 'notFound' }, 404);
    if (outcome.code === 'not_available_yet') {
      return json({ ok: false, code: 'unavailable' }, 503);
    }
    return json({ ok: false, code: outcome.code }, 409);
  }

  if (body?.mode === 'purge') {
    let renderIds: string[] | undefined;
    if (body.renderIds !== undefined) {
      if (
        !Array.isArray(body.renderIds) ||
        body.renderIds.length > 200 ||
        !body.renderIds.every((item) => typeof item === 'string' && UUID_RE.test(item))
      ) {
        return json({ ok: false, code: 'invalid' }, 400);
      }
      renderIds = body.renderIds;
    }
    const outcome = await purgeFailedInternalQcRuns(
      sql,
      store,
      renderIds ? { renderIds } : undefined,
    );
    if (!outcome.ok) {
      return json({ ok: false, code: 'unavailable' }, 503);
    }
    return json(outcome, 200);
  }

  return json({ ok: false, code: 'invalid' }, 400);
}
