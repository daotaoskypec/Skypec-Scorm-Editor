import { ExportButton } from '../common/ExportButton.tsx';
import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { ConverterCompatibilityReport } from '../../shared/types.ts';

export const ValidatorConverterPanel: React.FC = () => {
  const { activeProject, setActiveProjectPayload, openProject, setNotice } = useStudioStore();
  const [validating, setValidating] = useState(false);
  const [targetVersion, setTargetVersion] = useState<'1.2' | '2004 3rd Edition'>('2004 3rd Edition');
  const [compatReport, setCompatReport] = useState<ConverterCompatibilityReport | null>(null);
  const [converting, setConverting] = useState(false);

  if (!activeProject) return null;
  const proj = activeProject.project;
  const report = activeProject.latestValidation;

  const runValidation = async () => {
    setValidating(true);
    try {
      const res = await fetch(`/api/projects/${proj.id}/validate`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi chạy Validator');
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
      const res = await fetch(`/api/projects/${proj.id}/auto-repair`, {method:'POST'});
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setActiveProjectPayload(data.payload);
      setNotice({type:'info',text:`Đã sửa ${data.changes.length} file: ${data.changes.join(', ') || 'không có'}. ${data.warnings.join(' ')}`});
    } catch(e) {setNotice({type:'error',text:(e as Error).message});}
    finally {setValidating(false);}
  };

  const fixNestedManifest = async () => {
    const res = await fetch(`/api/projects/${proj.id}/fix-nested-manifest`, { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.payload) {
      setActiveProjectPayload(data.payload);
      setNotice({ type: 'success', text: 'Đã đưa imsmanifest.xml và nội dung về thư mục gốc workspace.' });
    }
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
    const res = await fetch(`/api/projects/${proj.id}/convert/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetVersion }),
    });
    const data = await res.json();
    if (res.ok) setCompatReport(data.report);
    else setNotice({ type: 'error', text: data.error });
  };

  const executeConversion = async () => {
    setConverting(true);
    try {
      const res = await fetch(`/api/projects/${proj.id}/convert/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetVersion }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi chuyển đổi');
      setNotice({
        type: 'success',
        text: `Đã tạo bản sao chuyển đổi sang ${targetVersion}. Đang mở dự án mới...`,
      });
      await openProject(data.convertedProject.id);
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--skypec-canvas)] p-6 space-y-8">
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

          <div className="flex items-center gap-2">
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
              className="px-3 py-1.5 rounded border border-[var(--skypec-border)] text-xs hover:bg-[var(--skypec-surface)] cursor-pointer"
            >
              Xuất báo cáo HTML
            </button>
            <button
              type="button"
              onClick={() => exportValidationReport('json')}
              disabled={!report}
              className="px-3 py-1.5 rounded border border-[var(--skypec-border)] text-xs hover:bg-[var(--skypec-surface)] cursor-pointer"
            >
              Xuất JSON
            </button>
            <button type="button" disabled={validating} onClick={autoRepair} className="px-3 py-1.5 rounded bg-[#EECD2B] text-[#173549] font-semibold">Tự sửa SCORM 1.2</button>
            <button
              type="button"
              disabled={validating}
              onClick={runValidation}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${validating ? 'animate-spin' : ''}`} />
              <span>{validating ? 'Đang kiểm tra...' : 'Chạy Validator'}</span>
            </button>
          </div>
        </div>

        {report && (
          <div className="grid grid-cols-4 gap-3 text-xs">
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
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-[#006C99]" />
            <h3 className="font-display font-semibold text-sm">Chuyển đổi chuẩn SCORM 1.2 ↔ 2004</h3>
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
                className="px-3.5 py-2 rounded bg-[#006C99] hover:bg-[#00587D] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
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
              Đóng gói toàn bộ nội dung đang chỉnh sửa với <code>imsmanifest.xml</code> ở thư mục gốc, tự động loại bỏ bản sao lưu gốc, lịch sử snapshot và dữ liệu học viên thử nghiệm.
            </p>
            <ul className="text-xs space-y-1 text-[var(--skypec-ink)] pt-2">
              <li>· Chuẩn đóng gói: {proj.scormVersion}</li>
              <li>· Tổng số tệp xuất: {proj.fileCount} tệp</li>
              <li>· Trạng thái kiểm tra: {proj.validationStatus}</li>
            </ul>
          </div>

          <ExportButton projectId={proj.id} label={'Tải xuống gói SCORM (.zip)'} className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549] font-bold text-sm disabled:opacity-50" />
        </div>
      </section>
    </div>
  );
};
