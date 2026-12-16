import { ExportButton } from './ExportButton.tsx';
import React from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Settings,
  FileArchive,
  Play,
  Redo2,
  Save,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { hasPendingEdits, useStudioStore } from '../../store/useStudioStore.ts';
import { t } from '../../shared/locales.ts';

interface HeaderBarProps {
  onOpenZipClick: () => void;
  onOpenHtml5Modal: () => void;
  onOpenGuide: () => void;
  onOpenSettings: () => void;
  onShowInspector: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  onOpenZipClick,
  onOpenHtml5Modal,
  onOpenGuide,
  onOpenSettings,
  onShowInspector,
}) => {
  const {
    language,
    activeProject,
    closeProject,
    centerTab,
    activeCodePath,
    openTabs,
    visualDraft, quizDraft, manifestDraft,
    timelineUndoStack,
    timelineRedoStack,
    bottomOpen,
    bottomTab,
    setNotice,
    flushPendingEdits,
    visualDraftUndoStack,
    visualDraftRedoStack,
    textDraftUndoStack,
    textDraftRedoStack,
    quizDraftUndoStack,
    quizDraftRedoStack,
    manifestDraftUndoStack,
    manifestDraftRedoStack,
    undoBusy,
    performUndo,
    performRedo,
    setCenterTab,
    setRightTab,
    reloadPlayer,
  } = useStudioStore();

  const currentTab = openTabs.find((tab) => tab.relPath === activeCodePath);
  const dirty = useStudioStore(hasPendingEdits);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState('');
  const saveButton = React.useRef<HTMLButtonElement>(null);
  const leaveDialog = React.useRef<HTMLDialogElement>(null);
  const timelineOpen = bottomOpen && bottomTab === 'timeline';

  const saveAll = async (leave = false) => {
    if (!activeProject || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const result = await flushPendingEdits(activeProject.project.id);
      if (!result.ok) throw new Error(result.error || 'Không thể lưu thay đổi.');
      if (leave) closeProject();
      setNotice({ type: 'success', text: language === 'vi' ? 'Đã lưu mọi thay đổi.' : 'All changes saved.' });
    } catch (error) {
      const text = (error as Error).message;
      setSaveError(text);
      setNotice({ type: 'error', text });
    } finally {
      setSaving(false);
    }
  };

  React.useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saving]);

  React.useEffect(() => {
    if (!activeProject) return;
    const saveShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey ||
          event.shiftKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (document.querySelector('dialog[open], [role="dialog"]') || saveButton.current?.disabled) return;
      // Numeric timeline fields commit their buffered value on blur.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      saveButton.current?.click();
    };
    window.addEventListener('keydown', saveShortcut);
    return () => window.removeEventListener('keydown', saveShortcut);
  }, [activeProject]);

  const hasDraftUndo =
    (timelineOpen && timelineUndoStack.length > 0) ||
    (centerTab === 'visual' && visualDraftUndoStack.length > 0 && Boolean(visualDraft)) ||
    (centerTab === 'code' && Boolean(currentTab && currentTab.undoStack.length > 0)) ||
    (centerTab === 'text' && textDraftUndoStack.length > 0) ||
    (centerTab === 'quiz' && quizDraftUndoStack.length > 0 && Boolean(quizDraft)) ||
    (centerTab === 'manifest' && manifestDraftUndoStack.length > 0 && Boolean(manifestDraft));

  const hasDraftRedo =
    (timelineOpen && timelineRedoStack.length > 0) ||
    (centerTab === 'visual' && visualDraftRedoStack.length > 0 && Boolean(visualDraft)) ||
    (centerTab === 'code' && Boolean(currentTab && currentTab.redoStack.length > 0)) ||
    (centerTab === 'text' && textDraftRedoStack.length > 0) ||
    (centerTab === 'quiz' && quizDraftRedoStack.length > 0 && Boolean(quizDraft)) ||
    (centerTab === 'manifest' && manifestDraftRedoStack.length > 0 && Boolean(manifestDraft));

  const workspaceUndoState = activeProject?.undoState;
  const canUndoNow = Boolean(activeProject && !undoBusy && (hasDraftUndo || (!dirty && workspaceUndoState?.canUndo)));
  const canRedoNow = Boolean(activeProject && !undoBusy && (hasDraftRedo || (!dirty && workspaceUndoState?.canRedo)));

  const undoTitle = hasDraftUndo
    ? 'Hoàn tác chỉnh sửa hiện tại (Ctrl+Z)'
    : dirty
    ? 'Hãy lưu các thay đổi đang chờ trước khi dùng lịch sử dự án.'
    : workspaceUndoState?.canUndo
    ? `Hoàn tác: ${workspaceUndoState.undoLabel || 'thay đổi gần nhất'} (Ctrl+Z)`
    : 'Chưa có thao tác để hoàn tác (Ctrl+Z)';

  const redoTitle = hasDraftRedo
    ? 'Làm lại chỉnh sửa vừa hoàn tác (Ctrl+Y)'
    : dirty
    ? 'Hãy lưu các thay đổi đang chờ trước khi dùng lịch sử dự án.'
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

        <nav className="flex items-center gap-x-4 gap-y-2 text-sm flex-wrap font-medium text-white/90">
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
    <header className="studio-header flex items-center justify-between gap-4 px-4 py-2 bg-[#006C99] text-white border-b border-[#00587D] select-none">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <img src="/brand/skypec-light.png" alt="SKYPEC" className="hidden sm:block h-7 w-auto shrink-0 object-contain" />
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            if (!hasPendingEdits(useStudioStore.getState())) return closeProject();
            setSaveError('');
            leaveDialog.current?.showModal();
          }}
          aria-label={t(language, 'dashboard')} title={t(language, 'dashboard')}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{t(language, 'dashboard')}</span>
        </button>
        <div className="h-4 w-px bg-white/25 shrink-0" />
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <span className="font-display font-semibold text-sm truncate max-w-[220px]">{proj.courseTitle}</span>
          <span className="text-xs text-white/80 whitespace-nowrap shrink-0">
            · {proj.scormVersion} · {proj.vendorName}
          </span>
        </div>
      </div>

      <dialog ref={leaveDialog} aria-labelledby="leave-heading" aria-modal="true"
        className="m-auto rounded-xl p-5 w-[min(420px,92vw)] bg-[var(--skypec-canvas)] text-[var(--skypec-ink)] shadow-xl backdrop:bg-black/45"
        onCancel={e => { if (saving) e.preventDefault(); }}>
        <h2 id="leave-heading" className="font-semibold text-lg">{language === 'vi' ? 'Lưu thay đổi trước khi rời dự án?' : 'Save changes before leaving?'}</h2>
        <p className="text-sm my-3">{language === 'vi' ? 'Nếu bỏ qua, các chỉnh sửa chưa lưu sẽ bị mất.' : 'Any unsaved edits will be lost.'}</p>
        {saveError && <p role="alert" className="text-red-600 text-sm mb-2">{saveError}</p>}
        <div className="flex flex-wrap justify-end gap-2 text-sm">
          <button disabled={saving} className="px-2 py-2 rounded border" onClick={() => leaveDialog.current?.close()}>{language === 'vi' ? 'Ở lại' : 'Stay'}</button>
          <button disabled={saving} className="px-2 py-2 text-red-600" onClick={closeProject}>{language === 'vi' ? 'Bỏ thay đổi' : 'Discard changes'}</button>
          <button disabled={saving} className="px-3 py-2 rounded bg-[#006C99] text-white" onClick={() => void saveAll(true)}>{language === 'vi' ? 'Lưu và rời' : 'Save and leave'}</button>
        </div>
      </dialog>
      <div className="flex min-w-0 items-center gap-1.5 max-w-[calc(100%-40px)]">
        <button type="button" ref={saveButton} data-testid="save-all" title={t(language, 'save') + ' (Ctrl+S)'} disabled={saving}
          onClick={() => void saveAll()}
          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
            dirty ? 'bg-[#EECD2B] text-[#173549]' : 'bg-white/15 text-white hover:bg-white/25'
          }`}>
          <Save className="w-3.5 h-3.5" />
          {saving ? '…' : t(language, 'save')}{dirty && '*'}
        </button>
        <div className="studio-actions flex items-center gap-1.5 min-w-0 overflow-x-auto">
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
            aria-label={t(language, 'play')} title={t(language, 'play')}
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
            aria-label={t(language, 'validator')} title={t(language, 'validator')}
            type="button"
            onClick={() => setCenterTab('validate_export')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/15 hover:bg-white/25 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{t(language, 'validator')}</span>
          </button>

          <ExportButton projectId={proj.id} label={t(language, 'exportZip')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549] text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50" />

          <button
            aria-label={t(language, 'aiAssistant')} title={t(language, 'aiAssistant')}
            type="button"
            onClick={() => { setRightTab('ai'); onShowInspector(); }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-white/15 hover:bg-white/25 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t(language, 'aiAssistant')}</span>
          </button>

          <button
            aria-label={t(language, 'settings')} title={t(language, 'settings')}
            type="button"
            onClick={onOpenSettings}
            className="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20 text-xs text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 min-[1000px]:hidden" />
            <span>{t(language, 'settings')}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
