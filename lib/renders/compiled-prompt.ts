/**
 * Immutable snapshot of the exact prompt text(s) finally dispatched to generation providers for a
 * render job (`render_jobs.compiled_prompt`, migration `0238`).
 *
 * Pure module — no database or filesystem imports so client admin inspection components can reuse
 * the same types cleanly without pulling server dependencies into the browser bundle.
 */

export interface CompiledPromptInputHandle {
  handle: string;
  name: string;
  kind: 'image' | 'video' | 'audio';
}

export interface CompiledPromptStepSnapshot {
  stepId: string;
  kind: 'image' | 'video';
  engine: string;
  prompt: string;
  inputs?: CompiledPromptInputHandle[];
  aspect?: string;
  resolution?: string | null;
  seconds?: number | null;
}

export interface CompiledPromptSnapshot {
  v: 1;
  mode: 'single' | 'recipe';
  provider: string | null;
  engine: string | null;
  capturedAt: string;
  prompt?: string;
  steps?: CompiledPromptStepSnapshot[];
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (raw === null || raw === undefined) return null;
  let value: unknown = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      value = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseInputHandles(raw: unknown): CompiledPromptInputHandle[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: CompiledPromptInputHandle[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const handle = typeof rec.handle === 'string' ? rec.handle.trim() : '';
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const kind = rec.kind === 'image' || rec.kind === 'video' || rec.kind === 'audio' ? rec.kind : null;
    if (!handle || !kind) continue;
    out.push({ handle, name: name || handle, kind });
  }
  return out.length > 0 ? out : undefined;
}

function parseStepSnapshot(raw: unknown): CompiledPromptStepSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const stepId = typeof rec.stepId === 'string' ? rec.stepId.trim() : '';
  const kind = rec.kind === 'image' || rec.kind === 'video' ? rec.kind : null;
  const engine = typeof rec.engine === 'string' ? rec.engine.trim() : '';
  const prompt = typeof rec.prompt === 'string' ? rec.prompt : '';
  if (!stepId || !kind || !prompt) return null;
  const inputs = parseInputHandles(rec.inputs);
  const aspect = typeof rec.aspect === 'string' && rec.aspect.trim() ? rec.aspect.trim() : undefined;
  const resolution = typeof rec.resolution === 'string' && rec.resolution.trim() ? rec.resolution.trim() : rec.resolution === null ? null : undefined;
  const seconds = typeof rec.seconds === 'number' && Number.isFinite(rec.seconds) ? rec.seconds : rec.seconds === null ? null : undefined;
  return {
    stepId,
    kind,
    engine: engine || 'unknown',
    prompt,
    ...(inputs ? { inputs } : {}),
    ...(aspect !== undefined ? { aspect } : {}),
    ...(resolution !== undefined ? { resolution } : {}),
    ...(seconds !== undefined ? { seconds } : {}),
  };
}

/** Parses `render_jobs.compiled_prompt` safely; returns null for legacy/null/malformed rows. */
export function parseCompiledPrompt(raw: unknown): CompiledPromptSnapshot | null {
  const obj = parseJsonObject(raw);
  if (!obj) return null;
  const mode = obj.mode === 'recipe' ? 'recipe' : obj.mode === 'single' ? 'single' : null;
  if (!mode) return null;
  const provider = typeof obj.provider === 'string' && obj.provider.trim() ? obj.provider.trim() : null;
  const engine = typeof obj.engine === 'string' && obj.engine.trim() ? obj.engine.trim() : null;
  const capturedAt = typeof obj.capturedAt === 'string' && obj.capturedAt.trim() ? obj.capturedAt.trim() : '';

  if (mode === 'single') {
    const prompt = typeof obj.prompt === 'string' ? obj.prompt : '';
    if (!prompt.trim()) return null;
    return {
      v: 1,
      mode: 'single',
      provider,
      engine,
      capturedAt,
      prompt,
    };
  }

  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  const steps = rawSteps.map(parseStepSnapshot).filter((item): item is CompiledPromptStepSnapshot => item !== null);
  if (steps.length === 0) return null;
  return {
    v: 1,
    mode: 'recipe',
    provider,
    engine,
    capturedAt,
    steps,
  };
}

/** Merges or replaces one recipe step's final dispatched prompt inside an existing snapshot. */
export function mergeCompiledPromptStep(
  existingRaw: unknown,
  meta: { provider: string | null; engine: string | null; capturedAt: string },
  step: CompiledPromptStepSnapshot,
): CompiledPromptSnapshot {
  const existing = parseCompiledPrompt(existingRaw);
  const prevSteps = existing?.mode === 'recipe' && existing.steps ? existing.steps : [];
  const nextSteps: CompiledPromptStepSnapshot[] = [];
  let replaced = false;
  for (const prev of prevSteps) {
    if (prev.stepId === step.stepId) {
      nextSteps.push(step);
      replaced = true;
    } else {
      nextSteps.push(prev);
    }
  }
  if (!replaced) nextSteps.push(step);
  return {
    v: 1,
    mode: 'recipe',
    provider: meta.provider ?? existing?.provider ?? null,
    engine: meta.engine ?? existing?.engine ?? null,
    capturedAt: meta.capturedAt,
    steps: nextSteps,
  };
}
