import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { StudioDatabase } from '../../src/database/db.ts';
import { recoverSnapshotIndex } from '../../src/core/storage.ts';
import { importScormZipBuffer, indexWorkspaceToDb } from '../../src/core/importer/scormImporter.ts';
import { exportWorkspaceAsZip } from '../../src/core/exporter/scormExporter.ts';
import { buildScorm12FixtureZip } from '../../src/fixtures/fixtureGenerator.ts';
import {
  applyDynamicTextPatchToContent,
  applyTextEditsToDataFile,
  applyTextEditsToHtml,
  applyVisualPatchToHtml,
} from '../../src/core/editor/contentExtractor.ts';
import {
  extractQuizItemsFromFile,
  mergeUpdatedQuestionsByIdIntoCourseData,
  saveQuizItemsToContent,
} from '../../src/core/quiz/quizEngine.ts';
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

test('SPA SCORM package roundtrip: HTML visual patch, JS/JSON data edits, and quiz updates persist inside exported ZIP', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorm-spa-roundtrip-'));
  try {
    const db = new StudioDatabase(path.join(tmpDir, 'test.sqlite'));
    const workspacesRoot = path.join(tmpDir, 'workspaces');
    fs.mkdirSync(workspacesRoot, { recursive: true });

    const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="SPA_GT083" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG_SPA">
    <organization identifier="ORG_SPA">
      <title>Khóa SPA An toàn</title>
      <item identifier="ITEM_SPA" identifierref="RES_SPA" isvisible="true">
        <title>Bài học SPA</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_SPA" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
      <file href="data/course-data.js"/>
      <file href="data/course-data.json"/>
      <file href="data/quiz-20.json"/>
    </resource>
  </resources>
</manifest>`;

    const courseDataObj = {
      course_id: 'SPA01',
      pass_mark: 80,
      theory: [{ id: 'T01', title: 'Slide Lý thuyết Gốc', body: 'Nội dung slide động ban đầu' }],
      modules: [
        {
          id: 'M01',
          theory: [{ id: 'T01', title: 'Slide Lý thuyết Gốc', body: 'Nội dung slide động ban đầu' }],
          questions: [{ id: 'Q01', stem: 'Câu hỏi kiểm tra ban đầu?', options: ['Sai', 'Đúng'], correct_index: 1 }],
        },
      ],
      questions: [{ id: 'Q01', stem: 'Câu hỏi kiểm tra ban đầu?', options: ['Sai', 'Đúng'], correct_index: 1 }],
    };

    const zip = new JSZip();
    zip.file('imsmanifest.xml', manifestXml);
    zip.file(
      'index.html',
      `<!doctype html><html><head><title>SPA Course</title></head><body><section id="welcome"><h1 id="welcome-title">Chào mừng <strong>SKYPEC</strong></h1><p id="welcome-sub">Giới thiệu khóa học</p></section><main id="lesson-content"></main><script src="data/course-data.js"></script><script>if(window.parent&&window.parent.API)window.parent.API.LMSInitialize("");</script></body></html>`
    );
    zip.file('data/course-data.js', `window.GT083_COURSE_DATA = ${JSON.stringify(courseDataObj)};`);
    zip.file('data/course-data.json', JSON.stringify(courseDataObj, null, 2));
    zip.file(
      'data/quiz-20.json',
      JSON.stringify({
        course_id: 'SPA01',
        questions: [{ id: 'Q01', stem: 'Câu hỏi kiểm tra ban đầu?', options: ['Sai', 'Đúng'], correct_index: 1 }],
      })
    );

    const imported = await importScormZipBuffer({
      db,
      workspacesRoot,
      zipBuffer: await zip.generateAsync({ type: 'nodebuffer' }),
      originalFileName: 'spa.zip',
      sourceType: 'zip',
    });
    const row = db.getProjectRow(imported.project.id)!;

    // Assert JS + JSON data segments & quiz items indexed in SQLite
    const indexedSegments = db.db
      .prepare('SELECT file_path, current_text, selector FROM text_segments WHERE project_id = ?')
      .all(imported.project.id) as Array<{ file_path: string; current_text: string; selector: string }>;
    const indexedQuizzes = db.db
      .prepare('SELECT file_path, editable FROM quiz_items WHERE project_id = ?')
      .all(imported.project.id) as Array<{ file_path: string; editable: number }>;
    assert.ok(indexedSegments.some((s) => s.file_path === 'data/course-data.js' && s.current_text === 'Nội dung slide động ban đầu'));
    assert.ok(indexedQuizzes.some((q) => q.file_path === 'data/course-data.js' && q.editable === 1));

    // 1. Visual patch static #welcome-title in index.html
    const htmlPath = path.join(row.workspacePath, 'index.html');
    const visHtml = applyVisualPatchToHtml(fs.readFileSync(htmlPath, 'utf8'), {
      selector: '#welcome-title',
      textContent: 'Chào mừng SKYPEC 2026',
    });
    assert.equal(visHtml.applied, true);
    fs.writeFileSync(htmlPath, visHtml.updatedHtml, 'utf8');

    // 2. Edit dynamic slide text in data/course-data.js and mirror to data/course-data.json
    const jsPath = path.join(row.workspacePath, 'data/course-data.js');
    const jsonPath = path.join(row.workspacePath, 'data/course-data.json');
    const jsSeg = indexedSegments.find((s) => s.file_path === 'data/course-data.js' && s.current_text === 'Nội dung slide động ban đầu')!;
    const jsTextEdit = applyTextEditsToDataFile(fs.readFileSync(jsPath, 'utf8'), '.js', [
      { selector: jsSeg.selector, originalText: jsSeg.current_text, newText: 'Nội dung slide động đã sửa' },
    ]);
    assert.equal(jsTextEdit.appliedCount, 1);
    fs.writeFileSync(jsPath, jsTextEdit.updatedContent, 'utf8');
    const jsonMirror = applyDynamicTextPatchToContent(fs.readFileSync(jsonPath, 'utf8'), '.json', jsSeg.current_text, 'Nội dung slide động đã sửa');
    assert.equal(jsonMirror.applied, true);
    fs.writeFileSync(jsonPath, jsonMirror.updatedContent, 'utf8');

    // 3. Edit quiz in data/quiz-20.json and mirror to JS + composite JSON
    const quizPath = path.join(row.workspacePath, 'data/quiz-20.json');
    const qItems = extractQuizItemsFromFile(imported.project.id, 'data/quiz-20.json', fs.readFileSync(quizPath, 'utf8'), '.json');
    qItems[0].prompt = 'Câu hỏi đã sửa trên Studio?';
    const savedQuiz = saveQuizItemsToContent(fs.readFileSync(quizPath, 'utf8'), '.json', qItems);
    assert.equal(savedQuiz.saved, true);
    fs.writeFileSync(quizPath, savedQuiz.updatedContent, 'utf8');
    fs.writeFileSync(jsPath, mergeUpdatedQuestionsByIdIntoCourseData(fs.readFileSync(jsPath, 'utf8'), '.js', qItems).updatedContent, 'utf8');
    fs.writeFileSync(jsonPath, mergeUpdatedQuestionsByIdIntoCourseData(fs.readFileSync(jsonPath, 'utf8'), '.json', qItems).updatedContent, 'utf8');

    // 4. Export ZIP and verify all updates are present inside exported package
    const exported = await exportWorkspaceAsZip({
      workspaceContentDir: row.workspacePath,
      manifestRelPath: row.manifestPath,
    });
    const outZip = await JSZip.loadAsync(exported.buffer);
    const outHtml = await outZip.files['index.html'].async('string');
    const outJs = await outZip.files['data/course-data.js'].async('string');
    const outJson = await outZip.files['data/course-data.json'].async('string');
    const outQuiz = await outZip.files['data/quiz-20.json'].async('string');

    assert.ok(outHtml.includes('Chào mừng SKYPEC 2026'));
    assert.ok(outJs.includes('Nội dung slide động đã sửa'));
    assert.ok(outJson.includes('Nội dung slide động đã sửa'));
    assert.ok(outJs.includes('Câu hỏi đã sửa trên Studio?'));
    assert.ok(outJson.includes('Câu hỏi đã sửa trên Studio?'));
    assert.ok(outQuiz.includes('Câu hỏi đã sửa trên Studio?'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('nested-manifest ZIP skips OS metadata, applies slide overrides inside manifestDir, and flattens cleanly on export', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorm-nested-roundtrip-'));
  try {
    const db = new StudioDatabase(path.join(tmpDir, 'test.sqlite'));
    const workspacesRoot = path.join(tmpDir, 'workspaces');
    fs.mkdirSync(workspacesRoot, { recursive: true });

    const nestedZip = new JSZip();
    nestedZip.file('__MACOSX/._imsmanifest.xml', 'mac-garbage');
    nestedZip.file('course/.DS_Store', 'ds-store');
    nestedZip.file(
      'course/imsmanifest.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="NESTED_12" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG_N">
    <organization identifier="ORG_N">
      <title>Khóa học Thư mục Con</title>
      <item identifier="ITEM_N" identifierref="RES_N" isvisible="true">
        <title>Bài lồng</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_N" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
    </resource>
  </resources>
</manifest>`
    );
    nestedZip.file(
      'course/index.html',
      '<!doctype html><html><head><title>Nested</title></head><body><h1 id="hero">Tiêu đề gốc</h1><script>window.parent.API.LMSInitialize("");</script></body></html>'
    );

    const imported = await importScormZipBuffer({
      db,
      workspacesRoot,
      zipBuffer: await nestedZip.generateAsync({ type: 'nodebuffer' }),
      originalFileName: 'nested-course.zip',
      sourceType: 'zip',
    });

    assert.equal(imported.project.nestedManifestWarning, true);
    assert.equal(imported.project.manifestPath, 'course/imsmanifest.xml');
    const importedFiles = db.listProjectFiles(imported.project.id);
    assert.equal(importedFiles.some((f) => f.relPath.includes('__MACOSX') || f.relPath.includes('.DS_Store')), false);

    const row = db.getProjectRow(imported.project.id)!;
    const htmlPath = path.join(row.workspacePath, 'course/index.html');
    const vis = applyVisualPatchToHtml(fs.readFileSync(htmlPath, 'utf8'), {
      selector: '#hero',
      textContent: 'Tiêu đề lồng đã sửa',
    });
    assert.equal(vis.applied, true);
    fs.writeFileSync(htmlPath, vis.updatedHtml, 'utf8');

    const exported = await exportWorkspaceAsZip({
      workspaceContentDir: row.workspacePath,
      manifestRelPath: row.manifestPath,
    });
    const outZip = await JSZip.loadAsync(exported.buffer);
    assert.ok(outZip.files['imsmanifest.xml'], 'imsmanifest.xml must be flattened to export ZIP root');
    assert.ok(outZip.files['index.html'], 'course/index.html must be flattened to index.html at ZIP root');
    assert.equal(outZip.files['course/index.html'], undefined);
    const outHtml = await outZip.files['index.html'].async('string');
    assert.ok(outHtml.includes('Tiêu đề lồng đã sửa'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});



test('reindex retains versions and learner state, and missing snapshots can be indexed once', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorm-versions-'));
  const db = new StudioDatabase(path.join(tmpDir, 'test.sqlite'));
  try {
    const workspacesRoot = path.join(tmpDir, 'workspaces');
    const { project } = await importScormZipBuffer({
      db, workspacesRoot, zipBuffer: await buildScorm12FixtureZip(),
      originalFileName: 'fixture12.zip', sourceType: 'zip',
    });
    const row = db.getProjectRow(project.id)!;
    const versions = db.listVersions(project.id);
    assert.equal(versions.length, 1);
    const bookmark = { 'cmi.core.lesson_location': 'slide-2' };
    db.saveRuntimeValues(project.id, 'learner', 'attempt', 'sco', bookmark);
    for (let i = 0; i < 2; i++) {
      indexWorkspaceToDb({
        db, projectId: project.id, name: row.name, workspacePath: row.workspacePath,
        backupZipPath: row.backupZipPath, sourceType: row.sourceType,
      });
    }
    assert.deepEqual(db.listVersions(project.id), versions);
    assert.equal(db.getProjectRow(project.id)!.createdAt, row.createdAt);
    assert.deepEqual(db.getRuntimeValues(project.id, 'learner', 'attempt', 'sco'), bookmark);

    const snapshots = path.dirname(versions[0].snapshotDir);
    const orphan = path.join(snapshots, 'snap-1700000000000');
    fs.cpSync(row.workspacePath, orphan, { recursive: true });
    fs.mkdirSync(path.join(snapshots, 'snap-1700000000001'));
    recoverSnapshotIndex(db, workspacesRoot);
    recoverSnapshotIndex(db, workspacesRoot);
    const after = db.listVersions(project.id);
    assert.equal(after.length, 2);
    assert.deepEqual(after.find(v => v.id === versions[0].id), versions[0]);
    const recovered = after.find(v => v.kind === 'recovered')!;
    assert.equal(recovered.snapshotDir, orphan);
    assert.equal(recovered.fileCount, versions[0].fileCount);
  } finally {
    db.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('preferredProjectId restores exact workspace ID and WAL checkpoint persists across DB restarts', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorm-wal-persist-'));
  const dbPath = path.join(tmpDir, 'studio.sqlite');
  const workspacesRoot = path.join(tmpDir, 'workspaces');
  fs.mkdirSync(workspacesRoot, { recursive: true });

  try {
    const db1 = new StudioDatabase(dbPath);
    const zip = await buildScorm12FixtureZip();
    const first = await importScormZipBuffer({
      db: db1,
      workspacesRoot,
      zipBuffer: zip,
      originalFileName: 'course.zip',
      sourceType: 'zip',
      preferredProjectId: 'prj-a1b2c3d4',
    });
    assert.equal(first.project.id, 'prj-a1b2c3d4');

    // Duplicate preferredProjectId safely allocates a fresh unique ID instead of overwriting
    const duplicate = await importScormZipBuffer({
      db: db1,
      workspacesRoot,
      zipBuffer: zip,
      originalFileName: 'course-copy.zip',
      sourceType: 'zip',
      preferredProjectId: 'prj-a1b2c3d4',
    });
    assert.notEqual(duplicate.project.id, 'prj-a1b2c3d4');
    assert.match(duplicate.project.id, /^prj-[a-f0-9]{8}$/);

    db1.saveRuntimeValues('prj-a1b2c3d4', 'learner-1', 'attempt-1', 'ITEM_1', {
      'cmi.core.lesson_status': 'completed',
    });
    db1.checkpoint('TRUNCATE');
    db1.close();

    // Simulate clean server restart with fresh StudioDatabase instance
    const db2 = new StudioDatabase(dbPath);
    const persistedProjects = db2.listProjects();
    assert.equal(persistedProjects.length, 2);
    assert.ok(db2.getProjectRow('prj-a1b2c3d4'));
    assert.deepEqual(db2.getRuntimeValues('prj-a1b2c3d4', 'learner-1', 'attempt-1', 'ITEM_1'), {
      'cmi.core.lesson_status': 'completed',
    });
    db2.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

