import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { StudioDatabase } from '../../src/database/db.ts';
import { importScormZipBuffer } from '../../src/core/importer/scormImporter.ts';
import { exportWorkspaceAsZip } from '../../src/core/exporter/scormExporter.ts';
import { buildScorm12FixtureZip } from '../../src/fixtures/fixtureGenerator.ts';
import { applyTextEditsToHtml } from '../../src/core/editor/contentExtractor.ts';
import { updateManifestPathsAfterFileChange } from '../../src/core/manifest/manifestParser.ts';
import { planScorm12Repair } from '../../src/core/validator/autoRepair.ts';

test('end-to-end ZIP import -> edit HTML -> export clean ZIP -> re-import preserves edit and keeps original backup intact', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorm-studio-test-'));
  try {
    const db = new StudioDatabase(path.join(tmpDir, 'test.sqlite'));
    const workspacesRoot = path.join(tmpDir, 'workspaces');
    fs.mkdirSync(workspacesRoot, { recursive: true });

    const originalZip = await buildScorm12FixtureZip();
    const imported = await importScormZipBuffer({
      db,
      workspacesRoot,
      zipBuffer: originalZip,
      originalFileName: 'fixture12.zip',
      sourceType: 'zip',
    });

    assert.equal(imported.project.scormVersion, '1.2');
    assert.equal(imported.project.scoCount, 2);

    const row = db.getProjectRow(imported.project.id)!;
    assert.ok(fs.existsSync(row.backupZipPath));

    // Edit sco1/index.html on disk
    const sco1Path = path.join(row.workspacePath, 'sco1/index.html');
    const htmlBefore = fs.readFileSync(sco1Path, 'utf8');
    const { updatedHtml } = applyTextEditsToHtml(htmlBefore, [
      {
        selector: '[data-edit-id="sco1-title"]',
        originalText: 'Quy trình tiếp cận và bảo vệ an toàn khi tra nạp nhiên liệu',
        newText: 'Quy trình An toàn Tra nạp Cập nhật 2026',
      },
    ]);
    fs.writeFileSync(sco1Path, updatedHtml, 'utf8');

    // Export clean ZIP
    const exported = await exportWorkspaceAsZip({
      workspaceContentDir: row.workspacePath,
      manifestRelPath: row.manifestPath,
    });
    assert.ok(exported.fileCount >= 5);

    const outZip = await JSZip.loadAsync(exported.buffer);
    assert.ok(outZip.files['imsmanifest.xml'], 'imsmanifest.xml must exist at root of exported ZIP');
    assert.equal(outZip.files['original_backup.zip'], undefined);

    // Re-import exported ZIP
    const reimported = await importScormZipBuffer({
      db,
      workspacesRoot,
      zipBuffer: exported.buffer,
      originalFileName: 'exported.zip',
      sourceType: 'zip',
    });

    const reRow = db.getProjectRow(reimported.project.id)!;
    const reHtml = fs.readFileSync(path.join(reRow.workspacePath, 'sco1/index.html'), 'utf8');
    assert.ok(reHtml.includes('Quy trình An toàn Tra nạp Cập nhật 2026'));

    // Original backup remains untouched
    const origBackupZip = await JSZip.loadAsync(fs.readFileSync(row.backupZipPath));
    const origSco1 = await origBackupZip.files['sco1/index.html'].async('string');
    assert.ok(origSco1.includes('Quy trình tiếp cận và bảo vệ an toàn khi tra nạp nhiên liệu'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SCORM 1.2 auto-repair and file deletion cleanup produce zero-error exportable ZIP', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorm-repair-export-'));
  try {
    const db = new StudioDatabase(path.join(tmpDir, 'test.sqlite'));
    const workspacesRoot = path.join(tmpDir, 'workspaces');
    fs.mkdirSync(workspacesRoot, { recursive: true });

    const originalZip = await buildScorm12FixtureZip();
    const imported = await importScormZipBuffer({
      db,
      workspacesRoot,
      zipBuffer: originalZip,
      originalFileName: 'fixture12.zip',
      sourceType: 'zip',
    });
    const row = db.getProjectRow(imported.project.id)!;

    // Create a broken manifest (bare isvisible + deleted asset entry)
    const mPath = path.join(row.workspacePath, 'imsmanifest.xml');
    let brokenXml = fs.readFileSync(mPath, 'utf8');
    brokenXml = brokenXml
      .replace('isvisible="true"', 'isvisible')
      .replace('<file href="sco1/index.html"/>', '<file href="sco1/index.html"/><file href="assets/ghost.png"/>');
    fs.writeFileSync(mPath, brokenXml, 'utf8');

    // Run auto-repair
    const plan = planScorm12Repair(row.workspacePath, row.manifestPath);
    assert.ok(plan.changes.has('imsmanifest.xml'));
    for (const [rel, txt] of plan.changes) {
      fs.writeFileSync(path.join(row.workspacePath, rel), txt, 'utf8');
    }

    // Delete an actual file and update manifest paths
    const extraFile = path.join(row.workspacePath, 'assets/temp-to-delete.txt');
    fs.mkdirSync(path.dirname(extraFile), { recursive: true });
    fs.writeFileSync(extraFile, 'delete me', 'utf8');
    const repairedManifest = fs.readFileSync(mPath, 'utf8');
    const cleanedManifest = updateManifestPathsAfterFileChange(repairedManifest, 'imsmanifest.xml', {
      deletedPaths: ['assets/temp-to-delete.txt'],
    });
    fs.writeFileSync(mPath, cleanedManifest, 'utf8');
    fs.rmSync(extraFile, { force: true });

    const exported = await exportWorkspaceAsZip({
      workspaceContentDir: row.workspacePath,
      manifestRelPath: row.manifestPath,
    });
    const outZip = await JSZip.loadAsync(exported.buffer);
    const outXml = await outZip.files['imsmanifest.xml'].async('string');
    assert.ok(outXml.includes('isvisible="true"'));
    assert.ok(!outXml.includes('ghost.png'));
    assert.ok(!outXml.includes('temp-to-delete.txt'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
