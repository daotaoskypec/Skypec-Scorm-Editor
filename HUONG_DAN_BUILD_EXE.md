# Hướng dẫn đóng gói thành file `.exe` chạy Offline trên Windows

Ứng dụng đã được cấu hình sẵn **Electron** (`electron/main.cjs`, `electron-builder.json`, `scripts/build-desktop.mjs`) để chạy hoàn toàn **offline** trên Windows:
- Toàn bộ cơ sở dữ liệu SQLite (`scorm-studio.sqlite`) và các gói SCORM được lưu tự động tại thư mục dữ liệu người dùng Windows:
  `%APPDATA%\SKYPEC SCORM Studio\` (không bị mất khi cập nhật app và không gặp lỗi quyền ghi `Program Files`).
- Tự động chọn cổng nội bộ trống (`127.0.0.1`), không xung đột cổng với ứng dụng khác.
- Tạo cả **bộ cài đặt (`Setup .exe`)** và **bản chạy ngay không cần cài (`Portable .exe`)**.

---

## Yêu cầu trên máy Windows đóng gói
1. Cài đặt **Node.js phiên bản 22.13 trở lên** (khuyến nghị bản LTS 22.x tại https://nodejs.org).
2. Kết nối Internet trong lúc đóng gói lần đầu để tải bộ Electron Runtime (~100 MB). Sau khi tạo xong `.exe`, ứng dụng chạy **100% offline**.

## Cách đóng gói nhanh (khuyên dùng)
1. Tải toàn bộ thư mục mã nguồn dự án về máy tính Windows và giải nén.
2. Nhấp đúp chạy tệp **`build-exe.bat`** (hoặc mở Command Prompt / PowerShell trong thư mục dự án và chạy các lệnh bên dưới).
3. Sau khi hoàn tất, mở thư mục **`release\`** sẽ thấy 2 tệp:
   - `SKYPEC SCORM Studio-2.0.0-x64-nsis.exe`: Bộ cài đặt Windows (tạo shortcut Desktop & Start Menu).
   - `SKYPEC SCORM Studio-2.0.0-Portable-x64.exe`: Bản chạy trực tiếp không cần cài đặt (có thể chép sang USB / máy khác).

## Hoặc chạy thủ công bằng dòng lệnh
```powershell
npm install
npm run build:desktop
npx --yes -p electron@35.2.0 -p electron-builder@25.1.8 electron-builder --win --x64
```

## Lưu ý về Trợ lý AI khi chạy Offline
- Tất cả các tính năng biên tập SCORM, Dòng thời gian, trình chạy thử LMS, kiểm chuẩn và xuất gói `.zip` hoạt động hoàn toàn offline.
- Nếu muốn dùng thêm tính năng **Trợ lý AI** khi máy có mạng, tạo tệp `.env` bên trong `%APPDATA%\SKYPEC SCORM Studio\.env` với dòng `GEMINI_API_KEY=...`.
