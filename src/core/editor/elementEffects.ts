export const STUDIO_EFFECTS_STYLE_ID = '__scorm_studio_effects_css';
export const STUDIO_EFFECT_HOVER_ATTR = 'data-studio-fx-hover';

export type StudioMotionEffectId =
  | 'none'
  // Entrance
  | 'fadeIn'
  | 'slideUp'
  | 'slideDown'
  | 'slideLeft'
  | 'slideRight'
  | 'zoomIn'
  | 'bounceIn'
  | 'flipInX'
  | 'flipInY'
  | 'rotateIn'
  | 'blurIn'
  | 'wipeRight'
  // Emphasis
  | 'pulse'
  | 'float'
  | 'shake'
  | 'spinSlow'
  | 'glowPulse'
  | 'heartbeat'
  | 'swing'
  | 'rubberBand'
  | 'tada'
  | 'breathe'
  // Exit
  | 'fadeOut'
  | 'slideOutUp'
  | 'slideOutDown'
  | 'zoomOut';

export type StudioHoverEffectId =
  | 'none'
  | 'lift'
  | 'grow'
  | 'glow'
  | 'tilt'
  | 'press'
  | 'shineBorder'
  | 'brighten';

export interface MotionEffectMeta {
  id: StudioMotionEffectId;
  label: string;
  category: 'none' | 'entrance' | 'emphasis' | 'exit';
  keyframe: string;
  defaultDurationSec: number;
  defaultLoop: boolean;
  timing: string;
}

export const STUDIO_MOTION_EFFECTS: MotionEffectMeta[] = [
  {
    id: 'none',
    label: 'Không hiệu ứng',
    category: 'none',
    keyframe: '',
    defaultDurationSec: 0.7,
    defaultLoop: false,
    timing: 'ease-out',
  },
  // --- Xuất hiện (Entrance) ---
  {
    id: 'fadeIn',
    label: 'Hiện mờ dần (Fade In)',
    category: 'entrance',
    keyframe: 'studioFxFadeIn',
    defaultDurationSec: 0.7,
    defaultLoop: false,
    timing: 'ease-out',
  },
  {
    id: 'slideUp',
    label: 'Trượt từ dưới lên (Slide Up)',
    category: 'entrance',
    keyframe: 'studioFxSlideUp',
    defaultDurationSec: 0.7,
    defaultLoop: false,
    timing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  {
    id: 'slideDown',
    label: 'Trượt từ trên xuống (Slide Down)',
    category: 'entrance',
    keyframe: 'studioFxSlideDown',
    defaultDurationSec: 0.7,
    defaultLoop: false,
    timing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  {
    id: 'slideLeft',
    label: 'Trượt từ phải sang trái',
    category: 'entrance',
    keyframe: 'studioFxSlideLeft',
    defaultDurationSec: 0.7,
    defaultLoop: false,
    timing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  {
    id: 'slideRight',
    label: 'Trượt từ trái sang phải',
    category: 'entrance',
    keyframe: 'studioFxSlideRight',
    defaultDurationSec: 0.7,
    defaultLoop: false,
    timing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  {
    id: 'zoomIn',
    label: 'Phóng to xuất hiện (Zoom In)',
    category: 'entrance',
    keyframe: 'studioFxZoomIn',
    defaultDurationSec: 0.6,
    defaultLoop: false,
    timing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  {
    id: 'bounceIn',
    label: 'Nảy bật xuất hiện (Bounce In)',
    category: 'entrance',
    keyframe: 'studioFxBounceIn',
    defaultDurationSec: 0.85,
    defaultLoop: false,
    timing: 'ease-out',
  },
  {
    id: 'flipInX',
    label: 'Lật ngang 3D (Flip X)',
    category: 'entrance',
    keyframe: 'studioFxFlipInX',
    defaultDurationSec: 0.75,
    defaultLoop: false,
    timing: 'ease-out',
  },
  {
    id: 'flipInY',
    label: 'Lật dọc 3D (Flip Y)',
    category: 'entrance',
    keyframe: 'studioFxFlipInY',
    defaultDurationSec: 0.75,
    defaultLoop: false,
    timing: 'ease-out',
  },
  {
    id: 'rotateIn',
    label: 'Xoay xuất hiện (Rotate In)',
    category: 'entrance',
    keyframe: 'studioFxRotateIn',
    defaultDurationSec: 0.75,
    defaultLoop: false,
    timing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  {
    id: 'blurIn',
    label: 'Rõ nét dần từ mờ (Blur In)',
    category: 'entrance',
    keyframe: 'studioFxBlurIn',
    defaultDurationSec: 0.8,
    defaultLoop: false,
    timing: 'ease-out',
  },
  {
    id: 'wipeRight',
    label: 'Quét mở từ trái sang (Wipe)',
    category: 'entrance',
    keyframe: 'studioFxWipeRight',
    defaultDurationSec: 0.8,
    defaultLoop: false,
    timing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  // --- Nhấn mạnh (Emphasis) ---
  {
    id: 'pulse',
    label: 'Nhịp đập nhấn mạnh (Pulse)',
    category: 'emphasis',
    keyframe: 'studioFxPulse',
    defaultDurationSec: 1.4,
    defaultLoop: true,
    timing: 'ease-in-out',
  },
  {
    id: 'float',
    label: 'Lơ lửng bồng bềnh (Float)',
    category: 'emphasis',
    keyframe: 'studioFxFloat',
    defaultDurationSec: 2.4,
    defaultLoop: true,
    timing: 'ease-in-out',
  },
  {
    id: 'shake',
    label: 'Rung lắc thu hút (Shake)',
    category: 'emphasis',
    keyframe: 'studioFxShake',
    defaultDurationSec: 0.9,
    defaultLoop: false,
    timing: 'ease-in-out',
  },
  {
    id: 'spinSlow',
    label: 'Xoay vòng liên tục (Spin)',
    category: 'emphasis',
    keyframe: 'studioFxSpinSlow',
    defaultDurationSec: 4.0,
    defaultLoop: true,
    timing: 'linear',
  },
  {
    id: 'glowPulse',
    label: 'Tỏa sáng nhịp nhàng (Glow)',
    category: 'emphasis',
    keyframe: 'studioFxGlowPulse',
    defaultDurationSec: 1.8,
    defaultLoop: true,
    timing: 'ease-in-out',
  },
  {
    id: 'heartbeat',
    label: 'Nhịp tim nổi bật (Heartbeat)',
    category: 'emphasis',
    keyframe: 'studioFxHeartbeat',
    defaultDurationSec: 1.5,
    defaultLoop: true,
    timing: 'ease-in-out',
  },
  {
    id: 'swing',
    label: 'Đung đưa con lắc (Swing)',
    category: 'emphasis',
    keyframe: 'studioFxSwing',
    defaultDurationSec: 1.3,
    defaultLoop: false,
    timing: 'ease-in-out',
  },
  {
    id: 'rubberBand',
    label: 'Co giãn đàn hồi (Rubber Band)',
    category: 'emphasis',
    keyframe: 'studioFxRubberBand',
    defaultDurationSec: 1.0,
    defaultLoop: false,
    timing: 'ease-in-out',
  },
  {
    id: 'tada',
    label: 'Rung phóng thu hút (Tada)',
    category: 'emphasis',
    keyframe: 'studioFxTada',
    defaultDurationSec: 1.0,
    defaultLoop: false,
    timing: 'ease-in-out',
  },
  {
    id: 'breathe',
    label: 'Thở nhẹ dịu mắt (Breathe)',
    category: 'emphasis',
    keyframe: 'studioFxBreathe',
    defaultDurationSec: 2.8,
    defaultLoop: true,
    timing: 'ease-in-out',
  },
  // --- Thoát / Biến mất (Exit) ---
  {
    id: 'fadeOut',
    label: 'Mờ dần biến mất (Fade Out)',
    category: 'exit',
    keyframe: 'studioFxFadeOut',
    defaultDurationSec: 0.7,
    defaultLoop: false,
    timing: 'ease-in',
  },
  {
    id: 'slideOutUp',
    label: 'Trượt thoát lên trên',
    category: 'exit',
    keyframe: 'studioFxSlideOutUp',
    defaultDurationSec: 0.7,
    defaultLoop: false,
    timing: 'ease-in',
  },
  {
    id: 'slideOutDown',
    label: 'Trượt thoát xuống dưới',
    category: 'exit',
    keyframe: 'studioFxSlideOutDown',
    defaultDurationSec: 0.7,
    defaultLoop: false,
    timing: 'ease-in',
  },
  {
    id: 'zoomOut',
    label: 'Thu nhỏ biến mất (Zoom Out)',
    category: 'exit',
    keyframe: 'studioFxZoomOut',
    defaultDurationSec: 0.65,
    defaultLoop: false,
    timing: 'ease-in',
  },
];

export const STUDIO_HOVER_EFFECTS: Array<{ id: StudioHoverEffectId; label: string }> = [
  { id: 'none', label: 'Không hiệu ứng di chuột' },
  { id: 'lift', label: 'Nâng nổi lên + Bóng đổ' },
  { id: 'grow', label: 'Phóng to nhẹ (1.06×)' },
  { id: 'glow', label: 'Phát sáng viền xanh' },
  { id: 'tilt', label: 'Nghiêng nhẹ tạo điểm nhấn' },
  { id: 'press', label: 'Nhún nhẹ xuống (Press)' },
  { id: 'shineBorder', label: 'Viền vàng nổi bật + Phóng nhẹ' },
  { id: 'brighten', label: 'Tăng sáng + Bóng nổi' },
];

export interface ElementEffectConfig {
  preset: StudioMotionEffectId;
  loop: boolean;
  durationSec: number;
  delaySec: number;
  hover: StudioHoverEffectId;
  rotateDeg: number;
  scalePct: number;
  blurPx: number;
  brightnessPct: number;
  contrastPct: number;
  saturatePct: number;
  grayscalePct: number;
  sepiaPct: number;
}

export const DEFAULT_ELEMENT_EFFECT_CONFIG: ElementEffectConfig = {
  preset: 'none',
  loop: false,
  durationSec: 0.7,
  delaySec: 0,
  hover: 'none',
  rotateDeg: 0,
  scalePct: 100,
  blurPx: 0,
  brightnessPct: 100,
  contrastPct: 100,
  saturatePct: 100,
  grayscalePct: 0,
  sepiaPct: 0,
};

export function clampEffectNumber(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

export function buildEffectsCssText(): string {
  return [
    // Entrance
    '@keyframes studioFxFadeIn { from { opacity: 0; } to { opacity: 1; } }',
    '@keyframes studioFxSlideUp { from { opacity: 0; transform: translate3d(0, 28px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }',
    '@keyframes studioFxSlideDown { from { opacity: 0; transform: translate3d(0, -28px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }',
    '@keyframes studioFxSlideLeft { from { opacity: 0; transform: translate3d(32px, 0, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }',
    '@keyframes studioFxSlideRight { from { opacity: 0; transform: translate3d(-32px, 0, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }',
    '@keyframes studioFxZoomIn { from { opacity: 0; transform: scale(0.76); } to { opacity: 1; transform: scale(1); } }',
    '@keyframes studioFxBounceIn { 0% { opacity: 0; transform: scale(0.65); } 60% { opacity: 1; transform: scale(1.06); } 80% { transform: scale(0.96); } 100% { opacity: 1; transform: scale(1); } }',
    '@keyframes studioFxFlipInX { from { opacity: 0; transform: perspective(600px) rotateX(65deg); } to { opacity: 1; transform: perspective(600px) rotateX(0deg); } }',
    '@keyframes studioFxFlipInY { from { opacity: 0; transform: perspective(600px) rotateY(65deg); } to { opacity: 1; transform: perspective(600px) rotateY(0deg); } }',
    '@keyframes studioFxRotateIn { from { opacity: 0; transform: rotate(-18deg) scale(0.88); } to { opacity: 1; transform: rotate(0deg) scale(1); } }',
    '@keyframes studioFxBlurIn { from { opacity: 0; filter: blur(10px); } to { opacity: 1; filter: blur(0px); } }',
    '@keyframes studioFxWipeRight { from { opacity: 0; clip-path: inset(0 100% 0 0); } to { opacity: 1; clip-path: inset(0 0 0 0); } }',
    // Emphasis
    '@keyframes studioFxPulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.05); } }',
    '@keyframes studioFxFloat { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-9px); } }',
    '@keyframes studioFxShake { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-6px); } 40% { transform: translateX(6px); } 60% { transform: translateX(-4px); } 80% { transform: translateX(4px); } }',
    '@keyframes studioFxSpinSlow { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
    '@keyframes studioFxGlowPulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(0, 108, 153, 0.25); } 50% { box-shadow: 0 0 18px 4px rgba(0, 108, 153, 0.55); } }',
    '@keyframes studioFxHeartbeat { 0%, 100% { transform: scale(1); } 14% { transform: scale(1.1); } 28% { transform: scale(1); } 42% { transform: scale(1.08); } 70% { transform: scale(1); } }',
    '@keyframes studioFxSwing { 0%, 100% { transform: rotate(0deg); } 20% { transform: rotate(8deg); } 40% { transform: rotate(-6deg); } 60% { transform: rotate(4deg); } 80% { transform: rotate(-2deg); } }',
    '@keyframes studioFxRubberBand { 0%, 100% { transform: scale3d(1, 1, 1); } 30% { transform: scale3d(1.16, 0.86, 1); } 45% { transform: scale3d(0.9, 1.1, 1); } 65% { transform: scale3d(1.05, 0.96, 1); } }',
    '@keyframes studioFxTada { 0%, 100% { transform: scale(1) rotate(0deg); } 15%, 25% { transform: scale(0.94) rotate(-3deg); } 35%, 55%, 75% { transform: scale(1.07) rotate(3deg); } 45%, 65% { transform: scale(1.07) rotate(-3deg); } }',
    '@keyframes studioFxBreathe { 0%, 100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.03); opacity: 0.88; } }',
    // Exit
    '@keyframes studioFxFadeOut { from { opacity: 1; } to { opacity: 0; } }',
    '@keyframes studioFxSlideOutUp { from { opacity: 1; transform: translate3d(0, 0, 0); } to { opacity: 0; transform: translate3d(0, -28px, 0); } }',
    '@keyframes studioFxSlideOutDown { from { opacity: 1; transform: translate3d(0, 0, 0); } to { opacity: 0; transform: translate3d(0, 28px, 0); } }',
    '@keyframes studioFxZoomOut { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(0.76); } }',
    // Hover attributes
    `[${STUDIO_EFFECT_HOVER_ATTR}] { transition: transform 0.26s ease, box-shadow 0.26s ease, filter 0.26s ease; }`,
    `[${STUDIO_EFFECT_HOVER_ATTR}="lift"]:hover { transform: translateY(-6px) !important; box-shadow: 0 12px 24px rgba(15, 35, 52, 0.22) !important; }`,
    `[${STUDIO_EFFECT_HOVER_ATTR}="grow"]:hover { transform: scale(1.06) !important; }`,
    `[${STUDIO_EFFECT_HOVER_ATTR}="glow"]:hover { box-shadow: 0 0 0 3px rgba(0, 108, 153, 0.42), 0 8px 20px rgba(0, 108, 153, 0.25) !important; }`,
    `[${STUDIO_EFFECT_HOVER_ATTR}="tilt"]:hover { transform: rotate(-2.5deg) scale(1.03) !important; }`,
    `[${STUDIO_EFFECT_HOVER_ATTR}="press"]:hover { transform: translateY(2px) scale(0.97) !important; }`,
    `[${STUDIO_EFFECT_HOVER_ATTR}="shineBorder"]:hover { transform: scale(1.03) !important; box-shadow: 0 0 0 3px rgba(238, 205, 43, 0.72), 0 8px 18px rgba(15, 35, 52, 0.18) !important; }`,
    `[${STUDIO_EFFECT_HOVER_ATTR}="brighten"]:hover { filter: brightness(1.12) saturate(1.12) !important; box-shadow: 0 8px 18px rgba(0, 0, 0, 0.14) !important; }`,
  ].join('\n');
}

export function buildEffectPatchFromConfig(cfg: ElementEffectConfig): {
  styles: Record<string, string>;
  attributes: Record<string, string>;
} {
  const meta = STUDIO_MOTION_EFFECTS.find((m) => m.id === cfg.preset) ?? STUDIO_MOTION_EFFECTS[0];
  const duration = Number(clampEffectNumber(cfg.durationSec, 0.2, 6, meta.defaultDurationSec).toFixed(2));
  const delay = Number(clampEffectNumber(cfg.delaySec, 0, 5, 0).toFixed(2));
  const rotate = Math.round(clampEffectNumber(cfg.rotateDeg, -180, 180, 0));
  const scale = Math.round(clampEffectNumber(cfg.scalePct, 50, 200, 100));
  const blur = Number(clampEffectNumber(cfg.blurPx, 0, 12, 0).toFixed(1));
  const brightness = Math.round(clampEffectNumber(cfg.brightnessPct, 50, 150, 100));
  const contrast = Math.round(clampEffectNumber(cfg.contrastPct, 50, 200, 100));
  const saturate = Math.round(clampEffectNumber(cfg.saturatePct, 0, 200, 100));
  const grayscale = Math.round(clampEffectNumber(cfg.grayscalePct, 0, 100, 0));
  const sepia = Math.round(clampEffectNumber(cfg.sepiaPct, 0, 100, 0));

  const animation =
    meta.id === 'none'
      ? 'none'
      : `${meta.keyframe} ${duration}s ${meta.timing} ${delay}s ${cfg.loop ? 'infinite' : '1'} normal ${
          cfg.loop ? 'none' : 'both'
        }`;

  const tfParts: string[] = [];
  if (rotate !== 0) tfParts.push(`rotate(${rotate}deg)`);
  if (scale !== 100) tfParts.push(`scale(${Number((scale / 100).toFixed(2))})`);
  const transform = tfParts.length > 0 ? tfParts.join(' ') : 'none';

  const filterParts: string[] = [];
  if (blur > 0) filterParts.push(`blur(${blur}px)`);
  if (brightness !== 100) filterParts.push(`brightness(${brightness}%)`);
  if (contrast !== 100) filterParts.push(`contrast(${contrast}%)`);
  if (saturate !== 100) filterParts.push(`saturate(${saturate}%)`);
  if (grayscale > 0) filterParts.push(`grayscale(${grayscale}%)`);
  if (sepia > 0) filterParts.push(`sepia(${sepia}%)`);
  const filter = filterParts.length > 0 ? filterParts.join(' ') : 'none';

  const hoverVal = STUDIO_HOVER_EFFECTS.some((h) => h.id === cfg.hover) ? cfg.hover : 'none';

  return {
    styles: {
      animation,
      transform,
      filter,
    },
    attributes: {
      [STUDIO_EFFECT_HOVER_ATTR]: hoverVal === 'none' ? '' : hoverVal,
    },
  };
}

export function parseEffectConfigFromElement(
  styles?: {
    animation?: string;
    transform?: string;
    filter?: string;
  },
  attributes?: Record<string, string>
): ElementEffectConfig {
  const out: ElementEffectConfig = { ...DEFAULT_ELEMENT_EFFECT_CONFIG };

  const anim = (styles?.animation || '').trim();
  if (anim && !/^none\b/i.test(anim)) {
    const matched = STUDIO_MOTION_EFFECTS.find((m) => m.keyframe && anim.includes(m.keyframe));
    if (matched) {
      out.preset = matched.id;
      out.durationSec = matched.defaultDurationSec;
      out.loop = /\binfinite\b/i.test(anim);
      const timeTokens = anim.match(/\b\d+(?:\.\d+)?s\b/g);
      if (timeTokens && timeTokens[0]) {
        out.durationSec = clampEffectNumber(parseFloat(timeTokens[0]), 0.2, 6, matched.defaultDurationSec);
      }
      if (timeTokens && timeTokens[1]) {
        out.delaySec = clampEffectNumber(parseFloat(timeTokens[1]), 0, 5, 0);
      }
    }
  }

  const tf = (styles?.transform || '').trim();
  if (tf && tf !== 'none') {
    const rotMatch = tf.match(/rotate\((-?\d+(?:\.\d+)?)deg\)/i);
    if (rotMatch) {
      out.rotateDeg = Math.round(clampEffectNumber(parseFloat(rotMatch[1]), -180, 180, 0));
    }
    const scaleMatch = tf.match(/scale\((-?\d+(?:\.\d+)?)\)/i);
    if (scaleMatch) {
      const sc = parseFloat(scaleMatch[1]);
      out.scalePct = Math.round(clampEffectNumber(sc * 100, 50, 200, 100));
    }
    if (!rotMatch && !scaleMatch) {
      const matMatch = tf.match(/^matrix\(\s*([^,]+)\s*,\s*([^,]+)\s*,/);
      if (matMatch) {
        const a = parseFloat(matMatch[1]);
        const b = parseFloat(matMatch[2]);
        if (Number.isFinite(a) && Number.isFinite(b)) {
          const deg = Math.round((Math.atan2(b, a) * 180) / Math.PI);
          if (Math.abs(deg) <= 180) out.rotateDeg = deg;
          const sc = Math.hypot(a, b);
          if (Number.isFinite(sc) && sc > 0) {
            out.scalePct = Math.round(clampEffectNumber(sc * 100, 50, 200, 100));
          }
        }
      }
    }
  }

  const flt = (styles?.filter || '').trim();
  if (flt && flt !== 'none') {
    const blurMatch = flt.match(/blur\((\d+(?:\.\d+)?)px\)/i);
    if (blurMatch) {
      out.blurPx = clampEffectNumber(parseFloat(blurMatch[1]), 0, 12, 0);
    }
    const parsePctFilter = (fnName: string, min: number, max: number, fallback: number): number | null => {
      const m = flt.match(new RegExp(`${fnName}\\((\\d+(?:\\.\\d+)?)(%?)\\)`, 'i'));
      if (!m) return null;
      const raw = parseFloat(m[1]);
      const pct = m[2] === '%' ? raw : raw * 100;
      return Math.round(clampEffectNumber(pct, min, max, fallback));
    };
    const br = parsePctFilter('brightness', 50, 150, 100);
    if (br !== null) out.brightnessPct = br;
    const ct = parsePctFilter('contrast', 50, 200, 100);
    if (ct !== null) out.contrastPct = ct;
    const sat = parsePctFilter('saturate', 0, 200, 100);
    if (sat !== null) out.saturatePct = sat;
    const gs = parsePctFilter('grayscale', 0, 100, 0);
    if (gs !== null) out.grayscalePct = gs;
    const sp = parsePctFilter('sepia', 0, 100, 0);
    if (sp !== null) out.sepiaPct = sp;
  }

  const hoverRaw = (attributes?.[STUDIO_EFFECT_HOVER_ATTR] || '').trim() as StudioHoverEffectId;
  if (hoverRaw && STUDIO_HOVER_EFFECTS.some((h) => h.id === hoverRaw)) {
    out.hover = hoverRaw;
  }

  return out;
}

export function htmlUsesStudioEffects(html: string): boolean {
  return /studioFx(?:[A-Z][A-Za-z0-9]*)|data-studio-fx-hover/.test(html);
}

export function injectEffectsStyleIntoHtml(html: string, force = false): string {
  if (!force && !htmlUsesStudioEffects(html)) {
    return html;
  }
  const styleBlock = `<style id="${STUDIO_EFFECTS_STYLE_ID}">\n${buildEffectsCssText()}\n</style>`;
  const existingRe = new RegExp(
    `<style\\b[^>]*id=["']${STUDIO_EFFECTS_STYLE_ID}["'][^>]*>[\\s\\S]*?<\\/style>`,
    'i'
  );
  if (existingRe.test(html)) {
    return html.replace(existingRe, styleBlock);
  }
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `  ${styleBlock}\n</head>`);
  }
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `  ${styleBlock}\n</body>`);
  }
  return `${styleBlock}\n${html}`;
}
