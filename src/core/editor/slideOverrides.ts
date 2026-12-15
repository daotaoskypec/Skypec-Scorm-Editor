import type {
  ButtonActionConfig,
  ButtonActionType,
  SlideTimelineConfig,
  TimelineTrackItem,
} from '../../shared/types.ts';
import { parseImsManifest } from '../manifest/manifestParser.ts';
import { buildEffectsCssText, STUDIO_EFFECTS_STYLE_ID } from './elementEffects.ts';
import {
  buildTimelinePlayerRuntimeJs,
  clampTimelineTrack,
  normalizeSlideTimelineConfig,
} from './timelineEngine.ts';

const VALID_BUTTON_ACTIONS = new Set<ButtonActionType>([
  'none',
  'popup',
  'next_slide',
  'prev_slide',
  'open_url',
  'scorm_complete',
]);

export function sanitizeButtonUrl(rawUrl: string | undefined): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/html')
  ) {
    return '';
  }
  return trimmed;
}

export function sanitizeButtonAction(raw: unknown): ButtonActionConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === 'string' && VALID_BUTTON_ACTIONS.has(obj.type as ButtonActionType)
    ? (obj.type as ButtonActionType)
    : 'none';
  const out: ButtonActionConfig = { type };
  if (typeof obj.popupTitle === 'string' && obj.popupTitle.trim()) {
    out.popupTitle = obj.popupTitle.trim();
  }
  if (typeof obj.popupMessage === 'string' && obj.popupMessage.trim()) {
    out.popupMessage = obj.popupMessage.trim();
  }
  if (typeof obj.url === 'string') {
    const safeUrl = sanitizeButtonUrl(obj.url);
    if (safeUrl) out.url = safeUrl;
  }
  if (typeof obj.openInNewTab === 'boolean') {
    out.openInNewTab = obj.openInNewTab;
  }
  if (obj.completionStatus === 'completed' || obj.completionStatus === 'passed') {
    out.completionStatus = obj.completionStatus;
  }
  if (typeof obj.scoreRaw === 'string' && obj.scoreRaw.trim() !== '') {
    out.scoreRaw = obj.scoreRaw.trim();
  }
  return out;
}

export interface SlideTimelineTrackMeta {
  startSec: number;
  durationSec: number;
  fadeInSec: number;
  fadeOutSec: number;
  hidden?: boolean;
  locked?: boolean;
}

export interface SlideInsertionItem {
  id: string;
  kind: 'text' | 'heading' | 'callout' | 'button' | 'rectangle' | 'ellipse' | 'line' | 'image' | 'audio' | 'video';
  textContent?: string;
  src?: string;
  label?: string;
  targetContainerSelector?: string;
  afterSelector?: string;
  buttonAction?: ButtonActionConfig;
  styles: Record<string, string>;
  attributes?: Record<string, string>;
  timeline?: SlideTimelineTrackMeta;
}

export interface SlideTransformPatch {
  textContent?: string;
  buttonAction?: ButtonActionConfig;
  styles?: Record<string, string>;
  attributes?: Record<string, string>;
  timeline?: SlideTimelineTrackMeta;
}

export interface SlideOverrideEntry {
  transforms: Record<string, SlideTransformPatch>;
  insertions: SlideInsertionItem[];
  deletions: string[];
  moveOrders: Array<{ selector: string; direction: 'up' | 'down' }>;
  duplications?: Array<{ id: string; selector: string }>;
  timelineConfig?: SlideTimelineConfig;
}

export interface SlideOverridesStore {
  version: 1;
  slides: Record<string, SlideOverrideEntry>;
}

export function createEmptySlideEntry(): SlideOverrideEntry {
  return {
    transforms: {},
    insertions: [],
    deletions: [],
    moveOrders: [],
    duplications: [],
  };
}

export function parseSlideOverrides(raw: string | null | undefined): SlideOverridesStore {
  if (!raw || !raw.trim()) {
    return { version: 1, slides: {} };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<SlideOverridesStore>;
    if (parsed && typeof parsed === 'object' && parsed.slides && typeof parsed.slides === 'object') {
      const normalizedSlides: Record<string, SlideOverrideEntry> = {};
      for (const [k, v] of Object.entries(parsed.slides)) {
        if (!v || typeof v !== 'object') continue;
        normalizedSlides[k] = {
          transforms: v.transforms && typeof v.transforms === 'object' ? { ...v.transforms } : {},
          insertions: Array.isArray(v.insertions) ? [...v.insertions] : [],
          deletions: Array.isArray(v.deletions) ? [...v.deletions] : [],
          moveOrders: Array.isArray(v.moveOrders) ? [...v.moveOrders] : [],
          duplications: Array.isArray(v.duplications) ? [...v.duplications] : [],
          ...(v.timelineConfig && typeof v.timelineConfig === 'object'
            ? { timelineConfig: normalizeSlideTimelineConfig(v.timelineConfig) }
            : {}),
        };
      }
      return { version: 1, slides: normalizedSlides };
    }
  } catch {
    // Return clean empty store if malformed
  }
  return { version: 1, slides: {} };
}

function getOrCreateSlide(store: SlideOverridesStore, slideKey: string): SlideOverrideEntry {
  if (!store.slides[slideKey]) {
    store.slides[slideKey] = createEmptySlideEntry();
  }
  return store.slides[slideKey];
}

export function upsertSlideTransform(
  store: SlideOverridesStore,
  slideKey: string,
  selector: string,
  patch: SlideTransformPatch
): SlideOverridesStore {
  const entry = getOrCreateSlide(store, slideKey);
  const safeAction = patch.buttonAction ? sanitizeButtonAction(patch.buttonAction) : undefined;
  const insertMatch = selector.match(/^\[data-studio-insert-id="([^"]+)"\]$/);
  if (insertMatch) {
    const insId = insertMatch[1];
    const target = entry.insertions.find((i) => i.id === insId);
    if (target) {
      if (patch.textContent !== undefined) target.textContent = patch.textContent;
      if (safeAction) target.buttonAction = safeAction;
      if (patch.styles) {
        target.styles = { ...target.styles, ...patch.styles };
      }
      if (patch.attributes) {
        const nextAttrs = { ...(target.attributes ?? {}) };
        for (const [ak, av] of Object.entries(patch.attributes)) {
          if (av === '') delete nextAttrs[ak];
          else nextAttrs[ak] = av;
        }
        target.attributes = nextAttrs;
      }
      return store;
    }
  }

  const prev = entry.transforms[selector] ?? { styles: {} };
  const mergedAttrs = { ...(prev.attributes ?? {}) };
  if (patch.attributes) {
    for (const [ak, av] of Object.entries(patch.attributes)) {
      if (av === '') delete mergedAttrs[ak];
      else mergedAttrs[ak] = av;
    }
  }
  entry.transforms[selector] = {
    ...(patch.textContent !== undefined
      ? { textContent: patch.textContent }
      : prev.textContent !== undefined
      ? { textContent: prev.textContent }
      : {}),
    ...(safeAction
      ? { buttonAction: safeAction }
      : prev.buttonAction
      ? { buttonAction: prev.buttonAction }
      : {}),
    styles: {
      ...(prev.styles ?? {}),
      ...(patch.styles ?? {}),
    },
    ...(patch.timeline ? { timeline: patch.timeline } : prev.timeline ? { timeline: prev.timeline } : {}),
    ...(Object.keys(mergedAttrs).length > 0 ? { attributes: mergedAttrs } : {}),
  };
  return store;
}

export function upsertSlideTimeline(
  store: SlideOverridesStore,
  slideKey: string,
  config: SlideTimelineConfig,
  tracks: TimelineTrackItem[]
): SlideOverridesStore {
  const entry = getOrCreateSlide(store, slideKey);
  const normConfig = normalizeSlideTimelineConfig(config);
  entry.timelineConfig = normConfig;

  for (const rawTrack of tracks) {
    const tr = clampTimelineTrack(rawTrack, normConfig.durationSec);
    const meta: SlideTimelineTrackMeta = {
      startSec: tr.startSec,
      durationSec: tr.durationSec,
      fadeInSec: tr.fadeInSec,
      fadeOutSec: tr.fadeOutSec,
      hidden: tr.hidden,
      locked: tr.locked,
    };
    const insertMatch = tr.selector.match(/^\[data-studio-insert-id="([^"]+)"\]$/);
    if (insertMatch) {
      const ins = entry.insertions.find((i) => i.id === insertMatch[1]);
      if (ins) {
        ins.timeline = meta;
        continue;
      }
    }
    const prev = entry.transforms[tr.selector] ?? { styles: {} };
    entry.transforms[tr.selector] = {
      ...prev,
      styles: prev.styles ?? {},
      timeline: meta,
    };
  }
  return store;
}

export function appendSlideInsertion(
  store: SlideOverridesStore,
  slideKey: string,
  item: SlideInsertionItem
): SlideOverridesStore {
  const entry = getOrCreateSlide(store, slideKey);
  entry.insertions.push(item);
  return store;
}

export function deleteSlideElement(
  store: SlideOverridesStore,
  slideKey: string,
  selector: string
): SlideOverridesStore {
  const entry = getOrCreateSlide(store, slideKey);
  const insertMatch = selector.match(/^\[data-studio-insert-id="([^"]+)"\]$/);
  if (insertMatch) {
    const targetId = insertMatch[1];
    entry.insertions = entry.insertions.filter((i) => i.id !== targetId);
    if (Array.isArray(entry.duplications)) {
      entry.duplications = entry.duplications.filter((d) => d.id !== targetId);
    }
    delete entry.transforms[selector];
    return store;
  }
  if (!entry.deletions.includes(selector)) {
    entry.deletions.push(selector);
  }
  delete entry.transforms[selector];
  return store;
}

export function clearSlideTransformFields(
  store: SlideOverridesStore,
  slideKey: string,
  selector: string,
  options: { clearText?: boolean; clearAll?: boolean } = {}
): boolean {
  const entry = store.slides[slideKey];
  if (!entry) return false;
  let changed = false;
  if (options.clearAll) {
    if (entry.transforms[selector]) {
      delete entry.transforms[selector];
      changed = true;
    }
    const nextDeletions = entry.deletions.filter((s) => s !== selector);
    if (nextDeletions.length !== entry.deletions.length) {
      entry.deletions = nextDeletions;
      changed = true;
    }
    return changed;
  }
  const existing = entry.transforms[selector];
  if (existing && options.clearText && existing.textContent !== undefined) {
    delete existing.textContent;
    changed = true;
    const hasStyles = existing.styles && Object.keys(existing.styles).length > 0;
    if (!hasStyles && !existing.buttonAction) {
      delete entry.transforms[selector];
    }
  }
  return changed;
}

export function recordSlideMoveOrder(
  store: SlideOverridesStore,
  slideKey: string,
  selector: string,
  direction: 'up' | 'down',
  newSelector?: string
): SlideOverridesStore {
  const entry = getOrCreateSlide(store, slideKey);
  entry.moveOrders.push({ selector, direction });
  if (newSelector && newSelector !== selector && entry.transforms) {
    const oldTr = entry.transforms[selector];
    const newTr = entry.transforms[newSelector];
    if (oldTr !== undefined || newTr !== undefined) {
      if (oldTr !== undefined) entry.transforms[newSelector] = oldTr;
      else delete entry.transforms[newSelector];
      if (newTr !== undefined) entry.transforms[selector] = newTr;
      else delete entry.transforms[selector];
    }
  }
  return store;
}

export function duplicateSlideElement(
  store: SlideOverridesStore,
  slideKey: string,
  selector: string,
  newId: string
): { store: SlideOverridesStore; duplicated: boolean } {
  const entry = getOrCreateSlide(store, slideKey);
  const insertMatch = selector.match(/^\[data-studio-insert-id="([^"]+)"\]$/);
  if (insertMatch) {
    const src = entry.insertions.find((i) => i.id === insertMatch[1]);
    if (src) {
      const idx = entry.insertions.indexOf(src);
      const copy: SlideInsertionItem = {
        ...src,
        id: newId,
        styles: { ...src.styles },
      };
      entry.insertions.splice(idx + 1, 0, copy);
      return { store, duplicated: true };
    }
  }
  if (!Array.isArray(entry.duplications)) {
    entry.duplications = [];
  }
  entry.duplications.push({ id: newId, selector });
  return { store, duplicated: true };
}

export function buildStudioOverridesRuntimeJs(store: SlideOverridesStore): string {
  const serialized = JSON.stringify(store);
  const effectsCss = JSON.stringify(buildEffectsCssText());
  const effectsStyleId = JSON.stringify(STUDIO_EFFECTS_STYLE_ID);
  const timelineRuntime = buildTimelinePlayerRuntimeJs();
  return `/* Generated by SCORM STUDIO PRO - Slide Overrides Runtime */
${timelineRuntime}
(function () {
  'use strict';
  var STORE = ${serialized};
  var EFFECTS_CSS = ${effectsCss};
  var EFFECTS_STYLE_ID = ${effectsStyleId};
  var isApplying = false;

  function ensureEffectsStylesheet() {
    if (typeof document === 'undefined') return;
    if (document.getElementById(EFFECTS_STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = EFFECTS_STYLE_ID;
    st.textContent = EFFECTS_CSS;
    var parent = document.head || document.body || document.documentElement;
    if (parent) parent.appendChild(st);
  }
  ensureEffectsStylesheet();

  function hasBlockChildren(el) {
    if (!el || !el.children) return false;
    var blockTags = {DIV:1,P:1,H1:1,H2:1,H3:1,H4:1,H5:1,H6:1,UL:1,OL:1,LI:1,TABLE:1,THEAD:1,TBODY:1,TR:1,TD:1,TH:1,SECTION:1,ARTICLE:1,ASIDE:1,HEADER:1,FOOTER:1,MAIN:1,NAV:1,FIGURE:1,FIGCAPTION:1,BLOCKQUOTE:1,PRE:1,FORM:1,SELECT:1,TEXTAREA:1,VIDEO:1,AUDIO:1,IFRAME:1,BUTTON:1};
    for (var i = 0; i < el.children.length; i++) {
      if (blockTags[el.children[i].tagName]) return true;
    }
    return false;
  }

  function resolveSlideEntry(key) {
    if (!STORE.slides || !key) return null;
    if (STORE.slides[key]) return STORE.slides[key];
    if (key.indexOf('page:') === 0) {
      var fullPath = key.slice(5);
      var bestKey = null;
      var bestLen = 0;
      for (var k in STORE.slides) {
        if (!Object.prototype.hasOwnProperty.call(STORE.slides, k) || k.indexOf('page:') !== 0) continue;
        var suffix = k.slice(5);
        if (fullPath === suffix || fullPath.slice(-(suffix.length + 1)) === '/' + suffix) {
          if (suffix.length > bestLen) {
            bestLen = suffix.length;
            bestKey = k;
          }
        }
      }
      if (bestKey) return STORE.slides[bestKey];
    }
    return null;
  }

  function isVisibleNode(el) {
    if (!el) return false;
    var cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.hidden) return false;
      if (cur.classList && cur.classList.contains('is-hidden')) return false;
      var cs = window.getComputedStyle(cur);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
      cur = cur.parentElement;
    }
    return true;
  }

  function detectSlideKey() {
    var welcomeEl = document.getElementById('welcome');
    if (isVisibleNode(welcomeEl)) {
      var file = decodeURIComponent(window.location.pathname || '').split('/').pop() || 'index.html';
      return file + '#welcome';
    }
    var activeTocId = document.querySelector('[data-page-id][aria-current="page"]');
    if (activeTocId && activeTocId.getAttribute('data-page-id')) {
      return 'slide:' + activeTocId.getAttribute('data-page-id');
    }
    var slideIdEl = document.getElementById('slide-id');
    if (isVisibleNode(slideIdEl) && (slideIdEl.textContent || '').trim()) {
      return 'slide:' + slideIdEl.textContent.trim();
    }
    var activeTocIdx = document.querySelector('[data-page-index][aria-current="page"]');
    if (activeTocIdx && activeTocIdx.getAttribute('data-page-index') !== null) {
      return 'slide:idx:' + activeTocIdx.getAttribute('data-page-index');
    }
    var screenCount = document.getElementById('screen-count');
    if (isVisibleNode(screenCount) && (screenCount.textContent || '').trim()) {
      return 'slide:screen:' + screenCount.textContent.trim().split('/')[0].trim();
    }
    var stageCode = document.getElementById('stage-code');
    if (isVisibleNode(stageCode) && (stageCode.textContent || '').trim()) {
      return 'slide:' + stageCode.textContent.trim();
    }
    var dataSlide = document.querySelector('[data-slide-id].active, [data-slide-id]:not([hidden]):not(.is-hidden)');
    if (dataSlide && dataSlide.getAttribute('data-slide-id')) {
      return 'slide:' + dataSlide.getAttribute('data-slide-id');
    }
    var base = decodeURIComponent(window.location.pathname || '').replace(/^\\/scorm-sandbox\\/[^/]+\\//, '') || 'index.html';
    return 'page:' + base + (window.location.hash || '');
  }

  function findActiveContainer(preferredSelector) {
    if (preferredSelector) {
      var pref = document.querySelector(preferredSelector);
      if (isVisibleNode(pref)) return pref;
    }
    var welcome = document.getElementById('welcome');
    if (isVisibleNode(welcome)) {
      return welcome.querySelector('.welcome-card') || welcome;
    }
    var lesson = document.getElementById('lesson-content');
    if (isVisibleNode(lesson)) return lesson;
    var slideCard = document.getElementById('slide-card');
    if (isVisibleNode(slideCard)) return slideCard;
    var cardSelectors = ['main', '.card .content', '.wrap .body', '.box', '.slide-content', '.page-content', 'article'];
    for (var csIdx = 0; csIdx < cardSelectors.length; csIdx++) {
      var candidate = document.querySelector(cardSelectors[csIdx]);
      if (isVisibleNode(candidate)) return candidate;
    }
    return document.body;
  }

  function insertIntoContainer(container, newNode, afterSelector) {
    if (afterSelector) {
      try {
        var anchor = document.querySelector(afterSelector);
        while (anchor && anchor.parentNode && anchor.parentNode !== container) {
          anchor = anchor.parentNode;
        }
        if (anchor && anchor.parentNode === container && anchor !== container) {
          anchor.insertAdjacentElement('afterend', newNode);
          return;
        }
      } catch (e) {}
    }
    container.appendChild(newNode);
  }

  function applyStylesToEl(el, styles) {
    if (!el || !styles) return;
    for (var k in styles) {
      if (Object.prototype.hasOwnProperty.call(styles, k) && styles[k] !== undefined && styles[k] !== '') {
        el.style[k] = styles[k];
      }
    }
  }

  function applyAttributesToEl(el, attrs) {
    if (!el || !attrs) return;
    for (var k in attrs) {
      if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
      if (/^on/i.test(k)) continue;
      if (attrs[k] === '' || attrs[k] === null || attrs[k] === undefined) {
        el.removeAttribute(k);
      } else {
        el.setAttribute(k, String(attrs[k]));
      }
    }
  }

  function applyButtonActionAttr(el, actionCfg) {
    if (!el || !actionCfg || typeof actionCfg !== 'object') return;
    if (!actionCfg.type || actionCfg.type === 'none') {
      el.removeAttribute('data-studio-action');
      return;
    }
    try {
      el.setAttribute('data-studio-action', JSON.stringify(actionCfg));
    } catch (e) {}
  }

  function isSafeHref(url) {
    if (!url || typeof url !== 'string') return false;
    var trimmed = url.trim();
    if (!trimmed) return false;
    var lower = trimmed.toLowerCase();
    if (lower.indexOf('javascript:') === 0 || lower.indexOf('vbscript:') === 0 || lower.indexOf('data:text/html') === 0) {
      return false;
    }
    return true;
  }

  function isVisibleCtrl(el) {
    if (!el || el.disabled) return false;
    if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return false;
    var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (!r || r.width <= 0 || r.height <= 0) return false;
    var cs = window.getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  function findCourseNavControl(dir) {
    var selectors = dir === 'prev'
      ? ['#previous', '#previous-button', '#prev', '#prevBtn', '.prev-btn', '.btn-prev', '.button-previous', '[data-nav="prev"]', '[data-action="prev"]', 'button[aria-label*="Trước" i]', 'button[aria-label*="Prev" i]']
      : ['#start-course', '#start', '.start-button', 'button[id*="start" i]', '#next', '#next-button', '#nextBtn', '.next-btn', '.btn-next', '.button-next', '[data-nav="next"]', '[data-action="next"]', 'button[aria-label*="Tiếp" i]', 'button[aria-label*="Next" i]'];
    for (var s = 0; s < selectors.length; s++) {
      var cand = document.querySelector(selectors[s]);
      if (cand && !(cand.closest && cand.closest('[data-scorm-ui="1"]')) && isVisibleCtrl(cand)) return cand;
    }
    var btns = document.querySelectorAll('button, a[href], [role="button"]');
    var re = dir === 'prev'
      ? /^(←\\s*)?(mục trước|trước|quay lại|back|prev|previous)/i
      : /^(bắt đầu|bắt đầu bài học|tiếp tục|mục tiếp|tiếp theo|tiếp|next|continue|start)/i;
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!isVisibleCtrl(b)) continue;
      if (b.closest && b.closest('[data-scorm-ui="1"]')) continue;
      if (b.getAttribute('data-studio-action')) continue;
      var txt = (b.textContent || '').replace(/\\s+/g, ' ').trim();
      if (re.test(txt)) return b;
    }
    return null;
  }

  function findScormApi(apiName) {
    var win = window;
    for (var i = 0; i < 10; i++) {
      try {
        if (win && win[apiName]) return win[apiName];
        if (!win || !win.parent || win.parent === win) break;
        win = win.parent;
      } catch (e) {
        break;
      }
    }
    try {
      if (window.opener && window.opener[apiName]) return window.opener[apiName];
    } catch (e) {}
    return null;
  }

  function showStudioToast(msg, isErr) {
    var old = document.getElementById('__scorm_studio_toast');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var box = document.createElement('div');
    box.id = '__scorm_studio_toast';
    box.setAttribute('data-scorm-ui', '1');
    box.setAttribute('role', 'status');
    box.textContent = msg;
    box.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483645;max-width:340px;padding:10px 14px;border-radius:8px;font:600 13px/1.4 system-ui,sans-serif;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,0.22);background:' + (isErr ? '#B91C1C' : '#006C99') + ';';
    document.body.appendChild(box);
    setTimeout(function () {
      if (box && box.parentNode) box.parentNode.removeChild(box);
    }, 3200);
  }

  function openStudioPopup(titleText, bodyText) {
    var prev = document.getElementById('__scorm_studio_modal');
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);

    var backdrop = document.createElement('div');
    backdrop.id = '__scorm_studio_modal';
    backdrop.setAttribute('data-scorm-ui', '1');
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(23,53,73,0.48);display:flex;align-items:center;justify-content:center;padding:16px;';

    var card = document.createElement('div');
    card.setAttribute('data-scorm-ui', '1');
    card.style.cssText = 'width:100%;max-width:440px;background:#FFFFFF;color:#173549;border-radius:10px;border:1px solid #D6E1E6;box-shadow:0 18px 40px rgba(0,0,0,0.25);overflow:hidden;font-family:"DM Sans","Segoe UI",sans-serif;';

    var header = document.createElement('div');
    header.setAttribute('data-scorm-ui', '1');
    header.style.cssText = 'background:#006C99;color:#FFFFFF;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;';

    var titleEl = document.createElement('h3');
    titleEl.setAttribute('data-scorm-ui', '1');
    titleEl.textContent = titleText || 'Thông tin từ bài giảng';
    titleEl.style.cssText = 'margin:0;font-size:15px;font-weight:700;';

    var xBtn = document.createElement('button');
    xBtn.type = 'button';
    xBtn.setAttribute('data-scorm-ui', '1');
    xBtn.setAttribute('aria-label', 'Đóng hộp thoại');
    xBtn.textContent = '✕';
    xBtn.style.cssText = 'background:transparent;border:none;color:#FFFFFF;font-size:16px;cursor:pointer;padding:2px 6px;border-radius:4px;';

    header.appendChild(titleEl);
    header.appendChild(xBtn);

    var body = document.createElement('div');
    body.setAttribute('data-scorm-ui', '1');
    body.textContent = bodyText || 'Nội dung phản hồi tương tác.';
    body.style.cssText = 'padding:16px;font-size:14px;line-height:1.55;white-space:pre-wrap;color:#173549;';

    var footer = document.createElement('div');
    footer.setAttribute('data-scorm-ui', '1');
    footer.style.cssText = 'padding:10px 16px 14px;display:flex;justify-content:flex-end;background:#F2F6F7;border-top:1px solid #E5EEF2;';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('data-scorm-ui', '1');
    closeBtn.textContent = 'Đóng';
    closeBtn.style.cssText = 'background:#006C99;color:#FFFFFF;border:none;padding:8px 16px;border-radius:6px;font-weight:600;font-size:13px;cursor:pointer;';
    footer.appendChild(closeBtn);

    card.appendChild(header);
    card.appendChild(body);
    card.appendChild(footer);
    backdrop.appendChild(card);

    function closeModal() {
      if (backdrop && backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    }
    xBtn.addEventListener('click', closeModal);
    closeBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', function (ev) {
      if (ev.target === backdrop) closeModal();
    });
    document.body.appendChild(backdrop);
  }

  function executeStudioButtonAction(el, overrideCfg) {
    var cfg = overrideCfg;
    if (!cfg && el && el.getAttribute) {
      var raw = el.getAttribute('data-studio-action');
      if (raw) {
        try { cfg = JSON.parse(raw); } catch (e) { cfg = null; }
      }
    }
    if (!cfg || !cfg.type || cfg.type === 'none') return false;

    if (cfg.type === 'popup') {
      openStudioPopup(cfg.popupTitle || 'Thông tin bổ sung', cfg.popupMessage || '');
      return true;
    }

    if (cfg.type === 'next_slide' || cfg.type === 'prev_slide') {
      var dir = cfg.type === 'prev_slide' ? 'prev' : 'next';
      var navBtn = findCourseNavControl(dir);
      if (navBtn) {
        navBtn.click();
        return true;
      }
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'SCORM_STUDIO_BUTTON_NAV', direction: dir }, '*');
        return true;
      }
      showStudioToast(dir === 'next' ? 'Không tìm thấy nút slide tiếp theo trên trang này.' : 'Không tìm thấy nút quay lại slide trước.', true);
      return true;
    }

    if (cfg.type === 'open_url') {
      if (!isSafeHref(cfg.url)) {
        showStudioToast('Đường dẫn liên kết chưa được thiết lập hoặc không hợp lệ.', true);
        return true;
      }
      var targetUrl = cfg.url.trim();
      if (cfg.openInNewTab !== false) {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      } else {
        window.location.href = targetUrl;
      }
      return true;
    }

    if (cfg.type === 'scorm_complete') {
      var status = cfg.completionStatus === 'passed' ? 'passed' : 'completed';
      var api2004 = findScormApi('API_1484_11');
      var api12 = findScormApi('API');
      var recorded = false;
      if (api2004) {
        try {
          if (api2004.SetValue('cmi.completion_status', 'completed') === 'false') {
            api2004.Initialize('');
            api2004.SetValue('cmi.completion_status', 'completed');
          }
          if (status === 'passed') {
            api2004.SetValue('cmi.success_status', 'passed');
          }
          if (cfg.scoreRaw !== undefined && cfg.scoreRaw !== '') {
            api2004.SetValue('cmi.score.raw', String(cfg.scoreRaw));
            var numScore = Number(cfg.scoreRaw);
            if (!isNaN(numScore)) {
              api2004.SetValue('cmi.score.scaled', String(Math.max(0, Math.min(1, numScore / 100))));
            }
          }
          api2004.Commit('');
          recorded = true;
        } catch (e) {}
      } else if (api12) {
        try {
          if (api12.LMSSetValue('cmi.core.lesson_status', status) === 'false') {
            api12.LMSInitialize('');
            api12.LMSSetValue('cmi.core.lesson_status', status);
          }
          if (cfg.scoreRaw !== undefined && cfg.scoreRaw !== '') {
            api12.LMSSetValue('cmi.core.score.raw', String(cfg.scoreRaw));
          }
          api12.LMSCommit('');
          recorded = true;
        } catch (e) {}
      }
      showStudioToast(
        cfg.popupMessage || (recorded ? 'Đã ghi nhận hoàn thành bài học lên hệ thống LMS.' : 'Đã kích hoạt trạng thái hoàn thành (chế độ xem độc lập).'),
        false
      );
      return true;
    }

    return false;
  }

  function createInsertedNode(item) {
    var el;
    if (['rectangle','ellipse','line'].indexOf(item.kind) !== -1) {
      el = document.createElement('div');
      el.textContent = item.textContent || '';
    } else if (item.kind === 'heading') {
      el = document.createElement('h2');
      el.textContent = item.textContent || 'Tiêu đề mới';
    } else if (item.kind === 'callout') {
      el = document.createElement('div');
      el.textContent = item.textContent || 'Ghi nhớ quan trọng: Nhấp để chỉnh sửa nội dung.';
    } else if (item.kind === 'button') {
      el = document.createElement('button');
      el.type = 'button';
      el.textContent = item.textContent || 'Nút tương tác';
      if (item.buttonAction) applyButtonActionAttr(el, item.buttonAction);
    } else if (item.kind === 'image') {
      el = document.createElement('img');
      el.src = item.src || '';
      el.alt = item.label || 'Hình ảnh bổ sung';
    } else if (item.kind === 'audio') {
      var wrap = document.createElement('div');
      wrap.className = 'studio-audio-block';
      var title = document.createElement('p');
      title.textContent = item.label || 'Thuyết minh bổ sung';
      title.style.margin = '0 0 6px 0';
      title.style.fontWeight = '600';
      title.style.fontSize = '13px';
      var audio = document.createElement('audio');
      audio.controls = true;
      audio.src = item.src || '';
      audio.style.width = '100%';
      wrap.appendChild(title);
      wrap.appendChild(audio);
      el = wrap;
    } else if (item.kind === 'video') {
      el = document.createElement('video');
      el.controls = true;
      el.src = item.src || '';
    } else {
      el = document.createElement('p');
      el.textContent = item.textContent || 'Đoạn văn bản mới — nhấp để chỉnh sửa.';
    }
    el.setAttribute('data-studio-insert-id', item.id);
    el.setAttribute('data-studio-runtime-insert', '1');
    applyStylesToEl(el, item.styles || {});
    if (item.attributes) applyAttributesToEl(el, item.attributes);
    return el;
  }

  function hashSlideKey(k) {
    var h = 2166136261;
    var s = String(k || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 's_' + (h >>> 0).toString(36);
  }

  function findMovableSibling(el, dir) {
    if (!el) return null;
    var skip = { SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, NOSCRIPT: 1 };
    var sib = dir === 'up' ? el.previousElementSibling : el.nextElementSibling;
    while (sib) {
      var isUi = sib.getAttribute && sib.getAttribute('data-scorm-ui') === '1';
      if (!isUi && !skip[sib.tagName]) return sib;
      sib = dir === 'up' ? sib.previousElementSibling : sib.nextElementSibling;
    }
    return null;
  }

  function applyCurrentSlideOverrides() {
    if (isApplying) return;
    isApplying = true;
    try {
      ensureEffectsStylesheet();
      var key = detectSlideKey();
      var entry = resolveSlideEntry(key);
      var slideTag = hashSlideKey(key);

      // Remove runtime-inserted nodes that belong to other dynamic slides (never touch static HTML nodes)
      var existingInserted = document.querySelectorAll('[data-studio-runtime-insert="1"]');
      for (var r = 0; r < existingInserted.length; r++) {
        var node = existingInserted[r];
        var insId = node.getAttribute('data-studio-insert-id');
        var belongs = entry && (
          (entry.insertions || []).some(function (ins) { return ins.id === insId; }) ||
          (entry.duplications || []).some(function (dup) { return dup.id === insId; })
        );
        if (!belongs && node.parentNode) {
          node.parentNode.removeChild(node);
        }
      }

      if (!entry) return;

      // 1. Insertions for current slide
      var insertions = entry.insertions || [];
      for (var i = 0; i < insertions.length; i++) {
        var item = insertions[i];
        var existing = document.querySelector('[data-studio-insert-id="' + item.id + '"]');
        if (!existing) {
          var container = findActiveContainer(item.targetContainerSelector);
          if (container) {
            insertIntoContainer(container, createInsertedNode(item), item.afterSelector);
          }
        } else {
          if (typeof item.textContent === 'string' && !hasBlockChildren(existing)) {
            if (existing.textContent !== item.textContent) existing.textContent = item.textContent;
          }
          if (item.buttonAction) applyButtonActionAttr(existing, item.buttonAction);
          applyStylesToEl(existing, item.styles || {});
          if (item.attributes) applyAttributesToEl(existing, item.attributes);
        }
      }

      // 1b. Dynamic DOM duplications for current slide
      var duplications = entry.duplications || [];
      for (var dp = 0; dp < duplications.length; dp++) {
        var dup = duplications[dp];
        if (!dup || !dup.id || !dup.selector) continue;
        if (!document.querySelector('[data-studio-insert-id="' + dup.id + '"]')) {
          var srcDup = document.querySelector(dup.selector);
          if (srcDup && srcDup.parentNode) {
            var dupClone = srcDup.cloneNode(true);
            dupClone.removeAttribute('id');
            dupClone.setAttribute('data-studio-insert-id', dup.id);
            dupClone.setAttribute('data-studio-runtime-insert', '1');
            srcDup.insertAdjacentElement('afterend', dupClone);
          }
        }
      }

      // 2. Deletions
      var deletions = entry.deletions || [];
      for (var d = 0; d < deletions.length; d++) {
        var delEl = document.querySelector(deletions[d]);
        if (delEl && delEl.parentNode) delEl.parentNode.removeChild(delEl);
      }

      // 3. Move orders (idempotent per slide render instance via data-studio-mv-<m>)
      var moves = entry.moveOrders || [];
      for (var m = 0; m < moves.length; m++) {
        var mvAttr = 'data-studio-mv-' + m;
        if (document.querySelector('[' + mvAttr + '="' + slideTag + '"]')) {
          continue;
        }
        var mv = moves[m];
        var mvEl = document.querySelector(mv.selector);
        if (mvEl && mvEl.parentNode) {
          var sib = findMovableSibling(mvEl, mv.direction);
          mvEl.setAttribute(mvAttr, slideTag);
          if (sib) {
            if (mv.direction === 'up') {
              mvEl.parentNode.insertBefore(mvEl, sib);
            } else {
              mvEl.parentNode.insertBefore(mvEl, sib.nextSibling);
            }
          }
        }
      }

      // 4. Transforms & text/style/action patches
      var transforms = entry.transforms || {};
      for (var sel in transforms) {
        if (!Object.prototype.hasOwnProperty.call(transforms, sel)) continue;
        var patch = transforms[sel];
        var target = document.querySelector(sel);
        if (!target) continue;
        if (typeof patch.textContent === 'string' && !hasBlockChildren(target)) {
          if (target.textContent !== patch.textContent) target.textContent = patch.textContent;
        }
        if (patch.buttonAction) applyButtonActionAttr(target, patch.buttonAction);
        applyStylesToEl(target, patch.styles || {});
        if (patch.attributes) applyAttributesToEl(target, patch.attributes);
      }

      // 5. Apply timeline playback metadata in Player / LMS mode
      if (!window.__SCORM_VISUAL_EDITOR__ && window.__SCORM_TIMELINE_PLAYER__) {
        var tlTracks = [];
        for (var ti = 0; ti < insertions.length; ti++) {
          var insItem = insertions[ti];
          if (insItem && insItem.timeline) {
            tlTracks.push(Object.assign({ selector: '[data-studio-insert-id="' + insItem.id + '"]' }, insItem.timeline));
          }
        }
        for (var tSel in transforms) {
          if (!Object.prototype.hasOwnProperty.call(transforms, tSel)) continue;
          var tPatch = transforms[tSel];
          if (tPatch && tPatch.timeline) {
            tlTracks.push(Object.assign({ selector: tSel }, tPatch.timeline));
          }
        }
        if (tlTracks.length > 0 && entry.timelineConfig) {
          window.__SCORM_TIMELINE_PLAYER__.applySlide(key, entry.timelineConfig, tlTracks);
        } else {
          window.__SCORM_TIMELINE_PLAYER__.resetAndStop();
        }
      }
    } finally {
      isApplying = false;
    }
  }

  var timer = null;
  function scheduleApply() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(applyCurrentSlideOverrides, 40);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyCurrentSlideOverrides);
  } else {
    applyCurrentSlideOverrides();
  }

  function ensureSlideEntry(slideKey) {
    if (!STORE.slides) STORE.slides = {};
    if (!STORE.slides[slideKey]) {
      STORE.slides[slideKey] = { transforms: {}, insertions: [], deletions: [], moveOrders: [], duplications: [] };
    } else if (!Array.isArray(STORE.slides[slideKey].duplications)) {
      STORE.slides[slideKey].duplications = [];
    }
    return STORE.slides[slideKey];
  }

  window.__SCORM_STUDIO_EXECUTE_ACTION__ = executeStudioButtonAction;

  window.__SCORM_STUDIO_OVERRIDES__ = {
    upsertInsertion: function (slideKey, item) {
      if (!slideKey || !item || !item.id) return;
      var entry = ensureSlideEntry(slideKey);
      var idx = entry.insertions.findIndex(function (x) { return x.id === item.id; });
      if (idx >= 0) entry.insertions[idx] = item;
      else entry.insertions.push(item);
    },
    duplicateSelector: function (slideKey, selector, newId) {
      if (!slideKey || !selector || !newId) return;
      var entry = ensureSlideEntry(slideKey);
      var m = selector.match(/^\\[data-studio-insert-id="([^"]+)"\\]$/);
      if (m) {
        var idx = entry.insertions.findIndex(function (x) { return x.id === m[1]; });
        if (idx >= 0) {
          var src = entry.insertions[idx];
          var copy = JSON.parse(JSON.stringify(src));
          copy.id = newId;
          entry.insertions.splice(idx + 1, 0, copy);
          return;
        }
      }
      entry.duplications.push({ id: newId, selector: selector });
    },
    deleteSelector: function (slideKey, selector) {
      if (!slideKey || !selector) return;
      var entry = ensureSlideEntry(slideKey);
      var m = selector.match(/^\\[data-studio-insert-id="([^"]+)"\\]$/);
      if (m) {
        entry.insertions = entry.insertions.filter(function (x) { return x.id !== m[1]; });
        entry.duplications = (entry.duplications || []).filter(function (x) { return x.id !== m[1]; });
        if (entry.transforms) delete entry.transforms[selector];
      } else {
        if (entry.deletions.indexOf(selector) === -1) entry.deletions.push(selector);
        if (entry.transforms) delete entry.transforms[selector];
      }
    },
    recordMove: function (slideKey, selector, direction, movedEl, newSelector) {
      if (!slideKey || !selector) return;
      var entry = ensureSlideEntry(slideKey);
      var mvIdx = entry.moveOrders.length;
      entry.moveOrders.push({ selector: selector, direction: direction });
      if (movedEl && movedEl.setAttribute) {
        movedEl.setAttribute('data-studio-mv-' + mvIdx, hashSlideKey(slideKey));
      }
      if (newSelector && newSelector !== selector && entry.transforms) {
        var oldTr = entry.transforms[selector];
        var newTr = entry.transforms[newSelector];
        if (oldTr !== undefined || newTr !== undefined) {
          if (oldTr !== undefined) entry.transforms[newSelector] = oldTr;
          else delete entry.transforms[newSelector];
          if (newTr !== undefined) entry.transforms[selector] = newTr;
          else delete entry.transforms[selector];
        }
      }
    },
    upsertTransform: function (slideKey, selector, patch) {
      if (!slideKey || !selector || !patch) return;
      var entry = ensureSlideEntry(slideKey);
      var m = selector.match(/^\\[data-studio-insert-id="([^"]+)"\\]$/);
      if (m) {
        var ins = entry.insertions.find(function (x) { return x.id === m[1]; });
        if (ins) {
          if (typeof patch.textContent === 'string') ins.textContent = patch.textContent;
          if (patch.buttonAction) ins.buttonAction = patch.buttonAction;
          if (patch.styles) ins.styles = Object.assign({}, ins.styles || {}, patch.styles);
          if (patch.attributes) {
            ins.attributes = ins.attributes || {};
            for (var ak in patch.attributes) {
              if (!Object.prototype.hasOwnProperty.call(patch.attributes, ak)) continue;
              if (patch.attributes[ak] === '') delete ins.attributes[ak];
              else ins.attributes[ak] = patch.attributes[ak];
            }
          }
          return;
        }
      }
      var prev = entry.transforms[selector] || { styles: {} };
      var mergedAttrs = Object.assign({}, prev.attributes || {});
      if (patch.attributes) {
        for (var pk in patch.attributes) {
          if (!Object.prototype.hasOwnProperty.call(patch.attributes, pk)) continue;
          if (patch.attributes[pk] === '') delete mergedAttrs[pk];
          else mergedAttrs[pk] = patch.attributes[pk];
        }
      }
      entry.transforms[selector] = {
        textContent: typeof patch.textContent === 'string' ? patch.textContent : prev.textContent,
        buttonAction: patch.buttonAction || prev.buttonAction,
        styles: Object.assign({}, prev.styles || {}, patch.styles || {}),
        attributes: mergedAttrs,
        timeline: patch.timeline || prev.timeline
      };
    },
    getSlideTimeline: function (slideKey) {
      var entry = resolveSlideEntry(slideKey);
      if (!entry) return null;
      var bySelector = {};
      var insList = entry.insertions || [];
      for (var i = 0; i < insList.length; i++) {
        if (insList[i] && insList[i].timeline) {
          bySelector['[data-studio-insert-id="' + insList[i].id + '"]'] = insList[i].timeline;
        }
      }
      var trMap = entry.transforms || {};
      for (var k in trMap) {
        if (Object.prototype.hasOwnProperty.call(trMap, k) && trMap[k] && trMap[k].timeline) {
          bySelector[k] = trMap[k].timeline;
        }
      }
      return {
        config: entry.timelineConfig || null,
        tracksBySelector: bySelector
      };
    }
  };

  if (!window.__SCORM_STUDIO_ACTION_LISTENER__) {
    window.__SCORM_STUDIO_ACTION_LISTENER__ = true;
    document.addEventListener('click', function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest('[data-studio-action]') : null;
      if (!target) return;
      if (target.closest && target.closest('[data-scorm-ui="1"]')) return;
      if (executeStudioButtonAction(target, null)) {
        ev.preventDefault();
      }
    });
  }

  if (typeof MutationObserver !== 'undefined' && document.body) {
    var obs = new MutationObserver(function () {
      if (!isApplying) scheduleApply();
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  }
})();
`;
}

export function ensureHtmlIncludesOverridesScript(html: string, scriptRelPath = 'studio-overrides.js'): string {
  if (html.includes(scriptRelPath)) return html;
  const tag = `<script src="${scriptRelPath}" defer></script>`;
  if (html.includes('</body>')) {
    return html.replace('</body>', `  ${tag}\n</body>`);
  }
  return `${html}\n${tag}`;
}

export function ensureManifestIncludesFiles(
  rawManifestXml: string,
  relPaths: string[],
  targetHtmlRelPaths?: string[]
): string {
  if (!rawManifestXml.trim() || relPaths.length === 0) return rawManifestXml;
  try {
    const parsed = parseImsManifest(rawManifestXml);
    const cleanedPaths = [...new Set(relPaths.map((rel) => rel.replace(/^\/+/, '')))].filter(Boolean);
    if (!cleanedPaths.length) return rawManifestXml;

    const normalizedTargets = new Set(
      (targetHtmlRelPaths ?? []).map((p) => p.replace(/^\/+/, '').toLowerCase())
    );
    let candidateResources = parsed.resources.filter((r) => {
      if (normalizedTargets.size > 0) {
        const hrefNorm = (r.href || '').replace(/^\/+/, '').toLowerCase();
        if (normalizedTargets.has(hrefNorm)) return true;
        if (r.files.some((f) => normalizedTargets.has(f.replace(/^\/+/, '').toLowerCase()))) return true;
      }
      return r.scormType === 'sco';
    });
    if (candidateResources.length === 0 && parsed.resources[0]) {
      candidateResources = [parsed.resources[0]];
    }
    if (candidateResources.length === 0) return rawManifestXml;

    const targetMap = new Map(candidateResources.map((r) => [r.identifier, r]));
    const escape = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let changed = false;

    const resourceRe =
      /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<((?:[\w.-]+:)?resource)\b((?:"[^"]*"|'[^']*'|[^'"<>])*)(?:\/>|>([\s\S]*?)<\/\1\s*>)/g;

    const updated = rawManifestXml.replace(resourceRe, (whole, tag, attrs, body) => {
      if (!tag) return whole;
      const id = /(?:^|\s)identifier\s*=\s*(["'])(.*?)\1/.exec(attrs)?.[2];
      const resObj = id ? targetMap.get(id) : undefined;
      if (!resObj) return whole;

      const missing = cleanedPaths.filter((rel) => !resObj.files.includes(rel));
      if (!missing.length) return whole;

      const prefix = tag.includes(':') ? tag.slice(0, tag.indexOf(':') + 1) : '';
      const filesXml = missing.map((rel) => `<${prefix}file href="${escape(rel)}"/>`).join('');
      const cleanAttrs = attrs.replace(/\/\s*$/, '');
      changed = true;
      if (typeof body !== 'string') {
        return `<${tag}${cleanAttrs}>${filesXml}</${tag}>`;
      }
      const dependency = body.search(/<(?:[\w.-]+:)?dependency\b/);
      const next = dependency < 0 ? body + filesXml : body.slice(0, dependency) + filesXml + body.slice(dependency);
      return `<${tag}${cleanAttrs}>${next}</${tag}>`;
    });

    if (!changed) return rawManifestXml;
    parseImsManifest(updated);
    return updated;
  } catch {
    return rawManifestXml;
  }
}
