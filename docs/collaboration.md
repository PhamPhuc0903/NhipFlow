# Collaboration & Agile Analytics

## Cập nhật

Giải nén bản patch trên bản Project Tools. Chạy `docker compose up -d --build --wait`. Service migrate bổ sung migration 07, tạo trigger revision và tracking sprint. Không xóa volume. Migration có thể chạy lại; sprint đang active được bắt đầu tracking từ ngày nâng cấp, không ghi giả lịch sử.

Bản Compose local sử dụng MySQL chuyên dụng cho app, cho phép tài khoản migration tạo trigger bằng `--log-bin-trust-function-creators=ON`. Không mở MySQL ra Internet. Với MySQL do DBA quản lý, chạy migration với tài khoản được phép tạo trigger trong maintenance window (không cần bật cấu hình này thường trực trên server dùng chung), rồi chạy app với tài khoản có quyền dữ liệu thông thường. Chạy `npm run db:collaboration` sau các migration cũ nếu chạy MySQL/Node trực tiếp.

## Realtime

- Browser mở một SSE connection tới `/api/live`, dùng session HttpOnly hiện tại, không gửi token qua URL.
- MySQL revision được cập nhật trong transaction khi ticket, comment, attachment, custom field, sprint, checklist/dependency, assignee hoặc quyền chia sẻ thay đổi. Worker tạo ticket cũng đi qua DB.
- Backend kiểm tra session và fingerprint dữ liệu có quyền xem khoảng 2,5 giây/lần. Event chỉ chứa tín hiệu refresh, không chứa ID hoặc nội dung. API REST vẫn kiểm tra quyền. Reconnect tự động; khi mất kết nối, các màn hình được nối live refresh mỗi 30s.
- Các màn hình board/list, ticket detail/comments, timeline, planning, analytics, reports, overview và custom fields cập nhật lại. Notification inbox vẫn dùng cơ chế polling riêng hiện có. Không phải socket hai chiều, không có chat/presence hay OT/CRDT. Các thay đổi ghi vẫn qua REST. Inline text đang sửa có xác nhận nếu nhận giá trị khác từ phiên khác; không đảm bảo optimistic locking ở mọi form.
- Giới hạn 5 kết nối/account, 100/process; một replica có thể phục vụ demo. Revision nằm trong MySQL nên replica khác thấy được thay đổi; cần load test và tối ưu polling trước khi triển khai lớn.

## Analytics

Mở Space → Analytics, chọn sprint. Burndown lấy số ticket chưa Completed, scope thực tế, ideal tuyến tính từ baseline tới due date. Cumulative flow biểu thị số ticket theo từng trạng thái mỗi ngày; ngày hiện tại cập nhật liên tục, phạm vi tối đa 120 ngày gần nhất. Velocity dùng snapshot đóng sprint (scope và completed, estimate hours), tối đa 12 sprint đã đóng. Không dùng trạng thái hiện tại để sửa kết quả đã đóng. Thiếu estimate được tính 0 giờ. Không đồng nhất story points tùy chỉnh với estimate hours.

Không dựng burndown cho sprint đã đóng trước khi cài tracking; sprint active cũ bắt đầu ghi nhận từ ngày migration. Dữ liệu lịch sử chỉ tính ticket hiện còn tồn tại và người xem có quyền truy cập, nên thay đổi quyền/xóa ticket có thể thay đổi tập dữ liệu lịch sử hiển thị.

## History và Custom Fields filter

Ticket Detail → History → Show history: đọc audit hiện có, phân trang 50, hiển thị actor và thuộc tính/status thay đổi. Không hiển thị nội dung mô tả cũ hay cấu hình automation riêng tư; lịch sử chỉ có cho các hành động đã được ghi vào audit.

Chọn Space trong Tasks hoặc mở trực tiếp Space → Tasks để thấy Custom field filter. Hỗ trợ Equals, Contains (text), Is unset, Is set. False và 0 được phân biệt với unset. Bộ lọc bổ sung theo session màn hình, chưa lưu vào Saved Views hay URL. Clear để bỏ bộ lọc.
