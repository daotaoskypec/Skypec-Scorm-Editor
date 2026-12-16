import test from 'node:test';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import {
  applyTimelineToHtml,
  buildTimelinePlayerRuntimeJs,
  clampSlideDurationSec,
  clampTimelineTrack,
  computeElementVisualStateAtTime,
  extractTimelineFromHtml,
  formatTimelineTime,
  resizeSlideTimelineDuration,
  TIMELINE_CFG_SCRIPT_ID,
  TIMELINE_RUNTIME_SCRIPT_ID,
} from '../../src/core/editor/timelineEngine.ts';
import {
  buildStudioOverridesRuntimeJs,
  createEmptySlideEntry,
  parseSlideOverrides,
  upsertSlideTimeline,
} from '../../src/core/editor/slideOverrides.ts';

test('clampTimelineTrack bounds start, duration, and fade durations inside slide duration', () => {
  const clamped = clampTimelineTrack(
    {
      selector: '#hero-title',
      label: 'Tiêu đề',
      kind: 'heading',
      startSec: 8,
      durationSec: 6,
      fadeInSec: 3,
      fadeOutSec: 3,
      hidden: false,
      locked: false,
    },
    10
  );

  assert.equal(clamped.startSec, 8);
  assert.equal(clamped.durationSec, 2);
  assert.ok(clamped.fadeInSec + clamped.fadeOutSec <= 2.01);
  assert.equal(clamped.fadeInSec, 1);
  assert.equal(clamped.fadeOutSec, 1);
});

test('resizeSlideTimelineDuration supports durations up to 3600s and stretches full-slide tracks', () => {
  assert.equal(clampSlideDurationSec(450), 450);
  assert.equal(clampSlideDurationSec(4000), 3600);

  const res = resizeSlideTimelineDuration(
    { durationSec: 10, autoPlay: true, autoAdvance: false, showPlayerBar: true },
    [
      {
        selector: '#bg',
        label: 'Nền slide',
        kind: 'element',
        startSec: 0,
        durationSec: 10,
        fadeInSec: 0,
        fadeOutSec: 0,
        hidden: false,
        locked: false,
      },
      {
        selector: '#badge',
        label: 'Nhãn phụ',
        kind: 'text',
        startSec: 1,
        durationSec: 4,
        fadeInSec: 0.3,
        fadeOutSec: 0,
        hidden: false,
        locked: false,
      },
    ],
    25
  );

  assert.equal(res.config.durationSec, 25);
  assert.equal(res.tracks[0].durationSec, 25);
  assert.equal(res.tracks[1].durationSec, 4);
});

test('computeElementVisualStateAtTime accurately resolves before, entering, active, exiting, after, and hidden', () => {
  const track = {
    startSec: 2,
    durationSec: 5,
    fadeInSec: 1,
    fadeOutSec: 1,
    hidden: false,
  };

  const before = computeElementVisualStateAtTime(track, 1.2);
  assert.equal(before.visible, false);
  assert.equal(before.phase, 'before');
  assert.equal(before.opacityFactor, 0);

  const entering = computeElementVisualStateAtTime(track, 2.5);
  assert.equal(entering.visible, true);
  assert.equal(entering.phase, 'entering');
  assert.equal(entering.opacityFactor, 0.5);
  assert.equal(entering.mediaTimeSec, 0.5);

  const active = computeElementVisualStateAtTime(track, 4.0);
  assert.equal(active.visible, true);
  assert.equal(active.phase, 'active');
  assert.equal(active.opacityFactor, 1);

  const exiting = computeElementVisualStateAtTime(track, 6.75);
  assert.equal(exiting.visible, true);
  assert.equal(exiting.phase, 'exiting');
  assert.equal(exiting.opacityFactor, 0.25);

  const after = computeElementVisualStateAtTime(track, 7.5);
  assert.equal(after.visible, false);
  assert.equal(after.phase, 'after');

  const hidden = computeElementVisualStateAtTime({ ...track, hidden: true }, 4.0);
  assert.equal(hidden.visible, false);
  assert.equal(hidden.opacityFactor, 0);
});

test('formatTimelineTime formats MM:SS.d consistently', () => {
  assert.equal(formatTimelineTime(0), '00:00.0');
  assert.equal(formatTimelineTime(4.26), '00:04.3');
  assert.equal(formatTimelineTime(65.4), '01:05.4');
});

test('applyTimelineToHtml injects data-studio-tl-* attributes and self-contained video player scripts idempotently', () => {
  const srcHtml = `<!doctype html><html><head><title>Lesson</title></head><body><h1 id="title">Xin chào</h1><p id="sub">Mô tả bài học</p></body></html>`;
  const updated = applyTimelineToHtml(srcHtml, {
    config: { durationSec: 12, autoPlay: true, autoAdvance: true, showPlayerBar: true },
    tracks: [
      {
        selector: '#title',
        label: 'Xin chào',
        kind: 'heading',
        startSec: 1.5,
        durationSec: 6.5,
        fadeInSec: 0.5,
        fadeOutSec: 0.4,
        hidden: false,
        locked: false,
      },
      {
        selector: '#sub',
        label: 'Mô tả',
        kind: 'text',
        startSec: 3,
        durationSec: 5,
        fadeInSec: 0.3,
        fadeOutSec: 0,
        hidden: true,
        locked: true,
      },
    ],
  });

  // Apply a second time to verify idempotency (no duplicate script tags)
  const twice = applyTimelineToHtml(updated, {
    config: { durationSec: 12, autoPlay: true, autoAdvance: true, showPlayerBar: true },
    tracks: [
      {
        selector: '#title',
        label: 'Xin chào',
        kind: 'heading',
        startSec: 1.5,
        durationSec: 6.5,
        fadeInSec: 0.5,
        fadeOutSec: 0.4,
        hidden: false,
        locked: false,
      },
    ],
  });

  assert.equal(twice.split(`id="${TIMELINE_CFG_SCRIPT_ID}"`).length - 1, 1);
  assert.equal(twice.split(`id="${TIMELINE_RUNTIME_SCRIPT_ID}"`).length - 1, 1);
  assert.ok(twice.includes('data-studio-tl-start="1.5"'));
  assert.ok(twice.includes('data-studio-tl-end="8"'));

  const extracted = extractTimelineFromHtml(updated);
  assert.equal(extracted.config.durationSec, 12);
  assert.equal(extracted.config.autoAdvance, true);
  assert.equal(extracted.tracks.length, 2);
  assert.equal(extracted.tracks[1].hidden, true);
  assert.equal(extracted.tracks[1].locked, true);
});

test('upsertSlideTimeline stores timeline metadata in studio-overrides and emits timeline runtime JS', () => {
  const store = { version: 1 as const, slides: { 'slide:intro': createEmptySlideEntry() } };
  upsertSlideTimeline(
    store,
    'slide:intro',
    { durationSec: 15, autoPlay: true, autoAdvance: false, showPlayerBar: true },
    [
      {
        selector: 'h1',
        label: 'Tiêu đề mở đầu',
        kind: 'heading',
        startSec: 1,
        durationSec: 8,
        fadeInSec: 0.4,
        fadeOutSec: 0.4,
        hidden: false,
        locked: false,
      },
    ]
  );

  const reparsed = parseSlideOverrides(JSON.stringify(store));
  assert.equal(reparsed.slides['slide:intro'].timelineConfig?.durationSec, 15);
  assert.equal(reparsed.slides['slide:intro'].transforms['h1'].timeline?.startSec, 1);

  const runtimeJs = buildStudioOverridesRuntimeJs(reparsed);
  assert.ok(runtimeJs.includes('__SCORM_TIMELINE_PLAYER__'));
  assert.ok(runtimeJs.includes('getSlideTimeline'));
  assert.ok(runtimeJs.includes('__scorm_timeline_bar'));
});

test('player seeks relative to clip start, including fine steps and backwards jumps', () => {
  const video = {
    tagName: 'VIDEO', style: { visibility: '' }, currentTime: 0, duration: 6, paused: true, readyState: 4,
  };
  const document = {
    readyState: 'loading',
    addEventListener() {},
    getElementById: () => null,
    querySelector: (selector: string) => selector === '#clip' ? video : null,
  };
  const player = runInNewContext(buildTimelinePlayerRuntimeJs() + '\nwindow.__SCORM_TIMELINE_PLAYER__', {
    window: {}, document,
  });
  player.applySlide('slide:1', { autoPlay: false, showPlayerBar: false, durationSec: 10 }, [
    { selector: '#clip', startSec: 3, durationSec: 4 },
  ]);
  for (const time of [5, 5.2, 6.5, 3.2]) {
    player.seek(time);
    assert.equal(video.currentTime, time - 3);
    assert.equal(video.style.visibility, 'visible');
    assert.equal(video.paused, true);
  }
  player.seek(7.5);
  assert.equal(video.style.visibility, 'hidden');
});
