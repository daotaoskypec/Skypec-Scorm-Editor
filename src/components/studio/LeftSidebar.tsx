import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Copy,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  HelpCircle,
  Image as ImageIcon,
  Pencil,
  Search,
  Trash2,
  Type,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { t } from '../../shared/locales.ts';
import { ManifestItem } from '../../shared/types.ts';

export const LeftSidebar: React.FC = () => {
  const {
    language,
    activeProject,
    leftTab,
    setLeftTab,
    setCenterTab,
    openFileInCodeEditor,
    activeScoId,
    setActiveScoId,
    setActiveProjectPayload,
    currentSlideContext,
    setNotice,
  } = useStudioStore();

  const [fileQuery, setFileQuery] = useState('');
  const [extFilter, setExtFilter] = useState('all');
  const [newFileName, setNewFileName] = useState('');
  const [showNewFileInput, setShowNewFileInput] = useState(false);

  const files = activeProject?.files ?? [];

  const filteredFiles = useMemo(() => {
    return files.filter((f) => {
      if (f.isDirectory) return false;
      const q = fileQuery.trim().toLowerCase();
      const matchQ = !q || f.relPath.toLowerCase().includes(q);
      const matchExt =
        extFilter === 'all' ||
        (extFilter === 'html' && (f.ext === '.html' || f.ext === '.htm')) ||
        (extFilter === 'code' && ['.js', '.css', '.xml', '.json'].includes(f.ext)) ||
        (extFilter === 'media' && ['.jpg', '.jpeg', '.png', '.gif', '.svg', '.mp3', '.mp4'].includes(f.ext));
      return matchQ && matchExt;
    });
  }, [files, fileQuery, extFilter]);

  if (!activeProject) return null;
  const projId = activeProject.project.id;

  const manageFile = async (action: 'create' | 'rename' | 'copy' | 'delete', relPath: string, newPath?: string) => {
    try {
      const res = await fetch(`/api/projects/${projId}/files/manage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, relPath, newPath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Thao tác tệp thất bại');
      setActiveProjectPayload(data);
      setNotice({ type: 'success', text: `Đã thực hiện ${action} trên ${relPath}` });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    }
  };

  const renderScoTree = (items: ManifestItem[], depth = 0) =>
    items.map((item) => (
      <div key={item.identifier} style={{ paddingLeft: `${depth * 12}px` }}>
        <button
          type="button"
          onClick={() => {
            if (item.launchUrl) {
              setActiveScoId(item.identifier);
              setCenterTab('player');
            }
          }}
          className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center justify-between gap-2 cursor-pointer ${
            activeScoId === item.identifier
              ? 'bg-[#EECD2B]/40 font-semibold text-[#173549]'
              : 'hover:bg-black/5 text-[var(--skypec-ink)]'
          }`}
        >
          <span className="truncate">{item.title}</span>
          {item.scormType && (
            <span className="text-[10px] font-mono uppercase text-[var(--skypec-ink-muted)] shrink-0">
              {item.scormType}
            </span>
          )}
        </button>
        {item.children.length > 0 && renderScoTree(item.children, depth + 1)}
      </div>
    ));

  return (
    <aside className="w-[248px] shrink-0 border-r border-[var(--skypec-border)] bg-[var(--skypec-surface)] flex flex-col min-h-0">
      {/* Navigation Tab Strip */}
      <div className="grid grid-cols-5 border-b border-[var(--skypec-border)] bg-[var(--skypec-canvas)]">
        {[
          { id: 'explorer' as const, icon: FolderOpen, label: t(language, 'explorer'), short: language === 'vi' ? 'Tệp' : 'Files', center: null },
          { id: 'outline' as const, icon: BookOpen, label: t(language, 'outline'), short: 'SCO', center: null },
          { id: 'text' as const, icon: Type, label: t(language, 'textEditor'), short: language === 'vi' ? 'Chữ' : 'Text', center: 'text' as const },
          { id: 'media' as const, icon: ImageIcon, label: t(language, 'mediaManager'), short: 'Media', center: 'media' as const },
          { id: 'quiz' as const, icon: HelpCircle, label: t(language, 'quizEditor'), short: 'Quiz', center: 'quiz' as const },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = leftTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              title={tab.label}
              aria-label={tab.label}
              onClick={() => {
                setLeftTab(tab.id);
                if (tab.center) setCenterTab(tab.center);
              }}
              className={`py-2.5 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium border-b-2 cursor-pointer ${
                active
                  ? 'border-[#006C99] text-[#006C99] bg-[#E6F2F7]/50'
                  : 'border-transparent text-[var(--skypec-ink-muted)] hover:text-[var(--skypec-ink)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="whitespace-nowrap">{tab.short}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {leftTab === 'explorer' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--skypec-ink)]">
                {t(language, 'explorer')} ({filteredFiles.length})
              </span>
              <button
                type="button"
                aria-label="Tạo tệp mới"
                onClick={() => setShowNewFileInput((v) => !v)}
                className="p-1 rounded hover:bg-black/5 text-[#006C99] cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" />
              </button>
            </div>

            {showNewFileInput && (
              <div className="flex items-center gap-1">
                <input
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  placeholder="vd: shared/note.txt"
                  className="flex-1 px-2 py-1 text-xs rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (newFileName.trim()) {
                      manageFile('create', newFileName.trim());
                      setNewFileName('');
                      setShowNewFileInput(false);
                    }
                  }}
                  className="px-2 py-1 text-xs rounded bg-[#006C99] text-white cursor-pointer"
                >
                  Tạo
                </button>
              </div>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--skypec-ink-muted)]" />
              <input
                type="search"
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                placeholder="Lọc đường dẫn tệp..."
                aria-label="Lọc đường dẫn tệp"
                className="w-full pl-8 pr-2 py-1 text-xs rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
              />
            </div>

            <div className="flex items-center gap-1">
              {(['all', 'html', 'code', 'media'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setExtFilter(f)}
                  className={`px-2 py-0.5 text-[11px] rounded cursor-pointer ${
                    extFilter === f ? 'bg-[#006C99] text-white' : 'bg-black/5 text-[var(--skypec-ink-muted)]'
                  }`}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>

            <ul className="space-y-0.5">
              {filteredFiles.map((f) => (
                <li
                  key={f.id}
                  className="group flex items-center justify-between gap-1 px-2 py-1 rounded hover:bg-black/5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        ['.html', '.htm', '.xml', '.js', '.css', '.json', '.txt', '.vtt', '.srt', '.svg'].includes(
                          f.ext
                        )
                      ) {
                        openFileInCodeEditor(projId, f.relPath);
                      } else {
                        setCenterTab('media');
                      }
                    }}
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-[#006C99] shrink-0" />
                    <span className="truncate">{f.relPath}</span>
                  </button>
                  <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title="Nhân bản tệp"
                      aria-label={`Nhân bản ${f.relPath}`}
                      onClick={() => manageFile('copy', f.relPath, `${f.relPath}.bak`)}
                      className="p-0.5 hover:text-[#006C99] cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Đổi tên"
                      aria-label={`Đổi tên ${f.relPath}`}
                      onClick={() => {
                        const target = window.prompt('Đường dẫn mới:', f.relPath);
                        if (target && target !== f.relPath) manageFile('rename', f.relPath, target);
                      }}
                      className="p-0.5 hover:text-[#006C99] cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Xóa tệp"
                      aria-label={`Xóa ${f.relPath}`}
                      onClick={() => manageFile('delete', f.relPath)}
                      className="p-0.5 hover:text-[#B91C1C] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}

        {leftTab === 'outline' && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[var(--skypec-ink)]">
              Cây Mục lục SCO ({activeProject.project.scoCount})
            </h3>
            {activeProject.manifest?.organizations.map((org) => (
              <div key={org.identifier} className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#006C99] py-1">
                  <Folder className="w-3.5 h-3.5" />
                  <span className="truncate">{org.title}</span>
                </div>
                {renderScoTree(org.items, 1)}
              </div>
            ))}
          </div>
        )}

        {(leftTab === 'text' || leftTab === 'media' || leftTab === 'quiz') && (
          <div className="space-y-2 text-xs text-[var(--skypec-ink-muted)]">
            <p className="font-semibold text-[var(--skypec-ink)]">
              {leftTab === 'text'
                ? `${activeProject.textSegments.length} đoạn văn bản đã trích xuất`
                : leftTab === 'media'
                ? currentSlideContext
                  ? `${currentSlideContext.mediaItems.length} media/voice trong slide đang mở`
                  : 'Chưa mở slide trong Trực quan'
                : `${activeProject.quizItems.length} câu hỏi nhận diện được`}
            </p>
            <p>Vùng làm việc chính bên phải đang mở trình biên tập tương ứng để bạn chỉnh sửa trực tiếp.</p>
          </div>
        )}
      </div>
    </aside>
  );
};
