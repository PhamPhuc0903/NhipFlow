# Seminar demo – Ticket Management

## Chuẩn bị (Windows PowerShell)

Giữ nguyên MySQL 8.4, Docker Compose, Ant Design và cấu hình `.env` hiện tại.
Nếu chưa có `.env`, copy `.env.example` thành `.env` và đặt hai mật khẩu riêng.
Không chạy `docker compose down -v` trên dữ liệu thật.

```powershell
docker compose up -d --build --wait
docker compose run --rm --build demo node scripts/SeedSeminar.mjs
```

Web: http://localhost:5173. Mailpit: http://localhost:8025.
Seed chỉ dùng local, sinh ba tài khoản giả với mật khẩu ngẫu nhiên, hai Spaces,
năm ticket, ghi chú, comment và lịch cá nhân. Mỗi lần chạy có hậu tố riêng;
không xóa hoặc thay đổi dữ liệu đang có. Dùng cửa sổ ẩn danh cho tài khoản thứ hai.

Để phát triển với hot reload:

```powershell
docker compose -f compose.yaml -f compose.dev.yaml up --build --watch
```

## Luồng demo

1. Đăng ký, đăng nhập và kiểm tra hồ sơ. Quên mật khẩu: mở thư ở Mailpit.
2. Tạo Space; chọn **Members**, thêm tài khoản đã đăng ký theo username/email.
   Owner quản lý Admin, Member, Viewer; Admin chỉ quản lý Member/Viewer.
3. Tạo ticket có title, description, tags, priority, estimate, dates và assignees.
   So sánh Tasks tổng hợp với Tasks theo Space. Kéo Kanban qua năm trạng thái;
   mở chi tiết, comment/reply, chuyển stage hoặc mark completed.
4. Thành viên nhận notification và mở đúng ticket. Kiểm tra read/clear/delete/restore.
   SMTP cục bộ gửi mail assignment, update, reminder và thông báo đổi mật khẩu.
5. Tạo Pages trong Space, chọn block cần định dạng, chỉnh font, size, màu chữ,
   highlight, bold/italic/underline, uppercase/lowercase, bullet/numbered, lưu.
   Share quyền view/edit cho member; link chỉ hoạt động khi đã đăng nhập và có quyền.
6. Schedule: month/week/day, chọn ngày xem ticket deadline và event; tạo/sửa/xóa
   event riêng có ngày, giờ, all-day và địa điểm.
7. Recents (tab hiện tại), Profile (ticket assigned, done, late, efficiency),
   notification preferences. Thử Viewer không sửa được; thu hồi share hoặc gỡ thành viên.
8. Kiểm tra xóa ticket/page/Space có xác nhận; thao tác xóa mềm theo schema hiện có.

## Quy tắc và phạm vi

- Tasks là danh sách tổng hợp ticket được phép xem; Space chỉ hiển thị dữ liệu riêng.
- Chủ tài nguyên quản lý share. Share không công khai ra Internet; chỉ dành cho member
  trong Space, theo quyền cấp. Creator đã bị gỡ khỏi Space vẫn đọc được tài nguyên
  do chính họ tạo theo quy tắc database cũ nhưng mất quyền ghi.
- Nhắc hạn: urgent 2 lần, high 1,5 lần ngưỡng giờ đã cài, normal/low theo ngưỡng gốc;
  worker kiểm tra theo phút, dùng dedupe hiện có. SMTP worker thử tối đa 3 lần.
  Email đổi mật khẩu là best effort; không hoàn tác mật khẩu nếu mail lỗi.
- Không thay database provider; các bảng tags, pages, calendar, email outbox và
  user_ticket_stats đã có sẵn. Không cần xóa volume hoặc thay procedure do root tạo.
- Google sign-in và Google Calendar import cần dự án OAuth, consent screen, redirect URI
  và quyền truy cập calendar. Chưa kết nối Google thật; lịch nội bộ hoạt động độc lập.
- Pages là editor theo block (không phải rich-text từng đoạn ký tự hoặc page lồng nhau);
  lưu có kiểm tra xung đột. Recents dùng sessionStorage theo tài khoản, không đồng bộ thiết bị.
- Mailpit là inbox thử nghiệm, không gửi mail ra Internet. Để gửi thật, cấu hình
  SMTP provider có TLS, credential và sender hợp lệ, đồng thời dùng HTTPS.

## Kiểm tra chất lượng

```powershell
npm ci --include=optional
npm run check
docker compose config --quiet
docker compose run --rm demo node --test scripts/TestSeminar.mjs
```

CI kiểm tra format, lint, typecheck, frontend/backend build và integration test trên
MySQL + Mailpit. Chỉ chạy seed/test integration trên database development.
