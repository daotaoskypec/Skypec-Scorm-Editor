import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { StudioDatabase } from '../database/db.ts';
import { importScormZipBuffer } from '../core/importer/scormImporter.ts';

function loadAssetOrPlaceholder(assetRelPath: string): Buffer | null {
  const candidates = [
    path.resolve(process.cwd(), assetRelPath),
    ...(process.env.SCORM_STUDIO_DIST_DIR ? [path.resolve(process.env.SCORM_STUDIO_DIST_DIR, assetRelPath)] : []),
  ];
  for (const full of candidates) {
    if (fs.existsSync(full)) {
      return fs.readFileSync(full);
    }
  }
  return null;
}

export async function buildScorm12FixtureZip(): Promise<Buffer> {
  const zip = new JSZip();

  const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="SKYPEC-SCORM12-AVSAFETY-2026" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="ORG_SKYPEC_SAFETY">
    <organization identifier="ORG_SKYPEC_SAFETY">
      <title>An toàn Tra nạp Nhiên liệu Hàng không SKYPEC</title>
      <item identifier="SCO_MODULE_1" identifierref="RES_MODULE_1" isvisible="true">
        <title>Bài 1: Quy trình an toàn sân đỗ tàu bay</title>
      </item>
      <item identifier="SCO_QUIZ_1" identifierref="RES_QUIZ_1" isvisible="true">
        <title>Bài 2: Kiểm tra đánh giá năng lực (Mastery 80%)</title>
        <adlcp:masteryscore>80</adlcp:masteryscore>
        <adlcp:maxtimeallowed>00:15:00</adlcp:maxtimeallowed>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_MODULE_1" type="webcontent" adlcp:scormtype="sco" href="sco1/index.html">
      <file href="sco1/index.html"/>
      <file href="shared/styles.css"/>
      <file href="shared/scorm12-client.js"/>
      <file href="assets/tarmac.jpg"/>
    </resource>
    <resource identifier="RES_QUIZ_1" type="webcontent" adlcp:scormtype="sco" href="sco2/quiz.html">
      <file href="sco2/quiz.html"/>
      <file href="shared/styles.css"/>
      <file href="shared/scorm12-client.js"/>
    </resource>
  </resources>
</manifest>`;

  const css = `body { font-family: "DM Sans", "Segoe UI", sans-serif; margin: 0; background: #F2F6F7; color: #173549; line-height: 1.6; }
.card { max-width: 820px; margin: 24px auto; background: #FFFFFF; border: 1px solid #D6E1E6; border-radius: 10px; overflow: hidden; }
.topbar { background: #006C99; color: #FFFFFF; padding: 16px 24px; display: flex; justify-content: space-between; align-items: center; }
.content { padding: 24px; }
.hero-img { width: 100%; height: 240px; object-fit: cover; border-radius: 8px; margin-bottom: 16px; }
.btn { background: #006C99; color: #FFFFFF; border: none; padding: 10px 18px; border-radius: 6px; font-weight: 600; cursor: pointer; }
.btn-gold { background: #EECD2B; color: #173549; border: none; padding: 10px 18px; border-radius: 6px; font-weight: 700; cursor: pointer; }
.option { display: block; padding: 10px 14px; border: 1px solid #D6E1E6; border-radius: 6px; margin: 8px 0; cursor: pointer; }
.status-box { margin-top: 16px; padding: 12px; background: #F2F6F7; border-radius: 6px; font-size: 14px; }`;

  const scormClientJs = `window.Scorm12Bridge = (function() {
  var api = null;
  var startTime = Date.now();
  function findApi(win) {
    var attempts = 0;
    while (!win.API && win.parent && win.parent !== win && attempts < 10) {
      attempts++; win = win.parent;
    }
    return win.API || null;
  }
  function init() {
    api = findApi(window) || (window.opener ? findApi(window.opener) : null);
    if (api) api.LMSInitialize("");
    return api;
  }
  function getVal(el) { return api ? api.LMSGetValue(el) : ""; }
  function setVal(el, val) { return api ? api.LMSSetValue(el, String(val)) : "false"; }
  function commit() { return api ? api.LMSCommit("") : "false"; }
  function finish() {
    if (!api) return;
    var sec = Math.max(1, Math.floor((Date.now() - startTime) / 1000));
    var h = String(Math.floor(sec / 3600)).padStart(4, "0");
    var m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
    var s = String(sec % 60).padStart(2, "0") + ".00";
    api.LMSSetValue("cmi.core.session_time", h + ":" + m + ":" + s);
    api.LMSCommit("");
    api.LMSFinish("");
  }
  return { init: init, getVal: getVal, setVal: setVal, commit: commit, finish: finish };
})();`;

  const sco1Html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Bài 1: Quy trình an toàn sân đỗ tàu bay</title>
  <link rel="stylesheet" href="../shared/styles.css" />
  <script src="../shared/scorm12-client.js"></script>
</head>
<body>
  <div class="card">
    <div class="topbar">
      <strong data-edit-id="brand-header">SKYPEC E-LEARNING · AN TOÀN SÂN ĐỖ</strong>
      <span id="learner-badge">Học viên</span>
    </div>
    <div class="content">
      <img class="hero-img" src="../assets/tarmac.jpg" alt="Khu vực tra nạp nhiên liệu hàng không" />
      <h1 data-edit-id="sco1-title">Quy trình tiếp cận và bảo vệ an toàn khi tra nạp nhiên liệu</h1>
      <p data-edit-id="sco1-intro">Trước khi kết nối ống mềm tra nạp, nhân viên kỹ thuật phải kiểm tra tiếp địa tĩnh điện, đặt chóp nón cảnh báo an toàn và xác nhận khu vực cấm lửa trong bán kính 15 mét.</p>
      <p data-edit-id="sco1-step2">Bước 2: Đọc giá trị bookmark hiện tại từ LMS và lưu tiến độ học tập để hỗ trợ tính năng học tiếp (Resume).</p>
      <div style="display:flex;gap:10px;margin-top:16px;">
        <button class="btn" id="btn-bookmark" onclick="saveProgress()">Lưu Bookmark &amp; Hoàn thành Bài 1</button>
      </div>
      <div class="status-box" id="status-box">Trạng thái SCORM: Đang khởi tạo...</div>
    </div>
  </div>
  <script>
    window.addEventListener("load", function() {
      var api = Scorm12Bridge.init();
      var name = Scorm12Bridge.getVal("cmi.core.student_name") || "Học viên thử";
      var loc = Scorm12Bridge.getVal("cmi.core.lesson_location") || "slide-1";
      var st = Scorm12Bridge.getVal("cmi.core.lesson_status") || "not attempted";
      document.getElementById("learner-badge").textContent = name;
      document.getElementById("status-box").textContent = "API 1.2 đã kết nối | Trạng thái: " + st + " | Vị trí: " + loc;
      if (st === "not attempted") {
        Scorm12Bridge.setVal("cmi.core.lesson_status", "incomplete");
        Scorm12Bridge.commit();
      }
    });
    function saveProgress() {
      Scorm12Bridge.setVal("cmi.core.lesson_location", "slide-completed");
      Scorm12Bridge.setVal("cmi.suspend_data", JSON.stringify({ step: 2, ack: true }));
      Scorm12Bridge.setVal("cmi.core.lesson_status", "completed");
      var ok = Scorm12Bridge.commit();
      document.getElementById("status-box").textContent = ok === "true"
        ? "Đã lưu trạng thái hoàn thành (completed) và suspend_data thành công."
        : "Lỗi lưu dữ liệu lên LMS!";
    }
    window.addEventListener("beforeunload", function(){ Scorm12Bridge.finish(); });
  </script>
</body>
</html>`;

  const quizPayload = {
    title: 'Kiểm tra Quy trình An toàn Tra nạp',
    masteryScore: 80,
    maxAttempts: 3,
    timeLimitSec: 900,
    questions: [
      {
        id: 'q1',
        type: 'single_choice',
        prompt: 'Bán kính vùng an toàn cấm nguồn phát lửa xung quanh xe tra nạp nhiên liệu hàng không là bao nhiêu?',
        points: 50,
        options: [
          { id: 'a', text: '5 mét', isCorrect: false },
          { id: 'b', text: '15 mét', isCorrect: true },
          { id: 'c', text: '30 mét', isCorrect: false },
        ],
        feedbackCorrect: 'Chính xác! Vùng an toàn tiêu chuẩn là 15 mét.',
        feedbackIncorrect: 'Chưa đúng. Theo quy định an toàn sân đỗ là 15 mét.',
      },
      {
        id: 'q2',
        type: 'true_false',
        prompt: 'Phải thực hiện nối dây tiếp địa tĩnh điện giữa xe tra nạp và tàu bay trước khi mở nắp họng nạp nhiên liệu.',
        points: 50,
        options: [
          { id: 't', text: 'Đúng', isCorrect: true },
          { id: 'f', text: 'Sai', isCorrect: false },
        ],
        feedbackCorrect: 'Đúng! Tiếp địa tĩnh điện là bước bắt buộc để chống phóng tia lửa.',
        feedbackIncorrect: 'Sai. Bắt buộc tiếp địa trước khi kết nối họng nạp.',
      },
    ],
  };

  const sco2Html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Bài 2: Kiểm tra đánh giá năng lực</title>
  <link rel="stylesheet" href="../shared/styles.css" />
  <script src="../shared/scorm12-client.js"></script>
</head>
<body>
  <div class="card">
    <div class="topbar">
      <strong data-edit-id="quiz-header">KIỂM TRA KIẾN THỨC AN TOÀN TRA NẠP</strong>
      <span id="quiz-score-badge">Điểm đạt: 80%</span>
    </div>
    <div class="content">
      <h2 data-edit-id="quiz-title">Bài kiểm tra trắc nghiệm cuối khóa</h2>
      <div id="quiz-container"></div>
      <button class="btn-gold" style="margin-top:16px;" onclick="submitQuiz()">Nộp bài &amp; Ghi điểm lên LMS</button>
      <div class="status-box" id="quiz-result">Chọn đáp án và nhấn Nộp bài.</div>
    </div>
  </div>
  <script type="application/json" id="scorm-quiz-data">
${JSON.stringify(quizPayload, null, 2)}
  </script>
  <script>
    var quizData = JSON.parse(document.getElementById("scorm-quiz-data").textContent);
    window.addEventListener("load", function() {
      Scorm12Bridge.init();
      var container = document.getElementById("quiz-container");
      quizData.questions.forEach(function(q, qi) {
        var block = document.createElement("div");
        block.style.marginBottom = "18px";
        var h = document.createElement("p");
        h.innerHTML = "<strong>Câu " + (qi + 1) + " (" + q.points + "đ):</strong> " + q.prompt;
        block.appendChild(h);
        (q.options || []).forEach(function(opt) {
          var lbl = document.createElement("label");
          lbl.className = "option";
          lbl.innerHTML = '<input type="radio" name="q_' + q.id + '" value="' + opt.id + '" /> ' + opt.text;
          block.appendChild(lbl);
        });
        container.appendChild(block);
      });
    });
    function submitQuiz() {
      var earned = 0, total = 0;
      quizData.questions.forEach(function(q, idx) {
        total += q.points;
        var checked = document.querySelector('input[name="q_' + q.id + '"]:checked');
        var correctOpt = (q.options || []).find(function(o){ return o.isCorrect; });
        var ok = checked && correctOpt && checked.value === correctOpt.id;
        if (ok) earned += q.points;
        Scorm12Bridge.setVal("cmi.interactions." + idx + ".id", q.id);
        Scorm12Bridge.setVal("cmi.interactions." + idx + ".type", "choice");
        Scorm12Bridge.setVal("cmi.interactions." + idx + ".student_response", checked ? checked.value : "");
        Scorm12Bridge.setVal("cmi.interactions." + idx + ".result", ok ? "correct" : "wrong");
      });
      var pct = total > 0 ? Math.round((earned / total) * 100) : 0;
      var passed = pct >= (quizData.masteryScore || 80);
      Scorm12Bridge.setVal("cmi.core.score.raw", String(pct));
      Scorm12Bridge.setVal("cmi.core.lesson_status", passed ? "passed" : "failed");
      Scorm12Bridge.setVal("cmi.core.lesson_location", "quiz-submitted");
      Scorm12Bridge.setVal("cmi.suspend_data", JSON.stringify({ lastScore: pct }));
      var committed = Scorm12Bridge.commit();
      document.getElementById("quiz-result").textContent = committed === "true"
        ? "Kết quả: " + pct + "/100 điểm (" + (passed ? "ĐẠT" : "CHƯA ĐẠT") + "). Đã đồng bộ lên LMS."
        : "Lỗi gửi điểm LMSCommit!";
    }
    window.addEventListener("beforeunload", function(){ Scorm12Bridge.finish(); });
  </script>
</body>
</html>`;

  zip.file('imsmanifest.xml', manifest);
  zip.file('shared/styles.css', css);
  zip.file('shared/scorm12-client.js', scormClientJs);
  zip.file('sco1/index.html', sco1Html);
  zip.file('sco2/quiz.html', sco2Html);

  const imgBuf = loadAssetOrPlaceholder('src/assets/images/skypec_aviation_safety_1796888003323.jpg');
  if (imgBuf) {
    zip.file('assets/tarmac.jpg', imgBuf);
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function buildScorm2004FixtureZip(): Promise<Buffer> {
  const zip = new JSZip();

  const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="SKYPEC-SCORM2004-LAB-2026" version="1.0"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"
  xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>2004 3rd Edition</schemaversion>
  </metadata>
  <organizations default="ORG_FUEL_LAB">
    <organization identifier="ORG_FUEL_LAB">
      <title>Kiểm soát Chất lượng Nhiên liệu Jet A-1 (SCORM 2004)</title>
      <item identifier="SCO_LAB_INTRO" identifierref="RES_LAB_INTRO" isvisible="true">
        <title>Phần 1: Tiêu chuẩn lấy mẫu &amp; thử nghiệm Jet A-1</title>
        <imsss:sequencing>
          <imsss:controlMode choice="true" choiceExit="true" flow="true" forwardOnly="false"/>
        </imsss:sequencing>
      </item>
      <item identifier="SCO_LAB_ASSESS" identifierref="RES_LAB_ASSESS" isvisible="true">
        <title>Phần 2: Đánh giá chuẩn hóa SCORM 2004</title>
        <imsss:sequencing>
          <imsss:controlMode choice="true" choiceExit="true" flow="true" forwardOnly="false"/>
          <imsss:limitConditions attemptLimit="3"/>
          <imsss:objectives>
            <imsss:primaryObjective satisfiedByMeasure="true" objectiveID="OBJ_JET_A1">
              <imsss:minNormalizedMeasure>0.8</imsss:minNormalizedMeasure>
            </imsss:primaryObjective>
          </imsss:objectives>
        </imsss:sequencing>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_LAB_INTRO" type="webcontent" adlcp:scormType="sco" href="module1/index.html">
      <file href="module1/index.html"/>
      <file href="assets/lab.jpg"/>
    </resource>
    <resource identifier="RES_LAB_ASSESS" type="webcontent" adlcp:scormType="sco" href="module2/index.html">
      <file href="module2/index.html"/>
    </resource>
  </resources>
</manifest>`;

  const mod1Html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Phần 1: Tiêu chuẩn thử nghiệm Jet A-1</title>
  <style>
    body { font-family: "DM Sans", "Segoe UI", sans-serif; margin: 0; background: #F2F6F7; color: #173549; }
    .wrap { max-width: 820px; margin: 24px auto; background: #fff; border: 1px solid #D6E1E6; border-radius: 10px; overflow: hidden; }
    .hdr { background: #006C99; color: #fff; padding: 16px 24px; display: flex; justify-content: space-between; }
    .body { padding: 24px; }
    img { width: 100%; height: 240px; object-fit: cover; border-radius: 8px; }
    .btn { background: #006C99; color: #fff; border: none; padding: 10px 18px; border-radius: 6px; font-weight: 600; cursor: pointer; }
    .btn-next { background: #EECD2B; color: #173549; border: none; padding: 10px 18px; border-radius: 6px; font-weight: 700; cursor: pointer; }
    .log { margin-top: 14px; padding: 12px; background: #F2F6F7; border-radius: 6px; font-size: 14px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hdr">
      <strong data-edit-id="lab-brand">SKYPEC · PHÒNG THỬ NGHIỆM NHIÊN LIỆU</strong>
      <span id="learner">Học viên</span>
    </div>
    <div class="body">
      <img src="../assets/lab.jpg" alt="Phòng thí nghiệm kiểm định nhiên liệu Jet A-1" />
      <h1 data-edit-id="lab-title">Kiểm tra tỷ trọng, độ dẫn điện và hàm lượng nước tự do</h1>
      <p data-edit-id="lab-desc">Mỗi lô nhiên liệu Jet A-1 trước khi cấp ra xe tra nạp đều phải trải qua phép thử Clear &amp; Bright, đo tỷ trọng ở 15°C và kiểm tra bằng thuốc thử phát hiện nước.</p>
      <div style="display:flex;gap:10px;margin-top:16px;">
        <button class="btn" onclick="completePart1()">Lưu tiến độ 100% (completion_status)</button>
        <button class="btn-next" onclick="goNextSco()">Chuyển tiếp sang Phần 2 (adl.nav.request)</button>
      </div>
      <div class="log" id="log">Đang chờ kết nối API_1484_11...</div>
    </div>
  </div>
  <script>
    function findApi2004(win) {
      var n = 0;
      while (!win.API_1484_11 && win.parent && win.parent !== win && n < 10) { n++; win = win.parent; }
      return win.API_1484_11 || null;
    }
    var api = null;
    window.addEventListener("load", function() {
      api = findApi2004(window) || (window.opener ? findApi2004(window.opener) : null);
      if (api) {
        api.Initialize("");
        var name = api.GetValue("cmi.learner_name");
        document.getElementById("learner").textContent = name || "Học viên";
        var loc = api.GetValue("cmi.location");
        document.getElementById("log").textContent = "API_1484_11 sẵn sàng | Vị trí: " + (loc || "ban đầu");
      }
    });
    function completePart1() {
      if (!api) return;
      api.SetValue("cmi.progress_measure", "1");
      api.SetValue("cmi.completion_status", "completed");
      api.SetValue("cmi.location", "lab-overview-done");
      api.SetValue("cmi.session_time", "PT0H1M15S");
      var res = api.Commit("");
      document.getElementById("log").textContent = res === "true" ? "Đã lưu tiến độ SCORM 2004 thành công." : "Lỗi Commit!";
    }
    function goNextSco() {
      if (!api) return;
      api.SetValue("cmi.completion_status", "completed");
      api.SetValue("adl.nav.request", "continue");
      api.Terminate("");
    }
  </script>
</body>
</html>`;

  const mod2Html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Phần 2: Đánh giá chuẩn hóa SCORM 2004</title>
  <style>
    body { font-family: "DM Sans", "Segoe UI", sans-serif; margin: 0; background: #F2F6F7; color: #173549; }
    .wrap { max-width: 820px; margin: 24px auto; background: #fff; border: 1px solid #D6E1E6; border-radius: 10px; padding: 24px; }
    .btn { background: #006C99; color: #fff; border: none; padding: 10px 18px; border-radius: 6px; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1 data-edit-id="m2-title">Xác nhận đánh giá SCORM 2004 (Scaled Score)</h1>
    <p data-edit-id="m2-desc">Nhấn hoàn thành để ghi nhận điểm scaled = 0.90 (90%) và trạng thái passed lên hệ thống LMS.</p>
    <button class="btn" onclick="passAssessment()">Ghi nhận đạt 90% (passed)</button>
    <p id="out" style="margin-top:12px;font-weight:600;"></p>
  </div>
  <script type="application/json" id="scorm-quiz-data">
${JSON.stringify(
  {
    title: 'Đánh giá Jet A-1',
    masteryScore: 80,
    maxAttempts: 3,
    questions: [
      {
        id: 'jet-q1',
        type: 'single_choice',
        prompt: 'Nhiệt độ chuẩn quy đổi tỷ trọng nhiên liệu hàng không Jet A-1 là bao nhiêu?',
        points: 100,
        options: [
          { id: 'a', text: '15°C', isCorrect: true },
          { id: 'b', text: '25°C', isCorrect: false },
        ],
      },
    ],
  },
  null,
  2
)}
  </script>
  <script>
    function findApi2004(win) {
      var n = 0;
      while (!win.API_1484_11 && win.parent && win.parent !== win && n < 10) { n++; win = win.parent; }
      return win.API_1484_11 || null;
    }
    var api = null;
    window.addEventListener("load", function() {
      api = findApi2004(window);
      if (api) api.Initialize("");
    });
    function passAssessment() {
      if (!api) return;
      api.SetValue("cmi.score.raw", "90");
      api.SetValue("cmi.score.scaled", "0.9");
      api.SetValue("cmi.completion_status", "completed");
      api.SetValue("cmi.success_status", "passed");
      api.SetValue("cmi.session_time", "PT0H0M45S");
      var ok = api.Commit("");
      document.getElementById("out").textContent = ok === "true" ? "Đã lưu điểm 0.90 (passed) vào SQLite LMS Simulator." : "Lỗi Commit!";
    }
  </script>
</body>
</html>`;

  zip.file('imsmanifest.xml', manifest);
  zip.file('module1/index.html', mod1Html);
  zip.file('module2/index.html', mod2Html);

  const imgBuf = loadAssetOrPlaceholder('src/assets/images/skypec_fuel_lab_1796888002366.jpg');
  if (imgBuf) {
    zip.file('assets/lab.jpg', imgBuf);
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function ensureSeedFixtures(db: StudioDatabase, workspacesRoot: string): Promise<void> {
  const existing = db.listProjects();
  if (existing.length > 0) return;

  const zip12 = await buildScorm12FixtureZip();
  await importScormZipBuffer({
    db,
    workspacesRoot,
    zipBuffer: zip12,
    originalFileName: 'SKYPEC_An_Toan_Tra_Nap_SCORM12.zip',
    sourceType: 'fixture',
  });

  const zip2004 = await buildScorm2004FixtureZip();
  await importScormZipBuffer({
    db,
    workspacesRoot,
    zipBuffer: zip2004,
    originalFileName: 'SKYPEC_Kiem_Soat_JetA1_SCORM2004.zip',
    sourceType: 'fixture',
  });
}
