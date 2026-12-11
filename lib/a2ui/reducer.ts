import { TWINGS_CAMPAIGN_CATALOG_ID, getByPointer, setByPointer, type A2uiMessage } from './protocol';
import { TwingsA2uiComponentSchema, type TwingsA2uiComponent } from './catalog';

export type A2uiUpdateSource = 'server' | 'user' | 'director' | 'chat_director';

/**
 * Campaign term pointers that an explicit chat-turn reply may adjust even after
 * the customer previously tapped an option in Steps 1–3. Personal contact fields
 * and manually typed titles/notes stay locked once touched.
 */
const CHAT_OVERRIDABLE_PATHS = new Set<string>([
  '/brief/intent',
  '/brief/templateRoute',
  '/brief/formatId',
  '/brief/channels',
  '/brief/quantity',
  '/brief/budgetBand',
  '/brief/dueOn',
  '/brief/selectionMode',
  '/brief/assistantNote',
]);

export interface A2uiSurfaceState {
  surfaceId: string;
  catalogId: string;
  title?: string;
  components: Record<string, TwingsA2uiComponent>;
  componentOrder: string[];
  dataModel: Record<string, unknown>;
  /** Pointers explicitly modified by the customer; `'director'` updates never overwrite these. */
  touchedPaths: Set<string>;
  rejectedComponents: string[];
  deleted: boolean;
}

export interface A2uiEngineState {
  surfaces: Record<string, A2uiSurfaceState>;
}

export function createInitialA2uiState(): A2uiEngineState {
  return { surfaces: {} };
}

function emptySurface(surfaceId: string, catalogId: string = TWINGS_CAMPAIGN_CATALOG_ID, title?: string): A2uiSurfaceState {
  return {
    surfaceId,
    catalogId,
    title,
    components: {},
    componentOrder: [],
    dataModel: {},
    touchedPaths: new Set<string>(),
    rejectedComponents: [],
    deleted: false,
  };
}

function normalizePointerPath(path: string): string {
  if (!path || path === '/') return '/';
  return path.startsWith('/') ? path.replace(/\/+$/, '') : `/${path}`;
}

export function applyA2uiMessages(
  state: A2uiEngineState,
  messages: readonly A2uiMessage[],
  source: A2uiUpdateSource = 'server',
): A2uiEngineState {
  if (messages.length === 0) return state;

  let nextSurfaces = { ...state.surfaces };

  for (const msg of messages) {
    if (msg.type === 'createSurface') {
      const prev = nextSurfaces[msg.surfaceId];
      nextSurfaces[msg.surfaceId] = prev
        ? { ...prev, catalogId: msg.catalogId, title: msg.title ?? prev.title, deleted: false }
        : emptySurface(msg.surfaceId, msg.catalogId, msg.title);
      continue;
    }

    if (msg.type === 'deleteSurface') {
      const existing = nextSurfaces[msg.surfaceId];
      if (existing) {
        nextSurfaces[msg.surfaceId] = { ...existing, deleted: true };
      }
      continue;
    }

    const current = nextSurfaces[msg.surfaceId];
    if (!current || current.deleted) continue;

    if (msg.type === 'updateComponents') {
      const components = { ...current.components };
      const order = [...current.componentOrder];
      const rejected = [...current.rejectedComponents];

      for (const rawComp of msg.components) {
        const parsed = TwingsA2uiComponentSchema.safeParse(rawComp);
        if (!parsed.success) {
          const fallbackName =
            typeof rawComp.component === 'string'
              ? rawComp.component
              : typeof rawComp.id === 'string'
                ? rawComp.id
                : 'unknown';
          rejected.push(fallbackName);
          continue;
        }
        if (!components[parsed.data.id]) {
          order.push(parsed.data.id);
        }
        components[parsed.data.id] = parsed.data;
      }

      nextSurfaces[msg.surfaceId] = {
        ...current,
        components,
        componentOrder: order,
        rejectedComponents: rejected,
      };
      continue;
    }

    if (msg.type === 'updateDataModel') {
      const normPath = normalizePointerPath(msg.path);

      if (source === 'director' || source === 'chat_director') {
        const canOverwrite = (p: string) =>
          !current.touchedPaths.has(p) || (source === 'chat_director' && CHAT_OVERRIDABLE_PATHS.has(p));

        if (normPath === '/' && msg.value && typeof msg.value === 'object' && !Array.isArray(msg.value)) {
          let nextModel = { ...current.dataModel };
          for (const [k, v] of Object.entries(msg.value as Record<string, unknown>)) {
            const p = `/${k}`;
            if (!canOverwrite(p)) continue;
            nextModel = setByPointer(nextModel, p, v);
          }
          nextSurfaces[msg.surfaceId] = { ...current, dataModel: nextModel };
          continue;
        }

        if (normPath === '/brief' && msg.value && typeof msg.value === 'object' && !Array.isArray(msg.value)) {
          let nextModel = { ...current.dataModel };
          for (const [k, v] of Object.entries(msg.value as Record<string, unknown>)) {
            const leafPath = `/brief/${k}`;
            if (!canOverwrite(leafPath)) continue;
            nextModel = setByPointer(nextModel, leafPath, v);
          }
          nextSurfaces[msg.surfaceId] = { ...current, dataModel: nextModel };
          continue;
        }

        if (!canOverwrite(normPath)) {
          continue;
        }
      }

      const nextTouched = new Set(current.touchedPaths);
      if (source === 'user' && normPath !== '/') {
        nextTouched.add(normPath);
      }

      nextSurfaces[msg.surfaceId] = {
        ...current,
        dataModel: setByPointer(current.dataModel, normPath, msg.value),
        touchedPaths: nextTouched,
      };
    }
  }

  return { surfaces: nextSurfaces };
}

export function readSurfaceValue<T = unknown>(surface: A2uiSurfaceState | undefined, pointer: string, fallback: T): T {
  if (!surface) return fallback;
  const val = getByPointer(surface.dataModel, pointer);
  return val === undefined ? fallback : (val as T);
}
