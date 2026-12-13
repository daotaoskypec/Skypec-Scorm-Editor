import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  FileAudio,
  FileCode2,
  FileImage,
  FilePlus2,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  HelpCircle,
  Image as ImageIcon,
  Lock,
  Pencil,
  Search,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { t } from '../../shared/locales.ts';
import { ManifestItem, ProjectFileEntry } from '../../shared/types.ts';
import { ConfirmDialog, PromptDialog } from '../common/Modals.tsx';
import { flattenScos } from '../../core/manifest/manifestParser.ts';

interface ExplorerTreeNode {
  name: string;
  relPath: string;
  isDirectory: boolean;
  entry?: ProjectFileEntry;
  children: ExplorerTreeNode[];
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function suggestCopyPath(relPath: string, isDirectory: boolean): string {
  if (isDirectory) return `${relPath}_copy`;
  const lastSlash = relPath.lastIndexOf('/');
  const dir = lastSlash >= 0 ? relPath.slice(0, lastSlash + 1) : '';
  const base = lastSlash >= 0 ? relPath.slice(lastSlash + 1) : relPath;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx > 0) {
    return `${dir}${base.slice(0, dotIdx)}_copy${base.slice(dotIdx)}`;
  }
  return `${dir}${base}_copy`;
}

function buildExplorerTree(entries: ProjectFileEntry[]): ExplorerTreeNode[] {
  const roots: ExplorerTreeNode[] = [];
  const nodeMap = new Map<string, ExplorerTreeNode>();

  const ensureNode = (relPath: string, isDirectory: boolean, entry?: ProjectFileEntry): ExplorerTreeNode => {
    const existing = nodeMap.get(relPath);
    if (existing) {
      if (entry) existing.entry = entry;
      if (isDirectory) existing.isDirectory = true;
      return existing;
    }
    const parts = relPath.split('/');
    const name = parts[parts.length - 1] || relPath;
    const node: ExplorerTreeNode = { name, relPath, isDirectory, entry, children: [] };
    nodeMap.set(relPath, node);
    if (parts.length === 1) {
      roots.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureNode(parentPath, true);
      if (!parent.children.some((c) => c.relPath === relPath)) {
        parent.children.push(node);
      }
    }
    return node;
  };

  for (const f of entries) {
    ensureNode(f.relPath, f.isDirectory, f);
  }

  const sortNodes = (list: ExplorerTreeNode[]) => {
    list.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name, 'vi');
    });
    for (const n of list) {
      if (n.children.length > 0) sortNodes(n.children);
    }
  };
  sortNodes(roots);
  return roots;
}

export const LeftSidebar: React.FC = () => {
  const {
    language,
    activeProject,
    leftTab,
    setLeftTab,
    setCenterTab,
    openFileInCodeEditor,
    activeScoId,
    activeCodePath,
    setActiveScoId,
    setActiveProjectPayload,
    syncAfterFileDelete,
    syncAfterFileRename,
    bumpPlayerKey,
    currentSlideContext,
    setNotice,
  } = useStudioStore();

  const [fileQuery, setFileQuery] = useState('');
  const [extFilter, setExtFilter] = useState<'all' | 'html' | 'code' | 'media'>('all');
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});
  const [selectedDir, setSelectedDir] = useState<string>('');
  const [busyFileAction, setBusyFileAction] = useState(false);

  const [promptState, setPromptState] = useState<
    | { mode: 'create_file'; initialValue: string }
    | { mode: 'create_folder'; initialValue: string }
    | { mode: 'rename'; relPath: string; isDirectory: boolean; initialValue: string }
    | { mode: 'copy'; relPath: string; isDirectory: boolean; initialValue: string }
    | null
  >(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    relPath: string;
    isDirectory: boolean;
    manifestWarning?: string;
  } | null>(null);

  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const files = activeProject?.files ?? [];
  const manifestRel = (activeProject?.project.manifestPath || 'imsmanifest.xml')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');

  const scoLaunchSet = useMemo(() => {
    const set = new Set<string>();
    if (!activeProject?.manifest) return set;
    for (const sco of flattenScos(activeProject.manifest.organizations)) {
      if (sco.launchUrl) set.add(sco.launchUrl.split('?')[0].toLowerCase());
    }
    return set;
  }, [activeProject?.manifest]);

  const manifestReferencedPaths = useMemo(() => {
    const refs = new Set<string>();
    if (!activeProject?.manifest) return refs;
    for (const res of activeProject.manifest.resources) {
      if (res.href) refs.add(res.href.split('?')[0].replace(/^\.\//, '').toLowerCase());
      for (const f of res.files) {
        refs.add(f.split('?')[0].replace(/^\.\//, '').toLowerCase());
      }
    }
    return refs;
  }, [activeProject?.manifest]);

  const filteredFlatFiles = useMemo(() => {
    return files.filter((f) => {
      if (f.isDirectory) return false;
      const q = fileQuery.trim().toLowerCase();
      const matchQ = !q || f.relPath.toLowerCase().includes(q);
      const matchExt =
        extFilter === 'all' ||
        (extFilter === 'html' && (f.ext === '.html' || f.ext === '.htm')) ||
        (extFilter === 'code' && ['.js', '.css', '.xml', '.json', '.txt'].includes(f.ext)) ||
        (extFilter === 'media' &&
          ['.jpg', '.jpeg', '.png', '.gif', '.svg', '.webp', '.mp3', '.wav', '.ogg', '.mp4', '.webm', '.vtt', '.srt'].includes(
            f.ext
          ));
      return matchQ && matchExt;
    });
  }, [files, fileQuery, extFilter]);

  const treeNodes = useMemo(() => buildExplorerTree(files), [files]);

  const textFileGroups = useMemo(() => {
    const map = new Map<string, number>();
    for (const seg of activeProject?.textSegments ?? []) {
      map.set(seg.filePath, (map.get(seg.filePath) ?? 0) + 1);
    }
    return Array.from(map.entries());
  }, [activeProject?.textSegments]);

  if (!activeProject) return null;
  const projId = activeProject.project.id;

  const isManifestProtected = (relPath: string, isDirectory: boolean) => {
    const norm = relPath.toLowerCase();
    const mNorm = manifestRel.toLowerCase();
    if (norm === mNorm) return true;
    if (isDirectory && mNorm.startsWith(`${norm}/`)) return true;
    return false;
  };

  const getManifestWarningForDelete = (relPath: string, isDirectory: boolean): string | undefined => {
    const norm = relPath.toLowerCase();
    const hits = Array.from(manifestReferencedPaths).filter((ref) =>
      isDirectory ? ref === norm || ref.startsWith(`${norm}/`) : ref === norm
    );
    if (hits.length > 0) {
      return `Tệp/thư mục này đang được khai báo trong imsmanifest.xml (${hits.slice(0, 2).join(', ')}). Khi xóa, hệ thống sẽ tự động dọn bỏ tham chiếu khỏi manifest.`;
    }
    return undefined;
  };

  const manageFile = async (
    action: 'create' | 'rename' | 'copy' | 'delete',
    relPath: string,
    options?: { newPath?: string; isDirectory?: boolean; content?: string }
  ) => {
    setBusyFileAction(true);
    try {
      const res = await fetch(`/api/projects/${projId}/files/manage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          relPath,
          newPath: options?.newPath,
          isDirectory: options?.isDirectory,
          content: options?.content,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Thao tác tệp thất bại');
      setActiveProjectPayload(data);

      if (action === 'delete') {
        syncAfterFileDelete(relPath, Boolean(options?.isDirectory));
        if (selectedDir === relPath || selectedDir.startsWith(`${relPath}/`)) {
          setSelectedDir('');
        }
        setNotice({ type: 'success', text: `Đã xóa "${relPath}" khỏi gói.` });
      } else if (action === 'rename' && options?.newPath) {
        syncAfterFileRename(relPath, options.newPath, Boolean(options?.isDirectory));
        if (selectedDir === relPath) setSelectedDir(options.newPath);
        setNotice({ type: 'success', text: `Đã đổi tên "${relPath}" thành "${options.newPath}".` });
      } else if (action === 'create') {
        setNotice({
          type: 'success',
          text: options?.isDirectory ? `Đã tạo thư mục "${relPath}".` : `Đã tạo tệp "${relPath}".`,
        });
        if (!options?.isDirectory && /\.(html?|xml|js|css|json|txt|vtt|srt|svg)$/i.test(relPath)) {
          openFileInCodeEditor(projId, relPath);
        }
      } else if (action === 'copy' && options?.newPath) {
        setNotice({ type: 'success', text: `Đã nhân bản thành "${options.newPath}".` });
      }
      return true;
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
      return false;
    } finally {
      setBusyFileAction(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setBusyFileAction(true);
    let uploadedCount = 0;
    try {
      let latestPayload = activeProject;
      for (const file of Array.from(fileList)) {
        const form = new FormData();
        if (selectedDir) form.append('targetDir', selectedDir);
        form.append('file', file);
        const res = await fetch(`/api/projects/${projId}/files/upload`, { method: 'POST', body: form });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Tải "${file.name}" thất bại`);
        latestPayload = data.payload;
        uploadedCount += 1;
      }
      setActiveProjectPayload(latestPayload);
      bumpPlayerKey();
      setNotice({
        type: 'success',
        text: `Đã tải lên ${uploadedCount} tệp${selectedDir ? ` vào "${selectedDir}"` : ''} và cập nhật manifest.`,
      });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setBusyFileAction(false);
    }
  };

  const openEntry = (entry: ProjectFileEntry) => {
    if (entry.relPath.toLowerCase() === manifestRel.toLowerCase()) {
      setCenterTab('manifest');
      return;
    }
    if (
      ['.html', '.htm', '.xml', '.js', '.css', '.json', '.txt', '.vtt', '.srt', '.svg'].includes(entry.ext)
    ) {
      openFileInCodeEditor(projId, entry.relPath);
    } else {
      setCenterTab('media');
    }
  };

  const renderFileIcon = (relPath: string, ext: string) => {
    if (relPath.toLowerCase() === manifestRel.toLowerCase()) {
      return <FileCode2 className="w-3.5 h-3.5 text-[#B45309] shrink-0" />;
    }
    if (['.jpg', '.jpeg', '.png', '.gif', '.svg', '.webp'].includes(ext)) {
      return <FileImage className="w-3.5 h-3.5 text-[#0E7490] shrink-0" />;
    }
    if (['.mp3', '.wav', '.ogg'].includes(ext)) {
      return <FileAudio className="w-3.5 h-3.5 text-[#7C3AED] shrink-0" />;
    }
    if (['.mp4', '.webm'].includes(ext)) {
      return <Film className="w-3.5 h-3.5 text-[#BE185D] shrink-0" />;
    }
    return <FileCode2 className="w-3.5 h-3.5 text-[#006C99] shrink-0" />;
  };

  const renderActionButtons = (relPath: string, isDirectory: boolean) => {
    const locked = isManifestProtected(relPath, isDirectory);
    if (locked) {
      return (
        <span
          title="Tệp cấu trúc SCORM bắt buộc — chỉnh sửa trong tab Manifest"
          className="p-0.5 text-[var(--skypec-ink-muted)] shrink-0"
        >
          <Lock className="w-3 h-3" />
        </span>
      );
    }
    return (
      <div className="flex items-center gap-0.5 opacity-65 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
        <button
          type="button"
          title="Nhân bản"
          aria-label={`Nhân bản ${relPath}`}
          onClick={(e) => {
            e.stopPropagation();
            setPromptState({
              mode: 'copy',
              relPath,
              isDirectory,
              initialValue: suggestCopyPath(relPath, isDirectory),
            });
          }}
          className="p-1 rounded hover:bg-[#E6F2F7] hover:text-[#006C99] cursor-pointer"
        >
          <Copy className="w-3 h-3" />
        </button>
        <button
          type="button"
          title="Đổi tên / Di chuyển"
          aria-label={`Đổi tên ${relPath}`}
          onClick={(e) => {
            e.stopPropagation();
            setPromptState({
              mode: 'rename',
              relPath,
              isDirectory,
              initialValue: relPath,
            });
          }}
          className="p-1 rounded hover:bg-[#E6F2F7] hover:text-[#006C99] cursor-pointer"
        >
          <Pencil className="w-3 h-3" />
        </button>
        <button
          type="button"
          title={`Xóa ${isDirectory ? 'thư mục' : 'tệp'}`}
          aria-label={`Xóa ${relPath}`}
          onClick={(e) => {
            e.stopPropagation();
            setDeleteTarget({
              relPath,
              isDirectory,
              manifestWarning: getManifestWarningForDelete(relPath, isDirectory),
            });
          }}
          className="p-1 rounded hover:bg-[#FEE2E2] hover:text-[#B91C1C] cursor-pointer"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    );
  };

  const renderTreeNodes = (nodes: ExplorerTreeNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      if (node.isDirectory) {
        const isExpanded = !collapsedDirs[node.relPath];
        const isSelected = selectedDir === node.relPath;
        return (
          <li key={node.relPath}>
            <div
              style={{ paddingLeft: `${depth * 12 + 4}px` }}
              className={`group flex items-center justify-between gap-1 pr-1.5 py-1 rounded text-xs ${
                isSelected ? 'bg-[#E6F2F7] text-[#006C99] font-semibold' : 'hover:bg-black/5'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setCollapsedDirs((prev) => ({ ...prev, [node.relPath]: isExpanded }));
                  setSelectedDir(isSelected ? '' : node.relPath);
                }}
                className="flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer"
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--skypec-ink-muted)]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--skypec-ink-muted)]" />
                )}
                <Folder className="w-3.5 h-3.5 shrink-0 text-[#D97706]" />
                <span className="truncate">{node.name}</span>
              </button>
              {renderActionButtons(node.relPath, true)}
            </div>
            {isExpanded && node.children.length > 0 && (
              <ul className="space-y-0.5">{renderTreeNodes(node.children, depth + 1)}</ul>
            )}
          </li>
        );
      }

      const entry = node.entry;
      if (!entry) return null;
      const isManifest = entry.relPath.toLowerCase() === manifestRel.toLowerCase();
      const isSco = scoLaunchSet.has(entry.relPath.toLowerCase());
      const isOpenCode = activeCodePath === entry.relPath;

      return (
        <li
          key={entry.relPath}
          style={{ paddingLeft: `${depth * 12 + 6}px` }}
          className={`group flex items-center justify-between gap-1 pr-1.5 py-1 rounded text-xs ${
            isOpenCode ? 'bg-[#E6F2F7] text-[#006C99] font-medium' : 'hover:bg-black/5'
          }`}
        >
          <button
            type="button"
            onClick={() => openEntry(entry)}
            title={`${entry.relPath} (${formatFileSize(entry.sizeBytes)})`}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
          >
            {renderFileIcon(entry.relPath, entry.ext)}
            <span className="truncate">{node.name}</span>
            {isManifest && (
              <span className="px-1 py-0.2 rounded bg-[#FEF3C7] text-[#92400E] text-[9px] font-semibold shrink-0">
                Manifest
              </span>
            )}
            {isSco && !isManifest && (
              <span className="px-1 py-0.2 rounded bg-[#E6F2F7] text-[#006C99] text-[9px] font-semibold shrink-0">
                SCO
              </span>
            )}
          </button>
          {renderActionButtons(entry.relPath, false)}
        </li>
      );
    });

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

  const usingFlatFilter = Boolean(fileQuery.trim()) || extFilter !== 'all';

  return (
    <aside className="w-[276px] shrink-0 border-r border-[var(--skypec-border)] bg-[var(--skypec-surface)] flex flex-col min-h-0">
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
                  ? 'border-[#006C99] text-[#006C99] bg-[#E6F2F7]/50 font-semibold'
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
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {leftTab === 'explorer' && (
          <>
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-[var(--skypec-ink)] truncate">
                {t(language, 'explorer')} ({files.filter((f) => !f.isDirectory).length})
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title="Tạo tệp mới"
                  aria-label="Tạo tệp mới"
                  onClick={() =>
                    setPromptState({
                      mode: 'create_file',
                      initialValue: selectedDir ? `${selectedDir}/new-file.html` : 'new-file.html',
                    })
                  }
                  className="p-1 rounded hover:bg-[#E6F2F7] text-[#006C99] cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Tạo thư mục mới"
                  aria-label="Tạo thư mục mới"
                  onClick={() =>
                    setPromptState({
                      mode: 'create_folder',
                      initialValue: selectedDir ? `${selectedDir}/new-folder` : 'assets/new-folder',
                    })
                  }
                  className="p-1 rounded hover:bg-[#E6F2F7] text-[#006C99] cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title={selectedDir ? `Tải tệp lên (${selectedDir})` : 'Tải tệp lên thư mục gốc'}
                  aria-label="Tải tệp lên gói"
                  disabled={busyFileAction}
                  onClick={() => uploadInputRef.current?.click()}
                  className="p-1 rounded hover:bg-[#E6F2F7] text-[#006C99] cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                </button>
                <input
                  ref={uploadInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleUploadFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            {selectedDir && (
              <div className="flex items-center justify-between px-2 py-1 rounded bg-[#E6F2F7]/70 text-[11px] text-[#006C99]">
                <span className="truncate">Đích: {selectedDir}/</span>
                <button
                  type="button"
                  onClick={() => setSelectedDir('')}
                  className="underline cursor-pointer shrink-0 ml-1"
                >
                  Gốc
                </button>
              </div>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--skypec-ink-muted)]" />
              <input
                type="search"
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                placeholder="Tìm tệp theo tên hoặc đường dẫn..."
                aria-label="Tìm tệp"
                className="w-full pl-8 pr-2 py-1 text-xs rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
              />
            </div>

            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'html', label: 'HTML' },
                  { id: 'code', label: 'Code' },
                  { id: 'media', label: 'Media' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setExtFilter(f.id)}
                  className={`flex-1 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                    extFilter === f.id ? 'bg-[#006C99] text-white' : 'bg-black/5 text-[var(--skypec-ink-muted)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {usingFlatFilter ? (
              <ul className="space-y-0.5">
                {filteredFlatFiles.length === 0 ? (
                  <li className="py-4 text-center text-xs text-[var(--skypec-ink-muted)]">
                    Không có tệp phù hợp.
                  </li>
                ) : (
                  filteredFlatFiles.map((f) => (
                    <li
                      key={f.id}
                      className={`group flex items-center justify-between gap-1 px-2 py-1 rounded text-xs ${
                        activeCodePath === f.relPath
                          ? 'bg-[#E6F2F7] text-[#006C99] font-medium'
                          : 'hover:bg-black/5'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openEntry(f)}
                        title={`${f.relPath} (${formatFileSize(f.sizeBytes)})`}
                        className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        {renderFileIcon(f.relPath, f.ext)}
                        <span className="truncate">{f.relPath}</span>
                      </button>
                      {renderActionButtons(f.relPath, false)}
                    </li>
                  ))
                )}
              </ul>
            ) : (
              <ul className="space-y-0.5">{renderTreeNodes(treeNodes)}</ul>
            )}
          </>
        )}

        {leftTab === 'outline' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--skypec-ink)]">
                Cây Mục lục SCO ({activeProject.project.scoCount})
              </h3>
              <button
                type="button"
                onClick={() => setCenterTab('manifest')}
                className="text-[11px] text-[#006C99] hover:underline cursor-pointer"
              >
                Sửa Manifest
              </button>
            </div>
            {activeProject.manifest?.organizations.map((org) => (
              <div key={org.identifier} className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#006C99] py-1">
                  <Folder className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{org.title}</span>
                </div>
                {renderScoTree(org.items, 1)}
              </div>
            ))}
          </div>
        )}

        {leftTab === 'text' && (
          <div className="space-y-2.5 text-xs">
            <div className="font-semibold text-[var(--skypec-ink)]">
              Văn bản trích xuất ({activeProject.textSegments.length} đoạn)
            </div>
            <p className="text-[11px] text-[var(--skypec-ink-muted)]">
              Nhấp vào tệp HTML để chỉnh sửa văn bản hoặc mở trong trình sửa mã nguồn.
            </p>
            <ul className="space-y-1">
              {textFileGroups.map(([filePath, count]) => (
                <li
                  key={filePath}
                  className="flex items-center justify-between gap-2 p-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
                >
                  <button
                    type="button"
                    onClick={() => setCenterTab('text')}
                    className="truncate text-left font-mono text-[11px] text-[#006C99] hover:underline cursor-pointer flex-1"
                  >
                    {filePath}
                  </button>
                  <span className="px-1.5 py-0.5 rounded bg-[var(--skypec-surface)] text-[10px] font-semibold tabular-nums">
                    {count}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {leftTab === 'media' && (
          <div className="space-y-2.5 text-xs">
            <div className="font-semibold text-[var(--skypec-ink)]">
              Tổng quan Media ({activeProject.mediaAssets.length} tệp)
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { type: 'image', label: 'Hình ảnh' },
                  { type: 'audio', label: 'Âm thanh' },
                  { type: 'video', label: 'Video' },
                  { type: 'document', label: 'Tài liệu' },
                ] as const
              ).map((cat) => {
                const count = activeProject.mediaAssets.filter((m) => m.mediaType === cat.type).length;
                return (
                  <button
                    key={cat.type}
                    type="button"
                    onClick={() => setCenterTab('media')}
                    className="p-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] text-left hover:border-[#006C99] cursor-pointer"
                  >
                    <div className="text-[11px] text-[var(--skypec-ink-muted)]">{cat.label}</div>
                    <div className="text-base font-bold tabular-nums">{count}</div>
                  </button>
                );
              })}
            </div>
            <div className="p-2.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] text-[11px] text-[var(--skypec-ink-muted)]">
              {currentSlideContext
                ? `Slide đang mở: ${currentSlideContext.slideTitle} (${currentSlideContext.mediaItems.length} media)`
                : 'Chọn tab "Tất cả tài nguyên Media" ở khung chính để quản lý hoặc xóa từng tệp media.'}
            </div>
          </div>
        )}

        {leftTab === 'quiz' && (
          <div className="space-y-2.5 text-xs">
            <div className="font-semibold text-[var(--skypec-ink)]">
              Ngân hàng câu hỏi ({activeProject.quizItems.length})
            </div>
            {activeProject.quizItems.length === 0 ? (
              <p className="text-[11px] text-[var(--skypec-ink-muted)]">
                Chưa có tệp câu hỏi JSON. Bấm "Tạo ngân hàng câu hỏi mẫu" ở trình biên tập bên phải để tạo mới.
              </p>
            ) : (
              <ul className="space-y-1">
                {activeProject.quizItems.map((q, idx) => (
                  <li key={q.id}>
                    <button
                      type="button"
                      onClick={() => setCenterTab('quiz')}
                      className="w-full text-left p-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:border-[#006C99] cursor-pointer"
                    >
                      <div className="font-semibold truncate">
                        Câu {idx + 1}: {q.prompt}
                      </div>
                      <div className="text-[10px] text-[var(--skypec-ink-muted)] font-mono truncate">
                        {q.filePath} · {q.points}đ
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Accessible Create / Rename / Copy Modal */}
      <PromptDialog
        open={Boolean(promptState)}
        title={
          promptState?.mode === 'create_file'
            ? 'Tạo tệp mới'
            : promptState?.mode === 'create_folder'
            ? 'Tạo thư mục mới'
            : promptState?.mode === 'rename'
            ? `Đổi tên / Di chuyển ${promptState.isDirectory ? 'thư mục' : 'tệp'}`
            : 'Nhân bản'
        }
        label="Đường dẫn tương đối trong gói SCORM"
        initialValue={promptState?.initialValue ?? ''}
        placeholder="vd: shared/lesson-note.html"
        confirmLabel={
          promptState?.mode === 'rename'
            ? 'Lưu tên mới'
            : promptState?.mode === 'copy'
            ? 'Tạo bản sao'
            : 'Tạo mới'
        }
        busy={busyFileAction}
        onSubmit={async (value) => {
          if (!promptState) return;
          let ok = false;
          if (promptState.mode === 'create_file') {
            ok = await manageFile('create', value, { isDirectory: false });
          } else if (promptState.mode === 'create_folder') {
            ok = await manageFile('create', value, { isDirectory: true });
          } else if (promptState.mode === 'rename') {
            if (value === promptState.relPath) {
              setPromptState(null);
              return;
            }
            ok = await manageFile('rename', promptState.relPath, {
              newPath: value,
              isDirectory: promptState.isDirectory,
            });
          } else if (promptState.mode === 'copy') {
            ok = await manageFile('copy', promptState.relPath, {
              newPath: value,
              isDirectory: promptState.isDirectory,
            });
          }
          if (ok) setPromptState(null);
        }}
        onCancel={() => {
          if (!busyFileAction) setPromptState(null);
        }}
      />

      {/* Accessible Delete File / Folder Modal */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.isDirectory ? 'Xóa thư mục' : 'Xóa tệp'}
        message={`Bạn có chắc muốn xóa "${deleteTarget?.relPath ?? ''}"${
          deleteTarget?.isDirectory ? ' và toàn bộ tệp bên trong thư mục này' : ''
        }?`}
        warningText={deleteTarget?.manifestWarning}
        confirmLabel="Xóa ngay"
        danger
        busy={busyFileAction}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const ok = await manageFile('delete', deleteTarget.relPath, {
            isDirectory: deleteTarget.isDirectory,
          });
          if (ok) setDeleteTarget(null);
        }}
        onCancel={() => {
          if (!busyFileAction) setDeleteTarget(null);
        }}
      />
    </aside>
  );
};
