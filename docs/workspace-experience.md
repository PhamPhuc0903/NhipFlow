# Workspace Experience

Bản nâng cấp nối tiếp Collaboration & Analytics. Giải nén patch đúng đường dẫn, chạy
`docker compose up -d --build --wait` và `docker compose logs migrate`. Migration 08 thêm
`dashboard_preferences` và `workspace_capacity`, không thay đổi các bảng ticket hiện tại.
Nếu chạy Node/MySQL trực tiếp, thực hiện `npm run db:experience` sau các migration cũ.

## Workload

Mở Workload từ sidebar hoặc Space → Workload. Chọn Space và tuần (thứ Hai đến Chủ nhật).
Capacity mặc định là 8h/ngày trong tuần; cuối tuần là 0h. Owner/admin có thể thay đổi capacity
của thành viên đang hoạt động trong Space (0–24h mỗi ngày). Thành viên/viewer chỉ xem.
Click tên hoặc ô workload để mở danh sách ticket và đi tới ticket detail.

Cách tính:

- Chỉ ticket đang hoạt động (chưa Completed), chưa xóa, người dùng có quyền xem.
- Estimate là **tổng effort**, không phải công thực tế hay estimate còn lại sau worklog.
- Chia đều estimate cho các ngày làm việc trong toàn bộ khoảng start–due; không dồn vào tuần đang chọn.
- Nếu chỉ có start hoặc due, tính vào ngày đó. Nếu khoảng chỉ có cuối tuần, phân bổ vào ngày cuối tuần;
  capacity cuối tuần vẫn bằng 0, hiển thị quá tải.
- Chia đều giữa assignee đang hoạt động trong Space; không đếm trùng ticket nhiều assignee.
- Ticket chưa assign nằm ở dòng Unassigned. Ticket không có ngày xuất hiện ở backlog mỗi tuần,
  còn ticket có ngày thuộc tuần đang xem mới xuất hiện. Thiếu estimate/date được đếm riêng,
  không tự coi là 0h đã lên kế hoạch. Estimate 0 là hợp lệ.
- Giờ hiển thị làm tròn 1 chữ số; tính toán giữ độ chính xác phút phân số.
- Capacity là riêng từng Space, không tự trừ thời gian họp, PTO, nghỉ lễ hoặc việc ở Space khác.
  Dữ liệu phản ánh ticket người xem có quyền đọc, không phải toàn bộ nhân sự.
- Realtime revision của Space được cập nhật khi thay đổi capacity; thay đổi ticket đã có SSE.

## Customize Dashboard

Overview → Customize: bật/tắt 7 widget, đổi thứ tự bằng mũi tên, Save layout hoặc Restore default layout.
4 metric tổng quan luôn thấy. Có thể chọn All spaces hoặc một Space để lọc. Layout lưu trong MySQL
theo tài khoản, không lưu chung giữa người dùng; bộ lọc Space chỉ áp dụng màn hình hiện tại.
Các thiết bị đọc layout mới khi mở/refresh dashboard; khi lưu đồng thời thì lần lưu cuối cùng thắng.
Upcoming deadlines chỉ tính ngày hôm nay hoặc sau đó; các việc trễ nằm ở widget Overdue.

## Command Palette

Ctrl+K (Windows/Linux), Cmd+K (macOS), hoặc click Search workspace. Dùng ↑/↓, Enter để mở,
Esc để đóng. Có lệnh điều hướng các trang tính năng, My tasks và Account settings.
Tìm kiếm tiêu đề ticket, Page và tên Space có quyền truy cập, tối đa 12 kết quả mỗi loại.
Chọn Search all ticket content để mở bộ lọc Tasks hiện có (tiêu đề, mô tả, tags, assignee, Space).
Schedule giữ ô lọc lịch riêng và có nút tìm toàn hệ thống.
Tìm kiếm SQL có tham số, escape wildcard literal, không gửi nội dung private cho người ngoài.
Nginx không ghi query search vào access log. Khi cần quy mô lớn, bổ sung full-text index và load test.

## Kiểm thử local

`docker compose run --rm --build demo node --test scripts/TestExperience.mjs`
chỉ chạy với database local dùng cho phát triển/kiểm thử. Bài test kiểm tra quyền, lưu layout,
escaping, search private/shared/archived, chia estimate theo assignee và tuần, weekend,
ticket zero estimate/thiếu ngày, chỉnh capacity và membership revocation.
