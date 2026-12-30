# Deploy NhipFlow lên Railway

Mục tiêu: chạy ứng dụng chính thức trên HTTPS. Dữ liệu cloud mới hoàn toàn, không
sử dụng database, seed hoặc thông tin đăng nhập local.

## Kiến trúc

- Service `ticket-management`: Dockerfile gốc (stage mặc định `cloud`), Node.js + Express,
  React đã build, API, SSE, recurring worker và email worker. Một public HTTPS origin.
- Service `mysql`: Dockerfile `docker/mysql/Dockerfile`, MySQL 8.4, SQL gốc, volume riêng.
  Chỉ truy cập qua private networking; không cấp public TCP proxy.
- Các target Compose local vẫn giữ nguyên. Không chạy `demo:notifications`, seed seminar
  hoặc các integration test có ghi dữ liệu lên DB production.

## 1. GitHub và Railway

Đọc [DevOps CI/CD](devops.md) trước. Sử dụng một Railway project với hai environment
`staging` và `production`, mỗi environment có hai service và volume riêng.
Không bật Railway GitHub auto-deploy cho app; GitHub Actions là đầu mối phát hành.
Trong mỗi environment, đặt hai service cùng region (ưu tiên Singapore nếu có).
Chọn plan phù hợp và xác nhận hạn mức/chi phí trước khi tạo tài nguyên.

### Service mysql

Tạo empty service, đặt tên chính xác `mysql`. Khởi tạo bằng CLI từ source production theo [DevOps](devops.md).
Root Directory để mặc định (gốc repository), **không** đặt thành `docker/mysql`.
Không dùng template MySQL trống nếu không tự cài các routines, views và event SQL gốc.

Trước khi deploy lần đầu, gắn volume với **mount path `/var/lib/mysql`**.
Trong Variables (Raw Editor), đặt:

```dotenv
RAILWAY_DOCKERFILE_PATH=docker/mysql/Dockerfile
MYSQL_DATABASE=noteapp
MYSQL_USER=tm_app
MYSQL_ROOT_HOST=localhost
MYSQL_ROOT_PASSWORD=<mat-khau-root-ngau-nhien-rieng>
MYSQL_PASSWORD=<mat-khau-tm_app-ngau-nhien-rieng>
```

Đặt mật khẩu mạnh, khác nhau, không commit/copy vào log. Image chạy file SQL init
với root chỉ khi volume còn trống; các lần restart không chạy lại.
Nếu thay mật khẩu sau khi khởi tạo phải đổi tài khoản trong MySQL thật, không chỉ sửa biến.
Không bật Public Networking hoặc TCP Proxy. Có thể đặt TCP healthcheck cổng 3306
(vẫn cần kiểm tra schema qua app). Trong Settings, giới hạn Watch Paths vào
`/docker/mysql/**` và `/database/init_query.sql` để tránh restart MySQL khi chỉ cập nhật UI.
Bật backup theo lịch Daily/Weekly và kiểm tra chi phí lưu trữ. Không xóa volume.

### Service ticket-management

Tạo empty service app; GitHub Actions tải source từ nhánh production. Dockerfile gốc không cần biến
`RAILWAY_DOCKERFILE_PATH`. Trong Settings:

- Public Networking → Generate Domain, đích port 3000.
- Healthcheck: HTTP `/api/ready`, timeout 300 giây.
- Giữ một replica, không bật Serverless/App Sleeping vì các worker cần chạy liên tục.
- Không ghi đè Start Command: Dockerfile tự chạy migration rồi khởi động Node.
- Choose restart-on-failure policy theo plan; nếu init DB chưa thành công, kiểm tra log/mysql.

Trong Variables → Raw Editor, nhập các giá trị bên dưới. Cú pháp reference của
Railway cần được giữ nguyên. Nếu chọn domain custom, đặt APP_PUBLIC_URL thành
origin HTTPS thực tế, không có path. Không phải tạo frontend service riêng.

```dotenv
NODE_ENV=production
PORT=3000
DB_HOST=${{mysql.RAILWAY_PRIVATE_DOMAIN}}
DB_PORT=3306
DB_NAME=${{mysql.MYSQL_DATABASE}}
DB_USER=${{mysql.MYSQL_USER}}
DB_PASSWORD=${{mysql.MYSQL_PASSWORD}}
DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true
APP_PUBLIC_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
TM_SERVE_FRONTEND=true
TRUST_PROXY=1
WORKFLOW_WORKER_ENABLED=true
EMAIL_WORKER_ENABLED=true
TM_INTEGRATIONS_KEY=<64-ky-tu-hex-bi-mat>
```

Nếu domain chưa có lúc cấu hình, tạo domain trước rồi deploy. Startup của app cũng
có thể suy ra HTTPS origin từ `RAILWAY_PUBLIC_DOMAIN` khi `APP_PUBLIC_URL` chưa đặt.
`TM_INTEGRATIONS_KEY` là khóa mã hóa webhook; lưu an toàn và **không đổi tùy tiện**.
Không sử dụng lại secret hoặc tài khoản demo. Không cần `FRONTEND_ORIGIN` vì cùng origin.
Tạo khóa ngẫu nhiên tại terminal local:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Sau khi database chạy, kích hoạt pipeline staging theo [DevOps](devops.md). Log cần có `Cloud schema and migrations ready.`
và dòng Node lắng nghe port 3000. Nếu schema base thiếu, app dừng thay vì khởi tạo
không đầy đủ hoặc seed dữ liệu.

## 2. Google và GitHub thực tế

Google Cloud Console → OAuth Client (Web application): thêm vào Authorized redirect URIs:

```text
https://<domain-public-thuc-te>/api/google/callback
```

Giữ redirect localhost cũ nếu vẫn dùng local. Cấu hình authorized origins nếu
OAuth client yêu cầu. Thêm `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` trong Variables
của app (không đưa vào GitHub), rồi redeploy. Consent Screen ở Testing chỉ cho test
users đã khai báo; nếu mở rộng thật cần cấu hình consent và hoàn thành bước Google
yêu cầu cho Calendar scopes.

GitHub: vào workspace → Integrations, cấu hình repo và lấy Webhook URL/secret
do app sinh. Tại repo đích, Settings → Webhooks, thêm URL do app hiển thị,
Content type application/json, Secret chính xác, chọn events app hỗ trợ theo
docs/integrations.md. SSL verification bật. Kiểm tra delivery và kết quả trên app.
Đây là webhook nghiệp vụ của ứng dụng; khác với kết nối repo để Railway deploy.

## 3. Email gửi thật (quên mật khẩu và notification)

Railway Free/Trial/Hobby không hỗ trợ outbound SMTP; Pro trở lên mới có SMTP.
Có thể dùng Resend trên tất cả các plan bằng HTTPS, không cần thêm SDK.
Tạo tài khoản Resend, xác minh tên miền gửi email và tạo API key chỉ có quyền Sending.
Cấu hình Variables của app:

```dotenv
RESEND_API_KEY=<api-key-rieng>
MAIL_FROM=NhipFlow <notifications@ten-mien-da-xac-minh>
EMAIL_WORKER_ENABLED=true
```

Nếu hai biến trên đều để trống, cơ chế SMTP cũ vẫn dùng khi đã có cấu hình SMTP.
Mailpit chỉ dành cho local. Khi chưa kết nối nhà cung cấp thật, không thể nhận email
đặt lại mật khẩu/notification. Đăng ký và đăng nhập bằng password vẫn chạy được.
Không dùng địa chỉ email thử nghiệm của Resend để gửi cho người khác.

## 4. Kiểm tra trước khi công bố URL

1. Mở `https://<domain>/api/health` và `/api/ready`: đều HTTP 200.
2. Mở `/login`, `/tasks`, refresh deep link; không có lỗi HTML cho file JS/CSS.
3. Đăng ký tài khoản cá nhân mới. Tạo workspace, mời teammate, tạo Space/Ticket/Sprint.
4. Đăng nhập lại, kiểm tra quyền giữa hai tài khoản; không dùng tài khoản chung.
5. Kiểm tra Google Calendar OAuth, GitHub webhook, email reset, notifications và realtime.
6. Redeploy app, đăng nhập lại và kiểm tra dữ liệu trước đó vẫn tồn tại.
7. Kiểm tra backup định kỳ, resource usage và log. Không test restore lên volume production;
   khôi phục vào một environment riêng.

Các bước 1–7 phải thực hiện với domain và tài khoản cloud thật; chạy thử local
không thay thế cho smoke test sau deploy.

## Tham khảo

- https://docs.railway.com/builds/dockerfiles
- https://docs.railway.com/networking/private-networking
- https://docs.railway.com/deployments/healthchecks
- https://docs.railway.com/volumes/backups
- https://docs.railway.com/networking/outbound-networking
- https://resend.com/docs/api-reference/emails/send-email
