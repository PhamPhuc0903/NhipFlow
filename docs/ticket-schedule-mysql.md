# Ticket và lịch trên MySQL

Schema và pool kết nối gốc nằm trong
`database/init_query.sql` và `lib/database.js`. Không chạy lại script khởi tạo trên cơ sở dữ liệu đang sử dụng.

## Chạy trên máy cá nhân

1. Dùng Node.js 22.24 và MySQL 8 có sẵn các bảng, trigger và hàm `can_view_ticket` của dự án.
2. Giữ nguyên `apps/backend/.env` nếu đã có. Nếu chưa có, sao chép file mẫu ở cùng thư mục thành
   `.env`, sau đó điền cấu hình MySQL. Không commit thông tin kết nối.
3. Chạy `npm ci --include=optional` ở thư mục gốc rồi chạy `npm run dev`.
4. Mở đường dẫn `/schedule` trên máy chủ Vite. Vite chuyển tiếp `/api` đến backend ở cổng 3000.
   Nếu thay đổi cổng, đặt biến môi trường `API_PROXY_TARGET` cho tiến trình Vite.
5. Chạy `npm run check` tại thư mục gốc để kiểm tra trước khi tạo PR.
6. Khi phát hành, ưu tiên chuyển tiếp `/api` về Express trên cùng domain. Nếu frontend gọi sang origin khác,
   đặt `VITE_API_URL` cho frontend khi build và `FRONTEND_ORIGIN` cho backend. Chỉ dùng địa chỉ công khai ở biến `VITE_*`.
   Kiểm tra trình duyệt có gửi cookie phiên cho origin của API.

## Phiên đăng nhập

Source không có màn hình đăng nhập hoặc API cấp phiên. Những API dưới đây dùng một phiên đã có
trong bảng `user_sessions`. Mã truy cập của phiên được đối chiếu qua giá trị SHA-256 dạng hex
trong cột `token_hash`. Phiên phải còn hạn, chưa bị thu hồi, tài khoản còn hoạt động.
Nếu module đăng nhập của nhóm dùng quy ước khác, đồng bộ hàm `requireSession` ở `apps/backend/src/http.ts`.

- Các yêu cầu dùng header `Authorization: Bearer <token>`. Khi đọc dữ liệu bằng GET, trình duyệt cũng
  có thể gửi cookie `tm_session` do backend đăng nhập cấp. Nên đặt cookie HttpOnly và dùng HTTPS khi triển khai.
- Chưa có phiên sẽ nhận HTTP 401. Backend lấy người thao tác từ phiên.
- `GET /api/health` chỉ kiểm tra tiến trình API và không cần đăng nhập.

## Phạm vi API

| Phương thức | Đường dẫn                                     | Hành vi                                                                 |
| ----------- | --------------------------------------------- | ----------------------------------------------------------------------- |
| GET         | `/api/tickets`                                | Danh sách ticket được xem, có thể lọc bằng `workspaceId`                |
| GET         | `/api/tickets/:id`                            | Chi tiết theo UUID, trả 404 nếu đã xóa hoặc không được xem              |
| POST        | `/api/tickets`                                | Tạo ticket, chỉ thành viên có quyền ghi trong workspace                 |
| DELETE      | `/api/tickets/:id`                            | Người tạo xóa mềm qua `deleted_at`. Trigger xử lý các bản ghi liên quan |
| GET         | `/api/schedule?from=2026-12-01&to=2026-12-31` | Hạn của ticket được xem, tính cả hai ngày biên                          |

Khi tạo ticket, truyền `workspaceId` và `title`. Người được giao phải là thành viên đang hoạt động.
API dùng `estimate` theo giờ và lưu số phút làm tròn trong `estimate_minutes`. Các nhãn
`normal`, `in progress` và `in review` tương ứng với `medium`, `in_progress` và `review` trong MySQL.

`endDate` có dạng `YYYY-MM-DD`. Ticket mới đặt hạn ở cuối ngày theo lịch của cơ sở dữ liệu.
Lịch hiển thị một ngày cho từng hạn. Nếu có `startDate` khác `endDate`, API trả 400 vì bảng
`tickets` chỉ có `deadline`. Không có thao tác tự động thay đổi các ticket đã tồn tại.

Lịch hiển thị hạn của các ticket trong các tuần đang xem. Ô tìm kiếm lọc theo tiêu đề trong dữ liệu hiện có. Bấm vào ticket để xem ngày đến hạn, trạng thái và độ ưu tiên.
