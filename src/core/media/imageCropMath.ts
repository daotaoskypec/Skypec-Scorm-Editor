export type CropAspectRatioId = 'free' | '1:1' | '16:9' | '4:3' | '3:2' | '9:16';

export type CropHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CROP_ASPECT_PRESETS: Array<{
  id: CropAspectRatioId;
  label: string;
  ratio: number | null;
}> = [
  { id: 'free', label: 'Tự do', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
];

const RASTER_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);

export function isCroppableRasterImagePath(relPath: string | null | undefined): boolean {
  if (!relPath) return false;
  const clean = relPath.split('?')[0].split('#')[0].trim();
  if (!clean || /^(https?:|data:|blob:)/i.test(clean)) return false;
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return false;
  const ext = clean.slice(dot).toLowerCase();
  return RASTER_EXTS.has(ext);
}

export function resolveCropOutputFormat(relPath: string): {
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  quality?: number;
} {
  const clean = relPath.split('?')[0].split('#')[0].trim().toLowerCase();
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) {
    return { mime: 'image/jpeg', quality: 0.92 };
  }
  if (clean.endsWith('.webp')) {
    return { mime: 'image/webp', quality: 0.92 };
  }
  return { mime: 'image/png' };
}

export function resolveWorkspaceImagePath(
  rawSrc: string | null | undefined,
  htmlFilePath?: string | null,
  projectId?: string | null
): string | null {
  if (!rawSrc) return null;
  let cleaned = rawSrc.split('?')[0].split('#')[0].trim();
  if (!cleaned || /^(https?:|data:|blob:)/i.test(cleaned)) return null;

  if (projectId) {
    const prefix = `/scorm-sandbox/${projectId}/`;
    if (cleaned.startsWith(prefix)) {
      cleaned = cleaned.slice(prefix.length);
    }
  } else {
    const m = cleaned.match(/^\/scorm-sandbox\/[^/]+\/(.+)$/);
    if (m) cleaned = m[1];
  }

  cleaned = cleaned.replace(/\\/g, '/');

  const isRootAnchored = cleaned.startsWith('/');
  const baseDir =
    !isRootAnchored && htmlFilePath
      ? htmlFilePath.replace(/\\/g, '/').split('/').slice(0, -1)
      : [];

  const parts = [...baseDir, ...cleaned.replace(/^\/+/, '').split('/')];
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(part);
  }
  if (stack.length === 0) return null;
  try {
    return decodeURIComponent(stack.join('/'));
  } catch {
    return stack.join('/');
  }
}

export function getRotatedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotationDeg: number
): { width: number; height: number } {
  const norm = ((rotationDeg % 360) + 360) % 360;
  if (norm === 90 || norm === 270) {
    return { width: naturalHeight, height: naturalWidth };
  }
  return { width: naturalWidth, height: naturalHeight };
}

export function createInitialCropRect(
  boundsWidth: number,
  boundsHeight: number,
  aspectRatio: number | null
): CropRect {
  const bw = Math.max(1, Math.round(boundsWidth));
  const bh = Math.max(1, Math.round(boundsHeight));
  if (!aspectRatio || aspectRatio <= 0) {
    return { x: 0, y: 0, width: bw, height: bh };
  }
  return fitCropToAspectRatio({ x: 0, y: 0, width: bw, height: bh }, bw, bh, aspectRatio);
}

export function fitCropToAspectRatio(
  current: CropRect,
  boundsWidth: number,
  boundsHeight: number,
  aspectRatio: number | null
): CropRect {
  const bw = Math.max(1, Math.round(boundsWidth));
  const bh = Math.max(1, Math.round(boundsHeight));
  if (!aspectRatio || aspectRatio <= 0) {
    return clampCropRect(current, bw, bh);
  }

  const cx = current.x + current.width / 2;
  const cy = current.y + current.height / 2;

  let w = current.width;
  let h = w / aspectRatio;
  if (h > current.height) {
    h = current.height;
    w = h * aspectRatio;
  }

  if (w > bw) {
    w = bw;
    h = w / aspectRatio;
  }
  if (h > bh) {
    h = bh;
    w = h * aspectRatio;
  }

  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  const x = Math.max(0, Math.min(bw - w, Math.round(cx - w / 2)));
  const y = Math.max(0, Math.min(bh - h, Math.round(cy - h / 2)));

  return { x, y, width: w, height: h };
}

export function clampCropRect(rect: CropRect, boundsWidth: number, boundsHeight: number, minSize = 16): CropRect {
  const bw = Math.max(1, Math.round(boundsWidth));
  const bh = Math.max(1, Math.round(boundsHeight));
  const effMinW = Math.min(minSize, bw);
  const effMinH = Math.min(minSize, bh);

  const width = Math.max(effMinW, Math.min(bw, Math.round(rect.width)));
  const height = Math.max(effMinH, Math.min(bh, Math.round(rect.height)));
  const x = Math.max(0, Math.min(bw - width, Math.round(rect.x)));
  const y = Math.max(0, Math.min(bh - height, Math.round(rect.y)));
  return { x, y, width, height };
}

export function applyCropDrag(
  startRect: CropRect,
  dx: number,
  dy: number,
  boundsWidth: number,
  boundsHeight: number,
  handle: CropHandle,
  aspectRatio: number | null,
  minSize = 16
): CropRect {
  const bw = Math.max(1, Math.round(boundsWidth));
  const bh = Math.max(1, Math.round(boundsHeight));
  const effMin = Math.min(minSize, bw, bh);

  if (handle === 'move') {
    const x = Math.max(0, Math.min(bw - startRect.width, Math.round(startRect.x + dx)));
    const y = Math.max(0, Math.min(bh - startRect.height, Math.round(startRect.y + dy)));
    return { x, y, width: startRect.width, height: startRect.height };
  }

  let left = startRect.x;
  let top = startRect.y;
  let right = startRect.x + startRect.width;
  let bottom = startRect.y + startRect.height;

  const moveLeft = handle.includes('w');
  const moveRight = handle.includes('e');
  const moveTop = handle.includes('n');
  const moveBottom = handle.includes('s');

  if (moveLeft) left = Math.max(0, Math.min(right - effMin, startRect.x + dx));
  if (moveRight) right = Math.min(bw, Math.max(left + effMin, startRect.x + startRect.width + dx));
  if (moveTop) top = Math.max(0, Math.min(bottom - effMin, startRect.y + dy));
  if (moveBottom) bottom = Math.min(bh, Math.max(top + effMin, startRect.y + startRect.height + dy));

  let width = right - left;
  let height = bottom - top;

  if (aspectRatio && aspectRatio > 0) {
    const minW = Math.max(effMin, Math.round(effMin * aspectRatio));
    const minH = Math.max(effMin, Math.round(minW / aspectRatio));

    if (moveLeft || moveRight) {
      height = width / aspectRatio;
      if (moveTop) {
        top = bottom - height;
        if (top < 0) {
          top = 0;
          height = bottom;
          width = height * aspectRatio;
          if (moveLeft) left = right - width;
        }
      } else if (moveBottom) {
        bottom = top + height;
        if (bottom > bh) {
          bottom = bh;
          height = bottom - top;
          width = height * aspectRatio;
          if (moveLeft) left = right - width;
        }
      } else {
        // Pure horizontal handle (e/w): keep vertical center clamped
        const cy = (startRect.y + startRect.y + startRect.height) / 2;
        top = cy - height / 2;
        if (top < 0) top = 0;
        if (top + height > bh) {
          if (height > bh) {
            top = 0;
            height = bh;
            width = height * aspectRatio;
            if (moveLeft) left = right - width;
          } else {
            top = bh - height;
          }
        }
      }
    } else if (moveTop || moveBottom) {
      width = height * aspectRatio;
      const cx = (startRect.x + startRect.x + startRect.width) / 2;
      left = cx - width / 2;
      if (left < 0) left = 0;
      if (left + width > bw) {
        if (width > bw) {
          left = 0;
          width = bw;
          height = width / aspectRatio;
          if (moveTop) top = bottom - height;
        } else {
          left = bw - width;
        }
      }
    }

    if (width < minW || height < minH) {
      width = Math.min(bw, minW);
      height = Math.min(bh, width / aspectRatio);
      if (moveLeft) left = Math.max(0, right - width);
      if (moveTop) top = Math.max(0, bottom - height);
    }
  }

  return {
    x: Math.max(0, Math.min(bw - Math.max(1, Math.round(width)), Math.round(left))),
    y: Math.max(0, Math.min(bh - Math.max(1, Math.round(height)), Math.round(top))),
    width: Math.max(1, Math.min(bw, Math.round(width))),
    height: Math.max(1, Math.min(bh, Math.round(height))),
  };
}

export function rotateCropRect90(
  rect: CropRect,
  prevWidth: number,
  prevHeight: number,
  direction: 'cw' | 'ccw'
): CropRect {
  if (direction === 'cw') {
    return clampCropRect(
      {
        x: prevHeight - (rect.y + rect.height),
        y: rect.x,
        width: rect.height,
        height: rect.width,
      },
      prevHeight,
      prevWidth
    );
  }
  return clampCropRect(
    {
      x: rect.y,
      y: prevWidth - (rect.x + rect.width),
      width: rect.height,
      height: rect.width,
    },
    prevHeight,
    prevWidth
  );
}
