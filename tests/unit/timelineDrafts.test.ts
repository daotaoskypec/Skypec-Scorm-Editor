import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SLIDE_TIMELINE_CONFIG } from '../../src/core/editor/timelineEngine.ts';
import type { SlideTimelineData } from '../../src/shared/types.ts';
import { hasPendingEdits, useStudioStore, type ActiveProjectData } from '../../src/store/useStudioStore.ts';

const project: ActiveProjectData = {
  project: { id: 'course' } as ActiveProjectData['project'],
  files: [], manifest: null, rawManifestXml: '', vendor: null, textSegments: [],
  mediaAssets: [], quizItems: [], versions: [], learners: [], latestValidation: null,
};
const state = useStudioStore.getState;
function slide(slideKey: string): SlideTimelineData {
  return {
    filePath: 'index.html', slideKey, config: DEFAULT_SLIDE_TIMELINE_CONFIG,
    tracks: [{
      selector: '#image', label: 'Ảnh', kind: 'image', startSec: 0, durationSec: 3,
      fadeInSec: 0, fadeOutSec: 0, hidden: false, locked: false,
    }],
  };
}
function move(startSec: number) {
  state().updateTimelineDraft(draft => {
    draft.tracks[0].startSec = startSec;
    return draft;
  }, { immediateUndo: true });
}

test('timeline undo, slide switching and retry keep all unsaved timings', async t => {
  const initial = state();
  t.after(() => useStudioStore.setState(initial, true));
  useStudioStore.setState({ activeProject: project, bottomTab: 'timeline', bottomOpen: true });
  state().setTimelineContext(slide('slide:1'));
  move(0);
  assert.equal(state().timelineUndoStack.length, 0);
  move(1.8);
  await state().performUndo();
  assert.equal(hasPendingEdits(state()), false);
  await state().performRedo();
  state().setTimelineContext(slide('slide:2'));
  assert.equal(hasPendingEdits(state()), true);
  assert.equal(await state().undoWorkspace(), false);
  assert.equal(await state().redoWorkspace(), false);
  move(2.5);
  state().setTimelineContext(slide('slide:1'));
  assert.equal(state().timelineDraft?.tracks[0].startSec, 1.8);

  const posted: number[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const draft: SlideTimelineData = JSON.parse(String(init.body));
    posted.push(draft.tracks[0].startSec);
    if (posted.length === 2) return Response.json({ error: 'save failed' }, { status: 500 });
    return Response.json({ ...draft, payload: project });
  });
  const first = await state().flushPendingEdits('course');
  assert.equal(first.ok, false);
  assert.equal(hasPendingEdits(state()), true);
  assert.equal((await state().flushPendingEdits('course')).ok, true);
  assert.deepEqual(posted, [2.5, 1.8, 1.8]);
  assert.equal(hasPendingEdits(state()), false);
});

test('visual editing starts with more slide space and keeps the player viewport independent', t => {
  const initial = state();
  t.after(() => useStudioStore.setState(initial, true));
  useStudioStore.setState({ activeProject: project, centerTab: 'player', bottomTab: 'runtime', bottomOpen: true });
  state().setViewportSize('mobile');
  state().setCenterTab('visual');
  assert.equal(state().bottomTab, 'timeline');
  assert.equal(state().bottomOpen, false);
  assert.equal(state().editorView, 'auto');

  state().setTimelineContext(slide('slide:1'));
  move(1.5);
  state().setBottomTab('timeline');
  state().setEditorView('16:9');
  state().setCenterTab('player');
  assert.equal(state().viewportSize, 'mobile');
  state().setCenterTab('visual');
  assert.equal(state().editorView, '16:9');
  assert.equal(state().bottomOpen, true);

  state().setTimelinePlaying(true);
  state().setBottomOpen(false);
  assert.equal(state().timelinePlaying, false);
  assert.equal(state().timelineDraft?.tracks[0].startSec, 1.5);
  assert.equal(hasPendingEdits(state()), true);
});
