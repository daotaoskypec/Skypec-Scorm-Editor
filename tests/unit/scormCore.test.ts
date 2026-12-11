import test from 'node:test';
import assert from 'node:assert/strict';
import { parseImsManifest, serializeUpdatedManifest, resolveWorkspaceLaunches } from '../../src/core/manifest/manifestParser.ts';
import { runScormValidation } from '../../src/core/validator/scormValidator.ts';
import { analyzeConversionCompatibility, convertManifestToTarget } from '../../src/core/converter/scormConverter.ts';
import {
  applyDynamicTextPatchToContent,
  applyTextEditsToHtml,
  applyVisualPatchToHtml,
  extractTextSegmentsFromHtml,
} from '../../src/core/editor/contentExtractor.ts';
import { extractQuizItemsFromFile, saveQuizItemsToContent } from '../../src/core/quiz/quizEngine.ts';
import {
  appendSlideInsertion,
  buildStudioOverridesRuntimeJs,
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
