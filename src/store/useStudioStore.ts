import { create } from 'zustand';
import {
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
  width: string;
  height: string;
  position: string;
  zIndex: string;
  borderRadius: string;
  padding: string;
  display: string;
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

export interface OpenCodeTab {
  relPath: string;
  content: string;
  savedContent: string;
  undoStack: string[];
  redoStack: string[];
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

  // Player & Runtime
  activeScoId: string | null;
  attemptId: string;
  playerKey: number;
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

  openFileInCodeEditor: (projectId: string, relPath: string) => Promise<void>;
  updateCodeContent: (relPath: string, nextContent: string) => void;
  undoCodeEdit: (relPath: string) => void;
  redoCodeEdit: (relPath: string) => void;
  saveCodeFile: (projectId: string, relPath: string) => Promise<void>;
  closeCodeTab: (relPath: string) => void;
  syncAfterFileDelete: (deletedPath: string, isDirectory?: boolean) => void;
  syncAfterFileRename: (oldPath: string, newPath: string, isDirectory?: boolean) => void;

  setActiveScoId: (scoId: string | null) => void;
  setPlayerPlaying: (playing: boolean) => void;
  reloadPlayer: () => void;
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

  activeScoId: null,
  attemptId: 'attempt-1',
  playerKey: 1,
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
  setCenterTab: (centerTab) => set({ centerTab }),
  setRightTab: (rightTab) => set({ rightTab }),
  setBottomTab: (bottomTab) => set({ bottomTab, bottomOpen: true }),
  setBottomOpen: (bottomOpen) => set({ bottomOpen }),

  fetchProjects: async () => {
    set({ loadingProjects: true });
    try {
      const res = await fetch('/api/projects');
      const data = await res.json();
      set({ projects: data.projects ?? [], loadingProjects: false });
    } catch (e) {
      set({ loadingProjects: false, notice: { type: 'error', text: (e as Error).message } });
    }
  },

  openProject: async (projectId) => {
    set({ loadingProject: true });
    try {
      const res = await fetch(`/api/projects/${projectId}`);
      if (!res.ok) throw new Error('Không thể tải dữ liệu dự án');
      const data = (await res.json()) as ActiveProjectData;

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
          const rtData = await rtRes.json();
          runtimeValues = rtData.values ?? {};
          runtimeLogs = rtData.logs ?? [];
        }
      } catch {
        // Ignore
      }

      set({
        activeProject: data,
        loadingProject: false,
        activeScoId: defaultSco,
        centerTab: 'player',
        openTabs: [],
        activeCodePath: null,
        runtimeValues,
        runtimeLogs,
        visualSelection: null,
        visualDraft: null,
        visualOriginalText: '',
        currentSlideContext: null,
      });
    } catch (e) {
      set({ loadingProject: false, notice: { type: 'error', text: (e as Error).message } });
    }
  },

  closeProject: () => {
    set({
      activeProject: null,
      openTabs: [],
      activeCodePath: null,
      visualSelection: null,
      visualDraft: null,
      visualOriginalText: '',
      currentSlideContext: null,
    });
    get().fetchProjects();
  },

  setActiveProjectPayload: (payload) => set({ activeProject: payload }),

  openFileInCodeEditor: async (projectId, relPath) => {
    const existing = get().openTabs.find((t) => t.relPath === relPath);
    if (existing) {
      set({ activeCodePath: relPath, centerTab: 'code' });
      return;
    }
    try {
      const res = await fetch(`/api/projects/${projectId}/file?path=${encodeURIComponent(relPath)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không đọc được tệp');
      const newTab: OpenCodeTab = {
        relPath,
        content: data.content,
        savedContent: data.content,
        undoStack: [],
        redoStack: [],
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

  saveCodeFile: async (projectId, relPath) => {
    const tab = get().openTabs.find((t) => t.relPath === relPath);
    if (!tab) return;
    try {
      const res = await fetch(`/api/projects/${projectId}/file`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relPath, content: tab.content }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi lưu tệp');
      set((s) => ({
        activeProject: data,
        openTabs: s.openTabs.map((t) => (t.relPath === relPath ? { ...t, savedContent: t.content } : t)),
        playerKey: s.playerKey + 1,
        notice: { type: 'success', text: `Đã lưu tệp ${relPath}` },
      }));
    } catch (e) {
      set({ notice: { type: 'error', text: (e as Error).message } });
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
      return {
        openTabs: remainingTabs,
        activeCodePath: nextActive,
        ...(clearVisual
          ? { visualFilePath: null, visualSelection: null, visualDraft: null, visualOriginalText: '' }
          : {}),
        playerKey: s.playerKey + 1,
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
      };
    }),

  setActiveScoId: (activeScoId) => set((s) => ({ activeScoId, playerKey: s.playerKey + 1 })),
  setPlayerPlaying: (playerPlaying) => set({ playerPlaying }),
  reloadPlayer: () => set((s) => ({ playerKey: s.playerKey + 1, playerPlaying: true })),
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
      notice: { type: 'info', text: 'Đã khởi tạo lần học mới (New Attempt)' },
    }));
  },

  setVisualSelection: (visualSelection, visualFilePath) =>
    set((s) => {
      if (!visualSelection) {
        return {
          visualSelection: null,
          visualFilePath: visualFilePath ?? s.visualFilePath,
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
        visualFilePath: visualFilePath ?? s.visualFilePath,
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
          width: visualSelection.styles.width && visualSelection.styles.width !== 'auto' ? visualSelection.styles.width : '',
          height: visualSelection.styles.height && visualSelection.styles.height !== 'auto' ? visualSelection.styles.height : '',
          position: visualSelection.styles.position || 'static',
          zIndex: visualSelection.styles.zIndex && visualSelection.styles.zIndex !== 'auto' ? visualSelection.styles.zIndex : '1',
          borderRadius: visualSelection.styles.borderRadius || '0px',
          padding: visualSelection.styles.padding || '0px',
          display: visualSelection.styles.display || '',
          buttonAction: visualSelection.buttonAction ?? { type: 'none' },
          colorModified: false,
          bgModified: false,
          transformModified: false,
          actionModified: false,
        },
      };
    }),

  updateVisualDraft: (patch) =>
    set((s) => {
      if (!s.visualDraft) return {};
      const styleKeys = new Set([
        'color', 'backgroundColor', 'fontSize', 'fontFamily', 'opacity', 'letterSpacing',
        'lineHeight', 'borderColor', 'borderWidth', 'borderStyle', 'boxShadow', 'textAlign',
        'fontWeight', 'fontStyle', 'textDecoration', 'position', 'left', 'top', 'width',
        'height', 'zIndex', 'borderRadius', 'padding', 'display',
      ]);
      const nextChanged: Record<string, string> = { ...s.visualDraft.changedStyles };
      for (const [k, v] of Object.entries(patch)) {
        if (typeof v === 'string' && styleKeys.has(k)) {
          nextChanged[k] = v;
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

  setVisualInteractionMode: (visualInteractionMode) => set({ visualInteractionMode }),

  setVisualOriginalText: (visualOriginalText) => set({ visualOriginalText }),

  setCurrentSlideContext: (currentSlideContext) => set(s => ({ currentSlideContext, ...(s.currentSlideContext?.slideKey !== currentSlideContext?.slideKey ? {visualSelection:null,visualDraft:null,visualOriginalText:''} : {}) })),
}));
