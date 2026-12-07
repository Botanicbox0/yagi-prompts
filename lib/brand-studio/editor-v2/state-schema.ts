/**
 * Client-safe persistence schema & sanitizer for Editing Studio v2 document extras
 * stored alongside `ComposerProject` (`ComposerProject.editorV2`).
 *
 * Pure and dependency-free on DOM/storage/DB so both `compose/timeline.ts`,
 * `video-projects/service.ts`, and browser state share exact validation.
 */
import type { CaptionSize } from '@/lib/brand-studio/compose/timeline';
import { normalizeCanvasSpec, type CanvasSpec } from './canvas';
import type {
  CaptionSettings,
  ClipLook,
  GradeDetail,
  LookId,
  Reframe,
  SoundState,
  TitleItem,
} from './model';

const LOOK_IDS = ['brand', 'clear', 'warm', 'film', 'mono'] as const;
const DUCK_LEVELS = ['light', 'medium', 'strong'] as const;
const CAPTION_STYLE_IDS = ['clean', 'box', 'bold', 'brand', 'kinetic'] as const;
const SAFE_AREAS = ['none', 'reels', 'shorts', 'tiktok'] as const;
const CAPTION_OUTPUTS = ['burn', 'file', 'both'] as const;
const TITLE_PRESETS = ['big', 'lower', 'end'] as const;

export interface EditorV2ProjectState {
  version: 2;
  canvas?: CanvasSpec | null;
  looks?: Record<string, ClipLook>;
  brandLook?: GradeDetail | null;
  reframe?: Record<string, Reframe>;
  sound?: SoundState;
  captionSettings?: CaptionSettings;
  titles?: TitleItem[];
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function normalizeGradeDetail(raw: unknown): GradeDetail | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Partial<GradeDetail>;
  if (!finite(g.exposure) || !finite(g.contrast) || !finite(g.temperature) || !finite(g.saturation)) return null;
  return {
    exposure: clamp(g.exposure, -1, 1),
    contrast: clamp(g.contrast, -1, 1),
    temperature: clamp(g.temperature, -1, 1),
    saturation: clamp(g.saturation, -1, 1),
  };
}

function normalizeClipLook(raw: unknown): ClipLook | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<ClipLook>;
  const source = item.source === 'auto' || item.source === 'match' || item.source === 'look' || item.source === 'manual' ? item.source : null;
  const detail = normalizeGradeDetail(item.detail);
  if (!source || !detail || !finite(item.strength)) return null;
  const lookId = typeof item.lookId === 'string' && (LOOK_IDS as readonly string[]).includes(item.lookId) ? (item.lookId as LookId) : undefined;
  const reference = typeof item.reference === 'string' && item.reference.trim() ? item.reference.trim().slice(0, 80) : undefined;
  const skinProtect = finite(item.skinProtect) ? clamp(item.skinProtect, 0, 1) : undefined;
  return {
    source,
    ...(lookId ? { lookId } : {}),
    ...(reference ? { reference } : {}),
    detail,
    strength: clamp(item.strength, 0, 1),
    ...(skinProtect !== undefined ? { skinProtect } : {}),
  };
}

function normalizeReframe(raw: unknown): Reframe | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Reframe>;
  if (r.fit !== 'fill' && r.fit !== 'fit') return null;
  if (!finite(r.x)) return null;
  const y = finite(r.y) ? clamp(r.y, 0, 100) : undefined;
  return {
    fit: r.fit,
    x: clamp(r.x, 0, 100),
    ...(y !== undefined ? { y } : {}),
  };
}

function normalizeSoundState(raw: unknown): SoundState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const s = raw as Partial<SoundState>;
  const duck = typeof s.duck === 'string' && (DUCK_LEVELS as readonly string[]).includes(s.duck) ? s.duck : null;
  const loudnessTier = s.loudnessTier === 'music' ? 'music' : s.loudnessTier === 'speech' ? 'speech' : undefined;
  return {
    speechClear: Boolean(s.speechClear),
    duck,
    loudness: Boolean(s.loudness),
    fades: Boolean(s.fades),
    musicVolume: finite(s.musicVolume) ? clamp(s.musicVolume, 0, 1) : 1,
    ...(loudnessTier ? { loudnessTier } : {}),
  };
}

function normalizeCaptionSettings(raw: unknown): CaptionSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as Partial<CaptionSettings> & { size?: unknown };
  const styleId = typeof c.styleId === 'string' && (CAPTION_STYLE_IDS as readonly string[]).includes(c.styleId) ? c.styleId : 'clean';
  const safeArea = typeof c.safeArea === 'string' && (SAFE_AREAS as readonly string[]).includes(c.safeArea) ? c.safeArea : 'none';
  const output = typeof c.output === 'string' && (CAPTION_OUTPUTS as readonly string[]).includes(c.output) ? c.output : 'burn';
  const size: CaptionSize | undefined = c.size === 'sm' || c.size === 'lg' ? c.size : c.size === 'md' ? 'md' : undefined;
  return {
    styleId: styleId as CaptionSettings['styleId'],
    safeArea: safeArea as CaptionSettings['safeArea'],
    lift: Boolean(c.lift),
    output: output as CaptionSettings['output'],
    ...(size ? { size } : {}),
  };
}

export function normalizeEditorV2State(raw: unknown): EditorV2ProjectState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const canvas = normalizeCanvasSpec(obj.canvas);
  const brandLook = normalizeGradeDetail(obj.brandLook);

  const looks: Record<string, ClipLook> = {};
  if (obj.looks && typeof obj.looks === 'object') {
    for (const [id, entry] of Object.entries(obj.looks as Record<string, unknown>)) {
      if (!id.trim()) continue;
      const clean = normalizeClipLook(entry);
      if (clean) looks[id] = clean;
    }
  }

  const reframe: Record<string, Reframe> = {};
  if (obj.reframe && typeof obj.reframe === 'object') {
    for (const [id, entry] of Object.entries(obj.reframe as Record<string, unknown>)) {
      if (!id.trim()) continue;
      const clean = normalizeReframe(entry);
      if (clean) reframe[id] = clean;
    }
  }

  const sound = normalizeSoundState(obj.sound);
  const captionSettings = normalizeCaptionSettings(obj.captionSettings);

  const titles: TitleItem[] = [];
  if (Array.isArray(obj.titles)) {
    for (const item of obj.titles.slice(0, 60)) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Partial<TitleItem>;
      if (typeof t.id !== 'string' || !t.id.trim() || typeof t.text !== 'string') continue;
      if (!finite(t.start) || !finite(t.end) || t.start < 0 || t.end <= t.start) continue;
      const preset = typeof t.preset === 'string' && (TITLE_PRESETS as readonly string[]).includes(t.preset) ? t.preset : 'lower';
      titles.push({
        id: t.id.trim().slice(0, 80),
        text: t.text.slice(0, 80),
        start: Math.max(0, Math.round(t.start)),
        end: Math.max(Math.round(t.start) + 1, Math.round(t.end)),
        preset: preset as TitleItem['preset'],
      });
    }
  }

  const hasAny =
    Boolean(canvas) ||
    Boolean(brandLook) ||
    Object.keys(looks).length > 0 ||
    Object.keys(reframe).length > 0 ||
    Boolean(sound) ||
    Boolean(captionSettings) ||
    titles.length > 0;

  if (!hasAny) return null;

  return {
    version: 2,
    ...(canvas ? { canvas } : {}),
    ...(Object.keys(looks).length > 0 ? { looks } : {}),
    ...(brandLook ? { brandLook } : {}),
    ...(Object.keys(reframe).length > 0 ? { reframe } : {}),
    ...(sound ? { sound } : {}),
    ...(captionSettings ? { captionSettings } : {}),
    ...(titles.length > 0 ? { titles } : {}),
  };
}
