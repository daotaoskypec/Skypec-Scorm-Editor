import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { t } from '../../shared/locales.ts';
import { fetchJson } from '../../shared/apiClient.ts';

export const GuideModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-label="Hướng dẫn sử dụng SCORM STUDIO PRO"
        className="w-full max-w-2xl bg-[var(--skypec-canvas)] text-[var(--skypec-ink)] rounded-lg border border-[var(--skypec-border)] shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#006C99] text-white">
          <h2 className="font-display font-semibold text-base">Hướng dẫn &amp; Phạm vi hỗ trợ thực tế</h2>
          <button type="button" onClick={onClose} aria-label="Đóng hướng dẫn" className="p-1 rounded hover:bg-white/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3 text-sm leading-relaxed max-h-[70vh] overflow-y-auto">
          <p>
            <strong>1. Nhập gói SCORM an toàn:</strong> Kéo thả tệp <code>.zip</code> vào Bảng điều khiển. Hệ thống tự động quét Zip Slip, Zip Bomb, XXE và lưu bản sao lưu gốc nguyên vẹn trước khi giải nén vào workspace cô lập.
          </p>
          <p>
            <strong>2. Chạy thử &amp; Mô phỏng LMS:</strong> Trình chạy thử cung cấp đồng bộ cả <code>window.API</code> (SCORM 1.2) và <code>window.API_1484_11</code> (SCORM 2004 3rd/4th Ed), hỗ trợ lưu điểm, trạng thái, bookmark, <code>suspend_data</code>, Resume và Attempt mới vào SQLite.
          </p>
          <p>
            <strong>3. Mức độ chỉnh sửa theo công cụ xuất bản:</strong> Các gói HTML5 thuần hoặc Lectora hỗ trợ chỉnh sửa trực quan, văn bản, câu hỏi và mã nguồn đầy đủ. Các gói biên dịch phức tạp (Storyline, Captivate, Rise, iSpring) được nhận diện tự động và hỗ trợ sửa Manifest, thay thế Media và mã nguồn ở mức khả thi.
          </p>
          <p>
            <strong>4. Kiểm tra &amp; Xuất bản:</strong> Bộ Validator nội bộ kiểm tra cấu trúc manifest, tham chiếu tệp, chữ hoa/thường và lời gọi API trước khi xuất gói ZIP sạch với <code>imsmanifest.xml</code> ở thư mục gốc.
          </p>
          <p className="text-xs text-[var(--skypec-ink-muted)] pt-2 border-t border-[var(--skypec-border)]">
            Lưu ý môi trường: Phiên bản Web/Node.js chạy đầy đủ trên máy chủ Express + SQLite cục bộ. Bộ cài đặt đóng gói desktop Windows EXE/MSI yêu cầu build Electron trên hệ điều hành Windows/CI.
          </p>
        </div>
      </div>
    </div>
  );
};

export const SettingsModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { language, setLanguage, darkMode, toggleDarkMode } = useStudioStore();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-label={t(language, 'settings')}
        className="w-full max-w-md bg-[var(--skypec-canvas)] text-[var(--skypec-ink)] rounded-lg border border-[var(--skypec-border)] shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#006C99] text-white">
          <h2 className="font-display font-semibold text-base">{t(language, 'settings')}</h2>
          <button type="button" onClick={onClose} aria-label={language === 'vi' ? 'Đóng cài đặt' : 'Close settings'} className="p-1 rounded hover:bg-white/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-sm">
          <div className="flex items-center justify-between">
            <label htmlFor="lang-select" className="font-medium">{t(language, 'language')}</label>
            <select
              id="lang-select"
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'vi' | 'en')}
              className="px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] text-[var(--skypec-ink)]"
            >
              <option value="vi">{language === 'vi' ? 'Tiếng Việt (Mặc định)' : 'Tiếng Việt (Default)'}</option>
              <option value="en">English</option>
            </select>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-medium">{language === 'vi' ? 'Giao diện hiển thị' : 'Appearance'}</span>
            <button
              type="button"
              onClick={toggleDarkMode}
              className="px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] hover:bg-[#006C99] hover:text-white transition-colors cursor-pointer"
            >
              {darkMode ? t(language, 'lightMode') : t(language, 'darkMode')}
            </button>
          </div>
          <div className="pt-2 border-t border-[var(--skypec-border)] text-xs text-[var(--skypec-ink-muted)]">
             {language === 'vi'
              ? 'Trợ lý AI sử dụng khóa API phía máy chủ. Các tính năng mở, sửa, chạy thử, kiểm tra và xuất SCORM hoạt động ngoại tuyến.'
              : 'The AI assistant uses a server-side API key. Opening, editing, previewing, validating and exporting SCORM packages work offline.'}
          </div>
        </div>
      </div>
    </div>
  );
};

export const CreateHtml5Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCreated: (projectId: string) => void;
}> = ({ open, onClose, onCreated }) => {
  const [title, setTitle] = useState('Bài giảng HTML5 SKYPEC');
  const [version, setVersion] = useState<'1.2' | '2004 3rd Edition'>('1.2');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErr('Vui lòng nhập tên khóa học.');
      return;
    }
    setSubmitting(true);
    setErr('');
    try {
      const data = await fetchJson<{ project: { id: string } }>(
        '/api/projects/create-html5-scorm',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, version }),
        },
        'Tạo gói thất bại'
      );
      onCreated(data.project.id);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-label="Đóng gói HTML5 thành SCORM"
        className="w-full max-w-md bg-[var(--skypec-canvas)] text-[var(--skypec-ink)] rounded-lg border border-[var(--skypec-border)] shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#006C99] text-white">
          <h2 className="font-display font-semibold text-base">Đóng gói HTML5 thành SCORM</h2>
          <button type="button" onClick={onClose} aria-label="Đóng hộp thoại" className="p-1 rounded hover:bg-white/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm">
          <div>
            <label htmlFor="html5-title" className="block font-medium mb-1">Tên khóa học</label>
            <input
              id="html5-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]"
            />
          </div>
          <div>
            <label htmlFor="html5-ver" className="block font-medium mb-1">Chuẩn SCORM đích</label>
            <select
              id="html5-ver"
              value={version}
              onChange={(e) => setVersion(e.target.value as '1.2' | '2004 3rd Edition')}
              className="w-full px-3 py-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)]"
            >
              <option value="1.2">SCORM 1.2 (Khuyến nghị LMS phổ thông)</option>
              <option value="2004 3rd Edition">SCORM 2004 3rd Edition</option>
            </select>
          </div>
          {err && <p className="text-xs text-[#B91C1C] font-medium">{err}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded border border-[var(--skypec-border)] hover:bg-[var(--skypec-surface)] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer"
            >
              {submitting ? 'Đang tạo...' : 'Tạo gói SCORM'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  message: string;
  warningText?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}> = ({
  open,
  title,
  message,
  warningText,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md bg-[var(--skypec-canvas)] text-[var(--skypec-ink)] rounded-lg border border-[var(--skypec-border)] shadow-xl overflow-hidden"
      >
        <div
          className={`flex items-center justify-between px-5 py-3.5 text-white ${
            danger ? 'bg-[#B91C1C]' : 'bg-[#006C99]'
          }`}
        >
          <h2 className="font-display font-semibold text-base">{title}</h2>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Đóng hộp thoại"
            className="p-1 rounded hover:bg-white/20 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3 text-sm">
          <p className="leading-relaxed">{message}</p>
          {warningText && (
            <div className="p-3 rounded border border-[#F59E0B]/40 bg-[#FEF3C7] text-[#92400E] text-xs font-medium">
              {warningText}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="px-4 py-2 rounded border border-[var(--skypec-border)] hover:bg-[var(--skypec-surface)] cursor-pointer disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={`px-4 py-2 rounded text-white font-semibold cursor-pointer disabled:opacity-50 ${
                danger ? 'bg-[#B91C1C] hover:bg-[#991B1B]' : 'bg-[#006C99] hover:bg-[#00587D]'
              }`}
            >
              {busy ? 'Đang xử lý...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const PromptDialog: React.FC<{
  open: boolean;
  title: string;
  label: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  busy?: boolean;
  onSubmit: (value: string) => void | Promise<void>;
  onCancel: () => void;
}> = ({
  open,
  title,
  label,
  initialValue = '',
  placeholder = '',
  confirmLabel = 'Lưu',
  busy = false,
  onSubmit,
  onCancel,
}) => {
  const [value, setValue] = useState(initialValue);

  React.useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md bg-[var(--skypec-canvas)] text-[var(--skypec-ink)] rounded-lg border border-[var(--skypec-border)] shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#006C99] text-white">
          <h2 className="font-display font-semibold text-base">{title}</h2>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Đóng hộp thoại"
            className="p-1 rounded hover:bg-white/20 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && value.trim()) onSubmit(value.trim());
          }}
          className="p-5 space-y-4 text-sm"
        >
          <div>
            <label htmlFor="studio-prompt-input" className="block font-medium mb-1">
              {label}
            </label>
            <input
              id="studio-prompt-input"
              autoFocus
              value={value}
              placeholder={placeholder}
              onChange={(e) => setValue(e.target.value)}
              className="w-full px-3 py-2 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] font-mono text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="px-4 py-2 rounded border border-[var(--skypec-border)] hover:bg-[var(--skypec-surface)] cursor-pointer disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={busy || !value.trim()}
              className="px-4 py-2 rounded bg-[#006C99] hover:bg-[#00587D] text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Đang xử lý...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

