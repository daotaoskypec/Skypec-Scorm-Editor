import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  FileCode,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  PanelLeft,
  PanelRight,
  Play,
  ShieldCheck,
  Type,
  X,
} from 'lucide-react';
import { type CenterTab, hasPendingEdits, useStudioStore } from './store/useStudioStore.ts';
import { t } from './shared/locales.ts';
import { scheduleVaultSnapshotSync } from './core/session/browserProjectVault.ts';
import { HeaderBar } from './components/common/HeaderBar.tsx';
import { CreateHtml5Modal, GuideModal, SettingsModal } from './components/common/Modals.tsx';
import { DashboardView } from './components/dashboard/DashboardView.tsx';
import { LeftSidebar } from './components/studio/LeftSidebar.tsx';
import { PlayerStage } from './components/studio/PlayerStage.tsx';
import { MonacoCodeEditor } from './components/editor/MonacoCodeEditor.tsx';
import { ManifestEditor } from './components/studio/ManifestEditor.tsx';
import {
  MediaManagerPanel,
  QuizEditorPanel,
  TextContentPanel,
} from './components/studio/TextMediaQuizPanels.tsx';
import { ValidatorConverterPanel } from './components/studio/ValidatorConverterPanel.tsx';
import { RightInspector } from './components/studio/RightInspector.tsx';
import { BottomDrawer } from './components/studio/BottomDrawer.tsx';

export default function App() {
  const {
    language,
    darkMode,
    activeProject,
    loadingProject,
    centerTab,
    setCenterTab,
    currentSlideContext,
    fetchProjects,
    bootstrapWorkspaceSession,
    openProject,
    notice,
    setNotice,
  } = useStudioStore();
  const dirty = useStudioStore(hasPendingEdits);
  const autoSaveDraftSig = useStudioStore((s) => {
    if (!s.activeProject) return '';
    return [
      s.activeProject.project.id,
      s.timelineDirty ? JSON.stringify(s.timelineDraft) : '',
      s.pendingTimelines.length,
      s.visualDraft ? JSON.stringify(s.visualDraft.changedStyles) + (s.visualDraft.textModified ? s.visualDraft.textContent : '') : '',
      JSON.stringify(s.textDrafts),
      s.quizDraft ? `${s.quizDraft.dirtyFiles.join(',')}:${s.quizDraft.items.length}` : '',
      s.manifestDraft?.dirty ? `${s.manifestDraft.mode}:${s.manifestDraft.xmlDraft.length}` : '',
      s.openTabs.map((t) => `${t.relPath}:${t.content !== t.savedContent ? t.content.length : 0}`).join('|'),
    ].join('::');
  });

  const [width, setWidth] = useState(window.innerWidth);
  const [leftPreference, setLeftPreference] = useState<boolean>();
  const [rightPreference, setRightPreference] = useState<boolean>();
  const compact = width < 1000;
  const leftOpen = leftPreference ?? (width >= (centerTab === 'visual' ? 1700 : 1200));
  const rightOpen = rightPreference ?? !compact;
  const toggleRight = (open: boolean) => {
    setRightPreference(open);
    if (compact && open) setLeftPreference(false);
  };

  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    setLeftPreference(undefined);
    setRightPreference(undefined);
  }, [compact, activeProject?.project.id]);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    document.documentElement.lang = language;
  }, [darkMode, language]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [html5ModalOpen, setHtml5ModalOpen] = useState(false);

  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      if (guideOpen || settingsOpen || html5ModalOpen) {
        setGuideOpen(false);
        setSettingsOpen(false);
        setHtml5ModalOpen(false);
      } else if (compact && !document.querySelector('[role="dialog"]')) {
        setLeftPreference(false);
        setRightPreference(false);
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [compact, guideOpen, settingsOpen, html5ModalOpen]);

  useEffect(() => {
    void bootstrapWorkspaceSession();
  }, [bootstrapWorkspaceSession]);

  // Debounced auto-save when pending edits exist and user pauses interaction
  useEffect(() => {
    if (!activeProject || !dirty) return;
    let pointerDown = false;
    const onDown = () => {
      pointerDown = true;
    };
    const onUp = () => {
      pointerDown = false;
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);

    const timer = setTimeout(() => {
      if (pointerDown || document.querySelector('dialog[open], [role="dialog"]')) return;
      const st = useStudioStore.getState();
      if (st.activeProject && hasPendingEdits(st)) {
        void st.flushPendingEdits(st.activeProject.project.id);
      }
    }, 2800);

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') return;
      if (pointerDown || document.querySelector('dialog[open], [role="dialog"]')) return;
      const st = useStudioStore.getState();
      if (st.activeProject && hasPendingEdits(st)) {
        void st.flushPendingEdits(st.activeProject.project.id);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activeProject, dirty, autoSaveDraftSig]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice, setNotice]);

  useEffect(() => {
    if (!activeProject || guideOpen || settingsOpen || html5ModalOpen) return;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = (e.key || '').toLowerCase();
      if (key !== 'z' && key !== 'y') return;

      const target = e.target as HTMLElement | null;
      if (target) {
        if (target.closest('.monaco-editor') || target.closest('[role="dialog"], [aria-modal="true"]')) {
          return;
        }
        const tag = target.tagName;
        const inputType = tag === 'INPUT' ? ((target as HTMLInputElement).type || 'text').toLowerCase() : '';
        const textInputTypes = new Set([
          'text',
          'search',
          'url',
          'email',
          'number',
          'password',
          'tel',
          'date',
          'datetime-local',
          'time',
        ]);
        if (
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable ||
          (tag === 'INPUT' && textInputTypes.has(inputType))
        ) {
          return;
        }
      }

      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }

      const state = useStudioStore.getState();
      if (!state.activeProject || state.undoBusy) return;

      e.preventDefault();
      if (key === 'y' || (key === 'z' && e.shiftKey)) {
        void state.performRedo();
      } else {
        void state.performUndo();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [activeProject, guideOpen, settingsOpen, html5ModalOpen]);

  const centerTabs: Array<{ id: CenterTab; label: string; icon: typeof Play }> = [
    { id: 'player', label: language === 'vi' ? 'Chạy thử' : 'Player', icon: Play },
    { id: 'visual', label: language === 'vi' ? 'Trực quan' : 'Visual', icon: Layers },
    { id: 'code', label: language === 'vi' ? 'Mã nguồn' : 'Code', icon: Code2 },
    { id: 'manifest', label: 'Manifest', icon: FileCode },
    { id: 'text', label: language === 'vi' ? 'Văn bản' : 'Text', icon: Type },
    { id: 'media', label: 'Media', icon: ImageIcon },
    { id: 'quiz', label: 'Quiz', icon: HelpCircle },
    { id: 'validate_export', label: language === 'vi' ? 'Kiểm tra & Xuất' : 'Validate & Export', icon: ShieldCheck },
  ];

  return (
    <div className="h-dvh flex flex-col bg-[var(--skypec-surface)] text-[var(--skypec-ink)] overflow-hidden">
      <HeaderBar
        onShowInspector={() => toggleRight(true)}
        onOpenZipClick={() => fileInputRef.current?.click()}
        onOpenHtml5Modal={() => setHtml5ModalOpen(true)}
        onOpenGuide={() => setGuideOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {notice && (
        <div
          role="status"
          className={`px-4 py-2 text-xs font-medium flex items-center justify-between border-b ${
            notice.type === 'error'
              ? 'bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]'
              : notice.type === 'success'
              ? 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]'
              : 'bg-[#E6F2F7] text-[#006C99] border-[#B8D8E6]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{notice.text}</span>
          </span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Đóng thông báo" className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!activeProject ? (
        <DashboardView fileInputRef={fileInputRef} onOpenHtml5Modal={() => setHtml5ModalOpen(true)} />
      ) : loadingProject ? (
        <div className="flex-1 flex items-center justify-center text-sm text-[var(--skypec-ink-muted)]">
          Đang tải workspace SCORM...
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="relative flex-1 flex min-h-0 overflow-hidden">
            {compact && (leftOpen || rightOpen) && (
              <button aria-label="Đóng bảng bên" className="absolute inset-0 z-40 bg-black/30"
                onClick={() => { setLeftPreference(false); setRightPreference(false); }} />
            )}
            <div id="file-panel" hidden={!leftOpen} className="studio-pane left-0">
              <LeftSidebar />
            </div>

            {/* Center Workbench */}
            <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-[var(--skypec-canvas)]">
              <div className="workbench-tabs flex items-center px-1 border-b border-[var(--skypec-border)] bg-[var(--skypec-surface)] shrink-0">
                <button className="pane-toggle" aria-controls="file-panel" aria-expanded={leftOpen}
                  title={leftOpen ? 'Thu gọn bảng tệp' : 'Mở bảng tệp'} onClick={() => {
                    setLeftPreference(!leftOpen);
                    if (compact) setRightPreference(false);
                  }}><PanelLeft size={17} /></button>
                <div className="flex flex-1 min-w-0 overflow-x-auto">
                {centerTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = centerTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCenterTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        active
                          ? 'border-[#006C99] bg-[var(--skypec-canvas)] text-[#006C99] font-semibold'
                          : 'border-transparent text-[var(--skypec-ink-muted)] hover:text-[var(--skypec-ink)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
                </div>
                <button className="pane-toggle" aria-controls="inspector-panel" aria-expanded={rightOpen}
                  title={rightOpen ? 'Thu gọn bảng thuộc tính' : 'Mở bảng thuộc tính'}
                  onClick={() => toggleRight(!rightOpen)}><PanelRight size={17} /></button>
              </div>

              <div className="flex-1 min-h-0 overflow-hidden">
                {centerTab === 'player' && <PlayerStage visualMode={false} />}
                {(centerTab === 'visual' || (centerTab === 'media' && Boolean(currentSlideContext))) && (
                  <PlayerStage visualMode={true} hidden={centerTab !== 'visual'} />
                )}
                {centerTab === 'code' && <MonacoCodeEditor />}
                {centerTab === 'manifest' && <ManifestEditor />}
                {centerTab === 'text' && <TextContentPanel />}
                {centerTab === 'media' && <MediaManagerPanel />}
                {centerTab === 'quiz' && <QuizEditorPanel />}
                {centerTab === 'validate_export' && <ValidatorConverterPanel />}
              </div>
            </main>

            <div id="inspector-panel" hidden={!rightOpen} className="studio-pane right-0">
              <RightInspector />
            </div>
          </div>

          <BottomDrawer />
        </div>
      )}

      <GuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <CreateHtml5Modal
        open={html5ModalOpen}
        onClose={() => setHtml5ModalOpen(false)}
        onCreated={async (id) => {
          await fetchProjects();
          await openProject(id);
          const created = useStudioStore.getState().activeProject?.project;
          if (created) scheduleVaultSnapshotSync(created, 200);
        }}
      />
    </div>
  );
}
