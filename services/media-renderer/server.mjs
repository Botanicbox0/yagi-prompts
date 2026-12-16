import { randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildMotionTimelineFfmpegArgs,
  buildPostProcessFfmpegArgs,
  buildRemixMasterFfmpegArgs,
  detectVideoCuts,
  planPerShotRetimeSegments,
  probeMediaInfo,
  runFfmpeg,
  targetDimensionsForAspect,
  writeSubtitleTempFiles,
} from './render-ffmpeg.mjs';
import {
  MOTION_PRESET_IDS,
  buildMotionPresetDocument,
  renderAnimatedMotionFrames,
  renderHtmlOverlayPng,
} from './render-motion.mjs';

const PORT = Number(process.env.PORT || 8080);
const SECRET = (process.env.MEDIA_RENDERER_SECRET || '').trim();
const MAX_BODY_BYTES = 1_048_576;
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;

let inFlight = 0;
let shuttingDown = false;

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function authorized(req) {
  if (!SECRET || SECRET.length < 16) return false;
  const auth = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!match) return false;
  const a = Buffer.from(match[1].trim(), 'utf8');
  const b = Buffer.from(SECRET, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw new Error('payload_too_large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function downloadToFile(url, destPath) {
  if (!/^https?:\/\//i.test(String(url || ''))) {
    throw new Error('invalid_media_url');
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  if (!response.ok) {
    throw new Error(`download_failed_${response.status}`);
  }
  const declared = Number(response.headers.get('content-length') || '0');
  if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('download_too_large');
  }
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('empty_download');
  }
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_DOWNLOAD_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new Error('download_too_large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) throw new Error('empty_download');
  await writeFile(destPath, Buffer.concat(chunks, total));
}

async function handlePostProcess(body, workDir) {
  const start = Date.now();
  const sourcePath = join(workDir, 'source.mp4');
  await downloadToFile(body.sourceUrl, sourcePath);
  const info = await probeMediaInfo(sourcePath);

  let logoPath = null;
  if (body.spec?.logo && body.logoUrl) {
    logoPath = join(workDir, 'logo.png');
    await downloadToFile(body.logoUrl, logoPath);
  }

  let audioPath = null;
  if (body.spec?.audio && body.audioUrl) {
    audioPath = join(workDir, 'bgm.audio');
    await downloadToFile(body.audioUrl, audioPath);
  }

  const voiceOverlayEntries = [];
  if (Array.isArray(body.voiceOverlayUrls) && body.voiceOverlayUrls.length > 0) {
    const resolved = await Promise.all(
      body.voiceOverlayUrls.map(async (vo, idx) => {
        const stemPath = join(workDir, `vo_${idx}.audio`);
        await downloadToFile(vo.url, stemPath);
        const stemInfo = await probeMediaInfo(stemPath);
        return {
          id: String(vo.id || `vo_${idx + 1}`),
          path: stemPath,
          startSec: Number(vo.startSec ?? 0),
          endSec: Number(vo.endSec ?? 0),
          eqPreset: vo.eqPreset === 'flat' ? 'flat' : 'warm_close_mic',
          replaceWithRoomBed: vo.replaceWithRoomBed !== false,
          durationSec: stemInfo.durationSec,
        };
      }),
    );
    voiceOverlayEntries.push(...resolved);
  }

  let motionOverlayPath = null;
  let rendererUsed = 'cloud_run';
  const useHyperframes =
    body.spec?.renderer === 'hyperframes' ||
    Boolean(body.spec?.motionTemplateHtml && body.spec.motionTemplateHtml.trim());

  if (useHyperframes) {
    try {
      motionOverlayPath = await renderHtmlOverlayPng({
        workDir,
        html: body.spec?.motionTemplateHtml || '',
        width: info.width,
        height: info.height,
        subtitles: body.spec?.subtitles || [],
      });
      rendererUsed = 'hyperframes';
    } catch (err) {
      console.warn('[media-renderer] chromium motion fallback to ffmpeg subtitles:', err?.message || err);
    }
  }

  const subtitleFiles =
    rendererUsed === 'hyperframes'
      ? []
      : await writeSubtitleTempFiles(workDir, body.spec?.subtitles || []);

  const outputPath = join(workDir, 'output.mp4');
  const args = buildPostProcessFfmpegArgs({
    sourcePath,
    logoPath,
    audioPath,
    voiceOverlayEntries,
    motionOverlayPath,
    outputPath,
    spec: body.spec || {},
    width: info.width,
    height: info.height,
    durationSec: info.durationSec,
    hasAudio: info.hasAudio,
    subtitleFiles,
  });

  await runFfmpeg(args);
  const outBytes = await readFile(outputPath);
  return {
    bytes: outBytes,
    durationMs: Date.now() - start,
    rendererUsed,
    width: info.width,
    height: info.height,
  };
}

async function handleMotionRender(body, workDir) {
  const start = Date.now();
  const clips = Array.isArray(body.clips) ? body.clips : [];
  const hasHtml = Boolean(body.htmlComposition && String(body.htmlComposition).trim());
  const hasPreset = Boolean(body.motionPreset && MOTION_PRESET_IDS.includes(body.motionPreset.kind));
  if (clips.length === 0 && !hasHtml && !hasPreset) throw new Error('missing_clips');

  const clipEntries = await Promise.all(
    clips.map(async (clip, i) => {
      const p = join(workDir, `clip_${i}.mp4`);
      await downloadToFile(clip.url, p);
      const probe = await probeMediaInfo(p);
      return {
        path: p,
        trimStartSec: Number(clip.trimStartSec ?? 0),
        trimEndSec: Number(clip.trimEndSec ?? probe.durationSec),
        volume: Number(clip.volume ?? 1),
        muted: Boolean(clip.muted),
        hasAudio: probe.hasAudio,
      };
    }),
  );

  const overlayEntries = [];
  const rawOverlays = Array.isArray(body.overlays) ? body.overlays : [];
  for (let i = 0; i < rawOverlays.length; i += 1) {
    const ov = rawOverlays[i];
    const p = join(workDir, `overlay_${i}.${ov.mediaKind === 'video' ? 'mp4' : 'png'}`);
    await downloadToFile(ov.url, p);
    overlayEntries.push({
      path: p,
      mediaKind: ov.mediaKind === 'video' ? 'video' : 'image',
      startSec: Number(ov.startSec ?? 0),
      endSec: Number(ov.endSec ?? 5),
      x: Number(ov.x ?? 0.5),
      y: Number(ov.y ?? 0.5),
      scale: Number(ov.scale ?? 0.45),
      opacity: Number(ov.opacity ?? 1),
    });
  }

  let bgmPath = null;
  if (body.bgm?.url) {
    bgmPath = join(workDir, 'bgm.audio');
    await downloadToFile(body.bgm.url, bgmPath);
  }

  const aspect = body.aspect || '9:16';
  const outputResolution = body.outputResolution === '720p' ? '720p' : '1080p';
  const fps = body.fps === 24 ? 24 : 30;
  const { width, height } = targetDimensionsForAspect(aspect, outputResolution);
  const clipDuration = clipEntries.reduce((sum, c) => sum + Math.max(0.1, c.trimEndSec - c.trimStartSec), 0);
  const totalSec =
    clipEntries.length > 0
      ? Math.max(1, Math.min(180, clipDuration))
      : Math.max(1, Math.min(60, Number(body.durationSec ?? 15)));

  let motionOverlayPath = null;
  let motionOverlayFramesPattern = null;
  let motionOverlayFps = fps;
  let rendererUsed = 'cloud_run';

  if (hasPreset || (hasHtml && body.animated === true)) {
    const htmlDoc = hasPreset
      ? buildMotionPresetDocument(body.motionPreset, { width, height, durationSec: totalSec, fps })
      : String(body.htmlComposition);
    try {
      const anim = await renderAnimatedMotionFrames({
        workDir,
        html: htmlDoc,
        width,
        height,
        durationSec: totalSec,
        fps,
        workers: Number(body.motionWorkers ?? 4),
      });
      motionOverlayFramesPattern = anim.framesPattern;
      motionOverlayFps = anim.fps;
      rendererUsed = 'hyperframes';
    } catch (err) {
      console.warn('[media-renderer] animated hyperframes fallback to static overlay:', err?.message || err);
      motionOverlayPath = await renderHtmlOverlayPng({
        workDir,
        html: htmlDoc,
        width,
        height,
        subtitles: body.subtitles || [],
      }).catch(() => null);
      if (motionOverlayPath) rendererUsed = 'hyperframes';
    }
  } else if (hasHtml) {
    motionOverlayPath = await renderHtmlOverlayPng({
      workDir,
      html: String(body.htmlComposition),
      width,
      height,
      subtitles: body.subtitles || [],
    });
    rendererUsed = 'hyperframes';
  }

  const subtitleFiles =
    rendererUsed === 'hyperframes'
      ? []
      : await writeSubtitleTempFiles(workDir, body.subtitles || []);

  const outputPath = join(workDir, 'motion-output.mp4');
  const args = buildMotionTimelineFfmpegArgs({
    clipEntries,
    overlayEntries,
    bgmPath,
    bgmVolume: Number(body.bgm?.volume ?? 0.35),
    bgmStartSec: Number(body.bgm?.startSec ?? 0),
    motionOverlayPath,
    motionOverlayFramesPattern,
    motionOverlayFps,
    durationSec: totalSec,
    subtitleFiles,
    aspect,
    outputResolution,
    fps,
    letterboxBlack: body.letterboxBlack !== false,
    audioLoudness: body.audioLoudness || 'reels_music_9lufs',
    outputPath,
  });

  await runFfmpeg(args, 240_000);
  const outBytes = await readFile(outputPath);
  return {
    bytes: outBytes,
    durationMs: Date.now() - start,
    rendererUsed,
    width,
    height,
  };
}

async function handleRemixMaster(body, workDir) {
  const start = Date.now();
  if (!body?.generatedUrl) throw new Error('missing_generated_url');
  const generatedPath = join(workDir, 'generated.mp4');
  await downloadToFile(body.generatedUrl, generatedPath);
  const genInfo = await probeMediaInfo(generatedPath);

  let sourcePath = null;
  let srcInfo = null;
  if (body.sourceUrl) {
    sourcePath = join(workDir, 'source.mp4');
    await downloadToFile(body.sourceUrl, sourcePath);
    srcInfo = await probeMediaInfo(sourcePath);
  }

  let vocalsPath = null;
  let noVocalsPath = null;
  if (body.vocalsUrl && body.noVocalsUrl) {
    vocalsPath = join(workDir, 'vocals.wav');
    noVocalsPath = join(workDir, 'no_vocals.wav');
    await Promise.all([
      downloadToFile(body.vocalsUrl, vocalsPath),
      downloadToFile(body.noVocalsUrl, noVocalsPath),
    ]);
  }

  const providedCuts = Array.isArray(body.cutTimestampsSec)
    ? body.cutTimestampsSec.map(Number).filter((t) => Number.isFinite(t) && t > 0)
    : [];
  const sourceCuts = providedCuts.length > 0 ? providedCuts : sourcePath ? await detectVideoCuts(sourcePath) : [];
  const generatedCuts = await detectVideoCuts(generatedPath);
  const sourceDurationSec = srcInfo?.durationSec ?? genInfo.durationSec;
  const lengthMismatch = Boolean(
    srcInfo &&
      genInfo.durationSec > 0 &&
      Math.abs(srcInfo.durationSec - genInfo.durationSec) / Math.max(0.5, srcInfo.durationSec) > 0.2,
  );

  const segments = lengthMismatch
    ? [{ genStart: 0, genEnd: genInfo.durationSec, targetDuration: genInfo.durationSec, ptsScale: 1 }]
    : planPerShotRetimeSegments({
        sourceCuts,
        generatedCuts,
        sourceDurationSec,
        generatedDurationSec: genInfo.durationSec,
      });
  const targetDurationSec = lengthMismatch
    ? genInfo.durationSec
    : segments.reduce((sum, s) => sum + Math.max(0.05, Number(s.targetDuration) || 0), 0) || genInfo.durationSec;

  const outputPath = join(workDir, 'remix-master.mp4');
  const args = buildRemixMasterFfmpegArgs({
    generatedPath,
    sourcePath,
    vocalsPath: lengthMismatch ? null : vocalsPath,
    noVocalsPath: lengthMismatch ? null : noVocalsPath,
    segments,
    outputPath,
    targetDurationSec,
    audioMode: body.audioMode === 'silent' || body.audioMode === 'ambient' ? body.audioMode : 'native',
    loudness: body.loudness || 'dialogue_14lufs',
    generatedHasAudio: genInfo.hasAudio,
    sourceHasAudio: lengthMismatch ? false : Boolean(srcInfo?.hasAudio),
  });

  await runFfmpeg(args, 140_000);
  const outBytes = await readFile(outputPath);
  return {
    bytes: outBytes,
    durationMs: Date.now() - start,
    rendererUsed: 'cloud_run',
    width: genInfo.width,
    height: genInfo.height,
  };
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (req.method === 'GET' && (urlPath === '/healthz' || urlPath === '/')) {
    return json(res, 200, { ok: true, service: 'twings-media-renderer', inFlight, shuttingDown });
  }

  if (
    req.method !== 'POST' ||
    (urlPath !== '/v1/post-process' && urlPath !== '/v1/motion-render' && urlPath !== '/v1/remix-master')
  ) {
    return json(res, 404, { ok: false, error: 'not_found' });
  }
  if (!authorized(req)) {
    return json(res, 401, { ok: false, error: 'unauthorized' });
  }
  if (shuttingDown) {
    return json(res, 503, { ok: false, error: 'shutting_down' });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return json(res, 400, { ok: false, error: 'invalid_json' });
  }

  const workDir = join(tmpdir(), `twings-render-${randomUUID()}`);
  inFlight += 1;
  try {
    await mkdir(workDir, { recursive: true });
    const result =
      urlPath === '/v1/post-process'
        ? await handlePostProcess(body, workDir)
        : urlPath === '/v1/remix-master'
          ? await handleRemixMaster(body, workDir)
          : await handleMotionRender(body, workDir);

    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Content-Length': String(result.bytes.byteLength),
      'Cache-Control': 'no-store',
      'X-Twings-Duration-Ms': String(result.durationMs),
      'X-Twings-Renderer': result.rendererUsed,
      'X-Twings-Dimensions': `${result.width}x${result.height}`,
    });
    res.end(result.bytes);
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 240) : 'render_failed';
    const status = message.startsWith('missing_') || message.startsWith('invalid_') ? 400 : 500;
    console.error('[media-renderer] error:', message);
    return json(res, status, { ok: false, error: message });
  } finally {
    inFlight -= 1;
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

process.on('SIGTERM', () => {
  shuttingDown = true;
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 25_000).unref();
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`twings-media-renderer listening on :${PORT}`);
});
