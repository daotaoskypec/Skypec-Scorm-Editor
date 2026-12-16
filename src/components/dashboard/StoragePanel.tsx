import React, { useEffect, useState } from 'react';
import { HardDrive, RefreshCw, Trash2 } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { fetchJson } from '../../shared/apiClient.ts';

type Usage = {
  workspaceBytes: number;
  databaseBytes: number;
  usedBytes: number;
  quotaBytes: number;
  freeBytes: number;
  totalBytes: number;
  projects: {
    id: string;
    name: string;
    contentBytes: number;
    backupBytes: number;
    snapshotBytes: number;
  }[];
};

const fmtSize = (n: number) => {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} GB`;
  return `${(n / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`;
};

export function StoragePanel({ refreshKey }: { refreshKey: string }) {
  const { setNotice, fetchProjects, language } = useStudioStore();
  const [data, setData] = useState<Usage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [removeBackups, setRemoveBackups] = useState(false);

  async function refresh() {
    setBusy(true);
    setError('');
    try {
      const d = await fetchJson<Usage>('/api/storage', undefined, 'Không thể đo dung lượng');
      setData(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runCleanup() {
    if (cleaning) return;
    setCleaning(true);
    setError('');
    try {
      const d = await fetchJson<Usage & { deletedSnapshots?: number; deletedBackups?: number; freedBytes?: number }>(
        '/api/storage/cleanup',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ removeBackups }),
        },
        'Không thể dọn dẹp dung lượng'
      );
      setData(d);
      setRemoveBackups(false);
      await fetchProjects();
      setNotice({
        type: 'success',
        text: `Đã dọn dẹp ${d.deletedSnapshots || 0} bản chụp cũ${
          d.deletedBackups ? ` và ${d.deletedBackups} ZIP gốc` : ''
        }, giải phóng ${fmtSize(d.freedBytes || 0)}.`,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCleaning(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refreshKey]);

  const quotaBytes = data?.quotaBytes || 2 * 1024 ** 3;
  const usedBytes = data?.usedBytes ?? ((data?.workspaceBytes ?? 0) + (data?.databaseBytes ?? 0));
  const usedPct = Math.min(100, Math.round((usedBytes / Math.max(1, quotaBytes)) * 100));
  const remainingQuota = Math.max(0, quotaBytes - usedBytes);

  return (
    <details className="rounded-lg border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] px-4 text-sm"
      open={Boolean(error || usedPct >= 85 || (data && data.freeBytes < 512 * 1024 * 1024))}>
      <summary className="cursor-pointer py-2.5 font-semibold">
        <HardDrive className="inline w-4 h-4 mr-2" />
        {language === 'vi' ? 'Dung lượng lưu trữ' : 'Storage'} · {fmtSize(usedBytes)} / {fmtSize(quotaBytes)}
        <progress className="ml-4 w-32 h-2 accent-[#006C99]" max={quotaBytes} value={Math.min(usedBytes, quotaBytes)} />
      </summary>
      <section className="pb-4 space-y-2.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-[#006C99]" />
          <h2 className="font-bold">Quản lý dung lượng lưu trữ (Giới hạn tối đa 2 GB)</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--skypec-ink-muted)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={removeBackups}
              onChange={(e) => setRemoveBackups(e.target.checked)}
              className="rounded border-[var(--skypec-border)]"
            />
            <span>Gồm cả ZIP gốc</span>
          </label>
          <button
            type="button"
            disabled={cleaning || busy}
            onClick={runCleanup}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--skypec-border)] hover:bg-black/5 text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5 text-[#006C99]" />
            <span>{cleaning ? 'Đang dọn dẹp…' : 'Dọn bản chụp & rác tạm'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={refresh}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#006C99] hover:underline cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            <span>{busy ? 'Đang đo…' : 'Làm mới'}</span>
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-[#B91C1C]">
          {error}
        </p>
      )}

      {data && (
        <>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs sm:text-sm">
            <span>
              Đã dùng Studio: <b>{fmtSize(usedBytes)}</b> / <b>{fmtSize(quotaBytes)}</b> ({usedPct}%)
            </span>
            <span>
              Còn lại trong hạn mức: <b>{fmtSize(remainingQuota)}</b>
            </span>
            <span className="text-[var(--skypec-ink-muted)]">
              Workspace: <b>{fmtSize(data.workspaceBytes)}</b> · CSDL: <b>{fmtSize(data.databaseBytes)}</b> · Ổ đĩa trống:{' '}
              <b>{fmtSize(data.freeBytes)}</b>
            </span>
          </div>

          <div className="space-y-1">
            {usedPct >= 85 && (
              <p role="alert" className="text-xs text-[#B91C1C]">
                Cảnh báo: dung lượng Studio đã dùng {usedPct}% giới hạn 2 GB. Hãy dọn bản chụp cũ hoặc xóa khóa học không dùng.
              </p>
            )}
            {data.freeBytes < 512 * 1024 * 1024 && (
              <p role="alert" className="text-xs text-[#B91C1C]">
                Cảnh báo: ổ đĩa vật lý còn dưới 512 MB. Hãy giải phóng dung lượng ngay.
              </p>
            )}
          </div>

          <details className="text-xs">
            <summary className="cursor-pointer font-medium text-[#006C99]">Chi tiết từng bài giảng</summary>
            <div className="overflow-x-auto mt-2">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--skypec-border)] text-[var(--skypec-ink-muted)]">
                    <th className="py-1 pr-3">Bài giảng</th>
                    <th className="py-1 pr-3">Nội dung</th>
                    <th className="py-1 pr-3">ZIP gốc</th>
                    <th className="py-1 pr-3">Bản chụp</th>
                    <th className="py-1">Tổng cộng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--skypec-border)]">
                  {data.projects.map((p) => (
                    <tr key={p.id}>
                      <td className="py-1 pr-3 font-medium">{p.name}</td>
                      <td className="py-1 pr-3 tabular-nums">{fmtSize(p.contentBytes)}</td>
                      <td className="py-1 pr-3 tabular-nums">{fmtSize(p.backupBytes)}</td>
                      <td className="py-1 pr-3 tabular-nums">{fmtSize(p.snapshotBytes)}</td>
                      <td className="py-1 tabular-nums font-semibold">
                        {fmtSize(p.contentBytes + p.backupBytes + p.snapshotBytes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <p className="text-xs text-[var(--skypec-ink-muted)]">
            Hỗ trợ tải tệp và gói SCORM tối đa 2 GB. Xóa bớt bản chụp thủ công trong tab Phiên bản hoặc nhấn Dọn bản chụp để tối ưu ổ đĩa.
          </p>
        </>
      )}
      </section>
    </details>
  );
}
