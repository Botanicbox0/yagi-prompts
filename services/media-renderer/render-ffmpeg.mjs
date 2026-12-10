import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Pure FFmpeg filtergraph builders & executors for TWINGS template post-processing and
 * Brand Studio 1080p server motion rendering.
 *
 * Calibrated directly to `D:\dev\Video-Creator\docs\TWINGS-SOTA-BRIDGE.md` §2-1:
 *  - 9:16 1080x1920 safe zone: `x in [130, 950]`, `y in [250, 1440]`
 *  - Pure OLED `#000000` letterbox pad (zero `#0B0C0E` lift)
 *  - No alpha-stroked variable fonts (`strokeText` forbidden)
 *  - 2-tier loudness: `-9 LUFS` (`reels_music_9lufs`) & `-14 LUFS` (`dialogue_14lufs`), AAC 256k 48kHz
 */

export const FFMPEG_BIN = process.env.FFMPEG_BIN || 'ffmpeg';
export const FFPROBE_BIN = process.env.FFPROBE_BIN || 'ffprobe';

const ASPECT_DIMENSIONS_1080 = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '4:3': { width: 1440, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
};

const ASPECT_DIMENSIONS_720 = {
  '9:16': { width: 720, height: 1280 },
  '16:9': { width: 1280, height: 720 },
  '4:5': { width: 720, height: 900 },
  '4:3': { width: 960, height: 720 },
  '1:1': { width: 720, height: 720 },
};

export function targetDimensionsForAspect(aspect = '9:16', outputResolution = '1080p') {
  const table = outputResolution === '720p' ? ASPECT_DIMENSIONS_720 : ASPECT_DIMENSIONS_1080;
  return table[aspect] ?? table['9:16'];
}

export function computeSafeZone(width, height) {
  const w = Math.max(120, Math.round(width));
  const h = Math.max(120, Math.round(height));
  if (h > w) {
    const left = Math.round((130 / 1080) * w);
    const right = Math.round((950 / 1080) * w);
    const top = Math.round((250 / 1920) * h);
    const bottom = Math.round((1440 / 1920) * h);
    return { left, right, top, bottom, safeWidth: right - left, safeHeight: bottom - top };
  }
  const mx = Math.round(w * 0.06);
  const mt = Math.round(h * 0.08);
  const mb = Math.round(h * 0.1);
  return { left: mx, right: w - mx, top: mt, bottom: h - mb, safeWidth: w - mx * 2, safeHeight: h - mt - mb };
}

export async function probeMediaInfo(filePath) {
  try {
    const { stdout } = await execFileAsync(
      FFPROBE_BIN,
      ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath],
      { timeout: 15_000, maxBuffer: 2 * 1024 * 1024 },
    );
    const data = JSON.parse(stdout || '{}');
    const streams = Array.isArray(data.streams) ? data.streams : [];
    const video = streams.find((s) => s.codec_type === 'video');
    const audio = streams.find((s) => s.codec_type === 'audio');
    const duration = Number(video?.duration ?? data.format?.duration ?? 5);
    return {
      width: Number(video?.width ?? 1080),
      height: Number(video?.height ?? 1920),
      durationSec: Number.isFinite(duration) && duration > 0 ? duration : 5,
      hasAudio: Boolean(audio),
    };
  } catch {
    return { width: 1080, height: 1920, durationSec: 5, hasAudio: false };
  }
}

function escapeFilterValue(value) {
  return String(value)
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

function logoOverlayCoords(logo, width, height) {
  const safe = computeSafeZone(width, height);
  const padY = Math.round(height * 0.025);
  switch (logo.position) {
    case 'top_left':
      return { x: `${safe.left}`, y: `${safe.top}` };
    case 'top_right':
      return { x: `${safe.right}-overlay_w`, y: `${safe.top}` };
    case 'bottom_left':
      return { x: `${safe.left}`, y: `${safe.bottom}-overlay_h-${padY}` };
    case 'bottom_right':
      return { x: `${safe.right}-overlay_w`, y: `${safe.bottom}-overlay_h-${padY}` };
    case 'center':
      return { x: `(W-overlay_w)/2`, y: `(H-overlay_h)/2` };
    case 'bottom_center':
    default:
      return { x: `(W-overlay_w)/2`, y: `${safe.bottom}-overlay_h-${padY}` };
  }
}

function subtitleDrawtextExpr(item, textFilePath, width, height) {
  const safe = computeSafeZone(width, height);
  const scaleFactor = Math.max(0.5, Math.min(1.5, Math.min(width, height) / 1080));
  const sizeBase =
    item.style === 'kinetic_bold'
      ? 54
      : item.style === 'editorial_serif'
        ? 44
        : item.style === 'pill_caption'
          ? 40
          : 44;
  const fontsize = Math.round(sizeBase * scaleFactor);
  const posY =
    item.position === 'safe_top'
      ? `${safe.top + Math.round(fontsize * 0.6)}`
      : item.position === 'center'
        ? `(h-text_h)/2`
        : `${safe.bottom - Math.round(fontsize * 2.2)}`;

  const fontFile = process.env.TWINGS_FONT_PATH?.trim();
  const parts = [
    ...(fontFile ? [`fontfile='${escapeFilterValue(fontFile)}'`] : []),
    `textfile='${escapeFilterValue(textFilePath)}'`,
    `fontsize=${fontsize}`,
    `fontcolor=white`,
    `x=(w-text_w)/2`,
    `y=${posY}`,
    `enable='between(t,${item.startSec.toFixed(2)},${item.endSec.toFixed(2)})'`,
  ];

  if (item.style === 'pill_caption') {
    parts.push(`box=1`, `boxcolor=black@0.72`, `boxborderw=18`);
  } else {
    parts.push(`shadowcolor=black@0.78`, `shadowx=0`, `shadowy=3`);
  }

  return `drawtext=${parts.join(':')}`;
}

export function buildLoudnessFilter(audioLoudness) {
  if (audioLoudness === 'reels_music_9lufs') {
    return 'loudnorm=I=-9.0:TP=-0.8:LRA=7';
  }
  if (audioLoudness === 'dialogue_14lufs') {
    return 'loudnorm=I=-14.0:TP=-1.0:LRA=7';
  }
  return null;
}

/**
 * Builds deterministic argv for `ffmpeg` post-processing without shell interpolation.
 */
export function buildPostProcessFfmpegArgs(options) {
  const {
    sourcePath,
    logoPath,
    audioPath = null,
    motionOverlayPath,
    motionOverlayFramesPattern = null,
    motionOverlayFps = 30,
    outputPath,
    spec,
    width,
    height,
    durationSec,
    hasAudio,
    subtitleFiles = [],
  } = options;

  const args = ['-y', '-i', sourcePath];
  let nextIdx = 1;
  let logoIdx = null;
  let motionIdx = null;
  let audioIdx = null;

  if (spec.logo && logoPath) {
    logoIdx = nextIdx++;
    args.push('-loop', '1', '-t', String(durationSec), '-i', logoPath);
  }
  if (motionOverlayFramesPattern) {
    motionIdx = nextIdx++;
    args.push('-framerate', String(motionOverlayFps === 24 ? 24 : 30), '-i', motionOverlayFramesPattern);
  } else if (motionOverlayPath) {
    motionIdx = nextIdx++;
    args.push('-i', motionOverlayPath);
  }
  if (spec.audio && audioPath) {
    audioIdx = nextIdx++;
    const startSec = Number.isFinite(Number(spec.audio.startSec)) && Number(spec.audio.startSec) > 0
      ? Number(spec.audio.startSec)
      : 0;
    if (startSec > 0) {
      args.push('-ss', String(startSec));
    }
    args.push('-stream_loop', '-1', '-t', String(durationSec), '-i', audioPath);
  }

  const filterChains = [];
  let currentVideo = '0:v';

  // Ensure even dimensions & pure OLED #000000 pad if requested
  if (spec.letterboxBlack !== false) {
    filterChains.push(
      `[${currentVideo}]scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#000000,setsar=1[v_base]`,
    );
    currentVideo = 'v_base';
  }

  if (motionIdx !== null) {
    const overlayExpr = motionOverlayFramesPattern
      ? 'overlay=0:0:eof_action=pass'
      : 'overlay=0:0:shortest=1';
    filterChains.push(`[${currentVideo}][${motionIdx}:v]${overlayExpr}[v_motion]`);
    currentVideo = 'v_motion';
  }

  if (logoIdx !== null && spec.logo) {
    const targetLogoW = Math.max(24, Math.round((width * (spec.logo.widthPct ?? 18)) / 100));
    const opacity = Math.max(0.1, Math.min(1, spec.logo.opacity ?? 0.92));
    let startT = 0;
    let endT = durationSec;
    if (spec.logo.timing === 'ending') {
      const endingDur = Math.min(durationSec, Math.max(0.5, spec.logo.endingSeconds ?? 2.5));
      startT = Math.max(0, durationSec - endingDur);
      endT = durationSec;
    } else if (spec.logo.timing === 'custom') {
      startT = Math.max(0, spec.logo.startSec ?? 0);
      endT = spec.logo.endSec !== undefined ? Math.min(durationSec, spec.logo.endSec) : durationSec;
    }
    const fadeIn = Math.max(0, Math.min(2, spec.logo.fadeInSec ?? 0.35));
    const logoPipe = [
      `[${logoIdx}:v]format=rgba`,
      `scale=${targetLogoW}:-1:flags=lanczos`,
      `colorchannelmixer=aa=${opacity.toFixed(2)}`,
      ...(fadeIn > 0 ? [`fade=t=in:st=${startT.toFixed(2)}:d=${fadeIn.toFixed(2)}:alpha=1`] : []),
    ].join(',');
    filterChains.push(`${logoPipe}[v_logo]`);
    const { x, y } = logoOverlayCoords(spec.logo, width, height);
    filterChains.push(
      `[${currentVideo}][v_logo]overlay=x=${x}:y=${y}:enable='between(t,${startT.toFixed(2)},${endT.toFixed(2)})'[v_logoed]`,
    );
    currentVideo = 'v_logoed';
  }

  if (subtitleFiles.length > 0) {
    const drawFilters = subtitleFiles.map(({ item, filePath }) =>
      subtitleDrawtextExpr(item, filePath, width, height),
    );
    filterChains.push(`[${currentVideo}]${drawFilters.join(',')}[v_sub]`);
    currentVideo = 'v_sub';
  }

  let audioMap = null;
  const loud = buildLoudnessFilter(spec.audioLoudness);
  if (audioIdx !== null && spec.audio) {
    const bgmVol = Math.max(0.05, Math.min(1.5, Number(spec.audio.volume ?? 1)));
    const fadeOut = Math.max(0, Math.min(5, Number(spec.audio.fadeOutSec ?? 0)));
    const bgmFilters = [`[${audioIdx}:a]aresample=48000`, `volume=${bgmVol.toFixed(2)}`];
    if (fadeOut > 0 && durationSec > fadeOut) {
      bgmFilters.push(`afade=t=out:st=${(durationSec - fadeOut).toFixed(2)}:d=${fadeOut.toFixed(2)}`);
    }
    filterChains.push(`${bgmFilters.join(',')}[a_ext]`);

    let mixedLabel = 'a_ext';
    if (spec.audio.mode === 'mix' && hasAudio) {
      const origVol = Math.max(0, Math.min(1, Number(spec.audio.originalVolume ?? 0.25)));
      filterChains.push(`[0:a]aresample=48000,volume=${origVol.toFixed(2)}[a_orig]`);
      filterChains.push(`[a_orig][a_ext]amix=inputs=2:duration=first:dropout_transition=2[a_mix]`);
      mixedLabel = 'a_mix';
    }
    if (loud) {
      filterChains.push(`[${mixedLabel}]${loud}[a_out]`);
      audioMap = '[a_out]';
    } else {
      audioMap = `[${mixedLabel}]`;
    }
  } else if (hasAudio && loud) {
    filterChains.push(`[0:a]${loud}[a_out]`);
    audioMap = '[a_out]';
  } else if (hasAudio) {
    audioMap = '0:a';
  }

  const hasVideoFilter = currentVideo !== '0:v';
  if (filterChains.length > 0) {
    args.push('-filter_complex', filterChains.join(';'));
    args.push('-map', hasVideoFilter ? `[${currentVideo}]` : '0:v');
  } else {
    args.push('-map', '0:v');
  }

  if (audioMap) {
    args.push('-map', audioMap, '-c:a', 'aac', '-b:a', '256k', '-ar', '48000');
  }

  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    ...(audioIdx !== null ? ['-t', durationSec.toFixed(3)] : []),
    outputPath,
  );
  return args;
}

/**
 * Builds FFmpeg argv to stitch Brand Studio timeline clips + overlays + captions + BGM on pure OLED `#000000`.
 */
export function buildMotionTimelineFfmpegArgs(options) {
  const {
    clipEntries,
    overlayEntries = [],
    bgmPath = null,
    bgmVolume = 0.35,
    bgmStartSec = 0,
    motionOverlayPath = null,
    motionOverlayFramesPattern = null,
    motionOverlayFps = 30,
    durationSec: durationSecOverride = null,
    subtitleFiles = [],
    aspect = '9:16',
    outputResolution = '1080p',
    fps = 30,
    letterboxBlack = true,
    audioLoudness = 'reels_music_9lufs',
    outputPath,
  } = options;

  const { width, height } = targetDimensionsForAspect(aspect, outputResolution);
  const args = ['-y'];
  let idx = 0;
  for (const clip of clipEntries) {
    args.push(
      '-ss',
      String(Math.max(0, clip.trimStartSec)),
      '-t',
      String(Math.max(0.1, clip.trimEndSec - clip.trimStartSec)),
      '-i',
      clip.path,
    );
    clip.inputIdx = idx++;
  }

  const totalSec =
    clipEntries.length > 0
      ? Math.max(0.5, clipEntries.reduce((sum, c) => sum + Math.max(0.1, c.trimEndSec - c.trimStartSec), 0))
      : Math.max(0.5, Number(durationSecOverride ?? 5));

  for (const ov of overlayEntries) {
    if (ov.mediaKind === 'image') {
      args.push('-loop', '1', '-t', String(totalSec), '-i', ov.path);
    } else {
      args.push('-i', ov.path);
    }
    ov.inputIdx = idx++;
  }

  let motionIdx = null;
  if (motionOverlayFramesPattern) {
    args.push('-framerate', String(motionOverlayFps === 24 ? 24 : 30), '-i', motionOverlayFramesPattern);
    motionIdx = idx++;
  } else if (motionOverlayPath) {
    args.push('-i', motionOverlayPath);
    motionIdx = idx++;
  }

  let bgmIdx = null;
  if (bgmPath) {
    const startSec = Number.isFinite(Number(bgmStartSec)) && Number(bgmStartSec) > 0 ? Number(bgmStartSec) : 0;
    if (startSec > 0) {
      args.push('-ss', String(startSec));
    }
    args.push('-stream_loop', '-1', '-t', String(totalSec), '-i', bgmPath);
    bgmIdx = idx++;
  }

  const chains = [];
  const bgColor = letterboxBlack !== false ? '#000000' : '#0B0C0E';
  const vLabels = [];
  const aLabels = [];
  const hasAudibleClip = clipEntries.some((clip) => clip.hasAudio && !clip.muted && clip.volume > 0);
  const buildClipAudio = hasAudibleClip || bgmIdx === null;
  const applyFoleySeamFades = bgmIdx === null && clipEntries.length > 1;

  if (clipEntries.length === 0) {
    chains.push(`color=c=${bgColor}:s=${width}x${height}:r=${fps}:d=${totalSec.toFixed(3)},setsar=1[v_concat]`);
    if (buildClipAudio) {
      chains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${totalSec.toFixed(3)}[a_clips]`);
    }
  } else {
    for (let i = 0; i < clipEntries.length; i += 1) {
      const clip = clipEntries[i];
      const vl = `vc${i}`;
      chains.push(
        `[${clip.inputIdx}:v]fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bgColor},setsar=1[${vl}]`,
      );
      vLabels.push(`[${vl}]`);
      if (buildClipAudio) {
        const dur = Math.max(0.1, clip.trimEndSec - clip.trimStartSec);
        if (clip.hasAudio && !clip.muted && clip.volume > 0) {
          const al = `ac${i}`;
          if (applyFoleySeamFades) {
            const fadeSec = Math.min(0.025, Math.max(0.005, dur / 4));
            const fadeOutStart = Math.max(0, dur - fadeSec);
            chains.push(
              `[${clip.inputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,highpass=f=35,volume=${clip.volume.toFixed(2)},apad,atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fadeSec.toFixed(3)}:curve=hsin,afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeSec.toFixed(3)}:curve=hsin[${al}]`,
            );
          } else {
            chains.push(`[${clip.inputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${clip.volume.toFixed(2)},apad,atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS[${al}]`);
          }
          aLabels.push(`[${al}]`);
        } else {
          const al = `as${i}`;
          chains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS[${al}]`);
          aLabels.push(`[${al}]`);
        }
      }
    }

    chains.push(`${vLabels.join('')}concat=n=${clipEntries.length}:v=1:a=0[v_concat]`);
    if (buildClipAudio) {
      chains.push(`${aLabels.join('')}concat=n=${clipEntries.length}:v=0:a=1[a_clips]`);
    }
  }
  let currentV = 'v_concat';

  if (overlayEntries.length > 0) {
    for (let i = 0; i < overlayEntries.length; i += 1) {
      const ov = overlayEntries[i];
      const ovW = Math.max(24, Math.round(width * (ov.scale ?? 0.45)));
      const op = Math.max(0.05, Math.min(1, ov.opacity ?? 1));
      const xExpr = Math.round(width * (ov.x ?? 0.5));
      const yExpr = Math.round(height * (ov.y ?? 0.5));
      chains.push(`[${ov.inputIdx}:v]format=rgba,scale=${ovW}:-1:flags=lanczos,colorchannelmixer=aa=${op.toFixed(2)}[ov_${i}]`);
      chains.push(
        `[${currentV}][ov_${i}]overlay=x=${xExpr}-overlay_w/2:y=${yExpr}-overlay_h/2:enable='between(t,${ov.startSec.toFixed(2)},${ov.endSec.toFixed(2)})'[v_ov_${i}]`,
      );
      currentV = `v_ov_${i}`;
    }
  }

  if (motionIdx !== null) {
    const overlayExpr = motionOverlayFramesPattern
      ? 'overlay=0:0:eof_action=pass'
      : 'overlay=0:0:shortest=1';
    chains.push(`[${currentV}][${motionIdx}:v]${overlayExpr}[v_motion]`);
    currentV = 'v_motion';
  }

  if (subtitleFiles.length > 0) {
    const draws = subtitleFiles.map(({ item, filePath }) => {
      const style = item.size === 'lg' ? 'kinetic_bold' : 'clean_sans';
      const position = item.position === 'top' ? 'safe_top' : item.position === 'center' ? 'center' : 'safe_bottom';
      return subtitleDrawtextExpr({ ...item, style, position }, filePath, width, height);
    });
    chains.push(`[${currentV}]${draws.join(',')}[v_sub]`);
    currentV = 'v_sub';
  }

  let currentA = 'a_clips';
  if (bgmIdx !== null) {
    chains.push(`[${bgmIdx}:a]aresample=48000,volume=${Math.max(0, Math.min(1, bgmVolume)).toFixed(2)}[a_bgm]`);
    if (buildClipAudio) {
      chains.push(`[${currentA}][a_bgm]amix=inputs=2:duration=first:dropout_transition=2[a_mix]`);
      currentA = 'a_mix';
    } else {
      currentA = 'a_bgm';
    }
  }
  const hasRealAudio = bgmIdx !== null || hasAudibleClip;
  const loud = hasRealAudio ? buildLoudnessFilter(audioLoudness) : null;
  if (loud) {
    chains.push(`[${currentA}]${loud}[a_out]`);
    currentA = 'a_out';
  }

  args.push(
    '-filter_complex',
    chains.join(';'),
    '-map',
    `[${currentV}]`,
    '-map',
    `[${currentA}]`,
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '256k',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    '-t',
    totalSec.toFixed(3),
    outputPath,
  );

  return args;
}

export async function writeSubtitleTempFiles(workDir, subtitles) {
  const out = [];
  for (let i = 0; i < (subtitles ?? []).length; i += 1) {
    const item = subtitles[i];
    const text = String(item.text ?? '').trim();
    if (!text) continue;
    const filePath = join(workDir, `sub_${i}.txt`);
    await writeFile(filePath, text, 'utf8');
    out.push({ item, filePath });
  }
  return out;
}

export async function runFfmpeg(args, timeoutMs = 150_000) {
  await execFileAsync(FFMPEG_BIN, args, {
    timeout: timeoutMs,
    maxBuffer: 10 * 1024 * 1024,
  });
}
