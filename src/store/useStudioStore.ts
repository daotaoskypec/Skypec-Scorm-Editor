import { create } from 'zustand';
import type {
  AppLanguage,
  ButtonActionConfig,
  LearnerProfile,
  MediaAsset,
  ParsedManifest,
  ProjectFileEntry,
  ProjectSummary,
  ProjectVersionSnapshot,
  QuizItem,
  RuntimeLogEntry,
  SlideContext,
  TextSegment,
  ValidationReport,
  VendorDetectionResult,
  VisualElementSelection,
} from '../shared/types.ts';
import { fetchJson, parseJsonResponse } from '../shared/apiClient.ts';

export type CenterTab =
  | 'player'
  | 'visual'
  | 'code'
  | 'manifest'
  | 'text'
  | 'media'
  | 'quiz'
  | 'validate_export';

export type LeftTab = 'explorer' | 'outline' | 'text' | 'media' | 'quiz';
export type RightTab = 'properties' | 'slide_media' | 'simulator' | 'versions' | 'ai';
export type BottomTab = 'runtime' | 'problems' | 'console';

export interface ActiveProjectData {
  project: ProjectSummary;
  files: ProjectFileEntry[];
  manifest: ParsedManifest | null;
  rawManifestXml: string;
  vendor: VendorDetectionResult | null;
  textSegments: TextSegment[];
  mediaAssets: MediaAsset[];
  quizItems: QuizItem[];
  versions: ProjectVersionSnapshot[];
  learners: LearnerProfile[];
  latestValidation: ValidationReport | null;
}

export interface VisualDraft {
  textContent: string;
  color: string;
  backgroundColor: string;
  fontSize: string;
  fontFamily: string;
  opacity: string;
  letterSpacing: string;
  lineHeight: string;
  borderColor: string;
  borderWidth: string;
  borderStyle: string;
  boxShadow: string;

  changedStyles: Record<string, string>;
  textModified: boolean;
  textAlign: string;
  fontWeight: string;
  fontStyle: string;
  textDecoration: string;
  left: string;
  top: string;
  right: string;
  bottom: string;
  width: string;
  height: string;
  position: string;
  zIndex: string;
  borderRadius: string;
  padding: string;
  display: string;
  boxSizing: string;
  buttonAction: ButtonActionConfig;
  colorModified: boolean;
  bgModified: boolean;
  transformModified: boolean;
  actionModified: boolean;
}

function rgbCssToHex(cssColor: string | undefined, fallback: string): { hex: string; transparent: boolean } {
  if (!cssColor) return { hex: fallback, transparent: true };
  const s = cssColor.trim().toLowerCase();
  if (s === 'transparent' || s === 'rgba(0, 0, 0, 0)') {
    return { hex: fallback, transparent: true };
  }
  if (/^#[0-9a-f]{6}$/i.test(s)) return { hex: s, transparent: false };
  const m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return { hex: fallback, transparent: false };
  const toHex = (n: string) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
  return { hex: `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`, transparent: false };
}

export interface VisualCommitSnapshot {
  projectId: string;
  filePath: string;
  selector: string;
  originalText: string;
  slideKey?: string;
  draft: VisualDraft;
}

export function isVisualDraftDirty(draft: VisualDraft | null | undefined): boolean {
  if (!draft) return false;
  return Boolean(
    draft.textModified ||
      draft.actionModified ||
      draft.transformModified ||
      draft.colorModified ||
      draft.bgModified ||
      Object.keys(draft.changedStyles || {}).length > 0
  );
}

let visualCommitQueue: Promise<unknown> = Promise.resolve();

function enqueueVisualCommit<T>(fn: () => Promise<T>): Promise<T> {
  const next = visualCommitQueue.then(fn, fn);
  visualCommitQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export interface OpenCodeTab {
  relPath: string;
  content: string;
  savedContent: string;
  undoStack: string[];
  redoStack: string[];
  stale?: boolean;
}

export interface QuizDraftState {
  projectId: string;
  items: QuizItem[];
  dirtyFiles: string[];
}

export interface ManifestDraftState {
  projectId: string;
  mode: 'form' | 'xml';
  manifest: ParsedManifest | null;
  xmlDraft: string;
  dirty: boolean;
}

interface StudioState {
  language: AppLanguage;
  darkMode: boolean;
  projects: ProjectSummary[];
  loadingProjects: boolean;
  activeProject: ActiveProjectData | null;
  loadingProject: boolean;

  leftTab: LeftTab;
  centerTab: CenterTab;
  rightTab: RightTab;
  bottomTab: BottomTab;
  bottomOpen: boolean;

  // Code editor tabs
  openTabs: OpenCodeTab[];
  activeCodePath: string | null;

  // Persistent editor drafts across tab unmounts
  textDrafts: Record<string, string>;
  quizDraft: QuizDraftState | null;
  manifestDraft: ManifestDraftState | null;

  // Player & Runtime
  activeScoId: string | null;
  attemptId: string;
  playerKey: number;
  visualKey: number;
  playerPlaying: boolean;
  viewportSize: 'desktop' | 'tablet' | 'mobile';
  runtimeValues: Record<string, string>;
  runtimeLogs: RuntimeLogEntry[];
  consoleLogs: Array<{ id: string; level: string; message: string; timestamp: string }>;
  simulateCommitFailure: boolean;
  simulateNetworkError: boolean;

  // Visual editor selection & slide context
  visualSelection: VisualElementSelection | null;
  visualFilePath: string | null;
  visualDraft: VisualDraft | null;
  visualOriginalText: string;
  visualInteractionMode: 'select' | 'transform' | 'navigate';
  currentSlideContext: SlideContext | null;

  // Toast/Status notice
  notice: { type: 'info' | 'success' | 'error'; text: string } | null;

  // Actions
  setLanguage: (lang: AppLanguage) => void;
  toggleDarkMode: () => void;
  setNotice: (notice: { type: 'info' | 'success' | 'error'; text: string } | null) => void;
  setLeftTab: (tab: LeftTab) => void;
  setCenterTab: (tab: CenterTab) => void;
  setRightTab: (tab: RightTab) => void;
  setBottomTab: (tab: BottomTab) => void;
  setBottomOpen: (open: boolean) => void;

  fetchProjects: () => Promise<void>;
  openProject: (projectId: string) => Promise<void>;
  closeProject: () => void;
  setActiveProjectPayload: (payload: ActiveProjectData) => void;
  resetWorkspaceAfterMutation: (payload: ActiveProjectData, opts?: { clearTabs?: boolean }) => void;

  openFileInCodeEditor: (projectId: string, relPath: string) => Promise<void>;
  selectCodeTab: (relPath: string) => Promise<void>;
  updateCodeContent: (relPath: string, nextContent: string) => void;
  undoCodeEdit: (relPath: string) => void;
  redoCodeEdit: (relPath: string) => void;
  saveCodeFile: (projectId: string, relPath: string, opts?: { silent?: boolean }) => Promise<boolean>;
  closeCodeTab: (relPath: string) => void;
  syncAfterFileDelete: (deletedPath: string, isDirectory?: boolean) => void;
  syncAfterFileRename: (oldPath: string, newPath: string, isDirectory?: boolean) => void;

  setTextDraft: (segmentId: string, nextValue: string, baselineValue?: string) => void;
  setTextDraftsBatch: (nextDrafts: Record<string, string>) => void;
  clearTextDrafts: () => void;
  saveTextDrafts: (opts?: { silent?: boolean }) => Promise<{ ok: boolean; savedCount: number; error?: string }>;

  setQuizDraftItems: (projectId: string, items: QuizItem[], dirtyFilePath?: string) => void;
  clearQuizDraft: () => void;
  saveQuizFiles: (
    filePaths?: string[],
    opts?: { silent?: boolean }
  ) => Promise<{ ok: boolean; savedCount: number; error?: string }>;

  setManifestDraftState: (patch: {
    projectId: string;
    mode?: 'form' | 'xml';
    manifest?: ParsedManifest | null;
    xmlDraft?: string;
    dirty?: boolean;
  }) => void;
  clearManifestDraft: () => void;
  saveManifestDraft: (opts?: { silent?: boolean }) => Promise<{ ok: boolean; savedCount: number; error?: string }>;

  setActiveScoId: (scoId: string | null) => void;
  setPlayerPlaying: (playing: boolean) => void;
  reloadPlayer: () => void;
  bumpPlayerKey: () => void;
  setViewportSize: (size: 'desktop' | 'tablet' | 'mobile') => void;
  setRuntimeValues: (vals: Record<string, string>) => void;
  appendRuntimeLog: (log: RuntimeLogEntry) => void;
  clearRuntimeLogs: () => void;
  appendConsoleLog: (level: string, message: string) => void;
  setSimulationFlags: (flags: { commitFail?: boolean; netErr?: boolean }) => void;
  startNewAttempt: (projectId: string) => Promise<void>;

  setVisualSelection: (sel: VisualElementSelection | null, filePath?: string) => void;
  updateVisualDraft: (patch: Partial<VisualDraft>) => void;
  setVisualInteractionMode: (mode: 'select' | 'transform' | 'navigate') => void;
  setVisualOriginalText: (text: string) => void;
  setCurrentSlideContext: (ctx: SlideContext | null) => void;

  commitVisualDraft: (opts?: {
    snapshot?: VisualCommitSnapshot;
    silent?: boolean;
  }) => Promise<{ ok: boolean; saved: boolean; sourceType?: string; updatedFiles?: string[]; error?: string }>;
  flushPendingEditsBeforeExport: (
    projectId?: string
  ) => Promise<{ ok: boolean; savedCount: number; error?: string }>;
}

export const useStudioStore = create<StudioState>((set, get) => ({
  language: 'vi',
  darkMode: false,
  projects: [],
  loadingProjects: false,
  activeProject: null,
  loadingProject: false,

  leftTab: 'explorer',
  centerTab: 'player',
  rightTab: 'simulator',
  bottomTab: 'runtime',
  bottomOpen: true,

  openTabs: [],
  activeCodePath: null,
  textDrafts: {},
  quizDraft: null,
  manifestDraft: null,

  activeScoId: null,
  attemptId: 'attempt-1',
  playerKey: 1,
  visualKey: 1,
  playerPlaying: true,
  viewportSize: 'desktop',
  runtimeValues: {},
  runtimeLogs: [],
  consoleLogs: [],
  simulateCommitFailure: false,
  simulateNetworkError: false,

  visualSelection: null,
  visualFilePath: null,
  visualDraft: null,
  visualOriginalText: '',
  visualInteractionMode: 'select',
  currentSlideContext: null,
  notice: null,

  setLanguage: (language) => set({ language }),
  toggleDarkMode: () =>
    set((s) => {
      const next = !s.darkMode;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next);
      }
      return { darkMode: next };
    }),
  setNotice: (notice) => set({ notice }),
  setLeftTab: (leftTab) => set({ leftTab }),
  setCenterTab: (nextTab) => {
    const s = get();
    if (nextTab === 'code' && s.activeCodePath) {
      const activeTab = s.openTabs.find((t) => t.relPath === s.activeCodePath);
      if (activeTab?.stale && activeTab.content === activeTab.savedContent) {
        void get().selectCodeTab(s.activeCodePath);
      }
    }
    if (
      s.centerTab === 'visual' &&
      nextTab !== 'visual' &&
      s.activeProject &&
      s.visualSelection &&
      s.visualFilePath &&
      isVisualDraftDirty(s.visualDraft) &&
      s.visualDraft
    ) {
      const snapshot: VisualCommitSnapshot = {
        projectId: s.activeProject.project.id,
        filePath: s.visualFilePath,
        selector: s.visualSelection.selector,
        originalText: s.visualOriginalText,
        slideKey: s.currentSlideContext?.slideKey,
        draft: JSON.parse(JSON.stringify(s.visualDraft)),
      };
      set({ centerTab: nextTab });
      void get().commitVisualDraft({ snapshot, silent: true });
      return;
    }
    set({ centerTab: nextTab });
  },
  setRightTab: (rightTab) => set({ rightTab }),
  setBottomTab: (bottomTab) => set({ bottomTab, bottomOpen: true }),
  setBottomOpen: (bottomOpen) => set({ bottomOpen }),

  fetchProjects: async () => {
    set({ loadingProjects: true });
    try {
      const data = await fetchJson<{ projects?: ProjectSummary[] }>('/api/projects', undefined, 'Không thể tải danh sách dự án');
      set({ projects: data.projects ?? [], loadingProjects: false });
    } catch (e) {
      set({ loadingProjects: false, notice: { type: 'error', text: (e as Error).message } });
    }
  },

  openProject: async (projectId) => {
    set({ loadingProject: true });
    try {
      const data = await fetchJson<ActiveProjectData>(`/api/projects/${projectId}`, undefined, 'Không thể tải dữ liệu dự án');

      // Pick first SCO automatically
      const firstOrg = data.manifest?.organizations?.[0];
      const findFirstSco = (items: NonNullable<typeof firstOrg>['items']): string | null => {
        for (const it of items) {
          if (it.launchUrl) return it.identifier;
          const child = findFirstSco(it.children);
          if (child) return child;
        }
        return null;
      };
      const defaultSco = firstOrg ? findFirstSco(firstOrg.items) : null;

      // Load runtime state & logs for default SCO
      let runtimeValues: Record<string, string> = {};
      let runtimeLogs: RuntimeLogEntry[] = [];
      try {
        const rtRes = await fetch(
          `/api/projects/${projectId}/runtime?attemptId=attempt-1&scoId=${encodeURIComponent(defaultSco ?? '')}`
        );
        if (rtRes.ok) {
          const rtData = await parseJsonResponse<{ values?: Record<string, string>; logs?: RuntimeLogEntry[] }>(rtRes);
          runtimeValues = rtData.values ?? {};
          runtimeLogs = rtData.logs ?? [];
        }
      } catch {
        // Ignore
      }

      set((s) => ({
        activeProject: data,
        loadingProject: false,
        activeScoId: defaultSco,
        centerTab: 'player',
        openTabs: [],
        activeCodePath: null,
        textDrafts: {},
        quizDraft: null,
        manifestDraft: null,
        runtimeValues,
        runtimeLogs,
        playerKey: s.playerKey + 1,
        visualKey: s.visualKey + 1,
        visualSelection: null,
        visualFilePath: null,
        visualDraft: null,
        visualOriginalText: '',
        currentSlideContext: null,
      }));
    } catch (e) {
      set({ loadingProject: false, notice: { type: 'error', text: (e as Error).message } });
    }
  },

  closeProject: () => {
    set({
      activeProject: null,
      openTabs: [],
      activeCodePath: null,
      textDrafts: {},
      quizDraft: null,
      manifestDraft: null,
      visualSelection: null,
      visualDraft: null,
      visualOriginalText: '',
      currentSlideContext: null,
    });
    get().fetchProjects();
  },

  setActiveProjectPayload: (payload) =>
    set((s) => ({
      activeProject: payload,
      openTabs: s.openTabs.map((t) =>
        t.content === t.savedContent ? { ...t, stale: true } : t
      ),
    })),

  resetWorkspaceAfterMutation: (payload, opts) =>
    set((s) => {
      const fileSet = new Set(payload.files.filter((f) => !f.isDirectory).map((f) => f.relPath));
      const nextTabs = opts?.clearTabs
        ? []
        : s.openTabs
            .filter((t) => fileSet.has(t.relPath))
            .map((t) => (t.content === t.savedContent ? { ...t, stale: true } : t));
      const nextActiveCodePath = opts?.clearTabs
        ? null
        : s.activeCodePath && nextTabs.some((t) => t.relPath === s.activeCodePath)
        ? s.activeCodePath
        : nextTabs[0]?.relPath ?? null;
      return {
        activeProject: payload,
        openTabs: nextTabs,
        activeCodePath: nextActiveCodePath,
        textDrafts: {},
        quizDraft: null,
        manifestDraft: null,
        visualSelection: null,
        visualDraft: null,
        visualOriginalText: '',
        ...(opts?.clearTabs ? { visualFilePath: null, currentSlideContext: null } : {}),
        playerKey: s.playerKey + 1,
        visualKey: s.visualKey + 1,
      };
    }),

  openFileInCodeEditor: async (projectId, relPath) => {
    const existing = get().openTabs.find((t) => t.relPath === relPath);
    if (existing) {
      set({ activeCodePath: relPath, centerTab: 'code' });
      if (existing.stale && existing.content === existing.savedContent) {
        await get().selectCodeTab(relPath);
      }
      return;
    }
    try {
      const data = await fetchJson<{ content: string }>(
        `/api/projects/${projectId}/file?path=${encodeURIComponent(relPath)}`,
        undefined,
        'Không đọc được tệp'
      );
      const newTab: OpenCodeTab = {
        relPath,
        content: data.content,
        savedContent: data.content,
        undoStack: [],
        redoStack: [],
        stale: false,
      };
      set((s) => ({
        openTabs: [...s.openTabs, newTab],
        activeCodePath: relPath,
        centerTab: 'code',
      }));
    } catch (e) {
      set({ notice: { type: 'error', text: (e as Error).message } });
    }
  },

  selectCodeTab: async (relPath) => {
    set({ activeCodePath: relPath });
    const s = get();
    const tab = s.openTabs.find((t) => t.relPath === relPath);
    const ap = s.activeProject;
    if (!tab || !ap || !tab.stale || tab.content !== tab.savedContent) {
      return;
    }
    try {
      const res = await fetch(`/api/projects/${ap.project.id}/file?path=${encodeURIComponent(relPath)}`);
      if (!res.ok) return;
      const data = await parseJsonResponse<{ content: string }>(res);
      set((curr) => ({
        openTabs: curr.openTabs.map((t) =>
          t.relPath === relPath && t.content === t.savedContent
            ? {
                ...t,
                content: data.content,
                savedContent: data.content,
                undoStack: [],
                redoStack: [],
                stale: false,
              }
            : t
        ),
      }));
    } catch {
      // Ignore refresh failure
    }
  },

  updateCodeContent: (relPath, nextContent) =>
    set((s) => ({
      openTabs: s.openTabs.map((t) =>
        t.relPath === relPath && t.content !== nextContent
          ? {
              ...t,
              undoStack: [...t.undoStack.slice(-30), t.content],
              redoStack: [],
              content: nextContent,
            }
          : t
      ),
    })),

  undoCodeEdit: (relPath) =>
    set((s) => ({
      openTabs: s.openTabs.map((t) => {
        if (t.relPath !== relPath || t.undoStack.length === 0) return t;
        const prev = t.undoStack[t.undoStack.length - 1];
        return {
          ...t,
          undoStack: t.undoStack.slice(0, -1),
          redoStack: [...t.redoStack, t.content],
          content: prev,
        };
      }),
    })),

  redoCodeEdit: (relPath) =>
    set((s) => ({
      openTabs: s.openTabs.map((t) => {
        if (t.relPath !== relPath || t.redoStack.length === 0) return t;
        const next = t.redoStack[t.redoStack.length - 1];
        return {
          ...t,
          redoStack: t.redoStack.slice(0, -1),
          undoStack: [...t.undoStack, t.content],
          content: next,
        };
      }),
    })),

  saveCodeFile: async (projectId, relPath, opts) => {
    const tab = get().openTabs.find((t) => t.relPath === relPath);
    if (!tab) return true;
    try {
      const data = await fetchJson<ActiveProjectData>(
        `/api/projects/${projectId}/file`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ relPath, content: tab.content }),
        },
        'Lỗi lưu tệp'
      );
      set((s) => ({
        activeProject: data,
        openTabs: s.openTabs.map((t) =>
          t.relPath === relPath
            ? { ...t, savedContent: tab.content, stale: false }
            : t.content === t.savedContent
            ? { ...t, stale: true }
            : t
        ),
        playerKey: s.playerKey + 1,
        visualKey: s.visualKey + 1,
        ...(!opts?.silent ? { notice: { type: 'success' as const, text: `Đã lưu tệp ${relPath}` } } : {}),
      }));
      return true;
    } catch (e) {
      set({ notice: { type: 'error', text: (e as Error).message } });
      return false;
    }
  },

  closeCodeTab: (relPath) =>
    set((s) => {
      const remaining = s.openTabs.filter((t) => t.relPath !== relPath);
      const nextActive =
        s.activeCodePath === relPath ? remaining[remaining.length - 1]?.relPath ?? null : s.activeCodePath;
      return { openTabs: remaining, activeCodePath: nextActive };
    }),

  syncAfterFileDelete: (deletedPath, isDirectory) =>
    set((s) => {
      const clean = deletedPath.replace(/^\/+|\/+$/g, '');
      const matches = (p: string) => p === clean || (Boolean(isDirectory) && p.startsWith(`${clean}/`));
      const remainingTabs = s.openTabs.filter((t) => !matches(t.relPath));
      const nextActive =
        s.activeCodePath && matches(s.activeCodePath)
          ? remainingTabs[remainingTabs.length - 1]?.relPath ?? null
          : s.activeCodePath;
      const clearVisual = Boolean(s.visualFilePath && matches(s.visualFilePath));
      const nextQuizDraft =
        s.quizDraft
          ? {
              ...s.quizDraft,
              items: s.quizDraft.items.filter((q) => !matches(q.filePath)),
              dirtyFiles: s.quizDraft.dirtyFiles.filter((f) => !matches(f)),
            }
          : null;
      return {
        openTabs: remainingTabs,
        activeCodePath: nextActive,
        quizDraft: nextQuizDraft && (nextQuizDraft.items.length > 0 || nextQuizDraft.dirtyFiles.length > 0) ? nextQuizDraft : null,
        ...(clearVisual
          ? { visualFilePath: null, visualSelection: null, visualDraft: null, visualOriginalText: '' }
          : {}),
        playerKey: s.playerKey + 1,
        visualKey: s.visualKey + 1,
      };
    }),

  syncAfterFileRename: (oldPath, newPath, isDirectory) =>
    set((s) => {
      const from = oldPath.replace(/^\/+|\/+$/g, '');
      const to = newPath.replace(/^\/+|\/+$/g, '');
      const remap = (p: string) => {
        if (p === from) return to;
        if (isDirectory && p.startsWith(`${from}/`)) return `${to}${p.slice(from.length)}`;
        return p;
      };
      return {
        openTabs: s.openTabs.map((t) => ({ ...t, relPath: remap(t.relPath) })),
        activeCodePath: s.activeCodePath ? remap(s.activeCodePath) : null,
        visualFilePath: s.visualFilePath ? remap(s.visualFilePath) : null,
        playerKey: s.playerKey + 1,
        visualKey: s.visualKey + 1,
      };
    }),

  setTextDraft: (segmentId, nextValue, baselineValue) =>
    set((s) => {
      const next = { ...s.textDrafts };
      if (baselineValue !== undefined && nextValue === baselineValue) {
        delete next[segmentId];
      } else {
        next[segmentId] = nextValue;
      }
      return { textDrafts: next };
    }),

  setTextDraftsBatch: (nextDrafts) => set({ textDrafts: nextDrafts }),

  clearTextDrafts: () => set({ textDrafts: {} }),

  saveTextDrafts: async (opts) => {
    const s = get();
    const ap = s.activeProject;
    if (!ap) return { ok: true, savedCount: 0 };
    const payloadEdits = ap.textSegments
      .filter((seg) => s.textDrafts[seg.id] !== undefined && s.textDrafts[seg.id] !== seg.currentText)
      .map((seg) => ({
        filePath: seg.filePath,
        selector: seg.selector,
        originalText: seg.currentText,
        newText: s.textDrafts[seg.id],
      }));

    if (payloadEdits.length === 0) {
      return { ok: true, savedCount: 0 };
    }

    try {
      const data = await fetchJson<{ payload: ActiveProjectData; warnings?: string[] }>(
        `/api/projects/${ap.project.id}/text-edits`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ edits: payloadEdits }),
        },
        'Lỗi lưu văn bản'
      );
      set((curr) => ({
        activeProject: data.payload,
        textDrafts: {},
        openTabs: curr.openTabs.map((t) =>
          t.content === t.savedContent ? { ...t, stale: true } : t
        ),
        playerKey: curr.playerKey + 1,
        visualKey: curr.visualKey + 1,
        ...(!opts?.silent
          ? {
              notice: {
                type: 'success' as const,
                text: `Đã ghi ${payloadEdits.length} thay đổi văn bản vào tệp nguồn.${
                  data.warnings?.length ? ` Cảnh báo: ${data.warnings.join('; ')}` : ''
                }`,
              },
            }
          : {}),
      }));
      return { ok: true, savedCount: payloadEdits.length };
    } catch (e) {
      const msg = (e as Error).message;
      set({ notice: { type: 'error', text: msg } });
      return { ok: false, savedCount: 0, error: msg };
    }
  },

  setQuizDraftItems: (projectId, items, dirtyFilePath) =>
    set((s) => {
      const existingDirty =
        s.quizDraft?.projectId === projectId ? s.quizDraft.dirtyFiles : [];
      const nextDirty =
        dirtyFilePath && !existingDirty.includes(dirtyFilePath)
          ? [...existingDirty, dirtyFilePath]
          : existingDirty;
      return {
        quizDraft: {
          projectId,
          items,
          dirtyFiles: nextDirty,
        },
      };
    }),

  clearQuizDraft: () => set({ quizDraft: null }),

  saveQuizFiles: async (filePaths, opts) => {
    const s = get();
    const ap = s.activeProject;
    if (!ap) return { ok: true, savedCount: 0 };
    const projectId = ap.project.id;
    const draft = s.quizDraft?.projectId === projectId ? s.quizDraft : null;
    const itemsSource = draft ? draft.items : ap.quizItems;
    const targetFiles = Array.from(
      new Set(
        filePaths && filePaths.length > 0
          ? filePaths
          : draft?.dirtyFiles ?? []
      )
    );
    if (targetFiles.length === 0) {
      return { ok: true, savedCount: 0 };
    }

    let latestPayload = ap;
    let savedCount = 0;
    try {
      for (const fp of targetFiles) {
        const fileItems = itemsSource.filter((q) => q.filePath === fp);
        const data = await fetchJson<ActiveProjectData>(
          `/api/projects/${projectId}/quiz`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filePath: fp, items: fileItems }),
          },
          `Lỗi lưu câu hỏi (${fp})`
        );
        latestPayload = data;
        savedCount += 1;
      }

      set((curr) => {
        const prevDraft = curr.quizDraft;
        const remainingDirty =
          prevDraft && prevDraft.projectId === projectId
            ? prevDraft.dirtyFiles.filter((f) => !targetFiles.includes(f))
            : [];
        return {
          activeProject: latestPayload,
          quizDraft:
            remainingDirty.length > 0 && prevDraft
              ? { ...prevDraft, dirtyFiles: remainingDirty }
              : null,
          openTabs: curr.openTabs.map((t) =>
            t.content === t.savedContent ? { ...t, stale: true } : t
          ),
          playerKey: curr.playerKey + 1,
          visualKey: curr.visualKey + 1,
          ...(!opts?.silent
            ? {
                notice: {
                  type: 'success' as const,
                  text: `Đã cập nhật ngân hàng câu hỏi trong ${targetFiles.join(', ')}`,
                },
              }
            : {}),
        };
      });
      return { ok: true, savedCount };
    } catch (e) {
      const msg = (e as Error).message;
      set({ notice: { type: 'error', text: msg } });
      return { ok: false, savedCount, error: msg };
    }
  },

  setManifestDraftState: (patch) =>
    set((s) => {
      const ap = s.activeProject;
      const prev =
        s.manifestDraft && s.manifestDraft.projectId === patch.projectId
          ? s.manifestDraft
          : {
              projectId: patch.projectId,
              mode: 'form' as const,
              manifest: ap?.manifest ? JSON.parse(JSON.stringify(ap.manifest)) : null,
              xmlDraft: ap?.rawManifestXml || '',
              dirty: false,
            };
      return {
        manifestDraft: {
          ...prev,
          ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
          ...(patch.manifest !== undefined ? { manifest: patch.manifest } : {}),
          ...(patch.xmlDraft !== undefined ? { xmlDraft: patch.xmlDraft } : {}),
          ...(patch.dirty !== undefined ? { dirty: patch.dirty } : {}),
        },
      };
    }),

  clearManifestDraft: () => set({ manifestDraft: null }),

  saveManifestDraft: async (opts) => {
    const s = get();
    const ap = s.activeProject;
    if (!ap) return { ok: true, savedCount: 0 };
    const draft = s.manifestDraft;
    if (!draft || draft.projectId !== ap.project.id) {
      return { ok: true, savedCount: 0 };
    }
    if (opts?.silent && !draft.dirty) {
      return { ok: true, savedCount: 0 };
    }

    try {
      const data = await fetchJson<ActiveProjectData>(
        `/api/projects/${ap.project.id}/manifest`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draft.mode === 'xml' ? { rawXml: draft.xmlDraft } : { manifest: draft.manifest }),
        },
        'Lỗi lưu imsmanifest.xml'
      );
      set((curr) => ({
        activeProject: data,
        manifestDraft: null,
        openTabs: curr.openTabs.map((t) =>
          t.content === t.savedContent ? { ...t, stale: true } : t
        ),
        playerKey: curr.playerKey + 1,
        visualKey: curr.visualKey + 1,
        ...(!opts?.silent
          ? { notice: { type: 'success' as const, text: 'Đã cập nhật imsmanifest.xml và đồng bộ cây SCO.' } }
          : {}),
      }));
      return { ok: true, savedCount: 1 };
    } catch (e) {
      const msg = (e as Error).message;
      set({ notice: { type: 'error', text: msg } });
      return { ok: false, savedCount: 0, error: msg };
    }
  },

  setActiveScoId: (activeScoId) =>
    set((s) => ({ activeScoId, playerKey: s.playerKey + 1, visualKey: s.visualKey + 1 })),
  setPlayerPlaying: (playerPlaying) => set({ playerPlaying }),
  reloadPlayer: () =>
    set((s) => ({ playerKey: s.playerKey + 1, visualKey: s.visualKey + 1, playerPlaying: true })),
  bumpPlayerKey: () => set((s) => ({ playerKey: s.playerKey + 1 })),
  setViewportSize: (viewportSize) => set({ viewportSize }),
  setRuntimeValues: (runtimeValues) => set({ runtimeValues }),
  appendRuntimeLog: (log) =>
    set((s) => ({ runtimeLogs: [log, ...s.runtimeLogs].slice(0, 300) })),
  clearRuntimeLogs: () => set({ runtimeLogs: [] }),
  appendConsoleLog: (level, message) =>
    set((s) => ({
      consoleLogs: [
        { id: `${Date.now()}-${Math.random()}`, level, message, timestamp: new Date().toISOString() },
        ...s.consoleLogs,
      ].slice(0, 150),
    })),
  setSimulationFlags: ({ commitFail, netErr }) =>
    set((s) => ({
      simulateCommitFailure: commitFail !== undefined ? commitFail : s.simulateCommitFailure,
      simulateNetworkError: netErr !== undefined ? netErr : s.simulateNetworkError,
    })),
  startNewAttempt: async (projectId) => {
    const nextAttempt = `attempt-${Date.now()}`;
    await fetch(`/api/projects/${projectId}/runtime/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: nextAttempt }),
    });
    set((s) => ({
      attemptId: nextAttempt,
      runtimeValues: {},
      playerKey: s.playerKey + 1,
      visualKey: s.visualKey + 1,
      notice: { type: 'info', text: 'Đã khởi tạo lần học mới (New Attempt)' },
    }));
  },

  setVisualSelection: (visualSelection, visualFilePath) => {
    const s = get();
    let pendingSnapshot: VisualCommitSnapshot | null = null;
    if (
      s.activeProject &&
      s.visualSelection &&
      s.visualFilePath &&
      isVisualDraftDirty(s.visualDraft) &&
      s.visualDraft &&
      (!visualSelection || s.visualSelection.selector !== visualSelection.selector)
    ) {
      pendingSnapshot = {
        projectId: s.activeProject.project.id,
        filePath: s.visualFilePath,
        selector: s.visualSelection.selector,
        originalText: s.visualOriginalText,
        slideKey: s.currentSlideContext?.slideKey,
        draft: JSON.parse(JSON.stringify(s.visualDraft)),
      };
    }

    set((curr) => {
      if (!visualSelection) {
        return {
          visualSelection: null,
          visualFilePath: visualFilePath ?? curr.visualFilePath,
          visualDraft: null,
          visualOriginalText: '',
        };
      }
      const fg = rgbCssToHex(visualSelection.styles.color, '#173549');
      const bg = rgbCssToHex(visualSelection.styles.backgroundColor, '#FFFFFF');
      const fw = visualSelection.styles.fontWeight || 'normal';
      const isBold = fw === 'bold' || (Number(fw) >= 600 && !Number.isNaN(Number(fw)));
      const isItalic = (visualSelection.styles.fontStyle || '').toLowerCase() === 'italic';
      const isUnderline = (visualSelection.styles.textDecoration || '').toLowerCase().includes('underline');
      return {
        visualSelection,
        visualFilePath: visualFilePath ?? curr.visualFilePath,
        visualOriginalText: visualSelection.textContent || '',
        visualDraft: {
          textContent: visualSelection.textContent || '',
          color: fg.hex,
          backgroundColor: bg.hex,
          fontSize: visualSelection.styles.fontSize || '16px',
          fontFamily: visualSelection.styles.fontFamily || 'Arial',
          opacity: visualSelection.styles.opacity || '1',
          letterSpacing: visualSelection.styles.letterSpacing || 'normal',
          lineHeight: visualSelection.styles.lineHeight || 'normal',
          borderColor: visualSelection.styles.borderColor || '#000000',
          borderWidth: visualSelection.styles.borderWidth || '0px',
          borderStyle: visualSelection.styles.borderStyle || 'none',
          boxShadow: visualSelection.styles.boxShadow || 'none',

          changedStyles: {},
          textModified: false,
          textAlign: ['left', 'center', 'right', 'justify'].includes(visualSelection.styles.textAlign)
            ? visualSelection.styles.textAlign
            : 'left',
          fontWeight: isBold ? '700' : 'normal',
          fontStyle: isItalic ? 'italic' : 'normal',
          textDecoration: isUnderline ? 'underline' : 'none',
          left: visualSelection.styles.left && visualSelection.styles.left !== 'auto' ? visualSelection.styles.left : '0px',
          top: visualSelection.styles.top && visualSelection.styles.top !== 'auto' ? visualSelection.styles.top : '0px',
          right: visualSelection.styles.right || 'auto',
          bottom: visualSelection.styles.bottom || 'auto',
          width: visualSelection.styles.width && visualSelection.styles.width !== 'auto' ? visualSelection.styles.width : '',
          height: visualSelection.styles.height && visualSelection.styles.height !== 'auto' ? visualSelection.styles.height : '',
          position: visualSelection.styles.position || 'static',
          zIndex: visualSelection.styles.zIndex && visualSelection.styles.zIndex !== 'auto' ? visualSelection.styles.zIndex : '1',
          borderRadius: visualSelection.styles.borderRadius || '0px',
          padding: visualSelection.styles.padding || '0px',
          display: visualSelection.styles.display || '',
          boxSizing: visualSelection.styles.boxSizing || '',
          buttonAction: visualSelection.buttonAction ?? { type: 'none' },
          colorModified: false,
          bgModified: false,
          transformModified: false,
          actionModified: false,
        },
      };
    });

    if (pendingSnapshot) {
      void get().commitVisualDraft({ snapshot: pendingSnapshot, silent: true });
    }
  },

  updateVisualDraft: (patch) =>
    set((s) => {
      if (!s.visualDraft) return {};
      const styleKeys = new Set([
        'color', 'backgroundColor', 'fontSize', 'fontFamily', 'opacity', 'letterSpacing',
        'lineHeight', 'borderColor', 'borderWidth', 'borderStyle', 'boxShadow', 'textAlign',
        'fontWeight', 'fontStyle', 'textDecoration', 'position', 'left', 'top', 'right', 'bottom',
        'width', 'height', 'zIndex', 'borderRadius', 'padding', 'display', 'boxSizing',
      ]);
      const lengthKeys = new Set([
        'left', 'top', 'right', 'bottom', 'width', 'height',
        'borderRadius', 'padding', 'fontSize', 'borderWidth',
      ]);
      const nextChanged: Record<string, string> = { ...s.visualDraft.changedStyles };
      for (const [k, v] of Object.entries(patch)) {
        if (typeof v === 'string' && styleKeys.has(k)) {
          const trimmed = v.trim();
          nextChanged[k] =
            lengthKeys.has(k) && /^-?\d+(?:\.\d+)?$/.test(trimmed) ? `${trimmed}px` : v;
        }
      }
      return {
        visualDraft: {
          ...s.visualDraft,
          ...patch,
          textModified: s.visualDraft.textModified || Object.prototype.hasOwnProperty.call(patch, 'textContent'),
          changedStyles: nextChanged,
        },
      };
    }),

  setVisualInteractionMode: (visualInteractionMode) => {
    const s = get();
    if (
      visualInteractionMode === 'navigate' &&
      s.activeProject &&
      s.visualSelection &&
      s.visualFilePath &&
      isVisualDraftDirty(s.visualDraft) &&
      s.visualDraft
    ) {
      const snapshot: VisualCommitSnapshot = {
        projectId: s.activeProject.project.id,
        filePath: s.visualFilePath,
        selector: s.visualSelection.selector,
        originalText: s.visualOriginalText,
        slideKey: s.currentSlideContext?.slideKey,
        draft: JSON.parse(JSON.stringify(s.visualDraft)),
      };
      set({ visualInteractionMode });
      void get().commitVisualDraft({ snapshot, silent: true });
      return;
    }
    set({ visualInteractionMode });
  },

  setVisualOriginalText: (visualOriginalText) => set({ visualOriginalText }),

  setCurrentSlideContext: (currentSlideContext) => {
    const s = get();
    const slideChanged = s.currentSlideContext?.slideKey !== currentSlideContext?.slideKey;
    let pendingSnapshot: VisualCommitSnapshot | null = null;
    if (
      slideChanged &&
      s.activeProject &&
      s.visualSelection &&
      s.visualFilePath &&
      isVisualDraftDirty(s.visualDraft) &&
      s.visualDraft
    ) {
      pendingSnapshot = {
        projectId: s.activeProject.project.id,
        filePath: s.visualFilePath,
        selector: s.visualSelection.selector,
        originalText: s.visualOriginalText,
        slideKey: s.currentSlideContext?.slideKey,
        draft: JSON.parse(JSON.stringify(s.visualDraft)),
      };
    }

    set({
      currentSlideContext,
      ...(slideChanged ? { visualSelection: null, visualDraft: null, visualOriginalText: '' } : {}),
    });

    if (pendingSnapshot) {
      void get().commitVisualDraft({ snapshot: pendingSnapshot, silent: true });
    }
  },

  commitVisualDraft: (opts) =>
    enqueueVisualCommit(async () => {
      const s = get();
      const snap: VisualCommitSnapshot | null = opts?.snapshot ?? (
        s.activeProject && s.visualSelection && s.visualFilePath && s.visualDraft
          ? {
              projectId: s.activeProject.project.id,
              filePath: s.visualFilePath,
              selector: s.visualSelection.selector,
              originalText: s.visualOriginalText,
              slideKey: s.currentSlideContext?.slideKey,
              draft: JSON.parse(JSON.stringify(s.visualDraft)),
            }
          : null
      );

      if (!snap || !isVisualDraftDirty(snap.draft)) {
        return { ok: true, saved: false };
      }

      try {
        const res = await fetch(`/api/projects/${snap.projectId}/visual-patch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filePath: snap.filePath,
            originalText: snap.originalText,
            slideKey: snap.slideKey,
            patch: {
              selector: snap.selector,
              action: 'update',
              textContent: snap.draft.textModified ? snap.draft.textContent : undefined,
              ...(snap.draft.actionModified ? { buttonAction: snap.draft.buttonAction } : {}),
              styles: { ...snap.draft.changedStyles },
            },
          }),
        });
        const data = await parseJsonResponse<{
          applied?: boolean;
          reason?: string;
          error?: string;
          payload?: ActiveProjectData;
          sourceType?: string;
          updatedFiles?: string[];
        }>(res);
        if (!res.ok || !data.applied || !data.payload) {
          const reason = data.reason || data.error || 'Không ánh xạ được selector để lưu trực tiếp.';
          if (!opts?.silent) {
            set({ notice: { type: 'error', text: reason } });
          }
          return { ok: false, saved: false, error: reason };
        }

        set((curr) => {
          const sameElement =
            curr.activeProject?.project.id === snap.projectId &&
            curr.visualSelection?.selector === snap.selector &&
            curr.visualFilePath === snap.filePath &&
            curr.currentSlideContext?.slideKey === snap.slideKey;

          return {
            ...(curr.activeProject?.project.id === snap.projectId ? { activeProject: data.payload } : {}),
            openTabs: curr.openTabs.map((t) =>
              t.content === t.savedContent ? { ...t, stale: true } : t
            ),
            playerKey: curr.playerKey + 1,
            ...(sameElement && curr.visualDraft
              ? {
                  visualOriginalText: snap.draft.textModified ? snap.draft.textContent : curr.visualOriginalText,
                  visualDraft: {
                    ...curr.visualDraft,
                    changedStyles: {},
                    textModified: false,
                    colorModified: false,
                    bgModified: false,
                    transformModified: false,
                    actionModified: false,
                  },
                }
              : {}),
            ...(!opts?.silent
              ? {
                  notice: {
                    type: 'success' as const,
                    text:
                      data.sourceType === 'dynamic-data'
                        ? `Đã lưu nội dung chữ vào dữ liệu bài giảng (${(data.updatedFiles || []).join(', ')})`
                        : data.sourceType === 'slide-overrides'
                        ? `Đã lưu thay đổi cho slide ${snap.slideKey || ''}`
                        : `Đã lưu thay đổi trực quan vào ${snap.filePath}`,
                  },
                }
              : {}),
          };
        });

        return {
          ok: true,
          saved: true,
          sourceType: data.sourceType,
          updatedFiles: data.updatedFiles,
        };
      } catch (e) {
        const msg = (e as Error).message;
        if (!opts?.silent) {
          set({ notice: { type: 'error', text: msg } });
        }
        return { ok: false, saved: false, error: msg };
      }
    }),

  flushPendingEditsBeforeExport: async (targetProjectId) => {
    // Wait for any background visual commit triggered on tab/slide switch to settle first
    await visualCommitQueue;

    const initial = get();
    const projId = targetProjectId ?? initial.activeProject?.project.id;
    if (!projId || initial.activeProject?.project.id !== projId) {
      return { ok: true, savedCount: 0 };
    }

    let savedCount = 0;

    // 1. Save any dirty open Code Editor tabs
    const dirtyTabs = get().openTabs.filter((t) => t.content !== t.savedContent);
    for (const tab of dirtyTabs) {
      const ok = await get().saveCodeFile(projId, tab.relPath, { silent: true });
      if (!ok) {
        return { ok: false, savedCount, error: `Không thể tự động lưu tệp ${tab.relPath}` };
      }
      savedCount += 1;
    }

    // 2. Save any remaining dirty Visual Editor draft
    if (isVisualDraftDirty(get().visualDraft)) {
      const visRes = await get().commitVisualDraft({ silent: true });
      if (!visRes.ok) {
        return { ok: false, savedCount, error: visRes.error || 'Không thể tự động lưu chỉnh sửa trực quan.' };
      }
      if (visRes.saved) savedCount += 1;
    }

    // 3. Save any pending Text drafts
    if (Object.keys(get().textDrafts).length > 0) {
      const textRes = await get().saveTextDrafts({ silent: true });
      if (!textRes.ok) {
        return { ok: false, savedCount, error: textRes.error || 'Không thể tự động lưu thay đổi văn bản.' };
      }
      savedCount += textRes.savedCount;
    }

    // 4. Save any pending Quiz drafts
    const qDraft = get().quizDraft;
    if (qDraft && qDraft.projectId === projId && qDraft.dirtyFiles.length > 0) {
      const quizRes = await get().saveQuizFiles(undefined, { silent: true });
      if (!quizRes.ok) {
        return { ok: false, savedCount, error: quizRes.error || 'Không thể tự động lưu ngân hàng câu hỏi.' };
      }
      savedCount += quizRes.savedCount;
    }

    // 5. Save any pending Manifest draft
    const mDraft = get().manifestDraft;
    if (mDraft && mDraft.projectId === projId && mDraft.dirty) {
      const manRes = await get().saveManifestDraft({ silent: true });
      if (!manRes.ok) {
        return { ok: false, savedCount, error: manRes.error || 'Không thể tự động lưu imsmanifest.xml.' };
      }
      savedCount += manRes.savedCount;
    }

    return { ok: true, savedCount };
  },
}));

