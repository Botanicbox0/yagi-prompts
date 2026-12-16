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
    voiceOverlayEntries = [],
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
  const voiceOverlayInputs = [];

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
  for (const vo of voiceOverlayEntries) {
    if (!vo || !vo.path) continue;
    const inputIdx = nextIdx++;
    args.push('-i', vo.path);
    voiceOverlayInputs.push({ ...vo, inputIdx });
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

  let baseAudioRef = hasAudio ? '0:a' : null;
  if (voiceOverlayInputs.length > 0) {
    const baseFilters = hasAudio
      ? ['[0:a]aresample=48000']
      : [`anullsrc=r=48000:cl=stereo,atrim=0:${Math.max(0.5, Number(durationSec) || 5).toFixed(3)}`];
    if (hasAudio) {
      for (const vo of voiceOverlayInputs) {
        if (vo.replaceWithRoomBed === false) continue;
        const s = Math.max(0, Number(vo.startSec ?? 0));
        const e = Math.max(s + 0.1, Number(vo.endSec ?? s + 1));
        const fade = Math.min(0.03, (e - s) / 4);
        const sIn = (s + fade).toFixed(3);
        const eOut = (e - fade).toFixed(3);
        const sStr = s.toFixed(3);
        const eStr = e.toFixed(3);
        const fStr = fade.toFixed(3);
        // 30ms smooth crossfade attenuation down to quiet apartment room-tone floor (-28dB = 0.04)
        baseFilters.push(
          `volume='if(between(t\\,${sStr}\\,${eStr})\\,if(lt(t\\,${sIn})\\,1-0.96*(t-${sStr})/${fStr}\\,if(gt(t\\,${eOut})\\,1-0.96*(${eStr}-t)/${fStr}\\,0.04))\\,1)':eval=frame`,
        );
      }
    }
    filterChains.push(`${baseFilters.join(',')}[a_vo_base]`);

    const mixInputs = ['[a_vo_base]'];
    voiceOverlayInputs.forEach((vo, idx) => {
      const s = Math.max(0, Number(vo.startSec ?? 0));
      const e = Math.max(s + 0.2, Number(vo.endSec ?? s + 1.5));
      const maxSpeech = Math.max(0.45, e - s - 0.12);
      const stemFilters = [
        `[${vo.inputIdx}:a]aresample=48000`,
        'silenceremove=start_periods=1:start_silence=0.02:start_threshold=-34dB:stop_periods=-1:stop_duration=0.07:stop_threshold=-34dB',
      ];
      if (vo.eqPreset !== 'flat') {
        stemFilters.push(
          'highpass=f=90',
          'lowpass=f=9800',
          'equalizer=f=4200:t=q:w=1.2:g=-2.5',
          'equalizer=f=240:t=q:w=1.0:g=1.5',
        );
      }
      if (Number.isFinite(Number(vo.durationSec)) && Number(vo.durationSec) > maxSpeech) {
        const tempo = Math.min(1.52, Math.max(1.02, Number(vo.durationSec) / maxSpeech));
        stemFilters.push(`atempo=${tempo.toFixed(4)}`);
      }
      const delayMs = Math.max(0, Math.round((s + 0.035) * 1000));
      stemFilters.push('afade=t=in:st=0:d=0.012', `adelay=${delayMs}|${delayMs}`);
      const label = `a_vo_${idx}`;
      filterChains.push(`${stemFilters.join(',')}[${label}]`);
      mixInputs.push(`[${label}]`);
    });

    filterChains.push(
      `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0[a_vo_mix]`,
    );
    baseAudioRef = 'a_vo_mix';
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
    if (spec.audio.mode === 'mix' && baseAudioRef) {
      const origVol = Math.max(0, Math.min(1, Number(spec.audio.originalVolume ?? 0.25)));
      filterChains.push(`[${baseAudioRef}]aresample=48000,volume=${origVol.toFixed(2)}[a_orig]`);
      filterChains.push(`[a_orig][a_ext]amix=inputs=2:duration=first:dropout_transition=2[a_mix]`);
      mixedLabel = 'a_mix';
    }
    if (loud) {
      filterChains.push(`[${mixedLabel}]${loud}[a_out]`);
      audioMap = '[a_out]';
    } else {
      audioMap = `[${mixedLabel}]`;
    }
  } else if (baseAudioRef && loud) {
    filterChains.push(`[${baseAudioRef}]${loud}[a_out]`);
    audioMap = '[a_out]';
  } else if (baseAudioRef) {
    audioMap = baseAudioRef === '0:a' ? '0:a' : `[${baseAudioRef}]`;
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

/**
 * Detects interior shot cut timestamps (seconds) via FFmpeg `scene` filter + `showinfo`.
 */
export async function detectVideoCuts(filePath, options = {}) {
  const threshold = Number.isFinite(Number(options.threshold)) ? Number(options.threshold) : 0.32;
  const minGapSec = Number.isFinite(Number(options.minGapSec)) ? Number(options.minGapSec) : 0.5;
  try {
    const { stderr } = await execFileAsync(
      FFMPEG_BIN,
      ['-hide_banner', '-i', filePath, '-vf', `select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-'],
      { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 },
    );
    const cuts = [];
    let last = -1e9;
    for (const line of String(stderr || '').split(/\r?\n/)) {
      const m = /pts_time:([0-9]+(?:\.[0-9]+)?)/.exec(line);
      if (!m) continue;
      const t = Number(m[1]);
      if (!Number.isFinite(t) || t < 0.25) continue;
      if (t - last >= minGapSec) {
        cuts.push(Math.round(t * 1000) / 1000);
        last = t;
      }
    }
    return cuts;
  } catch {
    return [];
  }
}

/**
 * Computes monotonic per-shot `setpts` retime segments so generated cuts align to the source
 * video's exact cut timestamps (correcting typical -5f..-11f Seedance drift cleanly).
 */
export function planPerShotRetimeSegments(input) {
  const minScale = Number.isFinite(Number(input.minScale)) ? Number(input.minScale) : 0.75;
  const maxScale = Number.isFinite(Number(input.maxScale)) ? Number(input.maxScale) : 1.35;
  const tol = Number.isFinite(Number(input.matchToleranceSec)) ? Number(input.matchToleranceSec) : 0.65;
  const safeGenDur = Math.max(0.2, Number(input.generatedDurationSec) || 5);
  const safeSrcDur =
    Number.isFinite(Number(input.sourceDurationSec)) && Number(input.sourceDurationSec) > 0.2
      ? Number(input.sourceDurationSec)
      : safeGenDur;
  const clampScale = (s) => Math.max(minScale, Math.min(maxScale, s));

  const sCuts = (Array.isArray(input.sourceCuts) ? input.sourceCuts : [])
    .map(Number)
    .filter((t) => Number.isFinite(t) && t > 0.25 && t < safeSrcDur - 0.25)
    .sort((a, b) => a - b);
  const gCuts = (Array.isArray(input.generatedCuts) ? input.generatedCuts : [])
    .map(Number)
    .filter((t) => Number.isFinite(t) && t > 0.25 && t < safeGenDur - 0.25)
    .sort((a, b) => a - b);

  const matchedSrc = [];
  const matchedGen = [];
  let prevG = 0.2;
  let prevS = 0.2;

  for (const sCut of sCuts) {
    if (sCut <= prevS + 0.15) continue;
    let bestG = null;
    let bestDiff = Infinity;
    for (const gCut of gCuts) {
      if (gCut <= prevG + 0.15) continue;
      const diff = Math.abs(gCut - sCut);
      if (diff <= tol && diff < bestDiff) {
        bestDiff = diff;
        bestG = gCut;
      }
    }
    if (bestG !== null) {
      matchedSrc.push(sCut);
      matchedGen.push(bestG);
      prevS = sCut;
      prevG = bestG;
    }
  }

  const srcBounds = [0, ...matchedSrc, safeSrcDur];
  const genBounds = [0, ...matchedGen, safeGenDur];
  const segments = [];

  for (let i = 0; i < srcBounds.length - 1; i += 1) {
    const genStart = Math.round(genBounds[i] * 1000) / 1000;
    const genEnd = Math.round(genBounds[i + 1] * 1000) / 1000;
    const genDur = Math.max(0.05, genEnd - genStart);
    const rawTarget = Math.max(0.05, srcBounds[i + 1] - srcBounds[i]);
    const ratio = rawTarget / genDur;
    const snapped = segments.length === 0 && srcBounds.length === 2 && Math.abs(ratio - 1) < 0.006 ? 1 : ratio;
    const ptsScale = Math.round(clampScale(snapped) * 10000) / 10000;
    segments.push({
      genStart,
      genEnd,
      targetDuration: Math.round(genDur * ptsScale * 1000) / 1000,
      ptsScale,
    });
  }

  return segments;
}

/**
 * Builds FFmpeg argv for TWINGS-Remix per-shot time alignment + 48kHz stereo AAC 256k mastering.
 */
export function buildRemixMasterFfmpegArgs(options) {
  const {
    generatedPath,
    sourcePath = null,
    vocalsPath = null,
    noVocalsPath = null,
    segments = [],
    outputPath,
    targetDurationSec,
    audioMode = 'native',
    loudness = 'dialogue_14lufs',
    generatedHasAudio = false,
    sourceHasAudio = false,
    fps = 24,
  } = options;

  const args = ['-y', '-i', generatedPath];
  let nextIdx = 1;
  let sourceIdx = null;
  let vocalsIdx = null;
  let noVocalsIdx = null;

  const hasSeparatedStems = Boolean(vocalsPath && noVocalsPath && audioMode !== 'silent');
  if (hasSeparatedStems) {
    vocalsIdx = nextIdx++;
    noVocalsIdx = nextIdx++;
    args.push('-i', vocalsPath, '-i', noVocalsPath);
  } else if (audioMode === 'native' && sourcePath && sourceHasAudio) {
    sourceIdx = nextIdx++;
    args.push('-i', sourcePath);
  }

  const safeDur = Math.max(0.2, Number(targetDurationSec) || 5);
  const segs =
    Array.isArray(segments) && segments.length > 0
      ? segments
      : [{ genStart: 0, genEnd: safeDur, targetDuration: safeDur, ptsScale: 1 }];
  const identitySingle = segs.length === 1 && Math.abs((segs[0].ptsScale ?? 1) - 1) < 0.005;

  const chains = [];
  if (!identitySingle) {
    const vLabels = [];
    for (let i = 0; i < segs.length; i += 1) {
      const seg = segs[i];
      chains.push(
        `[0:v]trim=start=${seg.genStart.toFixed(4)}:end=${seg.genEnd.toFixed(4)},setpts=(PTS-STARTPTS)*${seg.ptsScale.toFixed(6)}[vs_${i}]`,
      );
      vLabels.push(`[vs_${i}]`);
    }
    chains.push(`${vLabels.join('')}concat=n=${segs.length}:v=1:a=0,fps=${fps},format=yuv420p[v_out]`);
  }

  let hasAudioMap = false;
  if (audioMode !== 'silent') {
    let rawAudioLabel = null;
    if (hasSeparatedStems && vocalsIdx !== null && noVocalsIdx !== null) {
      if (audioMode === 'ambient') {
        if (generatedHasAudio) {
          chains.push(`[0:a]aresample=48000,aformat=channel_layouts=stereo[a_gen]`);
          chains.push(`[${noVocalsIdx}:a]aresample=48000,aformat=channel_layouts=stereo[a_bg]`);
          chains.push(`[a_gen][a_bg]amix=inputs=2:duration=first:normalize=0[a_raw]`);
          rawAudioLabel = 'a_raw';
        } else {
          chains.push(`[${noVocalsIdx}:a]aresample=48000,aformat=channel_layouts=stereo[a_raw]`);
          rawAudioLabel = 'a_raw';
        }
      } else {
        chains.push(`[${vocalsIdx}:a]aresample=48000,aformat=channel_layouts=stereo[a_vox]`);
        chains.push(`[${noVocalsIdx}:a]aresample=48000,aformat=channel_layouts=stereo[a_bg]`);
        chains.push(`[a_vox][a_bg]amix=inputs=2:duration=first:normalize=0[a_raw]`);
        rawAudioLabel = 'a_raw';
      }
    } else if (audioMode === 'native' && sourceIdx !== null && sourceHasAudio) {
      chains.push(`[${sourceIdx}:a]aresample=48000,aformat=channel_layouts=stereo[a_raw]`);
      rawAudioLabel = 'a_raw';
    } else if (generatedHasAudio) {
      chains.push(`[0:a]aresample=48000,aformat=channel_layouts=stereo[a_raw]`);
      rawAudioLabel = 'a_raw';
    }

    if (rawAudioLabel) {
      const loud = buildLoudnessFilter(loudness);
      if (loud) {
        chains.push(`[${rawAudioLabel}]${loud},apad,atrim=0:${safeDur.toFixed(3)}[a_out]`);
      } else {
        chains.push(`[${rawAudioLabel}]apad,atrim=0:${safeDur.toFixed(3)}[a_out]`);
      }
      hasAudioMap = true;
    }
  }

  if (chains.length > 0) {
    args.push('-filter_complex', chains.join(';'));
  }

  if (identitySingle) {
    args.push('-map', '0:v:0', '-c:v', 'copy');
  } else {
    args.push('-map', '[v_out]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p');
  }

  if (hasAudioMap) {
    args.push('-map', '[a_out]', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2');
  } else {
    args.push('-an');
  }

  args.push('-movflags', '+faststart', '-t', safeDur.toFixed(3), outputPath);
  return args;
}
