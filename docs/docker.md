# Docker cho Ticket Management

## Kiến trúc

| Service  | Vai trò                                                            |
| -------- | ------------------------------------------------------------------ |
| frontend | React đã build, Nginx phục vụ SPA và chuyển tiếp /api tới backend  |
| backend  | Express đã biên dịch, Node.js 22, chạy bằng user node              |
| db       | MySQL 8.4 LTS, volume mysql_data, giữ nguyên schema của nhóm       |
| migrate  | Chạy migration Notifications và thoát khi hoàn thành               |
| demo     | Công cụ tùy chọn dành cho dev/test, tạo phiên tạm để thử giao diện |

Trong file Compose, backend kết nối `db:3306` với user ứng dụng `tm_app`. Trình duyệt gọi `/api` cùng origin với frontend. Chỉ frontend và cổng MySQL dành cho Workbench được publish trên loopback của máy host. Không publish cổng Express 3000. Frontend và DB nằm ở hai network riêng, backend kết nối cả hai.

Mặc định MySQL dùng múi giờ +07:00 cho các trường ngày giờ nghiệp vụ và bật event scheduler để giữ chức năng thông báo sắp đến hạn của schema gốc.

## Lần đầu chạy

1. Cài [Docker Desktop](https://www.docker.com/products/docker-desktop/), bật WSL 2 trên Windows và chọn Linux containers.
2. Kiểm tra `docker version` và `docker compose version`. Cần Compose 2.32+ để dùng Watch.
3. Sao chép `.env.example` thành `.env` ở thư mục gốc. Điền `MYSQL_ROOT_PASSWORD` và `MYSQL_PASSWORD` (hai mật khẩu riêng). Không commit file này.
4. Chạy `docker compose up -d --build --wait`. Lần đầu tải image và cài các dependency theo lockfile nên có thể lâu hơn.
5. Mở [http://localhost:5173](http://localhost:5173). Kiểm tra readiness tại [http://localhost:5173/api/ready](http://localhost:5173/api/ready).

Nếu máy đã có `apps/backend/.env`, giữ nguyên file này cho chế độ chạy thủ công. Docker dùng file `.env` ở thư mục gốc và cấu hình mạng nội bộ trong Compose. Hai mật khẩu được truyền ở runtime vào container liên quan, không được copy vào image.

MySQL 8.4 dùng caching_sha2_password. Compose local cho phép driver lấy RSA public key khi xác thực qua network riêng. Đây là lựa chọn dành cho môi trường local tin cậy. Khi kết nối MySQL từ xa, đặt `DB_SSL_CA_FILE` tới CA tin cậy và bỏ `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` để xác minh TLS. Nếu chạy MySQL native local với .env cũ và gặp PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED, bổ sung `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`.

DB host port mặc định là 3307. Có thể đổi `APP_PORT`, `MYSQL_HOST_PORT`, `DEMO_HOST_PORT` trong .env nếu cổng đang được sử dụng. Dừng tiến trình npm cũ nếu nó đang chiếm cổng frontend.

## Phát triển tính năng

```powershell
docker compose -f compose.yaml -f compose.dev.yaml up --build --watch
```

Dừng bằng Ctrl+C. Vite tự cập nhật UI khi sửa file trong frontend/src. TSX tự tải lại backend khi đổi backend/src. Khi sửa shared types, backend khởi động lại và build shared. Compose build lại image khi thay đổi manifest, lockfile hoặc cấu hình được theo dõi.

Để áp dụng migration mới trong tương lai, cập nhật scripts/SetupNotifications.mjs hoặc bổ sung bộ runner migration của nhóm và chạy lại Compose với --build. File init_query.sql chỉ dành cho database mới.

Sau khi code xong, dừng dev stack và dùng `docker compose up -d --build --wait` để thử bản build.

## Kết nối MySQL Workbench

| Trường            | Giá trị           |
| ----------------- | ----------------- |
| Connection Name   | TM Docker Local   |
| Connection Method | Standard (TCP/IP) |
| Hostname          | 127.0.0.1         |
| Port              | 3307 mặc định     |
| Username          | tm_app            |
| Password          | MYSQL_PASSWORD    |
| Default Schema    | noteapp           |

Password là giá trị đã điền trong .env, không phải tên biến. Tài khoản root của MySQL Docker chỉ được cấp cho localhost bên trong container. Khi cần dùng root, chạy `docker compose exec db mysql -uroot -p` rồi nhập mật khẩu root.

Không cần chạy init_query.sql bằng Workbench. Docker tự làm việc đó khi tạo volume mới. Database của MySQL cài trên Windows vẫn tồn tại độc lập.

## Demo Notifications khi chưa có Login

```powershell
docker compose run --rm --build --service-ports demo
```

Mở link localhost được in ra bằng cửa sổ riêng tư. Thử đổi trạng thái, xóa và khôi phục, rồi reload để kiểm tra dữ liệu lưu trong MySQL. Link chỉ dùng một lần và phiên hết hạn sau tối đa 30 phút. Nhấn Ctrl+C để xóa dữ liệu của tài khoản demo. Không dùng công cụ demo hoặc expose các cổng này cho server công khai.

## Lệnh thường dùng

| Công việc             | Lệnh                                                                             |
| --------------------- | -------------------------------------------------------------------------------- |
| Kiểm tra container    | `docker compose ps -a`                                                           |
| Xem log backend       | `docker compose logs -f backend`                                                 |
| Xem log database      | `docker compose logs -f db`                                                      |
| Xem log migration     | `docker compose logs migrate`                                                    |
| Kiểm tra cấu hình     | `docker compose config --quiet`                                                  |
| Chạy test MySQL       | `docker compose run --rm --build demo node --test scripts/TestNotifications.mjs` |
| Thử lại migration     | `docker compose run --rm migrate`                                                |
| Dừng và xóa container | `docker compose down`                                                            |
| Build và chạy lại     | `docker compose up -d --build --wait`                                            |

Ở chế độ dev, có thể chạy `docker compose -f compose.yaml -f compose.dev.yaml exec backend npm run lint` hoặc `npm run check` tương tự. CI vẫn kiểm tra code ngoài Docker và có thêm job build Compose, kiểm tra MySQL, proxy, migration, volume.

## Dữ liệu và sao lưu

Volume `mysql_data` giữ dữ liệu khi dừng, build lại hoặc chạy `docker compose down`. **Không dùng `docker compose down -v` với dữ liệu đang cần giữ.** Lệnh đó xóa cả volume.

Đổi MYSQL_PASSWORD hoặc MYSQL_ROOT_PASSWORD trong .env sau khi volume được khởi tạo sẽ không tự đổi mật khẩu của tài khoản đã có trong MySQL. Nếu đổi mật khẩu, cần đổi đúng tài khoản trong DB rồi cập nhật .env.

### Đã có dữ liệu trên MySQL Windows

Docker tạo database mới trong volume của nó, không đọc trực tiếp database Windows. Nếu đã có dữ liệu thật, hãy export toàn bộ schema và dữ liệu, gồm routines, triggers và events, trước khi chuyển. Dùng Workbench Data Export hoặc mysqldump. Ví dụ PowerShell với mysql client đã có trong PATH:

```powershell
New-Item -ItemType Directory -Force .local | Out-Null
mysqldump --host=127.0.0.1 --port=3306 --user=root --password --single-transaction --routines --events --triggers --no-tablespaces --set-gtid-purged=OFF --databases noteapp --result-file=.local/mysql-backup.sql
```

Nếu chỉ mới khởi tạo DB cũ và chưa có dữ liệu cần giữ, không cần import. Nếu có dữ liệu cần giữ, dừng stack Docker hiện tại, rồi dùng file override sau để khởi tạo một volume mới từ bản dump. Lưu đoạn này thành `.local/compose.import.yaml`. File backup và override nằm trong thư mục .local đã được ignore.

```yaml
services:
    db:
        volumes:
            - ./.local/mysql-backup.sql:/docker-entrypoint-initdb.d/01-schema.sql:ro
```

```powershell
docker compose down
docker compose -p tm-import -f compose.yaml -f .local/compose.import.yaml up -d --build --wait
```

Kiểm tra dữ liệu trong Workbench trước khi tiếp tục phát triển. Lần khởi tạo này dùng dump thay cho init_query.sql. Migration Notifications vẫn chạy sau đó. Những đối tượng có DEFINER là user riêng cần được đối chiếu với server mới trước khi import. Nếu dữ liệu nguồn dùng múi giờ khác +07:00, kiểm tra cách diễn giải ngày giờ sau khi chuyển.

Nếu sử dụng project tm-import, tiếp tục chạy các lệnh Docker với `-p tm-import` để dùng đúng volume. Không xóa volume cũ hay database Windows cho đến khi đã xác nhận bản chuyển dữ liệu.

## Khi gặp lỗi

- Nếu migration không thành công, xem `docker compose logs migrate`. Backend chỉ khởi động sau khi migration thành công.
- Nếu MySQL chưa healthy, xem `docker compose logs db`. Kiểm tra mật khẩu và tình trạng import schema trước khi sửa hay khởi tạo dữ liệu.
- Nếu cổng 5173, 5174 hoặc 3307 đã được dùng, đổi port tương ứng trong .env.
- `/api/health` kiểm tra tiến trình Express. `/api/ready` kiểm tra khả năng truy vấn DB và bảng Notifications. API nghiệp vụ vẫn yêu cầu session hợp lệ.
- Stack này phục vụ phát triển và kiểm thử local. Khi triển khai thật cần cấu hình tên miền, TLS, quản lý bí mật và backup theo môi trường triển khai.

## Authentication

The existing MySQL tables `users`, `auth_identities`, `user_sessions` and
`auth_tokens` are reused. No database reset or new migration is required.

After updating the source, run `docker compose up -d --build --wait`.
For local development, use the existing Compose Watch command.
Open **http://localhost:5173/register** to create an account and the
avatar menu (Setting) to update your profile or password.

Mailpit is included for local password-reset testing. Open
**http://localhost:8025** after submitting Forgot password. The email
contains a one-time link valid for 30 minutes. Mailpit captures mail locally
and does not deliver it to external inboxes. It must not be exposed on the
public Internet. For real delivery, deploy with an external authenticated
SMTP provider, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`,
`SMTP_FROM` and use TLS (`SMTP_REQUIRE_TLS=true` for STARTTLS or
`SMTP_SECURE=true` for implicit TLS). Keep the local Mailpit service out of
a public deployment.

`APP_PUBLIC_URL` must match the exact frontend origin (scheme, hostname,
port). The default uses localhost and APP_PORT. Configure the public HTTPS
origin in real deployment to enable Secure cookies. The browser sends a
same-origin HttpOnly session cookie; API mutations require a trusted origin
and the application request header. Never publish the backend directly when
`TRUST_PROXY=1`.

To run integration tests on the local disposable stack:

```sh
docker compose run --rm --build demo node --test scripts/TestAuth.mjs
```

The integration test creates and removes its own random user and reset emails.
Do not run it against production. Login, registration and reset throttling
are process-local; use centralized limits and durable mail delivery before
multi-instance production. Email address editing and verification, OAuth,
and global Admin Console authorization are not implemented in this feature.

On the Register page, **Remember me** is selected by default. A selected box
creates the existing seven-day persistent session; clearing the box creates a
browser-session cookie (no `Max-Age` or `Expires`) and a maximum lifetime of
12 hours in MySQL. Browser session-restore settings may retain session cookies on
restart, but the server still enforces expiration. Changing the password
preserves the current session's persistence policy. The Login page retains its
existing seven-day behavior.
