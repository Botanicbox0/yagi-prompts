import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { LoomVariantId } from './types';

export const LOOM_REFS_REL_DIR = 'docs/design/loom-refs';
const MAX_REF_IMAGE_BYTES = 8 * 1024 * 1024;
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export interface RecordLoomPickInput {
  rootDir?: string;
  slug: string;
  desktop: LoomVariantId;
  mobile: LoomVariantId;
  why?: string;
  referenceImages?: readonly string[];
}

export interface RecordLoomPickResult {
  slug: string;
  desktop: LoomVariantId;
  mobile: LoomVariantId;
  title: string;
  targetFile: string;
  tasteUpdated: boolean;
  referenceImages: string[];
}

function upsertMetaField(src: string, key: string, valueLiteral: string, afterLine: string): string {
  const re = new RegExp(`^\\s*${key}:\\s*[^\\n]+$`, 'm');
  if (re.test(src)) {
    return src.replace(re, `  ${key}: ${valueLiteral},`);
  }
  return src.replace(afterLine, `${afterLine}\n  ${key}: ${valueLiteral},`);
}

function removeMetaField(src: string, key: string): string {
  const re = new RegExp(`^\\s*${key}:\\s*[^\\n]+\\r?\\n?`, 'm');
  return src.replace(re, '');
}

function sanitizeRefPaths(raw?: readonly string[]): string[] {
  if (!raw || raw.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const norm = item.trim().replace(/\\/g, '/');
    if (!norm.startsWith(`${LOOM_REFS_REL_DIR}/`)) continue;
    const base = norm.slice(LOOM_REFS_REL_DIR.length + 1);
    if (!base || base.includes('/') || !SAFE_FILENAME_RE.test(base)) continue;
    const clean = `${LOOM_REFS_REL_DIR}/${base}`;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.slice(0, 8);
}

/**
 * Pure Node persistence for LOOM variant picks — writes full multi-word notes and
 * attached reference image paths directly to `components/loom/studies/<slug>/meta.ts`
 * and upserts the matching row in `docs/design/TASTE.md` (zero shell argument splitting).
 */
export function recordLoomStudyPick(input: RecordLoomPickInput): RecordLoomPickResult {
  const rootDir = resolve(input.rootDir ?? process.cwd());
  const metaPath = join(rootDir, 'components', 'loom', 'studies', input.slug, 'meta.ts');
  if (!existsSync(metaPath)) {
    throw new Error(`Study "${input.slug}" not found.`);
  }

  let raw = readFileSync(metaPath, 'utf8');
  const title = /title:\s*'([^']+)'/.exec(raw)?.[1] ?? input.slug;
  const samplePath = /samplePath:\s*'([^']+)'/.exec(raw)?.[1] ?? '/';
  const targetFile = /targetFile:\s*'([^']+)'/.exec(raw)?.[1] ?? '';
  const why = (input.why ?? '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  const refs = sanitizeRefPaths(input.referenceImages);

  raw = raw.replace(/status:\s*'[^']+'/, "status: 'selected'");
  raw = upsertMetaField(raw, 'selectedVariant', `'${input.desktop}'`, "  status: 'selected',");
  raw = upsertMetaField(raw, 'selectedDesktopVariant', `'${input.desktop}'`, `  selectedVariant: '${input.desktop}',`);
  raw = upsertMetaField(raw, 'selectedMobileVariant', `'${input.mobile}'`, `  selectedDesktopVariant: '${input.desktop}',`);

  let anchorLine = `  selectedMobileVariant: '${input.mobile}',`;
  if (why) {
    raw = upsertMetaField(raw, 'selectionNote', JSON.stringify(why), anchorLine);
    anchorLine = `  selectionNote: ${JSON.stringify(why)},`;
  }
  if (refs.length > 0) {
    raw = upsertMetaField(raw, 'referenceImages', JSON.stringify(refs), anchorLine);
  } else if (input.referenceImages !== undefined) {
    raw = removeMetaField(raw, 'referenceImages');
  }
  writeFileSync(metaPath, raw, 'utf8');

  const tastePath = join(rootDir, 'docs', 'design', 'TASTE.md');
  const isSplit = input.desktop !== input.mobile;
  let tasteUpdated = false;
  if (existsSync(tastePath) && (why || refs.length > 0)) {
    const taste = readFileSync(tastePath, 'utf8');
    const today = new Date().toISOString().slice(0, 10);
    const safeWhy = (why || `${isSplit ? `Desktop ${input.desktop} · Mobile ${input.mobile}` : `${input.desktop}안`} 확정`).replace(/\|/g, '/');
    const label = isSplit
      ? `LOOM 확정(Desktop ${input.desktop}안 · Mobile ${input.mobile}안)`
      : `LOOM 확정(${input.desktop}안)`;
    const rule = isSplit
      ? `TWINGS LOOM 4시안 비교(\`/loom/${input.slug}\`)에서 **Desktop ${input.desktop}안 · Mobile ${input.mobile}안** 반응형 분리 확정 및 나머지 안 기각 사유 기록`
      : `TWINGS LOOM 4시안 비교(\`/loom/${input.slug}\`)에서 **${input.desktop}안** 확정 및 나머지 3안 기각 사유 기록`;
    const baseEvidence = isSplit
      ? [
          targetFile,
          `components/loom/studies/${input.slug}/variant-${input.desktop.toLowerCase()}.tsx`,
          `components/loom/studies/${input.slug}/variant-${input.mobile.toLowerCase()}.tsx`,
        ]
      : [targetFile, `components/loom/studies/${input.slug}/variant-${input.desktop.toLowerCase()}.tsx`];
    const evidence = [...baseEvidence.filter(Boolean), ...refs].map((p) => `\`${p}\``).join(', ');
    const row = `| ${today} | ${title} (\`${samplePath}\`) | ${label} | "${safeWhy}" | ${rule} | ${evidence} |`;

    // Replace existing same-study LOOM row if present so re-confirmations stay clean and single-source.
    const existingRowRe = new RegExp(`^\\| [^\\n]+\\(\`/loom/${input.slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\`\\)[^\\n]*$`, 'm');
    let nextTaste: string;
    if (existingRowRe.test(taste)) {
      nextTaste = taste.replace(existingRowRe, row);
    } else {
      const anchor = '\n\n## 승인된 우리 화면 캡처';
      nextTaste = taste.includes(anchor)
        ? taste.replace(anchor, `\n${row}${anchor}`)
        : taste.includes('\n## 승인된 우리 화면 캡처')
          ? taste.replace('\n## 승인된 우리 화면 캡처', `\n${row}\n\n## 승인된 우리 화면 캡처`)
          : `${taste.trimEnd()}\n${row}\n`;
    }
    writeFileSync(tastePath, nextTaste, 'utf8');
    tasteUpdated = true;
  }

  return {
    slug: input.slug,
    desktop: input.desktop,
    mobile: input.mobile,
    title,
    targetFile,
    tasteUpdated,
    referenceImages: refs,
  };
}

function findStudyMetaAnchor(raw: string): string | null {
  for (const key of ['selectedMobileVariant', 'selectedDesktopVariant', 'selectedVariant', 'status', 'createdAt']) {
    const match = new RegExp(`^\\s*${key}:\\s*[^\\n]+$`, 'm').exec(raw);
    if (match) return match[0];
  }
  return null;
}

/**
 * Persists a Founder comment/note (and optional reference images) directly into
 * `components/loom/studies/<slug>/meta.ts` WITHOUT requiring a variant pick or forcing
 * `status: 'selected'`. Enables live auto-save on blur/debounce in LoomWorkbench.
 */
export function saveLoomStudyNote(input: {
  rootDir?: string;
  slug: string;
  note: string;
  referenceImages?: readonly string[];
}): { slug: string; note: string; referenceImages: string[] } {
  const rootDir = resolve(input.rootDir ?? process.cwd());
  const metaPath = join(rootDir, 'components', 'loom', 'studies', input.slug, 'meta.ts');
  if (!existsSync(metaPath)) {
    throw new Error(`Study "${input.slug}" not found.`);
  }

  let raw = readFileSync(metaPath, 'utf8');
  const cleanNote = (input.note ?? '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  const anchor = findStudyMetaAnchor(raw);

  if (cleanNote) {
    if (/^\s*selectionNote:\s*[^\n]+$/m.test(raw)) {
      raw = raw.replace(/^\s*selectionNote:\s*[^\n]+$/m, `  selectionNote: ${JSON.stringify(cleanNote)},`);
    } else if (anchor) {
      raw = raw.replace(anchor, `${anchor}\n  selectionNote: ${JSON.stringify(cleanNote)},`);
    }
  } else {
    raw = removeMetaField(raw, 'selectionNote');
  }

  const refs = sanitizeRefPaths(input.referenceImages);
  if (input.referenceImages !== undefined) {
    const refAnchor = cleanNote
      ? `  selectionNote: ${JSON.stringify(cleanNote)},`
      : (findStudyMetaAnchor(raw) ?? '');
    if (refs.length > 0 && refAnchor) {
      raw = upsertMetaField(raw, 'referenceImages', JSON.stringify(refs), refAnchor);
    } else if (refs.length === 0) {
      raw = removeMetaField(raw, 'referenceImages');
    }
  }

  writeFileSync(metaPath, raw, 'utf8');
  return { slug: input.slug, note: cleanNote, referenceImages: refs };
}

/**
 * Toggles a LOOM study between active (`reviewing`) and archived/completed (`selected`)
 * directly in `components/loom/studies/<slug>/meta.ts`.
 */
export function setLoomStudyStatus(input: {
  rootDir?: string;
  slug: string;
  status: 'reviewing' | 'selected';
}): { slug: string; status: 'reviewing' | 'selected' } {
  const rootDir = resolve(input.rootDir ?? process.cwd());
  const metaPath = join(rootDir, 'components', 'loom', 'studies', input.slug, 'meta.ts');
  if (!existsSync(metaPath)) {
    throw new Error(`Study "${input.slug}" not found.`);
  }

  let raw = readFileSync(metaPath, 'utf8');
  if (/status:\s*'[^']+'/.test(raw)) {
    raw = raw.replace(/status:\s*'[^']+'/, `status: '${input.status}'`);
  } else {
    const anchor = findStudyMetaAnchor(raw);
    if (anchor) {
      raw = raw.replace(anchor, `${anchor}\n  status: '${input.status}',`);
    }
  }
  writeFileSync(metaPath, raw, 'utf8');
  return { slug: input.slug, status: input.status };
}

export function saveLoomReferenceImage(input: {
  rootDir?: string;
  slugOrId: string;
  dataUrl: string;
}): { filename: string; relPath: string; previewUrl: string; bytes: number; mime: string } {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(input.dataUrl.trim());
  if (!match) {
    throw new Error('PNG, JPG, WEBP 이미지만 첨부할 수 있습니다.');
  }
  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1]!;
  const ext = MIME_TO_EXT[mime] ?? 'png';
  const buffer = Buffer.from(match[2]!, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_REF_IMAGE_BYTES) {
    throw new Error('레퍼런스 이미지는 8MB 이하만 첨부할 수 있습니다.');
  }

  const safePrefix = input.slugOrId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'loom-ref';

  const filename = `${safePrefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const rootDir = resolve(input.rootDir ?? process.cwd());
  const dir = join(rootDir, 'docs', 'design', 'loom-refs');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, filename), buffer);

  return {
    filename,
    relPath: `${LOOM_REFS_REL_DIR}/${filename}`,
    previewUrl: `/api/loom?ref=${encodeURIComponent(filename)}`,
    bytes: buffer.length,
    mime,
  };
}

export function resolveLoomRefFile(
  filename: string,
  rootDir = process.cwd(),
): { fullPath: string; mime: string } | null {
  const clean = filename.trim();
  if (!clean || !SAFE_FILENAME_RE.test(clean) || clean.includes('..')) return null;
  const ext = clean.split('.').pop()?.toLowerCase() ?? '';
  const mime = EXT_TO_MIME[ext];
  if (!mime) return null;
  const fullPath = join(resolve(rootDir), 'docs', 'design', 'loom-refs', clean);
  if (!existsSync(fullPath)) return null;
  return { fullPath, mime };
}
