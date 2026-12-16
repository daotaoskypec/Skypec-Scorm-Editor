import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Search,
  Trash2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { StoragePanel } from './StoragePanel.tsx';
import { t } from '../../shared/locales.ts';
import type { ProjectSummary, VendorDetectionResult } from '../../shared/types.ts';
import { ConfirmDialog } from '../common/Modals.tsx';
import { fetchJson, parseJsonResponse, uploadFileSmart } from '../../shared/apiClient.ts';
import { removeProjectFromVault, saveProjectToVault } from '../../core/session/browserProjectVault.ts';
import { clearStudioSession, loadStudioSession } from '../../core/session/sessionPersistence.ts';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const DashboardView: React.FC<{
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onOpenHtml5Modal: () => void;
}> = ({ fileInputRef, onOpenHtml5Modal }) => {
  const { language, projects, loadingProjects, openProject, fetchProjects, setNotice } = useStudioStore();
  const [search, setSearch] = useState('');
  const [versionFilter, setVersionFilter] = useState<'all' | '1.2' | '2004' | 'html5'>('all');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProjectSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const dropInputRef = useRef<HTMLInputElement | null>(null);

  const handleUploadZip = async (file: File) => {
    if (uploading) return;
    setUploading(true);
    try {
      const data = await uploadFileSmart<{ project: ProjectSummary; vendor: VendorDetectionResult }>(
        '/api/projects/import-zip',
        file
      );
      await saveProjectToVault({
        projectId: data.project.id,
        name: data.project.name,
        courseTitle: data.project.courseTitle,
        scormVersion: data.project.scormVersion,
        sourceType: data.project.sourceType,
        sizeBytes: file.size,
        updatedAt: data.project.updatedAt || new Date().toISOString(),
        zipBlob: file,
      });
      await fetchProjects();
      setNotice({ type: 'success', text: `Đã nhập gói "${data.project.courseTitle}" và sao lưu an toàn.` });
      await openProject(data.project.id);
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setUploading(false);
    }
  };

  const confirmDeleteProject = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await fetchJson(`/api/projects/${deleteTarget.id}`, { method: 'DELETE' }, 'Không thể xóa dự án');
      await removeProjectFromVault(deleteTarget.id);
      if (loadStudioSession()?.projectId === deleteTarget.id) {
        clearStudioSession();
      }
      await fetchProjects();
      setNotice({ type: 'success', text: `Đã xóa dự án "${deleteTarget.courseTitle}".` });
      setDeleteTarget(null);
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setDeleting(false);
    }
  };

  const handleLoadFixtures = async () => {
    try {
      const res = await fetch('/api/projects/load-fixtures', { method: 'POST' });
      const data = await parseJsonResponse<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Không thể nạp gói mẫu.');
      await fetchProjects();
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    }
  };

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      const q = search.trim().toLowerCase();
      const matchesQ =
        !q ||
        p.courseTitle.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.vendorName.toLowerCase().includes(q) ||
        p.scormVersion.toLowerCase().includes(q);
      const matchesVer =
        versionFilter === 'all' ||
        (versionFilter === '1.2' && p.scormVersion === '1.2') ||
        (versionFilter === '2004' && p.scormVersion.startsWith('2004')) ||
        (versionFilter === 'html5' && p.scormVersion === 'HTML5');
      return matchesQ && matchesVer;
    });
  }, [projects, search, versionFilter]);

  const stats = useMemo(() => {
    const total = projects.length;
    const withErrors = projects.filter((p) => p.errorCount > 0).length;
    const totalScos = projects.reduce((acc, p) => acc + p.scoCount, 0);
    const totalBytes = projects.reduce((acc, p) => acc + p.totalSizeBytes, 0);
    return { total, withErrors, totalScos, totalBytes };
  }, [projects]);

  return (
    <main className="flex-1 overflow-y-auto bg-[var(--skypec-surface)] p-3 sm:p-4">
      <div className="max-w-[1320px] mx-auto space-y-4">
        <StoragePanel refreshKey={projects.map(p=>p.id).join(',')} />
        {/* Top Hero / Dropzone + Summary Strip */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleUploadZip(file);
            }}
            className={`lg:col-span-2 rounded-lg border-2 border-dashed p-4 flex flex-col justify-between transition-colors bg-[var(--skypec-canvas)] ${
              dragging ? 'border-[#006C99] bg-[#E6F2F7]/50' : 'border-[var(--skypec-border)]'
            }`}
          >
            <div className="space-y-2">
              <div className="hidden 2xl:inline-flex items-center gap-3 rounded-md bg-white px-3 py-2 mb-2"><img src="/brand/skypec-color.png" alt="SKYPEC – Vietnam Air Petro" className="h-12 w-auto object-contain" /><span className="border-l border-slate-200 pl-3 text-xs font-semibold tracking-wide text-[#006C99]">E-LEARNING STUDIO</span></div>
              <h1 className="font-display text-2xl font-bold text-[var(--skypec-ink)]">
                {t(language, 'manageCourses')}
              </h1>
              <p className="text-sm text-[var(--skypec-ink-muted)] max-w-2xl">
                {t(language, 'dropZipHint')}. {t(language, 'supportedPackages')}
              </p>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <input
                ref={(el) => {
                  dropInputRef.current = el;
                  if (fileInputRef && 'current' in fileInputRef) {
                    (fileInputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
                  }
                }}
                type="file"
                accept=".zip"
                aria-label={t(language, 'openZip')}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadZip(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => dropInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-[#006C99] hover:bg-[#00587D] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <UploadCloud className="w-4 h-4" />
                <span>{uploading ? 'Đang giải nén & quét bảo mật...' : t(language, 'openZip')}</span>
              </button>

              <button
                type="button"
                onClick={onOpenHtml5Modal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549] text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{t(language, 'createNewHtml5Scorm')}</span>
              </button>

              {projects.length === 0 && (
                <button
                  type="button"
                  onClick={handleLoadFixtures}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md border border-[var(--skypec-border)] hover:bg-[var(--skypec-surface)] text-sm font-medium cursor-pointer whitespace-nowrap"
                >
                  <span>{t(language, 'importSample')}</span>
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--skypec-ink-muted)]">{t(language, 'offlineNotice')}</p>
          </div>

          {/* 4-metric workspace summary */}
          <div className="rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] p-4 flex flex-col justify-between">
            <h2 className="font-display text-sm font-semibold text-[var(--skypec-ink-muted)]">
              {t(language, 'workspaceOverview')}
            </h2>
            <dl className="grid grid-cols-2 gap-4 my-3">
              <div>
                <dt className="text-xs text-[var(--skypec-ink-muted)]">{t(language, 'coursePackages')}</dt>
                <dd className="text-2xl font-bold tabular-nums text-[var(--skypec-ink)]">{stats.total}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--skypec-ink-muted)]">{t(language, 'scoTotal')}</dt>
                <dd className="text-2xl font-bold tabular-nums text-[var(--skypec-ink)]">{stats.totalScos}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--skypec-ink-muted)]">{t(language, 'invalidPackages')}</dt>
                <dd
                  className={`text-2xl font-bold tabular-nums ${
                    stats.withErrors > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                  }`}
                >
                  {stats.withErrors}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--skypec-ink-muted)]">{t(language, 'storageUsed')}</dt>
                <dd className="text-xl font-bold tabular-nums text-[var(--skypec-ink)]">
                  {formatBytes(stats.totalBytes)}
                </dd>
              </div>
            </dl>
            <div className="text-xs text-[var(--skypec-ink-muted)] border-t border-[var(--skypec-border)] pt-3">
              {t(language, 'databaseInfo')}
            </div>
          </div>
        </section>

        {/* Search & Filter Toolbar */}
        <section className="rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--skypec-border)] flex flex-wrap items-center justify-between gap-4">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--skypec-ink-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t(language, 'searchProjects')}
                aria-label={t(language, 'searchProjects')}
                className="w-full pl-9 pr-3 py-1.5 text-sm rounded-md border border-[var(--skypec-border)] bg-[var(--skypec-surface)] text-[var(--skypec-ink)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--skypec-surface)] rounded-md border border-[var(--skypec-border)]">
              {(
                [
                  { id: 'all', label: t(language, 'allVersions') },
                  { id: '1.2', label: t(language, 'scorm12') },
                  { id: '2004', label: t(language, 'scorm2004') },
                  { id: 'html5', label: t(language, 'html5') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setVersionFilter(tab.id)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    versionFilter === tab.id
                      ? 'bg-[#006C99] text-white'
                      : 'text-[var(--skypec-ink)] hover:bg-black/5'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loadingProjects ? (
            <div className="p-8 text-center text-sm text-[var(--skypec-ink-muted)]">
              {t(language, 'loadingProjects')}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="font-semibold text-[var(--skypec-ink)]">{t(language, 'noProjects')}</p>
              <p className="text-sm text-[var(--skypec-ink-muted)]">{t(language, 'noProjectsHint')}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="project-table w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--skypec-border)] bg-[var(--skypec-surface)] text-xs font-semibold text-[var(--skypec-ink-muted)]">
                    <th className="py-2.5 px-4">{t(language, 'courseName')}</th>
                    <th className="py-2.5 px-3">{t(language, 'standard')}</th>
                    <th className="py-2.5 px-3">{t(language, 'authoringTool')}</th>
                    <th className="py-2.5 px-3 text-right">{t(language, 'scos')}</th>
                    <th className="py-2.5 px-3 text-right">{t(language, 'size')}</th>
                    <th className="py-2.5 px-3">{t(language, 'editCapability')}</th>
                    <th className="py-2.5 px-3">{t(language, 'validation')}</th>
                    <th className="py-2.5 px-3">{t(language, 'updated')}</th>
                    <th className="py-2.5 px-4 text-right">{t(language, 'actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--skypec-border)]">
                  {filtered.map((p) => (
                    <tr key={p.id} className="hover:bg-[var(--skypec-surface)]/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[var(--skypec-ink)]">{p.courseTitle}</div>
                        <div className="text-xs text-[var(--skypec-ink-muted)]">
                          {p.name} · {p.fileCount} {language === 'vi' ? 'tệp' : 'files'} · {p.resourceCount} {language === 'vi' ? 'tài nguyên' : 'resources'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono text-xs">{p.scormVersion}</td>
                      <td className="py-3 px-3 whitespace-nowrap text-xs">
                        {p.vendorName} ({Math.round(p.vendorConfidence * 100)}%)
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums">{p.scoCount}</td>
                      <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                        {formatBytes(p.totalSizeBytes)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-xs font-medium">{p.editCapability}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {p.errorCount > 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C]">
                            <XCircle className="w-3.5 h-3.5" />
                            <span>{p.errorCount} {language === 'vi' ? 'lỗi' : 'errors'}</span>
                          </span>
                        ) : p.warningCount > 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>{p.warningCount} {language === 'vi' ? 'cảnh báo' : 'warnings'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{t(language, 'valid')}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-xs tabular-nums text-[var(--skypec-ink-muted)]">
                        {formatDate(p.updatedAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openProject(p.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white text-xs font-semibold cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>{t(language, 'openInStudio')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            aria-label={`${t(language, 'deleteProject')} ${p.courseTitle}`}
                            className="p-1.5 rounded border border-[var(--skypec-border)] hover:border-[#B91C1C] hover:text-[#B91C1C] text-[var(--skypec-ink-muted)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xóa dự án SCORM"
        message={`Bạn có chắc muốn xóa dự án "${deleteTarget?.courseTitle ?? ''}" cùng toàn bộ tệp workspace, bản sao lưu và lịch sử snapshot?`}
        warningText="Thao tác này không thể hoàn tác. Hãy xuất gói ZIP trước nếu bạn cần lưu trữ dự phòng."
        confirmLabel="Xóa dự án"
        danger
        busy={deleting}
        onConfirm={confirmDeleteProject}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </main>
  );
};
