import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crop,
  FlipHorizontal,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import {
  CROP_ASPECT_PRESETS,
  type CropAspectRatioId,
  type CropHandle,
  type CropRect,
  applyCropDrag,
  clampCropRect,
  createInitialCropRect,
  fitCropToAspectRatio,
  getRotatedDimensions,
  resolveCropOutputFormat,
  rotateCropRect90,
} from '../../core/media/imageCropMath.ts';
import { uploadFileSmart } from '../../shared/apiClient.ts';
import { type ActiveProjectData, useStudioStore } from '../../store/useStudioStore.ts';

export interface ImageCropModalProps {
  open: boolean;
  projectId: string;
  targetRelPath: string | null;
  onClose: () => void;
  onSaved?: (payload: ActiveProjectData, savedRelPath: string) => void;
}

const RESIZE_HANDLES: Array<{ id: Exclude<CropHandle, 'move'>; className: string; cursor: string }> = [
  { id: 'nw', className: '-top-1.5 -left-1.5', cursor: 'nwse-resize' },
  { id: 'n', className: '-top-1.5 left-1/2 -translate-x-1/2', cursor: 'ns-resize' },
  { id: 'ne', className: '-top-1.5 -right-1.5', cursor: 'nesw-resize' },
  { id: 'e', className: 'top-1/2 -right-1.5 -translate-y-1/2', cursor: 'ew-resize' },
  { id: 'se', className: '-bottom-1.5 -right-1.5', cursor: 'nwse-resize' },
  { id: 's', className: '-bottom-1.5 left-1/2 -translate-x-1/2', cursor: 'ns-resize' },
  { id: 'sw', className: '-bottom-1.5 -left-1.5', cursor: 'nesw-resize' },
  { id: 'w', className: 'top-1/2 -left-1.5 -translate-y-1/2', cursor: 'ew-resize' },
];

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  open,
  projectId,
  targetRelPath,
  onClose,
  onSaved,
}) => {
  const { setActiveProjectPayload, bumpPlayerKey, setNotice } = useStudioStore();

  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const dragSessionRef = useRef<{
    handle: CropHandle;
    startClientX: number;
    startClientY: number;
    startRect: CropRect;
  } | null>(null);

  const [stageSize, setStageSize] = useState({ width: 620, height: 420 });
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [aspectId, setAspectId] = useState<CropAspectRatioId>('free');
  const [cropRect, setCropRect] = useState<CropRect>({ x: 0, y: 0, width: 100, height: 100 });
  const [loadingImg, setLoadingImg] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeRatio = useMemo(
    () => CROP_ASPECT_PRESETS.find((p) => p.id === aspectId)?.ratio ?? null,
    [aspectId]
  );

  const rotatedDims = useMemo(() => {
    if (!naturalSize) return { width: 100, height: 100 };
    return getRotatedDimensions(naturalSize.width, naturalSize.height, rotationDeg);
  }, [naturalSize, rotationDeg]);

  const displayScale = useMemo(() => {
    if (!naturalSize) return 1;
    const availW = Math.max(180, stageSize.width - 36);
    const availH = Math.max(160, stageSize.height - 36);
    return Math.min(availW / rotatedDims.width, availH / rotatedDims.height, 3);
  }, [naturalSize, stageSize, rotatedDims]);

  const displayW = Math.max(32, Math.round(rotatedDims.width * displayScale));
  const displayH = Math.max(32, Math.round(rotatedDims.height * displayScale));

  // Observe container width/height for responsive crisp stage scaling
  useEffect(() => {
    if (!open || !stageBoxRef.current) return;
    const el = stageBoxRef.current;
    const update = () => {
      setStageSize({ width: el.clientWidth || 620, height: el.clientHeight || 420 });
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  // Escape closes the modal cleanly
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  // Load image into memory whenever modal opens or targetRelPath changes
  useEffect(() => {
    if (!open || !targetRelPath) return;
    let cancelled = false;
    setLoadingImg(true);
    setLoadError(null);
    setRotationDeg(0);
    setFlipH(false);
    setAspectId('free');
    loadedImageRef.current = null;

    const encodedPath = targetRelPath
      .replace(/^\/+/, '')
      .split('/')
      .map(encodeURIComponent)
      .join('/');
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const nw = img.naturalWidth || 1;
      const nh = img.naturalHeight || 1;
      loadedImageRef.current = img;
      setNaturalSize({ width: nw, height: nh });
      setCropRect(createInitialCropRect(nw, nh, null));
      setLoadingImg(false);
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadError(`Không tải được hình ảnh "${targetRelPath}" để cắt.`);
      setLoadingImg(false);
    };
    img.src = `/scorm-sandbox/${projectId}/${encodedPath}?cropBust=${Date.now()}`;
    return () => {
      cancelled = true;
    };
  }, [open, projectId, targetRelPath]);

  // Paint rotated/flipped source bitmap into previewCanvasRef
  useEffect(() => {
    if (!open || !naturalSize || !loadedImageRef.current || !previewCanvasRef.current) return;
    const canvas = previewCanvasRef.current;
    canvas.width = rotatedDims.width;
    canvas.height = rotatedDims.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    if (flipH) ctx.scale(-1, 1);
    ctx.drawImage(
      loadedImageRef.current,
      -naturalSize.width / 2,
      -naturalSize.height / 2,
      naturalSize.width,
      naturalSize.height
    );
    ctx.restore();
  }, [open, loadingImg, naturalSize, rotatedDims, rotationDeg, flipH]);

  // Global pointer drag listeners for crop box move & resize
  useEffect(() => {
    if (!open) return;
    const onPointerMove = (ev: PointerEvent) => {
      const sess = dragSessionRef.current;
      if (!sess) return;
      const dxNat = (ev.clientX - sess.startClientX) / displayScale;
      const dyNat = (ev.clientY - sess.startClientY) / displayScale;
      setCropRect(
        applyCropDrag(
          sess.startRect,
          dxNat,
          dyNat,
          rotatedDims.width,
          rotatedDims.height,
          sess.handle,
          activeRatio
        )
      );
    };
    const onPointerUp = () => {
      dragSessionRef.current = null;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [open, displayScale, rotatedDims, activeRatio]);

  if (!open || !targetRelPath) return null;

  const startDrag = (handle: CropHandle, ev: React.PointerEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    dragSessionRef.current = {
      handle,
      startClientX: ev.clientX,
      startClientY: ev.clientY,
      startRect: cropRect,
    };
  };

  const handleSelectAspect = (nextId: CropAspectRatioId) => {
    setAspectId(nextId);
    const ratio = CROP_ASPECT_PRESETS.find((p) => p.id === nextId)?.ratio ?? null;
    setCropRect((prev) => fitCropToAspectRatio(prev, rotatedDims.width, rotatedDims.height, ratio));
  };

  const handleRotate = (dir: 'cw' | 'ccw') => {
    const prevW = rotatedDims.width;
    const prevH = rotatedDims.height;
    setRotationDeg((d) => (((d + (dir === 'cw' ? 90 : -90)) % 360) + 360) % 360);
    setCropRect((prev) => rotateCropRect90(prev, prevW, prevH, dir));
  };

  const handleReset = () => {
    if (!naturalSize) return;
    setRotationDeg(0);
    setFlipH(false);
    setAspectId('free');
    setCropRect(createInitialCropRect(naturalSize.width, naturalSize.height, null));
  };

  const handleNumericField = (field: keyof CropRect, rawVal: string) => {
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return;
    setCropRect((prev) =>
      clampCropRect({ ...prev, [field]: num }, rotatedDims.width, rotatedDims.height)
    );
  };

  const handleSaveCrop = async () => {
    if (!previewCanvasRef.current || !naturalSize || saving) return;
    setSaving(true);
    try {
      const outW = Math.max(1, Math.round(cropRect.width));
      const outH = Math.max(1, Math.round(cropRect.height));
      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const outCtx = outCanvas.getContext('2d');
      if (!outCtx) throw new Error('Trình duyệt không khởi tạo được Canvas để cắt ảnh.');

      outCtx.drawImage(
        previewCanvasRef.current,
        cropRect.x,
        cropRect.y,
        cropRect.width,
        cropRect.height,
        0,
        0,
        outW,
        outH
      );

      const { mime, quality } = resolveCropOutputFormat(targetRelPath);
      const blob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Không xuất được dữ liệu ảnh sau khi cắt.'))),
          mime,
          quality
        );
      });

      const fileName = targetRelPath.split('/').pop() || 'cropped-image.png';
      const file = new File([blob], fileName, { type: mime });

      const data = await uploadFileSmart<{
        ok?: boolean;
        error?: string;
        payload: ActiveProjectData;
      }>(`/api/projects/${projectId}/slide-media/upload`, file, {
        mode: 'replace',
        targetRelPath,
      });

      if (!data.ok || !data.payload) {
        throw new Error(data.error || 'Không thể lưu ảnh đã cắt vào workspace.');
      }

      setActiveProjectPayload(data.payload);
      bumpPlayerKey();
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-visual-sandbox="1"]');
      frame?.contentWindow?.postMessage({ type: 'SCORM_VISUAL_MEDIA_REFRESH', rawSrc: targetRelPath }, '*');
      setNotice({
        type: 'success',
        text: `Đã cắt và lưu ảnh ${targetRelPath} (${outW}×${outH} px). Nhấn Ctrl+Z nếu muốn hoàn tác.`,
      });
      onSaved?.(data.payload, targetRelPath);
      onClose();
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const boxLeft = Math.round((cropRect.x / rotatedDims.width) * displayW);
  const boxTop = Math.round((cropRect.y / rotatedDims.height) * displayH);
  const boxW = Math.max(8, Math.round((cropRect.width / rotatedDims.width) * displayW));
  const boxH = Math.max(8, Math.round((cropRect.height / rotatedDims.height) * displayH));

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cắt hình ảnh"
        data-testid="image-crop-dialog"
        className="w-full max-w-5xl h-[84vh] max-h-[760px] bg-[var(--skypec-canvas)] text-[var(--skypec-ink)] rounded-lg border border-[var(--skypec-border)] shadow-xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3 bg-[#006C99] text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Crop className="w-4 h-4 shrink-0" />
            <h2 className="font-display font-semibold text-sm whitespace-nowrap">Cắt &amp; chỉnh khung hình ảnh</h2>
            <span className="text-xs text-white/80 truncate font-mono" title={targetRelPath}>
              · {targetRelPath}
            </span>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Đóng trình cắt ảnh"
            className="p-1.5 rounded hover:bg-white/20 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Workspace Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Interactive Crop Stage */}
          <div
            ref={stageBoxRef}
            className="flex-1 min-w-0 min-h-0 bg-[#101D26] flex items-center justify-center p-4 overflow-hidden select-none relative"
          >
            {loadingImg ? (
              <div className="text-sm text-white/80">Đang tải ảnh gốc...</div>
            ) : loadError ? (
              <div className="p-4 rounded bg-[#FEE2E2] text-[#991B1B] text-xs font-medium max-w-md text-center">
                {loadError}
              </div>
            ) : (
              <div
                className="relative overflow-hidden shadow-lg"
                style={{
                  width: displayW,
                  height: displayH,
                  backgroundImage:
                    'linear-gradient(45deg, #22303c 25%, transparent 25%), linear-gradient(-45deg, #22303c 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #22303c 75%), linear-gradient(-45deg, transparent 75%, #22303c 75%)',
                  backgroundSize: '16px 16px',
                  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                  backgroundColor: '#18242e',
                }}
              >
                <canvas
                  ref={previewCanvasRef}
                  style={{ width: displayW, height: displayH }}
                  className="block pointer-events-none"
                />

                {/* Crop Selection Overlay */}
                <div
                  data-testid="crop-selection-box"
                  onPointerDown={(e) => startDrag('move', e)}
                  style={{
                    left: boxLeft,
                    top: boxTop,
                    width: boxW,
                    height: boxH,
                    boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.58)',
                  }}
                  className="absolute border-2 border-[#EECD2B] cursor-move touch-none"
                >
                  {/* Rule-of-thirds guides */}
                  <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3">
                    {Array.from({ length: 9 }).map((_, idx) => (
                      <div key={idx} className="border border-white/25" />
                    ))}
                  </div>

                  {/* 8 Resize Handles */}
                  {RESIZE_HANDLES.map((h) => (
                    <div
                      key={h.id}
                      data-testid={`crop-handle-${h.id}`}
                      onPointerDown={(e) => startDrag(h.id, e)}
                      style={{ cursor: h.cursor }}
                      className={`absolute w-3.5 h-3.5 rounded-sm bg-[#EECD2B] border border-[#173549] shadow ${h.className}`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Controls */}
          <div className="w-full lg:w-72 shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--skypec-border)] bg-[var(--skypec-surface)] p-4 overflow-y-auto space-y-4 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-[var(--skypec-ink)]">Tỷ lệ khung cắt</div>
              <div className="grid grid-cols-3 gap-1.5">
                {CROP_ASPECT_PRESETS.map((preset) => {
                  const active = aspectId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={loadingImg || Boolean(loadError)}
                      onClick={() => handleSelectAspect(preset.id)}
                      className={`px-2.5 py-1.5 rounded font-medium border cursor-pointer transition-colors whitespace-nowrap disabled:opacity-45 ${
                        active
                          ? 'bg-[#006C99] border-[#006C99] text-white font-semibold'
                          : 'bg-[var(--skypec-canvas)] border-[var(--skypec-border)] text-[var(--skypec-ink)] hover:bg-black/5'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[var(--skypec-border)]">
              <div className="font-semibold text-[var(--skypec-ink)]">Xoay &amp; Lật ảnh</div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={loadingImg || Boolean(loadError)}
                  onClick={() => handleRotate('ccw')}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5 cursor-pointer whitespace-nowrap disabled:opacity-45"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>-90°</span>
                </button>
                <button
                  type="button"
                  disabled={loadingImg || Boolean(loadError)}
                  onClick={() => handleRotate('cw')}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5 cursor-pointer whitespace-nowrap disabled:opacity-45"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>+90°</span>
                </button>
                <button
                  type="button"
                  disabled={loadingImg || Boolean(loadError)}
                  aria-pressed={flipH}
                  onClick={() => setFlipH((f) => !f)}
                  className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border cursor-pointer whitespace-nowrap disabled:opacity-45 ${
                    flipH
                      ? 'bg-[#006C99] border-[#006C99] text-white font-semibold'
                      : 'border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5'
                  }`}
                >
                  <FlipHorizontal className="w-3.5 h-3.5" />
                  <span>Lật</span>
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[var(--skypec-border)]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--skypec-ink)]">Tọa độ &amp; Kích thước (px)</span>
                {naturalSize && (
                  <span className="font-mono text-[11px] tabular-nums text-[var(--skypec-ink-muted)]">
                    Gốc: {rotatedDims.width}×{rotatedDims.height}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="block text-[11px] text-[var(--skypec-ink-muted)]">Vị trí X</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, rotatedDims.width - 1)}
                    value={cropRect.x}
                    onChange={(e) => handleNumericField('x', e.target.value)}
                    className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[11px] text-[var(--skypec-ink-muted)]">Vị trí Y</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, rotatedDims.height - 1)}
                    value={cropRect.y}
                    onChange={(e) => handleNumericField('y', e.target.value)}
                    className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[11px] text-[var(--skypec-ink-muted)]">Chiều rộng</span>
                  <input
                    type="number"
                    min={1}
                    max={rotatedDims.width}
                    aria-label="Chiều rộng vùng cắt"
                    value={cropRect.width}
                    onChange={(e) => handleNumericField('width', e.target.value)}
                    className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[11px] text-[var(--skypec-ink-muted)]">Chiều cao</span>
                  <input
                    type="number"
                    min={1}
                    max={rotatedDims.height}
                    aria-label="Chiều cao vùng cắt"
                    value={cropRect.height}
                    onChange={(e) => handleNumericField('height', e.target.value)}
                    className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] font-mono tabular-nums"
                  />
                </label>
              </div>
              <div className="pt-1 text-[11px] text-[var(--skypec-ink-muted)] font-mono tabular-nums">
                Kích thước xuất: <strong className="text-[#006C99]">{cropRect.width} × {cropRect.height} px</strong>
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--skypec-border)] text-[11px] text-[var(--skypec-ink-muted)] leading-relaxed">
              Kéo khung màu vàng hoặc 8 góc để chọn vùng cắt. Ảnh sau khi cắt sẽ tự động cập nhật trong slide và hỗ trợ Hoàn tác bằng <strong>Ctrl+Z</strong>.
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--skypec-border)] bg-[var(--skypec-canvas)] flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
          <button
            type="button"
            disabled={loadingImg || Boolean(loadError) || saving}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--skypec-border)] hover:bg-black/5 font-medium cursor-pointer disabled:opacity-45"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Đặt lại ban đầu</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-3.5 py-1.5 rounded border border-[var(--skypec-border)] hover:bg-black/5 font-medium cursor-pointer disabled:opacity-45"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={loadingImg || Boolean(loadError) || saving}
              data-testid="crop-apply-btn"
              onClick={() => void handleSaveCrop()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Đang cắt & lưu...' : 'Áp dụng & Lưu ảnh'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
