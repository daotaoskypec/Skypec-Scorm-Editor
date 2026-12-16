import { ExportButton } from '../common/ExportButton.tsx';
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import type { ConverterCompatibilityReport, ValidationReport } from '../../shared/types.ts';
import { fetchJson } from '../../shared/apiClient.ts';
import { scheduleVaultSnapshotSync } from '../../core/session/browserProjectVault.ts';

export const ValidatorConverterPanel: React.FC = () => {
  const {
    activeProject,
    setActiveProjectPayload,
    resetWorkspaceAfterMutation,
    flushPendingEdits,
    openProject,
    openFileInCodeEditor,
    setCenterTab,
    setNotice,
  } = useStudioStore();
  const [validating, setValidating] = useState(false);
  const [targetVersion, setTargetVersion] = useState<'1.2' | '2004 3rd Edition'>(() =>
    activeProject?.project.scormVersion === '1.2' ? '2004 3rd Edition' : '1.2'
  );
  const [compatReport, setCompatReport] = useState<ConverterCompatibilityReport | null>(null);
  const [converting, setConverting] = useState(false);

  useEffect(() => {
    if (!activeProject) return;
    setTargetVersion(activeProject.project.scormVersion === '1.2' ? '2004 3rd Edition' : '1.2');
    setCompatReport(null);
  }, [activeProject?.project.id, activeProject?.project.scormVersion]);

  const checklist = useMemo(() => {
    if (!activeProject) return [];
    const proj = activeProject.project;
    const issues = activeProject.latestValidation?.issues ?? [];
    const hasCode = (prefix: string) =>
      issues.some((i) => i.severity === 'Error' && i.code.startsWith(prefix));
    return [
      {
        label: 'imsmanifest.xml tại thư mục gốc',
        ok: !proj.nestedManifestWarning && !hasCode('MANIFEST_MISSING') && !hasCode('MANIFEST_NESTED'),
      },
      {
        label: 'XML hợp lệ theo chuẩn SCORM',
        ok: !hasCode('MANIFEST_XML_INVALID') && !hasCode('MANIFEST_NS') && !hasCode('MANIFEST_DEFAULT_ORG'),
      },
      {
        label: 'Tệp khởi chạy SCO & Tài nguyên tồn tại',
        ok: !hasCode('REF_MISSING') && !hasCode('MANIFEST_NO_LAUNCHABLE') && !hasCode('MANIFEST_HREF_MISSING'),
      },
      {
        label: 'Không lỗi đường dẫn / chữ hoa-thường',
        ok: !issues.some((i) => i.code === 'REF_CASE_MISMATCH' || i.code === 'REF_DANGLING_FILE'),
      },
      {
        label: `Sẵn sàng xuất ZIP (${proj.scormVersion})`,
        ok: (activeProject.latestValidation?.summary.errors ?? 0) === 0,
      },
    ];
  }, [activeProject]);

  if (!activeProject) return null;
  const proj = activeProject.project;
  const report = activeProject.latestValidation;
  const existingFileSet = new Set(activeProject.files.filter((f) => !f.isDirectory).map((f) => f.relPath));

  const runValidation = async () => {
    setValidating(true);
    try {
      const flush = await flushPendingEdits(proj.id);
      if (!flush.ok) throw new Error(flush.error || 'Không thể lưu chỉnh sửa đang chờ trước khi kiểm tra.');
      const data = await fetchJson<{
        report: ValidationReport;
        payload: NonNullable<typeof activeProject>;
      }>(`/api/projects/${proj.id}/validate`, { method: 'POST' }, 'Lỗi chạy Validator');
      setActiveProjectPayload(data.payload);
      setNotice({
        type: data.report.summary.errors > 0 ? 'error' : 'success',
        text: `Kiểm tra hoàn tất: ${data.report.summary.errors} lỗi, ${data.report.summary.warnings} cảnh báo.`,
      });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setValidating(false);
    }
  };

  const autoRepair = async () => {
    setValidating(true);
    try {
      const flush = await flushPendingEdits(proj.id);
      if (!flush.ok) throw new Error(flush.error || 'Không thể lưu chỉnh sửa đang chờ trước khi sửa lỗi.');
      const data = await fetchJson<{
        changes: string[];
        payload: NonNullable<typeof activeProject>;
      }>(`/api/projects/${proj.id}/auto-repair`, { method: 'POST' }, 'Tự động sửa thất bại');
      if (data.changes.length > 0) {
        resetWorkspaceAfterMutation(data.payload);
      } else {
        setActiveProjectPayload(data.payload);
      }
      setNotice({
        type: data.changes.length > 0 ? 'success' : 'info',
        text:
          data.changes.length > 0
            ? `Đã tự động sửa ${data.changes.length} mục: ${data.changes.join(', ')}.`
            : 'Không phát hiện lỗi nào cần sửa tự động.',
      });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setValidating(false);
    }
  };

  const fixNestedManifest = async () => {
    setValidating(true);
    try {
      const flush = await flushPendingEdits(proj.id);
      if (!flush.ok) throw new Error(flush.error || 'Không thể lưu chỉnh sửa đang chờ trước khi di chuyển manifest.');
      const data = await fetchJson<{ payload?: NonNullable<typeof activeProject> }>(
        `/api/projects/${proj.id}/fix-nested-manifest`,
        { method: 'POST' },
        'Không thể đưa imsmanifest.xml về gốc.'
      );
      if (data.payload) {
        resetWorkspaceAfterMutation(data.payload, { clearTabs: true });
        setNotice({ type: 'success', text: 'Đã đưa imsmanifest.xml và nội dung về thư mục gốc workspace.' });
      }
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setValidating(false);
    }
  };

  const openIssueFile = (file: string) => {
    const normalized = file.replace(/\\/g, '/').replace(/^\/+/, '');
    if (normalized.toLowerCase().endsWith('imsmanifest.xml')) {
      setCenterTab('manifest');
      return;
    }
    if (existingFileSet.has(normalized)) {
      openFileInCodeEditor(proj.id, normalized);
      return;
    }
    setNotice({ type: 'info', text: `Không tìm thấy tệp "${normalized}" trên ổ đĩa — bạn có thể kiểm tra trong Manifest hoặc tự sửa.` });
  };

  const exportValidationReport = (format: 'json' | 'html') => {
    if (!report) return;
    const content =
      format === 'json'
        ? JSON.stringify(report, null, 2)
        : `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo Kiểm tra SCORM - ${proj.courseTitle}</title><style>body{font-family:sans-serif;padding:24px;color:#173549}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d6e1e6;padding:8px;text-align:left;font-size:13px}th{background:#f2f6f7}</style></head><body><h1>Báo cáo Kiểm tra SCORM: ${proj.courseTitle}</h1><p>Chuẩn: ${report.scormVersion} · Lỗi: ${report.summary.errors} · Cảnh báo: ${report.summary.warnings}</p><p><em>${report.summary.note}</em></p><table><tr><th>Mức độ</th><th>Mã</th><th>Tệp</th><th>Mô tả</th><th>Hướng dẫn sửa</th></tr>${report.issues
            .map(
              (i) =>
                `<tr><td>${i.severity}</td><td>${i.code}</td><td>${i.file}</td><td>${i.message}</td><td>${i.howToFix}</td></tr>`
            )
            .join('')}</table></body></html>`;
    const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.name}_validation_report.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const analyzeConversion = async () => {
    try {
      const flush = await flushPendingEdits(proj.id);
      if (!flush.ok) {
        setNotice({ type: 'error', text: flush.error || 'Không thể lưu chỉnh sửa đang chờ.' });
        return;
      }
      const data = await fetchJson<{ report: ConverterCompatibilityReport }>(
        `/api/projects/${proj.id}/convert/analyze`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetVersion }),
        },
        'Lỗi phân tích chuyển đổi'
      );
      setCompatReport(data.report);
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    }
  };

  const executeConversion = async () => {
    setConverting(true);
    try {
      const flush = await flushPendingEdits(proj.id);
      if (!flush.ok) throw new Error(flush.error || 'Không thể lưu chỉnh sửa đang chờ trước khi chuyển đổi.');
      const data = await fetchJson<{ convertedProject: { id: string } }>(
        `/api/projects/${proj.id}/convert/execute`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetVersion }),
        },
        'Lỗi chuyển đổi'
      );
      setNotice({
        type: 'success',
        text: `Đã tạo bản sao chuyển đổi sang ${targetVersion}. Đang mở dự án mới...`,
      });
      await openProject(data.convertedProject.id);
      const converted = useStudioStore.getState().activeProject?.project;
      if (converted) scheduleVaultSnapshotSync(converted, 200);
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--skypec-canvas)] p-6 space-y-6">
      {/* SCORM Readiness Checklist */}
      <section className="p-4 rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-surface)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-display font-semibold text-sm text-[var(--skypec-ink)]">
            Bảng kiểm tra mức độ sẵn sàng xuất gói LMS ({proj.scormVersion})
          </div>
          <span className="text-xs text-[var(--skypec-ink-muted)]">
            Khi xuất ZIP, hệ thống tự động chuẩn hóa Manifest và loại bỏ tham chiếu mồ côi.
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
          {checklist.map((item) => (
            <div
              key={item.label}
              className={`flex items-center gap-2 p-2.5 rounded border ${
                item.ok
                  ? 'border-[#15803D]/30 bg-[#DCFCE7]/60 text-[#166534]'
                  : 'border-[#F59E0B]/40 bg-[#FEF3C7]/60 text-[#92400E]'
              }`}
            >
              {item.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span className="font-medium leading-tight">{item.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Validator Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-lg text-[var(--skypec-ink)]">
              Kiểm tra chuẩn SCORM &amp; Bảo mật gói
            </h2>
            <p className="text-xs text-[var(--skypec-ink-muted)]">
              {report?.summary.note ?? 'Chạy kiểm tra manifest, đường dẫn, chữ hoa/thường và lời gọi Runtime API.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {proj.nestedManifestWarning && (
              <button
                type="button"
                onClick={fixNestedManifest}
                className="px-3 py-1.5 rounded bg-[#EECD2B] text-[#173549] text-xs font-bold cursor-pointer"
              >
                Đưa imsmanifest.xml về gốc
              </button>
            )}
            <button
              type="button"
              onClick={() => exportValidationReport('html')}
              disabled={!report}
              className="px-3 py-1.5 rounded border border-[var(--skypec-border)] text-xs hover:bg-[var(--skypec-surface)] cursor-pointer disabled:opacity-50"
            >
              Xuất báo cáo HTML
            </button>
            <button
              type="button"
              onClick={() => exportValidationReport('json')}
              disabled={!report}
              className="px-3 py-1.5 rounded border border-[var(--skypec-border)] text-xs hover:bg-[var(--skypec-surface)] cursor-pointer disabled:opacity-50"
            >
              Xuất JSON
            </button>
            <button
              type="button"
              disabled={validating}
              onClick={autoRepair}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Tự động sửa lỗi khả thi</span>
            </button>
            <button
              type="button"
              disabled={validating}
              onClick={runValidation}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${validating ? 'animate-spin' : ''}`} />
              <span>{validating ? 'Đang kiểm tra...' : 'Chạy Validator'}</span>
            </button>
          </div>
        </div>

        {report && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]">
              <div className="text-[var(--skypec-ink-muted)]">Lỗi nghiêm trọng (Error)</div>
              <div className="text-xl font-bold tabular-nums text-[#B91C1C]">{report.summary.errors}</div>
            </div>
            <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]">
              <div className="text-[var(--skypec-ink-muted)]">Cảnh báo (Warning)</div>
              <div className="text-xl font-bold tabular-nums text-[#B45309]">{report.summary.warnings}</div>
            </div>
            <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]">
              <div className="text-[var(--skypec-ink-muted)]">Thông tin (Info)</div>
              <div className="text-xl font-bold tabular-nums text-[#006C99]">{report.summary.info}</div>
            </div>
            <div className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]">
              <div className="text-[var(--skypec-ink-muted)]">Hạng mục đạt</div>
              <div className="text-xl font-bold tabular-nums text-[#15803D]">{report.summary.passedChecks}</div>
            </div>
          </div>
        )}

        {report && report.issues.length > 0 ? (
          <div className="border border-[var(--skypec-border)] rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--skypec-surface)] border-b border-[var(--skypec-border)]">
                <tr>
                  <th className="p-2.5">Mức độ</th>
                  <th className="p-2.5">Mã &amp; Tệp</th>
                  <th className="p-2.5">Mô tả &amp; Nguyên nhân</th>
                  <th className="p-2.5">Cách khắc phục</th>
                  <th className="p-2.5 text-right">Đi tới</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--skypec-border)]">
                {report.issues.map((issue) => (
                  <tr key={issue.id}>
                    <td className="p-2.5 align-top whitespace-nowrap font-semibold">
                      {issue.severity === 'Error' ? (
                        <span className="inline-flex items-center gap-1 text-[#B91C1C]">
                          <XCircle className="w-3.5 h-3.5" /> Error
                        </span>
                      ) : issue.severity === 'Warning' ? (
                        <span className="inline-flex items-center gap-1 text-[#B45309]">
                          <AlertTriangle className="w-3.5 h-3.5" /> Warning
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#006C99]">
                          <ShieldCheck className="w-3.5 h-3.5" /> Info
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 align-top font-mono">
                      <div className="font-semibold">{issue.code}</div>
                      <div className="text-[11px] text-[var(--skypec-ink-muted)]">{issue.file}</div>
                    </td>
                    <td className="p-2.5 align-top">
                      <div className="font-medium">{issue.message}</div>
                      <div className="text-[11px] text-[var(--skypec-ink-muted)] mt-0.5">{issue.cause}</div>
                    </td>
                    <td className="p-2.5 align-top text-[var(--skypec-ink-muted)]">{issue.howToFix}</td>
                    <td className="p-2.5 align-top text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openIssueFile(issue.file)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--skypec-border)] hover:bg-[#E6F2F7] hover:text-[#006C99] font-medium cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Mở tệp</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4 rounded border border-[#15803D]/30 bg-[#15803D]/5 text-xs flex items-center gap-2 text-[#15803D] font-medium">
            <CheckCircle2 className="w-4 h-4" />
            <span>Không có lỗi hay cảnh báo cấu trúc nào được phát hiện trong lần kiểm tra gần nhất.</span>
          </div>
        )}
      </section>

      {/* Converter & Exporter Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-[var(--skypec-border)]">
        <div className="p-5 rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-surface)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-[#006C99]" />
              <h3 className="font-display font-semibold text-sm">Chuyển đổi chuẩn SCORM 1.2 ↔ 2004</h3>
            </div>
            <span className="px-2 py-0.5 rounded bg-[var(--skypec-canvas)] border border-[var(--skypec-border)] text-[11px] font-mono">
              Hiện tại: {proj.scormVersion}
            </span>
          </div>
          <p className="text-xs text-[var(--skypec-ink-muted)]">
            Tạo bản sao dự án mới, chuyển đổi manifest, ánh xạ mô hình dữ liệu và nhúng cầu nối API tương thích. Không ghi đè gói gốc.
          </p>
          <div className="space-y-2.5">
            <select
              aria-label="Chuẩn đích chuyển đổi"
              value={targetVersion}
              onChange={(e) => setTargetVersion(e.target.value as '1.2' | '2004 3rd Edition')}
              className="w-full px-3 py-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] text-xs"
            >
              <option value="2004 3rd Edition">Chuyển sang SCORM 2004 3rd Edition</option>
              <option value="1.2">Chuyển sang SCORM 1.2</option>
            </select>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={analyzeConversion}
                className="px-3 py-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                Phân tích tương thích
              </button>
              <button
                type="button"
                disabled={converting}
                onClick={executeConversion}
                className="px-3.5 py-2 rounded bg-[#006C99] hover:bg-[#00587D] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {converting ? 'Đang tạo bản sao...' : 'Tạo bản chuyển đổi'}
              </button>
            </div>
          </div>

          {compatReport && (
            <div className="p-3 rounded bg-[var(--skypec-canvas)] border border-[var(--skypec-border)] text-xs space-y-2">
              <div className="font-semibold">
                Báo cáo ánh xạ: {compatReport.sourceVersion} → {compatReport.targetVersion}
              </div>
              <ul className="space-y-1">
                {compatReport.mappings.map((m) => (
                  <li key={m.from} className="text-[11px]">
                    <code className="font-mono">{m.from}</code> → <code className="font-mono">{m.to}</code> ({m.status}):{' '}
                    {m.detail}
                  </li>
                ))}
              </ul>
              {compatReport.estimatedDataLoss.map((loss) => (
                <p key={loss} className="text-[#B45309] font-medium">
                  Cảnh báo mất dữ liệu: {loss}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-surface)] flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Download className="w-4 h-4 text-[#006C99]" />
              <h3 className="font-display font-semibold text-sm">Xuất gói SCORM ZIP chuẩn LMS</h3>
            </div>
            <p className="text-xs text-[var(--skypec-ink-muted)]">
              Đóng gói toàn bộ nội dung đang chỉnh sửa với <code>imsmanifest.xml</code> ở thư mục gốc, tự động chuẩn hóa thẻ SCORM 1.2/2004, loại bỏ bản sao lưu gốc và tệp tạm hệ thống.
            </p>
            <ul className="text-xs space-y-1 text-[var(--skypec-ink)] pt-2">
              <li>· Chuẩn đóng gói: {proj.scormVersion}</li>
              <li>· Tổng số tệp xuất: {proj.fileCount} tệp</li>
              <li>· Trạng thái kiểm tra: {proj.validationStatus}</li>
            </ul>
          </div>

          <ExportButton
            projectId={proj.id}
            label={'Tải xuống gói SCORM (.zip)'}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549] font-bold text-sm cursor-pointer disabled:opacity-50"
          />
        </div>
      </section>
    </div>
  );
};
