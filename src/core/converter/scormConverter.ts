import type { ConverterCompatibilityReport, ParsedManifest } from '../../shared/types.ts';
import { serializeUpdatedManifest } from '../manifest/manifestParser.ts';

export function analyzeConversionCompatibility(
  manifest: ParsedManifest,
  targetVersion: '1.2' | '2004 3rd Edition'
): ConverterCompatibilityReport {
  const src = manifest.scormVersion;
  const mappings: ConverterCompatibilityReport['mappings'] = [];
  const warnings: string[] = [];
  const estimatedDataLoss: string[] = [];

  if (targetVersion === '2004 3rd Edition') {
    mappings.push(
      {
        from: 'cmi.core.lesson_status',
        to: 'cmi.completion_status + cmi.success_status',
        status: 'mapped',
        detail: 'Ánh xạ passed/failed sang success_status và completed/incomplete sang completion_status.',
      },
      {
        from: 'cmi.core.lesson_location',
        to: 'cmi.location',
        status: 'mapped',
        detail: 'Chuyển trường bookmark sang tên chuẩn 2004.',
      },
      {
        from: 'cmi.core.session_time (HHHH:MM:SS.SS)',
        to: 'cmi.session_time (ISO 8601 PT#H#M#S)',
        status: 'mapped',
        detail: 'Cung cấp lớp chuyển đổi định dạng thời gian tự động trong script cầu nối.',
      },
      {
        from: 'cmi.suspend_data (4KB)',
        to: 'cmi.suspend_data (64KB)',
        status: 'mapped',
        detail: 'Mở rộng giới hạn lưu trạng thái lên 64KB.',
      }
    );
    if (src === 'HTML5') {
      warnings.push('Gói HTML5 thuần sẽ được bổ sung script SCORM 2004 API wrapper và imsmanifest.xml.');
    }
  } else {
    // Target 1.2
    mappings.push(
      {
        from: 'cmi.completion_status + cmi.success_status',
        to: 'cmi.core.lesson_status',
        status: 'partial',
        detail: 'SCORM 1.2 gộp trạng thái hoàn thành và đạt/trượt vào một trường lesson_status duy nhất.',
      },
      {
        from: 'cmi.score.scaled (-1..1)',
        to: 'cmi.core.score.raw (0..100)',
        status: 'mapped',
        detail: 'Quy đổi thang điểm scaled sang raw 0-100.',
      },
      {
        from: 'cmi.suspend_data (64KB)',
        to: 'cmi.suspend_data (4096 bytes)',
        status: 'partial',
        detail: 'Nếu gói nguồn lưu suspend_data > 4KB, LMS SCORM 1.2 có thể cắt bớt dữ liệu.',
      },
      {
        from: 'imsss:sequencing & rollupRules',
        to: 'Không hỗ trợ trên SCORM 1.2',
        status: 'loss',
        detail: 'SCORM 1.2 không có chuẩn sequencing; cây điều hướng phức tạp sẽ không được giữ.',
      }
    );
    if (manifest.organizations.some((o) => o.items.some((i) => i.sequencing))) {
      estimatedDataLoss.push('Quy tắc imsss:sequencing và rollup của SCORM 2004 sẽ bị loại bỏ khi hạ xuống 1.2.');
    }
    warnings.push('Chỉ đổi schemaversion không đủ để chạy trên LMS 1.2; bộ chuyển đổi sẽ nhúng cầu nối API tương thích.');
  }

  return {
    sourceVersion: src,
    targetVersion,
    canConvert: true,
    mappings,
    warnings,
    estimatedDataLoss,
  };
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function convertManifestToTarget(
  manifest: ParsedManifest,
  targetVersion: '1.2' | '2004 3rd Edition'
): string {
  const clone: ParsedManifest = JSON.parse(JSON.stringify(manifest));
  clone.scormVersion = targetVersion;
  clone.metadata.schema = 'ADL SCORM';
  clone.metadata.schemaversion = targetVersion;

  if (targetVersion === '1.2') {
    const cleanItems = (items: ParsedManifest['organizations'][number]['items']) => {
      for (const item of items) {
        delete item.sequencing;
        delete item.completionThreshold;
        if (item.children.length > 0) cleanItems(item.children);
      }
    };
    for (const org of clone.organizations) cleanItems(org.items);
  }

  const safeId = escapeXmlAttr(clone.identifier || 'MANIFEST_01');
  const safeVer = escapeXmlAttr(clone.version || '1.0');

  if (targetVersion === '2004 3rd Edition') {
    clone.rawXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${safeId}" version="${safeVer}"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"
  xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss">
</manifest>`;
  } else {
    clone.rawXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${safeId}" version="${safeVer}"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
</manifest>`;
  }

  return serializeUpdatedManifest(clone);
}

/**
 * Generates a lightweight runtime bridge script injected into HTML launch files
 * when converting between SCORM 1.2 and SCORM 2004 or wrapping HTML5 into SCORM.
 */
export function buildConversionShimScript(targetVersion: '1.2' | '2004 3rd Edition'): string {
  if (targetVersion === '2004 3rd Edition') {
    return `<!-- SCORM STUDIO PRO: 1.2 -> 2004 Compatibility Bridge -->
<script>
(function(){
  if (window.__scormStudioBridgeLoaded) return;
  window.__scormStudioBridgeLoaded = true;
  function findApi2004(win) {
    var tries = 0;
    while (win && !win.API_1484_11 && win.parent && win.parent !== win && tries < 10) {
      tries++; win = win.parent;
    }
    return win && win.API_1484_11 ? win.API_1484_11 : null;
  }
  var api2004 = findApi2004(window) || (window.opener ? findApi2004(window.opener) : null);
  if (api2004 && !window.API) {
    window.API = {
      LMSInitialize: function(p){ return api2004.Initialize(p || ""); },
      LMSFinish: function(p){ return api2004.Terminate(p || ""); },
      LMSCommit: function(p){ return api2004.Commit(p || ""); },
      LMSGetLastError: function(){ return api2004.GetLastError(); },
      LMSGetErrorString: function(c){ return api2004.GetErrorString(c); },
      LMSGetDiagnostic: function(c){ return api2004.GetDiagnostic(c); },
      LMSGetValue: function(el){
        if (el === "cmi.core.student_id") return api2004.GetValue("cmi.learner_id");
        if (el === "cmi.core.student_name") return api2004.GetValue("cmi.learner_name");
        if (el === "cmi.core.lesson_location") return api2004.GetValue("cmi.location");
        if (el === "cmi.core.lesson_status") {
          var s = api2004.GetValue("cmi.success_status");
          if (s === "passed" || s === "failed") return s;
          return api2004.GetValue("cmi.completion_status");
        }
        if (el === "cmi.core.score.raw") return api2004.GetValue("cmi.score.raw");
        return api2004.GetValue(el);
      },
      LMSSetValue: function(el, val){
        if (el === "cmi.core.lesson_location") return api2004.SetValue("cmi.location", val);
        if (el === "cmi.core.lesson_status") {
          if (val === "passed" || val === "failed") {
            api2004.SetValue("cmi.completion_status", "completed");
            return api2004.SetValue("cmi.success_status", val);
          }
          return api2004.SetValue("cmi.completion_status", val);
        }
        if (el === "cmi.core.score.raw") {
          var n = Number(val);
          if (!isNaN(n)) api2004.SetValue("cmi.score.scaled", String(Math.max(-1, Math.min(1, n / 100))));
          return api2004.SetValue("cmi.score.raw", val);
        }
        if (el === "cmi.core.session_time") {
          var m = String(val).match(/^(\\d+):(\\d+):(\\d+(?:\\.\\d+)?)$/);
          if (m) return api2004.SetValue("cmi.session_time", "PT" + Number(m[1]) + "H" + Number(m[2]) + "M" + Number(m[3]) + "S");
        }
        if (el === "cmi.core.exit") return api2004.SetValue("cmi.exit", val);
        return api2004.SetValue(el, val);
      }
    };
  }
})();
</script>`;
  }

  return `<!-- SCORM STUDIO PRO: 2004 -> 1.2 Compatibility Bridge -->
<script>
(function(){
  if (window.__scormStudioBridgeLoaded) return;
  window.__scormStudioBridgeLoaded = true;
  function findApi12(win) {
    var tries = 0;
    while (win && !win.API && win.parent && win.parent !== win && tries < 10) {
      tries++; win = win.parent;
    }
    return win && win.API ? win.API : null;
  }
  var api12 = findApi12(window) || (window.opener ? findApi12(window.opener) : null);
  if (api12 && !window.API_1484_11) {
    window.API_1484_11 = {
      Initialize: function(p){ return api12.LMSInitialize(p || ""); },
      Terminate: function(p){ return api12.LMSFinish(p || ""); },
      Commit: function(p){ return api12.LMSCommit(p || ""); },
      GetLastError: function(){ return api12.LMSGetLastError(); },
      GetErrorString: function(c){ return api12.LMSGetErrorString(c); },
      GetDiagnostic: function(c){ return api12.LMSGetDiagnostic(c); },
      GetValue: function(el){
        if (el === "cmi.learner_id") return api12.LMSGetValue("cmi.core.student_id");
        if (el === "cmi.learner_name") return api12.LMSGetValue("cmi.core.student_name");
        if (el === "cmi.location") return api12.LMSGetValue("cmi.core.lesson_location");
        if (el === "cmi.completion_status" || el === "cmi.success_status") return api12.LMSGetValue("cmi.core.lesson_status");
        if (el === "cmi.score.raw") return api12.LMSGetValue("cmi.core.score.raw");
        return api12.LMSGetValue(el);
      },
      SetValue: function(el, val){
        if (el === "cmi.location") return api12.LMSSetValue("cmi.core.lesson_location", val);
        if (el === "cmi.completion_status" || el === "cmi.success_status") return api12.LMSSetValue("cmi.core.lesson_status", val);
        if (el === "cmi.score.raw") return api12.LMSSetValue("cmi.core.score.raw", val);
        if (el === "cmi.score.scaled") return api12.LMSSetValue("cmi.core.score.raw", String(Math.round(Number(val) * 100)));
        if (el === "cmi.exit") return api12.LMSSetValue("cmi.core.exit", val);
        return api12.LMSSetValue(el, val);
      }
    };
  }
})();
</script>`;
}
