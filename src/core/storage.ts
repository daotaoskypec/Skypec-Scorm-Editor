import type { StudioDatabase } from '../database/db.ts';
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

export function cleanupTempStorage(
  workspacesRoot: string,
  tmpUploadsDir?: string,
  maxTempAgeMs = 0
): number {
  let freed = 0;
  const cutoffMs = maxTempAgeMs > 0 ? Date.now() - maxTempAgeMs : Number.POSITIVE_INFINITY;
  if (tmpUploadsDir && fs.existsSync(tmpUploadsDir)) {
    for (const name of fs.readdirSync(tmpUploadsDir)) {
      const full = path.join(tmpUploadsDir, name);
      if (maxTempAgeMs > 0) {
        try {
          const st = fs.statSync(full);
          if (st.mtimeMs >= cutoffMs) continue;
        } catch {
          continue;
        }
      }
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

export function recoverOrphanedWorkspaces(
  db: StudioDatabase,
  workspacesRoot: string,
  indexFn: (params: {
    db: StudioDatabase;
    projectId: string;
    name: string;
    workspacePath: string;
    backupZipPath: string;
    sourceType: 'zip' | 'folder' | 'fixture';
  }) => unknown
): number {
  if (!fs.existsSync(workspacesRoot)) return 0;
  let recovered = 0;
  const knownIds = new Set(db.listProjects().map((p) => p.id));
  for (const item of fs.readdirSync(workspacesRoot, { withFileTypes: true })) {
    if (!item.isDirectory() || !/^prj-[a-z0-9-]+$/i.test(item.name)) continue;
    if (knownIds.has(item.name)) continue;
    const projDir = path.join(workspacesRoot, item.name);
    const contentDir = path.join(projDir, 'content');
    if (!fs.existsSync(contentDir)) continue;
    try {
      if (fs.lstatSync(projDir).isSymbolicLink() || fs.lstatSync(contentDir).isSymbolicLink()) continue;
      const entries = fs.readdirSync(contentDir, { recursive: true, withFileTypes: true });
      if (entries.some((e) => e.isSymbolicLink())) continue;
      if (!entries.some((e) => e.isFile() && /^(imsmanifest\.xml|.*\.html?)$/i.test(e.name))) continue;
      const backupZipPath = path.join(projDir, 'backups', 'original_backup.zip');
      indexFn({
        db,
        projectId: item.name,
        name: '',
        workspacePath: contentDir,
        backupZipPath: fs.existsSync(backupZipPath) ? backupZipPath : '',
        sourceType: 'zip',
      });
      recovered += 1;
    } catch (error) {
      console.warn('Không thể khôi phục workspace dự án:', item.name, error);
    }
  }
  return recovered;
}

// Older reindexes removed version rows via ON DELETE CASCADE. Reattach only
// Studio snapshot directories. Never replace existing labels or course files.
export function recoverSnapshotIndex(db: StudioDatabase, workspacesRoot: string) {
  const insert = db.db.prepare(
    `INSERT INTO project_versions (id, project_id, label, kind, file_count, snapshot_dir, created_at)
     VALUES (?, ?, ?, 'recovered', ?, ?, ?) ON CONFLICT(id) DO NOTHING`
  );
  for (const project of db.listProjects()) {
    const root = path.join(workspacesRoot, project.id, 'snapshots');
    if (!fs.existsSync(root)) continue;
    try {
      if (fs.lstatSync(root).isSymbolicLink() || fs.lstatSync(path.dirname(root)).isSymbolicLink()) continue;
      const known = new Set(db.listVersions(project.id).map(v => path.resolve(v.snapshotDir)));
      for (const item of fs.readdirSync(root, { withFileTypes: true })) {
        if (!item.isDirectory() || !/^snap-(?:\d{13}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i.test(item.name)) continue;
        const dir = path.resolve(root, item.name);
        if (known.has(dir)) continue;
        const entries = fs.readdirSync(dir, { recursive: true, withFileTypes: true });
        if (entries.some(e => e.isSymbolicLink()) || !entries.some(e => e.isFile() && /^(imsmanifest\.xml|.*\.html?)$/i.test(e.name))) continue;
        const count = entries.filter(e => e.isFile()).length;
        insert.run(item.name, project.id, 'Bản chụp tìm lại · ' + item.name.slice(5, 13), count, dir, fs.statSync(dir).mtime.toISOString());
      }
    } catch (error) {
      console.warn('Không thể đọc bản chụp của dự án', project.id, error);
    }
  }
}
