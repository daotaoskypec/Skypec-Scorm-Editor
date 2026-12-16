const VAULT_DB_NAME = 'scorm-studio-vault-v1';
const VAULT_STORE_NAME = 'projects';
export const MAX_VAULT_PROJECT_BYTES = 150 * 1024 * 1024; // 150 MB safe browser IndexedDB limit per package

export interface VaultProjectRecord {
  projectId: string;
  name: string;
  courseTitle: string;
  scormVersion: string;
  sourceType: 'zip' | 'folder' | 'fixture';
  sizeBytes: number;
  updatedAt: string;
  zipBlob: Blob;
}

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(VAULT_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(VAULT_STORE_NAME)) {
          db.createObjectStore(VAULT_STORE_NAME, { keyPath: 'projectId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveProjectToVault(record: VaultProjectRecord): Promise<boolean> {
  if (!record.projectId || record.zipBlob.size === 0 || record.zipBlob.size > MAX_VAULT_PROJECT_BYTES) {
    return false;
  }
  const db = await openVaultDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VAULT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VAULT_STORE_NAME);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function removeProjectFromVault(projectId: string): Promise<void> {
  if (!projectId) return;
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(VAULT_STORE_NAME, 'readwrite');
      tx.objectStore(VAULT_STORE_NAME).delete(projectId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function listVaultProjects(): Promise<VaultProjectRecord[]> {
  const db = await openVaultDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VAULT_STORE_NAME, 'readonly');
      const req = tx.objectStore(VAULT_STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as VaultProjectRecord[]) : [];
        db.close();
        resolve(
          rows.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
        );
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

export async function syncProjectZipSnapshotToVault(project: {
  id: string;
  name: string;
  courseTitle: string;
  scormVersion: string;
  sourceType: 'zip' | 'folder' | 'fixture';
  totalSizeBytes: number;
}): Promise<boolean> {
  if (!hasIndexedDb() || typeof fetch !== 'function') return false;
  if (project.totalSizeBytes > MAX_VAULT_PROJECT_BYTES) return false;
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/export-zip`);
    if (!res.ok) return false;
    if (!res.headers.get('content-type')?.includes('application/zip')) return false;
    const blob = await res.blob();
    if (blob.size <= 0 || blob.size > MAX_VAULT_PROJECT_BYTES) return false;
    const sig = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    if (sig[0] !== 80 || sig[1] !== 75 || sig[2] !== 3 || sig[3] !== 4) return false;
    return await saveProjectToVault({
      projectId: project.id,
      name: project.name,
      courseTitle: project.courseTitle,
      scormVersion: project.scormVersion,
      sourceType: project.sourceType,
      sizeBytes: blob.size,
      updatedAt: new Date().toISOString(),
      zipBlob: blob,
    });
  } catch {
    return false;
  }
}

const scheduledVaultTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function scheduleVaultSnapshotSync(project: {
  id: string;
  name: string;
  courseTitle: string;
  scormVersion: string;
  sourceType: 'zip' | 'folder' | 'fixture';
  totalSizeBytes: number;
}, delayMs = 1500): void {
  if (!hasIndexedDb()) return;
  const existing = scheduledVaultTimers.get(project.id);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    scheduledVaultTimers.delete(project.id);
    void syncProjectZipSnapshotToVault(project);
  }, delayMs);
  scheduledVaultTimers.set(project.id, timer);
}
