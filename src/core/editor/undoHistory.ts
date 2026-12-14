import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface UndoEntryMeta {
  id: string;
  label: string;
  createdAt: string;
  modifiedOrDeleted: string[];
  createdFiles: string[];
  bytes: number;
}

export interface UndoIndexFile {
  undoStack: UndoEntryMeta[];
  redoStack: UndoEntryMeta[];
}

export interface UndoStatusSummary {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undoLabel?: string;
  redoLabel?: string;
}

export interface UndoCaptureContext {
  workspacePath: string;
  projectRoot: string;
  stagingDir: string;
  beforeFiles: Map<string, { size: number; mtimeMs: number }>;
  stagedSet: Set<string>;
}

export const MAX_UNDO_STEPS = 20;
export const MAX_UNDO_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_UNDO_TOTAL_BYTES = 250 * 1024 * 1024;

function normalizeRel(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function getUndoRoot(workspacePath: string): string {
  return path.join(path.dirname(path.resolve(workspacePath)), '.undo');
}

function getIndexPath(undoRoot: string): string {
  return path.join(undoRoot, 'index.json');
}

function getEntryFilesDir(undoRoot: string, entryId: string): string {
  return path.join(undoRoot, 'entries', entryId, 'files');
}

function getEntryDir(undoRoot: string, entryId: string): string {
  return path.join(undoRoot, 'entries', entryId);
}

function safeCopyFile(src: string, dest: string) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function pruneEmptyParentDirs(startDir: string, stopAtDir: string) {
  const stopResolved = path.resolve(stopAtDir);
  let curr = path.resolve(startDir);
  while (curr !== stopResolved && curr.startsWith(stopResolved + path.sep)) {
    try {
      const entries = fs.readdirSync(curr);
      if (entries.length === 0) {
        fs.rmdirSync(curr);
        curr = path.dirname(curr);
      } else {
        break;
      }
    } catch {
      break;
    }
  }
}

function computeDirBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const walk = (curr: string) => {
    for (const ent of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          // Ignore disappeared file
        }
      }
    }
  };
  walk(dirPath);
  return total;
}

export function collectWorkspaceFileMeta(
  workspacePath: string
): Map<string, { size: number; mtimeMs: number }> {
  const result = new Map<string, { size: number; mtimeMs: number }>();
  const root = path.resolve(workspacePath);
  if (!fs.existsSync(root)) return result;

  const walk = (curr: string, prefix: string) => {
    for (const ent of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, ent.name);
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(full, rel);
      } else if (ent.isFile()) {
        try {
          const st = fs.statSync(full);
          result.set(normalizeRel(rel), { size: st.size, mtimeMs: st.mtimeMs });
        } catch {
          // Ignore transient files
        }
      }
    }
  };
  walk(root, '');
  return result;
}

function readUndoIndex(undoRoot: string): UndoIndexFile {
  const idxPath = getIndexPath(undoRoot);
  if (!fs.existsSync(idxPath)) {
    return { undoStack: [], redoStack: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(idxPath, 'utf8')) as Partial<UndoIndexFile>;
    return {
      undoStack: Array.isArray(parsed.undoStack) ? parsed.undoStack : [],
      redoStack: Array.isArray(parsed.redoStack) ? parsed.redoStack : [],
    };
  } catch {
    return { undoStack: [], redoStack: [] };
  }
}

function writeUndoIndex(undoRoot: string, index: UndoIndexFile) {
  fs.mkdirSync(undoRoot, { recursive: true });
  fs.writeFileSync(getIndexPath(undoRoot), JSON.stringify(index, null, 2), 'utf8');
}

function removeEntryDir(undoRoot: string, entryId: string) {
  try {
    const dir = getEntryDir(undoRoot, entryId);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // Ignore cleanup errors
  }
}

function enforceStackBudgets(undoRoot: string, index: UndoIndexFile) {
  while (index.undoStack.length > MAX_UNDO_STEPS) {
    const removed = index.undoStack.shift();
    if (removed) removeEntryDir(undoRoot, removed.id);
  }
  while (index.redoStack.length > MAX_UNDO_STEPS) {
    const removed = index.redoStack.shift();
    if (removed) removeEntryDir(undoRoot, removed.id);
  }
  let totalBytes =
    index.undoStack.reduce((acc, e) => acc + (e.bytes || 0), 0) +
    index.redoStack.reduce((acc, e) => acc + (e.bytes || 0), 0);

  while (totalBytes > MAX_UNDO_TOTAL_BYTES && (index.undoStack.length > 1 || index.redoStack.length > 0)) {
    if (index.redoStack.length > 0) {
      const removed = index.redoStack.shift();
      if (removed) {
        totalBytes -= removed.bytes || 0;
        removeEntryDir(undoRoot, removed.id);
      }
    } else if (index.undoStack.length > 1) {
      const removed = index.undoStack.shift();
      if (removed) {
        totalBytes -= removed.bytes || 0;
        removeEntryDir(undoRoot, removed.id);
      }
    } else {
      break;
    }
  }
}

export function getUndoStatus(workspacePath: string): UndoStatusSummary {
  const undoRoot = getUndoRoot(workspacePath);
  const index = readUndoIndex(undoRoot);
  const topUndo = index.undoStack[index.undoStack.length - 1];
  const topRedo = index.redoStack[index.redoStack.length - 1];
  return {
    canUndo: index.undoStack.length > 0,
    canRedo: index.redoStack.length > 0,
    undoCount: index.undoStack.length,
    redoCount: index.redoStack.length,
    ...(topUndo ? { undoLabel: topUndo.label } : {}),
    ...(topRedo ? { redoLabel: topRedo.label } : {}),
  };
}

export function beginUndoCapture(
  workspacePath: string,
  targetHintPaths: string[] = []
): UndoCaptureContext {
  const resolvedWs = path.resolve(workspacePath);
  const undoRoot = getUndoRoot(resolvedWs);
  const stagingDir = path.join(undoRoot, `staging-${crypto.randomUUID()}`);
  const stagingFilesDir = path.join(stagingDir, 'files');
  const beforeFiles = collectWorkspaceFileMeta(resolvedWs);
  const hintSet = new Set(targetHintPaths.map((p) => normalizeRel(p)).filter(Boolean));
  const stagedSet = new Set<string>();

  fs.mkdirSync(stagingFilesDir, { recursive: true });

  for (const [relPath, meta] of beforeFiles.entries()) {
    const isHinted =
      hintSet.has(relPath) ||
      Array.from(hintSet).some((h) => relPath.startsWith(`${h}/`));
    if (meta.size <= MAX_UNDO_FILE_BYTES || isHinted) {
      const src = path.join(resolvedWs, relPath);
      const dest = path.join(stagingFilesDir, relPath);
      try {
        safeCopyFile(src, dest);
        stagedSet.add(relPath);
      } catch {
        // Skip unreadable transient file
      }
    }
  }

  return {
    workspacePath: resolvedWs,
    projectRoot: path.dirname(resolvedWs),
    stagingDir,
    beforeFiles,
    stagedSet,
  };
}

export function abortUndoCapture(capture: UndoCaptureContext | null | undefined) {
  if (!capture) return;
  try {
    if (fs.existsSync(capture.stagingDir)) {
      fs.rmSync(capture.stagingDir, { recursive: true, force: true });
    }
  } catch {
    // Ignore cleanup errors
  }
}

export function commitUndoCapture(
  capture: UndoCaptureContext,
  label: string
): UndoEntryMeta | null {
  const undoRoot = getUndoRoot(capture.workspacePath);
  const afterFiles = collectWorkspaceFileMeta(capture.workspacePath);
  const createdFiles: string[] = [];
  const modifiedOrDeleted: string[] = [];

  for (const relPath of afterFiles.keys()) {
    if (!capture.beforeFiles.has(relPath)) {
      createdFiles.push(relPath);
    }
  }

  const stagingFilesDir = path.join(capture.stagingDir, 'files');
  for (const [relPath, beforeMeta] of capture.beforeFiles.entries()) {
    const afterMeta = afterFiles.get(relPath);
    const changed =
      !afterMeta ||
      afterMeta.size !== beforeMeta.size ||
      Math.abs(afterMeta.mtimeMs - beforeMeta.mtimeMs) > 0.5;

    if (changed && capture.stagedSet.has(relPath)) {
      modifiedOrDeleted.push(relPath);
    } else if (capture.stagedSet.has(relPath)) {
      const stagedFile = path.join(stagingFilesDir, relPath);
      try {
        if (fs.existsSync(stagedFile)) {
          fs.rmSync(stagedFile, { force: true });
          pruneEmptyParentDirs(path.dirname(stagedFile), stagingFilesDir);
        }
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  if (createdFiles.length === 0 && modifiedOrDeleted.length === 0) {
    abortUndoCapture(capture);
    return null;
  }

  const entryId = `undo-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const targetEntryDir = getEntryDir(undoRoot, entryId);
  fs.mkdirSync(path.dirname(targetEntryDir), { recursive: true });
  fs.renameSync(capture.stagingDir, targetEntryDir);

  const bytes = computeDirBytes(targetEntryDir);
  const meta: UndoEntryMeta = {
    id: entryId,
    label,
    createdAt: new Date().toISOString(),
    modifiedOrDeleted,
    createdFiles,
    bytes,
  };

  const index = readUndoIndex(undoRoot);
  for (const oldRedo of index.redoStack) {
    removeEntryDir(undoRoot, oldRedo.id);
  }
  index.redoStack = [];
  index.undoStack.push(meta);
  enforceStackBudgets(undoRoot, index);
  writeUndoIndex(undoRoot, index);

  return meta;
}

function applyHistoryTransition(
  workspacePath: string,
  direction: 'undo' | 'redo'
): { applied: boolean; label?: string; status: UndoStatusSummary } {
  const resolvedWs = path.resolve(workspacePath);
  const undoRoot = getUndoRoot(resolvedWs);
  const index = readUndoIndex(undoRoot);
  const sourceStack = direction === 'undo' ? index.undoStack : index.redoStack;
  const targetStack = direction === 'undo' ? index.redoStack : index.undoStack;

  const entry = sourceStack.pop();
  if (!entry) {
    return { applied: false, status: getUndoStatus(resolvedWs) };
  }

  const inverseId = `${direction === 'undo' ? 'redo' : 'undo'}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const inverseEntryDir = getEntryDir(undoRoot, inverseId);
  const inverseFilesDir = path.join(inverseEntryDir, 'files');
  const inverseModifiedOrDeleted: string[] = [];
  const inverseCreatedFiles: string[] = [];
  fs.mkdirSync(inverseFilesDir, { recursive: true });

  const entryFilesDir = getEntryFilesDir(undoRoot, entry.id);

  try {
    // 1. Snapshot current workspace state for files affected by this transition
    for (const relPath of entry.createdFiles) {
      const wsTarget = path.join(resolvedWs, relPath);
      if (fs.existsSync(wsTarget) && fs.statSync(wsTarget).isFile()) {
        safeCopyFile(wsTarget, path.join(inverseFilesDir, relPath));
        inverseModifiedOrDeleted.push(relPath);
      }
    }

    for (const relPath of entry.modifiedOrDeleted) {
      const wsTarget = path.join(resolvedWs, relPath);
      if (fs.existsSync(wsTarget) && fs.statSync(wsTarget).isFile()) {
        safeCopyFile(wsTarget, path.join(inverseFilesDir, relPath));
        inverseModifiedOrDeleted.push(relPath);
      } else {
        inverseCreatedFiles.push(relPath);
      }
    }

    // 2. Apply transition to workspace: delete createdFiles and restore modifiedOrDeleted
    for (const relPath of entry.createdFiles) {
      const wsTarget = path.join(resolvedWs, relPath);
      if (fs.existsSync(wsTarget)) {
        fs.rmSync(wsTarget, { recursive: true, force: true });
        pruneEmptyParentDirs(path.dirname(wsTarget), resolvedWs);
      }
    }

    for (const relPath of entry.modifiedOrDeleted) {
      const savedFile = path.join(entryFilesDir, relPath);
      if (fs.existsSync(savedFile) && fs.statSync(savedFile).isFile()) {
        safeCopyFile(savedFile, path.join(resolvedWs, relPath));
      }
    }

    // 3. Commit inverse entry and discard consumed entry
    const inverseMeta: UndoEntryMeta = {
      id: inverseId,
      label: entry.label,
      createdAt: new Date().toISOString(),
      modifiedOrDeleted: inverseModifiedOrDeleted,
      createdFiles: inverseCreatedFiles,
      bytes: computeDirBytes(inverseEntryDir),
    };
    targetStack.push(inverseMeta);
    removeEntryDir(undoRoot, entry.id);
    enforceStackBudgets(undoRoot, index);
    writeUndoIndex(undoRoot, index);

    return {
      applied: true,
      label: entry.label,
      status: getUndoStatus(resolvedWs),
    };
  } catch (err) {
    removeEntryDir(undoRoot, inverseId);
    sourceStack.push(entry);
    throw err;
  }
}

export function applyWorkspaceUndo(workspacePath: string) {
  return applyHistoryTransition(workspacePath, 'undo');
}

export function applyWorkspaceRedo(workspacePath: string) {
  return applyHistoryTransition(workspacePath, 'redo');
}
