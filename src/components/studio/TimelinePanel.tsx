import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Clock,
  Eye,
  EyeOff,
  Film,
  Heading,
  Image as ImageIcon,
  Lock,
  MousePointer,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  SkipBack,
  SkipForward,
  Square,
  Type,
  Unlock,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import type { TimelineItemKind, TimelineTrackItem } from '../../shared/types.ts';
import {
  clampSlideDurationSec,
  clampTimelineTrack,
  formatTimelineTime,
  resizeSlideTimelineDuration,
  roundTimelineSec,
} from '../../core/editor/timelineEngine.ts';
import { ExportButton } from '../common/ExportButton.tsx';

function BufferedNumberInput({
  value,
  min,
  max,
  step = 0.1,
  disabled,
  testId,
  onCommit,
  className,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  testId?: string;
  onCommit: (nextVal: number) => void;
  className?: string;
}) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  const commit = () => {
    const parsed = parseFloat(text.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      onCommit(parsed);
      setText(String(parsed));
    } else {
      setText(String(value));
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      data-testid={testId}
      disabled={disabled}
      value={text}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          const cur = parseFloat(text.replace(',', '.'));
          const next = roundTimelineSec((Number.isFinite(cur) ? cur : value) + step);
          const bounded = max !== undefined ? Math.min(max, next) : next;
          setText(String(bounded));
          onCommit(bounded);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          const cur = parseFloat(text.replace(',', '.'));
          const next = roundTimelineSec((Number.isFinite(cur) ? cur : value) - step);
          const bounded = min !== undefined ? Math.max(min, next) : next;
          setText(String(bounded));
          onCommit(bounded);
        } else if (e.key === 'Escape') {
          setText(String(value));
          setFocused(false);
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
}

function TrackKindIcon({ kind }: { kind: TimelineItemKind }) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  switch (kind) {
    case 'heading':
      return <Heading className={`${cls} text-[#006C99]`} />;
    case 'image':
      return <ImageIcon className={`${cls} text-[#0284C7]`} />;
    case 'audio':
      return <Volume2 className={`${cls} text-[#0F766E]`} />;
    case 'video':
      return <Film className={`${cls} text-[#6D28D9]`} />;
    case 'button':
      return <MousePointer className={`${cls} text-[#B45309]`} />;
    case 'shape':
      return <Square className={`${cls} text-[#BE123C]`} />;
    case 'text':
      return <Type className={`${cls} text-[#334155] dark:text-slate-300`} />;
    default:
      return <Box className={`${cls} text-[#475569] dark:text-slate-400`} />;
  }
}

function barPaletteForKind(kind: TimelineItemKind, selected: boolean): string {
  switch (kind) {
    case 'audio':
      return selected
        ? 'bg-[#0F766E] border-[#EECD2B] text-white'
        : 'bg-[#0D9488]/85 border-[#0F766E] text-white';
    case 'video':
      return selected
        ? 'bg-[#5B21B6] border-[#EECD2B] text-white'
        : 'bg-[#7C3AED]/85 border-[#5B21B6] text-white';
    case 'image':
      return selected
        ? 'bg-[#0369A1] border-[#EECD2B] text-white'
        : 'bg-[#0284C7]/85 border-[#0369A1] text-white';
    case 'button':
      return selected
        ? 'bg-[#B45309] border-[#EECD2B] text-white'
        : 'bg-[#D97706]/85 border-[#B45309] text-white';
    case 'shape':
      return selected
        ? 'bg-[#9F1239] border-[#EECD2B] text-white'
        : 'bg-[#E11D48]/80 border-[#9F1239] text-white';
    default:
      return selected
        ? 'bg-[#00587D] border-[#EECD2B] text-white'
        : 'bg-[#006C99]/85 border-[#004F70] text-white';
  }
}

export const TimelinePanel: React.FC = () => {
  const {
    activeProject,
    centerTab,
    setCenterTab,
    visualSelection,
    timelineDraft,
    timelineDirty,
    pendingTimelines,
    timelinePlayheadSec,
    timelinePlaying,
    timelineStrictPreview,
    timelineZoomPx,
    timelineUndoStack,
    setTimelinePlayheadSec,
    setTimelinePlaying,
    setTimelineStrictPreview,
    setTimelineZoomPx,
    updateTimelineDraft,
    resetTimelineDraft,
    saveTimelineDraft,
  } = useStudioStore();

  const [selectedSelector, setSelectedSelector] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [durationInputText, setDurationInputText] = useState<string>('10');
  const [durationInputFocused, setDurationInputFocused] = useState<boolean>(false);

  const laneRef = useRef<HTMLDivElement | null>(null);
  const dragCtxRef = useRef<{
    mode: 'playhead' | 'move' | 'resize-left' | 'resize-right' | 'slide-end';
    selector?: string;
    startClientX: number;
    origStart: number;
    origDur: number;
  } | null>(null);

  // Sync track selection whenever user clicks an element inside the Visual canvas
  useEffect(() => {
    if (visualSelection?.selector) {
      setSelectedSelector(visualSelection.selector);
    }
  }, [visualSelection?.selector]);

  // Smooth ActivePresenter-like playback ticker driving the playhead and Visual stage preview
  useEffect(() => {
    if (!timelinePlaying) return;
    let rafId = 0;
    let lastMs = performance.now();

    const tick = (nowMs: number) => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const st = useStudioStore.getState();
      const dur = st.timelineDraft?.config.durationSec ?? 10;
      const next = st.timelinePlayheadSec + dt;
      if (next >= dur) {
        st.setTimelinePlayheadSec(dur);
        st.setTimelinePlaying(false);
        return;
      }
      st.setTimelinePlayheadSec(next);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [timelinePlaying]);

  // Pointer drag/resize listeners for playhead scrubbing, slide duration boundary & clip bar adjustments
  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const drag = dragCtxRef.current;
      if (!drag) return;
      const st = useStudioStore.getState();
      const draft = st.timelineDraft;
      if (!draft) return;
      const slideDur = draft.config.durationSec;
      const zoom = st.timelineZoomPx;
      const snap = (v: number) => Math.round(v * 10) / 10;

      if (drag.mode === 'playhead') {
        const lane = laneRef.current;
        if (!lane) return;
        const rect = lane.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        st.setTimelinePlayheadSec(Math.max(0, Math.min(slideDur, x / zoom)));
        return;
      }

      if (drag.mode === 'slide-end') {
        const dxSec = (ev.clientX - drag.startClientX) / zoom;
        const nextSlideDur = clampSlideDurationSec(snap(drag.origDur + dxSec));
        st.updateTimelineDraft(
          (prev) => {
            const resized = resizeSlideTimelineDuration(prev.config, prev.tracks, nextSlideDur);
            return {
              ...prev,
              config: resized.config,
              tracks: resized.tracks,
            };
          },
          { sig: 'slide-end-drag' }
        );
        return;
      }

      if (!drag.selector) return;
      const dxSec = (ev.clientX - drag.startClientX) / zoom;

      if (drag.mode === 'move') {
        const maxStart = Math.max(0, slideDur - drag.origDur);
        const nextStart = Math.max(0, Math.min(maxStart, snap(drag.origStart + dxSec)));
        st.updateTimelineDraft(
          (prev) => ({
            ...prev,
            tracks: prev.tracks.map((t) =>
              t.selector === drag.selector ? { ...t, startSec: nextStart } : t
            ),
          }),
          { sig: `move:${drag.selector}` }
        );
      } else if (drag.mode === 'resize-right') {
        const maxDur = Math.max(0.3, slideDur - drag.origStart);
        const nextDur = Math.max(0.3, Math.min(maxDur, snap(drag.origDur + dxSec)));
        st.updateTimelineDraft(
          (prev) => ({
            ...prev,
            tracks: prev.tracks.map((t) =>
              t.selector === drag.selector ? { ...t, durationSec: nextDur } : t
            ),
          }),
          { sig: `resize-r:${drag.selector}` }
        );
      } else if (drag.mode === 'resize-left') {
        const origEnd = drag.origStart + drag.origDur;
        const maxStart = Math.max(0, origEnd - 0.3);
        const nextStart = Math.max(0, Math.min(maxStart, snap(drag.origStart + dxSec)));
        const nextDur = Math.max(0.3, roundTimelineSec(origEnd - nextStart));
        st.updateTimelineDraft(
          (prev) => ({
            ...prev,
            tracks: prev.tracks.map((t) =>
              t.selector === drag.selector
                ? { ...t, startSec: nextStart, durationSec: nextDur }
                : t
            ),
          }),
          { sig: `resize-l:${drag.selector}` }
        );
      }
    };

    const onUp = () => {
      dragCtxRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const draft = timelineDraft;
  const hasUnsavedTiming = timelineDirty || pendingTimelines.length > 0;
  const durationSec = draft?.config.durationSec ?? 10;

  useEffect(() => {
    if (!durationInputFocused) {
      setDurationInputText(String(durationSec));
    }
  }, [durationSec, durationInputFocused]);

  const tracks = draft?.tracks ?? [];
  const [filter, setFilter] = useState('');
  useEffect(() => setFilter(''), [draft?.slideKey, draft?.filePath]);
  const query = filter.trim().toLocaleLowerCase();
  const visibleTracks = query
    ? tracks.filter(track => (track.label + ' ' + track.selector).toLocaleLowerCase().includes(query))
    : tracks;
  const selectedTrack: TimelineTrackItem | null = useMemo(
    () => visibleTracks.find((t) => t.selector === selectedSelector) ?? visibleTracks[0] ?? null,
    [visibleTracks, selectedSelector]
  );

  // Ruler ticks spaced cleanly according to zoom level (+ 4s trailing extension room for dragging slide end)
  const tickStepSec = timelineZoomPx < 36 ? 2 : timelineZoomPx < 70 ? 1 : 0.5;
  const rulerSpanSec = durationSec + 4;
  const ticks = useMemo(() => {
    const out: number[] = [];
    for (let t = 0; t <= rulerSpanSec + 0.001; t += tickStepSec) {
      out.push(Math.round(t * 10) / 10);
    }
    return out;
  }, [rulerSpanSec, tickStepSec]);

  if (!activeProject) return null;
  const proj = activeProject.project;

  const trackCanvasWidthPx = Math.max(520, Math.ceil(rulerSpanSec * timelineZoomPx) + 64);
  const playheadPx = Math.round(timelinePlayheadSec * timelineZoomPx);

  const selectTrackRow = (selector: string) => {
    setSelectedSelector(selector);
    window.dispatchEvent(new CustomEvent('scorm-timeline-select', { detail: { selector } }));
  };

  const handleTogglePlay = () => {
    if (centerTab !== 'visual') {
      setCenterTab('visual');
    }
    if (!timelinePlaying && timelinePlayheadSec >= durationSec - 0.05) {
      setTimelinePlayheadSec(0);
    }
    setTimelinePlaying(!timelinePlaying);
  };

  const handleTrackNumericChange = (
    selector: string,
    field: 'startSec' | 'durationSec' | 'fadeInSec' | 'fadeOutSec',
    rawVal: string | number
  ) => {
    const num = typeof rawVal === 'number' ? rawVal : Number(rawVal);
    if (!Number.isFinite(num)) return;
    updateTimelineDraft(
      (prev) => ({
        ...prev,
        tracks: prev.tracks.map((tr) =>
          tr.selector === selector
            ? clampTimelineTrack({ ...tr, [field]: num }, prev.config.durationSec)
            : tr
        ),
      }),
      { sig: `num:${selector}:${field}`, immediateUndo: true }
    );
  };

  const applySlideDurationTarget = (rawTarget: unknown) => {
    const parsed = typeof rawTarget === 'string' ? parseFloat(rawTarget.replace(',', '.')) : Number(rawTarget);
    if (!Number.isFinite(parsed)) {
      setDurationInputText(String(durationSec));
      return;
    }
    const clamped = clampSlideDurationSec(parsed);
    updateTimelineDraft(
      (prev) => {
        const resized = resizeSlideTimelineDuration(prev.config, prev.tracks, clamped);
        return {
          ...prev,
          config: resized.config,
          tracks: resized.tracks,
        };
      },
      { sig: 'slide-duration', immediateUndo: true }
    );
    setDurationInputText(String(clamped));
  };

  const handleSave = async () => {
    if (saving || !draft) return;
    setSaving(true);
    try {
      await saveTimelineDraft();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="timeline-panel"
      className="h-full flex flex-col bg-[var(--skypec-surface)] text-xs select-none"
    >
      {/* Top Transport, Slide Duration & SCORM Video Actions Bar */}
      <div className="timeline-tools px-2 py-1 bg-[var(--skypec-canvas)] border-b border-[var(--skypec-border)] flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Transport */}
          <div className="inline-flex items-center gap-1 border border-[var(--skypec-border)] rounded bg-[var(--skypec-surface)] p-0.5">
            <button
              type="button"
              data-testid="timeline-play-btn"
              onClick={handleTogglePlay}
              disabled={!draft || tracks.length === 0}
              aria-label={timelinePlaying ? 'Tạm dừng dòng thời gian' : 'Phát xem trước dòng thời gian'}
              title={timelinePlaying ? 'Tạm dừng' : 'Phát xem trước slide như video'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                timelinePlaying
                  ? 'bg-[#E11D48] text-white'
                  : 'bg-[#006C99] text-white hover:bg-[#00587D]'
              }`}
            >
              {timelinePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{timelinePlaying ? 'Tạm dừng' : 'Phát'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTimelinePlaying(false);
                setTimelinePlayheadSec(0);
              }}
              aria-label="Về đầu 0.0 giây"
              title="Về mốc 00:00.0"
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setTimelinePlaying(false);
                setTimelinePlayheadSec(timelinePlayheadSec - 0.5);
              }}
              aria-label="Lùi 0.5 giây"
              title="Lùi 0.5s"
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setTimelinePlaying(false);
                setTimelinePlayheadSec(timelinePlayheadSec + 0.5);
              }}
              aria-label="Tiến 0.5 giây"
              title="Tiến 0.5s"
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>

          <span
            data-testid="timeline-time-readout"
            className="px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] font-mono font-semibold tabular-nums whitespace-nowrap text-[var(--skypec-ink)]"
          >
            {formatTimelineTime(timelinePlayheadSec)} / {formatTimelineTime(durationSec)}
          </span>

          {/* Slide total duration (buffered free typing + quick +/- steps) */}
          <div className="inline-flex items-center gap-1 whitespace-nowrap border border-[var(--skypec-border)] rounded bg-[var(--skypec-surface)] px-1.5 py-0.5">
            <Clock className="w-3.5 h-3.5 text-[var(--skypec-ink-muted)]" />
            <span className="text-[var(--skypec-ink-muted)]">Slide (s):</span>
            <button
              type="button"
              data-testid="timeline-duration-minus5-btn"
              disabled={!draft || durationSec <= 1}
              onClick={() => applySlideDurationTarget(Math.max(1, durationSec - 5))}
              title="Giảm 5 giây thời lượng slide"
              className="px-1.5 py-0.5 rounded border border-[var(--skypec-border)] hover:bg-black/5 tabular-nums font-medium cursor-pointer disabled:opacity-40"
            >
              -5s
            </button>
            <input
              type="text"
              inputMode="decimal"
              aria-label="Thời lượng slide (giây)"
              data-testid="timeline-duration-input"
              value={durationInputText}
              disabled={!draft}
              onFocus={(e) => {
                setDurationInputFocused(true);
                e.currentTarget.select();
              }}
              onChange={(e) => setDurationInputText(e.target.value)}
              onBlur={() => {
                setDurationInputFocused(false);
                applySlideDurationTarget(durationInputText);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setDurationInputText(String(durationSec));
                  setDurationInputFocused(false);
                  e.currentTarget.blur();
                }
              }}
              className="w-14 px-1.5 py-0.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums text-right font-semibold"
            />
            <button
              type="button"
              data-testid="timeline-duration-plus5-btn"
              disabled={!draft || durationSec >= 3600}
              onClick={() => applySlideDurationTarget(durationSec + 5)}
              title="Tăng thêm 5 giây cho slide"
              className="px-1.5 py-0.5 rounded border border-[var(--skypec-border)] hover:bg-[#E6F2F7] text-[#006C99] tabular-nums font-semibold cursor-pointer disabled:opacity-40"
            >
              +5s
            </button>
            <button
              type="button"
              data-testid="timeline-duration-plus10-btn"
              disabled={!draft || durationSec >= 3600}
              onClick={() => applySlideDurationTarget(durationSec + 10)}
              title="Tăng thêm 10 giây cho slide"
              className="px-1.5 py-0.5 rounded border border-[var(--skypec-border)] hover:bg-[#E6F2F7] text-[#006C99] tabular-nums font-semibold cursor-pointer disabled:opacity-40"
            >
              +10s
            </button>
          </div>

          {/* Zoom controls */}
          <div className="inline-flex items-center gap-0.5 border border-[var(--skypec-border)] rounded bg-[var(--skypec-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setTimelineZoomPx(timelineZoomPx - 12)}
              aria-label="Thu nhỏ thước thời gian"
              title="Thu nhỏ"
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1 font-mono text-[11px] tabular-nums whitespace-nowrap">
              {timelineZoomPx}px/s
            </span>
            <button
              type="button"
              onClick={() => setTimelineZoomPx(timelineZoomPx + 12)}
              aria-label="Phóng to thước thời gian"
              title="Phóng to"
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Video-like SCORM behavior toggles & Export */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={Boolean(draft?.config.autoPlay ?? true)}
              disabled={!draft}
              onChange={(e) =>
                updateTimelineDraft(
                  (prev) => ({
                    ...prev,
                    config: { ...prev.config, autoPlay: e.target.checked },
                  }),
                  { immediateUndo: true }
                )
              }
            />
            <span>Phát tự động</span>
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={Boolean(draft?.config.showPlayerBar ?? true)}
              disabled={!draft}
              onChange={(e) =>
                updateTimelineDraft(
                  (prev) => ({
                    ...prev,
                    config: { ...prev.config, showPlayerBar: e.target.checked },
                  }),
                  { immediateUndo: true }
                )
              }
            />
            <span>Thanh Video</span>
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={Boolean(draft?.config.autoAdvance ?? false)}
              disabled={!draft}
              onChange={(e) =>
                updateTimelineDraft(
                  (prev) => ({
                    ...prev,
                    config: { ...prev.config, autoAdvance: e.target.checked },
                  }),
                  { immediateUndo: true }
                )
              }
            />
            <span>Tự chuyển slide</span>
          </label>
          <label
            className="inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Ẩn hoàn toàn đối tượng ngoài khoảng thời gian khi kéo Playhead để kiểm tra chính xác"
          >
            <input
              type="checkbox"
              checked={timelineStrictPreview}
              onChange={(e) => setTimelineStrictPreview(e.target.checked)}
            />
            <span>Xem khớp mốc</span>
          </label>

          {timelineDirty && (
            <button
              type="button"
              onClick={resetTimelineDraft}
              title={timelineUndoStack.length > 0 ? 'Khôi phục về bản đã lưu' : 'Hủy thay đổi'}
              className="px-2 py-1 rounded border border-[var(--skypec-border)] hover:bg-black/5 whitespace-nowrap cursor-pointer"
            >
              Hoàn lại
            </button>
          )}

          <button
            type="button"
            data-testid="timeline-save-btn"
            disabled={!draft || saving}
            onClick={handleSave}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40 ${
              hasUnsavedTiming
                ? 'bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549]'
                : 'bg-[#006C99] hover:bg-[#00587D] text-white'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Đang lưu...' : hasUnsavedTiming ? 'Lưu Dòng thời gian*' : 'Lưu Dòng thời gian'}</span>
          </button>

          <ExportButton
            projectId={proj.id}
            label="Xuất SCORM ZIP"
            className="hidden min-[1500px]:inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F766E] hover:bg-[#0D625B] text-white font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
          />
        </div>
      </div>

      {/* Selected Track Precision Strip (ActivePresenter-style properties) */}
      <div className="timeline-fields px-2 py-1 bg-[var(--skypec-surface)] border-b border-[var(--skypec-border)] flex items-center overflow-x-auto gap-3 text-xs shrink-0">
        {selectedTrack ? (
          <>
            <div className="inline-flex items-center gap-1.5 font-semibold text-[#006C99] max-w-[220px] truncate">
              <TrackKindIcon kind={selectedTrack.kind} />
              <span className="truncate">{selectedTrack.label}</span>
            </div>
            <label className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="text-[var(--skypec-ink-muted)]">Bắt đầu (s):</span>
              <BufferedNumberInput
                min={0}
                max={Math.max(0, roundTimelineSec(durationSec - 0.3))}
                step={0.5}
                testId="timeline-track-start-input"
                disabled={selectedTrack.locked}
                value={selectedTrack.startSec}
                onCommit={(val) => handleTrackNumericChange(selectedTrack.selector, 'startSec', val)}
                className="w-14 px-1.5 py-0.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums text-right disabled:opacity-50"
              />
            </label>
            <label className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="text-[var(--skypec-ink-muted)]">Thời lượng (s):</span>
              <BufferedNumberInput
                min={0.3}
                max={durationSec}
                step={0.5}
                testId="timeline-track-duration-input"
                disabled={selectedTrack.locked}
                value={selectedTrack.durationSec}
                onCommit={(val) => handleTrackNumericChange(selectedTrack.selector, 'durationSec', val)}
                className="w-14 px-1.5 py-0.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums text-right disabled:opacity-50"
              />
            </label>
            <label className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="text-[var(--skypec-ink-muted)]">Hiện dần (s):</span>
              <BufferedNumberInput
                min={0}
                max={selectedTrack.durationSec}
                step={0.1}
                disabled={selectedTrack.locked}
                value={selectedTrack.fadeInSec}
                onCommit={(val) => handleTrackNumericChange(selectedTrack.selector, 'fadeInSec', val)}
                className="w-14 px-1.5 py-0.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums text-right disabled:opacity-50"
              />
            </label>
            <label className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="text-[var(--skypec-ink-muted)]">Ẩn dần (s):</span>
              <BufferedNumberInput
                min={0}
                max={selectedTrack.durationSec}
                step={0.1}
                disabled={selectedTrack.locked}
                value={selectedTrack.fadeOutSec}
                onCommit={(val) => handleTrackNumericChange(selectedTrack.selector, 'fadeOutSec', val)}
                className="w-14 px-1.5 py-0.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] tabular-nums text-right disabled:opacity-50"
              />
            </label>
            <button
              type="button"
              disabled={selectedTrack.locked}
              onClick={() => handleTrackNumericChange(selectedTrack.selector, 'startSec', timelinePlayheadSec)}
              className="px-2 py-0.5 rounded border border-[var(--skypec-border)] hover:bg-[#E6F2F7] text-[#006C99] font-medium whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              Đặt bắt đầu tại Playhead
            </button>
            <button
              type="button"
              disabled={selectedTrack.locked}
              onClick={() =>
                handleTrackNumericChange(
                  selectedTrack.selector,
                  'durationSec',
                  Math.max(0.3, roundTimelineSec(durationSec - selectedTrack.startSec))
                )
              }
              className="px-2 py-0.5 rounded border border-[var(--skypec-border)] hover:bg-black/5 whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              Tới cuối slide
            </button>
          </>
        ) : (
          <span className="text-[var(--skypec-ink-muted)]">
            {centerTab === 'visual'
              ? 'Đang quét các đối tượng trên slide hiện tại…'
              : 'Mở tab "Trực quan" để đồng bộ và chỉnh mốc thời gian cho từng đối tượng trên slide.'}
          </span>
        )}
      </div>

      {/* Main Split Timeline (Left Track Tree + Right Ruler & Interactive Clip Bars) */}
      {!draft || tracks.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 p-4 text-center text-[var(--skypec-ink-muted)]">
          <p>
            {centerTab === 'visual'
              ? 'Slide hiện tại chưa có phần tử hiển thị nào để xếp dòng thời gian.'
              : 'Chuyển sang tab "Trực quan" để tự động nhận diện tiêu đề, hình ảnh, âm thanh, video và nút bấm lên Dòng thời gian.'}
          </p>
          <div className="flex items-center gap-2">
            {centerTab !== 'visual' && (
              <button
                type="button"
                onClick={() => setCenterTab('visual')}
                className="px-3 py-1 rounded bg-[#006C99] text-white font-semibold cursor-pointer"
              >
                Mở Trình sửa Trực quan
              </button>
            )}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('scorm-timeline-rescan'))}
              className="inline-flex items-center gap-1 px-3 py-1 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Quét lại đối tượng</span>
            </button>
          </div>
        </div>
      ) : (
        <div data-testid="timeline-scroll" className="flex-1 min-h-0 overflow-auto bg-[var(--skypec-canvas)]">
          {/* Both columns share one scroll origin. Only the labels stay pinned horizontally. */}
          <div className="flex w-max min-w-full min-h-full">
          <div className="sticky left-0 z-40 w-[144px] sm:w-[210px] lg:w-[248px] shrink-0 border-r border-[var(--skypec-border)] bg-[var(--skypec-surface)] flex flex-col">
            <div className="shrink-0 h-[28px] px-2.5 border-b border-[var(--skypec-border)] bg-[var(--skypec-canvas)] flex items-center justify-between sticky top-0 z-20 text-[11px] font-semibold text-[var(--skypec-ink-muted)]">
              {tracks.length > 5 || filter ? (
                <>
                  <input type="search" value={filter} onChange={e => setFilter(e.target.value)}
                    placeholder="Tìm đối tượng" aria-label="Tìm đối tượng"
                    className="min-w-0 flex-1 px-1 py-0.5 font-normal rounded border border-[var(--skypec-border)]" />
                  <span className="mx-1 tabular-nums">{visibleTracks.length}/{tracks.length}</span>
                </>
              ) : <span className="truncate">ĐỐI TƯỢNG ({tracks.length})</span>}
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('scorm-timeline-rescan'))}
                aria-label="Quét lại danh sách đối tượng trên slide"
                title="Quét lại đối tượng trên slide"
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>
            {visibleTracks.map((tr) => {
              const isSelected = selectedTrack?.selector === tr.selector;
              return (
                <div
                  key={tr.selector}
                  data-testid="timeline-track-row"
                  onClick={() => selectTrackRow(tr.selector)}
                  className={`shrink-0 h-[30px] px-2 border-b border-[var(--skypec-border)] flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#E6F2F7] dark:bg-[#0C3347]'
                      : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <TrackKindIcon kind={tr.kind} />
                    <span
                      className={`truncate text-[11px] font-medium ${
                        tr.hidden ? 'line-through opacity-50' : ''
                      }`}
                      title={tr.label}
                    >
                      {tr.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      aria-label={tr.hidden ? `Hiện ${tr.label}` : `Ẩn ${tr.label}`}
                      title={tr.hidden ? 'Đang ẩn — bấm để hiện' : 'Đang hiện — bấm để ẩn'}
                      onClick={(e) => {
                        e.stopPropagation();
                        updateTimelineDraft(
                          (prev) => ({
                            ...prev,
                            tracks: prev.tracks.map((x) =>
                              x.selector === tr.selector ? { ...x, hidden: !x.hidden } : x
                            ),
                          }),
                          { immediateUndo: true }
                        );
                      }}
                      className={`p-1 rounded hover:bg-black/10 cursor-pointer ${
                        tr.hidden ? 'text-[#B91C1C]' : 'text-[var(--skypec-ink-muted)]'
                      }`}
                    >
                      {tr.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      aria-label={tr.locked ? `Mở khóa ${tr.label}` : `Khóa ${tr.label}`}
                      title={tr.locked ? 'Đang khóa mốc thời gian' : 'Khóa mốc thời gian'}
                      onClick={(e) => {
                        e.stopPropagation();
                        updateTimelineDraft(
                          (prev) => ({
                            ...prev,
                            tracks: prev.tracks.map((x) =>
                              x.selector === tr.selector ? { ...x, locked: !x.locked } : x
                            ),
                          }),
                          { immediateUndo: true }
                        );
                      }}
                      className={`p-1 rounded hover:bg-black/10 cursor-pointer ${
                        tr.locked ? 'text-[#B45309]' : 'text-[var(--skypec-ink-muted)]'
                      }`}
                    >
                      {tr.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div ref={laneRef} style={{ minWidth: trackCanvasWidthPx }} className="relative grow">
              {visibleTracks.length === 0 && <p className="absolute left-3 top-10">Không tìm thấy đối tượng.</p>}
              {/* Post-duration shaded boundary (ActivePresenter style) */}
              <div
                style={{ left: `${Math.round(durationSec * timelineZoomPx)}px` }}
                className="absolute top-[28px] right-0 bottom-0 bg-black/[0.04] dark:bg-white/[0.03] pointer-events-none z-0"
              />

              {/* Time Ruler */}
              <div
                data-testid="timeline-ruler"
                onPointerDown={(ev) => {
                  const lane = laneRef.current;
                  if (!lane) return;
                  setTimelinePlaying(false);
                  const rect = lane.getBoundingClientRect();
                  const x = ev.clientX - rect.left;
                  setTimelinePlayheadSec(Math.max(0, Math.min(durationSec, x / timelineZoomPx)));
                  dragCtxRef.current = {
                    mode: 'playhead',
                    startClientX: ev.clientX,
                    origStart: 0,
                    origDur: 0,
                  };
                }}
                className="h-[28px] border-b border-[var(--skypec-border)] bg-[var(--skypec-canvas)] sticky top-0 z-20 cursor-pointer relative"
              >
                {ticks.map((sec) => {
                  const x = Math.round(sec * timelineZoomPx);
                  const isMajor = Math.abs(sec - Math.round(sec)) < 0.01;
                  return (
                    <div
                      key={sec}
                      style={{ left: `${x}px` }}
                      className="absolute top-0 bottom-0 pointer-events-none"
                    >
                      <div
                        className={`w-px ${
                          isMajor ? 'h-3 mt-[15px] bg-[var(--skypec-ink-muted)]/60' : 'h-1.5 mt-[21px] bg-[var(--skypec-border)]'
                        }`}
                      />
                      {isMajor && (
                        <span className="absolute top-0.5 left-1 text-[10px] font-mono tabular-nums text-[var(--skypec-ink-muted)] whitespace-nowrap">
                          {sec}s
                        </span>
                      )}
                    </div>
                  );
                })}
                {/* Draggable Slide End Boundary Marker (ActivePresenter-style slide end resize) */}
                <div
                  data-testid="timeline-slide-end-handle"
                  title="Kéo sang trái/phải để tăng hoặc giảm thời lượng slide"
                  onPointerDown={(ev) => {
                    ev.stopPropagation();
                    setTimelinePlaying(false);
                    dragCtxRef.current = {
                      mode: 'slide-end',
                      startClientX: ev.clientX,
                      origStart: 0,
                      origDur: durationSec,
                    };
                  }}
                  style={{ left: `${Math.round(durationSec * timelineZoomPx)}px` }}
                  className="absolute top-0 bottom-0 w-3 -ml-1.5 cursor-ew-resize z-30 group flex justify-center"
                >
                  <div className="w-0.5 h-full bg-[#006C99] group-hover:w-1 transition-all" />
                  <span className="absolute top-0.5 left-1.5 px-1 rounded bg-[#006C99] text-white text-[9px] font-mono tabular-nums whitespace-nowrap shadow-xs">
                    {durationSec}s
                  </span>
                </div>
              </div>

              {/* Track Lanes */}
              <div className="relative">
                {/* Vertical Gridlines */}
                {ticks
                  .filter((sec) => Math.abs(sec - Math.round(sec)) < 0.01)
                  .map((sec) => (
                    <div
                      key={`grid-${sec}`}
                      style={{ left: `${Math.round(sec * timelineZoomPx)}px` }}
                      className="absolute top-0 bottom-0 w-px bg-[var(--skypec-border)]/45 pointer-events-none"
                    />
                  ))}

                {visibleTracks.map((tr) => {
                  const isSelected = selectedTrack?.selector === tr.selector;
                  const leftPx = Math.round(tr.startSec * timelineZoomPx);
                  const widthPx = Math.max(16, Math.round(tr.durationSec * timelineZoomPx));
                  const fadeInPx = Math.min(widthPx / 2, Math.round(tr.fadeInSec * timelineZoomPx));
                  const fadeOutPx = Math.min(widthPx / 2, Math.round(tr.fadeOutSec * timelineZoomPx));
                  const palette = barPaletteForKind(tr.kind, isSelected);

                  return (
                    <div
                      key={`lane-${tr.selector}`}
                      onClick={() => selectTrackRow(tr.selector)}
                      className={`h-[30px] border-b border-[var(--skypec-border)] relative ${
                        isSelected ? 'bg-[#E6F2F7]/50 dark:bg-[#0C3347]/40' : ''
                      }`}
                    >
                      <div
                        data-testid="timeline-clip-bar"
                        style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          selectTrackRow(tr.selector);
                          if (tr.locked) return;
                          dragCtxRef.current = {
                            mode: 'move',
                            selector: tr.selector,
                            startClientX: ev.clientX,
                            origStart: tr.startSec,
                            origDur: tr.durationSec,
                          };
                        }}
                        title={`${tr.label} (${tr.startSec}s → ${roundTimelineSec(tr.startSec + tr.durationSec)}s)`}
                        className={`absolute top-[4px] bottom-[4px] rounded border overflow-hidden flex items-center px-2 text-[11px] font-medium shadow-xs ${palette} ${
                          tr.locked ? 'cursor-not-allowed opacity-75' : 'cursor-grab active:cursor-grabbing'
                        } ${tr.hidden ? 'opacity-40 border-dashed' : ''} ${
                          isSelected ? 'ring-1 ring-[#EECD2B]' : ''
                        }`}
                      >
                        {/* Fade-in visual triangle ramp */}
                        {fadeInPx > 2 && (
                          <svg
                            width={fadeInPx}
                            height="100%"
                            viewBox={`0 0 ${fadeInPx} 20`}
                            preserveAspectRatio="none"
                            className="absolute left-0 top-0 bottom-0 pointer-events-none opacity-35"
                          >
                            <polygon points={`0,0 ${fadeInPx},0 0,20`} fill="#000000" />
                          </svg>
                        )}
                        {/* Fade-out visual triangle ramp */}
                        {fadeOutPx > 2 && (
                          <svg
                            width={fadeOutPx}
                            height="100%"
                            viewBox={`0 0 ${fadeOutPx} 20`}
                            preserveAspectRatio="none"
                            className="absolute right-0 top-0 bottom-0 pointer-events-none opacity-35"
                          >
                            <polygon points={`0,0 ${fadeOutPx},0 ${fadeOutPx},20`} fill="#000000" />
                          </svg>
                        )}

                        {/* Left resize handle */}
                        {!tr.locked && (
                          <div
                            data-testid="timeline-handle-left"
                            onPointerDown={(ev) => {
                              ev.stopPropagation();
                              selectTrackRow(tr.selector);
                              dragCtxRef.current = {
                                mode: 'resize-left',
                                selector: tr.selector,
                                startClientX: ev.clientX,
                                origStart: tr.startSec,
                                origDur: tr.durationSec,
                              };
                            }}
                            className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 z-10"
                          />
                        )}

                        <span className="relative z-0 truncate pointer-events-none">
                          {tr.label}
                        </span>

                        {/* Right resize handle */}
                        {!tr.locked && (
                          <div
                            data-testid="timeline-handle-right"
                            onPointerDown={(ev) => {
                              ev.stopPropagation();
                              selectTrackRow(tr.selector);
                              dragCtxRef.current = {
                                mode: 'resize-right',
                                selector: tr.selector,
                                startClientX: ev.clientX,
                                origStart: tr.startSec,
                                origDur: tr.durationSec,
                              };
                            }}
                            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 z-10"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Continuous Playhead Line across Ruler + Track Lanes */}
              <div
                style={{ left: `${playheadPx}px` }}
                className="absolute top-0 bottom-0 w-0.5 bg-[#E11D48] pointer-events-none z-30"
              >
                <div className="w-2.5 h-2.5 -ml-[4px] bg-[#E11D48] rotate-45 -mt-0.5 rounded-[1px]" />
              </div>
          </div>
          </div>
        </div>
      )}
    </div>
  );
};
