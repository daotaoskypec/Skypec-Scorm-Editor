import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StudioDatabase } from '../../src/database/db.ts';
import { indexWorkspaceToDb } from '../../src/core/importer/scormImporter.ts';
import {
  ACTIVE_SESSION_STORAGE_KEY,
  clearStudioSession,
  loadStudioSession,
  normalizePersistedSession,
  saveStudioSession,
  type StorageLike,
} from '../../src/core/session/sessionPersistence.ts';
import { cleanupTempStorage, recoverOrphanedWorkspaces } from '../../src/core/storage.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('sessionPersistence saves, loads, normalizes, and clears active studio session safely', () => {
  const storage = createMemoryStorage();
  assert.equal(loadStudioSession(storage), null);

  const saved = saveStudioSession(
    {
      projectId: 'prj-12345678',
      centerTab: 'visual',
      activeScoId: 'ITEM_1',
      leftTab: 'outline',
      rightTab: 'properties',
      bottomTab: 'timeline',
      bottomOpen: true,
    },
    storage
  );
  assert.ok(saved);
  assert.equal(saved.projectId, 'prj-12345678');

  const loaded = loadStudioSession(storage);
  assert.ok(loaded);
  assert.equal(loaded.projectId, 'prj-12345678');
  assert.equal(loaded.centerTab, 'visual');
  assert.equal(loaded.activeScoId, 'ITEM_1');
  assert.equal(loaded.leftTab, 'outline');
  assert.equal(loaded.rightTab, 'properties');
  assert.equal(loaded.bottomTab, 'timeline');
  assert.equal(loaded.bottomOpen, true);

  // Corrupted or unknown tabs fall back cleanly to valid defaults
  storage.setItem(
    ACTIVE_SESSION_STORAGE_KEY,
    JSON.stringify({
      projectId: 'prj-abc',
      centerTab: 'bogus_tab',
      leftTab: 'invalid',
      rightTab: 'invalid',
      bottomTab: 'invalid',
      bottomOpen: 'yes',
      activeScoId: '  ',
    })
  );
  const normalized = loadStudioSession(storage);
  assert.ok(normalized);
  assert.equal(normalized.projectId, 'prj-abc');
  assert.equal(normalized.centerTab, 'player');
  assert.equal(normalized.leftTab, 'explorer');
  assert.equal(normalized.rightTab, 'simulator');
  assert.equal(normalized.bottomTab, 'runtime');
  assert.equal(normalized.bottomOpen, true);
  assert.equal(normalized.activeScoId, null);

  // Invalid JSON or missing projectId yields null
  storage.setItem(ACTIVE_SESSION_STORAGE_KEY, '{bad-json');
  assert.equal(loadStudioSession(storage), null);
  assert.equal(normalizePersistedSession({ centerTab: 'player' }), null);

  clearStudioSession(storage);
  assert.equal(loadStudioSession(storage), null);
});

test('recoverOrphanedWorkspaces restores valid workspace folders missing from SQLite index', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorm-recover-ws-'));
  const db = new StudioDatabase(path.join(tmpDir, 'test.sqlite'));
  try {
    const workspacesRoot = path.join(tmpDir, 'workspaces');
    const orphanContent = path.join(workspacesRoot, 'prj-deadbeef', 'content');
    const orphanBackups = path.join(workspacesRoot, 'prj-deadbeef', 'backups');
    fs.mkdirSync(orphanContent, { recursive: true });
    fs.mkdirSync(orphanBackups, { recursive: true });
    fs.writeFileSync(
      path.join(orphanContent, 'imsmanifest.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="REC_1" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG_1"><organization identifier="ORG_1"><title>Khóa học Khôi phục</title><item identifier="SCO_1" identifierref="RES_1"><title>Bài 1</title></item></organization></organizations>
  <resources><resource identifier="RES_1" type="webcontent" adlcp:scormtype="sco" href="index.html"><file href="index.html"/></resource></resources>
</manifest>`,
      'utf8'
    );
    fs.writeFileSync(path.join(orphanContent, 'index.html'), '<!doctype html><html><body><h1>Restored</h1></body></html>', 'utf8');
    fs.writeFileSync(path.join(orphanBackups, 'original_backup.zip'), Buffer.from('PK'));

    // Non-SCORM/empty directory must be skipped
    const emptyContent = path.join(workspacesRoot, 'prj-00000000', 'content');
    fs.mkdirSync(emptyContent, { recursive: true });
    fs.writeFileSync(path.join(emptyContent, 'readme.txt'), 'not scorm');

    const count = recoverOrphanedWorkspaces(db, workspacesRoot, indexWorkspaceToDb);
    assert.equal(count, 1);

    const recovered = db.getProjectRow('prj-deadbeef');
    assert.ok(recovered);
    assert.equal(recovered.name, 'Khóa học Khôi phục');
    assert.equal(db.getProjectRow('prj-00000000'), null);

    // Running again is idempotent
    assert.equal(recoverOrphanedWorkspaces(db, workspacesRoot, indexWorkspaceToDb), 0);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('cleanupTempStorage preserves recent temp uploads when maxTempAgeMs is set', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorm-cleanup-age-'));
  try {
    const workspacesRoot = path.join(tmpDir, 'workspaces');
    const uploadsDir = path.join(tmpDir, 'tmp-uploads');
    fs.mkdirSync(workspacesRoot, { recursive: true });
    fs.mkdirSync(uploadsDir, { recursive: true });

    const recentFile = path.join(uploadsDir, 'recent.zip');
    const staleFile = path.join(uploadsDir, 'stale.zip');
    fs.writeFileSync(recentFile, 'recent-payload');
    fs.writeFileSync(staleFile, 'stale-payload-12345');

    const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000);
    fs.utimesSync(staleFile, threeHoursAgo, threeHoursAgo);

    const freedPartial = cleanupTempStorage(workspacesRoot, uploadsDir, 60 * 60 * 1000);
    assert.ok(freedPartial > 0);
    assert.equal(fs.existsSync(staleFile), false);
    assert.equal(fs.existsSync(recentFile), true);

    cleanupTempStorage(workspacesRoot, uploadsDir, 0);
    assert.equal(fs.existsSync(recentFile), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
