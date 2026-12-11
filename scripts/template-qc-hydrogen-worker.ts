import { execFile as execFileCb } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { ClaimedAutoQcJob } from '@/lib/prompts/auto-qc';
import {
  buildHydrogenQcPrompt,
  computeKeyframeFractions,
  parseHydrogenQcOutput,
} from '@/lib/prompts/auto-qc-worker-logic';
import type { QcVerdict } from '@/lib/prompts/qc-types';

/**
 * Local Windows visual QC reviewer worker powered by `gemini-4-hydrogen-high` via Antigravity
 * (`D:\dev\agent-harnesses\antigravity-bridge\agy.ps1`).
 *
 * Usage:
 *   npx tsx scripts/template-qc-hydrogen-worker.ts --env D:\dev\twings\.env.local --once
 *   npx tsx scripts/template-qc-hydrogen-worker.ts --env D:\dev\twings\.env.local --loop --interval 60
 */

const execFile = promisify(execFileCb);
const DEFAULT_ORIGIN = 'https://admin.twings.app';
const DEFAULT_MODEL = 'gemini-4-hydrogen-high';
const AGY_BRIDGE_SCRIPT = 'D:\\dev\\agent-harnesses\\antigravity-bridge\\agy.ps1';
const AGY_RUNS_DIR = 'D:\\dev\\agent-harnesses\\antigravity-bridge\\runs';
const WINGET_FFMPEG_FALLBACK =
  'C:\\Users\\User\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-8.1.2-full_build\\bin\\ffmpeg.exe';

function argValue(name: string): string | null {
  const argv = process.argv.slice(2);
  const idx = argv.indexOf(`--${name}`);
  if (idx === -1) return null;
  const val = argv[idx + 1];
  return val && !val.startsWith('--') ? val : null;
}

function loadEnvFile(filePath: string): void {
  const abs = resolve(filePath);
  if (!existsSync(abs)) throw new Error(`env file not found: ${abs}`);
  const raw = readFileSync(abs, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env) || !process.env[key]) {
      process.env[key] = val;
    }
  }
}

function resolveBearerToken(): string {
  const token =
    process.env.TEMPLATE_QC_WORKER_SECRET?.trim() ||
    process.env.TWINGS_ADMIN_MCP_TOKEN?.trim() ||
    '';
  if (!token) {
    throw new Error('Missing TEMPLATE_QC_WORKER_SECRET or TWINGS_ADMIN_MCP_TOKEN');
  }
  return token;
}

function resolveFfmpegBin(): string {
  if (process.env.FFMPEG_BIN?.trim()) return process.env.FFMPEG_BIN.trim();
  if (existsSync(WINGET_FFMPEG_FALLBACK)) return WINGET_FFMPEG_FALLBACK;
  return 'ffmpeg';
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function apiPost(
  origin: string,
  token: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(`${origin.replace(/\/$/, '')}/api/admin/prompts/qc/auto-worker`, {
    method: 'POST',
    signal: AbortSignal.timeout(30_000),
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(`worker_api_http_${res.status}: ${JSON.stringify(json)}`);
  }
  return json;
}

async function downloadSlot(
  origin: string,
  token: string,
  autoJobId: string,
  slot: 'subject' | 'result' | 'poster' | 'template_video' | 'template_poster',
  outDir: string,
): Promise<{ path: string; mime: string } | null> {
  const url = `${origin.replace(/\/$/, '')}/api/admin/prompts/qc/auto-worker?autoJobId=${encodeURIComponent(autoJobId)}&slot=${encodeURIComponent(slot)}`;
  const res = await fetch(url, {
    method: 'GET',
    signal: AbortSignal.timeout(60_000),
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const mime = res.headers.get('content-type') || 'application/octet-stream';
  const ext = mime.includes('mp4')
    ? 'mp4'
    : mime.includes('webm')
      ? 'webm'
      : mime.includes('quicktime')
        ? 'mov'
        : mime.includes('png')
          ? 'png'
          : mime.includes('webp')
            ? 'webp'
            : 'jpg';
  const outPath = join(outDir, `${slot}.${ext}`);
  await writeFile(outPath, new Uint8Array(await res.arrayBuffer()));
  return { path: outPath, mime };
}

async function extractVideoFrames(
  ffmpegBin: string,
  videoPath: string,
  prefix: string,
  outDir: string,
  durationSeconds?: number | null,
): Promise<string[]> {
  const dur = durationSeconds && durationSeconds > 1 ? durationSeconds : 5;
  const fractions = computeKeyframeFractions(4);
  const paths: string[] = [];

  for (let i = 0; i < fractions.length; i += 1) {
    const ts = Math.max(0.1, Math.round(dur * fractions[i]! * 100) / 100);
    const framePath = join(outDir, `${prefix}-frame-${i + 1}.jpg`);
    try {
      await execFile(
        ffmpegBin,
        ['-y', '-ss', String(ts), '-i', videoPath, '-frames:v', '1', '-q:v', '2', framePath],
        { timeout: 30_000, windowsHide: true },
      );
      if (existsSync(framePath)) paths.push(framePath);
    } catch {
      // Fallback without seek if short stream rejects timestamp seek.
      if (i === 0) {
        try {
          await execFile(
            ffmpegBin,
            ['-y', '-i', videoPath, '-frames:v', '1', '-q:v', '2', framePath],
            { timeout: 30_000, windowsHide: true },
          );
          if (existsSync(framePath)) paths.push(framePath);
        } catch {
          // Ignore individual frame failure.
        }
      }
    }
  }
  return paths;
}

async function invokeHydrogenReview(args: {
  model: string;
  job: ClaimedAutoQcJob;
  prompt: string;
  resultJsonOutPath: string;
}): Promise<{ verdict: QcVerdict; confidence: number; summary: string; checks?: Record<string, unknown> }> {
  const title = `Template QC ${args.job.slug} v${args.job.versionNumber}`;
  const { stdout } = await execFile(
    'powershell',
    [
      '-NoProfile',
      '-File',
      AGY_BRIDGE_SCRIPT,
      'new-conversation',
      `--model=${args.model}`,
      `--title=${title}`,
      args.prompt,
    ],
    { timeout: 60_000, windowsHide: true },
  );

  const match = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(stdout);
  const convId = match?.[1] ?? null;
  const doneFile = convId ? join(AGY_RUNS_DIR, `${convId}.done`) : null;

  const deadline = Date.now() + 300_000;
  while (Date.now() < deadline) {
    if (existsSync(args.resultJsonOutPath)) {
      const raw = await readFile(args.resultJsonOutPath, 'utf8').catch(() => '');
      const parsed = parseHydrogenQcOutput(raw);
      if (parsed) return parsed;
    }
    if (doneFile && existsSync(doneFile)) {
      await sleep(1000);
      if (existsSync(args.resultJsonOutPath)) {
        const raw = await readFile(args.resultJsonOutPath, 'utf8').catch(() => '');
        const parsed = parseHydrogenQcOutput(raw);
        if (parsed) return parsed;
      }
      throw new Error('hydrogen_finished_without_valid_json');
    }
    await sleep(3000);
  }
  throw new Error('hydrogen_review_timeout_300s');
}

async function runSingleCycle(opts: {
  origin: string;
  token: string;
  model: string;
  dryRun: boolean;
}): Promise<boolean> {
  const claimed = await apiPost(opts.origin, opts.token, {
    action: 'claim',
    workerModel: opts.model,
  });
  const job = (claimed.job ?? null) as ClaimedAutoQcJob | null;
  if (!job) return false;

  const workDir = join(tmpdir(), 'twings-qc-worker', job.autoJobId);
  await mkdir(workDir, { recursive: true });

  try {
    const ffmpegBin = resolveFfmpegBin();
    const subjectFile = await downloadSlot(opts.origin, opts.token, job.autoJobId, 'subject', workDir);
    if (!subjectFile) throw new Error('missing_subject_media');

    const previewPaths: string[] = [];
    const tplPoster = await downloadSlot(opts.origin, opts.token, job.autoJobId, 'template_poster', workDir);
    if (tplPoster) previewPaths.push(tplPoster.path);
    const tplVideo = await downloadSlot(opts.origin, opts.token, job.autoJobId, 'template_video', workDir);
    if (tplVideo) {
      const frames = await extractVideoFrames(ffmpegBin, tplVideo.path, 'tpl', workDir, job.runtimeSeconds);
      previewPaths.push(...frames);
    }

    const resultPaths: string[] = [];
    const resultPoster = await downloadSlot(opts.origin, opts.token, job.autoJobId, 'poster', workDir);
    const resultMedia = await downloadSlot(opts.origin, opts.token, job.autoJobId, 'result', workDir);
    if (!resultMedia) throw new Error('missing_result_media');

    if (resultMedia.mime.startsWith('video/')) {
      const frames = await extractVideoFrames(ffmpegBin, resultMedia.path, 'out', workDir, job.runtimeSeconds);
      if (frames.length > 0) resultPaths.push(...frames);
      else if (resultPoster) resultPaths.push(resultPoster.path);
    } else {
      resultPaths.push(resultMedia.path);
    }
    if (resultPaths.length === 0) throw new Error('no_inspectable_result_frames');

    const resultJsonOutPath = join(workDir, 'verdict.json');
    const prompt = buildHydrogenQcPrompt({
      job: {
        autoJobId: job.autoJobId,
        slug: job.slug,
        title: job.title,
        titleKo: job.titleKo,
        medium: job.medium,
        cast: job.cast,
        look: job.look,
        engine: job.engine,
        aspectDefault: job.aspectDefault,
        runtimeSeconds: job.runtimeSeconds,
        versionNumber: job.versionNumber,
        targetResolution: job.targetResolution,
        promptText: job.promptText,
        subjectLabel: job.subjectLabel,
        subjectLabelKo: job.subjectLabelKo,
      },
      subjectImagePath: subjectFile.path,
      templatePreviewPaths: previewPaths,
      resultPaths,
      resultJsonOutPath,
    });

    if (opts.dryRun) {
      console.log(JSON.stringify({ ok: true, dryRun: true, autoJobId: job.autoJobId, prompt }, null, 2));
      await apiPost(opts.origin, opts.token, {
        action: 'fail',
        autoJobId: job.autoJobId,
        leaseToken: job.leaseToken,
        errorMessage: 'dry_run_lease_released',
      });
      return true;
    }

    const decision = await invokeHydrogenReview({
      model: opts.model,
      job,
      prompt,
      resultJsonOutPath,
    });

    const completed = await apiPost(opts.origin, opts.token, {
      action: 'complete',
      autoJobId: job.autoJobId,
      leaseToken: job.leaseToken,
      aiModel: opts.model,
      verdict: decision.verdict,
      confidence: decision.confidence,
      summary: decision.summary,
      checks: decision.checks ?? null,
    });
    console.log(
      JSON.stringify({
        ok: true,
        autoJobId: job.autoJobId,
        slug: job.slug,
        versionNumber: job.versionNumber,
        decision,
        completed,
      }),
    );
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    await apiPost(opts.origin, opts.token, {
      action: 'fail',
      autoJobId: job.autoJobId,
      leaseToken: job.leaseToken,
      errorMessage: msg.slice(0, 500),
    }).catch(() => {});
    console.error(`[hydrogen-qc] job ${job.autoJobId} failed: ${msg}`);
    return true;
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    console.log(
      'Usage: npx tsx scripts/template-qc-hydrogen-worker.ts [--env <path>] [--origin https://admin.twings.app] [--model gemini-4-hydrogen-high] [--once | --loop --interval 60] [--dry-run]',
    );
    return;
  }

  const envFile = argValue('env');
  if (envFile) loadEnvFile(envFile);

  const origin = argValue('origin') || process.env.TEMPLATE_QC_WORKER_ORIGIN || DEFAULT_ORIGIN;
  const model = argValue('model') || process.env.TEMPLATE_QC_HYDROGEN_MODEL || DEFAULT_MODEL;
  const loop = process.argv.includes('--loop');
  const dryRun = process.argv.includes('--dry-run');
  const intervalSec = Math.max(10, Number(argValue('interval') || '60') || 60);
  const token = resolveBearerToken();

  if (!loop) {
    const ran = await runSingleCycle({ origin, token, model, dryRun });
    if (!ran) {
      console.log(JSON.stringify({ ok: true, idle: true }));
    }
    return;
  }

  console.log(`[hydrogen-qc] starting loop (${origin}, model=${model}, interval=${intervalSec}s)`);
  while (true) {
    try {
      const processed = await runSingleCycle({ origin, token, model, dryRun });
      if (processed) continue;
    } catch (error) {
      console.error(`[hydrogen-qc] cycle error: ${error instanceof Error ? error.message : String(error)}`);
    }
    await sleep(intervalSec * 1000);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
