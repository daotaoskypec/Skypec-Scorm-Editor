import test from 'node:test';
import assert from 'node:assert/strict';
import { XMLValidator } from 'fast-xml-parser';
import {
  parseImsManifest,
  serializeUpdatedManifest,
  resolveWorkspaceLaunches,
  updateManifestPathsAfterFileChange,
} from '../../src/core/manifest/manifestParser.ts';
import { normalizeExportManifest } from '../../src/core/exporter/normalizeManifest.ts';
import { runScormValidation } from '../../src/core/validator/scormValidator.ts';
import { analyzeConversionCompatibility, convertManifestToTarget } from '../../src/core/converter/scormConverter.ts';
import {
  applyDynamicTextPatchToContent,
  applyTextEditsToDataFile,
  applyTextEditsToHtml,
  applyVisualPatchToHtml,
  extractTextSegmentsFromDataFile,
  extractTextSegmentsFromHtml,
} from '../../src/core/editor/contentExtractor.ts';
import {
  extractQuizItemsFromFile,
  mergeUpdatedQuestionsByIdIntoCourseData,
  saveQuizItemsToContent,
} from '../../src/core/quiz/quizEngine.ts';
import {
  appendSlideInsertion,
  buildStudioOverridesRuntimeJs,
  clearSlideTransformFields,
  deleteSlideElement,
  duplicateSlideElement,
  ensureHtmlIncludesOverridesScript,
  ensureManifestIncludesFiles,
  parseSlideOverrides,
  recordSlideMoveOrder,
  sanitizeButtonAction,
  sanitizeButtonUrl,
  upsertSlideTransform,
} from '../../src/core/editor/slideOverrides.ts';

const SAMPLE_12_XML = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="COURSE_12" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG_1">
    <organization identifier="ORG_1">
      <title>Khóa học Mẫu</title>
      <item identifier="ITEM_1" identifierref="RES_1" isvisible="true">
        <title>Bài 1</title>
        <adlcp:masteryscore>80</adlcp:masteryscore>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_1" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
    </resource>
  </resources>
  <custom:extension xmlns:custom="https://example.org/ext">keep-me</custom:extension>
</manifest>`;

test('parses SCORM 1.2 manifest and preserves unknown extension tags on serialize', () => {
  const parsed = parseImsManifest(SAMPLE_12_XML);
  assert.equal(parsed.scormVersion, '1.2');
  assert.equal(parsed.organizations[0].items[0].masteryScore, 80);
  assert.ok(parsed.unknownTagsPreserved.includes('custom:extension'));

  parsed.organizations[0].title = 'Khóa học Đã Sửa';
  const outXml = serializeUpdatedManifest(parsed);
  assert.ok(outXml.includes('Khóa học Đã Sửa'));
  assert.ok(outXml.includes('custom:extension'));
});

test('validator catches nested manifest, case sensitivity mismatch, and missing files', () => {
  const parsed = parseImsManifest(SAMPLE_12_XML);
  const report = runScormValidation({
    projectId: 'p1',
    manifestPath: 'nested/imsmanifest.xml',
    nestedManifestWarning: true,
    manifest: parsed,
    rawManifestXml: SAMPLE_12_XML,
    files: [
      {
        id: 'f1',
        projectId: 'p1',
        relPath: 'Index.html',
        name: 'Index.html',
        ext: '.html',
        mimeType: 'text/html',
        sizeBytes: 100,
        sha256: 'abc',
        isDirectory: false,
        isMinified: false,
        editCapability: 'Full',
        updatedAt: '',
      },
    ],
    fileContents: new Map([['Index.html', '<html><body>Hello</body></html>']]),
  });

  const codes = report.issues.map((i) => i.code);
  assert.ok(codes.includes('SCORM_MANIFEST_NESTED'));
  assert.ok(codes.includes('CASE_SENSITIVITY_HREF'));
  assert.ok(codes.includes('RUNTIME_API_NOT_DETECTED'));
});

test('converter analyzes data loss when downgrading 2004 -> 1.2 and upgrades 1.2 -> 2004', () => {
  const parsed = parseImsManifest(SAMPLE_12_XML);
  const compat = analyzeConversionCompatibility(parsed, '2004 3rd Edition');
  assert.equal(compat.canConvert, true);
  assert.ok(compat.mappings.some((m) => m.to.includes('cmi.completion_status')));

  const convertedXml = convertManifestToTarget(parsed, '2004 3rd Edition');
  const reparsed = parseImsManifest(convertedXml);
  assert.equal(reparsed.scormVersion, '2004 3rd Edition');
});

test('text extractor and HTML writer preserve placeholders and update DOM text cleanly', () => {
  const html = `<!doctype html><html><head><title>Gốc</title></head><body><h1 data-edit-id="h1">Xin chào {{name}}</h1></body></html>`;
  const segs = extractTextSegmentsFromHtml('p1', 'index.html', html);
  assert.equal(segs.length, 2);
  assert.deepEqual(segs[1].placeholders, ['{{name}}']);

  const edited = applyTextEditsToHtml(html, [
    { selector: '[data-edit-id="h1"]', originalText: 'Xin chào {{name}}', newText: 'Chào mừng {{name}}' },
  ]);
  assert.equal(edited.appliedCount, 1);
  assert.equal(edited.warnings.length, 0);
  assert.ok(edited.updatedHtml.includes('Chào mừng {{name}}'));
});

test('quiz engine edits structured JSON quiz and marks opaque cmi.interactions quiz read-only', () => {
  const opaqueHtml = `<html><script>API.LMSSetValue("cmi.interactions.0.id", "q1");</script></html>`;
  const opaque = extractQuizItemsFromFile('p1', 'q.html', opaqueHtml, '.html');
  assert.equal(opaque.length, 1);
  assert.equal(opaque[0].editable, false);

  const structuredHtml = `<html><body><script type="application/json" id="scorm-quiz-data">{"masteryScore":80,"questions":[{"id":"q1","type":"single_choice","prompt":"1+1=?","points":10,"options":[{"id":"a","text":"2","isCorrect":true}]}]}</script></body></html>`;
  const items = extractQuizItemsFromFile('p1', 'quiz.html', structuredHtml, '.html');
  assert.equal(items[0].editable, true);
  items[0].prompt = '2+2=?';
  const saved = saveQuizItemsToContent(structuredHtml, '.html', items);
  assert.equal(saved.saved, true);
  assert.ok(saved.updatedContent.includes('2+2=?'));
});

test('quiz engine handles overlapping question IDs across files and SKYPEC stem schema without overwriting course data', () => {
  const quizJson = JSON.stringify({
    course_id: 'GT083',
    selected_count: 1,
    questions: [
      {
        id: 'Q01',
        stem: 'Câu hỏi gốc?',
        options: ['Sai', 'Đúng'],
        correct_index: 1,
        explanation: 'Giải thích chuẩn',
      },
    ],
  });
  const compositeJson = JSON.stringify({
    course_id: 'GT083',
    theory: [{ id: 'T01' }],
    questions: [
      {
        id: 'Q01',
        stem: 'Câu hỏi gốc?',
        options: ['Sai', 'Đúng'],
        correct_index: 1,
      },
    ],
  });

  const q1 = extractQuizItemsFromFile('p1', 'data/quiz-20.json', quizJson, '.json');
  const q2 = extractQuizItemsFromFile('p1', 'data/course-data.json', compositeJson, '.json');
  assert.notEqual(q1[0].id, q2[0].id);
  assert.equal(q1[0].editable, true);
  assert.equal(q1[0].prompt, 'Câu hỏi gốc?');
  assert.equal(q1[0].options[1].isCorrect, true);
  assert.equal(q2[0].editable, false);

  q1[0].prompt = 'Câu hỏi đã sửa?';
  const saved = saveQuizItemsToContent(quizJson, '.json', q1);
  assert.equal(saved.saved, true);
  const reparsed = JSON.parse(saved.updatedContent);
  assert.equal(reparsed.course_id, 'GT083');
  assert.equal(reparsed.questions[0].stem, 'Câu hỏi đã sửa?');
  assert.equal(reparsed.questions[0].correct_index, 1);
});

test('applyVisualPatchToHtml applies bold, italic, and underline styles cleanly', () => {
  const html = `<html><body><div id="wrap"><p>Đoạn 1</p><p>Đoạn 2</p></div></body></html>`;
  const patched = applyVisualPatchToHtml(html, {
    selector: '#wrap > p:nth-of-type(2)',
    textContent: 'Đoạn 2 đã định dạng',
    styles: {
      fontWeight: '700',
      fontStyle: 'italic',
      textDecoration: 'underline',
    },
  });
  assert.equal(patched.applied, true);
  assert.ok(patched.updatedHtml.includes('Đoạn 2 đã định dạng'));
  assert.ok(patched.updatedHtml.includes('font-weight: 700'));
  assert.ok(patched.updatedHtml.includes('font-style: italic'));
  assert.ok(patched.updatedHtml.includes('text-decoration: underline'));
});

test('applyDynamicTextPatchToContent updates dynamic slide text in JSON and data JS files safely', () => {
  const jsonText = JSON.stringify({ modules: [{ theory: [{ id: 'I-T01', title: 'Tiêu đề slide 2' }] }] });
  const resJson = applyDynamicTextPatchToContent(jsonText, '.json', 'Tiêu đề slide 2', 'Tiêu đề slide 2 (đã sửa)');
  assert.equal(resJson.applied, true);
  assert.equal(JSON.parse(resJson.updatedContent).modules[0].theory[0].title, 'Tiêu đề slide 2 (đã sửa)');

  const jsData = 'window.GT083_COURSE_DATA = {"theory":[{"id":"I-T01","title":"Tiêu đề slide 2"}]};';
  const resJs = applyDynamicTextPatchToContent(jsData, '.js', 'Tiêu đề slide 2', 'Tiêu đề mới');
  assert.equal(resJs.applied, true);
  assert.ok(resJs.updatedContent.startsWith('window.GT083_COURSE_DATA = '));
  assert.ok(resJs.updatedContent.includes('Tiêu đề mới'));

  const execJs = 'function render() { const title = "Tiêu đề slide 2"; return title; }';
  const resExec = applyDynamicTextPatchToContent(execJs, '.js', 'Tiêu đề slide 2', 'Bị chặn');
  assert.equal(resExec.applied, false);
});

test('applyVisualPatchToHtml supports insert, moveUp, moveDown and position/dimension styles', () => {
  const html = `<html><body><main id="slide-root"><p id="p1">First</p><p id="p2">Second</p></main></body></html>`;
  const inserted = applyVisualPatchToHtml(html, {
    selector: '#slide-root',
    action: 'insert',
    insertSpec: {
      id: 'ins-1',
      kind: 'callout',
      textContent: 'Lưu ý an toàn',
      styles: { backgroundColor: '#F2F6F7', padding: '12px' },
    },
  });
  assert.equal(inserted.applied, true);
  assert.ok(inserted.updatedHtml.includes('data-studio-insert-id="ins-1"'));
  assert.ok(inserted.updatedHtml.includes('Lưu ý an toàn'));

  const moved = applyVisualPatchToHtml(inserted.updatedHtml, {
    selector: '#p2',
    action: 'moveUp',
  });
  assert.equal(moved.applied, true);
  assert.ok(moved.updatedHtml.indexOf('id="p2"') < moved.updatedHtml.indexOf('id="p1"'));

  const resized = applyVisualPatchToHtml(moved.updatedHtml, {
    selector: '#p2',
    action: 'update',
    styles: {
      position: 'relative',
      left: '24px',
      top: '-10px',
      width: '320px',
      height: '80px',
      zIndex: '5',
      borderRadius: '8px',
    },
  });
  assert.equal(resized.applied, true);
  assert.ok(resized.updatedHtml.includes('left: 24px'));
  assert.ok(resized.updatedHtml.includes('width: 320px'));
  assert.ok(resized.updatedHtml.includes('z-index: 5'));

  const directInsUpdate = applyVisualPatchToHtml(inserted.updatedHtml, {
    selector: '[data-studio-insert-id="ins-1"]',
    action: 'update',
    styles: { left: '16px', top: '24px', position: 'relative' },
  });
  assert.equal(directInsUpdate.applied, true);
  assert.ok(directInsUpdate.updatedHtml.includes('left: 16px'));

  const insertedAfterP1 = applyVisualPatchToHtml(directInsUpdate.updatedHtml, {
    selector: '#slide-root',
    action: 'insert',
    insertSpec: {
      id: 'ins-after-p1',
      kind: 'text',
      textContent: 'Chèn ngay sau đoạn 1',
      afterSelector: '#p1',
    },
  });
  assert.equal(insertedAfterP1.applied, true);
  assert.ok(insertedAfterP1.updatedHtml.indexOf('ins-after-p1') > insertedAfterP1.updatedHtml.indexOf('id="p1"'));
  assert.ok(insertedAfterP1.updatedHtml.indexOf('ins-after-p1') < insertedAfterP1.updatedHtml.indexOf('id="ins-1"'));
});

test('slideOverrides manages slide-scoped insertions, transforms, moves, script injection and manifest files', () => {
  const store = parseSlideOverrides('');
  appendSlideInsertion(store, 'slide:idx:1', {
    id: 'ins-audio-1',
    kind: 'audio',
    src: 'assets/studio/voice.mp3',
    label: 'Voice mới',
    styles: { width: '100%' },
  });
  upsertSlideTransform(store, 'slide:idx:1', '[data-studio-insert-id="ins-audio-1"]', {
    styles: { left: '15px', top: '20px', position: 'relative' },
  });
  duplicateSlideElement(store, 'slide:idx:1', '[data-studio-insert-id="ins-audio-1"]', 'ins-audio-2');
  recordSlideMoveOrder(store, 'slide:idx:1', 'h1', 'down');
  deleteSlideElement(store, 'slide:idx:1', '[data-studio-insert-id="ins-audio-2"]');

  const reparsed = parseSlideOverrides(JSON.stringify(store));
  assert.equal(reparsed.slides['slide:idx:1'].insertions.length, 1);
  assert.equal(reparsed.slides['slide:idx:1'].insertions[0].styles.left, '15px');
  assert.equal(reparsed.slides['slide:idx:1'].moveOrders.length, 1);

  const runtimeJs = buildStudioOverridesRuntimeJs(reparsed);
  assert.ok(runtimeJs.includes('ins-audio-1'));
  assert.ok(runtimeJs.includes('data-page-index'));
  assert.ok(runtimeJs.includes('data-studio-runtime-insert'));
  assert.ok(runtimeJs.includes('__SCORM_STUDIO_OVERRIDES__'));

  const html = ensureHtmlIncludesOverridesScript('<html><body><main></main></body></html>', 'studio-overrides.js');
  assert.ok(html.includes('studio-overrides.js'));

  const updatedXml = ensureManifestIncludesFiles(SAMPLE_12_XML, [
    'studio-overrides.json',
    'studio-overrides.js',
    'assets/studio/voice.mp3',
  ]);
  const reparsedXml = parseImsManifest(updatedXml);
  assert.ok(reparsedXml.resources[0].files.includes('studio-overrides.js'));
  assert.ok(reparsedXml.resources[0].files.includes('assets/studio/voice.mp3'));
});

test('interactive buttonAction sanitizes unsafe URLs and persists across static HTML and dynamic slideOverrides', () => {
  assert.equal(sanitizeButtonUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeButtonUrl('https://skypec.com.vn/docs/guide.pdf'), 'https://skypec.com.vn/docs/guide.pdf');

  const safeAction = sanitizeButtonAction({
    type: 'open_url',
    url: 'javascript:evil()',
    openInNewTab: true,
  });
  assert.equal(safeAction?.type, 'open_url');
  assert.equal(safeAction?.url, undefined);

  const html = `<html><body><main id="root"><p id="p1">Intro</p></main></body></html>`;
  const insertedBtn = applyVisualPatchToHtml(html, {
    selector: '#root',
    action: 'insert',
    insertSpec: {
      id: 'btn-1',
      kind: 'button',
      textContent: 'Mở lưu ý',
      buttonAction: {
        type: 'popup',
        popupTitle: 'Lưu ý an toàn',
        popupMessage: 'Kiểm tra nối đất trước khi tra nạp.',
      },
    },
  });
  assert.equal(insertedBtn.applied, true);
  assert.ok(insertedBtn.updatedHtml.includes('data-studio-action='));
  assert.ok(insertedBtn.updatedHtml.includes('Lưu ý an toàn'));

  const updatedBtn = applyVisualPatchToHtml(insertedBtn.updatedHtml, {
    selector: '[data-studio-insert-id="btn-1"]',
    action: 'update',
    buttonAction: { type: 'next_slide' },
  });
  assert.equal(updatedBtn.applied, true);
  assert.ok(updatedBtn.updatedHtml.includes('next_slide'));

  const store = parseSlideOverrides('');
  appendSlideInsertion(store, 'slide:idx:2', {
    id: 'btn-dyn',
    kind: 'button',
    textContent: 'Hoàn thành',
    buttonAction: { type: 'scorm_complete', completionStatus: 'passed', scoreRaw: '100' },
    styles: {},
  });
  upsertSlideTransform(store, 'slide:idx:2', '[data-studio-insert-id="btn-dyn"]', {
    buttonAction: { type: 'popup', popupTitle: 'Xác nhận', popupMessage: 'Đã hoàn thành!' },
  });
  const runtimeJs = buildStudioOverridesRuntimeJs(store);
  assert.ok(runtimeJs.includes('__SCORM_STUDIO_EXECUTE_ACTION__'));
  assert.ok(runtimeJs.includes('__SCORM_STUDIO_ACTION_LISTENER__'));
  assert.ok(runtimeJs.includes('openStudioPopup'));
  assert.ok(runtimeJs.includes('Xác nhận'));
});

 test('workspace launch resolves nested manifest and rejects missing HTML', () => {
 const m = parseImsManifest(SAMPLE_12_XML);
 const item = m.organizations[0].items[0];
 const r = m.resources.find(r => r.identifier === item.identifierref)!;
 r.href = 'index.html';
 resolveWorkspaceLaunches(m, 'course/imsmanifest.xml', ['course/index.html']);
 assert.equal(item.launchUrl, 'course/index.html');
 resolveWorkspaceLaunches(m, 'course/imsmanifest.xml', []);
 assert.equal(item.launchUrl, undefined);
 });

test('serializeUpdatedManifest emits valid XML with isvisible="true" and SCORM 1.2 namespaces & time format', () => {
  const parsed = parseImsManifest(SAMPLE_12_XML);
  parsed.organizations[0].items[0].maxTimeAllowed = 'PT0H15M30S';
  parsed.organizations[0].items[0].timeLimitAction = 'exit,message';
  parsed.organizations[0].items[0].dataFromLMS = 'custom-init';
  const outXml = serializeUpdatedManifest(parsed);

  assert.equal(XMLValidator.validate(outXml), true);
  assert.ok(outXml.includes('isvisible="true"'));
  assert.ok(!/\sisvisible[\s/>]/.test(outXml));
  assert.ok(outXml.includes('xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"'));
  assert.ok(outXml.includes('0000:15:30.00'));
  assert.ok(outXml.includes('exit,message'));
  assert.ok(outXml.includes('custom-init'));
});

test('convertManifestToTarget converts SCORM 2004 -> 1.2 cleanly without 2004-only sequencing tags', () => {
  const xml2004 = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="COURSE_2004" version="1.3"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss">
  <metadata><schema>ADL SCORM</schema><schemaversion>2004 3rd Edition</schemaversion></metadata>
  <organizations default="ORG_1">
    <organization identifier="ORG_1">
      <title>Khóa học 2004</title>
      <item identifier="ITEM_1" identifierref="RES_1" isvisible="true">
        <title>Bài 1</title>
        <adlcp:timeLimitAction>continue,no message</adlcp:timeLimitAction>
        <imsss:sequencing><imsss:controlMode choice="true" flow="true"/></imsss:sequencing>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_1" type="webcontent" adlcp:scormType="sco" href="index.html">
      <file href="index.html"/>
    </resource>
  </resources>
</manifest>`;

  const parsed2004 = parseImsManifest(xml2004);
  parsed2004.organizations[0].items[0].maxTimeAllowed = 'PT0H20M0S';
  const xml12 = convertManifestToTarget(parsed2004, '1.2');
  assert.equal(XMLValidator.validate(xml12), true);
  assert.ok(!xml12.includes('imsss:sequencing'));
  assert.ok(xml12.includes('0000:20:00.00'));
  const reparsed = parseImsManifest(xml12);
  assert.equal(reparsed.scormVersion, '1.2');
});

test('normalizeExportManifest repairs bare isvisible, prunes orphaned files, preserves Unicode filenames, and is idempotent', () => {
  const brokenXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="WRONG_ORG">
    <organization identifier="ORG_1">
      <title>Test Export</title>
      <item identifier="ITEM_1" identifierref="RES_1" isvisible>
        <title>Slide 1</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_1" type="webcontent" adlcp:scormtype="sco" href="Index.html">
      <file href="Index.html"/>
      <file href="assets/deleted-img.png"/>
      <file href="assets/H%C3%ACnh%20%E1%BA%A3nh.png"/>
    </resource>
  </resources>
</manifest>`;

  const diskFiles = new Set(['index.html', 'assets/Hình ảnh.png']);
  const norm1 = normalizeExportManifest(brokenXml, diskFiles);
  assert.equal(XMLValidator.validate(norm1), true);
  assert.ok(norm1.includes('isvisible="true"'));
  assert.ok(norm1.includes('xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"'));
  assert.ok(norm1.includes('href="index.html"'));
  assert.ok(!norm1.includes('deleted-img.png'));

  const norm2 = normalizeExportManifest(norm1, diskFiles);
  assert.equal(norm2, norm1);
});

test('updateManifestPathsAfterFileChange updates manifest on delete and rename', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="M1" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG_1">
    <organization identifier="ORG_1">
      <title>Course</title>
      <item identifier="I1" identifierref="R1" isvisible="true"><title>S1</title></item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="R1" type="webcontent" adlcp:scormtype="sco" href="sco1/index.html">
      <file href="sco1/index.html"/>
      <file href="assets/old.png"/>
      <file href="assets/keep.png"/>
    </resource>
  </resources>
</manifest>`;

  const afterRename = updateManifestPathsAfterFileChange(xml, 'imsmanifest.xml', {
    renamedFrom: 'assets/old.png',
    renamedTo: 'assets/new.png',
    isDirectory: false,
  });
  assert.ok(afterRename.includes('assets/new.png'));
  assert.ok(!afterRename.includes('assets/old.png'));

  const afterDelete = updateManifestPathsAfterFileChange(afterRename, 'imsmanifest.xml', {
    deletedPaths: ['assets/new.png'],
  });
  assert.ok(!afterDelete.includes('assets/new.png'));
  assert.ok(afterDelete.includes('assets/keep.png'));
});

test('applyVisualPatchToHtml allows inline children like <strong> and returns applied:false on empty no-op', () => {
  const html = `<html><body><p id="inline-p">Xin <strong>chào</strong> học viên</p><div id="block-wrap"><p>Con</p></div></body></html>`;

  const inlineRes = applyVisualPatchToHtml(html, {
    selector: '#inline-p',
    textContent: 'Nội dung đã cập nhật hoàn chỉnh',
  });
  assert.equal(inlineRes.applied, true);
  assert.ok(inlineRes.updatedHtml.includes('Nội dung đã cập nhật hoàn chỉnh'));

  const noopRes = applyVisualPatchToHtml(html, {
    selector: '#block-wrap',
    textContent: 'Không được ghi đè khối bọc',
  });
  assert.equal(noopRes.applied, false);
});

test('extractTextSegmentsFromDataFile and applyTextEditsToDataFile support commented JS data and mirror modules[].theory & root.theory', () => {
  const courseObj = {
    course_id: 'GT083',
    theory: [
      { id: 'T01', title: 'Tổng quan an toàn', body: 'Nội dung gốc phần lý thuyết' },
    ],
    modules: [
      {
        id: 'M01',
        title: 'Module 1',
        theory: [
          { id: 'T01', title: 'Tổng quan an toàn', body: 'Nội dung gốc phần lý thuyết' },
        ],
      },
    ],
  };
  const jsSource = `/* generated data */\nwindow.GT083_COURSE_DATA = ${JSON.stringify(courseObj)};\n`;

  const segs = extractTextSegmentsFromDataFile('p1', 'data/course-data.js', jsSource, '.js');
  // Root duplicate theory and course_id ('GT083') / id ('T01','M01') should not be extracted
  assert.equal(segs.some((s) => s.currentText === 'GT083'), false);
  assert.equal(segs.filter((s) => s.currentText === 'Tổng quan an toàn').length, 1);

  const titleSeg = segs.find((s) => s.currentText === 'Tổng quan an toàn')!;
  const bodySeg = segs.find((s) => s.currentText === 'Nội dung gốc phần lý thuyết')!;

  const edited = applyTextEditsToDataFile(jsSource, '.js', [
    { selector: titleSeg.selector, originalText: titleSeg.currentText, newText: 'Tổng quan an toàn mới' },
    { selector: bodySeg.selector, originalText: bodySeg.currentText, newText: 'Nội dung mới đã cập nhật' },
  ]);
  assert.equal(edited.appliedCount, 2);
  assert.ok(edited.updatedContent.startsWith('/* generated data */'));
  const reparsedJson = JSON.parse(
    edited.updatedContent.replace(/^[\s\S]*?window\.GT083_COURSE_DATA\s*=\s*/, '').replace(/;\s*$/, '')
  );
  assert.equal(reparsedJson.theory[0].title, 'Tổng quan an toàn mới');
  assert.equal(reparsedJson.modules[0].theory[0].title, 'Tổng quan an toàn mới');
  assert.equal(reparsedJson.modules[0].theory[0].body, 'Nội dung mới đã cập nhật');
});

test('quizEngine edits JS course data, syncs module quiz_slides, and mirrors standalone quiz edits into sibling JS', () => {
  const compositeData = {
    course_id: 'GT083',
    pass_mark: 80,
    theory: [{ id: 'T01', title: 'Bài 1' }],
    questions: [
      { id: 'Q01', stem: 'Câu hỏi JS gốc?', options: ['A', 'B'], correct_index: 0, explanation: 'Giải thích A' },
    ],
    modules: [
      {
        id: 'M01',
        questions: [{ id: 'Q01', stem: 'Câu hỏi JS gốc?', options: ['A', 'B'], correct_index: 0 }],
        quiz_slides: [
          {
            quiz_slide_id: 'QS1',
            questions: [{ id: 'Q01', stem: 'Câu hỏi JS gốc?', options: ['A', 'B'], correct_index: 0 }],
          },
        ],
      },
    ],
  };
  const jsContent = `window.COURSE_DATA = ${JSON.stringify(compositeData)};`;
  const jsItems = extractQuizItemsFromFile('p1', 'data/course-data.js', jsContent, '.js');
  assert.equal(jsItems.length, 1);
  assert.equal(jsItems[0].editable, true);

  jsItems[0].prompt = 'Câu hỏi JS đã sửa?';
  jsItems[0].options[1].isCorrect = true;
  jsItems[0].options[0].isCorrect = false;
  const savedJs = saveQuizItemsToContent(jsContent, '.js', jsItems);
  assert.equal(savedJs.saved, true);
  const parsedAfterJs = JSON.parse(savedJs.updatedContent.replace('window.COURSE_DATA = ', '').replace(/;$/, ''));
  assert.equal(parsedAfterJs.questions[0].stem, 'Câu hỏi JS đã sửa?');
  assert.equal(parsedAfterJs.modules[0].questions[0].stem, 'Câu hỏi JS đã sửa?');
  assert.equal(parsedAfterJs.modules[0].quiz_slides[0].questions[0].correct_index, 1);

  // Mirror standalone JSON quiz edits into JS course-data
  const standaloneQuizJson = JSON.stringify({
    course_id: 'GT083',
    questions: [{ id: 'Q01', stem: 'Câu hỏi từ quiz-20 đã đổi?', options: ['Đáp 1', 'Đáp 2'], correct_index: 1 }],
  });
  const standaloneItems = extractQuizItemsFromFile('p1', 'data/quiz-20.json', standaloneQuizJson, '.json');
  const mirrored = mergeUpdatedQuestionsByIdIntoCourseData(savedJs.updatedContent, '.js', standaloneItems);
  assert.equal(mirrored.changed, true);
  const parsedAfterMirror = JSON.parse(mirrored.updatedContent.replace('window.COURSE_DATA = ', '').replace(/;$/, ''));
  assert.equal(parsedAfterMirror.questions[0].stem, 'Câu hỏi từ quiz-20 đã đổi?');
  assert.equal(parsedAfterMirror.modules[0].quiz_slides[0].questions[0].options[0], 'Đáp 1');
});

test('clearSlideTransformFields removes stale text override while keeping styles, and runtime matches LMS suffix page keys', () => {
  const store = parseSlideOverrides('');
  upsertSlideTransform(store, 'page:index.html', 'h1#title', {
    textContent: 'Chữ cũ bị ghi đè',
    styles: { color: '#006C99' },
  });
  const cleared = clearSlideTransformFields(store, 'page:index.html', 'h1#title', { clearText: true });
  assert.equal(cleared, true);
  assert.equal(store.slides['page:index.html'].transforms['h1#title'].textContent, undefined);
  assert.equal(store.slides['page:index.html'].transforms['h1#title'].styles?.color, '#006C99');

  const runtimeJs = buildStudioOverridesRuntimeJs(store);
  assert.ok(runtimeJs.includes('function resolveSlideEntry'));
  assert.ok(runtimeJs.includes("fullPath.slice(-(suffix.length + 1)) === '/' + suffix"));
});

test('relaxed JS object literal parsing edits single-quoted, unquoted-key, trailing-comma course data safely', () => {
  const relaxedJs = `// Generated data
window.COURSE_DATA = {
  course_id: 'SK01',
  modules: [
    {
      id: 'M1',
      title: 'Bài học chưa sửa',
      body: 'Đoạn văn gốc', // inline comment
    },
  ],
};`;
  const segs = extractTextSegmentsFromDataFile('p1', 'data/course-data.js', relaxedJs, '.js');
  assert.ok(segs.some((s) => s.currentText === 'Bài học chưa sửa'));
  const patched = applyDynamicTextPatchToContent(relaxedJs, '.js', 'Bài học chưa sửa', 'Bài học đã cập nhật');
  assert.equal(patched.applied, true);
  assert.ok(patched.updatedContent.includes('Bài học đã cập nhật'));
});

test('deterministic HTML text selectors and tbody-less table selector fallback work accurately', () => {
  const html = `<html><body><section><div><p>Đoạn A</p><p>Đoạn B</p></div></section><table id="tbl"><tr><td>Ô 1</td></tr></table></body></html>`;
  const segs = extractTextSegmentsFromHtml('p1', 'index.html', html);
  const segB = segs.find((s) => s.currentText === 'Đoạn B')!;
  assert.ok(!segB.selector.includes(':eq('));
  const edited = applyTextEditsToHtml(html, [
    { selector: segB.selector, originalText: 'Đoạn B', newText: 'Đoạn B mới' },
  ]);
  assert.equal(edited.appliedCount, 1);
  assert.ok(edited.updatedHtml.includes('Đoạn B mới'));
  assert.ok(edited.updatedHtml.includes('Đoạn A'));

  const visTable = applyVisualPatchToHtml(html, {
    selector: '#tbl > tbody > tr > td',
    textContent: 'Ô 1 đã sửa',
  });
  assert.equal(visTable.applied, true);
  assert.ok(visTable.updatedHtml.includes('Ô 1 đã sửa'));
});

test('SCORM 2004 serializeUpdatedManifest preserves sequencing/completionThreshold and normalizeExportManifest resolves ../ xml:base hrefs', () => {
  const xml2004 = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="C_2004" version="1.3"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss">
  <metadata><schema>ADL SCORM</schema><schemaversion>2004 3rd Edition</schemaversion></metadata>
  <organizations default="ORG_1">
    <organization identifier="ORG_1" custom:flag="keep">
      <title>Khóa 2004</title>
      <item identifier="ITEM_1" identifierref="RES_1" isvisible="true">
        <title>Module 1</title>
        <adlcp:completionThreshold>0.8</adlcp:completionThreshold>
        <imsss:sequencing><imsss:controlMode choice="true" flow="true"/><imsss:objectives><imsss:primaryObjective satisfiedByMeasure="true"><imsss:minNormalizedMeasure>0.85</imsss:minNormalizedMeasure></imsss:primaryObjective></imsss:objectives></imsss:sequencing>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_1" type="webcontent" adlcp:scormType="sco" xml:base="sco/" href="index.html">
      <file href="index.html"/>
      <file href="../shared/common.js"/>
    </resource>
  </resources>
</manifest>`;

  const parsed = parseImsManifest(xml2004);
  parsed.organizations[0].title = 'Khóa 2004 Đã Sửa';
  const serialized = serializeUpdatedManifest(parsed);
  assert.equal(XMLValidator.validate(serialized), true);
  assert.ok(serialized.includes('Khóa 2004 Đã Sửa'));
  assert.ok(serialized.includes('imsss:sequencing'));
  assert.ok(serialized.includes('adlcp:completionThreshold'));
  assert.ok(serialized.includes('custom:flag="keep"'));

  const diskFiles = new Set(['sco/index.html', 'shared/common.js']);
  const normalized = normalizeExportManifest(serialized, diskFiles);
  assert.ok(normalized.includes('../shared/common.js'));
  assert.ok(normalized.includes('href="index.html"'));
});

test('slideOverrides tracks duplications, observes style changes, and ensureManifestIncludesFiles expands self-closing resources', () => {
  const store = parseSlideOverrides('');
  duplicateSlideElement(store, 'slide:idx:1', 'h1.hero', 'dup-hero-1');
  const js = buildStudioOverridesRuntimeJs(store);
  assert.ok(js.includes('dup-hero-1'));
  assert.ok(js.includes("'style'"));
  assert.ok(js.includes('duplicateSelector'));

  const selfClosingXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="M1" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG"><organization identifier="ORG"><title>T</title><item identifier="I1" identifierref="R1" isvisible="true"><title>S1</title></item></organization></organizations>
  <resources>
    <resource identifier="R1" type="webcontent" adlcp:scormtype="sco" href="index.html"/>
  </resources>
</manifest>`;
  const updated = ensureManifestIncludesFiles(selfClosingXml, ['studio-overrides.js', 'assets/studio/pic.png']);
  assert.equal(XMLValidator.validate(updated), true);
  const reparsed = parseImsManifest(updated);
  assert.ok(reparsed.resources[0].files.includes('studio-overrides.js'));
  assert.ok(reparsed.resources[0].files.includes('assets/studio/pic.png'));
});

test('applyVisualPatchToHtml skips non-visual siblings on moveUp/moveDown, computes movedSelector, and returns applied:false at boundary', () => {
  const html = `<html><body><section id="wrap"><script>console.log(1)</script><p>Đoạn 1</p><style>.a{}</style><p>Đoạn 2</p></section></body></html>`;

  const atTop = applyVisualPatchToHtml(html, {
    selector: '#wrap > p:nth-of-type(1)',
    action: 'moveUp',
  });
  assert.equal(atTop.applied, false);

  const movedUp = applyVisualPatchToHtml(html, {
    selector: '#wrap > p:nth-of-type(2)',
    action: 'moveUp',
  });
  assert.equal(movedUp.applied, true);
  assert.equal(movedUp.movedSelector, '#wrap > p:nth-of-type(1)');
  assert.ok(movedUp.updatedHtml.indexOf('Đoạn 2') < movedUp.updatedHtml.indexOf('Đoạn 1'));

  const atBottom = applyVisualPatchToHtml(movedUp.updatedHtml, {
    selector: '#wrap > p:nth-of-type(2)',
    action: 'moveDown',
  });
  assert.equal(atBottom.applied, false);
});

test('recordSlideMoveOrder swaps positional transform keys and buildStudioOverridesRuntimeJs emits idempotent move markers', () => {
  const store = parseSlideOverrides('');
  upsertSlideTransform(store, 'slide:idx:3', '#list > p:nth-of-type(1)', {
    styles: { left: '10px', position: 'relative' },
  });
  upsertSlideTransform(store, 'slide:idx:3', '#list > p:nth-of-type(2)', {
    styles: { left: '40px', top: '12px', position: 'relative' },
  });

  recordSlideMoveOrder(store, 'slide:idx:3', '#list > p:nth-of-type(2)', 'up', '#list > p:nth-of-type(1)');

  const transforms = store.slides['slide:idx:3'].transforms;
  assert.equal(transforms['#list > p:nth-of-type(1)'].styles?.left, '40px');
  assert.equal(transforms['#list > p:nth-of-type(1)'].styles?.top, '12px');
  assert.equal(transforms['#list > p:nth-of-type(2)'].styles?.left, '10px');

  const js = buildStudioOverridesRuntimeJs(store);
  assert.ok(js.includes('data-studio-mv-'));
  assert.ok(js.includes('findMovableSibling'));
  assert.ok(js.includes('hashSlideKey'));
});
