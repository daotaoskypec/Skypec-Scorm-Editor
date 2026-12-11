# SCORM SKYPEC Studio 2.0

Bản mã nguồn đầy đủ kế thừa GitHub-storage-tools, không kèm dữ liệu học viên, workspace hay node_modules. Không phải bản cài đặt độc lập.

## Chạy trên Windows / máy chủ
Cần Node.js 22.13+ (ưu tiên Node 24 LTS tương thích với Vite), npm hoặc Bun. Tại thư mục chứa package.json:

```sh
npm install
npm run lint
npm test
npm run build
npm run dev
```
Mở http://localhost:3000. Có thể cấu hình PORT. Với Bun, dùng `bun install` thay npm install. Giữ file lock tương ứng với trình quản lý gói đã dùng. Sao lưu data/ và workspaces/ trước khi cập nhật. Không đưa dữ liệu này lên GitHub. Không triển khai công khai khi chưa bổ sung xác thực, phân quyền và kiểm tra cô lập nội dung SCORM.

## Thay đổi 2.0
- Công cụ định dạng nâng cao: độ mờ, giãn chữ, giãn dòng, viền (kiểu, màu, độ dày), bóng. Kết nối store, preview, lưu HTML và slide overrides.
- Chặn thao tác lưu trùng tại bảng thuộc tính, hiển thị lỗi mạng.
- Khôi phục snapshot qua thư mục tạm, giữ nội dung trước đó nếu lập chỉ mục thất bại; kiểm tra dung lượng trước khi sao chép. Không tự xóa bản sao lưu.
- Dashboard có thanh dung lượng và cảnh báo dưới 1 GB; số liệu dung lượng logic không phải block vật lý.
- Export giữ kiểm tra Manifest và CRC, chặn trường hợp Manifest lồng thư mục có tài nguyên bên ngoài vì không thể tự dời an toàn. Kiểm tra Manifest xuất không cần sửa lần nữa.
- UUID cho lịch sử xuất; script test và cấu hình PORT.

## Kiểm thử và giới hạn
Đã transpile kiểm tra cú pháp 43 file TS/TSX (gồm server, không phải typecheck đầy đủ). 5 test bảo mật và lưu trữ chạy thành công. Test runtime bị chặn vì thiếu fast-xml-parser; npm registry không truy cập được trong môi trường tạo gói. Chưa build, chạy trình duyệt hay import LMS. Chưa xác nhận toàn bộ schema SCORM. Chưa bổ sung undo/redo trực quan, nhóm đa đối tượng, nén media hoặc dedup toàn cục. Các chức năng kế thừa cần kiểm thử hồi quy. Khôi phục snapshot không phải giao dịch chống mất điện; cần sao lưu ngoài hệ thống.

## Nghiệm thu
1. Nhập GT083 gốc, chỉnh văn bản và hình, lưu, mở lại, xuất ZIP và import LMS.
2. Thử các công cụ định dạng mới với HTML tĩnh và slide động, kiểm tra nội dung sau khi xuất.
3. Thử click, kéo, resize ở nhiều mức zoom; kiểm tra không nhảy đối tượng.
4. Tạo snapshot, sửa, khôi phục, kiểm tra file và chỉ mục; thử thiếu dung lượng.
5. Chạy test, lint, build; kiểm tra console, LMS Simulator và LMS thực tế.

## Nhận diện SKYPEC
Logo do người dùng cung cấp, lưu tại `public/brand/`. Vite sao chép thư mục public khi build. Logo chỉ xuất hiện trong giao diện Studio, không thay đổi nội dung SCORM.
