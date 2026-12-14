import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { parseJsonResponse } from '../../shared/apiClient.ts';

export function ExportButton({
  projectId,
  label,
  className,
}: {
  projectId: string;
  label: string;
  className: string;
}) {
  const [phase, setPhase] = useState<'idle' | 'saving' | 'exporting'>('idle');
  const setNotice = useStudioStore((s) => s.setNotice);
  const flushPendingEditsBeforeExport = useStudioStore((s) => s.flushPendingEditsBeforeExport);
  const busy = phase !== 'idle';

  async function run() {
    if (busy) return;
    setPhase('saving');
    try {
      const flush = await flushPendingEditsBeforeExport(projectId);
      if (!flush.ok) {
        setNotice({
          type: 'error',
          text: flush.error || 'Không thể lưu các chỉnh sửa đang chờ trước khi xuất SCORM.',
        });
        return;
      }

      setPhase('exporting');
      const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/export-zip`);
      if (!r.ok) {
        const d = await parseJsonResponse<{ error?: string }>(r);
        throw new Error(d?.error || `HTTP ${r.status}`);
      }
      if (!r.headers.get('content-type')?.includes('application/zip')) {
        await parseJsonResponse(r);
        throw new Error('Máy chủ không trả về ZIP');
      }
      const blob = await r.blob();
      const sig = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      if (sig[0] !== 80 || sig[1] !== 75 || sig[2] !== 3 || sig[3] !== 4) {
        throw new Error('Dữ liệu ZIP không hợp lệ');
      }
      const header = r.headers.get('content-disposition') || '';
      const encoded = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      let name = 'SCORM.zip';
      if (encoded) {
        try {
          name = decodeURIComponent(encoded);
        } catch {
          // keep default filename
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setNotice({
        type: 'success',
        text:
          flush.savedCount > 0
            ? `Đã tự động lưu ${flush.savedCount} thay đổi đang chờ và tạo gói SCORM ZIP. Hãy kiểm thử import trên LMS.`
            : 'Đã tạo ZIP. Hãy kiểm thử import trên LMS.',
      });
    } catch (e) {
      setNotice({ type: 'error', text: `Xuất SCORM thất bại: ${(e as Error).message}` });
    } finally {
      setPhase('idle');
    }
  }

  return (
    <button type="button" disabled={busy} onClick={run} className={className}>
      <Download className="w-4 h-4" />
      <span>
        {phase === 'saving' ? 'Đang lưu thay đổi…' : phase === 'exporting' ? 'Đang đóng gói…' : label}
      </span>
    </button>
  );
}
