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

Module Auth cấp phiên trong cookie HttpOnly `tm_session`. GET đọc theo phiên, API
ticket mutation kiểm tra origin cùng header `X-TM-Request: tickets`. Client Bearer
token cũ vẫn hoạt động. Chưa có phiên nhận HTTP 401; backend lấy user ID từ phiên.

## Phạm vi API

| Phương thức | Đường dẫn                                     | Hành vi                                                                      |
| ----------- | --------------------------------------------- | ---------------------------------------------------------------------------- |
| GET         | `/api/tickets`                                | Danh sách ticket được xem, có thể lọc bằng `workspaceId`                     |
| GET         | `/api/tickets/:id`                            | Chi tiết theo UUID, trả 404 nếu đã xóa hoặc không được xem                   |
| POST        | `/api/tickets`                                | Tạo ticket, chỉ thành viên có quyền ghi trong workspace                      |
| DELETE      | `/api/tickets/:id`                            | Người tạo xóa mềm qua `deleted_at`. Trigger xử lý các bản ghi liên quan      |
| GET         | `/api/schedule?from=2026-12-01&to=2026-12-31` | Ticket có khoảng ngày giao với khoảng truy vấn, chỉ gồm ticket được phép xem |

Khi tạo ticket, truyền `workspaceId` và `title`. Người được giao phải là thành viên đang hoạt động.
API dùng `estimate` theo giờ và lưu số phút làm tròn trong `estimate_minutes`. Các nhãn
`normal`, `in progress` và `in review` tương ứng với `medium`, `in_progress` và `review` trong MySQL.

`startDate` và `endDate` có dạng YYYY-MM-DD. Ticket mới đặt hạn ở cuối ngày theo
lịch MySQL. Nếu cả hai có giá trị, lịch hiển thị tất cả ngày thuộc khoảng (bao gồm
ngày đầu và cuối). Nếu chỉ có một ngày, ticket xuất hiện vào ngày đó; nếu không
có ngày nào, ticket không xuất hiện trên lịch. API vẫn trả `start` và `end` (exclusive)
cùng ngày start/due thực tế trong extendedProps.

## UI Schedule

- Giữ Ant Design Calendar, cùng MainLayout và ô tìm kiếm. Tháng hiện tại, Today,
  Previous/Next month; trong mỗi ô tối đa hai ticket và +N more để mở danh sách.
- Nhấn số ngày/vùng trống để mở drawer của ngày. Mỗi ticket ghi Space, mốc thời gian,
  estimate, status và priority; bấm mở Ticket Detail. Breadcrumb quay về ngày cũ.
- Dấu + trên ô ngày hoặc Add ticket trong drawer mở form tạo ticket. Chọn Space
  có quyền ghi; mặc định Due date là ngày chọn; điền Start/Due, estimate, status,
  assignees, priority và description. Không tạo event giả hay bảng events riêng.
- Tạo bằng POST /api/tickets và tải lại GET /api/schedule. Ticket cũng xuất hiện
  trong Tasks và Space tương ứng. Tìm kiếm theo title/Space. Giữ nguyên quyền xem
  dựa trên hàm can_view_ticket của MySQL.
- Google Calendar là giai đoạn tùy chọn sau: dùng Calendar API (events.list) và
  OAuth scope chỉ đọc, không iframe làm lịch chính. Event Google cần được phân biệt
  với ticket nội bộ và không tự biến thành ticket. Chưa cấu hình OAuth, chưa tích hợp.

Schema không thay đổi sau migration SetupTicketDates đã cung cấp ở bản Ticket Detail.
Không xóa volume MySQL.
