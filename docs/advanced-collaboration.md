# Advanced Collaboration & Personal Productivity

Nâng cấp mở rộng các API và dữ liệu MySQL hiện có, không thay thế Kanban, Sprint, Notifications hoặc Schedule.

## Sử dụng

- **My Work:** xem ticket được giao hoặc đang theo dõi, lọc công việc đang mở, quá hạn, đến hạn hôm nay, sắp tới, chưa có hạn và hoàn tất. Inbox hiển thị tối đa 5 thông báo chưa đọc trong trang mới nhất; mở Notifications để quản lý toàn bộ.
- **Space chat:** chọn Space ở đầu trang hoặc menu Space. Tin nhắn được cập nhật qua luồng SSE hiện có, 50 tin mỗi trang. Owner/Admin/Member có thể gửi và xóa tin nhắn của chính mình; Viewer chỉ đọc. Thành viên đã bị gỡ khỏi Space không còn quyền truy cập lịch sử. Xóa tin không phải xóa vật lý. Chat hiện là hội thoại chung của Space, chưa có DM, file đính kèm hoặc thông báo riêng cho tin chat.
- **@mention:** trong Comments của ticket, nhập `@` để tìm theo tên hoặc username. Chỉ đề xuất tài khoản đang hoạt động thuộc Space và có quyền xem ticket. Một comment thông báo tối đa 20 username khác nhau; gõ tên chính xác (không phải display name). Dùng dấu cách để kết thúc username. Mention không cấp quyền truy cập và không gửi trùng thông báo comment thông thường.
- **Following:** ticket mà bạn tham gia mặc định được theo dõi. Mute ẩn các thông báo cập nhật/comment thông thường phát sinh sau đó, kể cả email; không ẩn các thông báo đã có hoặc mention, assign, share, due reminder. Bật lại Following chỉ có hiệu lực cho sự kiện mới.
- **Time tracker:** chọn Start trên ticket có quyền làm việc hoặc trong My Work. Đồng hồ đồng bộ theo tài khoản, tiếp tục khi tải lại trang hoặc mở tab khác; Pause và Resume không tạo worklog. Stop & save ghi một worklog, làm tròn lên phút (tối thiểu 1 phút, tối đa 24 giờ), ngày ghi nhận là ngày dừng theo MySQL. Discard không ghi thời gian. Nếu mất quyền ticket, bạn vẫn có thể Pause/Discard nhưng không thể ghi thời gian vào ticket. Một tài khoản chỉ có một timer.
- **Notification preferences:** tại Account settings, bật/tắt email nói chung, email hoạt động ticket và email sắp đến hạn; đặt thời gian nhắc từ 1 đến 168 giờ. Bật email không thay thế việc cấu hình SMTP.
- **Quick Create:** bấm nút Create trên Header hoặc phím C, chọn Space, tiêu đề, mô tả, assignee, priority và due date. Ticket mới được mở trực tiếp sau khi tạo.

## Phím tắt

| Phím           | Hành động                  |
| -------------- | -------------------------- |
| Ctrl/⌘ + K     | Command Palette            |
| C              | Quick Create               |
| G rồi M        | My Work                    |
| G rồi I        | Notifications              |
| G rồi C        | Space chat                 |
| G rồi T        | Tasks                      |
| ?              | Danh sách phím tắt         |
| Ctrl/⌘ + Enter | Gửi tin chat khi đang nhập |

Phím tắt một ký tự không can thiệp vào ô nhập liệu hoặc dialog đang mở.

## Nâng cấp từ bản Production Readiness

Giữ nguyên volume MySQL. Migration 10 được chạy tự động bởi service migrate, có thể chạy lại an toàn. Không dùng `docker compose down -v` khi đang có dữ liệu cần giữ.

```powershell
docker compose up -d --build --wait
docker compose logs migrate
docker compose run --rm demo node --test scripts/TestPersonal.mjs
```

Khi chạy không qua Docker, sử dụng `npm run db:personal` sau các migration trước. Chỉ chạy integration test trên database phát triển dùng riêng cho test, không dùng trên dữ liệu production.

API mới thuộc `/api/personal`; auth, CSRF, rate limit và quyền ticket/Space được kiểm tra lại ở backend. SSE chỉ phát tín hiệu refresh, không phát nội dung chat/ticket. Các thay đổi chat, following và timer có version trong cùng transaction với dữ liệu.
