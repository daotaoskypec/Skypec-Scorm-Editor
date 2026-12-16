import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Download, Trash2 } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { t } from '../../shared/locales.ts';
import { TimelinePanel } from './TimelinePanel.tsx';

export const BottomDrawer: React.FC = () => {
  const {
    language,
    activeProject,
    centerTab,
    bottomTab,
    setBottomTab,
    bottomOpen,
    setBottomOpen,
    runtimeLogs,
    clearRuntimeLogs,
    consoleLogs,
    timelineDraft,
    timelineDirty,
    pendingTimelines,
  } = useStudioStore();

  const [logFilter, setLogFilter] = useState('');
  const [timelineHeight, setTimelineHeight] = useState<number>();
  const defaultHeight = centerTab === 'visual' ? 'clamp(160px, 22dvh, 230px)' : 'clamp(190px, 28dvh, 270px)';
  const drawerRef = useRef<HTMLDivElement>(null);
  const resizeDragRef = useRef<{ startY: number; startH: number } | null>(null);

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const drag = resizeDragRef.current;
      if (!drag) return;
      const nextH = Math.max(148, Math.min(460, window.innerHeight * 0.46, drag.startH + (drag.startY - ev.clientY)));
      setTimelineHeight(Math.round(nextH));
    };
    const onUp = () => {
      resizeDragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  if (!activeProject) return null;
  const proj = activeProject.project;
  const issues = activeProject.latestValidation?.issues ?? [];
  const trackCount = timelineDraft?.tracks.length ?? 0;

  const filteredLogs = runtimeLogs.filter(
    (l) =>
      !logFilter.trim() ||
      l.method.toLowerCase().includes(logFilter.toLowerCase()) ||
      l.element.toLowerCase().includes(logFilter.toLowerCase()) ||
      l.errorCode.includes(logFilter)
  );

  const exportRuntimeLogs = (format: 'csv' | 'json') => {
    const content =
      format === 'json'
        ? JSON.stringify(filteredLogs, null, 2)
        : [
            'Timestamp,Standard,SCO,Method,Element,Value,Return,ErrorCode',
            ...filteredLogs.map((l) =>
              [
                l.timestamp,
                l.standard,
                l.scoId,
                l.method,
                `"${l.element}"`,
                `"${l.value.replace(/"/g, '""')}"`,
                `"${l.returnValue.replace(/"/g, '""')}"`,
                l.errorCode,
              ].join(',')
            ),
          ].join('\n');
    const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.name}_runtime_logs.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="border-t border-[var(--skypec-border)] bg-[var(--skypec-surface)] flex flex-col shrink-0 relative">
      {/* Top Vertical Resize Handle when open */}
      {bottomOpen && bottomTab === 'timeline' && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Kéo để thay đổi chiều cao Dòng thời gian"
          title={language === 'vi' ? 'Kéo để chỉnh chiều cao, nhấp đúp để đặt lại' : 'Drag to resize, double-click to reset'}
          onPointerDown={(ev) => {
            if (!drawerRef.current) return;
            ev.currentTarget.setPointerCapture(ev.pointerId);
            resizeDragRef.current = { startY: ev.clientY, startH: drawerRef.current.offsetHeight };
          }}
          onDoubleClick={() => setTimelineHeight(undefined)}
          className="h-1.5 w-full touch-none cursor-ns-resize hover:bg-[#006C99]/30 transition-colors shrink-0"
        />
      )}

      {/* Drawer Header */}
      <div className="px-2 py-1 bg-[var(--skypec-canvas)] border-b border-[var(--skypec-border)] flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            data-testid="bottom-tab-timeline"
            aria-expanded={bottomTab === 'timeline' && bottomOpen}
            onClick={() => bottomTab === 'timeline' && bottomOpen ? setBottomOpen(false) : setBottomTab('timeline')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium whitespace-nowrap cursor-pointer ${
              bottomTab === 'timeline' ? 'bg-[#006C99] text-white' : 'text-[var(--skypec-ink-muted)] hover:text-[var(--skypec-ink)]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>
              Dòng thời gian ({trackCount}){timelineDirty || pendingTimelines.length ? ' *' : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('runtime')}
            className={`px-2.5 py-1 rounded font-medium whitespace-nowrap cursor-pointer ${
              bottomTab === 'runtime' ? 'bg-[#006C99] text-white' : 'text-[var(--skypec-ink-muted)] hover:text-[var(--skypec-ink)]'
            }`}
          >
            {t(language, 'runtimeLogs')} ({runtimeLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('problems')}
            className={`px-2.5 py-1 rounded font-medium whitespace-nowrap cursor-pointer ${
              bottomTab === 'problems' ? 'bg-[#006C99] text-white' : 'text-[var(--skypec-ink-muted)] hover:text-[var(--skypec-ink)]'
            }`}
          >
            {t(language, 'problems')} ({issues.length})
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('console')}
            className={`px-2.5 py-1 rounded font-medium whitespace-nowrap cursor-pointer ${
              bottomTab === 'console' ? 'bg-[#006C99] text-white' : 'text-[var(--skypec-ink-muted)] hover:text-[var(--skypec-ink)]'
            }`}
          >
            {t(language, 'console')} ({consoleLogs.length})
          </button>
        </div>

        <div className="flex items-center gap-2 min-w-0">
          {bottomTab === 'runtime' && bottomOpen && (
            <>
              <input
                type="search"
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value)}
                placeholder="Lọc method / element..."
                className="px-2 py-0.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] text-xs"
              />
              <button
                type="button"
                onClick={() => exportRuntimeLogs('csv')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--skypec-border)] hover:bg-black/5 cursor-pointer"
              >
                <Download className="w-3 h-3" /> CSV
              </button>
              <button
                type="button"
                onClick={clearRuntimeLogs}
                aria-label="Xóa nhật ký Runtime"
                className="p-1 rounded hover:text-[#B91C1C] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label={bottomOpen ? 'Thu gọn bảng dưới' : 'Mở rộng bảng dưới'}
            onClick={() => setBottomOpen(!bottomOpen)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            {bottomOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {bottomOpen && (
        <div
          ref={drawerRef}
          style={{ height: bottomTab === 'timeline' ? timelineHeight ?? defaultHeight : 'min(190px, 34dvh)', maxHeight: '46dvh' }}
          className={`bg-[var(--skypec-canvas)] text-xs ${
            bottomTab === 'timeline' ? 'overflow-hidden' : 'overflow-y-auto font-mono'
          }`}
        >
          {bottomTab === 'timeline' && <TimelinePanel />}

          {bottomTab === 'runtime' && (
            <table className="w-full text-left border-collapse">
              <thead className="bg-[var(--skypec-surface)] sticky top-0 border-b border-[var(--skypec-border)]">
                <tr>
                  <th className="py-1.5 px-3">Thời gian</th>
                  <th className="py-1.5 px-2">Chuẩn</th>
                  <th className="py-1.5 px-2">Method</th>
                  <th className="py-1.5 px-2">Element</th>
                  <th className="py-1.5 px-2">Value</th>
                  <th className="py-1.5 px-2">Return</th>
                  <th className="py-1.5 px-2">Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--skypec-border)]">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-4 text-center text-[var(--skypec-ink-muted)] font-sans">
                      Chưa có lời gọi SCORM API nào trong phiên này. Hãy tương tác với bài giảng trong Trình chạy thử.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((l) => (
                    <tr key={l.id} className={l.errorCode !== '0' ? 'bg-[#B91C1C]/10' : ''}>
                      <td className="py-1 px-3 tabular-nums whitespace-nowrap">
                        {new Date(l.timestamp).toLocaleTimeString('vi-VN')}
                      </td>
                      <td className="py-1 px-2">{l.standard}</td>
                      <td className="py-1 px-2 font-semibold text-[#006C99]">{l.method}</td>
                      <td className="py-1 px-2">{l.element}</td>
                      <td className="py-1 px-2 max-w-[200px] truncate">{l.value}</td>
                      <td className="py-1 px-2 max-w-[160px] truncate">{l.returnValue}</td>
                      <td className={`py-1 px-2 ${l.errorCode !== '0' ? 'text-[#B91C1C] font-bold' : ''}`}>
                        {l.errorCode}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {bottomTab === 'problems' && (
            <div className="p-3 space-y-1.5 font-sans">
              {issues.length === 0 ? (
                <div className="text-[var(--skypec-ink-muted)]">Không có lỗi hoặc cảnh báo.</div>
              ) : (
                issues.map((i) => (
                  <div key={i.id} className="flex items-start gap-2 py-1 border-b border-[var(--skypec-border)]">
                    <span
                      className={`font-semibold shrink-0 ${
                        i.severity === 'Error'
                          ? 'text-[#B91C1C]'
                          : i.severity === 'Warning'
                          ? 'text-[#B45309]'
                          : 'text-[#006C99]'
                      }`}
                    >
                      [{i.severity}]
                    </span>
                    <span className="font-mono text-[11px] shrink-0">{i.file}:</span>
                    <span>{i.message}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {bottomTab === 'console' && (
            <div className="p-3 space-y-1">
              {consoleLogs.length === 0 ? (
                <div className="text-[var(--skypec-ink-muted)] font-sans">Không có thông báo JS Console từ SCO.</div>
              ) : (
                consoleLogs.map((c) => (
                  <div key={c.id} className={c.level === 'error' ? 'text-[#B91C1C]' : ''}>
                    [{new Date(c.timestamp).toLocaleTimeString('vi-VN')}] [{c.level.toUpperCase()}] {c.message}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
