import React, { useEffect, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import cssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';
import { AlertTriangle, Save, Search, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';

// Configure local Vite workers so Monaco works 100% offline with zero CDN
if (typeof self !== 'undefined' && !(self as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment) {
  (self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
    getWorker(_: unknown, label: string) {
      if (label === 'json') return new jsonWorker();
      if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
      if (label === 'typescript' || label === 'javascript') return new tsWorker();
      return new editorWorker();
    },
  };
}

function detectLanguageFromPath(relPath: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.ts')) return 'typescript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.xml') || lower.endsWith('.xsd')) return 'xml';
  return 'plaintext';
}

export const MonacoCodeEditor: React.FC = () => {
  const {
    activeProject,
    openTabs,
    activeCodePath,
    darkMode,
    selectCodeTab,
    saveCodeFile,
    closeCodeTab,
    setNotice,
  } = useStudioStore();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const isProgrammaticSetRef = useRef(false);
  const [confirmFormatMinified, setConfirmFormatMinified] = useState(false);

  const activeTab = openTabs.find((t) => t.relPath === activeCodePath);
  const activeFileMeta = activeProject?.files.find((f) => f.relPath === activeCodePath);

  useEffect(() => {
    if (!containerRef.current) return;
    const ed = monaco.editor.create(containerRef.current, {
      value: activeTab?.content ?? '',
      language: activeTab ? detectLanguageFromPath(activeTab.relPath) : 'plaintext',
      theme: darkMode ? 'vs-dark' : 'vs',
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      fontFamily: '"JetBrains Mono", monospace',
      lineNumbers: 'on',
      folding: true,
      wordWrap: 'on',
      tabSize: 2,
    });
    editorRef.current = ed;

    const disposable = ed.onDidChangeModelContent(() => {
      if (isProgrammaticSetRef.current) return;
      const currentPath = useStudioStore.getState().activeCodePath;
      if (currentPath) {
        useStudioStore.getState().updateCodeContent(currentPath, ed.getValue());
      }
    });

    return () => {
      disposable.dispose();
      ed.dispose();
      editorRef.current = null;
    };
    // Mount once per container lifecycle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    monaco.editor.setTheme(darkMode ? 'vs-dark' : 'vs');
  }, [darkMode]);

  useEffect(() => {
    const ed = editorRef.current;
    if (!ed || !activeTab) return;
    const model = ed.getModel();
    if (model) {
      monaco.editor.setModelLanguage(model, detectLanguageFromPath(activeTab.relPath));
      if (ed.getValue() !== activeTab.content) {
        isProgrammaticSetRef.current = true;
        try {
          ed.setValue(activeTab.content);
        } finally {
          isProgrammaticSetRef.current = false;
        }
      }
    }
  }, [activeTab?.relPath, activeTab?.content]);

  const handleFormat = () => {
    if (activeFileMeta?.isMinified && !confirmFormatMinified) {
      setConfirmFormatMinified(true);
      return;
    }
    setConfirmFormatMinified(false);
    editorRef.current?.getAction('editor.action.formatDocument')?.run();
  };

  const handleOpenFind = () => {
    editorRef.current?.getAction('actions.find')?.run();
  };

  if (!activeProject) return null;

  return (
    <div className="flex flex-col h-full bg-[var(--skypec-canvas)]">
      {/* Multi-tab bar */}
      <div className="flex items-center justify-between border-b border-[var(--skypec-border)] bg-[var(--skypec-surface)] px-2 overflow-x-auto">
        <div className="flex items-center gap-1 py-1">
          {openTabs.length === 0 ? (
            <span className="text-xs px-3 py-1 text-[var(--skypec-ink-muted)]">
              Chọn một tệp từ Cấu trúc tệp (Explorer) bên trái để mở trong Monaco Editor.
            </span>
          ) : (
            openTabs.map((tab) => {
              const dirty = tab.content !== tab.savedContent;
              const isActive = tab.relPath === activeCodePath;
              return (
                <div
                  key={tab.relPath}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-t text-xs border-b-2 ${
                    isActive
                      ? 'bg-[var(--skypec-canvas)] border-[#006C99] font-semibold text-[var(--skypec-ink)]'
                      : 'border-transparent text-[var(--skypec-ink-muted)] hover:bg-black/5'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void selectCodeTab(tab.relPath)}
                    className="cursor-pointer whitespace-nowrap"
                  >
                    {tab.relPath.split('/').pop()}
                    {dirty ? ' *' : ''}
                  </button>
                  <button
                    type="button"
                    aria-label={`Đóng tab ${tab.relPath}`}
                    onClick={() => closeCodeTab(tab.relPath)}
                    className="hover:text-[#B91C1C] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {activeTab && (
          <div className="flex items-center gap-2 py-1 shrink-0">
            <button
              type="button"
              onClick={handleOpenFind}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--skypec-border)] text-xs hover:bg-black/5 cursor-pointer"
            >
              <Search className="w-3 h-3" />
              <span>Tìm / Thay thế</span>
            </button>
            <button
              type="button"
              onClick={handleFormat}
              className="px-2 py-1 rounded border border-[var(--skypec-border)] text-xs hover:bg-black/5 cursor-pointer"
            >
              Format mã
            </button>
            <button
              type="button"
              onClick={() => saveCodeFile(activeProject.project.id, activeTab.relPath)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#006C99] text-white text-xs font-semibold hover:bg-[#00587D] cursor-pointer"
            >
              <Save className="w-3 h-3" />
              <span>Lưu tệp</span>
            </button>
          </div>
        )}
      </div>

      {/* Minified warning */}
      {confirmFormatMinified && activeTab && (
        <div className="px-4 py-2 bg-[#FEF3C7] text-[#92400E] border-b border-[#F59E0B] text-xs flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <AlertTriangle className="w-4 h-4" />
            Tệp này đang được nén (minified). Format tự động có thể làm thay đổi lớn trên diff. Bạn vẫn muốn format?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmFormatMinified(false)}
              className="px-2 py-0.5 rounded border border-[#92400E]/30 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmFormatMinified(false);
                editorRef.current?.getAction('editor.action.formatDocument')?.run();
                setNotice({ type: 'info', text: 'Đã format mã nguồn theo xác nhận.' });
              }}
              className="px-2 py-0.5 rounded bg-[#92400E] text-white cursor-pointer"
            >
              Xác nhận Format
            </button>
          </div>
        </div>
      )}

      <div ref={containerRef} className="flex-1 min-h-0 w-full" />
    </div>
  );
};
