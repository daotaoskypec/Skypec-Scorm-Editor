# Studio 2.3 – Editor & Export
- Điều chỉnh kéo thả theo tọa độ ban đầu, bù sai lệch hình học, ngưỡng 5px; không kéo phần tử fixed/sticky.
- Tăng kích thước chữ và biểu tượng thanh công cụ, bảng thuộc tính.
- Khi đăng ký tài nguyên, giữ nguyên XML ngoài resource đích thay vì tái tạo organization/sequencing. Phạm vi hiện tại: resource có thẻ đóng, đường dẫn thông thường.
- Xuất ZIP loại bỏ schemaLocation cục bộ không tồn tại, kiểm tra SCO liên kết với organization. Không thay thế kiểm tra XSD hoặc LMS thật.
- Giữ nguyên logo, cấu trúc dự án, chức năng trước đó. Chưa chạy build hoặc kiểm thử trình duyệt/LMS do thiếu dependencies.
- Cập nhật toàn bộ thư mục qua GitHub Desktop, chạy npm install, npm run lint, npm test, npm run build, npm run dev.
