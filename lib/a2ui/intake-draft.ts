import {
  CampaignBriefDataSchema,
  type A2uiIntakeStep,
  type CampaignBriefData,
} from '@/lib/a2ui/catalog';

export const INTAKE_DRAFT_KEY_PREFIX = 'twings:a2ui-campaign-intake:v1:';
export const INTAKE_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export interface StoredIntakeChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  attachments?: Array<{ name: string; kind: 'image' | 'video' | 'audio' | 'document' }>;
  updatedFields?: string[];
}

export interface StoredIntakeDraft {
  v: 1;
  step: A2uiIntakeStep;
  brief: CampaignBriefData;
  touchedPaths: string[];
  chatMessages: StoredIntakeChatMessage[];
  pendingAttachmentNames: string[];
  savedAt: number;
}

export function intakeDraftKey(organizationId: string): string {
  return `${INTAKE_DRAFT_KEY_PREFIX}${organizationId}`;
}

export function readIntakeDraft(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null | undefined,
  organizationId: string,
  now: number = Date.now(),
): StoredIntakeDraft | null {
  if (!storage || !organizationId) return null;
  const key = intakeDraftKey(organizationId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredIntakeDraft> | null;
    if (!parsed || parsed.v !== 1 || typeof parsed.savedAt !== 'number') {
      storage.removeItem(key);
      return null;
    }
    if (now - parsed.savedAt > INTAKE_DRAFT_TTL_MS || parsed.savedAt > now + 60_000) {
      storage.removeItem(key);
      return null;
    }
    const briefParsed = CampaignBriefDataSchema.safeParse(parsed.brief);
    if (!briefParsed.success) {
      storage.removeItem(key);
      return null;
    }
    const validSteps: readonly A2uiIntakeStep[] = ['goal', 'format', 'terms', 'chat'];
    const step: A2uiIntakeStep = validSteps.includes(parsed.step as A2uiIntakeStep)
      ? (parsed.step as A2uiIntakeStep)
      : 'goal';
    const touchedPaths = Array.isArray(parsed.touchedPaths)
      ? parsed.touchedPaths.filter((p): p is string => typeof p === 'string').slice(0, 32)
      : [];
    const chatMessages = Array.isArray(parsed.chatMessages)
      ? parsed.chatMessages
          .filter(
            (m): m is StoredIntakeChatMessage =>
              Boolean(m) &&
              typeof m.id === 'string' &&
              (m.role === 'assistant' || m.role === 'user') &&
              typeof m.text === 'string',
          )
          .slice(-30)
      : [];
    const pendingAttachmentNames = Array.isArray(parsed.pendingAttachmentNames)
      ? parsed.pendingAttachmentNames.filter((n): n is string => typeof n === 'string' && n.trim().length > 0).slice(0, 10)
      : [];

    return {
      v: 1,
      step,
      brief: { ...briefParsed.data, attachedFileNames: [] },
      touchedPaths,
      chatMessages,
      pendingAttachmentNames,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function writeIntakeDraft(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  organizationId: string,
  draft: StoredIntakeDraft,
): void {
  if (!storage || !organizationId) return;
  try {
    storage.setItem(intakeDraftKey(organizationId), JSON.stringify(draft));
  } catch {
    // Ignore private-mode / quota errors gracefully
  }
}

export function clearIntakeDraft(
  storage: Pick<Storage, 'removeItem'> | null | undefined,
  organizationId: string,
): void {
  if (!storage || !organizationId) return;
  try {
    storage.removeItem(intakeDraftKey(organizationId));
  } catch {
    // Ignore storage removal errors
  }
}

export function hasActiveIntakeDraft(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null | undefined,
  organizationId: string,
  now: number = Date.now(),
): boolean {
  return readIntakeDraft(storage, organizationId, now) !== null;
}
