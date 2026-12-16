import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bold,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crop,
  FileAudio,
  Film,
  Hand,
  Heading2,
  ImagePlus,
  Italic,
  Maximize2,
  Monitor,
  MousePointerClick,
  Move,
  Play,
  RotateCcw,
  Save,
  Smartphone,
  Square,
  SquarePlus,
  StickyNote,
  Tablet,
  Trash2,
  Type,
  Underline,
} from 'lucide-react';
import { type EditorView, isVisualDraftDirty, useStudioStore } from '../../store/useStudioStore.ts';
import { t } from '../../shared/locales.ts';
import { Scorm12Engine } from '../../core/runtime/scorm12/Scorm12Engine.ts';
import { Scorm2004Engine } from '../../core/runtime/scorm2004/Scorm2004Engine.ts';
import { SequencingEngine } from '../../core/sequencing/SequencingEngine.ts';
import { flattenScos } from '../../core/manifest/manifestParser.ts';
import { fetchJson, parseJsonResponse, uploadFileSmart } from '../../shared/apiClient.ts';
import { isCroppableRasterImagePath, resolveWorkspaceImagePath } from '../../core/media/imageCropMath.ts';
import { ImageCropModal } from './ImageCropModal.tsx';

// Keep a stable CSS viewport inside the iframe when the editor panels resize.
const editorFrames = {
  auto: null,
  '16:9': { width: 1280, height: 720 },
  '4:3': { width: 1024, height: 768 },
  tablet: { width: 768, height: 640 },
  mobile: { width: 390, height: 680 },
};

export const PlayerStage: React.FC<{ visualMode?: boolean; hidden?: boolean }> = ({
  visualMode = false,
  hidden = false,
}) => {
  const {
    language,
    activeProject,
    activeScoId,
    setActiveScoId,
    attemptId,
    playerKey,
    visualKey,
    playerPlaying,
    setPlayerPlaying,
    reloadPlayer,
    bumpPlayerKey,
    editorView,
    setEditorView,
    viewportSize,
    setViewportSize,
    setRuntimeValues,
    appendRuntimeLog,
    appendConsoleLog,
    simulateCommitFailure,
    simulateNetworkError,
    startNewAttempt,
    visualSelection,
    visualFilePath,
    visualDraft,
    visualDraftUndoStack,
    visualDraftRedoStack,
    visualOriginalText,
    visualInteractionMode,
    currentSlideContext,
    replayEffectNonce,
    bottomTab,
    bottomOpen,
    timelineDraft,
    timelinePlayheadSec,
    timelinePlaying,
    timelineStrictPreview,
    setVisualSelection,
    updateVisualDraft,
    setVisualInteractionMode,
    setCurrentSlideContext,
    setTimelineContext,
    setBottomTab,
    setBottomOpen,
    commitVisualDraft,
    setActiveProjectPayload,
    setRightTab,
    setNotice,
  } = useStudioStore();

  const frame = visualMode ? editorFrames[editorView] : null;
  const viewportRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !frame) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      viewport.style.setProperty('--slide-scale', String(Math.min(width / frame.width, height / frame.height)));
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [frame]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const imgUploadRef = useRef<HTMLInputElement | null>(null);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);
  const videoUploadRef = useRef<HTMLInputElement | null>(null);
  const engine12Ref = useRef<Scorm12Engine | null>(null);
  const engine2004Ref = useRef<Scorm2004Engine | null>(null);
  const [seqWarning, setSeqWarning] = useState<string | null>(null);
  const [apiReady, setApiReady] = useState(false);
  const [insertingSlideItem, setInsertingSlideItem] = useState(false);
  const [savingVisual, setSavingVisual] = useState(false);
  const [cropTargetPath, setCropTargetPath] = useState<string | null>(null);
  const quickDomBusyRef = useRef(false);
  const prevPreviewRef = useRef<{
    selector?: string;
    changedStyles: Record<string, string>;
    changedAttributes: Record<string, string>;
    textModified: boolean;
    actionModified: boolean;
  } | null>(null);

  const manifest = activeProject?.manifest ?? null;
  const scos = useMemo(() => (manifest ? flattenScos(manifest.organizations) : []), [manifest]);
  const currentSco = scos.find((s) => s.identifier === activeScoId && s.launchUrl) ?? scos.find(s => s.launchUrl) ?? null;

  const seqEngine = useMemo(() => {
    if (!manifest) return null;
    return new SequencingEngine(manifest.organizations, manifest.defaultOrganization);
  }, [manifest]);

  const is2004 = activeProject?.project.scormVersion.startsWith('2004') ?? false;
  const iframeKey = visualMode ? visualKey : playerKey;

  // Mount live window.API & window.API_1484_11 synchronously on parent window
  useEffect(() => {
    if (!activeProject || !currentSco || !playerPlaying) return;
    const projectId = activeProject.project.id;
    const learner = activeProject.learners[0] ?? {
      id: 'skypec-learner-01',
      name: 'Nguyễn Văn An (Học viên thử)',
      courseId: 'SKYPEC-E2026',
      mode: 'normal' as const,
      credit: 'credit' as const,
    };

    let active = true;
    setApiReady(false);
    const sessionId = `sess-${Date.now()}`;

    const initEngines = async () => {
      let initialValues: Record<string, string> = {};
      try {
        const res = await fetch(
          `/api/projects/${projectId}/runtime?learnerId=${encodeURIComponent(learner.id)}&attemptId=${encodeURIComponent(
            attemptId
          )}&scoId=${encodeURIComponent(currentSco.identifier)}`
        );
        if (res.ok) {
          const data = await parseJsonResponse<{ values?: Record<string, string> }>(res);
          initialValues = data.values ?? {};
        }
      } catch {
        // Fallback empty
      }
      if (!active) return;

      const persistToBackend = async (snapshot: Record<string, string>, logEntry?: Parameters<typeof appendRuntimeLog>[0]) => {
        setRuntimeValues(snapshot);
        seqEngine?.updateActivityFromRuntime(currentSco.identifier, snapshot);
        try {
          await fetch(`/api/projects/${projectId}/runtime/commit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              learnerId: learner.id,
              attemptId,
              scoId: currentSco.identifier,
              values: snapshot,
              logs: logEntry ? [logEntry] : [],
            }),
          });
        } catch {
          // Recorded in engine if network flag set
        }
      };

      const eng12 = new Scorm12Engine({
        scoId: currentSco.identifier,
        sessionId,
        studentId: learner.id,
        studentName: learner.name,
        lessonMode: learner.mode,
        credit: learner.credit,
        masteryScore: currentSco.masteryScore,
        maxTimeAllowed: currentSco.maxTimeAllowed,
        timeLimitAction: currentSco.timeLimitAction,
        launchData: currentSco.dataFromLMS,
        initialValues,
        simulateCommitFailure,
        simulateNetworkError,
        onLog: (entry) => {
          appendRuntimeLog(entry);
          if (entry.method === 'LMSCommit' || entry.method === 'LMSFinish') {
            persistToBackend(eng12.getSnapshot(), entry);
          } else {
            setRuntimeValues(eng12.getSnapshot());
          }
        },
        onCommit: (snap) => persistToBackend(snap),
      });

      const eng2004 = new Scorm2004Engine({
        scoId: currentSco.identifier,
        sessionId,
        learnerId: learner.id,
        learnerName: learner.name,
        mode: learner.mode,
        credit: learner.credit,
        scaledPassingScore: currentSco.sequencing?.minNormalizedMeasure,
        completionThreshold: currentSco.completionThreshold,
        maxTimeAllowed: currentSco.maxTimeAllowed,
        timeLimitAction: currentSco.timeLimitAction,
        launchData: currentSco.dataFromLMS,
        initialValues,
        simulateCommitFailure,
        simulateNetworkError,
        onLog: (entry) => {
          appendRuntimeLog(entry);
          if (entry.method === 'Commit' || entry.method === 'Terminate') {
            persistToBackend(eng2004.getSnapshot(), entry);
          } else {
            setRuntimeValues(eng2004.getSnapshot());
          }
        },
        onCommit: (snap) => persistToBackend(snap),
        onNavRequest: (navReq) => {
          if (!seqEngine) return;
          if (navReq === 'continue' || navReq === 'previous') {
            const decision = seqEngine.evaluateNavigation(currentSco.identifier, navReq);
            if (decision.allowed && decision.targetScoId) {
              setActiveScoId(decision.targetScoId);
            } else {
              setSeqWarning(decision.reason);
            }
          }
        },
      });

      engine12Ref.current = eng12;
      engine2004Ref.current = eng2004;

      // Expose synchronous SCORM API objects on window for standard iframe discovery
      (window as unknown as { API: unknown }).API = {
        LMSInitialize: (p: string) => eng12.LMSInitialize(p),
        LMSFinish: (p: string) => eng12.LMSFinish(p),
        LMSGetValue: (e: string) => eng12.LMSGetValue(e),
        LMSSetValue: (e: string, v: string) => eng12.LMSSetValue(e, v),
        LMSCommit: (p: string) => eng12.LMSCommit(p),
        LMSGetLastError: () => eng12.LMSGetLastError(),
        LMSGetErrorString: (c: string) => eng12.LMSGetErrorString(c),
        LMSGetDiagnostic: (c: string) => eng12.LMSGetDiagnostic(c),
      };

      (window as unknown as { API_1484_11: unknown }).API_1484_11 = {
        Initialize: (p: string) => eng2004.Initialize(p),
        Terminate: (p: string) => eng2004.Terminate(p),
        GetValue: (e: string) => eng2004.GetValue(e),
        SetValue: (e: string, v: string) => eng2004.SetValue(e, v),
        Commit: (p: string) => eng2004.Commit(p),
        GetLastError: () => eng2004.GetLastError(),
        GetErrorString: (c: string) => eng2004.GetErrorString(c),
        GetDiagnostic: (c: string) => eng2004.GetDiagnostic(c),
      };

      setRuntimeValues(is2004 ? eng2004.getSnapshot() : eng12.getSnapshot());
      setApiReady(true);
    };

    initEngines();

    return () => {
      active = false;
    };
  }, [activeProject?.project.id, currentSco?.identifier, attemptId, iframeKey, playerPlaying]);

  useEffect(() => {
    engine12Ref.current?.setSimulationFlags({ simulateCommitFailure, simulateNetworkError });
    engine2004Ref.current?.setSimulationFlags({ simulateCommitFailure, simulateNetworkError });
  }, [simulateCommitFailure, simulateNetworkError]);

  // Listen for iframe console errors, slide context, Visual Editor selection, transform & slide nav fallback
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (!iframeRef.current?.contentWindow || ev.source !== iframeRef.current.contentWindow) {
        return;
      }
      if (ev.data?.type === 'SCORM_SANDBOX_CONSOLE') {
        appendConsoleLog(ev.data.level || 'info', ev.data.message || '');
      } else if (ev.data?.type === 'SCORM_SLIDE_CONTEXT' && ev.data.payload) {
        setCurrentSlideContext(ev.data.payload);
      } else if (ev.data?.type === 'SCORM_TIMELINE_CONTEXT' && ev.data.payload) {
        setTimelineContext(ev.data.payload);
      } else if (ev.data?.type === 'SCORM_VISUAL_SELECT' && currentSco?.launchUrl) {
        const cleanUrl = ev.data.payload?.filePath || currentSco.launchUrl.split('?')[0];
        setVisualSelection(ev.data.payload, cleanUrl);
        setRightTab('properties');
      } else if (ev.data?.type === 'SCORM_VISUAL_TRANSFORM' && ev.data.payload) {
        if (useStudioStore.getState().visualSelection?.selector !== ev.data.payload.selector) return;
        updateVisualDraft({ ...ev.data.payload.styles, transformModified: true });
      } else if (ev.data?.type === 'SCORM_VISUAL_NAV_RESULT') {
        if (!ev.data.handled) {
          if (scos.length > 1) {
            handleSeqNav(ev.data.direction === 'prev' ? 'previous' : 'continue');
          } else {
            setNotice({
              type: 'info',
              text: 'Không tìm thấy nút chuyển slide tiếp theo trên màn hình hiện tại. Bạn có thể bật "Chuyển slide" để tự nhấn mục lục hoặc nút trong bài.',
            });
          }
        }
      } else if (ev.data?.type === 'SCORM_STUDIO_BUTTON_NAV') {
        if (scos.length > 1) {
          handleSeqNav(ev.data.direction === 'prev' ? 'previous' : 'continue');
        }
      } else if (ev.data?.type === 'SCORM_STUDIO_HOTKEY') {
        if (ev.data.action === 'undo') {
          void useStudioStore.getState().performUndo();
        } else if (ev.data.action === 'redo') {
          void useStudioStore.getState().performRedo();
        }
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [currentSco?.launchUrl, currentSco?.identifier, scos.length]);

  // Pause sandbox media when hidden, and resync slide context when returning to Visual Editor
  useEffect(() => {
    if (!iframeRef.current) return;
    if (!hidden) {
      iframeRef.current.contentWindow?.postMessage({ type: 'SCORM_SLIDE_CONTEXT_REQUEST' }, '*');
      iframeRef.current.contentWindow?.postMessage({ type: 'SCORM_VISUAL_SYNC_OVERLAY' }, '*');
      return;
    }
    try {
      const media = iframeRef.current.contentDocument?.querySelectorAll('audio, video');
      media?.forEach((m) => {
        if (typeof (m as HTMLMediaElement).pause === 'function') {
          (m as HTMLMediaElement).pause();
        }
      });
    } catch {
      // Ignore cross-origin edge cases
    }
  }, [hidden]);

  // Sync interactive visual mode (select vs transform vs navigate) to iframe without reloading
  useEffect(() => {
    if (!visualMode || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage(
      { type: 'SCORM_VISUAL_SET_MODE', mode: visualInteractionMode },
      '*'
    );
  }, [visualMode, visualInteractionMode]);

  // Replay active element CSS animation on demand
  useEffect(() => {
    if (!visualMode || replayEffectNonce <= 0 || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage({ type: 'SCORM_VISUAL_REPLAY_EFFECT' }, '*');
  }, [visualMode, replayEffectNonce]);

  // Listen to Timeline track selection & rescan commands
  useEffect(() => {
    if (!visualMode) return;
    const onSelect = (ev: Event) => {
      const detail = (ev as CustomEvent<{ selector?: string }>).detail;
      if (detail?.selector) {
        iframeRef.current?.contentWindow?.postMessage(
          { type: 'SCORM_TIMELINE_SELECT_SELECTOR', selector: detail.selector },
          '*'
        );
      }
    };
    const onRescan = () => {
      iframeRef.current?.contentWindow?.postMessage({ type: 'SCORM_TIMELINE_SCAN_REQUEST' }, '*');
    };
    window.addEventListener('scorm-timeline-select', onSelect);
    window.addEventListener('scorm-timeline-rescan', onRescan);
    return () => {
      window.removeEventListener('scorm-timeline-select', onSelect);
      window.removeEventListener('scorm-timeline-rescan', onRescan);
    };
  }, [visualMode]);

  // Sync Timeline playhead & live element show/hide/fade preview to Visual Editor iframe
  useEffect(() => {
    if (!visualMode || !iframeRef.current?.contentWindow) return;
    if (
      hidden ||
      !bottomOpen ||
      bottomTab !== 'timeline' ||
      !timelineDraft ||
      (!timelinePlaying && !timelineStrictPreview && timelinePlayheadSec <= 0.001)
    ) {
      iframeRef.current.contentWindow.postMessage({ type: 'SCORM_TIMELINE_CLEAR_PREVIEW' }, '*');
      return;
    }
    iframeRef.current.contentWindow.postMessage(
      {
        type: 'SCORM_TIMELINE_SEEK',
        timeSec: timelinePlayheadSec,
        playing: timelinePlaying,
        strictPreview: timelineStrictPreview,
        tracks: timelineDraft.tracks,
      },
      '*'
    );
  }, [
    visualMode,
    hidden,
    bottomOpen,
    bottomTab,
    timelineDraft,
    timelinePlayheadSec,
    timelinePlaying,
    timelineStrictPreview,
  ]);

  // Live preview visual formatting/text/transform/buttonAction/effects edits inside the Visual Editor iframe
  useEffect(() => {
    if (!visualMode || !visualDraft || !visualSelection || !iframeRef.current?.contentWindow) {
      prevPreviewRef.current = null;
      return;
    }

    const totalDraftHistory = visualDraftUndoStack.length + visualDraftRedoStack.length;
    const isDirty = isVisualDraftDirty(visualDraft);

    // When commitVisualDraft finishes, it resets changedStyles & stacks without reloading the iframe.
    // Do not send revertStyleKeys in that case so saved styles remain visible in the iframe.
    if (totalDraftHistory === 0 && !isDirty) {
      prevPreviewRef.current = {
        selector: visualSelection.selector,
        changedStyles: {},
        changedAttributes: {},
        textModified: false,
        actionModified: false,
      };
      return;
    }

    const prev = prevPreviewRef.current;
    const sameSelector = Boolean(prev && prev.selector === visualSelection.selector);
    const prevKeys = sameSelector && prev ? Object.keys(prev.changedStyles) : [];
    const currKeys = new Set(Object.keys(visualDraft.changedStyles));
    const revertStyleKeys = prevKeys.filter((k) => !currKeys.has(k));
    const prevAttrKeys = sameSelector && prev ? Object.keys(prev.changedAttributes) : [];
    const currAttrKeys = new Set(Object.keys(visualDraft.changedAttributes || {}));
    const revertAttrKeys = prevAttrKeys.filter((k) => !currAttrKeys.has(k));
    const revertedText = Boolean(sameSelector && prev && prev.textModified && !visualDraft.textModified);
    const revertedAction = Boolean(sameSelector && prev && prev.actionModified && !visualDraft.actionModified);

    prevPreviewRef.current = {
      selector: visualSelection.selector,
      changedStyles: { ...visualDraft.changedStyles },
      changedAttributes: { ...(visualDraft.changedAttributes || {}) },
      textModified: visualDraft.textModified,
      actionModified: visualDraft.actionModified,
    };

    const nextTextContent = visualDraft.textModified
      ? visualDraft.textContent
      : revertedText
      ? visualOriginalText
      : undefined;
    const nextButtonAction = visualDraft.actionModified
      ? visualDraft.buttonAction
      : revertedAction
      ? visualSelection.buttonAction ?? { type: 'none' }
      : undefined;

    if (
      nextTextContent === undefined &&
      nextButtonAction === undefined &&
      Object.keys(visualDraft.changedStyles).length === 0 &&
      Object.keys(visualDraft.changedAttributes || {}).length === 0 &&
      revertStyleKeys.length === 0 &&
      revertAttrKeys.length === 0
    ) {
      return;
    }

    iframeRef.current.contentWindow.postMessage(
      {
        type: 'SCORM_VISUAL_PREVIEW',
        payload: {
          selector: visualSelection.selector,
          textContent: nextTextContent,
          ...(nextButtonAction ? { buttonAction: nextButtonAction } : {}),
          styles: { ...visualDraft.changedStyles },
          ...(Object.keys(visualDraft.changedAttributes || {}).length > 0
            ? { attributes: { ...visualDraft.changedAttributes } }
            : {}),
          ...(revertStyleKeys.length > 0 ? { revertStyleKeys } : {}),
          ...(revertAttrKeys.length > 0 ? { revertAttrKeys } : {}),
        },
      },
      '*'
    );
  }, [
    visualMode,
    visualDraft,
    visualDraftUndoStack.length,
    visualDraftRedoStack.length,
    visualSelection,
    visualOriginalText,
  ]);

  if (!activeProject) return null;
  const proj = activeProject.project;

  const launchHref = currentSco?.launchUrl
    ? `/scorm-sandbox/${proj.id}/${currentSco.launchUrl.split('/').map(encodeURIComponent).join('/')}?${
        visualMode ? 'visualMode=1' : 'play=1'
      }&k=${iframeKey}`
    : null;

  const frameWidthClass = visualMode
    ? (frame ? 'shrink-0' : 'w-full h-full')
    : viewportSize === 'mobile'
      ? 'w-[390px] h-[680px]'
      : viewportSize === 'tablet'
      ? 'w-[768px] h-[640px]'
      : 'w-full h-full';

  const handleSeqNav = (dir: 'previous' | 'continue') => {
    if (!seqEngine || !currentSco) return;
    const dec = seqEngine.evaluateNavigation(currentSco.identifier, dir);
    if (dec.warnings.length > 0) {
      setNotice({ type: 'info', text: dec.warnings.join(' ') });
    }
    if (dec.allowed && dec.targetScoId) {
      setSeqWarning(null);
      setActiveScoId(dec.targetScoId);
    } else {
      setSeqWarning(dec.reason);
    }
  };

  const targetHtmlFile =
    currentSlideContext?.filePath || visualFilePath || currentSco?.launchUrl?.split('?')[0] || 'index.html';

  const containerSel = currentSlideContext?.containerSelector || 'main';
  const anchorSelector =
    visualSelection &&
    visualSelection.selector &&
    visualSelection.selector !== containerSel &&
    !['body', 'html', '#lesson-content', '#slide-card', '#welcome', '#welcome .welcome-card'].includes(
      visualSelection.selector
    )
      ? visualSelection.selector
      : undefined;

  const insertSlideElement = async (kind: 'text' | 'heading' | 'callout' | 'button' | 'rectangle' | 'ellipse' | 'line') => {
    const defaults: Record<
      typeof kind,
      {
        textContent: string;
        styles: Record<string, string>;
        buttonAction?: {
          type: 'popup';
          popupTitle: string;
          popupMessage: string;
        };
      }
    > = {
      rectangle: { textContent: '', styles: { width: '160px', height: '90px', backgroundColor: '#006C99', position: 'relative', boxSizing: 'border-box', display: 'block' } },
      ellipse: { textContent: '', styles: { width: '120px', height: '120px', borderRadius: '50%', backgroundColor: '#EECD2B', position: 'relative', boxSizing: 'border-box', display: 'block' } },
      line: { textContent: '', styles: { width: '180px', height: '4px', backgroundColor: '#173549', position: 'relative', display: 'block' } },
      text: {
        textContent: 'Đoạn nội dung bổ sung — nhấp để chỉnh sửa hoặc kéo di chuyển.',
        styles: {
          color: '#173549',
          fontSize: '16px',
          lineHeight: '1.6',
          margin: '12px 0',
          position: 'relative',
        },
      },
      heading: {
        textContent: 'Tiêu đề mục mới',
        styles: {
          color: '#006C99',
          fontSize: '22px',
          fontWeight: '700',
          margin: '14px 0 8px 0',
          position: 'relative',
        },
      },
      callout: {
        textContent: 'Ghi nhớ SKYPEC: Nhấp để chỉnh sửa nội dung lưu ý quan trọng.',
        styles: {
          backgroundColor: '#F2F6F7',
          color: '#173549',
          borderLeft: '4px solid #006C99',
          padding: '12px 16px',
          borderRadius: '6px',
          margin: '12px 0',
          position: 'relative',
        },
      },
      button: {
        textContent: 'Nút tương tác mới',
        buttonAction: {
          type: 'popup',
          popupTitle: 'Thông tin tương tác',
          popupMessage: 'Nhập nội dung phản hồi hoặc đổi loại hành động ở mục "Hành động khi nhấp nút" bên phải.',
        },
        styles: {
          backgroundColor: '#006C99',
          color: '#FFFFFF',
          padding: '10px 18px',
          borderRadius: '6px',
          border: 'none',
          fontWeight: '600',
          cursor: 'pointer',
          margin: '10px 0',
          position: 'relative',
        },
      },
    };
    setInsertingSlideItem(true);
    try {
      if (visualInteractionMode === 'navigate') {
        setVisualInteractionMode('select');
      }
      const cfg = defaults[kind];
      const itemId = `ins-${Date.now().toString(36)}`;
      const res = await fetch(`/api/projects/${proj.id}/visual-patch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filePath: targetHtmlFile,
          slideKey: currentSlideContext?.slideKey,
          patch: {
            selector: containerSel,
            action: 'insert',
            insertSpec: {
              id: itemId,
              kind,
              textContent: cfg.textContent,
              afterSelector: anchorSelector,
              ...(cfg.buttonAction ? { buttonAction: cfg.buttonAction } : {}),
              styles: cfg.styles,
            },
          },
        }),
      });
      const data = await parseJsonResponse<{
        applied?: boolean;
        reason?: string;
        error?: string;
        payload?: NonNullable<typeof activeProject>;
        sourceType?: string;
        insertedItem?: unknown;
      }>(res);
      if (!res.ok || !data.applied || !data.payload) {
        throw new Error(data.reason || data.error || 'Không chèn được phần tử lên slide.');
      }
      setActiveProjectPayload(data.payload);
      bumpPlayerKey();
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'SCORM_VISUAL_INSERT_PREVIEW',
          sourceType: data.sourceType,
          item: data.insertedItem || {
            id: itemId,
            kind,
            textContent: cfg.textContent,
            afterSelector: anchorSelector,
            ...(cfg.buttonAction ? { buttonAction: cfg.buttonAction } : {}),
            styles: cfg.styles,
          },
        },
        '*'
      );
      setNotice({
        type: 'success',
        text:
          kind === 'button'
            ? 'Đã thêm Nút tương tác mới. Hãy chọn hành động khi nhấp nút ở bảng Thuộc tính bên phải rồi bấm Lưu thay đổi.'
            : 'Đã thêm phần tử mới vào slide hiện tại và tự động cuộn tới vị trí vừa chèn.',
      });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setInsertingSlideItem(false);
    }
  };

  const uploadMediaToCurrentSlide = async (kind: 'image' | 'audio' | 'video', file: File) => {
    setInsertingSlideItem(true);
    try {
      if (visualInteractionMode === 'navigate') {
        setVisualInteractionMode('select');
      }
      const fields: Record<string, string> = {
        mode: 'insert',
        kind,
        filePath: targetHtmlFile,
        label: file.name,
      };
      if (currentSlideContext?.slideKey) fields.slideKey = currentSlideContext.slideKey;
      if (currentSlideContext?.containerSelector) fields.containerSelector = currentSlideContext.containerSelector;
      if (anchorSelector) fields.afterSelector = anchorSelector;

      const data = await uploadFileSmart<{
        ok?: boolean;
        error?: string;
        sourceType?: string;
        item?: unknown;
        payload: NonNullable<typeof activeProject>;
      }>(`/api/projects/${proj.id}/slide-media/upload`, file, fields);
      if (!data.ok) {
        throw new Error(data.error || 'Không tải lên được tệp lên slide.');
      }
      setActiveProjectPayload(data.payload);
      bumpPlayerKey();
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'SCORM_VISUAL_INSERT_PREVIEW',
          sourceType: data.sourceType,
          item: data.item,
        },
        '*'
      );
      setNotice({
        type: 'success',
        text: `Đã tải ${file.name} lên slide hiện tại và khai báo vào manifest.`,
      });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setInsertingSlideItem(false);
    }
  };

  const runQuickDomAction = async (action: 'moveUp' | 'moveDown' | 'delete') => {
    if (!visualSelection || !visualFilePath || quickDomBusyRef.current) return;
    quickDomBusyRef.current = true;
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
      }>(res);
      if (res.ok && data.applied && data.payload) {
        setActiveProjectPayload(data.payload);
        bumpPlayerKey();
        iframeRef.current?.contentWindow?.postMessage({ type: 'SCORM_VISUAL_DOM_ACTION', action }, '*');
        if (action === 'delete') setVisualSelection(null);
        setNotice({
          type: 'success',
          text:
            action === 'delete'
              ? 'Đã xóa phần tử khỏi slide hiện tại.'
              : action === 'moveUp'
              ? 'Đã đưa phần tử lên trước.'
              : 'Đã đưa phần tử xuống sau.',
        });
      } else {
        setNotice({ type: 'error', text: data.reason || 'Không thể thực hiện thao tác trên phần tử này.' });
      }
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      quickDomBusyRef.current = false;
    }
  };

  return (
    <div
      ref={stageRef}
      aria-hidden={hidden || undefined}
      className={
        hidden
          ? 'fixed -left-[99999px] top-0 w-[1024px] h-[768px] invisible pointer-events-none'
          : 'flex flex-col h-full bg-[var(--skypec-surface)]'
      }
    >
      {/* Player / Visual Toolbar */}
      <div className="flex shrink-0 items-center bg-[var(--skypec-canvas)] border-b border-[var(--skypec-border)] text-xs">
        <div className="stage-tools flex min-w-0 flex-1 items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {!visualMode && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPlayerPlaying(true);
                    reloadPlayer();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#006C99] text-white font-semibold cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>{t(language, 'play')}</span>
                </button>
                <button
                  type="button"
                  onClick={reloadPlayer}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t(language, 'reload')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPlayerPlaying(false)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
                >
                  <Square className="w-4 h-4" />
                  <span>{t(language, 'stop')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => startNewAttempt(proj.id)}
                  className="px-2.5 py-1 rounded bg-[#EECD2B] text-[#173549] font-semibold hover:bg-[#DFBE1D] cursor-pointer"
                >
                  {t(language, 'newAttempt')}
                </button>
              </>
            )}

            {visualMode && (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="flex items-center gap-1 border border-[var(--skypec-border)] rounded p-0.5 bg-[var(--skypec-surface)]"
                  role="group"
                  aria-label="Chế độ tương tác trực quan"
                >
                  <button
                    type="button"
                    aria-pressed={visualInteractionMode === 'select'}
                    onClick={() => setVisualInteractionMode('select')}
                    title="Nhấp vào phần tử trên slide để chọn & chỉnh sửa"
                    className={`inline-flex items-center gap-1 px-3 py-2 rounded text-[13px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      visualInteractionMode === 'select'
                        ? 'bg-[#006C99] text-white'
                        : 'text-[var(--skypec-ink)] hover:bg-black/5'
                    }`}
                  >
                    <MousePointerClick className="w-4 h-4 shrink-0" />
                    <span>Chọn sửa</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={visualInteractionMode === 'transform'}
                    onClick={() => setVisualInteractionMode('transform')}
                    title="Kéo thả trực tiếp để di chuyển vị trí và kéo góc để chỉnh kích thước phần tử"
                    className={`inline-flex items-center gap-1 px-3 py-2 rounded text-[13px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      visualInteractionMode === 'transform'
                        ? 'bg-[#006C99] text-white'
                        : 'text-[var(--skypec-ink)] hover:bg-black/5'
                    }`}
                  >
                    <Move className="w-4 h-4 shrink-0" />
                    <span>Di chuyển / Đổi cỡ</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={visualInteractionMode === 'navigate'}
                    onClick={() => setVisualInteractionMode('navigate')}
                    title="Tạm tắt chọn sửa để bấm nút, mở mục lục hoặc làm bài trực tiếp trong slide"
                    className={`inline-flex items-center gap-1 px-3 py-2 rounded text-[13px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      visualInteractionMode === 'navigate'
                        ? 'bg-[#EECD2B] text-[#173549] font-semibold'
                        : 'text-[var(--skypec-ink)] hover:bg-black/5'
                    }`}
                  >
                    <Hand className="w-4 h-4 shrink-0" />
                    <span>Chuyển slide</span>
                  </button>
                </div>

                <div className="flex items-center gap-1 border border-[var(--skypec-border)] rounded p-0.5 bg-[var(--skypec-surface)]">
                  <button
                    type="button"
                    onClick={async () => {
                      if (isVisualDraftDirty(visualDraft)) {
                        const saved = await commitVisualDraft({ silent: true });
                        if (!saved.ok) return;
                      }
                      setVisualSelection(null);
                      iframeRef.current?.contentWindow?.postMessage(
                        { type: 'SCORM_VISUAL_NAV_SLIDE', direction: 'prev' },
                        '*'
                      );
                    }}
                    title="Chuyển về slide trước"
                    className="inline-flex items-center gap-0.5 px-3 py-2 rounded text-[13px] whitespace-nowrap hover:bg-black/5 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4 shrink-0" />
                    <span>Slide trước</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (isVisualDraftDirty(visualDraft)) {
                        const saved = await commitVisualDraft({ silent: true });
                        if (!saved.ok) return;
                      }
                      setVisualSelection(null);
                      iframeRef.current?.contentWindow?.postMessage(
                        { type: 'SCORM_VISUAL_NAV_SLIDE', direction: 'next' },
                        '*'
                      );
                    }}
                    title="Chuyển sang slide tiếp theo"
                    className="inline-flex items-center gap-0.5 px-3 py-2 rounded text-[13px] font-medium text-[#006C99] whitespace-nowrap hover:bg-[#006C99]/10 cursor-pointer"
                  >
                    <span>Slide tiếp</span>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>

                <div className="flex items-center gap-1 border border-[var(--skypec-border)] rounded p-0.5 bg-[var(--skypec-surface)]">
                  <button
                    type="button"
                    disabled={!visualDraft}
                    title="In đậm (Bold)"
                    aria-label="In đậm"
                    aria-pressed={visualDraft?.fontWeight === '700'}
                    onClick={() =>
                      updateVisualDraft({
                        fontWeight: visualDraft?.fontWeight === '700' ? 'normal' : '700',
                      })
                    }
                    className={`p-1.5 rounded transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      visualDraft?.fontWeight === '700'
                        ? 'bg-[#006C99] text-white'
                        : 'text-[var(--skypec-ink)] hover:bg-black/5'
                    }`}
                  >
                    <Bold className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!visualDraft}
                    title="In nghiêng (Italic)"
                    aria-label="In nghiêng"
                    aria-pressed={visualDraft?.fontStyle === 'italic'}
                    onClick={() =>
                      updateVisualDraft({
                        fontStyle: visualDraft?.fontStyle === 'italic' ? 'normal' : 'italic',
                      })
                    }
                    className={`p-1.5 rounded transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      visualDraft?.fontStyle === 'italic'
                        ? 'bg-[#006C99] text-white'
                        : 'text-[var(--skypec-ink)] hover:bg-black/5'
                    }`}
                  >
                    <Italic className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!visualDraft}
                    title="Gạch chân (Underline)"
                    aria-label="Gạch chân"
                    aria-pressed={visualDraft?.textDecoration === 'underline'}
                    onClick={() =>
                      updateVisualDraft({
                        textDecoration: visualDraft?.textDecoration === 'underline' ? 'none' : 'underline',
                      })
                    }
                    className={`p-1.5 rounded transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      visualDraft?.textDecoration === 'underline'
                        ? 'bg-[#006C99] text-white'
                        : 'text-[var(--skypec-ink)] hover:bg-black/5'
                    }`}
                  >
                    <Underline className="w-4 h-4" />
                  </button>
                </div>

                {visualSelection && visualDraft && visualFilePath ? (
                  <button
                    type="button"
                    disabled={savingVisual}
                    onClick={async () => {
                      setSavingVisual(true);
                      try {
                        await commitVisualDraft();
                      } finally {
                        setSavingVisual(false);
                      }
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold cursor-pointer disabled:opacity-50 ${
                      isVisualDraftDirty(visualDraft)
                        ? 'bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549]'
                        : 'bg-[#006C99] hover:bg-[#00587D] text-white'
                    }`}
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingVisual ? 'Đang lưu...' : isVisualDraftDirty(visualDraft) ? 'Lưu đối tượng*' : 'Lưu đối tượng'}</span>
                  </button>
                ) : (
                  <span className="font-medium text-[#006C99] truncate max-w-[260px]" title={currentSlideContext?.slideTitle || ''}>
                    {currentSlideContext
                      ? `Slide: ${currentSlideContext.slideTitle} (${currentSlideContext.mediaItems.length} media)`
                      : 'Nhấp phần tử để sửa · Hoặc chọn "Chuyển slide"'}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (bottomOpen && bottomTab === 'timeline') {
                      setBottomOpen(false);
                    } else {
                      setBottomTab('timeline');
                    }
                  }}
                  title="Mở / Ẩn thanh Dòng thời gian bên dưới (ActivePresenter)"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-xs font-medium whitespace-nowrap cursor-pointer ${
                    bottomOpen && bottomTab === 'timeline'
                      ? 'bg-[#006C99] text-white border-[#006C99]'
                      : 'border-[var(--skypec-border)] hover:bg-black/5 text-[var(--skypec-ink)]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Dòng thời gian</span>
                </button>
              </div>
            )}
          </div>

          {/* SCO selector */}
          {scos.length > 0 && (
            <div className="stage-sco flex items-center gap-1">
              <button
                type="button"
                aria-label="SCO trước"
                onClick={() => handleSeqNav('previous')}
                className="p-1 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                aria-label="Chọn SCO"
                value={currentSco?.identifier ?? ''}
                onChange={(e) => setActiveScoId(e.target.value)}
                className="px-3 py-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] max-w-[200px]"
              >
                {scos.map((s) => (
                  <option key={s.identifier} value={s.identifier}>
                    {s.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="SCO tiếp theo"
                onClick={() => handleSeqNav('continue')}
                className="p-1 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
        {/* Keep the view controls outside the scrolling tools on narrow screens. */}
        <div className="flex shrink-0 items-center gap-1.5 pr-2">
          {visualMode ? (
            <label className="flex items-center gap-1.5 text-[var(--skypec-ink-muted)]">
              <span className="hidden min-[1150px]:inline">{language === 'vi' ? 'Khung xem' : 'Preview'}</span>
              <select
                aria-label={language === 'vi' ? 'Tỷ lệ khung xem' : 'Preview size'}
                title={language === 'vi' ? 'Tỷ lệ khung xem khi chỉnh sửa' : 'Editor preview size'}
                value={editorView}
                onChange={e => setEditorView(e.target.value as EditorView)}
                className="h-7 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] px-1 text-[var(--skypec-ink)] text-xs font-medium"
              >
                <option value="auto">{language === 'vi' ? 'Tự động' : 'Auto'}</option>
                <option value="16:9">16:9</option>
                <option value="4:3">4:3</option>
                <option value="tablet">{t(language, 'tablet')}</option>
                <option value="mobile">{t(language, 'mobile')}</option>
              </select>
            </label>
          ) : (
            <div className="flex items-center gap-1 border border-[var(--skypec-border)] rounded p-0.5">
              <button
                type="button"
                aria-label={t(language, 'desktop')}
                onClick={() => setViewportSize('desktop')}
                className={`p-1 rounded cursor-pointer ${viewportSize === 'desktop' ? 'bg-[#006C99] text-white' : ''}`}
              >
                <Monitor className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label={t(language, 'tablet')}
                onClick={() => setViewportSize('tablet')}
                className={`p-1 rounded cursor-pointer ${viewportSize === 'tablet' ? 'bg-[#006C99] text-white' : ''}`}
              >
                <Tablet className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label={t(language, 'mobile')}
                onClick={() => setViewportSize('mobile')}
                className={`p-1 rounded cursor-pointer ${viewportSize === 'mobile' ? 'bg-[#006C99] text-white' : ''}`}
              >
                <Smartphone className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            aria-label="Toàn màn hình"
            onClick={() => stageRef.current?.requestFullscreen?.()}
            className="p-1 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {visualMode && (
        <div className="stage-tools stage-insert px-3 py-2 bg-[var(--skypec-surface)] border-b border-[var(--skypec-border)] flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <div className="flex flex-wrap items-center gap-1">
            <span className="font-semibold text-[var(--skypec-ink-muted)] mr-1">CHÈN ĐỐI TƯỢNG:</span>
            <button
              type="button"
              disabled={insertingSlideItem}
              onClick={() => insertSlideElement('text')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded border border-[var(--skypec-border)] hover:bg-[#E6F2F7] text-[var(--skypec-ink)] cursor-pointer disabled:opacity-50"
            >
              <Type className="w-4 h-4 text-[#006C99]" />
              <span>+ Văn bản</span>
            </button>
            <button
              type="button"
              disabled={insertingSlideItem}
              onClick={() => insertSlideElement('heading')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded border border-[var(--skypec-border)] hover:bg-[#E6F2F7] text-[var(--skypec-ink)] cursor-pointer disabled:opacity-50"
            >
              <Heading2 className="w-4 h-4 text-[#006C99]" />
              <span>+ Tiêu đề</span>
            </button>
            <button
              type="button"
              disabled={insertingSlideItem}
              onClick={() => insertSlideElement('callout')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded border border-[var(--skypec-border)] hover:bg-[#E6F2F7] text-[var(--skypec-ink)] cursor-pointer disabled:opacity-50"
            >
              <StickyNote className="w-4 h-4 text-[#006C99]" />
              <span>+ Ghi nhớ</span>
            </button>
            <button
              type="button"
              disabled={insertingSlideItem}
              onClick={() => insertSlideElement('button')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded border border-[var(--skypec-border)] hover:bg-[#E6F2F7] text-[var(--skypec-ink)] cursor-pointer disabled:opacity-50"
            >
              <SquarePlus className="w-4 h-4 text-[#006C99]" />
              <span>+ Nút</span>
            </button>

            <select aria-label="Chèn hình khối" value="" disabled={insertingSlideItem} onChange={e => { const kind = e.target.value; if (kind === 'rectangle' || kind === 'ellipse' || kind === 'line') void insertSlideElement(kind); }} className="border rounded px-2 py-1">
              <option value="">+ Hình khối</option><option value="rectangle">Hình chữ nhật</option><option value="ellipse">Hình tròn / ellipse</option><option value="line">Đường thẳng</option>
            </select>
            <span className="mx-1 h-4 w-px bg-[var(--skypec-border)]" aria-hidden="true" />

            <button
              type="button"
              disabled={insertingSlideItem}
              onClick={() => imgUploadRef.current?.click()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded bg-[#E6F2F7] text-[#006C99] font-medium hover:bg-[#D4E9F3] cursor-pointer disabled:opacity-50"
            >
              <ImagePlus className="w-4 h-4" />
              <span>+ Ảnh</span>
            </button>
            <button
              type="button"
              disabled={insertingSlideItem}
              onClick={() => audioUploadRef.current?.click()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded bg-[#E6F2F7] text-[#006C99] font-medium hover:bg-[#D4E9F3] cursor-pointer disabled:opacity-50"
            >
              <FileAudio className="w-4 h-4" />
              <span>+ Âm thanh</span>
            </button>
            <button
              type="button"
              disabled={insertingSlideItem}
              onClick={() => videoUploadRef.current?.click()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded bg-[#E6F2F7] text-[#006C99] font-medium hover:bg-[#D4E9F3] cursor-pointer disabled:opacity-50"
            >
              <Film className="w-4 h-4" />
              <span>+ Video</span>
            </button>

            <input
              ref={imgUploadRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) uploadMediaToCurrentSlide('image', f);
                e.target.value = '';
              }}
            />
            <input
              ref={audioUploadRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) uploadMediaToCurrentSlide('audio', f);
                e.target.value = '';
              }}
            />
            <input
              ref={videoUploadRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) uploadMediaToCurrentSlide('video', f);
                e.target.value = '';
              }}
            />
          </div>

          {visualSelection && (
            <div className="flex items-center gap-1">
              {visualSelection.tagName === 'img' && (() => {
                const imgRelPath = resolveWorkspaceImagePath(
                  visualSelection.attributes?.src,
                  visualFilePath || currentSlideContext?.filePath,
                  proj.id
                );
                if (!imgRelPath || !isCroppableRasterImagePath(imgRelPath)) return null;
                return (
                  <button
                    type="button"
                    data-testid="visual-toolbar-crop-btn"
                    title="Cắt & chỉnh khung hình ảnh"
                    onClick={() => setCropTargetPath(imgRelPath)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer"
                  >
                    <Crop className="w-4 h-4" />
                    <span>Cắt ảnh</span>
                  </button>
                );
              })()}
              <button
                type="button"
                disabled={visualSelection.canMoveUp === false}
                aria-label="Đưa lên trước"
                title={visualSelection.canMoveUp === false ? 'Đã ở vị trí đầu khối chứa' : 'Đưa lên trước'}
                onClick={() => runQuickDomAction('moveUp')}
                className="inline-flex items-center gap-0.5 px-3 py-2 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ArrowUp className="w-4 h-4" />
                <span className="hidden min-[1500px]:inline">Lên</span>
              </button>
              <button
                type="button"
                disabled={visualSelection.canMoveDown === false}
                aria-label="Đưa xuống sau"
                title={visualSelection.canMoveDown === false ? 'Đã ở vị trí cuối khối chứa' : 'Đưa xuống sau'}
                onClick={() => runQuickDomAction('moveDown')}
                className="inline-flex items-center gap-0.5 px-3 py-2 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ArrowDown className="w-4 h-4" />
                <span className="hidden min-[1500px]:inline">Xuống</span>
              </button>
              <button
                type="button"
                title="Xóa phần tử khỏi slide"
                onClick={() => runQuickDomAction('delete')}
                className="inline-flex items-center gap-0.5 px-3 py-2 rounded border border-[#B91C1C]/40 text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Xóa</span>
              </button>
            </div>
          )}
        </div>
      )}

      {seqWarning && (
        <div className="px-4 py-1.5 bg-[#FEF3C7] text-[#92400E] text-xs border-b border-[#F59E0B]">
          Sequencing: {seqWarning}
        </div>
      )}

      {/* Isolated Sandbox Iframe Viewport */}
      <div
        ref={viewportRef}
        className={`flex-1 min-h-0 flex items-center justify-center bg-[#E8EEF1] dark:bg-[#0B151D] ${
          visualMode ? 'overflow-clip p-1.5' : 'overflow-auto p-3'
        }`}
      >
        {!playerPlaying && !visualMode ? (
          <div className="text-center space-y-2 text-sm text-[var(--skypec-ink-muted)]">
            <p>Trình chạy thử đã dừng.</p>
            <button
              type="button"
              onClick={() => setPlayerPlaying(true)}
              className="px-4 py-2 rounded bg-[#006C99] text-white font-semibold cursor-pointer"
            >
              Khởi chạy lại SCO
            </button>
          </div>
        ) : launchHref && !apiReady ? (
          <div className="text-sm text-[var(--skypec-ink-muted)]">
            Đang khởi tạo cầu nối SCORM API...
          </div>
        ) : launchHref ? (
          <iframe
            ref={iframeRef}
            data-visual-sandbox={visualMode ? '1' : '0'}
            key={`${iframeKey}-${visualMode ? 'v' : 'p'}-${currentSco?.identifier}`}
            title={`SCORM Sandbox - ${currentSco?.title}`}
            src={launchHref}
            onLoad={() => {
              if (visualMode && iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage(
                  { type: 'SCORM_VISUAL_SET_MODE', mode: visualInteractionMode },
                  '*'
                );
              }
              iframeRef.current?.contentWindow?.postMessage({ type: 'SCORM_SLIDE_CONTEXT_REQUEST' }, '*');
            }}
            sandbox="allow-scripts allow-same-origin allow-forms"
            style={frame ? { ...frame, transform: 'scale(var(--slide-scale, 1))' } : undefined}
            className={`${frameWidthClass} bg-white rounded shadow-sm ${
              visualMode ? 'border-0 ring-1 ring-[var(--skypec-border)]' : 'border border-[var(--skypec-border)] transition-all'
            }`}
          />
        ) : (
          <div className="text-sm text-[var(--skypec-ink-muted)]">
            Không tìm thấy Launch URL hợp lệ. Kiểm tra Manifest và mục Vấn đề.
            <button className="ml-2 underline" onClick={async () => {
              try {
                await fetchJson(`/api/projects/${proj.id}/reindex`, { method: 'POST' }, 'Không phân tích lại được bài giảng.');
                await useStudioStore.getState().openProject(proj.id);
              } catch (e) {
                useStudioStore.getState().setNotice({
                  type: 'error',
                  text: (e as Error).message || 'Không phân tích lại được bài giảng.',
                });
              }
            }}>Phân tích lại bài giảng</button>
          </div>
        )}
      </div>

      <ImageCropModal
        open={Boolean(cropTargetPath)}
        projectId={proj.id}
        targetRelPath={cropTargetPath}
        onClose={() => setCropTargetPath(null)}
      />
    </div>
  );
};
