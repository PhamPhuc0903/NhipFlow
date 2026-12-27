# Ticket Detail

Bản này áp dụng sau `TM-tasks-kanban.zip`. Giao diện Ant Design bám Figma, dùng API
và MySQL thật, không chứa dữ liệu mẫu.

## Cập nhật Docker

Dừng phiên Compose Watch đang chạy nếu có, giải nén ZIP vào thư mục gốc và chạy:

```powershell
docker compose -f compose.yaml -f compose.dev.yaml up --build --watch
```

Service `migrate` chạy SetupNotifications và SetupTicketDates trước khi backend
ready. Migration bổ sung cột nullable `tickets.start_date DATE` nếu chưa tồn tại,
không sửa hoặc xóa dữ liệu cũ. Không dùng `docker compose down -v`.

Nếu chạy Node/MySQL trực tiếp, sau khi cấu hình DB:

```powershell
node --env-file-if-exists=apps/backend/.env scripts/SetupTicketDates.mjs
npm run build
```

Từ bản Schedule Figma, Calendar hiển thị tất cả ngày từ Start date đến Due date (bao gồm hai đầu). Start date và Due date của Ticket Detail được lưu riêng, có thể bỏ trống, kiểm tra Start không sau Due.

## UI

- Ticket detail mở bằng Expand trên Kanban. Tab title tối đa 100 ký tự khi active
  và 10 ký tự khi inactive (tính cả dấu rút gọn). Tooltip giữ tên đầy đủ. Các tab
  ticket chỉ lưu trong bộ nhớ của MainLayout tới khi reload/đăng xuất.
- Title và Estimate là input không border khi nghỉ, có outline khi focus; blur
  hoặc Enter lưu tự động; Escape hủy. Estimate nhận `30m`, `2h`, `1h 30m`
  hoặc số phút. Description lưu khi rời ô.
- Nút mũi tên chuyển đúng thứ tự Kanban: Open → In Progress → Done → In Review →
  Completed; check đánh dấu Completed ngay. Có dropdown chọn lại stage.
- Priority có icon cờ màu. Assignees một người hiện avatar và tên, nhiều người chỉ
  hiện avatar (tối đa 3 avatar rồi avatar +N). Space là tên workspace, không
  thay đổi workspace của ticket.
- Comments panel bên phải có gửi, reply, đóng/mở, ngày giờ và lịch sử đổi status.
  Trên màn hình hẹp panel chuyển xuống dưới. Mention chèn tên người tham gia
  dưới dạng text, dùng notification watcher hiện có, không có notification đặc biệt
  cho mention. Đính kèm file chưa hỗ trợ vì cần thiết kế lưu trữ và kiểm tra quyền tải.

## API

`GET /api/tickets/:id/thread`: danh sách comments và status activity.
`POST /api/tickets/:id/comments`: body (1–4000 ký tự), parentId tùy chọn phải cùng
ticket. Trigger hiện tại ghi activity và tạo notification cho watcher.

Quyền xem theo can_view_ticket; quyền comment dành cho người tạo, assignee hoặc
người có quyền share comment/edit đồng thời là thành viên workspace có quyền ghi.
Viewer chỉ xem. Các quyền sửa/assign/đổi trạng thái giữ như bản Kanban.

`POST /api/tickets` và `PATCH /api/tickets/:id` nhận thêm `startDate` theo
YYYY-MM-DD. Thay đổi start date được ghi activity; chỉnh dates vẫn giữ trigger
deadline/notification hiện có.

## Test

```powershell
npm run lint
npm run build
npm test
node --env-file-if-exists=apps/backend/.env --test scripts/TestTicketDetail.mjs
```

Integration test chạy trên database development local, không chạy production.
