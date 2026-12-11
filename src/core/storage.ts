import crypto from "node:crypto";
import fs from 'node:fs';
import path from 'node:path';
export function treeBytes(root: string): number {
  if (!fs.existsSync(root)) return 0;
  const s = fs.lstatSync(root);
  if (s.isSymbolicLink()) return 0;
  if (s.isFile()) return s.size;
  if (!s.isDirectory()) return 0;
  return fs.readdirSync(root).reduce((n, name) => n + treeBytes(path.join(root,name)),0);
}
export function safeSnapshotPath(root: string, candidate: string): string {
  const base = fs.realpathSync(root);
  const target = fs.realpathSync(candidate);
  if (path.dirname(target) !== base || fs.lstatSync(candidate).isSymbolicLink() || !fs.statSync(target).isDirectory()) throw new Error('Đường dẫn bản chụp không hợp lệ');
  return target;
}

export function assertFreeSpace(root: string, bytes: number) {
  const disk = fs.statfsSync(root);
  if (disk.bavail * disk.bsize < bytes + 32 * 1024 * 1024) throw new Error('Không đủ dung lượng trống (cần thêm vùng an toàn 32 MB).');
}
// Stage before swapping. Keep old content until re-indexing succeeds.
export function restoreSnapshotSafely(snapshot: string, workspace: string, reindex: () => void) {
  const parent = path.dirname(workspace);
  assertFreeSpace(parent, treeBytes(snapshot));
  const id = crypto.randomUUID();
  const staged = path.join(parent, '.restore-' + id);
  const old = path.join(parent, '.previous-' + id);
  try {
    fs.cpSync(snapshot, staged, {recursive:true, mode:fs.constants.COPYFILE_FICLONE});
    fs.renameSync(workspace, old);
    try {
      fs.renameSync(staged, workspace);
      reindex();
    } catch (e) {
      fs.rmSync(workspace, {recursive:true,force:true});
      fs.renameSync(old, workspace);
      try { reindex(); } catch { /* preserve original failure */ }
      throw e;
    }
    fs.rmSync(old,{recursive:true,force:true});
  } finally { fs.rmSync(staged,{recursive:true,force:true}); }
}
