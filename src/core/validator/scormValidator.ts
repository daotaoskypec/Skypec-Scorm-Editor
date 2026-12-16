import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type {
  ParsedManifest,
  ProjectFileEntry,
  ValidationIssue,
  ValidationReport,
} from '../../shared/types.ts';
import { flattenScos, parseImsManifest } from '../manifest/manifestParser.ts';
import { scanFileReferences } from '../editor/contentExtractor.ts';
import { validateXmlSafety } from '../security/xmlSecurity.ts';

export interface ValidatorInput {
  projectId: string;
  manifestPath: string;
  nestedManifestWarning: boolean;
  manifest: ParsedManifest | null;
  rawManifestXml: string | null;
  files: ProjectFileEntry[];
  fileContents: Map<string, string>;
}

export function runScormValidation(input: ValidatorInput): ValidationReport {
  const issues: ValidationIssue[] = [];
  let passedChecks = 0;

  const pushIssue = (issue: Omit<ValidationIssue, 'id' | 'status'>) => {
    issues.push({
      ...issue,
      id: `${issue.code}-${issues.length + 1}`,
      status: 'open',
    });
  };

  // 1. Manifest presence & root check
  if (!input.rawManifestXml) {
    pushIssue({
      code: 'SCORM_MANIFEST_MISSING',
      severity: 'Error',
      category: 'Manifest',
      file: 'imsmanifest.xml',
      message: 'Thiếu tệp imsmanifest.xml trong gói SCORM.',
      cause: 'Gói SCORM bắt buộc phải có tệp imsmanifest.xml để LMS nhận diện cấu trúc khóa học.',
      howToFix: 'Tạo hoặc khôi phục imsmanifest.xml ở thư mục gốc của gói.',
      autoFixable: false,
    });
  } else {
    passedChecks += 1;
    if (input.nestedManifestWarning || input.manifestPath !== 'imsmanifest.xml') {
      pushIssue({
        code: 'SCORM_MANIFEST_NESTED',
        severity: 'Error',
        category: 'ZIP',
        file: input.manifestPath,
        message: `imsmanifest.xml nằm trong thư mục lồng (${input.manifestPath}), không nằm ở gốc gói ZIP.`,
        cause: 'Khi nén thư mục cha thay vì nén nội dung bên trong, LMS sẽ không tìm thấy imsmanifest.xml ở root.',
        howToFix: 'Dùng tính năng "Đưa manifest về gốc" hoặc xuất ZIP từ SCORM STUDIO PRO.',
        autoFixable: true,
      });
    } else {
      passedChecks += 1;
    }

    const xmlSec = validateXmlSafety(input.rawManifestXml);
    if (!xmlSec.safe) {
      pushIssue({
        code: 'SEC_XML_UNSAFE',
        severity: 'Error',
        category: 'Security',
        file: input.manifestPath,
        message: xmlSec.errors.join(' '),
        cause: 'XML chứa khai báo thực thể ngoài (XXE) hoặc vượt ngưỡng an toàn.',
        howToFix: 'Loại bỏ <!DOCTYPE> / <!ENTITY> khỏi tệp XML.',
        autoFixable: false,
      });
    } else {
      passedChecks += 1;
    }
  }

  if (input.rawManifestXml !== null && !input.manifest) {
    let detail = 'Manifest could not be indexed.';
    try { parseImsManifest(input.rawManifestXml); } catch (e) { detail = e instanceof Error ? e.message : String(e); }
    pushIssue({code: 'MANIFEST_PARSE_FAILED', severity: 'Error', category: 'Manifest', file: input.manifestPath, message: detail, cause: 'Không phân tích được Manifest.', howToFix: 'Kiểm tra XML trong Manifest Editor rồi phân tích lại.', autoFixable: false});
  }

  // 2. Manifest structural & XSD-equivalent checks
  const filePathSet = new Set(input.files.filter((f) => !f.isDirectory).map((f) => f.relPath));
  const fileLowerMap = new Map<string, string>();
  for (const fp of filePathSet) {
    fileLowerMap.set(fp.toLowerCase(), fp);
  }

  if (input.manifest) {
    const m = input.manifest;

    if (!m.identifier) {
      pushIssue({
        code: 'MANIFEST_NO_ID',
        severity: 'Error',
        category: 'Manifest',
        file: input.manifestPath,
        line: 2,
        message: 'Thiếu thuộc tính identifier trên thẻ <manifest>.',
        cause: 'Theo chuẩn IMS Content Packaging, <manifest> bắt buộc có thuộc tính identifier duy nhất.',
        howToFix: 'Nhập Identifier trong Manifest Editor.',
        autoFixable: true,
      });
    } else {
      passedChecks += 1;
    }

    if (m.organizations.length === 0) {
      pushIssue({
        code: 'MANIFEST_NO_ORG',
        severity: 'Error',
        category: 'Manifest',
        file: input.manifestPath,
        message: 'Không có <organization> nào trong <organizations>.',
        cause: 'LMS cần ít nhất một cây mục lục organization để khởi chạy bài học.',
        howToFix: 'Thêm Organization và các Item SCO trong Manifest Editor.',
        autoFixable: false,
      });
    } else {
      passedChecks += 1;
    }

    if (m.defaultOrganization && !m.organizations.some((o) => o.identifier === m.defaultOrganization)) {
      pushIssue({
        code: 'MANIFEST_BAD_DEFAULT_ORG',
        severity: 'Error',
        category: 'Manifest',
        file: input.manifestPath,
        message: `Thuộc tính default="${m.defaultOrganization}" không khớp với organization nào.`,
        cause: 'Giá trị default của <organizations> trỏ tới identifier không tồn tại.',
        howToFix: 'Chọn lại Default Organization hợp lệ trong Manifest Editor.',
        autoFixable: true,
      });
    } else {
      passedChecks += 1;
    }

    // Check duplicate resource IDs & missing href files
    const seenResIds = new Set<string>();
    const resourceMap = new Map(m.resources.map((r) => [r.identifier, r]));

    for (const r of m.resources) {
      if (seenResIds.has(r.identifier)) {
        pushIssue({
          code: 'MANIFEST_DUP_RESOURCE_ID',
          severity: 'Error',
          category: 'Manifest',
          file: input.manifestPath,
          message: `Trùng lặp resource identifier "${r.identifier}".`,
          cause: 'Identifier trong <resources> phải là duy nhất.',
          howToFix: 'Đổi tên một trong các identifier bị trùng.',
          autoFixable: false,
        });
      }
      seenResIds.add(r.identifier);

      if (r.scormType === 'sco' && !r.href) {
        pushIssue({
          code: 'SCO_MISSING_HREF',
          severity: 'Error',
          category: 'Manifest',
          file: input.manifestPath,
          message: `Resource SCO "${r.identifier}" thiếu thuộc tính href (launch URL).`,
          cause: 'SCO bắt buộc phải có tệp HTML khởi chạy.',
          howToFix: 'Gán tệp launch HTML cho resource trong Manifest Editor.',
          autoFixable: false,
        });
      }

      if (r.href) {
        const resolvedHref = r.xmlBase
          ? path.posix.normalize(path.posix.join(r.xmlBase, r.href))
          : r.href;
        const cleanHref = resolvedHref.split('?')[0].split('#')[0];
        if (!filePathSet.has(cleanHref)) {
          const caseMatch = fileLowerMap.get(cleanHref.toLowerCase());
          pushIssue({
            code: caseMatch ? 'CASE_SENSITIVITY_HREF' : 'RESOURCE_HREF_NOT_FOUND',
            severity: 'Error',
            category: 'References',
            file: input.manifestPath,
            message: caseMatch
              ? `Sai chữ hoa/thường: href="${cleanHref}" nhưng tệp thực tế là "${caseMatch}".`
              : `Tệp launch "${cleanHref}" của resource "${r.identifier}" không tồn tại trong gói.`,
            cause: caseMatch
              ? 'LMS chạy trên Linux phân biệt chữ hoa/thường, sẽ báo lỗi 404.'
              : 'Tệp đã bị xóa hoặc sai đường dẫn tương đối.',
            howToFix: caseMatch
              ? `Cập nhật href thành "${caseMatch}".`
              : 'Kiểm tra lại đường dẫn tệp trong Explorer hoặc Manifest Editor.',
            autoFixable: Boolean(caseMatch),
          });
        } else {
          passedChecks += 1;
        }
      }

      for (const f of r.files) {
        const resolvedFile = r.xmlBase ? path.posix.normalize(path.posix.join(r.xmlBase, f)) : f;
        if (!filePathSet.has(resolvedFile)) {
          pushIssue({
            code: 'MANIFEST_FILE_MISSING',
            severity: 'Warning',
            category: 'References',
            file: input.manifestPath,
            message: `Tệp khai báo <file href="${resolvedFile}"/> không tồn tại trên đĩa.`,
            cause: 'Manifest liệt kê tệp không có trong gói ZIP.',
            howToFix: 'Xóa khai báo thừa hoặc khôi phục tệp.',
            autoFixable: true,
          });
        }
      }

      for (const dep of r.dependencies) {
        if (!resourceMap.has(dep)) {
          pushIssue({
            code: 'MANIFEST_BROKEN_DEP',
            severity: 'Error',
            category: 'Manifest',
            file: input.manifestPath,
            message: `Resource "${r.identifier}" phụ thuộc identifierref="${dep}" không tồn tại.`,
            cause: 'Thẻ <dependency> trỏ tới resource không có trong <resources>.',
            howToFix: 'Sửa hoặc xóa dependency không hợp lệ.',
            autoFixable: false,
          });
        }
      }
    }

    // Check SCO items & identifierref
    const scos = flattenScos(m.organizations);
    const seenItemIds = new Set<string>();
    for (const item of scos) {
      if (seenItemIds.has(item.identifier)) {
        pushIssue({
          code: 'MANIFEST_DUP_ITEM_ID',
          severity: 'Error',
          category: 'Manifest',
          file: input.manifestPath,
          message: `Trùng lặp item identifier "${item.identifier}".`,
          cause: 'Identifier của từng item trong organization phải duy nhất.',
          howToFix: 'Đổi identifier cho item bị trùng.',
          autoFixable: false,
        });
      }
      seenItemIds.add(item.identifier);

      if (item.identifierref && !resourceMap.has(item.identifierref)) {
        pushIssue({
          code: 'ITEM_BROKEN_REF',
          severity: 'Error',
          category: 'Manifest',
          file: input.manifestPath,
          message: `Item "${item.title}" trỏ tới identifierref="${item.identifierref}" không tồn tại.`,
          cause: 'Liên kết giữa mục lục và tài nguyên bị đứt gãy.',
          howToFix: 'Chọn lại Resource hợp lệ cho Item trong Manifest Editor.',
          autoFixable: false,
        });
      }
      if (item.sequencing?.unsupportedRules.length) {
        pushIssue({
          code: 'SEQ_PARTIAL_SUPPORT',
          severity: 'Warning',
          category: 'Sequencing',
          file: input.manifestPath,
          message: `SCO "${item.title}" dùng quy tắc sequencing nâng cao: ${item.sequencing.unsupportedRules.join(', ')}.`,
          cause: 'Một số quy tắc imsss phức tạp chỉ được kiểm tra cấu trúc tĩnh.',
          howToFix: 'Kiểm thử trực tiếp trên LMS đích (Moodle / SCORM Cloud) trước khi phát hành.',
          autoFixable: false,
        });
      }
    }

    // 3. Runtime API discovery check inside HTML/JS files
    const is2004 = m.scormVersion.startsWith('2004');
    let hasApiCall = false;
    for (const [fPath, text] of input.fileContents.entries()) {
      if (fPath.endsWith('.html') || fPath.endsWith('.htm') || fPath.endsWith('.js')) {
        if (is2004 && (text.includes('API_1484_11') || text.includes('Initialize('))) {
          hasApiCall = true;
        } else if (!is2004 && (text.includes('LMSInitialize') || text.includes('window.API') || text.includes('.API'))) {
          hasApiCall = true;
        }
      }
    }

    if (scos.some((s) => s.scormType === 'sco') && !hasApiCall) {
      pushIssue({
        code: 'RUNTIME_API_NOT_DETECTED',
        severity: 'Warning',
        category: 'Runtime',
        file: scos[0]?.launchUrl ?? input.manifestPath,
        message: `Không phát hiện lời gọi API ${is2004 ? 'API_1484_11 (SCORM 2004)' : 'LMSInitialize (SCORM 1.2)'} trong mã nguồn tĩnh.`,
        cause: 'Bài học có thể không giao tiếp được với LMS để lưu điểm/trạng thái hoặc sử dụng mã nạp động.',
        howToFix: 'Chạy thử trong SCORM Player và theo dõi Runtime API Debugger để xác nhận.',
        autoFixable: false,
      });
    } else {
      passedChecks += 1;
    }
  }

  // 4. Static HTML/CSS reference checks, external links, spaces/Unicode filenames, SWF check
  for (const file of input.files) {
    if (file.isDirectory) continue;

    if (file.ext === '.swf') {
      pushIssue({
        code: 'MEDIA_LEGACY_SWF',
        severity: 'Warning',
        category: 'Media',
        file: file.relPath,
        message: `Phát hiện tệp Flash (.swf) đã lỗi thời: ${file.relPath}.`,
        cause: 'Trình duyệt hiện đại không còn hỗ trợ Flash Player.',
        howToFix: 'Chuyển đổi nội dung sang HTML5/MP4.',
        autoFixable: false,
      });
    }

    if (/[^\x20-\x7E]/.test(file.relPath) || file.relPath.includes(' ')) {
      pushIssue({
        code: 'FILENAME_SPACE_OR_UNICODE',
        severity: 'Information',
        category: 'References',
        file: file.relPath,
        message: `Đường dẫn chứa khoảng trắng hoặc ký tự Unicode: ${file.relPath}`,
        cause: 'Một số LMS cũ có thể lỗi URL encoding nếu tên tệp có dấu tiếng Việt hoặc khoảng trắng.',
        howToFix: 'Cân nhắc chuẩn hóa tên tệp sang ASCII không dấu nếu triển khai trên LMS cũ.',
        autoFixable: false,
      });
    }

    const content = input.fileContents.get(file.relPath);
    if (content && (file.ext === '.html' || file.ext === '.htm' || file.ext === '.css')) {
      const refs = scanFileReferences(file.relPath, content, file.ext);
      for (const ref of refs) {
        if (ref.isExternal) {
          pushIssue({
            code: 'EXTERNAL_URL_DETECTED',
            severity: 'Information',
            category: 'Security',
            file: file.relPath,
            message: `Phát hiện liên kết ngoài: ${ref.targetPath}`,
            cause: 'Gói SCORM phụ thuộc mạng ngoài có thể lỗi khi học viên chạy ngoại tuyến hoặc bị CSP LMS chặn.',
            howToFix: 'Đưa tài nguyên về nội bộ gói SCORM nếu cần chạy offline.',
            autoFixable: false,
          });
        } else if (!ref.isDynamic && !filePathSet.has(ref.targetPath)) {
          const caseMatch = fileLowerMap.get(ref.targetPath.toLowerCase());
          pushIssue({
            code: caseMatch ? 'CASE_SENSITIVITY_REF' : 'BROKEN_ASSET_REF',
            severity: caseMatch ? 'Error' : 'Warning',
            category: 'References',
            file: file.relPath,
            message: caseMatch
              ? `Tham chiếu sai hoa/thường "${ref.targetPath}" (tệp thật: "${caseMatch}").`
              : `Tham chiếu tới tài nguyên không tìm thấy: "${ref.targetPath}".`,
            cause: 'Đường dẫn trong HTML/CSS không khớp với tệp thực tế trong gói.',
            howToFix: 'Sửa đường dẫn trong Code Editor hoặc khôi phục tài nguyên bị thiếu.',
            autoFixable: Boolean(caseMatch),
          });
        }
      }
    }
  }

  const errors = issues.filter((i) => i.severity === 'Error').length;
  const warnings = issues.filter((i) => i.severity === 'Warning').length;
  const info = issues.filter((i) => i.severity === 'Information').length;

  return {
    runId: `val-${randomUUID()}`,
    projectId: input.projectId,
    scormVersion: input.manifest?.scormVersion ?? 'Unknown',
    createdAt: new Date().toISOString(),
    summary: {
      errors,
      warnings,
      info,
      passedChecks,
      note: 'Kiểm tra kỹ thuật nội bộ của SCORM STUDIO PRO (không thay thế chứng nhận chính thức ADL/SCORM Cloud).',
    },
    issues,
  };
}
