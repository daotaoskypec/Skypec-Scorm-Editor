import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {treeBytes,restoreSnapshotSafely,safeSnapshotPath} from '../../src/core/storage.ts';
test('restore preserves previous workspace on indexing failure',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-'));try{
 const w=path.join(root,'content'), s=path.join(root,'snapshot');fs.mkdirSync(w);fs.mkdirSync(s);fs.writeFileSync(path.join(w,'a'),'old');fs.writeFileSync(path.join(s,'a'),'new');
 assert.throws(()=>restoreSnapshotSafely(s,w,()=>{throw Error('index failed')}),/index failed/);
 assert.equal(fs.readFileSync(path.join(w,'a'),'utf8'),'old');
 restoreSnapshotSafely(s,w,()=>{});assert.equal(fs.readFileSync(path.join(w,'a'),'utf8'),'new');assert.equal(treeBytes(w),3);
 assert.equal(safeSnapshotPath(root,s),s);assert.throws(()=>safeSnapshotPath(s,w));
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
