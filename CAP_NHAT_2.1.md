# Cập nhật bản đầy đủ – Google AI Studio

Bản sửa lỗi phân giải module: 115 import nội bộ có phần mở rộng rõ ràng; giữ nguyên dependency và chức năng.

## Windows – dùng Git, không upload từng file
1. Cài Git hoặc GitHub Desktop. Clone https://github.com/daotaoskypec/Skypec-Scorm-Editor.git vào thư mục riêng.
2. Giải nén ZIP vào thư mục khác. Sao chép toàn bộ nội dung (kể cả src, public, tests, scripts, .gitignore) vào thư mục clone; không xóa .git. Có thể dùng CAP_NHAT_GITHUB.ps1 với -RepoPath là đường dẫn clone.
3. Trong thư mục clone chạy `node scripts/check-source.mjs`, `git add --all`, `git status`, `git diff --cached --stat`. Kiểm tra không có dữ liệu riêng tư hoặc khóa API trong danh sách.
4. Chạy `git commit -m "Fix source imports and verify full project"` rồi `git push origin main`.
5. Kiểm tra GitHub có src/core/storage.ts và scripts/check-source.mjs. Đồng bộ lại commit mới trong Google AI Studio (hoặc nhập lại repository vào dự án thử nghiệm mới).
6. Chạy npm install, npm run dev. Kiểm tra log SKYPEC: 55 required source files present.

Kiểm tra đã thực hiện: danh sách file và cú pháp TypeScript/TSX. Chưa build hoặc chạy đầy đủ do thiếu dependency trong cache. Chưa kiểm thử LMS. Nếu lỗi tiếp tục, gửi log mới.
