import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bold,
  ChevronDown,
  ChevronRight,
  Crop,
  Eye,
  EyeOff,
  FileAudio,
  Film,
  History,
  ImagePlus,
  Italic,
  Layers,
  MousePointerClick,
  Palette,
  Play,
  RotateCcw,
  Save,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  Type,
  Underline,
  Upload,
} from 'lucide-react';
import { isVisualDraftDirty, useStudioStore, type VisualDraft } from '../../store/useStudioStore.ts';
import type { ButtonActionType } from '../../shared/types.ts';
import { t } from '../../shared/locales.ts';
import { flattenScos } from '../../core/manifest/manifestParser.ts';
import { ConfirmDialog } from '../common/Modals.tsx';
import { fetchJson, parseJsonResponse, uploadFileSmart } from '../../shared/apiClient.ts';
import { isCroppableRasterImagePath, resolveWorkspaceImagePath } from '../../core/media/imageCropMath.ts';
import {
  buildEffectPatchFromConfig,
  DEFAULT_ELEMENT_EFFECT_CONFIG,
  parseEffectConfigFromElement,
  STUDIO_HOVER_EFFECTS,
  STUDIO_MOTION_EFFECTS,
  type ElementEffectConfig,
  type StudioHoverEffectId,
  type StudioMotionEffectId,
} from '../../core/editor/elementEffects.ts';
import { ImageCropModal } from './ImageCropModal.tsx';

function postToVisualSandbox(message: unknown) {
  const frame = document.querySelector<HTMLIFrameElement>('iframe[data-visual-sandbox="1"]');
  frame?.contentWindow?.postMessage(message, '*');
}

function InspectorSection({
  title,
  summary,
  icon,
  open,
  onToggle,
  testId,
  children,
}: {
  title: string;
  summary?: string;
  icon: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  testId?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="border border-[var(--skypec-border)] rounded bg-[var(--skypec-surface)] overflow-hidden"
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left bg-[var(--skypec-canvas)]/70 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] cursor-pointer transition-colors"
      >
        <span className="inline-flex items-center gap-1.5 font-semibold text-xs text-[#006C99] min-w-0">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--skypec-ink-muted)]" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--skypec-ink-muted)]" />
          )}
          {icon}
          <span className="truncate">{title}</span>
        </span>
        {summary && (
          <span className="text-[11px] text-[var(--skypec-ink-muted)] truncate max-w-[110px] tabular-nums shrink-0">
            {summary}
          </span>
        )}
      </button>
      {open && (
        <div className="p-2.5 space-y-2.5 border-t border-[var(--skypec-border)]">
          {children}
        </div>
      )}
    </div>
  );
}

export const RightInspector: React.FC = () => {
  const {
    language,
    activeProject,
    activeScoId,
    rightTab,
    setRightTab,
    setCenterTab,
    visualSelection,
    visualFilePath,
    visualDraft,
    visualOriginalText,
    currentSlideContext,
    setVisualSelection,
    updateVisualDraft,
    commitVisualDraft,
    triggerReplayEffect,
    setActiveProjectPayload,
    resetWorkspaceAfterMutation,
    bumpPlayerKey,
    runtimeValues,
    simulateCommitFailure,
    simulateNetworkError,
    setSimulationFlags,
    startNewAttempt,
    setNotice,
  } = useStudioStore();

  const patchBusy = useRef(false);
  const [snapLabel, setSnapLabel] = useState('');
  const [confirmSnap, setConfirmSnap] = useState<{
    type: 'delete' | 'restore';
    versionId: string;
    label: string;
  } | null>(null);
  const [snapBusy, setSnapBusy] = useState(false);
  const [aiTask, setAiTask] = useState<'proofread' | 'rewrite' | 'quiz' | 'explain_code' | 'explain_validation' | 'translate'>('proofread');
  const [aiInput, setAiInput] = useState('');
  const [aiConsent, setAiConsent] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiOutput, setAiOutput] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [cropTargetPath, setCropTargetPath] = useState<string | null>(null);
  const [motionCategory, setMotionCategory] = useState<'all' | 'entrance' | 'emphasis' | 'exit'>('all');
  const [openSections, setOpenSections] = useState<{
    content: boolean;
    motion: boolean;
    hover: boolean;
    filters: boolean;
    appearance: boolean;
    layout: boolean;
  }>({
    content: true,
    motion: true,
    hover: false,
    filters: false,
    appearance: false,
    layout: false,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const voiceUpRef = useRef<HTMLInputElement | null>(null);
  const imageUpRef = useRef<HTMLInputElement | null>(null);
  const videoUpRef = useRef<HTMLInputElement | null>(null);

  if (!activeProject) return null;
  const proj = activeProject.project;
  const is2004 = proj.scormVersion.startsWith('2004');
  const scos = activeProject.manifest ? flattenScos(activeProject.manifest.organizations) : [];
  const fallbackHtmlPath = (
    currentSlideContext?.filePath ||
    visualFilePath ||
    scos.find((s) => s.identifier === activeScoId)?.launchUrl ||
    scos[0]?.launchUrl ||
    'index.html'
  ).split('?')[0];

  const applyVisualPatch = async (action: 'update' | 'duplicate' | 'delete' | 'moveUp' | 'moveDown' = 'update') => {
    if (action === 'update') {
      await commitVisualDraft();
      return;
    }
    if (!visualSelection || !visualFilePath || patchBusy.current) return;
    patchBusy.current = true;
    try {
      if (action !== 'delete' && isVisualDraftDirty(visualDraft)) {
        await commitVisualDraft({ silent: true });
      }
      const newSelector =
        action === 'moveUp'
          ? visualSelection.movedUpSelector
          : action === 'moveDown'
          ? visualSelection.movedDownSelector
          : undefined;
      const res = await fetch(`/api/projects/${proj.id}/visual-patch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filePath: visualFilePath,
          originalText: visualOriginalText,
          slideKey: currentSlideContext?.slideKey,
          patch: {
            selector: visualSelection.selector,
            action,
            ...(newSelector ? { newSelector } : {}),
          },
        }),
      });
      const data = await parseJsonResponse<{
        applied?: boolean;
        reason?: string;
        error?: string;
        payload?: NonNullable<typeof activeProject>;
        duplicatedId?: string;
        sourceType?: string;
      }>(res);
      if (res.ok && data.applied && data.payload) {
        setActiveProjectPayload(data.payload);
        bumpPlayerKey();
        if (action === 'duplicate') {
          postToVisualSandbox({
            type: 'SCORM_VISUAL_DOM_ACTION',
            action: 'duplicate',
            itemId: data.duplicatedId,
            sourceType: data.sourceType,
          });
        } else {
          postToVisualSandbox({ type: 'SCORM_VISUAL_DOM_ACTION', action });
          if (action === 'delete') setVisualSelection(null);
        }
        setNotice({
          type: 'success',
          text:
            action === 'duplicate'
              ? 'Đã nhân bản phần tử trên slide hiện tại.'
              : action === 'delete'
              ? 'Đã xóa phần tử khỏi slide hiện tại.'
              : action === 'moveUp'
              ? 'Đã đưa phần tử lên trước.'
              : action === 'moveDown'
              ? 'Đã đưa phần tử xuống sau.'
              : data.sourceType === 'slide-overrides'
              ? 'Đã lưu thay đổi cho slide hiện tại.'
              : `Đã lưu thay đổi trực quan vào ${visualFilePath}`,
        });
      } else {
        setNotice({
          type: 'error',
          text: data.reason || 'Không ánh xạ được selector để lưu trực tiếp. Hãy sửa trong Mã nguồn.',
        });
      }
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      patchBusy.current = false;
    }
  };

  const handleSlideMediaReplace = async (targetRelPath: string, file: File) => {
    setUploadingMedia(true);
    try {
      const data = await uploadFileSmart<{
        ok?: boolean;
        error?: string;
        payload: NonNullable<typeof activeProject>;
      }>(`/api/projects/${proj.id}/slide-media/upload`, file, {
        mode: 'replace',
        targetRelPath,
      });
      if (!data.ok) throw new Error(data.error || 'Lỗi thay thế tệp trên slide');
      setActiveProjectPayload(data.payload);
      bumpPlayerKey();
      postToVisualSandbox({ type: 'SCORM_VISUAL_MEDIA_REFRESH', rawSrc: targetRelPath });
      setNotice({ type: 'success', text: `Đã thay thế tệp ${targetRelPath} trên slide hiện tại.` });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSlideMediaUploadInsert = async (kind: 'image' | 'audio' | 'video', file: File) => {
    setUploadingMedia(true);
    try {
      const fields: Record<string, string> = {
        mode: 'insert',
        kind,
        filePath: fallbackHtmlPath,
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
      if (!data.ok) throw new Error(data.error || 'Lỗi tải lên slide');
      setActiveProjectPayload(data.payload);
      bumpPlayerKey();
      postToVisualSandbox({ type: 'SCORM_VISUAL_INSERT_PREVIEW', sourceType: data.sourceType, item: data.item });
      setNotice({ type: 'success', text: `Đã tải ${file.name} lên slide hiện tại.` });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setUploadingMedia(false);
    }
  };

  const createSnapshot = async () => {
    try {
      const saved = await useStudioStore.getState().flushPendingEdits(proj.id);
      if (!saved.ok) throw new Error(saved.error || 'Không thể lưu trước khi chụp phiên bản.');
      const data = await fetchJson<{ versions: typeof activeProject.versions }>(
        `/api/projects/${proj.id}/versions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ label: snapLabel.trim() || 'Bản chụp thủ công' }),
        },
        'Không thể tạo bản chụp phiên bản mới.'
      );
      const current = useStudioStore.getState().activeProject;
      if (current?.project.id !== proj.id) return;
      setActiveProjectPayload({ ...current, versions: data.versions });
      setSnapLabel('');
      setNotice({ type: 'success', text: 'Đã tạo bản chụp phiên bản mới.' });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    }
  };

  const handleConfirmSnapAction = async () => {
    if (!confirmSnap || snapBusy) return;
    setSnapBusy(true);
    try {
      if (confirmSnap.type === 'delete') {
        const data = await fetchJson<{ versions: typeof activeProject.versions }>(
          `/api/projects/${proj.id}/versions/${confirmSnap.versionId}`,
          { method: 'DELETE' },
          'Không thể xóa bản chụp.'
        );
        setActiveProjectPayload({ ...activeProject, versions: data.versions });
        setNotice({ type: 'success', text: `Đã xóa bản chụp "${confirmSnap.label}".` });
      } else {
        const data = await fetchJson<NonNullable<typeof activeProject>>(
          `/api/projects/${proj.id}/versions/${confirmSnap.versionId}/restore`,
          { method: 'POST' },
          'Không thể khôi phục bản chụp.'
        );
        resetWorkspaceAfterMutation(data, { clearTabs: true });
        setNotice({ type: 'success', text: `Đã khôi phục toàn bộ dự án từ "${confirmSnap.label}".` });
      }
      setConfirmSnap(null);
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setSnapBusy(false);
    }
  };

  const runAiAssist = async () => {
    if (!aiConsent) {
      setNotice({ type: 'error', text: 'Vui lòng xác nhận phạm vi dữ liệu gửi tới Trợ lý AI trước khi chạy.' });
      return;
    }
    if (!aiInput.trim()) return;
    setAiLoading(true);
    setAiOutput('');
    try {
      const data = await fetchJson<{ result: string }>(
        '/api/ai/assist',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            task: aiTask,
            content: aiInput,
            language,
            context: `Khóa học: ${proj.courseTitle} (${proj.scormVersion})`,
          }),
        },
        'Lỗi AI Assistant'
      );
      setAiOutput(data.result);
    } catch (e) {
      setAiOutput((e as Error).message);
    } finally {
      setAiLoading(false);
    }
  };

  const slideMediaItems = currentSlideContext?.mediaItems ?? [];
  const slideVoiceItems = slideMediaItems.filter((m) => m.kind === 'audio');
  const slideVisualMedia = slideMediaItems.filter((m) => m.kind !== 'audio');

  return (
    <aside className="w-[320px] shrink-0 border-l border-[var(--skypec-border)] bg-[var(--skypec-surface)] flex flex-col min-h-0">
      <div className="grid grid-cols-5 border-b border-[var(--skypec-border)] bg-[var(--skypec-canvas)]">
        {[
          { id: 'simulator' as const, icon: Terminal, label: 'LMS Sim' },
          { id: 'properties' as const, icon: Sliders, label: 'Thuộc tính' },
          { id: 'slide_media' as const, icon: FileAudio, label: 'Media' },
          { id: 'versions' as const, icon: History, label: 'Phiên bản' },
          { id: 'ai' as const, icon: Sparkles, label: 'Trợ lý AI' },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = rightTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRightTab(tab.id)}
              className={`py-2.5 flex flex-col items-center justify-center gap-0.5 text-[12px] font-medium border-b-2 cursor-pointer whitespace-nowrap ${
                active
                  ? 'border-[#006C99] text-[#006C99] bg-[#E6F2F7]/50 font-semibold'
                  : 'border-transparent text-[var(--skypec-ink-muted)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-sm">
        {rightTab === 'simulator' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-sm">{t(language, 'lmsSimulator')}</h3>
              <button
                type="button"
                onClick={() => startNewAttempt(proj.id)}
                className="px-2 py-1 rounded bg-[#EECD2B] text-[#173549] font-semibold cursor-pointer"
              >
                {t(language, 'newAttempt')}
              </button>
            </div>

            <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] space-y-2">
              <div className="font-semibold text-[#006C99]">
                Học viên thử: {activeProject.learners[0]?.name ?? 'Nguyễn Văn An'}
              </div>
              <dl className="space-y-1.5 font-mono text-[13px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--skypec-ink-muted)]">Trạng thái:</dt>
                  <dd className="font-semibold">
                    {is2004
                      ? `${runtimeValues['cmi.completion_status'] ?? 'unknown'} / ${
                          runtimeValues['cmi.success_status'] ?? 'unknown'
                        }`
                      : runtimeValues['cmi.core.lesson_status'] ?? 'not attempted'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--skypec-ink-muted)]">Điểm (raw/scaled):</dt>
                  <dd className="tabular-nums">
                    {is2004
                      ? `${runtimeValues['cmi.score.raw'] || '-'} (${runtimeValues['cmi.score.scaled'] || '-'})`
                      : runtimeValues['cmi.core.score.raw'] || '-'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--skypec-ink-muted)]">Bookmark:</dt>
                  <dd className="truncate max-w-[140px]">
                    {(is2004 ? runtimeValues['cmi.location'] : runtimeValues['cmi.core.lesson_location']) || '-'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--skypec-ink-muted)]">Tổng thời gian:</dt>
                  <dd className="tabular-nums">
                    {(is2004 ? runtimeValues['cmi.total_time'] : runtimeValues['cmi.core.total_time']) || '-'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--skypec-ink-muted)]">Entry mode:</dt>
                  <dd>{(is2004 ? runtimeValues['cmi.entry'] : runtimeValues['cmi.core.entry']) || 'ab-initio'}</dd>
                </div>
              </dl>
            </div>

            <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] space-y-1">
              <div className="font-semibold">suspend_data</div>
              <pre className="text-[13px] font-mono whitespace-pre-wrap break-all text-[var(--skypec-ink-muted)] max-h-24 overflow-y-auto">
                {runtimeValues['cmi.suspend_data'] || '(Trống)'}
              </pre>
            </div>

            <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] space-y-2">
              <div className="font-semibold">Kịch bản mô phỏng lỗi</div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateCommitFailure}
                  onChange={(e) => setSimulationFlags({ commitFail: e.target.checked })}
                />
                <span>{t(language, 'simulateCommitErr')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateNetworkError}
                  onChange={(e) => setSimulationFlags({ netErr: e.target.checked })}
                />
                <span>{t(language, 'simulateOffline')}</span>
              </label>
            </div>
          </div>
        )}

        {rightTab === 'properties' && (
          <div className="space-y-3">
            <h3 className="font-display font-semibold text-sm">Thuộc tính &amp; Bố cục phần tử</h3>
            {visualSelection && visualDraft ? (
              (() => {
                const effectCfg = parseEffectConfigFromElement(
                  {
                    animation: visualDraft.animation,
                    transform: visualDraft.transform,
                    filter: visualDraft.filter,
                  },
                  {
                    ...(visualSelection.attributes || {}),
                    ...(visualDraft.changedAttributes || {}),
                  }
                );
                const applyElementEffect = (
                  partial: Partial<ElementEffectConfig>,
                  kind: 'motion' | 'hover' | 'transform' | 'filter' | 'reset'
                ) => {
                  const nextCfg: ElementEffectConfig = { ...effectCfg, ...partial };
                  if (partial.preset && partial.preset !== effectCfg.preset) {
                    const meta = STUDIO_MOTION_EFFECTS.find((m) => m.id === partial.preset);
                    if (meta) {
                      nextCfg.loop = meta.defaultLoop;
                      nextCfg.durationSec = meta.defaultDurationSec;
                    }
                  }
                  const effectPatch = buildEffectPatchFromConfig(nextCfg);
                  const draftPatch: Partial<VisualDraft> = {};
                  if (kind === 'motion' || kind === 'reset') {
                    draftPatch.animation = effectPatch.styles.animation;
                  }
                  if (kind === 'transform' || kind === 'reset') {
                    draftPatch.transform = effectPatch.styles.transform;
                  }
                  if (kind === 'filter' || kind === 'reset') {
                    draftPatch.filter = effectPatch.styles.filter;
                  }
                  if (kind === 'hover' || kind === 'reset') {
                    draftPatch.changedAttributes = effectPatch.attributes;
                  }
                  updateVisualDraft(draftPatch);
                };

                const entranceEffects = STUDIO_MOTION_EFFECTS.filter((m) => m.category === 'entrance');
                const emphasisEffects = STUDIO_MOTION_EFFECTS.filter((m) => m.category === 'emphasis');
                const exitEffects = STUDIO_MOTION_EFFECTS.filter((m) => m.category === 'exit');
                const activeMotionMeta = STUDIO_MOTION_EFFECTS.find((m) => m.id === effectCfg.preset);
                const activeHoverMeta = STUDIO_HOVER_EFFECTS.find((h) => h.id === effectCfg.hover);

                const activeFilterCount =
                  (effectCfg.rotateDeg !== 0 ? 1 : 0) +
                  (effectCfg.scalePct !== 100 ? 1 : 0) +
                  (effectCfg.blurPx > 0 ? 1 : 0) +
                  (effectCfg.brightnessPct !== 100 ? 1 : 0) +
                  (effectCfg.contrastPct !== 100 ? 1 : 0) +
                  (effectCfg.saturatePct !== 100 ? 1 : 0) +
                  (effectCfg.grayscalePct > 0 ? 1 : 0) +
                  (effectCfg.sepiaPct > 0 ? 1 : 0);

                const hasAnyEffect =
                  effectCfg.preset !== 'none' || effectCfg.hover !== 'none' || activeFilterCount > 0;

                const isButtonLike =
                  visualSelection.tagName === 'button' ||
                  visualSelection.tagName === 'a' ||
                  visualSelection.attributes?.role === 'button' ||
                  Boolean(visualSelection.attributes?.['data-studio-action']);

                return (
                  <div className="space-y-2.5">
                    {/* Selected Element Identity + Quick Image Crop */}
                    <div className="p-2.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] space-y-1.5">
                      <div className="font-mono text-[12px] text-[#006C99] font-semibold break-all">
                        &lt;{visualSelection.tagName}&gt; · {visualSelection.selector}
                      </div>
                      <div className="text-[12px] text-[var(--skypec-ink-muted)]">
                        Mức hỗ trợ: <strong>{visualSelection.capability}</strong>
                      </div>
                      {visualSelection.tagName === 'img' && (() => {
                        const imgRelPath = resolveWorkspaceImagePath(
                          visualSelection.attributes?.src,
                          visualFilePath || currentSlideContext?.filePath,
                          proj.id
                        );
                        if (!imgRelPath || !isCroppableRasterImagePath(imgRelPath)) return null;
                        return (
                          <div className="p-2 rounded border border-[#B8D8E6] bg-[#E6F2F7]/50 flex items-center justify-between gap-2">
                            <span className="font-mono text-[12px] text-[var(--skypec-ink)] truncate" title={imgRelPath}>
                              {imgRelPath.split('/').pop()}
                            </span>
                            <button
                              type="button"
                              data-testid="inspector-crop-btn"
                              onClick={() => setCropTargetPath(imgRelPath)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#006C99] hover:bg-[#00587D] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Crop className="w-3.5 h-3.5" />
                              <span>Cắt ảnh</span>
                            </button>
                          </div>
                        );
                      })()}
                    </div>

                    {/* 1. Văn bản & Hành động nút */}
                    <InspectorSection
                      testId="section-content-action"
                      title="Nội dung &amp; Hành động"
                      icon={<Type className="w-3.5 h-3.5 shrink-0" />}
                      summary={visualDraft.fontSize}
                      open={openSections.content}
                      onToggle={() => toggleSection('content')}
                    >
                      <div>
                        <label className="block font-medium mb-1">
                          Nội dung chữ
                          {visualSelection.textEditable === false && (
                            <span className="ml-1.5 text-[11px] font-normal text-[#B45309]">
                              (Khối chứa nhiều phần tử con — nhấp trực tiếp vào dòng chữ/tiêu đề để sửa)
                            </span>
                          )}
                        </label>
                        <textarea
                          rows={2}
                          disabled={visualSelection.textEditable === false}
                          value={visualSelection.textEditable === false ? '' : visualDraft.textContent}
                          placeholder={
                            visualSelection.textEditable === false
                              ? 'Phần tử này đang bọc nhiều khối nội dung con. Hãy nhấp trực tiếp vào đoạn văn bản hoặc tiêu đề bên trong.'
                              : undefined
                          }
                          onChange={(e) => updateVisualDraft({ textContent: e.target.value })}
                          style={{
                            fontWeight: visualDraft.fontWeight,
                            fontStyle: visualDraft.fontStyle,
                            textDecoration: visualDraft.textDecoration,
                          }}
                          className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] disabled:opacity-60 disabled:cursor-not-allowed"
                        />
                      </div>

                      <div>
                        <label className="block font-medium mb-1">Định dạng chữ</label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="In đậm"
                            aria-pressed={visualDraft.fontWeight === '700'}
                            onClick={() =>
                              updateVisualDraft({
                                fontWeight: visualDraft.fontWeight === '700' ? 'normal' : '700',
                              })
                            }
                            className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                              visualDraft.fontWeight === '700'
                                ? 'bg-[#006C99] text-white border-[#006C99]'
                                : 'border-[var(--skypec-border)] bg-[var(--skypec-surface)] hover:bg-black/5'
                            }`}
                          >
                            <Bold className="w-3 h-3 shrink-0" />
                            <span>Đậm</span>
                          </button>
                          <button
                            type="button"
                            aria-label="In nghiêng"
                            aria-pressed={visualDraft.fontStyle === 'italic'}
                            onClick={() =>
                              updateVisualDraft({
                                fontStyle: visualDraft.fontStyle === 'italic' ? 'normal' : 'italic',
                              })
                            }
                            className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[12px] italic whitespace-nowrap cursor-pointer transition-colors ${
                              visualDraft.fontStyle === 'italic'
                                ? 'bg-[#006C99] text-white border-[#006C99]'
                                : 'border-[var(--skypec-border)] bg-[var(--skypec-surface)] hover:bg-black/5'
                            }`}
                          >
                            <Italic className="w-3 h-3 shrink-0" />
                            <span>Nghiêng</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Gạch chân"
                            aria-pressed={visualDraft.textDecoration === 'underline'}
                            onClick={() =>
                              updateVisualDraft({
                                textDecoration: visualDraft.textDecoration === 'underline' ? 'none' : 'underline',
                              })
                            }
                            className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[12px] underline whitespace-nowrap cursor-pointer transition-colors ${
                              visualDraft.textDecoration === 'underline'
                                ? 'bg-[#006C99] text-white border-[#006C99]'
                                : 'border-[var(--skypec-border)] bg-[var(--skypec-surface)] hover:bg-black/5'
                            }`}
                          >
                            <Underline className="w-3 h-3 shrink-0" />
                            <span>Gạch chân</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 text-xs">
                        <label className="col-span-1">
                          <span className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Phông chữ</span>
                          <select
                            value={visualDraft.fontFamily}
                            onChange={(e) => updateVisualDraft({ fontFamily: e.target.value })}
                            className="w-full border border-[var(--skypec-border)] rounded px-1.5 py-1 bg-[var(--skypec-canvas)]"
                          >
                            <option value={visualDraft.fontFamily}>{visualDraft.fontFamily}</option>
                            {['Arial', 'Tahoma', 'Verdana', 'Times New Roman', 'Georgia', 'Calibri']
                              .filter((f) => f !== visualDraft.fontFamily)
                              .map((f) => (
                                <option key={f} value={f}>
                                  {f}
                                </option>
                              ))}
                          </select>
                        </label>
                        <label>
                          <span className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Cỡ chữ</span>
                          <input
                            value={visualDraft.fontSize}
                            onChange={(e) => updateVisualDraft({ fontSize: e.target.value })}
                            className="w-full px-1.5 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums"
                          />
                        </label>
                        <label>
                          <span className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Căn lề</span>
                          <select
                            value={visualDraft.textAlign}
                            onChange={(e) => updateVisualDraft({ textAlign: e.target.value })}
                            className="w-full px-1.5 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
                          >
                            <option value="left">Trái</option>
                            <option value="center">Giữa</option>
                            <option value="right">Phải</option>
                          </select>
                        </label>
                      </div>

                      {isButtonLike && (
                        <div className="p-2.5 rounded border border-[#B8D8E6] bg-[#E6F2F7]/60 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 font-semibold text-[#006C99]">
                              <MousePointerClick className="w-4 h-4 shrink-0" />
                              <span>Hành động khi nhấp nút</span>
                            </span>
                            <button
                              type="button"
                              disabled={visualDraft.buttonAction.type === 'none'}
                              onClick={() =>
                                postToVisualSandbox({
                                  type: 'SCORM_VISUAL_TEST_BUTTON',
                                  buttonAction: visualDraft.buttonAction,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EECD2B] text-[#173549] font-semibold text-[12px] hover:bg-[#DFBE1D] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Play className="w-3 h-3" />
                              <span>Thử nút</span>
                            </button>
                          </div>

                          <div>
                            <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">Loại hành động</label>
                            <select
                              aria-label="Loại hành động nút"
                              value={visualDraft.buttonAction.type}
                              onChange={(e) => {
                                const nextType = e.target.value as ButtonActionType;
                                updateVisualDraft({
                                  actionModified: true,
                                  buttonAction: {
                                    ...visualDraft.buttonAction,
                                    type: nextType,
                                    ...(nextType === 'popup' && !visualDraft.buttonAction.popupTitle
                                      ? { popupTitle: 'Thông tin bổ sung' }
                                      : {}),
                                    ...(nextType === 'popup' && !visualDraft.buttonAction.popupMessage
                                      ? { popupMessage: 'Nội dung phản hồi khi học viên nhấp nút này.' }
                                      : {}),
                                  },
                                });
                              }}
                              className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]"
                            >
                              <option value="none">Không gán hành động (chỉ hiển thị)</option>
                              <option value="popup">Hiện hộp thoại thông báo / Ghi chú</option>
                              <option value="next_slide">Chuyển tới slide tiếp theo</option>
                              <option value="prev_slide">Quay lại slide trước</option>
                              <option value="open_url">Mở liên kết / Tài liệu (URL hoặc tệp)</option>
                              <option value="scorm_complete">Đánh dấu hoàn thành (SCORM LMS)</option>
                            </select>
                          </div>

                          {visualDraft.buttonAction.type === 'popup' && (
                            <div className="space-y-1.5">
                              <div>
                                <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">
                                  Tiêu đề hộp thoại
                                </label>
                                <input
                                  aria-label="Tiêu đề hộp thoại"
                                  value={visualDraft.buttonAction.popupTitle ?? ''}
                                  onChange={(e) =>
                                    updateVisualDraft({
                                      actionModified: true,
                                      buttonAction: { ...visualDraft.buttonAction, popupTitle: e.target.value },
                                    })
                                  }
                                  placeholder="Thông tin bổ sung"
                                  className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]"
                                />
                              </div>
                              <div>
                                <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">
                                  Nội dung hiển thị khi bấm
                                </label>
                                <textarea
                                  rows={2}
                                  aria-label="Nội dung hộp thoại"
                                  value={visualDraft.buttonAction.popupMessage ?? ''}
                                  onChange={(e) =>
                                    updateVisualDraft({
                                      actionModified: true,
                                      buttonAction: { ...visualDraft.buttonAction, popupMessage: e.target.value },
                                    })
                                  }
                                  placeholder="Nhập nội dung giải thích hoặc lưu ý..."
                                  className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]"
                                />
                              </div>
                            </div>
                          )}

                          {visualDraft.buttonAction.type === 'open_url' && (
                            <div className="space-y-1.5">
                              <div>
                                <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">
                                  Đường dẫn URL hoặc tệp trong gói
                                </label>
                                <input
                                  aria-label="Đường dẫn liên kết"
                                  value={visualDraft.buttonAction.url ?? ''}
                                  onChange={(e) =>
                                    updateVisualDraft({
                                      actionModified: true,
                                      buttonAction: { ...visualDraft.buttonAction, url: e.target.value },
                                    })
                                  }
                                  placeholder="https://... hoặc assets/tai-lieu.pdf"
                                  className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]"
                                />
                              </div>
                              <label className="flex items-center gap-1.5 cursor-pointer text-[12px]">
                                <input
                                  type="checkbox"
                                  checked={visualDraft.buttonAction.openInNewTab !== false}
                                  onChange={(e) =>
                                    updateVisualDraft({
                                      actionModified: true,
                                      buttonAction: { ...visualDraft.buttonAction, openInNewTab: e.target.checked },
                                    })
                                  }
                                />
                                <span>Mở trong tab mới</span>
                              </label>
                            </div>
                          )}

                          {visualDraft.buttonAction.type === 'scorm_complete' && (
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-2 gap-1.5">
                                <div>
                                  <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">
                                    Trạng thái LMS
                                  </label>
                                  <select
                                    aria-label="Trạng thái LMS"
                                    value={visualDraft.buttonAction.completionStatus || 'completed'}
                                    onChange={(e) =>
                                      updateVisualDraft({
                                        actionModified: true,
                                        buttonAction: {
                                          ...visualDraft.buttonAction,
                                          completionStatus: e.target.value as 'completed' | 'passed',
                                        },
                                      })
                                    }
                                    className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]"
                                  >
                                    <option value="completed">completed (Hoàn thành)</option>
                                    <option value="passed">passed (Đạt)</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">
                                    Điểm (0–100)
                                  </label>
                                  <input
                                    aria-label="Điểm số SCORM"
                                    value={visualDraft.buttonAction.scoreRaw ?? ''}
                                    onChange={(e) =>
                                      updateVisualDraft({
                                        actionModified: true,
                                        buttonAction: { ...visualDraft.buttonAction, scoreRaw: e.target.value },
                                      })
                                    }
                                    placeholder="100"
                                    className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] tabular-nums"
                                  />
                                </div>
                              </div>
                              <div>
                                <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">
                                  Thông báo khi ghi nhận
                                </label>
                                <input
                                  aria-label="Thông báo hoàn thành"
                                  value={visualDraft.buttonAction.popupMessage ?? ''}
                                  onChange={(e) =>
                                    updateVisualDraft({
                                      actionModified: true,
                                      buttonAction: { ...visualDraft.buttonAction, popupMessage: e.target.value },
                                    })
                                  }
                                  placeholder="Đã ghi nhận hoàn thành bài học!"
                                  className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </InspectorSection>

                    {/* 2. Hiệu ứng Chuyển động (Xuất hiện / Nhấn mạnh / Thoát) */}
                    <InspectorSection
                      testId="section-motion-effects"
                      title="Hiệu ứng Chuyển động"
                      icon={<Sparkles className="w-3.5 h-3.5 shrink-0" />}
                      summary={
                        effectCfg.preset === 'none'
                          ? 'Chưa bật'
                          : `${activeMotionMeta?.label.split('(')[0].trim() || effectCfg.preset} · ${effectCfg.durationSec.toFixed(1)}s`
                      }
                      open={openSections.motion}
                      onToggle={() => toggleSection('motion')}
                    >
                      {/* Segmented category filter */}
                      <div className="grid grid-cols-4 gap-1 p-0.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] text-[11px]">
                        {(
                          [
                            { id: 'all', label: 'Tất cả' },
                            { id: 'entrance', label: 'Xuất hiện' },
                            { id: 'emphasis', label: 'Nhấn mạnh' },
                            { id: 'exit', label: 'Thoát' },
                          ] as const
                        ).map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            data-testid={`effect-cat-${cat.id}`}
                            onClick={() => setMotionCategory(cat.id)}
                            className={`py-1 rounded font-medium text-center cursor-pointer transition-colors whitespace-nowrap ${
                              motionCategory === cat.id
                                ? 'bg-[#006C99] text-white'
                                : 'text-[var(--skypec-ink-muted)] hover:bg-black/5'
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-[var(--skypec-ink)]">
                          Chọn kiểu chuyển động
                        </label>
                        <select
                          aria-label="Hiệu ứng chuyển động"
                          data-testid="effect-motion-select"
                          value={effectCfg.preset}
                          onChange={(e) =>
                            applyElementEffect(
                              { preset: e.target.value as StudioMotionEffectId },
                              'motion'
                            )
                          }
                          className="w-full px-2 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] text-xs"
                        >
                          <option value="none">Không hiệu ứng</option>
                          {(motionCategory === 'all' || motionCategory === 'entrance') && (
                            <optgroup label="Xuất hiện khi mở slide">
                              {entranceEffects.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {(motionCategory === 'all' || motionCategory === 'emphasis') && (
                            <optgroup label="Nhấn mạnh &amp; thu hút">
                              {emphasisEffects.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {(motionCategory === 'all' || motionCategory === 'exit') && (
                            <optgroup label="Thoát / Biến mất">
                              {exitEffects.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>

                      {effectCfg.preset !== 'none' && (
                        <div className="space-y-2 pt-0.5">
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <label className="block">
                              <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                                <span>Thời lượng</span>
                                <span className="tabular-nums font-medium">{effectCfg.durationSec.toFixed(1)}s</span>
                              </span>
                              <input
                                aria-label="Thời lượng hiệu ứng"
                                type="range"
                                min="0.2"
                                max="4.0"
                                step="0.1"
                                value={effectCfg.durationSec}
                                onChange={(e) =>
                                  applyElementEffect({ durationSec: Number(e.target.value) }, 'motion')
                                }
                                className="w-full"
                              />
                            </label>
                            <label className="block">
                              <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                                <span>Độ trễ</span>
                                <span className="tabular-nums font-medium">{effectCfg.delaySec.toFixed(1)}s</span>
                              </span>
                              <input
                                aria-label="Độ trễ hiệu ứng"
                                type="range"
                                min="0"
                                max="3.0"
                                step="0.1"
                                value={effectCfg.delaySec}
                                onChange={(e) =>
                                  applyElementEffect({ delaySec: Number(e.target.value) }, 'motion')
                                }
                                className="w-full"
                              />
                            </label>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                              <input
                                type="checkbox"
                                checked={effectCfg.loop}
                                onChange={(e) => applyElementEffect({ loop: e.target.checked }, 'motion')}
                              />
                              <span>Lặp lại liên tục</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => triggerReplayEffect()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#006C99] hover:bg-[#00587D] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              <Play className="w-3 h-3 shrink-0" />
                              <span>Chạy thử</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </InspectorSection>

                    {/* 3. Hiệu ứng Di chuột (Hover) */}
                    <InspectorSection
                      testId="section-hover-effects"
                      title="Hiệu ứng Di chuột (Hover)"
                      icon={<MousePointerClick className="w-3.5 h-3.5 shrink-0" />}
                      summary={effectCfg.hover === 'none' ? 'Không' : activeHoverMeta?.label.split('(')[0].trim()}
                      open={openSections.hover}
                      onToggle={() => toggleSection('hover')}
                    >
                      <div className="space-y-1.5">
                        <select
                          aria-label="Hiệu ứng di chuột"
                          data-testid="effect-hover-select"
                          value={effectCfg.hover}
                          onChange={(e) =>
                            applyElementEffect(
                              { hover: e.target.value as StudioHoverEffectId },
                              'hover'
                            )
                          }
                          className="w-full px-2 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] text-xs"
                        >
                          {STUDIO_HOVER_EFFECTS.map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.label}
                            </option>
                          ))}
                        </select>
                        <p className="text-[11px] text-[var(--skypec-ink-muted)] leading-snug">
                          Tự kích hoạt khi người học đưa con trỏ chuột qua đối tượng trong bài giảng.
                        </p>
                      </div>
                    </InspectorSection>

                    {/* 4. Bộ lọc Màu & Biến đổi */}
                    <InspectorSection
                      testId="section-filters-transform"
                      title="Bộ lọc &amp; Biến đổi"
                      icon={<SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />}
                      summary={activeFilterCount > 0 ? `${activeFilterCount} tinh chỉnh` : 'Mặc định'}
                      open={openSections.filters}
                      onToggle={() => toggleSection('filters')}
                    >
                      <div className="space-y-2 text-xs">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--skypec-ink-muted)]">
                          Biến đổi hình học
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block">
                            <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                              <span>Xoay góc</span>
                              <span className="tabular-nums font-medium">{effectCfg.rotateDeg}°</span>
                            </span>
                            <input
                              aria-label="Xoay góc"
                              type="range"
                              min="-180"
                              max="180"
                              step="1"
                              value={effectCfg.rotateDeg}
                              onChange={(e) =>
                                applyElementEffect({ rotateDeg: Number(e.target.value) }, 'transform')
                              }
                              className="w-full"
                            />
                          </label>
                          <label className="block">
                            <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                              <span>Thu phóng</span>
                              <span className="tabular-nums font-medium">{effectCfg.scalePct}%</span>
                            </span>
                            <input
                              aria-label="Thu phóng tỉ lệ"
                              type="range"
                              min="50"
                              max="200"
                              step="5"
                              value={effectCfg.scalePct}
                              onChange={(e) =>
                                applyElementEffect({ scalePct: Number(e.target.value) }, 'transform')
                              }
                              className="w-full"
                            />
                          </label>
                        </div>

                        <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--skypec-ink-muted)] pt-1 border-t border-[var(--skypec-border)]">
                          Bộ lọc hình ảnh &amp; màu
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block">
                            <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                              <span>Làm mờ</span>
                              <span className="tabular-nums font-medium">{effectCfg.blurPx}px</span>
                            </span>
                            <input
                              aria-label="Làm mờ"
                              type="range"
                              min="0"
                              max="10"
                              step="0.5"
                              value={effectCfg.blurPx}
                              onChange={(e) =>
                                applyElementEffect({ blurPx: Number(e.target.value) }, 'filter')
                              }
                              className="w-full"
                            />
                          </label>
                          <label className="block">
                            <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                              <span>Độ sáng</span>
                              <span className="tabular-nums font-medium">{effectCfg.brightnessPct}%</span>
                            </span>
                            <input
                              aria-label="Độ sáng"
                              type="range"
                              min="50"
                              max="150"
                              step="5"
                              value={effectCfg.brightnessPct}
                              onChange={(e) =>
                                applyElementEffect({ brightnessPct: Number(e.target.value) }, 'filter')
                              }
                              className="w-full"
                            />
                          </label>
                          <label className="block">
                            <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                              <span>Tương phản</span>
                              <span className="tabular-nums font-medium">{effectCfg.contrastPct}%</span>
                            </span>
                            <input
                              aria-label="Độ tương phản"
                              type="range"
                              min="50"
                              max="200"
                              step="5"
                              value={effectCfg.contrastPct}
                              onChange={(e) =>
                                applyElementEffect({ contrastPct: Number(e.target.value) }, 'filter')
                              }
                              className="w-full"
                            />
                          </label>
                          <label className="block">
                            <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                              <span>Bão hòa màu</span>
                              <span className="tabular-nums font-medium">{effectCfg.saturatePct}%</span>
                            </span>
                            <input
                              aria-label="Độ bão hòa màu"
                              type="range"
                              min="0"
                              max="200"
                              step="5"
                              value={effectCfg.saturatePct}
                              onChange={(e) =>
                                applyElementEffect({ saturatePct: Number(e.target.value) }, 'filter')
                              }
                              className="w-full"
                            />
                          </label>
                          <label className="block">
                            <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                              <span>Đen trắng</span>
                              <span className="tabular-nums font-medium">{effectCfg.grayscalePct}%</span>
                            </span>
                            <input
                              aria-label="Đen trắng"
                              type="range"
                              min="0"
                              max="100"
                              step="5"
                              value={effectCfg.grayscalePct}
                              onChange={(e) =>
                                applyElementEffect({ grayscalePct: Number(e.target.value) }, 'filter')
                              }
                              className="w-full"
                            />
                          </label>
                          <label className="block">
                            <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                              <span>Màu Sepia</span>
                              <span className="tabular-nums font-medium">{effectCfg.sepiaPct}%</span>
                            </span>
                            <input
                              aria-label="Màu cổ điển Sepia"
                              type="range"
                              min="0"
                              max="100"
                              step="5"
                              value={effectCfg.sepiaPct}
                              onChange={(e) =>
                                applyElementEffect({ sepiaPct: Number(e.target.value) }, 'filter')
                              }
                              className="w-full"
                            />
                          </label>
                        </div>
                      </div>

                      {hasAnyEffect && (
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => applyElementEffect(DEFAULT_ELEMENT_EFFECT_CONFIG, 'reset')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--skypec-border)] hover:bg-black/5 text-xs text-[var(--skypec-ink-muted)] whitespace-nowrap cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3 shrink-0" />
                            <span>Đặt lại tất cả hiệu ứng</span>
                          </button>
                        </div>
                      )}
                    </InspectorSection>

                    {/* 5. Màu sắc, Nền & Viền */}
                    <InspectorSection
                      testId="section-appearance"
                      title="Màu sắc, Nền &amp; Viền"
                      icon={<Palette className="w-3.5 h-3.5 shrink-0" />}
                      summary={`${Math.round(Number(visualDraft.opacity) * 100)}%`}
                      open={openSections.appearance}
                      onToggle={() => toggleSection('appearance')}
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-medium mb-1">Màu chữ</label>
                          <input
                            type="color"
                            value={visualDraft.color}
                            onChange={(e) => updateVisualDraft({ color: e.target.value, colorModified: true })}
                            className="w-full h-8 rounded border border-[var(--skypec-border)]"
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">Màu nền</label>
                          <input
                            type="color"
                            value={visualDraft.backgroundColor}
                            onChange={(e) => updateVisualDraft({ backgroundColor: e.target.value, bgModified: true })}
                            className="w-full h-8 rounded border border-[var(--skypec-border)]"
                          />
                        </div>
                      </div>

                      <label className="block text-xs">
                        <span className="flex justify-between text-[var(--skypec-ink-muted)]">
                          <span>Độ mờ (Opacity)</span>
                          <span className="tabular-nums font-medium">{Math.round(Number(visualDraft.opacity) * 100)}%</span>
                        </span>
                        <input
                          className="w-full"
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={visualDraft.opacity}
                          onChange={(e) => updateVisualDraft({ opacity: e.target.value })}
                        />
                      </label>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <label>
                          Giãn chữ
                          <select
                            className="w-full border border-[var(--skypec-border)] rounded p-1 bg-[var(--skypec-canvas)]"
                            value={visualDraft.letterSpacing}
                            onChange={(e) => updateVisualDraft({ letterSpacing: e.target.value })}
                          >
                            {Array.from(
                              new Set([visualDraft.letterSpacing, 'normal', '-1px', '0px', '1px', '2px', '4px'])
                            ).map((v) => (
                              <option key={v}>{v}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Giãn dòng
                          <select
                            className="w-full border border-[var(--skypec-border)] rounded p-1 bg-[var(--skypec-canvas)]"
                            value={visualDraft.lineHeight}
                            onChange={(e) => updateVisualDraft({ lineHeight: e.target.value })}
                          >
                            {Array.from(new Set([visualDraft.lineHeight, 'normal', '1', '1.2', '1.5', '2'])).map(
                              (v) => (
                                <option key={v}>{v}</option>
                              )
                            )}
                          </select>
                        </label>
                        <div>
                          <label className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Bo góc</label>
                          <input
                            aria-label="Bo góc"
                            value={visualDraft.borderRadius}
                            onChange={(e) => updateVisualDraft({ borderRadius: e.target.value, transformModified: true })}
                            className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Đệm (Padding)</label>
                          <input
                            aria-label="Khoảng đệm"
                            value={visualDraft.padding}
                            onChange={(e) => updateVisualDraft({ padding: e.target.value, transformModified: true })}
                            className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums"
                          />
                        </div>
                        <label>
                          Kiểu viền
                          <select
                            className="w-full border border-[var(--skypec-border)] rounded p-1 bg-[var(--skypec-canvas)]"
                            value={visualDraft.borderStyle}
                            onChange={(e) => updateVisualDraft({ borderStyle: e.target.value })}
                          >
                            {Array.from(new Set([visualDraft.borderStyle, 'none', 'solid', 'dashed', 'dotted'])).map(
                              (v) => (
                                <option key={v}>{v}</option>
                              )
                            )}
                          </select>
                        </label>
                        <label>
                          Độ dày viền
                          <select
                            className="w-full border border-[var(--skypec-border)] rounded p-1 bg-[var(--skypec-canvas)]"
                            value={visualDraft.borderWidth}
                            onChange={(e) => updateVisualDraft({ borderWidth: e.target.value })}
                          >
                            {Array.from(new Set([visualDraft.borderWidth, '0px', '1px', '2px', '3px', '5px'])).map(
                              (v) => (
                                <option key={v}>{v}</option>
                              )
                            )}
                          </select>
                        </label>
                        <label>
                          Màu viền
                          <input
                            className="w-full h-7 border border-[var(--skypec-border)] rounded"
                            type="color"
                            value={/^#[0-9a-f]{6}$/i.test(visualDraft.borderColor) ? visualDraft.borderColor : '#000000'}
                            onChange={(e) => updateVisualDraft({ borderColor: e.target.value })}
                          />
                        </label>
                        <label>
                          Đổ bóng
                          <select
                            className="w-full border border-[var(--skypec-border)] rounded p-1 bg-[var(--skypec-canvas)]"
                            value={visualDraft.boxShadow}
                            onChange={(e) => updateVisualDraft({ boxShadow: e.target.value })}
                          >
                            {Array.from(
                              new Set([
                                visualDraft.boxShadow,
                                'none',
                                '0 2px 6px rgba(0,0,0,.2)',
                                '0 6px 16px rgba(0,0,0,.3)',
                              ])
                            ).map((v) => (
                              <option key={v}>{v}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </InspectorSection>

                    {/* 6. Vị trí & Kích thước */}
                    <InspectorSection
                      testId="section-layout-position"
                      title="Vị trí &amp; Kích thước"
                      icon={<Layers className="w-3.5 h-3.5 shrink-0" />}
                      summary={`${visualDraft.left}, ${visualDraft.top}`}
                      open={openSections.layout}
                      onToggle={() => toggleSection('layout')}
                    >
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            updateVisualDraft({
                              position: visualDraft.position === 'static' ? 'relative' : visualDraft.position,
                              left: '0px',
                              top: '0px',
                              right: 'auto',
                              bottom: 'auto',
                              transformModified: true,
                            })
                          }
                          className="text-[12px] text-[#006C99] hover:underline cursor-pointer"
                        >
                          Đặt lại vị trí
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">X (Trái)</label>
                          <input
                            aria-label="Vị trí X"
                            value={visualDraft.left}
                            onChange={(e) =>
                              updateVisualDraft({
                                position: visualDraft.position === 'static' ? 'relative' : visualDraft.position,
                                left: e.target.value,
                                transformModified: true,
                              })
                            }
                            className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">Y (Trên)</label>
                          <input
                            aria-label="Vị trí Y"
                            value={visualDraft.top}
                            onChange={(e) =>
                              updateVisualDraft({
                                position: visualDraft.position === 'static' ? 'relative' : visualDraft.position,
                                top: e.target.value,
                                transformModified: true,
                              })
                            }
                            className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">Rộng (Width)</label>
                          <input
                            aria-label="Chiều rộng"
                            value={visualDraft.width}
                            onChange={(e) => updateVisualDraft({ width: e.target.value, transformModified: true })}
                            className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] text-[var(--skypec-ink-muted)] mb-0.5">Cao (Height)</label>
                          <input
                            aria-label="Chiều cao"
                            value={visualDraft.height}
                            onChange={(e) => updateVisualDraft({ height: e.target.value, transformModified: true })}
                            className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1 text-xs">
                        {[-10, -1, 1, 10].map((delta) => (
                          <React.Fragment key={delta}>
                            {(['left', 'top'] as const).map((axis) => {
                              const parsed = parseFloat(visualDraft[axis]);
                              const base = Number.isFinite(parsed) ? parsed : 0;
                              return (
                                <button
                                  key={axis}
                                  type="button"
                                  disabled={visualSelection.capability === 'Preview Only'}
                                  onClick={() =>
                                    updateVisualDraft({
                                      ...(visualDraft.position === 'static' ? { position: 'relative' } : {}),
                                      [axis]: `${Math.round(base + delta)}px`,
                                      ...(axis === 'left' && visualDraft.right && visualDraft.right !== 'auto'
                                        ? { right: 'auto' }
                                        : {}),
                                      ...(axis === 'top' && visualDraft.bottom && visualDraft.bottom !== 'auto'
                                        ? { bottom: 'auto' }
                                        : {}),
                                      transformModified: true,
                                    })
                                  }
                                  className="border border-[var(--skypec-border)] rounded px-2 py-1 hover:bg-black/5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed tabular-nums"
                                >
                                  {axis === 'left' ? 'X' : 'Y'} {delta > 0 ? '+' : ''}
                                  {delta}px
                                </button>
                              );
                            })}
                          </React.Fragment>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const w = parseFloat(visualDraft.width);
                            if (Number.isFinite(w) && visualDraft.width.endsWith('px'))
                              updateVisualDraft({ height: visualDraft.width, transformModified: true });
                          }}
                          className="border border-[var(--skypec-border)] rounded px-2 py-1 hover:bg-black/5 cursor-pointer"
                        >
                          Vuông hóa
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 pt-1">
                        <button
                          type="button"
                          disabled={visualSelection.canMoveUp === false}
                          title={visualSelection.canMoveUp === false ? 'Đã ở vị trí đầu khối chứa' : 'Đưa lên trước'}
                          onClick={() => applyVisualPatch('moveUp')}
                          className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <ArrowUp className="w-3 h-3" />
                          <span>Lên</span>
                        </button>
                        <button
                          type="button"
                          disabled={visualSelection.canMoveDown === false}
                          title={visualSelection.canMoveDown === false ? 'Đã ở vị trí cuối khối chứa' : 'Đưa xuống sau'}
                          onClick={() => applyVisualPatch('moveDown')}
                          className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <ArrowDown className="w-3 h-3" />
                          <span>Xuống</span>
                        </button>
                        <button
                          type="button"
                          title="Đưa lên lớp trên (Z+)"
                          onClick={() => {
                            const nextZ = String((parseInt(visualDraft.zIndex || '1', 10) || 1) + 1);
                            updateVisualDraft({
                              position: visualDraft.position === 'static' ? 'relative' : visualDraft.position,
                              zIndex: nextZ,
                              transformModified: true,
                            });
                          }}
                          className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5 cursor-pointer"
                        >
                          <Layers className="w-3 h-3" />
                          <span>Z+</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateVisualDraft({
                              display: visualDraft.display === 'none' ? 'block' : 'none',
                              transformModified: true,
                            })
                          }
                          className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5 cursor-pointer"
                        >
                          {visualDraft.display === 'none' ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          <span>{visualDraft.display === 'none' ? 'Hiện' : 'Ẩn'}</span>
                        </button>
                      </div>
                    </InspectorSection>

                    {/* Primary Save / Duplicate / Delete Action Row */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void commitVisualDraft()}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded font-semibold cursor-pointer ${
                          isVisualDraftDirty(visualDraft)
                            ? 'bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549]'
                            : 'bg-[#006C99] text-white'
                        }`}
                      >
                        <Save className="w-4 h-4" />
                        <span>{isVisualDraftDirty(visualDraft) ? 'Lưu thay đổi *' : 'Lưu thay đổi'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => applyVisualPatch('duplicate')}
                        className="px-2.5 py-1.5 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
                      >
                        Nhân bản
                      </button>
                      <button
                        type="button"
                        onClick={() => applyVisualPatch('delete')}
                        className="px-2.5 py-1.5 rounded border border-[#B91C1C]/40 text-[#B91C1C] cursor-pointer"
                      >
                        Xóa
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] text-[var(--skypec-ink-muted)] space-y-1.5">
                <p>
                  Ở chế độ <strong>Chọn sửa</strong> hoặc <strong>Di chuyển / Cỡ</strong>, nhấp vào phần tử trên slide để
                  chỉnh sửa hoặc kéo thả vị trí.
                </p>
                <p>
                  Để qua slide tiếp theo: bấm <strong>Slide tiếp</strong> trên thanh công cụ hoặc chọn chế độ{' '}
                  <strong>Chuyển slide</strong>.
                </p>
              </div>
            )}

            {activeProject.vendor && (
              <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] space-y-2">
                <div className="font-semibold">Phân tích công cụ xuất bản</div>
                <div>
                  {activeProject.vendor.vendor} ({Math.round(activeProject.vendor.confidence * 100)}%)
                </div>
                <ul className="space-y-1.5 pt-1">
                  {activeProject.vendor.objectCapabilities.map((c) => (
                    <li key={c.target} className="border-t border-[var(--skypec-border)] pt-1">
                      <span className="font-semibold">{c.target}:</span> {c.capability} —{' '}
                      <span className="text-[var(--skypec-ink-muted)]">{c.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {rightTab === 'slide_media' && (
          <div className="space-y-3">
            <div>
              <h3 className="font-display font-semibold text-sm">Media &amp; Voice trên slide này</h3>
              <p className="text-[13px] text-[var(--skypec-ink-muted)] mt-0.5">
                Chỉ hiển thị các mục đang xuất hiện trong slide đang mở; không hiển thị tài nguyên của các slide khác.
              </p>
            </div>

            {!currentSlideContext ? (
              <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] space-y-2 text-[var(--skypec-ink-muted)]">
                <p>Hãy mở tab <strong>Trực quan</strong> hoặc <strong>Chạy thử</strong> để nhận diện media của slide đang hiển thị.</p>
                <button
                  type="button"
                  onClick={() => setCenterTab('visual')}
                  className="px-3 py-1.5 rounded bg-[#006C99] text-white font-semibold cursor-pointer"
                >
                  Mở Trực quan
                </button>
              </div>
            ) : (
              <>
                <div className="p-2.5 rounded border border-[#B8D8E6] bg-[#E6F2F7]/50 space-y-0.5">
                  <div className="font-semibold text-[#006C99] truncate" title={currentSlideContext.slideTitle}>
                    {currentSlideContext.slideTitle}
                  </div>
                  <div className="font-mono text-[12px] text-[var(--skypec-ink-muted)] truncate">
                    {currentSlideContext.slideKey} · {slideMediaItems.length} mục
                  </div>
                </div>

                {/* Upload new media directly onto current slide */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => voiceUpRef.current?.click()}
                    className="inline-flex flex-col items-center justify-center gap-1 py-2 px-1 rounded border border-[#006C99]/30 bg-[#E6F2F7] text-[#006C99] font-semibold hover:bg-[#D4E9F3] cursor-pointer disabled:opacity-50"
                  >
                    <FileAudio className="w-4 h-4" />
                    <span className="text-[12px]">+ Voice</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => imageUpRef.current?.click()}
                    className="inline-flex flex-col items-center justify-center gap-1 py-2 px-1 rounded border border-[#006C99]/30 bg-[#E6F2F7] text-[#006C99] font-semibold hover:bg-[#D4E9F3] cursor-pointer disabled:opacity-50"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span className="text-[12px]">+ Ảnh</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => videoUpRef.current?.click()}
                    className="inline-flex flex-col items-center justify-center gap-1 py-2 px-1 rounded border border-[#006C99]/30 bg-[#E6F2F7] text-[#006C99] font-semibold hover:bg-[#D4E9F3] cursor-pointer disabled:opacity-50"
                  >
                    <Film className="w-4 h-4" />
                    <span className="text-[12px]">+ Video</span>
                  </button>
                  <input
                    ref={voiceUpRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleSlideMediaUploadInsert('audio', f);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={imageUpRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleSlideMediaUploadInsert('image', f);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={videoUpRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleSlideMediaUploadInsert('video', f);
                      e.target.value = '';
                    }}
                  />
                </div>

                {/* Voice / Audio on active slide */}
                <div className="space-y-2">
                  <div className="font-semibold text-[#173549] flex items-center justify-between">
                    <span>Voice / Thuyết minh ({slideVoiceItems.length})</span>
                  </div>
                  {slideVoiceItems.length === 0 ? (
                    <div className="p-2.5 rounded border border-dashed border-[var(--skypec-border)] text-[13px] text-[var(--skypec-ink-muted)]">
                      Slide đang hiển thị chưa có tệp Voice/Audio. Nhấn <strong>+ Voice</strong> ở trên để tải lên.
                    </div>
                  ) : (
                    slideVoiceItems.map((m) => (
                      <div
                        key={m.id}
                        className="p-2.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] space-y-2"
                      >
                        <div className="font-semibold truncate" title={m.label}>
                          {m.label}
                        </div>
                        <div className="font-mono text-[12px] text-[var(--skypec-ink-muted)] truncate" title={m.src}>
                          {m.src}
                        </div>
                        <audio
                          controls
                          preload="none"
                          src={`/scorm-sandbox/${proj.id}/${m.src}?t=${proj.updatedAt}`}
                          className="w-full h-8"
                        />
                        {!/^(https?:|data:|blob:)/i.test(m.src) && (
                          <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer text-[13px]">
                            <Upload className="w-3 h-3" />
                            <span>Thay Voice</span>
                            <input
                              type="file"
                              accept="audio/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleSlideMediaReplace(m.src, f);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* Images / Video on active slide */}
                <div className="space-y-2">
                  <div className="font-semibold text-[#173549]">
                    Hình ảnh &amp; Video ({slideVisualMedia.length})
                  </div>
                  {slideVisualMedia.length === 0 ? (
                    <div className="p-2.5 rounded border border-dashed border-[var(--skypec-border)] text-[13px] text-[var(--skypec-ink-muted)]">
                      Slide đang hiển thị chưa có hình ảnh hoặc video.
                    </div>
                  ) : (
                    slideVisualMedia.map((m) => (
                      <div
                        key={m.id}
                        className="p-2.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] space-y-2"
                      >
                        {m.kind === 'image' ? (
                          <div className="h-24 rounded bg-white border border-[var(--skypec-border)] flex items-center justify-center overflow-hidden">
                            <img
                              src={`/scorm-sandbox/${proj.id}/${m.src}?t=${proj.updatedAt}`}
                              alt={m.label}
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                        ) : (
                          <video
                            controls
                            src={`/scorm-sandbox/${proj.id}/${m.src}?t=${proj.updatedAt}`}
                            className="w-full max-h-28 rounded bg-black"
                          />
                        )}
                        <div className="font-semibold truncate" title={m.label}>
                          {m.label}
                        </div>
                        <div className="font-mono text-[12px] text-[var(--skypec-ink-muted)] truncate" title={m.src}>
                          {m.src}
                        </div>
                        {!/^(https?:|data:|blob:)/i.test(m.src) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer text-[13px]">
                              <Upload className="w-3 h-3" />
                              <span>Thay thế tệp</span>
                              <input
                                type="file"
                                accept={m.kind === 'video' ? 'video/*' : 'image/*'}
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleSlideMediaReplace(m.src, f);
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
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#006C99]/40 text-[#006C99] bg-[#E6F2F7]/70 hover:bg-[#D4E9F3] font-semibold cursor-pointer text-[13px]"
                                >
                                  <Crop className="w-3 h-3" />
                                  <span>Cắt ảnh</span>
                                </button>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {rightTab === 'versions' && (
          <div className="space-y-3">
            <h3 className="font-display font-semibold text-sm">{t(language, 'versionControl')}</h3>
            <div className="flex gap-1.5">
              <input
                value={snapLabel}
                onChange={(e) => setSnapLabel(e.target.value)}
                placeholder="Tên bản chụp..."
                className="flex-1 px-2.5 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
              />
              <button
                type="button"
                onClick={createSnapshot}
                className="px-3 py-1.5 rounded bg-[#006C99] text-white font-semibold cursor-pointer"
              >
                Chụp
              </button>
            </div>

            <div className="space-y-2">
              {activeProject.versions.map((v) => (
                <div
                  key={v.id}
                  className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] space-y-1.5"
                >
                  <div className="font-semibold">{v.label}</div>
                  <div className="text-[13px] text-[var(--skypec-ink-muted)] tabular-nums">
                    {new Date(v.createdAt).toLocaleString('vi-VN')} · {v.fileCount} tệp
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setConfirmSnap({ type: 'restore', versionId: v.id, label: v.label })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--skypec-border)] hover:bg-[#006C99] hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Khôi phục bản này</span>
                    </button>
                    {v.kind !== 'initial_backup' && (
                      <button
                        type="button"
                        onClick={() => setConfirmSnap({ type: 'delete', versionId: v.id, label: v.label })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#B91C1C]/40 text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Xóa</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {rightTab === 'ai' && (
          <div className="space-y-3">
            <h3 className="font-display font-semibold text-sm">Trợ lý AI E-Learning (Tùy chọn)</h3>
            <select
              aria-label="Tác vụ AI"
              value={aiTask}
              onChange={(e) => setAiTask(e.target.value as typeof aiTask)}
              className="w-full px-2.5 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
            >
              <option value="proofread">Kiểm tra chính tả &amp; văn phong</option>
              <option value="rewrite">Viết lại súc tích theo chuẩn đào tạo</option>
              <option value="quiz">Tạo câu hỏi trắc nghiệm từ nội dung</option>
              <option value="explain_code">Giải thích &amp; gợi ý tối ưu mã SCORM</option>
              <option value="explain_validation">Giải thích lỗi Validator</option>
              <option value="translate">Dịch nội dung bài giảng</option>
            </select>

            <textarea
              rows={5}
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              placeholder="Dán đoạn nội dung, mã HTML/JS hoặc lỗi cần AI hỗ trợ..."
              className="w-full p-2.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)]"
            />

            <label className="flex items-start gap-2 text-[13px] text-[var(--skypec-ink-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={aiConsent}
                onChange={(e) => setAiConsent(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Tôi xác nhận gửi đoạn dữ liệu trên tới máy chủ Gemini AI (không tự động thực thi mã và chỉ áp dụng khi tôi duyệt).
              </span>
            </label>

            <button
              type="button"
              disabled={aiLoading}
              onClick={runAiAssist}
              className="w-full py-2 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer"
            >
              {aiLoading ? 'Đang phân tích...' : 'Nhận đề xuất từ Trợ lý AI'}
            </button>

            {aiOutput && (
              <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] whitespace-pre-wrap text-[13px] max-h-60 overflow-y-auto">
                {aiOutput}
              </div>
            )}
          </div>
        )}
      </div>

      <ImageCropModal
        open={Boolean(cropTargetPath)}
        projectId={proj.id}
        targetRelPath={cropTargetPath}
        onClose={() => setCropTargetPath(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmSnap)}
        title={confirmSnap?.type === 'delete' ? 'Xóa bản chụp phiên bản' : 'Khôi phục phiên bản'}
        message={
          confirmSnap?.type === 'delete'
            ? `Bạn có chắc muốn xóa bản chụp "${confirmSnap.label}"?`
            : `Khôi phục bản chụp "${confirmSnap?.label ?? ''}" sẽ thay thế toàn bộ tệp nội dung hiện tại trong workspace.`
        }
        warningText={
          confirmSnap?.type === 'delete'
            ? 'Thao tác này không thể hoàn tác.'
            : 'Hãy chụp một bản mới trước nếu bạn muốn giữ lại các chỉnh sửa hiện tại.'
        }
        confirmLabel={confirmSnap?.type === 'delete' ? 'Xóa bản chụp' : 'Khôi phục ngay'}
        danger={confirmSnap?.type === 'delete'}
        busy={snapBusy}
        onConfirm={handleConfirmSnapAction}
        onCancel={() => {
          if (!snapBusy) setConfirmSnap(null);
        }}
      />
    </aside>
  );
};
