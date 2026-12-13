import crypto from "node:crypto";
import fs from 'node:fs';
import path from 'node:path';

export const MAX_STUDIO_STORAGE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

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

export function assertStorageQuota(
  usedBytes: number,
  incomingBytes: number,
  quotaBytes: number = MAX_STUDIO_STORAGE_BYTES,
  freeDiskBytes?: number
) {
  if (usedBytes + incomingBytes > quotaBytes) {
    const usedMb = (usedBytes / (1024 * 1024)).toFixed(1);
    const maxGb = (quotaBytes / (1024 * 1024 * 1024)).toFixed(0);
    throw new Error(
      `Dung lượng vượt quá giới hạn tối đa ${maxGb} GB (đã dùng ${usedMb} MB). Hãy dọn dẹp bản chụp hoặc xóa bớt khóa học cũ.`
    );
  }
  if (freeDiskBytes !== undefined && freeDiskBytes < incomingBytes + 32 * 1024 * 1024) {
    throw new Error('Không đủ dung lượng trống trên ổ đĩa vật lý (cần thêm vùng an toàn 32 MB).');
  }
}

export function cleanupTempStorage(workspacesRoot: string, tmpUploadsDir?: string): number {
  let freed = 0;
  if (tmpUploadsDir && fs.existsSync(tmpUploadsDir)) {
    for (const name of fs.readdirSync(tmpUploadsDir)) {
      const full = path.join(tmpUploadsDir, name);
      freed += treeBytes(full);
      fs.rmSync(full, { recursive: true, force: true });
    }
  }
  if (fs.existsSync(workspacesRoot)) {
    for (const projName of fs.readdirSync(workspacesRoot)) {
      const projPath = path.join(workspacesRoot, projName);
      if (!fs.lstatSync(projPath).isDirectory()) continue;
      if (projName.startsWith('.restore-') || projName.startsWith('.previous-')) {
        freed += treeBytes(projPath);
        fs.rmSync(projPath, { recursive: true, force: true });
        continue;
      }
      for (const sub of fs.readdirSync(projPath)) {
        if (sub.startsWith('.restore-') || sub.startsWith('.previous-')) {
          const subPath = path.join(projPath, sub);
          freed += treeBytes(subPath);
          fs.rmSync(subPath, { recursive: true, force: true });
        }
      }
    }
  }
  return freed;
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
