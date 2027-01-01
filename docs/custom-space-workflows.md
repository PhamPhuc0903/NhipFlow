# Custom Space Workflows

Mỗi Space có thể có 2–20 stage, với tên, màu, thứ tự và nhóm trạng thái riêng. Owner/Admin chọn Space → **Configure workflow**; Member/Viewer chỉ sử dụng workflow theo quyền ticket hiện có. Không cần cấu hình thêm để tiếp tục dùng năm cột mặc định.

## Ví dụ

- Backlog → Ready → In Development → QA → Accepted.
- Backlog và Ready thuộc category Open; In Development thuộc In Progress; QA thuộc In Review; Accepted thuộc Completed.
- Thêm stage mới, chọn category, màu, giới hạn WIP nếu cần. Sắp xếp bằng mũi tên.
- Bật Restrict transitions để đặt danh sách các đích đến cho từng stage. Phải có đường từ mọi stage chưa hoàn tất tới Completed. Có thể thêm cạnh quay lại nếu nghiệp vụ cho phép.
- Require assignee: khi vào stage phải có ít nhất một assignee. Require completed checklist: khi vào stage phải có checklist không rỗng và hoàn thành toàn bộ.
- Publish workflow cập nhật ngay board, detail, realtime và audit. Hai admin sửa đồng thời sẽ nhận thông báo reload nếu revision cũ.

## Tương thích và nghiệp vụ

- Giữ enum status cũ làm **category** để các báo cáo, Sprint, dependency, automation, GitHub và API legacy tiếp tục hiểu dữ liệu. Tên, thứ tự, màu và ID stage tùy biến riêng trong mỗi Space. Phải có ít nhất một stage Open và một Completed; các category khác có thể bỏ nếu không có ticket sử dụng.
- Board trong Space dùng stage thật, kéo thả, dropdown, bulk move và filter stage. Global Tasks vẫn gom theo category vì mỗi Space có thể có workflow khác nhau. Saved Views, báo cáo, CSV, template/recurring cũ và API legacy vẫn dùng category. Lịch, My Work, Timeline, Planning hiển thị tên stage của ticket; khi tạo qua màn hình dạng cũ category được ánh xạ vào stage thích hợp (ticket detail có dropdown stage đầy đủ).
- Với API, `stageId` là ID stage cụ thể; `status` là category tương thích. Khi chuyển category, hệ thống chọn stage đầu tiên theo thứ tự mà cạnh transition cho phép; nếu cùng category thì giữ stage hiện tại. Khi tạo, dùng stageId nếu có, nếu không lấy stage đầu tiên tương ứng category. API PATCH chỉ nhận một trong stageId hoặc status.
- Restricted workflow: ticket mới phải bắt đầu ở category Open, kể cả qua API token, CSV import hoặc automation recurring. Unrestricted workflow: tạo trực tiếp tại stage được phép, miễn đạt điều kiện. Stage yêu cầu checklist không thể chọn lúc tạo vì chưa có checklist. Stage Open đầu tiên không được yêu cầu checklist. Những điều kiện là kiểm tra **khi vào stage**, không phải điều kiện bất biến sau đó.
- WIP là chỉ báo trên board dựa trên số ticket người dùng có quyền xem, trước các filter hiện tại, không phải quota cứng và không lộ số lượng ticket riêng tư. Stage filter riêng chưa được lưu vào saved view.
- GitHub App vẫn lưu event/artifact hợp lệ nếu policy ngăn auto move; chỉ số moved không tăng. Automation cũ dựa vào category thay đổi, không chạy lại khi chỉ đổi stage cùng category. Lịch sử ticket ghi lại cả việc chuyển stage cùng category.
- Không đổi category của stage đã tồn tại: tạo stage mới nếu muốn đổi nhóm. Không xóa stage còn ticket, kể cả trong Trash; restore và chuyển ticket trước. Mọi dữ liệu cũ có stageId NULL vẫn được ánh xạ theo ID mặc định cũ. Không chỉnh SQL tickets trực tiếp để tránh bỏ qua policy.

## Migration / triển khai

Trên feature branch sau bản Organizations:

```powershell
docker compose up -d --build --wait --wait-timeout 240
docker compose logs migrate --tail 80
docker compose run --rm --build demo node --test scripts/TestSpaceWorkflows.mjs
docker compose run --rm demo node --test scripts/TestIntegrations.mjs
```

- Migration additive, tạo bảng space_status_workflows, thêm workflow_stage_id nullable, index và schema marker; chạy lại được. No new env.
- Compose migrate, PrepareCloud (Railway) và Docker images đã thêm migration/test. Local không Docker: npm run db:space-workflows sau migration Organizations.
- Backup trước deploy. Không dùng down --volumes. Chỉ kích hoạt custom workflows sau khi staging xác nhận; rollback về bản code cũ trong lúc đã có custom stage có thể bỏ qua quy tắc và ghi status không đồng nhất. Restore cùng bản code/schema tương thích.
- Trước khi promote production: tạo hai Space với workflow khác nhau, thử đổi trạng thái sai, checklist/assignee, concurrent update, GitHub automation, báo cáo sprint và realtime.

## Phạm vi tiếp theo

Hệ thống chưa có workflow version rollback/recovery từ UI, stage-specific automation triggers, hard WIP limit, branching theo role/field value hoặc schema per Organization. GitHub Issues Sync hai chiều là giai đoạn tiếp theo của roadmap.
