import { ExportButton } from './ExportButton.tsx';
import React from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileArchive,
  Play,
  Redo2,
  Save,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { isVisualDraftDirty, useStudioStore } from '../../store/useStudioStore.ts';
import { t } from '../../shared/locales.ts';

interface HeaderBarProps {
  onOpenZipClick: () => void;
  onOpenHtml5Modal: () => void;
  onOpenGuide: () => void;
  onOpenSettings: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  onOpenZipClick,
  onOpenHtml5Modal,
  onOpenGuide,
  onOpenSettings,
}) => {
  const {
    language,
    activeProject,
    closeProject,
    centerTab,
    activeCodePath,
    openTabs,
    textDrafts,
    quizDraft,
    manifestDraft,
    visualSelection,
    visualDraft,
    visualDraftUndoStack,
    visualDraftRedoStack,
    textDraftUndoStack,
    textDraftRedoStack,
    quizDraftUndoStack,
    quizDraftRedoStack,
    manifestDraftUndoStack,
    manifestDraftRedoStack,
    undoBusy,
    saveCodeFile,
    saveTextDrafts,
    saveQuizFiles,
    saveManifestDraft,
    commitVisualDraft,
    performUndo,
    performRedo,
    setCenterTab,
    setRightTab,
    reloadPlayer,
  } = useStudioStore();

  const currentTab = openTabs.find((tab) => tab.relPath === activeCodePath);
  const hasUnsavedCode = Boolean(currentTab && currentTab.content !== currentTab.savedContent);
  const hasUnsavedVisual = Boolean(visualSelection && isVisualDraftDirty(visualDraft));
  const hasUnsavedText = Boolean(
    activeProject?.textSegments.some((seg) => textDrafts[seg.id] !== undefined && textDrafts[seg.id] !== seg.currentText)
  );
  const hasUnsavedQuiz = Boolean(
    activeProject && quizDraft?.projectId === activeProject.project.id && quizDraft.dirtyFiles.length > 0
  );
  const hasUnsavedManifest = Boolean(
    activeProject && manifestDraft?.projectId === activeProject.project.id && manifestDraft.dirty
  );

  const hasDraftUndo =
    (centerTab === 'visual' && visualDraftUndoStack.length > 0 && Boolean(visualDraft)) ||
    (centerTab === 'code' && Boolean(currentTab && currentTab.undoStack.length > 0)) ||
    (centerTab === 'text' && textDraftUndoStack.length > 0) ||
    (centerTab === 'quiz' && quizDraftUndoStack.length > 0 && Boolean(quizDraft)) ||
    (centerTab === 'manifest' && manifestDraftUndoStack.length > 0 && Boolean(manifestDraft));

  const hasDraftRedo =
    (centerTab === 'visual' && visualDraftRedoStack.length > 0 && Boolean(visualDraft)) ||
    (centerTab === 'code' && Boolean(currentTab && currentTab.redoStack.length > 0)) ||
    (centerTab === 'text' && textDraftRedoStack.length > 0) ||
    (centerTab === 'quiz' && quizDraftRedoStack.length > 0 && Boolean(quizDraft)) ||
    (centerTab === 'manifest' && manifestDraftRedoStack.length > 0 && Boolean(manifestDraft));

  const workspaceUndoState = activeProject?.undoState;
  const canUndoNow = Boolean(activeProject && !undoBusy && (hasDraftUndo || workspaceUndoState?.canUndo));
  const canRedoNow = Boolean(activeProject && !undoBusy && (hasDraftRedo || workspaceUndoState?.canRedo));

  const undoTitle = hasDraftUndo
    ? 'Hoàn tác chỉnh sửa hiện tại (Ctrl+Z)'
    : workspaceUndoState?.canUndo
    ? `Hoàn tác: ${workspaceUndoState.undoLabel || 'thay đổi gần nhất'} (Ctrl+Z)`
    : 'Chưa có thao tác để hoàn tác (Ctrl+Z)';

  const redoTitle = hasDraftRedo
    ? 'Làm lại chỉnh sửa vừa hoàn tác (Ctrl+Y)'
    : workspaceUndoState?.canRedo
    ? `Làm lại: ${workspaceUndoState.redoLabel || 'thao tác vừa hoàn tác'} (Ctrl+Y)`
    : 'Chưa có thao tác để làm lại (Ctrl+Y)';

  if (!activeProject) {
    // Clean 3-zone Top Bar Contract on Dashboard
    return (
      <header className="flex items-center justify-between gap-4 flex-wrap px-6 py-3.5 bg-[#006C99] text-white border-b border-[#00587D]">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
          }}
          className="flex items-center gap-3 shrink-0 text-white"
        >
          <img src="/brand/skypec-light.png" alt="SKYPEC – Vietnam Air Petro" className="h-10 w-auto object-contain" />
          <span className="border-l border-white/30 pl-3 leading-tight"><span className="block font-display text-sm font-bold tracking-wide">SCORM STUDIO</span><span className="block text-[10px] text-white/80">E-LEARNING · 2.0</span></span>
        </a>

        <nav className="hidden lg:flex items-center gap-4 text-sm font-medium text-white/90">
          <button
            type="button"
            onClick={closeProject}
            className="hover:text-[#EECD2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t(language, 'dashboard')}
          </button>
          <button
            type="button"
            onClick={onOpenHtml5Modal}
            className="hover:text-[#EECD2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t(language, 'createNewHtml5Scorm')}
          </button>
          <button
            type="button"
            onClick={onOpenGuide}
            className="hover:text-[#EECD2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t(language, 'guide')}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="hover:text-[#EECD2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t(language, 'settings')}
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenZipClick}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549] font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileArchive className="w-4 h-4" />
            <span>{t(language, 'openZip')}</span>
          </button>
        </div>
      </header>
    );
  }

  // IDE Studio Workspace Toolbar
  const proj = activeProject.project;
  return (
    <header className="flex items-center justify-between gap-4 px-4 py-2 bg-[#006C99] text-white border-b border-[#00587D] select-none">
      <div className="flex items-center gap-3 min-w-0">
        <img src="/brand/skypec-light.png" alt="SKYPEC" className="hidden sm:block h-7 w-auto shrink-0 object-contain" />
        <button
          type="button"
          onClick={closeProject}
          aria-label="Quay lại Bảng điều khiển"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{t(language, 'dashboard')}</span>
        </button>
        <div className="h-4 w-px bg-white/25 shrink-0" />
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display font-semibold text-sm truncate max-w-[220px]">{proj.courseTitle}</span>
          <span className="text-xs text-white/80 whitespace-nowrap shrink-0">
            · {proj.scormVersion} · {proj.vendorName}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
        {((centerTab === 'code' && currentTab) ||
          (centerTab === 'visual' && visualSelection && visualDraft) ||
          centerTab === 'text' ||
          centerTab === 'quiz' ||
          centerTab === 'manifest') && (() => {
          const isDirty =
            centerTab === 'code'
              ? hasUnsavedCode
              : centerTab === 'visual'
              ? hasUnsavedVisual
              : centerTab === 'text'
              ? hasUnsavedText
              : centerTab === 'quiz'
              ? hasUnsavedQuiz
              : hasUnsavedManifest;

          const handleHeaderSave = () => {
            if (centerTab === 'code' && currentTab) {
              void saveCodeFile(proj.id, currentTab.relPath);
            } else if (centerTab === 'visual') {
              void commitVisualDraft();
            } else if (centerTab === 'text') {
              void saveTextDrafts();
            } else if (centerTab === 'quiz') {
              void saveQuizFiles();
            } else if (centerTab === 'manifest') {
              void saveManifestDraft();
            }
          };

          return (
            <button
              type="button"
              onClick={handleHeaderSave}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                isDirty
                  ? 'bg-[#EECD2B] text-[#173549] hover:bg-[#DFBE1D]'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isDirty ? `${t(language, 'save')}*` : t(language, 'save')}</span>
            </button>
          );
        })()}

        <div className="inline-flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void performUndo()}
            disabled={!canUndoNow}
            title={undoTitle}
            aria-label={`${t(language, 'undo')} (Ctrl+Z)`}
            data-testid="studio-undo-btn"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>{t(language, 'undo')}</span>
          </button>
          <button
            type="button"
            onClick={() => void performRedo()}
            disabled={!canRedoNow}
            title={redoTitle}
            aria-label={`${t(language, 'redo')} (Ctrl+Y)`}
            data-testid="studio-redo-btn"
            className="p-1.5 rounded bg-white/10 hover:bg-white/20 disabled:opacity-40 disabled:cursor-not-allowed text-white shrink-0 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setCenterTab('player');
            reloadPlayer();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/15 hover:bg-white/25 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{t(language, 'play')}</span>
        </button>

        <button
          type="button"
          onClick={() => setCenterTab('validate_export')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/15 hover:bg-white/25 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{t(language, 'validator')}</span>
        </button>

        <ExportButton projectId={proj.id} label={t(language, 'exportZip')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549] text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50" />

        <button
          type="button"
          onClick={() => setRightTab('ai')}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-white/15 hover:bg-white/25 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{t(language, 'aiAssistant')}</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20 text-xs text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          {t(language, 'settings')}
        </button>
      </div>
    </header>
  );
};
