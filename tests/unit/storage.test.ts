import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  treeBytes,
  restoreSnapshotSafely,
  safeSnapshotPath,
  MAX_STUDIO_STORAGE_BYTES,
  MAX_UPLOAD_BYTES,
  assertStorageQuota,
  cleanupTempStorage,
} from '../../src/core/storage.ts';
test('restore preserves previous workspace on indexing failure',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-'));try{
 const w=path.join(root,'content'), s=path.join(root,'snapshot');fs.mkdirSync(w);fs.mkdirSync(s);fs.writeFileSync(path.join(w,'a'),'old');fs.writeFileSync(path.join(s,'a'),'new');
 assert.throws(()=>restoreSnapshotSafely(s,w,()=>{throw Error('index failed')}),/index failed/);
 assert.equal(fs.readFileSync(path.join(w,'a'),'utf8'),'old');
 restoreSnapshotSafely(s,w,()=>{});assert.equal(fs.readFileSync(path.join(w,'a'),'utf8'),'new');assert.equal(treeBytes(w),3);
 assert.equal(safeSnapshotPath(root,s),s);assert.throws(()=>safeSnapshotPath(s,w));
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('enforces 2 GB storage quota and cleans stale temp staging folders', () => {
  assert.equal(MAX_STUDIO_STORAGE_BYTES, 2 * 1024 * 1024 * 1024);
  assert.equal(MAX_UPLOAD_BYTES, 2 * 1024 * 1024 * 1024);

  assert.doesNotThrow(() =>
    assertStorageQuota(1024 * 1024 * 1024, 512 * 1024 * 1024, MAX_STUDIO_STORAGE_BYTES)
  );
  assert.throws(
    () => assertStorageQuota(1900 * 1024 * 1024, 300 * 1024 * 1024, MAX_STUDIO_STORAGE_BYTES),
    /2 GB/
  );

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-clean-'));
  try {
    const ws = path.join(root, 'ws');
    const tmp = path.join(root, 'tmp');
    const prj = path.join(ws, 'prj-1');
    fs.mkdirSync(path.join(prj, '.restore-abc'), { recursive: true });
    fs.mkdirSync(path.join(prj, 'content'), { recursive: true });
    fs.mkdirSync(tmp, { recursive: true });
    fs.writeFileSync(path.join(prj, '.restore-abc', 'junk.bin'), '123456');
    fs.writeFileSync(path.join(prj, 'content', 'keep.txt'), 'ok');
    fs.writeFileSync(path.join(tmp, 'upload.zip'), 'abcdef');

    const freed = cleanupTempStorage(ws, tmp);
    assert.equal(freed, 12);
    assert.equal(fs.existsSync(path.join(prj, '.restore-abc')), false);
    assert.equal(fs.existsSync(path.join(tmp, 'upload.zip')), false);
    assert.equal(fs.existsSync(path.join(prj, 'content', 'keep.txt')), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

