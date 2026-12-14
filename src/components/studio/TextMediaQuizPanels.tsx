import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Crop,
  Download,
  FileAudio,
  FileText,
  Film,
  ImagePlus,
  Layers,
  Plus,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import type { MediaAsset, QuizItem, QuizQuestionType } from '../../shared/types.ts';
import { flattenScos } from '../../core/manifest/manifestParser.ts';
import { ConfirmDialog } from '../common/Modals.tsx';
import { fetchJson, uploadFileSmart } from '../../shared/apiClient.ts';
import { isCroppableRasterImagePath, resolveWorkspaceImagePath } from '../../core/media/imageCropMath.ts';
import { ImageCropModal } from './ImageCropModal.tsx';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const TextContentPanel: React.FC = () => {
  const {
    activeProject,
    textDrafts,
    setTextDraft,
    setTextDraftsBatch,
    saveTextDrafts,
    setNotice,
  } = useStudioStore();
  const [filter, setFilter] = useState('');
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [saving, setSaving] = useState(false);

  if (!activeProject) return null;
  const proj = activeProject.project;

  const segments = activeProject.textSegments.filter(
    (s) =>
      !filter.trim() ||
      s.currentText.toLowerCase().includes(filter.toLowerCase()) ||
      s.filePath.toLowerCase().includes(filter.toLowerCase())
  );

  const dirtyCount = activeProject.textSegments.filter(
    (s) => textDrafts[s.id] !== undefined && textDrafts[s.id] !== s.currentText
  ).length;

  const handleReplacePreview = () => {
    if (!findText) return;
    const next = { ...textDrafts };
    let count = 0;
    for (const seg of segments) {
      const curr = next[seg.id] ?? seg.currentText;
      if (curr.includes(findText)) {
        next[seg.id] = curr.split(findText).join(replaceText);
        count += 1;
      }
    }
    setTextDraftsBatch(next);
    setNotice({ type: 'info', text: `Đã cập nhật bản nháp cho ${count} đoạn văn bản. Nhấn "Lưu tất cả thay đổi" để ghi vào tệp nguồn.` });
  };

  const handleSaveAll = async () => {
    if (dirtyCount === 0) {
      setNotice({ type: 'info', text: 'Chưa có thay đổi văn bản nào cần lưu.' });
      return;
    }

    setSaving(true);
    try {
      await saveTextDrafts();
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = () => {
    const rows = [
      ['ID', 'File', 'Selector', 'Original', 'Current'].join(','),
      ...activeProject.textSegments.map((s) =>
        [
          `"${s.id.replace(/"/g, '""')}"`,
          `"${s.filePath}"`,
          `"${s.selector.replace(/"/g, '""')}"`,
          `"${s.originalText.replace(/"/g, '""')}"`,
          `"${(textDrafts[s.id] ?? s.currentText).replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ].join('\n');
    const blob = new Blob([rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.name}_text_segments.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full bg-[var(--skypec-canvas)]">
      <div className="px-4 py-2.5 border-b border-[var(--skypec-border)] bg-[var(--skypec-surface)] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Lọc nội dung hoặc tệp..."
            className="px-2.5 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
          />
          <input
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            placeholder="Tìm chuỗi..."
            className="px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] w-32"
          />
          <input
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Thay bằng..."
            className="px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] w-32"
          />
          <button
            type="button"
            onClick={handleReplacePreview}
            className="px-2.5 py-1 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
          >
            Thay thế hàng loạt
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất CSV</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded font-semibold cursor-pointer disabled:opacity-50 ${
              dirtyCount > 0
                ? 'bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549]'
                : 'bg-[#006C99] hover:bg-[#00587D] text-white'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {saving
                ? 'Đang ghi...'
                : dirtyCount > 0
                ? `Lưu tất cả thay đổi (${dirtyCount})`
                : 'Lưu tất cả thay đổi'}
            </span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-[var(--skypec-surface)] sticky top-0 border-b border-[var(--skypec-border)]">
            <tr>
              <th className="p-2.5 w-44">Tệp &amp; Thẻ</th>
              <th className="p-2.5 w-1/3">Nội dung gốc</th>
              <th className="p-2.5">Nội dung chỉnh sửa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--skypec-border)]">
            {segments.map((seg) => {
              const val = textDrafts[seg.id] ?? seg.currentText;
              const modified = val !== seg.currentText;
              return (
                <tr key={seg.id} className={modified ? 'bg-[#EECD2B]/15' : ''}>
                  <td className="p-2.5 align-top font-mono text-[11px] text-[var(--skypec-ink-muted)]">
                    <div className="font-semibold text-[var(--skypec-ink)]">{seg.filePath}</div>
                    <div>&lt;{seg.nodeType}&gt; · {seg.selector}</div>
                  </td>
                  <td className="p-2.5 align-top text-[var(--skypec-ink-muted)]">{seg.originalText}</td>
                  <td className="p-2.5 align-top">
                    <textarea
                      rows={2}
                      aria-label={`Chỉnh sửa văn bản ${seg.selector}`}
                      value={val}
                      onChange={(e) => setTextDraft(seg.id, e.target.value, seg.currentText)}
                      className="w-full px-2.5 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] text-[var(--skypec-ink)]"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const MediaManagerPanel: React.FC = () => {
  const {
    activeProject,
    activeScoId,
    currentSlideContext,
    setCenterTab,
    setActiveProjectPayload,
    bumpPlayerKey,
    syncAfterFileDelete,
    setNotice,
  } = useStudioStore();
  const [viewMode, setViewMode] = useState<'slide' | 'all'>(() =>
    currentSlideContext ? 'slide' : 'all'
  );
  const [allFilterType, setAllFilterType] = useState<'all' | 'image' | 'audio' | 'video' | 'unused' | 'duplicates'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [replacingPath, setReplacingPath] = useState<string | null>(null);
  const [uploadingNew, setUploadingNew] = useState(false);
  const [deleteMediaPath, setDeleteMediaPath] = useState<{
    filePath: string;
    referencedBy: string[];
  } | null>(null);
  const [deletingMedia, setDeletingMedia] = useState(false);
  const [cropTargetPath, setCropTargetPath] = useState<string | null>(null);

  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const voiceInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const pkgUploadRef = useRef<HTMLInputElement | null>(null);

  const allAssets = activeProject?.mediaAssets ?? [];

  const filteredAllAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allAssets.filter((m) => {
      const matchQ = !q || m.filePath.toLowerCase().includes(q) || m.mimeType.toLowerCase().includes(q);
      if (!matchQ) return false;
      if (allFilterType === 'image') return m.mediaType === 'image';
      if (allFilterType === 'audio') return m.mediaType === 'audio';
      if (allFilterType === 'video') return m.mediaType === 'video';
      if (allFilterType === 'unused') return m.referencedBy.length === 0;
      if (allFilterType === 'duplicates') return Boolean(m.duplicateGroup);
      return true;
    });
  }, [allAssets, searchQuery, allFilterType]);

  if (!activeProject) return null;
  const proj = activeProject.project;
  const scos = activeProject.manifest ? flattenScos(activeProject.manifest.organizations) : [];
  const targetHtmlPath = (
    currentSlideContext?.filePath ||
    scos.find((s) => s.identifier === activeScoId)?.launchUrl ||
    scos[0]?.launchUrl ||
    'index.html'
  ).split('?')[0];

  const handleReplaceFile = async (targetRelPath: string, file: File) => {
    setReplacingPath(targetRelPath);
    try {
      const data = await uploadFileSmart<{
        ok?: boolean;
        error?: string;
        payload: NonNullable<typeof activeProject>;
      }>(`/api/projects/${proj.id}/slide-media/upload`, file, {
        mode: 'replace',
        targetRelPath,
      });
      if (!data.ok) throw new Error(data.error || 'Lỗi thay thế media');
      setActiveProjectPayload(data.payload);
      bumpPlayerKey();
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-visual-sandbox="1"]');
      frame?.contentWindow?.postMessage({ type: 'SCORM_VISUAL_MEDIA_REFRESH', rawSrc: targetRelPath }, '*');
      setNotice({ type: 'success', text: `Đã thay thế tài nguyên ${targetRelPath}.` });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setReplacingPath(null);
    }
  };

  const handleUploadNewToSlide = async (kind: 'image' | 'audio' | 'video', file: File) => {
    setUploadingNew(true);
    try {
      const fields: Record<string, string> = {
        mode: 'insert',
        kind,
        filePath: targetHtmlPath,
        label: file.name,
      };
      if (currentSlideContext?.slideKey) fields.slideKey = currentSlideContext.slideKey;
      if (currentSlideContext?.containerSelector) fields.containerSelector = currentSlideContext.containerSelector;

      const data = await uploadFileSmart<{
        ok?: boolean;
        error?: string;
        sourceType?: string;
        item?: unknown;
        payload: NonNullable<typeof activeProject>;
      }>(`/api/projects/${proj.id}/slide-media/upload`, file, fields);
      if (!data.ok) throw new Error(data.error || 'Lỗi tải media lên slide');
      setActiveProjectPayload(data.payload);
      bumpPlayerKey();
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-visual-sandbox="1"]');
      frame?.contentWindow?.postMessage({ type: 'SCORM_VISUAL_INSERT_PREVIEW', sourceType: data.sourceType, item: data.item }, '*');
      setNotice({ type: 'success', text: `Đã tải ${file.name} lên slide hiện tại.` });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setUploadingNew(false);
    }
  };

  const handleUploadToPackage = async (file: File) => {
    setUploadingNew(true);
    try {
      const data = await uploadFileSmart<{ ok: boolean; relPath: string; payload: NonNullable<typeof activeProject> }>(
        `/api/projects/${proj.id}/files/upload`,
        file,
        { targetDir: 'assets' }
      );
      setActiveProjectPayload(data.payload);
      bumpPlayerKey();
      setNotice({ type: 'success', text: `Đã tải "${data.relPath}" vào gói và đăng ký manifest.` });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setUploadingNew(false);
    }
  };

  const confirmDeleteMedia = async () => {
    if (!deleteMediaPath || deletingMedia) return;
    setDeletingMedia(true);
    try {
      const data = await fetchJson<NonNullable<typeof activeProject>>(
        `/api/projects/${proj.id}/files/manage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', relPath: deleteMediaPath.filePath, isDirectory: false }),
        },
        'Không thể xóa tệp media'
      );
      setActiveProjectPayload(data);
      syncAfterFileDelete(deleteMediaPath.filePath, false);
      setNotice({ type: 'success', text: `Đã xóa "${deleteMediaPath.filePath}" và cập nhật manifest.` });
      setDeleteMediaPath(null);
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setDeletingMedia(false);
    }
  };

  const findReferencesForPath = (relPath: string): string[] => {
    const match = allAssets.find((a) => a.filePath === relPath);
    return match?.referencedBy ?? [];
  };

  const slideItems = currentSlideContext?.mediaItems ?? [];
  const voiceItems = slideItems.filter((m) => m.kind === 'audio');
  const visualItems = slideItems.filter((m) => m.kind !== 'audio');

  const renderAssetCard = (m: MediaAsset) => (
    <div
      key={m.id}
      className="rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-surface)] overflow-hidden flex flex-col justify-between"
    >
      <div className="h-36 bg-[#E2ECEF] dark:bg-[#0D1B24] flex items-center justify-center overflow-hidden p-2">
        {m.mediaType === 'image' ? (
          <img
            src={`/scorm-sandbox/${proj.id}/${m.filePath}?t=${proj.updatedAt}`}
            alt={m.filePath}
            referrerPolicy="no-referrer"
            className="max-w-full max-h-full object-contain"
          />
        ) : m.mediaType === 'audio' ? (
          <div className="w-full px-2 space-y-2 text-center">
            <FileAudio className="w-8 h-8 text-[#006C99] mx-auto" />
            <audio
              controls
              preload="none"
              src={`/scorm-sandbox/${proj.id}/${m.filePath}?t=${proj.updatedAt}`}
              className="w-full"
            />
          </div>
        ) : m.mediaType === 'video' ? (
          <video
            controls
            src={`/scorm-sandbox/${proj.id}/${m.filePath}?t=${proj.updatedAt}`}
            className="w-full h-full object-contain"
          />
        ) : (
          <div className="text-center text-xs text-[var(--skypec-ink-muted)] space-y-1">
            <FileText className="w-8 h-8 mx-auto text-[#006C99]" />
            <div className="font-mono">{m.mimeType}</div>
          </div>
        )}
      </div>

      <div className="p-3 space-y-2 text-xs">
        <div className="font-mono font-semibold truncate" title={m.filePath}>
          {m.filePath}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--skypec-ink-muted)]">
          <span className="tabular-nums">{formatBytes(m.sizeBytes)}</span>
          {m.dimensions && <span>· {m.dimensions}</span>}
          {m.referencedBy.length === 0 ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] font-medium">
              <AlertTriangle className="w-3 h-3" /> Chưa dùng
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#166534] font-medium">
              Dùng ở {m.referencedBy.length} nơi
            </span>
          )}
          {m.duplicateGroup && (
            <span className="px-1.5 py-0.5 rounded bg-[#E0E7FF] text-[#3730A3] font-medium">
              Trùng nội dung
            </span>
          )}
        </div>
        {m.referencedBy.length > 0 && (
          <div className="text-[11px] text-[var(--skypec-ink-muted)] truncate" title={m.referencedBy.join(', ')}>
            Tham chiếu: {m.referencedBy.join(', ')}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{replacingPath === m.filePath ? 'Đang thay...' : 'Thay thế'}</span>
            <input
              type="file"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleReplaceFile(m.filePath, f);
                e.target.value = '';
              }}
            />
          </label>
          {m.mediaType === 'image' && isCroppableRasterImagePath(m.filePath) && (
            <button
              type="button"
              onClick={() => setCropTargetPath(m.filePath)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#006C99]/40 text-[#006C99] bg-[#E6F2F7]/70 hover:bg-[#D4E9F3] font-semibold cursor-pointer"
            >
              <Crop className="w-3.5 h-3.5" />
              <span>Cắt ảnh</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setDeleteMediaPath({ filePath: m.filePath, referencedBy: m.referencedBy })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#B91C1C]/40 text-[#B91C1C] hover:bg-[#FEE2E2] font-semibold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Xóa tệp</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-[var(--skypec-canvas)] p-5 overflow-y-auto space-y-5">
      {/* Top Mode Switcher & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--skypec-border)] pb-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--skypec-surface)] border border-[var(--skypec-border)] w-fit">
            <button
              type="button"
              onClick={() => setViewMode('slide')}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer transition-colors ${
                viewMode === 'slide' ? 'bg-[#006C99] text-white' : 'text-[var(--skypec-ink)] hover:bg-black/5'
              }`}
            >
              Slide đang mở ({slideItems.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer transition-colors ${
                viewMode === 'all' ? 'bg-[#006C99] text-white' : 'text-[var(--skypec-ink)] hover:bg-black/5'
              }`}
            >
              Tất cả tài nguyên Media ({allAssets.length})
            </button>
          </div>
          <p className="text-xs text-[var(--skypec-ink-muted)]">
            {viewMode === 'all'
              ? 'Quản lý toàn bộ Ảnh, Voice, Video, Tài liệu trong gói SCORM; phát hiện tệp chưa dùng hoặc trùng lặp.'
              : currentSlideContext
              ? `Slide đang hiển thị: ${currentSlideContext.slideTitle} (${currentSlideContext.slideKey})`
              : 'Mở tab Trực quan để chọn slide cần xem, hoặc chuyển sang "Tất cả tài nguyên Media" để quản lý toàn gói.'}
          </p>
        </div>

        {viewMode === 'slide' ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={uploadingNew || !currentSlideContext}
              onClick={() => voiceInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer disabled:opacity-45"
            >
              <FileAudio className="w-3.5 h-3.5" />
              <span>+ Tải Voice lên slide</span>
            </button>
            <button
              type="button"
              disabled={uploadingNew || !currentSlideContext}
              onClick={() => imgInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E6F2F7] text-[#006C99] border border-[#006C99]/30 font-semibold hover:bg-[#D4E9F3] cursor-pointer disabled:opacity-45"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>+ Tải Ảnh lên slide</span>
            </button>
            <button
              type="button"
              disabled={uploadingNew || !currentSlideContext}
              onClick={() => videoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E6F2F7] text-[#006C99] border border-[#006C99]/30 font-semibold hover:bg-[#D4E9F3] cursor-pointer disabled:opacity-45"
            >
              <Film className="w-3.5 h-3.5" />
              <span>+ Tải Video lên slide</span>
            </button>
            <input
              ref={voiceInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadNewToSlide('audio', f);
                e.target.value = '';
              }}
            />
            <input
              ref={imgInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadNewToSlide('image', f);
                e.target.value = '';
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadNewToSlide('video', f);
                e.target.value = '';
              }}
            />
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              disabled={uploadingNew}
              onClick={() => pkgUploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingNew ? 'Đang tải...' : '+ Tải Media vào gói'}</span>
            </button>
            <input
              ref={pkgUploadRef}
              type="file"
              accept="image/*,audio/*,video/*,.pdf,.vtt,.srt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadToPackage(f);
                e.target.value = '';
              }}
            />
          </div>
        )}
      </div>

      {viewMode === 'all' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--skypec-ink-muted)]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo đường dẫn hoặc định dạng..."
                className="w-full pl-8 pr-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded bg-[var(--skypec-surface)] border border-[var(--skypec-border)]">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'image', label: 'Ảnh' },
                  { id: 'audio', label: 'Âm thanh' },
                  { id: 'video', label: 'Video' },
                  { id: 'unused', label: 'Chưa dùng' },
                  { id: 'duplicates', label: 'Trùng lặp' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAllFilterType(t.id)}
                  className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                    allFilterType === t.id ? 'bg-[#006C99] text-white' : 'hover:bg-black/5 text-[var(--skypec-ink)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {filteredAllAssets.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--skypec-ink-muted)] border border-dashed border-[var(--skypec-border)] rounded-lg">
              Không có tài nguyên media nào phù hợp bộ lọc hiện tại.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredAllAssets.map(renderAssetCard)}
            </div>
          )}
        </div>
      ) : !currentSlideContext ? (
        <div className="p-8 text-center text-sm text-[var(--skypec-ink-muted)] border border-[var(--skypec-border)] bg-[var(--skypec-surface)] rounded-lg space-y-3">
          <p>Chưa xác định slide đang mở. Mở tab Trực quan để định vị slide hiện tại, hoặc chuyển sang danh sách toàn bộ Media.</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setCenterTab('visual')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer"
            >
              <Layers className="w-4 h-4" />
              <span>Mở Trực quan ngay</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5 font-semibold cursor-pointer"
            >
              <span>Xem tất cả Media ({allAssets.length})</span>
            </button>
          </div>
        </div>
      ) : slideItems.length === 0 ? (
        <div className="p-8 text-center text-sm text-[var(--skypec-ink-muted)] border border-dashed border-[var(--skypec-border)] bg-[var(--skypec-surface)] rounded-lg">
          Slide đang hiển thị hiện chưa có Hình ảnh, Voice/Audio hoặc Video nào. Sử dụng các nút <strong>+ Tải Voice / Ảnh / Video lên slide</strong> ở góc trên để thêm trực tiếp vào slide này.
        </div>
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <h3 className="font-display font-semibold text-sm text-[#173549]">
              Voice / Thuyết minh trong slide ({voiceItems.length})
            </h3>
            {voiceItems.length === 0 ? (
              <div className="p-4 rounded border border-dashed border-[var(--skypec-border)] text-xs text-[var(--skypec-ink-muted)]">
                Slide hiện tại chưa có tệp Voice/Audio.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {voiceItems.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-surface)] space-y-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2 font-semibold text-[#006C99]">
                      <FileAudio className="w-4 h-4 shrink-0" />
                      <span className="truncate">{m.label}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--skypec-ink-muted)] truncate" title={m.src}>
                      {m.src}
                    </div>
                    <audio
                      controls
                      preload="none"
                      src={`/scorm-sandbox/${proj.id}/${m.src}?t=${proj.updatedAt}`}
                      className="w-full"
                    />
                    {!/^(https?:|data:|blob:)/i.test(m.src) && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{replacingPath === m.src ? 'Đang thay...' : 'Thay thế Voice'}</span>
                          <input
                            type="file"
                            accept="audio/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleReplaceFile(m.src, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteMediaPath({ filePath: m.src, referencedBy: findReferencesForPath(m.src) })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#B91C1C]/40 text-[#B91C1C] hover:bg-[#FEE2E2] font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Xóa tệp</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="font-display font-semibold text-sm text-[#173549]">
              Hình ảnh &amp; Video trong slide ({visualItems.length})
            </h3>
            {visualItems.length === 0 ? (
              <div className="p-4 rounded border border-dashed border-[var(--skypec-border)] text-xs text-[var(--skypec-ink-muted)]">
                Slide hiện tại chưa có hình ảnh hoặc video.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visualItems.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-surface)] overflow-hidden flex flex-col justify-between"
                  >
                    <div className="h-36 bg-[#E2ECEF] dark:bg-[#0D1B24] flex items-center justify-center overflow-hidden p-2">
                      {m.kind === 'image' ? (
                        <img
                          src={`/scorm-sandbox/${proj.id}/${m.src}?t=${proj.updatedAt}`}
                          alt={m.label}
                          referrerPolicy="no-referrer"
                          className="max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <video
                          controls
                          src={`/scorm-sandbox/${proj.id}/${m.src}?t=${proj.updatedAt}`}
                          className="w-full h-full object-contain"
                        />
                      )}
                    </div>
                    <div className="p-3 space-y-2 text-xs">
                      <div className="font-semibold truncate" title={m.label}>
                        {m.label}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--skypec-ink-muted)] truncate" title={m.src}>
                        {m.src}
                      </div>
                      {!/^(https?:|data:|blob:)/i.test(m.src) && (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer">
                            <Upload className="w-3.5 h-3.5" />
                            <span>{replacingPath === m.src ? 'Đang thay...' : 'Thay thế tệp'}</span>
                            <input
                              type="file"
                              accept={m.kind === 'video' ? 'video/*' : 'image/*'}
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleReplaceFile(m.src, f);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {m.kind === 'image' && (() => {
                            const resolved = resolveWorkspaceImagePath(m.src, currentSlideContext?.filePath, proj.id) || m.src;
                            if (!isCroppableRasterImagePath(resolved)) return null;
                            return (
                              <button
                                type="button"
                                onClick={() => setCropTargetPath(resolved)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#006C99]/40 text-[#006C99] bg-[#E6F2F7]/70 hover:bg-[#D4E9F3] font-semibold cursor-pointer"
                              >
                                <Crop className="w-3.5 h-3.5" />
                                <span>Cắt ảnh</span>
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteMediaPath({ filePath: m.src, referencedBy: findReferencesForPath(m.src) })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#B91C1C]/40 text-[#B91C1C] hover:bg-[#FEE2E2] font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Xóa tệp</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <ImageCropModal
        open={Boolean(cropTargetPath)}
        projectId={proj.id}
        targetRelPath={cropTargetPath}
        onClose={() => setCropTargetPath(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteMediaPath)}
        title="Xóa tệp Media"
        message={`Bạn có chắc muốn xóa tệp "${deleteMediaPath?.filePath ?? ''}" khỏi gói SCORM?`}
        warningText={
          deleteMediaPath && deleteMediaPath.referencedBy.length > 0
            ? `Cảnh báo: Tệp này đang được tham chiếu tại ${deleteMediaPath.referencedBy.slice(0, 3).join(', ')}. Sau khi xóa, bạn nên kiểm tra lại trang HTML hoặc thay thế liên kết.`
            : 'Tệp chưa có tham chiếu HTML hoặc sẽ được gỡ khỏi imsmanifest.xml tự động.'
        }
        confirmLabel="Xóa tệp"
        danger
        busy={deletingMedia}
        onConfirm={confirmDeleteMedia}
        onCancel={() => {
          if (!deletingMedia) setDeleteMediaPath(null);
        }}
      />
    </div>
  );
};

export const QuizEditorPanel: React.FC = () => {
  const {
    activeProject,
    quizDraft,
    setQuizDraftItems,
    saveQuizFiles,
    setActiveProjectPayload,
    reloadPlayer,
    setNotice,
  } = useStudioStore();
  const [saving, setSaving] = useState(false);
  const [creatingBank, setCreatingBank] = useState(false);

  if (!activeProject) return null;
  const proj = activeProject.project;
  const hasDraftForProject = quizDraft?.projectId === proj.id;
  const items: QuizItem[] = hasDraftForProject
    ? quizDraft.items
    : activeProject.quizItems;
  const dirtyFiles = hasDraftForProject ? quizDraft.dirtyFiles : [];
  const editableFiles = Array.from(new Set(items.filter((q) => q.editable).map((q) => q.filePath)));

  const updateItems = (nextItems: QuizItem[], dirtyFilePath?: string) => {
    setQuizDraftItems(proj.id, nextItems, dirtyFilePath);
  };

  const handleCreateStarterBank = async () => {
    setCreatingBank(true);
    try {
      const data = await fetchJson<NonNullable<typeof activeProject>>(
        `/api/projects/${proj.id}/quiz/create`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filePath: 'data/quiz-questions.json' }),
        },
        'Không thể tạo ngân hàng câu hỏi'
      );
      setActiveProjectPayload(data);
      reloadPlayer();
      setNotice({ type: 'success', text: 'Đã tạo ngân hàng câu hỏi mẫu và đăng ký vào manifest.' });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setCreatingBank(false);
    }
  };

  const handleSaveQuiz = async (filePath: string) => {
    setSaving(true);
    try {
      await saveQuizFiles([filePath]);
    } finally {
      setSaving(false);
    }
  };

  const addQuestion = () => {
    const targetFile = editableFiles[0];
    if (!targetFile) return;
    const nextItems: QuizItem[] = [
      ...items,
      {
        id: `q-${Date.now()}`,
        projectId: proj.id,
        filePath: targetFile,
        questionType: 'single_choice',
        prompt: 'Câu hỏi mới',
        points: 10,
        masteryScore: items[0]?.masteryScore ?? 80,
        options: [
          { id: 'opt1', text: 'Đáp án A', isCorrect: true },
          { id: 'opt2', text: 'Đáp án B', isCorrect: false },
        ],
        feedbackCorrect: 'Chính xác!',
        feedbackIncorrect: 'Chưa chính xác.',
        editable: true,
      },
    ];
    updateItems(nextItems, targetFile);
  };

  const removeQuestion = (idx: number) => {
    const removed = items[idx];
    updateItems(
      items.filter((_, i) => i !== idx),
      removed?.filePath
    );
    setNotice({ type: 'info', text: 'Đã gỡ câu hỏi khỏi bản nháp. Nhấn nút Lưu để ghi vào tệp.' });
  };

  const addOption = (qi: number) => {
    const target = items[qi];
    if (!target) return;
    updateItems(
      items.map((q, idx) =>
        idx !== qi
          ? q
          : {
              ...q,
              options: [
                ...q.options,
                { id: `opt-${Date.now()}-${q.options.length + 1}`, text: `Đáp án ${q.options.length + 1}`, isCorrect: false },
              ],
            }
      ),
      target.filePath
    );
  };

  const removeOption = (qi: number, oi: number) => {
    const target = items[qi];
    if (!target || target.options.length <= 2) return;
    updateItems(
      items.map((q, idx) =>
        idx !== qi || q.options.length <= 2
          ? q
          : { ...q, options: q.options.filter((_, oIdx) => oIdx !== oi) }
      ),
      target.filePath
    );
  };

  return (
    <div className="flex flex-col h-full bg-[var(--skypec-canvas)] p-5 overflow-y-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--skypec-border)] pb-3">
        <div>
          <h2 className="font-display font-semibold text-base">Trình biên tập Câu hỏi &amp; Kiểm tra ({items.length})</h2>
          <p className="text-xs text-[var(--skypec-ink-muted)]">
            Chỉnh sửa câu hỏi, loại câu hỏi, đáp án, điểm đạt và phản hồi. Thay đổi được lưu trực tiếp vào tệp JSON/JS nguồn.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editableFiles.length === 0 ? (
            <button
              type="button"
              disabled={creatingBank}
              onClick={handleCreateStarterBank}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#006C99] text-white text-xs font-semibold hover:bg-[#00587D] cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{creatingBank ? 'Đang tạo...' : 'Tạo ngân hàng câu hỏi mẫu (.json)'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={addQuestion}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[var(--skypec-border)] text-xs font-medium hover:bg-[var(--skypec-surface)] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm câu hỏi</span>
              </button>
              {editableFiles.map((ef) => {
                const fileDirty = dirtyFiles.includes(ef);
                return (
                  <button
                    key={ef}
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveQuiz(ef)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                      fileDirty
                        ? 'bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549]'
                        : 'bg-[#006C99] text-white hover:bg-[#00587D]'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Đang lưu...' : `Lưu ${ef}${fileDirty ? ' *' : ''}`}</span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="p-8 text-center text-sm text-[var(--skypec-ink-muted)] border border-[var(--skypec-border)] rounded-lg space-y-3">
          <p>Chưa tìm thấy ngân hàng câu hỏi cấu trúc JSON/JS trong gói SCORM này.</p>
          <button
            type="button"
            disabled={creatingBank}
            onClick={handleCreateStarterBank}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#006C99] text-white text-xs font-semibold hover:bg-[#00587D] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo tệp data/quiz-questions.json ngay</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((q, qi) => (
            <div key={q.id} className="p-4 rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-surface)] space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-semibold text-[#006C99]">
                  Câu {qi + 1} · {q.filePath} · {q.questionType}
                </span>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums font-semibold">
                    {q.editable ? `${q.points} điểm` : 'Chỉ đọc'}
                  </span>
                  {q.editable && (
                    <button
                      type="button"
                      onClick={() => removeQuestion(qi)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#B91C1C]/40 text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Xóa câu</span>
                    </button>
                  )}
                </div>
              </div>

              {!q.editable ? (
                <div className="space-y-2">
                  {q.prompt && <div className="font-medium text-[var(--skypec-ink)]">{q.prompt}</div>}
                  <div className="p-3 rounded bg-[#FEF3C7] text-[#92400E]">
                    {q.readOnlyReason || q.prompt}
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="md:col-span-2">
                      <label className="block font-medium mb-1">Nội dung câu hỏi</label>
                      <input
                        value={q.prompt}
                        onChange={(e) => {
                          const next = [...items];
                          next[qi] = { ...next[qi], prompt: e.target.value };
                          updateItems(next, q.filePath);
                        }}
                        className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Loại câu hỏi</label>
                      <select
                        value={q.questionType}
                        onChange={(e) => {
                          const nextType = e.target.value as QuizQuestionType;
                          const next = [...items];
                          next[qi] = { ...next[qi], questionType: nextType };
                          if (nextType === 'true_false') {
                            next[qi].options = [
                              { id: 'true', text: 'Đúng', isCorrect: true },
                              { id: 'false', text: 'Sai', isCorrect: false },
                            ];
                          }
                          updateItems(next, q.filePath);
                        }}
                        className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
                      >
                        <option value="single_choice">Một đáp án (Single Choice)</option>
                        <option value="multiple_choice">Nhiều đáp án (Multiple Choice)</option>
                        <option value="true_false">Đúng / Sai (True / False)</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium mb-1">Điểm câu hỏi</label>
                      <input
                        type="number"
                        value={q.points}
                        onChange={(e) => {
                          const next = [...items];
                          next[qi] = { ...next[qi], points: Number(e.target.value) };
                          updateItems(next, q.filePath);
                        }}
                        className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Điểm đạt khóa (Mastery %)</label>
                      <input
                        type="number"
                        value={q.masteryScore ?? 80}
                        onChange={(e) => {
                          const next = [...items];
                          next[qi] = { ...next[qi], masteryScore: Number(e.target.value) };
                          updateItems(next, q.filePath);
                        }}
                        className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">
                        Các phương án trả lời ({q.questionType === 'multiple_choice' ? 'chọn nhiều đáp án đúng' : 'chọn 1 đáp án đúng'})
                      </span>
                      {q.questionType !== 'true_false' && (
                        <button
                          type="button"
                          onClick={() => addOption(qi)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Thêm đáp án</span>
                        </button>
                      )}
                    </div>
                    {q.options.map((opt, oi) => (
                      <div key={opt.id || oi} className="flex items-center gap-2">
                        <input
                          type={q.questionType === 'multiple_choice' ? 'checkbox' : 'radio'}
                          name={`correct-${q.id}`}
                          checked={Boolean(opt.isCorrect)}
                          onChange={(e) => {
                            const next = [...items];
                            if (q.questionType === 'multiple_choice') {
                              next[qi] = {
                                ...next[qi],
                                options: next[qi].options.map((o, idx) =>
                                  idx === oi ? { ...o, isCorrect: e.target.checked } : o
                                ),
                              };
                            } else {
                              next[qi] = {
                                ...next[qi],
                                options: next[qi].options.map((o, idx) => ({
                                  ...o,
                                  isCorrect: idx === oi,
                                })),
                              };
                            }
                            updateItems(next, q.filePath);
                          }}
                        />
                        <input
                          value={opt.text ?? ''}
                          onChange={(e) => {
                            const next = [...items];
                            next[qi] = {
                              ...next[qi],
                              options: next[qi].options.map((o, idx) =>
                                idx === oi ? { ...o, text: e.target.value } : o
                              ),
                            };
                            updateItems(next, q.filePath);
                          }}
                          className="flex-1 px-2.5 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
                        />
                        {q.options.length > 2 && q.questionType !== 'true_false' && (
                          <button
                            type="button"
                            title="Xóa đáp án"
                            onClick={() => removeOption(qi, oi)}
                            className="p-1 rounded hover:bg-[#FEE2E2] text-[#B91C1C] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium mb-1">Phản hồi khi trả lời đúng</label>
                      <input
                        value={q.feedbackCorrect ?? ''}
                        onChange={(e) => {
                          const next = [...items];
                          next[qi] = { ...next[qi], feedbackCorrect: e.target.value };
                          updateItems(next, q.filePath);
                        }}
                        placeholder="Chính xác!"
                        className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Phản hồi khi trả lời sai</label>
                      <input
                        value={q.feedbackIncorrect ?? ''}
                        onChange={(e) => {
                          const next = [...items];
                          next[qi] = { ...next[qi], feedbackIncorrect: e.target.value };
                          updateItems(next, q.filePath);
                        }}
                        placeholder="Chưa chính xác, hãy xem lại nội dung."
                        className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
