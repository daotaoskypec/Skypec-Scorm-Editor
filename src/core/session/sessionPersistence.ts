export type SessionCenterTab =
  | 'player'
  | 'visual'
  | 'code'
  | 'manifest'
  | 'text'
  | 'media'
  | 'quiz'
  | 'validate_export';

export type SessionLeftTab = 'explorer' | 'outline' | 'text' | 'media' | 'quiz';
export type SessionRightTab = 'properties' | 'slide_media' | 'simulator' | 'versions' | 'ai';
export type SessionBottomTab = 'timeline' | 'runtime' | 'problems' | 'console';

export interface PersistedStudioSession {
  projectId: string;
  centerTab: SessionCenterTab;
  activeScoId: string | null;
  leftTab: SessionLeftTab;
  rightTab: SessionRightTab;
  bottomTab: SessionBottomTab;
  bottomOpen: boolean;
  updatedAt: string;
}

export const ACTIVE_SESSION_STORAGE_KEY = 'studio.activeSession.v1';

const VALID_CENTER_TABS = new Set<SessionCenterTab>([
  'player',
  'visual',
  'code',
  'manifest',
  'text',
  'media',
  'quiz',
  'validate_export',
]);
const VALID_LEFT_TABS = new Set<SessionLeftTab>(['explorer', 'outline', 'text', 'media', 'quiz']);
const VALID_RIGHT_TABS = new Set<SessionRightTab>(['properties', 'slide_media', 'simulator', 'versions', 'ai']);
const VALID_BOTTOM_TABS = new Set<SessionBottomTab>(['timeline', 'runtime', 'problems', 'console']);

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

export function normalizePersistedSession(raw: unknown): PersistedStudioSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const projectId = typeof obj.projectId === 'string' ? obj.projectId.trim() : '';
  if (!projectId) return null;

  const centerTab = VALID_CENTER_TABS.has(obj.centerTab as SessionCenterTab)
    ? (obj.centerTab as SessionCenterTab)
    : 'player';
  const leftTab = VALID_LEFT_TABS.has(obj.leftTab as SessionLeftTab)
    ? (obj.leftTab as SessionLeftTab)
    : 'explorer';
  const rightTab = VALID_RIGHT_TABS.has(obj.rightTab as SessionRightTab)
    ? (obj.rightTab as SessionRightTab)
    : 'simulator';
  const bottomTab = VALID_BOTTOM_TABS.has(obj.bottomTab as SessionBottomTab)
    ? (obj.bottomTab as SessionBottomTab)
    : 'runtime';

  return {
    projectId,
    centerTab,
    activeScoId: typeof obj.activeScoId === 'string' && obj.activeScoId.trim() ? obj.activeScoId : null,
    leftTab,
    rightTab,
    bottomTab,
    bottomOpen: typeof obj.bottomOpen === 'boolean' ? obj.bottomOpen : true,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}

export function saveStudioSession(
  session: Omit<PersistedStudioSession, 'updatedAt'> & { updatedAt?: string },
  storage: StorageLike | null = defaultStorage()
): PersistedStudioSession | null {
  const normalized = normalizePersistedSession({
    ...session,
    updatedAt: session.updatedAt ?? new Date().toISOString(),
  });
  if (!normalized || !storage) return normalized;
  try {
    storage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore quota/private-mode storage errors
  }
  return normalized;
}

export function loadStudioSession(
  storage: StorageLike | null = defaultStorage()
): PersistedStudioSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ACTIVE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    return normalizePersistedSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearStudioSession(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}
