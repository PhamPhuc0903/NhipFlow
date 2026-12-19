# Ticket Management

Ứng dụng quản lý ticket dùng React, Express và MySQL. Các lệnh npm trong tài liệu chạy ở thư mục gốc, với Node.js 22.24 và npm 10.

## Chạy ở máy cá nhân

1. Cài thư viện bằng `npm ci --include=optional`.
2. Nếu chưa có `apps/backend/.env`, chạy đoạn PowerShell dưới đây. Điền thông tin kết nối tới MySQL của dự án.
3. Chạy `npm run dev`. Mở URL Vite in trong terminal và vào `/schedule`. Backend mặc định nghe ở cổng 3000.

```powershell
if (-not (Test-Path apps/backend/.env)) {
    Copy-Item apps/backend/.env.example apps/backend/.env
}
```

Giữ nguyên dữ liệu đang dùng. Chỉ sử dụng `database/init_query.sql` để khởi tạo cơ sở dữ liệu mới. Xem [cấu hình và API MySQL](docs/ticket-schedule-mysql.md).

## Phạm vi hiện tại

- Backend hỗ trợ đọc, tạo, xóa mềm ticket và truy vấn lịch theo hạn. Kiểm tra tiến trình qua `GET /api/health`.
- Schedule hiển thị deadline, tìm theo tiêu đề trong lịch đang xem và cho phép bấm vào ticket để xem hạn, trạng thái, độ ưu tiên.
- Các API nghiệp vụ yêu cầu phiên hợp lệ trong `user_sessions`. Chưa có màn hình đăng nhập hoặc API cấp phiên. Truy cập khi chưa đăng nhập sẽ nhận HTTP 401.
- Tasks, Spaces và Notifications hiển thị trạng thái đang phát triển. Đường dẫn lạ có trang 404.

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
