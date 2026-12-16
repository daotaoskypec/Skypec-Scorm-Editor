import * as cheerio from 'cheerio';
import type {
  SlideTimelineConfig,
  TimelineItemKind,
  TimelineTrackItem,
} from '../../shared/types.ts';
import { findCheerioTarget } from './contentExtractor.ts';
import { injectEffectsStyleIntoHtml } from './elementEffects.ts';

export const TIMELINE_CFG_SCRIPT_ID = '__scorm_studio_timeline_cfg';
export const TIMELINE_RUNTIME_SCRIPT_ID = '__scorm_studio_timeline_js';
export const TIMELINE_PLAYER_BAR_ID = '__scorm_timeline_bar';

export const DEFAULT_SLIDE_TIMELINE_CONFIG: SlideTimelineConfig = {
  durationSec: 10,
  autoPlay: true,
  autoAdvance: false,
  showPlayerBar: true,
};

export interface ElementVisualStateAtTime {
  visible: boolean;
  opacityFactor: number;
  phase: 'before' | 'entering' | 'active' | 'exiting' | 'after';
  mediaTimeSec: number;
}

export function roundTimelineSec(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

export function clampSlideDurationSec(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_SLIDE_TIMELINE_CONFIG.durationSec;
  return roundTimelineSec(Math.max(1, Math.min(3600, num)));
}

export function normalizeSlideTimelineConfig(
  raw?: Partial<SlideTimelineConfig> | null
): SlideTimelineConfig {
  return {
    durationSec: clampSlideDurationSec(raw?.durationSec),
    autoPlay: raw?.autoPlay !== undefined ? Boolean(raw.autoPlay) : true,
    autoAdvance: raw?.autoAdvance !== undefined ? Boolean(raw.autoAdvance) : false,
    showPlayerBar: raw?.showPlayerBar !== undefined ? Boolean(raw.showPlayerBar) : true,
  };
}

const VALID_KINDS = new Set<TimelineItemKind>([
  'heading',
  'text',
  'image',
  'audio',
  'video',
  'button',
  'shape',
  'element',
]);

export function clampTimelineTrack(
  raw: Partial<TimelineTrackItem> & { selector: string },
  slideDurationSec: number
): TimelineTrackItem {
  const slideDur = clampSlideDurationSec(slideDurationSec);
  const minClip = Math.min(0.3, slideDur);
  const rawStart = Number(raw.startSec);
  const startSec = roundTimelineSec(
    Math.max(0, Math.min(Math.max(0, slideDur - minClip), Number.isFinite(rawStart) ? rawStart : 0))
  );
  const maxDur = Math.max(minClip, roundTimelineSec(slideDur - startSec));
  const rawDur = Number(raw.durationSec);
  const durationSec = roundTimelineSec(
    Math.max(minClip, Math.min(maxDur, Number.isFinite(rawDur) ? rawDur : maxDur))
  );

  let fadeInSec = roundTimelineSec(
    Math.max(0, Number.isFinite(Number(raw.fadeInSec)) ? Number(raw.fadeInSec) : 0.3)
  );
  let fadeOutSec = roundTimelineSec(
    Math.max(0, Number.isFinite(Number(raw.fadeOutSec)) ? Number(raw.fadeOutSec) : 0)
  );

  if (fadeInSec + fadeOutSec > durationSec) {
    const sum = fadeInSec + fadeOutSec;
    if (sum > 0) {
      const ratio = durationSec / sum;
      fadeInSec = roundTimelineSec(fadeInSec * ratio);
      fadeOutSec = roundTimelineSec(Math.max(0, durationSec - fadeInSec));
    }
  }

  const kind: TimelineItemKind =
    raw.kind && VALID_KINDS.has(raw.kind) ? raw.kind : 'element';

  return {
    selector: raw.selector,
    label: (raw.label || 'Phần tử').trim() || 'Phần tử',
    kind,
    startSec,
    durationSec,
    fadeInSec,
    fadeOutSec,
    hidden: Boolean(raw.hidden),
    locked: Boolean(raw.locked),
  };
}

export function resizeSlideTimelineDuration(
  config: SlideTimelineConfig,
  tracks: TimelineTrackItem[],
  nextDurationRaw: unknown
): { config: SlideTimelineConfig; tracks: TimelineTrackItem[] } {
  const oldDur = clampSlideDurationSec(config.durationSec);
  const nextDur = clampSlideDurationSec(nextDurationRaw);
  const nextConfig: SlideTimelineConfig = {
    ...config,
    durationSec: nextDur,
  };
  const nextTracks = tracks.map((tr) => {
    const prevEnd = roundTimelineSec(tr.startSec + tr.durationSec);
    // When increasing slide duration, tracks previously pinned to the slide end automatically expand
    if (nextDur > oldDur && !tr.locked && Math.abs(prevEnd - oldDur) <= 0.15) {
      const expandedDur = Math.max(0.3, roundTimelineSec(nextDur - tr.startSec));
      return clampTimelineTrack({ ...tr, durationSec: expandedDur }, nextDur);
    }
    return clampTimelineTrack(tr, nextDur);
  });
  return { config: nextConfig, tracks: nextTracks };
}

export function computeElementVisualStateAtTime(
  track: Pick<TimelineTrackItem, 'startSec' | 'durationSec' | 'fadeInSec' | 'fadeOutSec' | 'hidden'>,
  timeSec: number
): ElementVisualStateAtTime {
  if (track.hidden) {
    return {
      visible: false,
      opacityFactor: 0,
      phase: 'before',
      mediaTimeSec: 0,
    };
  }

  const startSec = Math.max(0, Number(track.startSec) || 0);
  const durationSec = Math.max(0.1, Number(track.durationSec) || 0.1);
  const endSec = startSec + durationSec;
  const t = Math.max(0, Number(timeSec) || 0);

  if (t < startSec - 0.001) {
    return {
      visible: false,
      opacityFactor: 0,
      phase: 'before',
      mediaTimeSec: 0,
    };
  }
  if (t > endSec + 0.001) {
    return {
      visible: false,
      opacityFactor: 0,
      phase: 'after',
      mediaTimeSec: durationSec,
    };
  }

  const elapsed = Math.max(0, t - startSec);
  const remaining = Math.max(0, endSec - t);
  const fadeIn = Math.max(0, Number(track.fadeInSec) || 0);
  const fadeOut = Math.max(0, Number(track.fadeOutSec) || 0);

  const inAlpha = fadeIn > 0.01 && elapsed < fadeIn ? Math.max(0, Math.min(1, elapsed / fadeIn)) : 1;
  const outAlpha =
    fadeOut > 0.01 && remaining < fadeOut ? Math.max(0, Math.min(1, remaining / fadeOut)) : 1;

  const opacityFactor = Math.round(Math.min(inAlpha, outAlpha) * 1000) / 1000;
  let phase: ElementVisualStateAtTime['phase'] = 'active';
  if (inAlpha < 1) phase = 'entering';
  else if (outAlpha < 1) phase = 'exiting';

  return {
    visible: true,
    opacityFactor,
    phase,
    mediaTimeSec: roundTimelineSec(elapsed),
  };
}

export function formatTimelineTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalTenths = Math.round(safe * 10);
  const mins = Math.floor(totalTenths / 600);
  const secs = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return `${mm}:${ss}.${tenths}`;
}

// The editor iframe and exported SCORM player run in separate browser contexts.
export function buildTimelineMediaSyncJs(): string {
  return `function syncMediaNode(rootEl, visible, mediaTimeSec, playing, seeking) {
    if (!rootEl) return;
    var nodes = [];
    if (rootEl.tagName === 'AUDIO' || rootEl.tagName === 'VIDEO') {
      nodes.push(rootEl);
    } else if (rootEl.querySelectorAll) {
      var found = rootEl.querySelectorAll('audio, video');
      for (var i = 0; i < found.length; i++) nodes.push(found[i]);
    }
    for (var j = 0; j < nodes.length; j++) {
      var m = nodes[j];
      try {
        if (!visible) {
          if (!m.paused) m.pause();
          continue;
        }
        // Correct drift sparingly during playback, but honor small manual seeks.
        var tolerance = playing && !seeking && !m.paused ? 0.45 : 0.001;
        var target = Math.max(0, mediaTimeSec);
        if (Number.isFinite(m.duration)) target = Math.min(target, m.duration);
        if (Math.abs(m.currentTime - target) > tolerance) {
          m.currentTime = target;
        }
        if (playing && m.paused) {
          var p = m.play();
          if (p && p.catch) p.catch(function () {});
        } else if (!playing && !m.paused) {
          m.pause();
        }
      } catch (e) {}
    }
  }`;
}

export function buildTimelinePlayerRuntimeJs(): string {
  return `/* SCORM Studio Timeline Player Runtime */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__SCORM_TIMELINE_PLAYER_BOOTED__) return;
  window.__SCORM_TIMELINE_PLAYER_BOOTED__ = true;

  var CFG_ID = '${TIMELINE_CFG_SCRIPT_ID}';
  var BAR_ID = '${TIMELINE_PLAYER_BAR_ID}';

  var state = {
    slideKey: '',
    config: { durationSec: 10, autoPlay: true, autoAdvance: false, showPlayerBar: true },
    tracks: [],
    currentTime: 0,
    playing: false,
    rafId: null,
    lastTickMs: 0,
    advancedTriggered: false,
    wasVisibleMap: Object.create(null),
    origStyleMap: typeof WeakMap !== 'undefined' ? new WeakMap() : null,
    barEl: null,
    playBtn: null,
    timeLabel: null,
    scrubTrack: null,
    scrubFill: null,
    scrubThumb: null
  };

  function fmt(sec) {
    var safe = Math.max(0, Number(sec) || 0);
    var totalTenths = Math.round(safe * 10);
    var mins = Math.floor(totalTenths / 600);
    var secs = Math.floor((totalTenths % 600) / 10);
    var tenths = totalTenths % 10;
    return (mins < 10 ? '0' : '') + mins + ':' + (secs < 10 ? '0' : '') + secs + '.' + tenths;
  }

  function rememberOrigStyle(el) {
    if (!el || !state.origStyleMap) return { opacity: '', visibility: '', pointerEvents: '', animation: '' };
    var prev = state.origStyleMap.get(el);
    if (!prev) {
      prev = {
        opacity: el.style.opacity || '',
        visibility: el.style.visibility || '',
        pointerEvents: el.style.pointerEvents || '',
        animation: el.style.animation || ''
      };
      state.origStyleMap.set(el, prev);
    }
    return prev;
  }

  function restoreElementStyle(el) {
    if (!el) return;
    if (state.origStyleMap) {
      var orig = state.origStyleMap.get(el);
      if (orig) {
        el.style.opacity = orig.opacity;
        el.style.visibility = orig.visibility;
        el.style.pointerEvents = orig.pointerEvents;
        state.origStyleMap.delete(el);
        return;
      }
    }
    el.style.opacity = '';
    el.style.visibility = '';
    el.style.pointerEvents = '';
  }

  function restoreAllManaged() {
    for (var i = 0; i < state.tracks.length; i++) {
      var t = state.tracks[i];
      try {
        var el = document.querySelector(t.selector);
        if (el) restoreElementStyle(el);
      } catch (e) {}
    }
  }

  function removeBar() {
    var old = document.getElementById(BAR_ID);
    if (old && old.parentNode) old.parentNode.removeChild(old);
    state.barEl = null;
    state.playBtn = null;
    state.timeLabel = null;
    state.scrubTrack = null;
    state.scrubFill = null;
    state.scrubThumb = null;
  }

  function findNextCourseBtn() {
    var sels = ['#next', '#next-button', '#nextBtn', '.next-btn', '.btn-next', '.button-next', '[data-nav="next"]', '[data-action="next"]', 'button[aria-label*="Tiếp" i]', 'button[aria-label*="Next" i]'];
    for (var i = 0; i < sels.length; i++) {
      var cand = document.querySelector(sels[i]);
      if (cand && !cand.disabled && !(cand.closest && cand.closest('[data-scorm-ui="1"]'))) {
        var cs = window.getComputedStyle(cand);
        if (cs.display !== 'none' && cs.visibility !== 'hidden') return cand;
      }
    }
    return null;
  }

  ${buildTimelineMediaSyncJs()}

  function applyTrackFrame(timeSec, seeking) {
    for (var i = 0; i < state.tracks.length; i++) {
      var tr = state.tracks[i];
      var el = null;
      try { el = document.querySelector(tr.selector); } catch (e) { el = null; }
      if (!el) continue;

      var orig = rememberOrigStyle(el);
      if (tr.hidden) {
        el.style.opacity = '0';
        el.style.visibility = 'hidden';
        el.style.pointerEvents = 'none';
        state.wasVisibleMap[tr.selector] = false;
        syncMediaNode(el, false, 0, false);
        continue;
      }

      var start = Math.max(0, Number(tr.startSec) || 0);
      var dur = Math.max(0.1, Number(tr.durationSec) || 0.1);
      var end = start + dur;
      var inWindow = timeSec >= start - 0.001 && timeSec <= end + 0.001;
      var wasVisible = Boolean(state.wasVisibleMap[tr.selector]);

      if (!inWindow) {
        el.style.opacity = '0';
        el.style.visibility = 'hidden';
        el.style.pointerEvents = 'none';
        state.wasVisibleMap[tr.selector] = false;
        syncMediaNode(el, false, 0, false);
      } else {
        var elapsed = Math.max(0, timeSec - start);
        var remaining = Math.max(0, end - timeSec);
        var fadeIn = Math.max(0, Number(tr.fadeInSec) || 0);
        var fadeOut = Math.max(0, Number(tr.fadeOutSec) || 0);
        var inAlpha = fadeIn > 0.01 && elapsed < fadeIn ? Math.max(0, Math.min(1, elapsed / fadeIn)) : 1;
        var outAlpha = fadeOut > 0.01 && remaining < fadeOut ? Math.max(0, Math.min(1, remaining / fadeOut)) : 1;
        var alpha = Math.min(inAlpha, outAlpha);

        var baseOpacity = orig.opacity !== '' ? parseFloat(orig.opacity) : 1;
        if (isNaN(baseOpacity)) baseOpacity = 1;

        el.style.visibility = orig.visibility && orig.visibility !== 'hidden' ? orig.visibility : 'visible';
        el.style.pointerEvents = orig.pointerEvents || 'auto';
        el.style.opacity = String(Math.round(baseOpacity * alpha * 1000) / 1000);

        if (!wasVisible && state.playing) {
          var csAnim = window.getComputedStyle(el).animationName;
          if (csAnim && csAnim !== 'none') {
            var savedAnim = el.style.animation;
            el.style.animation = 'none';
            void el.offsetWidth;
            el.style.animation = savedAnim || orig.animation || '';
          }
        }
        state.wasVisibleMap[tr.selector] = true;
        syncMediaNode(el, true, elapsed, state.playing, seeking);
      }
    }
    updateBarUi();
  }

  function updateBarUi() {
    if (!state.barEl) return;
    var dur = Math.max(0.5, state.config.durationSec || 10);
    var pct = Math.max(0, Math.min(100, (state.currentTime / dur) * 100));
    if (state.playBtn) {
      state.playBtn.textContent = state.playing ? '❚❚' : '▶';
      state.playBtn.setAttribute('aria-label', state.playing ? 'Tạm dừng' : 'Phát');
    }
    if (state.timeLabel) {
      state.timeLabel.textContent = fmt(state.currentTime) + ' / ' + fmt(dur);
    }
    if (state.scrubFill) state.scrubFill.style.width = pct.toFixed(2) + '%';
    if (state.scrubThumb) state.scrubThumb.style.left = pct.toFixed(2) + '%';
  }

  function ensureBar() {
    if (window.__SCORM_VISUAL_EDITOR__) {
      removeBar();
      return;
    }
    if (!state.config.showPlayerBar || state.tracks.length === 0) {
      removeBar();
      return;
    }
    if (state.barEl && document.body && document.body.contains(state.barEl)) {
      updateBarUi();
      return;
    }
    removeBar();
    if (!document.body) return;

    var bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.setAttribute('data-scorm-ui', '1');
    bar.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:2147483640;display:flex;align-items:center;gap:10px;width:min(640px,calc(100vw - 32px));padding:8px 14px;border-radius:10px;background:rgba(15,35,48,0.92);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.14);box-shadow:0 10px 28px rgba(0,0,0,0.32);color:#F1F5F9;font-family:system-ui,-apple-system,sans-serif;font-size:12px;';

    var playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.setAttribute('data-scorm-ui', '1');
    playBtn.style.cssText = 'width:30px;height:30px;border-radius:7px;border:none;background:#0097C7;color:#FFFFFF;font-weight:700;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;';

    var restartBtn = document.createElement('button');
    restartBtn.type = 'button';
    restartBtn.setAttribute('data-scorm-ui', '1');
    restartBtn.setAttribute('aria-label', 'Phát lại từ đầu');
    restartBtn.textContent = '↺';
    restartBtn.style.cssText = 'width:28px;height:28px;border-radius:6px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#E2E8F0;font-size:14px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;';

    var scrubTrack = document.createElement('div');
    scrubTrack.setAttribute('data-scorm-ui', '1');
    scrubTrack.style.cssText = 'position:relative;flex:1;height:8px;border-radius:4px;background:rgba(255,255,255,0.16);cursor:pointer;';

    var scrubFill = document.createElement('div');
    scrubFill.setAttribute('data-scorm-ui', '1');
    scrubFill.style.cssText = 'position:absolute;left:0;top:0;bottom:0;width:0%;border-radius:4px;background:#38BDF8;pointer-events:none;';

    var scrubThumb = document.createElement('div');
    scrubThumb.setAttribute('data-scorm-ui', '1');
    scrubThumb.style.cssText = 'position:absolute;top:50%;left:0%;width:13px;height:13px;border-radius:50%;background:#FFFFFF;border:2px solid #0097C7;transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 1px 4px rgba(0,0,0,0.4);';

    scrubTrack.appendChild(scrubFill);
    scrubTrack.appendChild(scrubThumb);

    var timeLabel = document.createElement('span');
    timeLabel.setAttribute('data-scorm-ui', '1');
    timeLabel.style.cssText = 'font-variant-numeric:tabular-nums;font-weight:600;color:#E2E8F0;white-space:nowrap;flex-shrink:0;';

    playBtn.addEventListener('click', function () {
      if (state.playing) pause();
      else {
        if (state.currentTime >= state.config.durationSec - 0.05) state.currentTime = 0;
        play();
      }
    });

    restartBtn.addEventListener('click', function () {
      state.currentTime = 0;
      state.advancedTriggered = false;
      state.wasVisibleMap = Object.create(null);
      play();
    });

    function seekFromPointer(clientX) {
      var rect = scrubTrack.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      var ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      state.currentTime = ratio * (state.config.durationSec || 10);
      state.advancedTriggered = false;
      applyTrackFrame(state.currentTime, true);
    }

    var dragging = false;
    scrubTrack.addEventListener('pointerdown', function (ev) {
      dragging = true;
      seekFromPointer(ev.clientX);
    });
    window.addEventListener('pointermove', function (ev) {
      if (!dragging) return;
      seekFromPointer(ev.clientX);
    });
    window.addEventListener('pointerup', function () {
      dragging = false;
    });

    bar.appendChild(playBtn);
    bar.appendChild(restartBtn);
    bar.appendChild(scrubTrack);
    bar.appendChild(timeLabel);
    document.body.appendChild(bar);

    state.barEl = bar;
    state.playBtn = playBtn;
    state.timeLabel = timeLabel;
    state.scrubTrack = scrubTrack;
    state.scrubFill = scrubFill;
    state.scrubThumb = scrubThumb;
    updateBarUi();
  }

  function tick(nowMs) {
    if (!state.playing) return;
    if (window.__SCORM_VISUAL_EDITOR__) {
      pause();
      return;
    }
    var dt = state.lastTickMs ? Math.min(0.1, Math.max(0, (nowMs - state.lastTickMs) / 1000)) : 0;
    state.lastTickMs = nowMs;
    state.currentTime += dt;
    var dur = Math.max(0.5, state.config.durationSec || 10);
    if (state.currentTime >= dur) {
      state.currentTime = dur;
      applyTrackFrame(state.currentTime);
      pause();
      if (state.config.autoAdvance && !state.advancedTriggered) {
        state.advancedTriggered = true;
        var nextBtn = findNextCourseBtn();
        if (nextBtn) {
          setTimeout(function () { nextBtn.click(); }, 180);
        } else if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'SCORM_STUDIO_BUTTON_NAV', direction: 'next' }, '*');
        }
      }
      return;
    }
    applyTrackFrame(state.currentTime);
    state.rafId = window.requestAnimationFrame(tick);
  }

  function play() {
    if (window.__SCORM_VISUAL_EDITOR__) return;
    if (state.rafId) window.cancelAnimationFrame(state.rafId);
    state.playing = true;
    state.lastTickMs = performance.now ? performance.now() : Date.now();
    applyTrackFrame(state.currentTime);
    state.rafId = window.requestAnimationFrame(tick);
    updateBarUi();
  }

  function pause() {
    state.playing = false;
    if (state.rafId) {
      window.cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    applyTrackFrame(state.currentTime);
    updateBarUi();
  }

  function resetAndStop() {
    state.playing = false;
    if (state.rafId) {
      window.cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    restoreAllManaged();
    state.tracks = [];
    state.wasVisibleMap = Object.create(null);
    removeBar();
  }

  function applySlide(slideKey, config, tracks) {
    if (window.__SCORM_VISUAL_EDITOR__) {
      resetAndStop();
      return;
    }
    var normalizedTracks = Array.isArray(tracks) ? tracks.filter(function (t) { return t && t.selector; }) : [];
    var sameSlide = state.slideKey === slideKey;
    if (!sameSlide) {
      restoreAllManaged();
      state.currentTime = 0;
      state.advancedTriggered = false;
      state.wasVisibleMap = Object.create(null);
    }
    state.slideKey = slideKey || '';
    state.config = Object.assign({ durationSec: 10, autoPlay: true, autoAdvance: false, showPlayerBar: true }, config || {});
    state.tracks = normalizedTracks;
    if (normalizedTracks.length === 0) {
      resetAndStop();
      return;
    }
    ensureBar();
    if (!sameSlide) {
      applyTrackFrame(0);
      if (state.config.autoPlay) {
        play();
      } else {
        pause();
      }
    } else {
      applyTrackFrame(state.currentTime);
    }
  }

  function bootStaticHtmlTimeline() {
    if (window.__SCORM_VISUAL_EDITOR__) return;
    var cfgNode = document.getElementById(CFG_ID);
    var cfg = null;
    if (cfgNode && cfgNode.textContent) {
      try { cfg = JSON.parse(cfgNode.textContent); } catch (e) { cfg = null; }
    }
    var nodes = document.querySelectorAll('[data-studio-tl-start]');
    if (!cfg && (!nodes || nodes.length === 0)) return;
    var tracks = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var sel = '';
      if (n.getAttribute('data-studio-insert-id')) {
        sel = '[data-studio-insert-id="' + n.getAttribute('data-studio-insert-id') + '"]';
      } else if (n.id) {
        sel = '#' + (window.CSS && CSS.escape ? CSS.escape(n.id) : n.id);
      } else {
        var uid = 'tl-' + i;
        n.setAttribute('data-studio-tl-uid', uid);
        sel = '[data-studio-tl-uid="' + uid + '"]';
      }
      var start = parseFloat(n.getAttribute('data-studio-tl-start') || '0') || 0;
      var endAttr = n.getAttribute('data-studio-tl-end');
      var end = endAttr !== null ? parseFloat(endAttr) : ((cfg && cfg.durationSec) || 10);
      if (isNaN(end)) end = (cfg && cfg.durationSec) || 10;
      tracks.push({
        selector: sel,
        startSec: Math.max(0, start),
        durationSec: Math.max(0.3, end - start),
        fadeInSec: Math.max(0, parseFloat(n.getAttribute('data-studio-tl-in') || '0.3') || 0),
        fadeOutSec: Math.max(0, parseFloat(n.getAttribute('data-studio-tl-out') || '0') || 0),
        hidden: n.getAttribute('data-studio-tl-hidden') === '1'
      });
    }
    applySlide('static:' + (window.location.pathname || 'index.html'), cfg || { durationSec: 10, autoPlay: true, autoAdvance: false, showPlayerBar: true }, tracks);
  }

  window.__SCORM_TIMELINE_PLAYER__ = {
    applySlide: applySlide,
    play: play,
    pause: pause,
    seek: function (sec) {
      state.currentTime = Math.max(0, Math.min(state.config.durationSec || 10, Number(sec) || 0));
      applyTrackFrame(state.currentTime, true);
    },
    resetAndStop: resetAndStop,
    bootStatic: bootStaticHtmlTimeline
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootStaticHtmlTimeline);
  } else {
    bootStaticHtmlTimeline();
  }
})();`;
}

export function applyTimelineToHtml(
  html: string,
  payload: { config: SlideTimelineConfig; tracks: TimelineTrackItem[] }
): string {
  const safeHtml = injectEffectsStyleIntoHtml(html);
  const $ = cheerio.load(safeHtml);
  const config = normalizeSlideTimelineConfig(payload.config);
  const normalizedTracks = (payload.tracks || []).map((t) => clampTimelineTrack(t, config.durationSec));

  // Clear stale timeline attributes only on elements no longer in normalizedTracks if desired,
  // or update all provided tracks cleanly
  const trackSelectors = new Set(normalizedTracks.map((t) => t.selector));
  $('[data-studio-tl-start]').each((_, node) => {
    const el = $(node);
    const insId = el.attr('data-studio-insert-id');
    const idAttr = el.attr('id');
    const matchesKnown =
      (insId && trackSelectors.has(`[data-studio-insert-id="${insId}"]`)) ||
      (idAttr && trackSelectors.has(`#${idAttr}`));
    if (!matchesKnown && normalizedTracks.length === 0) {
      el.removeAttr('data-studio-tl-start')
        .removeAttr('data-studio-tl-end')
        .removeAttr('data-studio-tl-in')
        .removeAttr('data-studio-tl-out')
        .removeAttr('data-studio-tl-hidden')
        .removeAttr('data-studio-tl-locked');
    }
  });

  for (const track of normalizedTracks) {
    const target = findCheerioTarget($, track.selector);
    if (!target || target.length === 0) continue;
    const endSec = roundTimelineSec(track.startSec + track.durationSec);
    target.attr('data-studio-tl-start', String(track.startSec));
    target.attr('data-studio-tl-end', String(endSec));
    target.attr('data-studio-tl-in', String(track.fadeInSec));
    target.attr('data-studio-tl-out', String(track.fadeOutSec));
    if (track.hidden) {
      target.attr('data-studio-tl-hidden', '1');
    } else {
      target.removeAttr('data-studio-tl-hidden');
    }
    if (track.locked) {
      target.attr('data-studio-tl-locked', '1');
    } else {
      target.removeAttr('data-studio-tl-locked');
    }
  }

  // Upsert config script & runtime script
  $(`#${TIMELINE_CFG_SCRIPT_ID}`).remove();
  $(`#${TIMELINE_RUNTIME_SCRIPT_ID}`).remove();

  const escapedJson = JSON.stringify(config).replace(/<\/script/gi, '<\\/script');
  const runtimeJs = buildTimelinePlayerRuntimeJs().replace(/<\/script/gi, '<\\/script');

  const scriptsMarkup = `\n<script id="${TIMELINE_CFG_SCRIPT_ID}" type="application/json">${escapedJson}</script>\n<script id="${TIMELINE_RUNTIME_SCRIPT_ID}">${runtimeJs}</script>\n`;
  if ($('body').length > 0) {
    $('body').append(scriptsMarkup);
  } else {
    $.root().append(scriptsMarkup);
  }

  return $.html();
}

export function extractTimelineFromHtml(html: string): {
  config: SlideTimelineConfig;
  tracks: TimelineTrackItem[];
} {
  const $ = cheerio.load(html);
  let config: SlideTimelineConfig = { ...DEFAULT_SLIDE_TIMELINE_CONFIG };
  const cfgRaw = $(`#${TIMELINE_CFG_SCRIPT_ID}`).html();
  if (cfgRaw && cfgRaw.trim()) {
    try {
      config = normalizeSlideTimelineConfig(JSON.parse(cfgRaw));
    } catch {
      config = { ...DEFAULT_SLIDE_TIMELINE_CONFIG };
    }
  }

  const tracks: TimelineTrackItem[] = [];
  $('[data-studio-tl-start]').each((idx, node) => {
    const el = $(node);
    const insId = el.attr('data-studio-insert-id');
    const idAttr = el.attr('id');
    const selector = insId
      ? `[data-studio-insert-id="${insId}"]`
      : idAttr
      ? `#${idAttr}`
      : `[data-studio-tl-idx="${idx}"]`;
    const startSec = parseFloat(el.attr('data-studio-tl-start') || '0') || 0;
    const endSec = parseFloat(el.attr('data-studio-tl-end') || String(config.durationSec)) || config.durationSec;
    const fadeInSec = parseFloat(el.attr('data-studio-tl-in') || '0.3');
    const fadeOutSec = parseFloat(el.attr('data-studio-tl-out') || '0');
    tracks.push(
      clampTimelineTrack(
        {
          selector,
          label: el.text().replace(/\s+/g, ' ').trim().slice(0, 32) || idAttr || 'Phần tử',
          kind: 'element',
          startSec,
          durationSec: Math.max(0.3, endSec - startSec),
          fadeInSec: Number.isFinite(fadeInSec) ? fadeInSec : 0.3,
          fadeOutSec: Number.isFinite(fadeOutSec) ? fadeOutSec : 0,
          hidden: el.attr('data-studio-tl-hidden') === '1',
          locked: el.attr('data-studio-tl-locked') === '1',
        },
        config.durationSec
      )
    );
  });

  return { config, tracks };
}
