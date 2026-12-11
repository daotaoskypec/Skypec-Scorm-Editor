# SCORM SKYPEC – cập nhật trình chỉnh sửa

- Chế độ Chọn không thay đổi style. Chế độ Di chuyển: kéo thanh Di chuyển hoặc các tay nắm; có ngưỡng 4px, pointer capture, hiệu chỉnh tỷ lệ cha, Escape hủy kéo. Lưu thay đổi để ghi vào gói.
- Chèn hình chữ nhật, ellipse, đường thẳng từ menu Hình khối. Chỉnh màu nền, kích thước, bo góc và vị trí ở Thuộc tính. Văn bản có thêm chọn phông chữ, các công cụ định dạng cũ được giữ lại. Chỉ thuộc tính đã thay đổi mới được lưu.
- Validator có nút Tự sửa SCORM 1.2: sửa thuộc tính isvisible bị thiếu giá trị, kiểm tra cú pháp XML, sửa runtime GT083 khi cả hai SHA-256 khớp chính xác. Giữ tham chiếu XSD, cảnh báo cần xác thực XSD/LMS. Tạo snapshot trước khi sửa và lập lại chỉ mục/validation sau khi sửa. Không tự đổi SCORM 2004.
- Giữ dữ liệu và workspaces từ bản gốc. Không công bố ZIP này công khai nếu chứa dữ liệu nội bộ.

## Chạy
Cài dependencies theo package.json/bun.lock (ưu tiên môi trường dự án gốc), sau đó `npm run dev`. Chạy `npm run lint` và `npm run build` trong môi trường có đủ dependencies.

## Kiểm tra thủ công
1. Mở bài giảng, chọn đối tượng nhiều lần: không đổi vị trí/kiểu chữ.
2. Chuyển chế độ Di chuyển, kéo thanh và tay nắm, thử Escape, click không kéo, thử slide có CSS scale.
3. Chèn ba hình khối, sửa màu/kích thước; lưu, mở lại, xuất ZIP và kiểm tra trên LMS.
4. Chọn văn bản DOM đơn giản, sửa chữ/font, lưu; kiểm tra slide khác không bị thay đổi.
5. Nhập GT083 gốc, chạy Tự sửa SCORM 1.2, xem báo cáo và snapshot, xuất gói và thử LMS.

## Giới hạn
Đã kiểm tra cú pháp 38 file TS/TSX và JavaScript bridge, xác minh SHA-256 hai file GT083, kiểm tra cú pháp XML sau sửa bằng lxml và JS thay thế bằng node --check. Không cài được dependencies trong môi trường offline nên chưa chạy build, lint đầy đủ, browser E2E hoặc LMS. Chưa xử lý mọi dạng SCORM, canvas/WebGL, văn bản nhiều phần tử con, transform xoay/skew phức tạp hoặc chuyển đổi 2004 đầy đủ. Các chức năng simulator/converter hiện hữu chưa được nâng cấp toàn diện. Preview hiện hữu vẫn dùng iframe cùng origin; chỉ mở gói tin cậy, chưa hoàn thành cô lập bảo mật. Cần kiểm thử trước triển khai sản xuất.

## Export hotfix
Export tự sửa thuộc tính isvisible thiếu giá trị của SCORM 1.2, bỏ đúng cặp schemaLocation tùy chọn bị thiếu trong GT083, kiểm tra XML và tham chiếu tài nguyên, rồi đọc lại ZIP với CRC. Không thay Runtime hoặc nội dung đã chỉnh sửa. Chưa xác thực XSD đầy đủ hay chạy LMS thực tế.

## Bản nâng cấp quản lý lưu trữ
- Dashboard: đo dung lượng logic workspace, dữ liệu, ZIP gốc, snapshot; hiển thị dung lượng ổ đĩa còn trống.
- Phiên bản: xóa snapshot có xác nhận; bảo vệ snapshot ban đầu; xác nhận trước khi khôi phục.
- Snapshot mới ưu tiên copy-on-write nếu filesystem hỗ trợ, tự fallback sao chép thông thường. Không giảm dung lượng các snapshot cũ tự động.
- Inspector: dịch X/Y 1 hoặc 10 px đối với phần tử có tọa độ pixel; vuông hóa theo chiều rộng pixel. Lưu thay đổi như trước.
- Hai nút xuất ZIP dùng fetch, kiểm tra phản hồi, hiển thị lỗi thay vì mở trang JSON.
- Giữ nguyên exporter chuẩn hóa Manifest của bản export-fix. Không nén lại ảnh/video hay xóa tài nguyên bài giảng.
- Kiểm tra cú pháp TypeScript bằng transpileModule; chưa chạy build đầy đủ hoặc LMS thực tế.
