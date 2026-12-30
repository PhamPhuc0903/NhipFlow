# NhipFlow

**Plan smarter. Work together. Deliver better.**

NhipFlow là nền tảng quản lý dự án và cộng tác nhóm sử dụng React, Node.js/Express và MySQL. Các lệnh npm trong tài liệu chạy ở thư mục gốc, với Node.js 22.24 và npm 10.

## Nguồn gốc và ghi nhận đóng góp

NhipFlow là phiên bản phát triển tiếp theo từ dự án **Ticket Management (Seminar-WEB)**, được xây dựng ban đầu bởi nhóm làm seminar Node.js. Tham chiếu: [VTHuong231101/Seminar-WEB](https://github.com/VTHuong231101/Seminar-WEB) (repository gốc của nhóm, hiện ở chế độ private).

- Mã nguồn, thiết kế và các tính năng kế thừa được ghi nhận là công sức của các thành viên trong nhóm dự án gốc.
- NhipFlow tiếp tục duy trì và mở rộng hệ thống dưới tên mới; các đóng góp trước đây được giữ nguyên thông qua lịch sử commit khi chuyển repository.
- Việc đổi tên không có nghĩa là toàn bộ mã nguồn trước đây được viết bởi một cá nhân, cũng không làm thay đổi quyền của các tác giả đối với phần đóng góp của họ.
- Việc sử dụng, phát triển tiếp và phân phối mã nguồn kế thừa tuân theo giấy phép và thỏa thuận với các thành viên/đồng chủ sở hữu của dự án gốc. Repository này không tự cấp một giấy phép mã nguồn mở mới cho phần mã kế thừa.

Xin cảm ơn các thành viên Seminar-WEB đã đóng góp vào nền tảng ban đầu của NhipFlow.

## Chạy bằng Docker (khuyến nghị)

Cài Docker Desktop và chạy Docker Engine ở chế độ Linux containers. Dùng Docker Compose v2.32 trở lên, để có chế độ phát triển tự đồng bộ source. Mọi lệnh chạy ở thư mục gốc repo.

**Lần đầu:** sao chép cấu hình Docker và điền hai mật khẩu MySQL khác nhau trong file `.env` ở thư mục gốc.

```powershell
if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
}
notepad .env
```

**Khởi động:**

```powershell
docker compose up -d --build --wait
```

Mở [http://localhost:5173](http://localhost:5173). Dùng `docker compose ps -a` để xem trạng thái.

MySQL 8.4 tự chạy `database/init_query.sql` khi volume mới được tạo. Service `migrate` chạy các migration bổ sung (Notifications, Agile, saved views, Workflows, Project Tools, Collaboration) trước khi backend nhận request. Container frontend dùng Nginx chuyển tiếp `/api` tới Express. Không cần cài Node.js hoặc MySQL trên máy để chạy stack này. MySQL chỉ mở cổng 3307 trên máy local để tránh đụng cổng 3306 của MySQL Windows.

**Khi code tính năng mới**, dừng stack nếu đang chạy rồi bật dev mode:

```powershell
docker compose -f compose.yaml -f compose.dev.yaml up --build --watch
```

Frontend dùng Vite, backend dùng TSX watch, dữ liệu giữ trong cùng volume. Không cần copy code vào container bằng tay. Xem [hướng dẫn Docker, Workbench, kiểm tra và sao lưu](docs/docker.md).

## Chạy thủ công ngoài Docker (tùy chọn)

1. Cài thư viện bằng `npm ci --include=optional`.
2. Nếu chưa có `apps/backend/.env`, chạy đoạn PowerShell dưới đây. Điền thông tin kết nối tới MySQL của dự án.
3. Sau khi cấu hình MySQL, chạy các migration theo thứ tự: `npm run db:notifications`, `node --env-file-if-exists=apps/backend/.env scripts/SetupTicketDates.mjs`, `npm run db:agile`, `npm run db:views`, `npm run db:workflows`, `npm run db:project-tools`, `npm run db:collaboration`. Tiếp tục chạy `npm run db:experience`, `npm run db:production`, `npm run db:personal`, `npm run db:integrations`. Có thể chạy lại các lệnh này.
4. Chạy `npm run dev`. Mở URL Vite in trong terminal rồi vào `/notifications` hoặc `/schedule`. Backend mặc định nghe ở cổng 3000.

```powershell
if (-not (Test-Path apps/backend/.env)) {
    Copy-Item apps/backend/.env.example apps/backend/.env
}
```

Giữ nguyên dữ liệu đang dùng. Chỉ sử dụng `database/init_query.sql` để khởi tạo cơ sở dữ liệu mới. Xem [cấu hình và API MySQL](docs/ticket-schedule-mysql.md).

## Phạm vi hiện tại

- Xác thực tài khoản, phân quyền theo Space và quyền truy cập ticket; thông báo trong app và qua email.
- Tasks / Spaces: Kanban, List, tìm kiếm, lọc, saved views, bulk edit, ticket detail, assign, bình luận, chia sẻ, tag, checklist, dependency, worklog và lập kế hoạch Sprint.
- Overview, Reports và Workload: tiến độ công việc, deadline, phân bổ công việc và xuất CSV.
- Schedule: ticket theo lịch, sự kiện cá nhân và tích hợp Google Calendar khi cấu hình OAuth.
- Pages: ghi chú, chia sẻ tài liệu dạng trang.
- [Collaboration và Analytics](docs/collaboration.md): SSE realtime, sprint burndown/velocity/flow, audit history và bộ lọc custom field.
- [Project Tools](docs/project-tools.md): file đính kèm lưu trong MySQL, Custom Fields theo Space và Gantt Timeline có dependency.
- Workflows: ticket templates theo Space, recurring tasks do Node.js tự tạo và automation rules cho Owner/Admin. Xem [hướng dẫn Workflows](docs/workflows.md).

## Notifications

### Cấu hình và chạy thử

MySQL 8 cần có schema của dự án, gồm `notifications`, `user_sessions` và hai hàm `can_view_ticket`, `can_view_page`.
Lệnh `npm run db:notifications` chạy `database/migrations/NotificationInbox.sql` bằng cấu hình trong `apps/backend/.env`.
Lệnh chỉ tạo bảng phụ `notification_inbox` nếu chưa có. Khi triển khai, chạy migration này trước khi bật API mới.
Giữ nguyên các trigger tạo thông báo khi giao việc, cập nhật ticket và thêm bình luận.

Nếu đang chạy Docker mà chưa có phiên đăng nhập, chạy lệnh sau ở terminal thứ hai:

```powershell
docker compose run --rm --build --service-ports demo
```

Mở link được in trong terminal bằng cửa sổ ẩn danh trong vòng hai phút. Giữ terminal chạy khi thử thao tác. Nhấn `Ctrl+C` để kết thúc demo và dọn tài khoản tạm. Docker demo chạy riêng trên cổng 5174 của localhost, không cài route demo vào Express.

Nếu chạy thủ công ngoài Docker, có thể thử trên MySQL **local dành cho phát triển** bằng proxy mặc định của Vite.

1. Giữ `npm run dev` chạy ở terminal thứ nhất. Ở thư mục gốc, mở terminal thứ hai và chạy `npm run demo:notifications`. Nếu Vite dùng cổng 5174, chạy `npm run demo:notifications -- 5174`.
2. Trong hai phút, mở đường dẫn dùng một lần ở terminal thứ hai bằng cửa sổ riêng tư. Trình duyệt nhận cookie `tm_session` cho `/api` và chuyển đến trang Notifications.
3. Thử đổi trạng thái, dọn hoặc xóa rồi tải lại trang. Nhấn `Ctrl+C` ở terminal thứ hai để dọn dữ liệu demo. Phiên có hiệu lực tối đa 30 phút.

Demo chỉ được phép dùng database local dành cho phát triển. Chế độ Docker sử dụng service `db` với cờ dành riêng cho Compose; chế độ chạy trực tiếp dùng loopback. Cả hai đều từ chối `NODE_ENV=production`.
Lệnh tạo một tài khoản riêng, tắt email cho tài khoản đó và thêm bốn thông báo. Khi hết giờ hoặc dừng bình thường, lệnh xóa tài khoản tạm cùng các bản ghi liên quan qua khóa ngoại. Tắt cưỡng bức tiến trình có thể để lại dữ liệu demo.
Chạy `npm run test:notifications` để kiểm tra API với hai tài khoản tạm trên MySQL local. Lệnh này tách khỏi `npm run check` để CI vẫn chạy được khi chưa có MySQL.

### Thao tác trên giao diện

- Phong bì mở và chữ đậm biểu thị thông báo chưa đọc. Phong bì đóng biểu thị đã đọc. Bấm phong bì để đổi trạng thái hoặc mở nội dung để đánh dấu đã đọc.
- `News` chứa các thông báo chưa dọn, gồm cả đã đọc và chưa đọc. Trong phần chi tiết, bấm `Clear` để chuyển một thông báo sang `Cleared`. Nút `Clear All` áp dụng cho toàn bộ `News`, kể cả các trang chưa tải.
- Thùng rác chuyển mục sang `Deleted`. Bấm `Restore` ở `Deleted` để đưa mục về đúng tab trước đó, hoặc ở `Cleared` để đưa mục về `News`. Nút `Undo` hoàn tác lần di chuyển gần nhất.
- Hộp thư lưu trạng thái đọc trong `notifications.is_read` và trạng thái dọn, xóa trong `notification_inbox`. Trường `notifications.deleted_at` tiếp tục do quy trình xóa mềm tài khoản, ticket và trang quản lý.

### API thông báo

Dùng phiên trong `user_sessions` qua cookie `tm_session` hoặc `Authorization: Bearer <token>`. Khi PATCH bằng cookie, frontend gửi JSON và header `X-TM-Request: notifications` từ cùng origin hoặc `FRONTEND_ORIGIN` đã cấu hình. Mỗi yêu cầu chỉ truy cập hộp thư của chủ phiên và kiểm tra lại quyền xem ticket hoặc trang liên quan.

| Phương thức | Đường dẫn                           | Dữ liệu                                                                                                                    |
| ----------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| GET         | `/api/notifications?folder=News`    | `News`, `Cleared` hoặc `Deleted`. Trả về `items` và `nextCursor`, tối đa 50 mục. Truyền `before=<nextCursor>` để tải tiếp. |
| PATCH       | `/api/notifications/:id`            | JSON gồm trường `action` nhận `read`, `unread`, `clear`, `unclear`, `trash` hoặc `restore`. Thành công trả 204.            |
| PATCH       | `/api/notifications/clear-all`      | Gửi `{}`, nhận `batchId` hoặc `null` nếu hộp thư trống.                                                                    |
| PATCH       | `/api/notifications/undo-clear-all` | Gửi `{"batchId":"<uuid>"}` để khôi phục các mục còn ở `Cleared` của đúng lần dọn đó.                                       |

## Cách chia thư mục

| Đường dẫn                                | Nội dung                                                     |
| ---------------------------------------- | ------------------------------------------------------------ |
| `apps/frontend/src/features/<feature>/`  | Page, component, hook, CSS và lời gọi API của từng tính năng |
| `apps/frontend/src/layouts/`             | Khung trang, menu, header và breadcrumb dùng chung           |
| `apps/frontend/src/config/Navigation.ts` | Tên, biểu tượng và đường dẫn trên menu                       |
| `apps/backend/src/App.ts`                | Khởi tạo Express, đăng ký router và xử lý lỗi                |
| `apps/backend/src/modules/<feature>/`    | Router, xử lý nghiệp vụ, kiểm tra đầu vào của từng tính năng |
| `apps/backend/src/http.ts`               | Kiểm tra phiên, lỗi HTTP và kiểm tra đầu vào dùng chung      |
| `apps/shared/types/`                     | Kiểu dữ liệu dùng giữa hai ứng dụng                          |
| `lib/database.js`, `database/`           | Pool MySQL, schema và mô hình dữ liệu                        |

Giữ code riêng trong từng tính năng. Khi có nhiều nơi cùng dùng, chuyển phần chung ra ngoài. Ticket là nguồn dữ liệu cho hạn trên lịch.

## Quy ước của nhóm

- Dùng PascalCase cho tên component và file chức năng, camelCase cho biến và hàm. Tên hook bắt đầu bằng `use`.
- Thụt lề bằng 4 dấu cách và dùng LF. Chạy `npm run format` nếu Prettier báo lỗi.
- Mỗi task có nhánh riêng từ `development`, PR về `development`. Dùng `feat`, `fix`, `test`, `refactor`, `docs` hoặc `chore` ở đầu commit.
- Trước khi tạo PR, chạy `npm run check`. Lệnh này kiểm tra file môi trường đang được Git theo dõi, định dạng, ESLint, TypeScript, build và test API. Test tự động chạy được khi chưa kết nối MySQL.
- Xem [quy trình PR, phát hành và xử lý xung đột](docs/merge.md).

## Authentication

Login, registration, profile settings and password recovery are supported with MySQL. See [Docker authentication setup](docs/docker.md#authentication) for local Mailpit and SMTP configuration.

### Workspace Experience

- [Workload, Custom Dashboard và Command Palette](docs/workspace-experience.md)

## Data management và Production Readiness

- Import/export CSV theo Space, Trash khôi phục ticket, Audit log cho Owner/Admin.
- Quản lý phiên đăng nhập và giao diện Light/Dark/System tại Account settings.
- Backup MySQL và kiểm tra khôi phục trong container riêng bằng `npm run db:backup` / `npm run db:restore-check`.

Chi tiết giới hạn, nâng cấp Docker và quy trình vận hành: [Data management](docs/data-management.md).

## Advanced Collaboration & Personal Productivity

- My Work, Inbox preview, Space chat realtime, @mentions và Following.
- Time tracker lưu worklog, Quick Create, phím tắt và tùy chỉnh email notification.
- [Hướng dẫn, quyền truy cập và migration](docs/advanced-collaboration.md).

### Integrations & Automation

Kết nối GitHub qua signed webhook, API tokens theo Space và nhật ký automation. Xem [hướng dẫn cấu hình và kiểm thử](docs/integrations.md).

## Deploy production

- [CI/CD, rulesets và quy trình staging → production](docs/devops.md).
- [Cấu hình Railway, MySQL và tích hợp bên ngoài](docs/railway.md).

GitHub Actions là đầu mối triển khai duy nhất: merge `development` vào `production`
sẽ chạy CI và tự deploy staging khi đã bật. Production cần chạy thủ công workflow
`Production Deploy` với run ID staging đã kiểm tra.
Docker Compose local không thay đổi.
