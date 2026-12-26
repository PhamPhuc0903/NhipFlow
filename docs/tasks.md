# Tasks / Kanban

Áp dụng sau các bản Docker, Auth, Login Figma và Register Figma.

## Chạy thử

Từ thư mục gốc repo, với `.env` đã cấu hình:

```powershell
docker compose -f compose.yaml -f compose.dev.yaml up --build --watch
```

Hoặc chạy bản build:

```powershell
docker compose up -d --build --wait
```

Đăng nhập, chọn Tasks. Nếu chưa có Space, dùng **Create space**. Chọn Space trên thanh
công cụ, nhấn dấu cộng ở đầu một trong năm cột, nhập title, description và chọn
assignee nếu muốn. Nhấn Add, kéo ticket sang cột khác hoặc dùng dropdown Status.
Icon expand mở Ticket Detail. Chuyển Board/List, tìm kiếm và lọc Assigned to me /
Created by me / All my tasks. All my tasks gồm ticket do mình tạo hoặc được assign
trong Space đã chọn.

## Database và phân quyền

- Dùng nguyên schema MySQL hiện tại: workspaces, workspace_members, tickets, ticket_assignees,
  ticket_activity và notifications. Không cần migration mới, không xóa volume.
- Bảng tickets dùng trạng thái DB open, in_progress, done, review, completed; API giữ
  giá trị cũ open, in progress, done, in review, completed. Board theo thứ tự Figma.
- Người dùng chỉ thấy các ticket mà can_view_ticket cho phép. Space viewer không có quyền tạo/sửa.
- Chủ ticket hoặc người được share quyền edit (và là member có quyền ghi) được sửa/assign.
  Assignee có quyền ghi trong Space được đổi status, không được tự sửa title hay phân công.
- Dropdown chỉ liệt kê member đang hoạt động của Space. Khi assign cho người khác, trigger
  hiện có tạo notification; khi assign lại sau khi bỏ assign, API ghi activity và notification.
- Tạo Space tối thiểu để dùng Tasks trên tài khoản mới. Màn hình quản lý Space/member và
  mời thành viên chưa nằm trong bản này; chỉ dùng thành viên đã có trong workspace_members.
- Drag-and-drop dùng HTML Drag and Drop; trên cảm ứng/keyboard dùng dropdown Status.
  Thứ tự trong cột vẫn theo created_at (không hỗ trợ kéo sắp xếp trong cùng cột).

## API

| Method | Route                        | Mô tả                                                                 |
| ------ | ---------------------------- | --------------------------------------------------------------------- |
| GET    | /api/workspaces              | Space của tài khoản                                                   |
| POST   | /api/workspaces              | Tạo Space với name                                                    |
| GET    | /api/workspaces/:id/members  | Thành viên đang hoạt động                                             |
| GET    | /api/tickets?workspaceId=... | Ticket được phép xem                                                  |
| POST   | /api/tickets                 | Tạo ticket                                                            |
| GET    | /api/tickets/:id             | Ticket detail                                                         |
| PATCH  | /api/tickets/:id             | Cập nhật status/title/description/priority/estimate/endDate/assignees |

Browser sử dụng HttpOnly session cookie và header X-TM-Request: tickets cho các
mutation JSON; backend kiểm tra origin. Bearer token API cũ vẫn tương thích.

## Kiểm tra

```powershell
npm run lint
npm run build
npm test
```

Integration test MySQL chỉ dành cho môi trường development local thử nghiệm. Đảm bảo DB
đã khởi tạo và cấu hình biến DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD trong
apps/backend/.env (hoặc biến môi trường phù hợp). Không chạy trên dữ liệu sản xuất.

```powershell
npm run build --workspace=apps/backend
node --env-file-if-exists=apps/backend/.env --test scripts/TestTasks.mjs
```
