import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  abortUndoCapture,
  applyWorkspaceRedo,
  applyWorkspaceUndo,
  beginUndoCapture,
  commitUndoCapture,
  getUndoStatus,
} from '../../src/core/editor/undoHistory.ts';

test('undoHistory captures file edits, creations, deletions, and renames with symmetric Undo and Redo', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'undo-history-'));
  try {
    const ws = path.join(root, 'content');
    fs.mkdirSync(path.join(ws, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'index.html'), '<h1>v1</h1>', 'utf8');
    fs.writeFileSync(path.join(ws, 'sub', 'keep.txt'), 'keep', 'utf8');
    fs.writeFileSync(path.join(ws, 'sub', 'remove.txt'), 'bye', 'utf8');

    assert.equal(getUndoStatus(ws).canUndo, false);

    // Step 1: edit index.html + create added/extra.js + delete sub/remove.txt
    const cap1 = beginUndoCapture(ws, ['sub/remove.txt']);
    fs.writeFileSync(path.join(ws, 'index.html'), '<h1>v2</h1>', 'utf8');
    fs.mkdirSync(path.join(ws, 'added'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'added', 'extra.js'), 'console.log(1)', 'utf8');
    fs.rmSync(path.join(ws, 'sub', 'remove.txt'));
    const entry1 = commitUndoCapture(cap1, 'Chỉnh sửa bài giảng');
    assert.ok(entry1);
    assert.equal(getUndoStatus(ws).canUndo, true);
    assert.equal(getUndoStatus(ws).undoLabel, 'Chỉnh sửa bài giảng');

    // Step 2: rename index.html -> page.html
    const cap2 = beginUndoCapture(ws, ['index.html']);
    fs.renameSync(path.join(ws, 'index.html'), path.join(ws, 'page.html'));
    const entry2 = commitUndoCapture(cap2, 'Đổi tên tệp');
    assert.ok(entry2);
    assert.equal(getUndoStatus(ws).undoCount, 2);

    // Undo step 2 (rename)
    const u2 = applyWorkspaceUndo(ws);
    assert.equal(u2.applied, true);
    assert.equal(u2.label, 'Đổi tên tệp');
    assert.equal(fs.existsSync(path.join(ws, 'page.html')), false);
    assert.equal(fs.readFileSync(path.join(ws, 'index.html'), 'utf8'), '<h1>v2</h1>');
    assert.equal(u2.status.canRedo, true);
    assert.equal(u2.status.redoLabel, 'Đổi tên tệp');

    // Undo step 1 (edit + delete)
    const u1 = applyWorkspaceUndo(ws);
    assert.equal(u1.applied, true);
    assert.equal(fs.readFileSync(path.join(ws, 'index.html'), 'utf8'), '<h1>v1</h1>');
    assert.equal(fs.readFileSync(path.join(ws, 'sub', 'remove.txt'), 'utf8'), 'bye');
    assert.equal(u1.status.canUndo, false);
    assert.equal(u1.status.redoCount, 2);

    // Redo step 1
    const r1 = applyWorkspaceRedo(ws);
    assert.equal(r1.applied, true);
    assert.equal(fs.readFileSync(path.join(ws, 'index.html'), 'utf8'), '<h1>v2</h1>');
    assert.equal(fs.existsSync(path.join(ws, 'sub', 'remove.txt')), false);

    // Redo step 2
    const r2 = applyWorkspaceRedo(ws);
    assert.equal(r2.applied, true);
    assert.equal(fs.existsSync(path.join(ws, 'index.html')), false);
    assert.equal(fs.readFileSync(path.join(ws, 'page.html'), 'utf8'), '<h1>v2</h1>');
    assert.equal(r2.status.canRedo, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('undoHistory ignores no-op mutations and cleans up aborted captures', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'undo-noop-'));
  try {
    const ws = path.join(root, 'content');
    fs.mkdirSync(ws, { recursive: true });
    fs.writeFileSync(path.join(ws, 'a.txt'), 'same', 'utf8');

    const capNoop = beginUndoCapture(ws);
    const noopEntry = commitUndoCapture(capNoop, 'Không đổi');
    assert.equal(noopEntry, null);
    assert.equal(getUndoStatus(ws).canUndo, false);

    const capAbort = beginUndoCapture(ws);
    assert.equal(fs.existsSync(capAbort.stagingDir), true);
    abortUndoCapture(capAbort);
    assert.equal(fs.existsSync(capAbort.stagingDir), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
