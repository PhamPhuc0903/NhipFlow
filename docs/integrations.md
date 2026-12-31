# Integrations & Automation

## Nâng cấp

Giữ database MySQL và volume hiện có. Giải nén patch vào thư mục gốc repository trên nhánh mới từ development. Chạy:

```powershell
docker compose up -d --build --wait --wait-timeout 240
docker compose logs migrate --tail 80
docker compose run --rm demo node --test scripts/TestIntegrations.mjs
```

Không xóa volume database. Migration 11 chỉ thêm bảng, cột và feature marker; có thể chạy lại. Nếu không dùng Docker chạy `npm run db:integrations` sau các migration cũ. Không cần cài package mới.

## GitHub App (khuyên dùng)

Xem [GitHub App](github-app.md) để kết nối repository thật bằng OAuth, đồng bộ review và CI/CD.
Manual webhook bên dưới vẫn được hỗ trợ.

## GitHub — Manual webhook

1. Chạy `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` trên máy chủ, rồi lưu kết quả vào **.env** (root) dưới tên `TM_INTEGRATIONS_KEY`. Giữ key bí mật và ổn định; thay key sẽ vô hiệu hóa mọi chữ ký webhook trước đó. Không commit .env.
2. Đặt `APP_PUBLIC_URL` thành origin HTTPS công khai của TM và chạy lại Compose. GitHub không thể gửi webhook đến localhost; chỉ tạo repo hoặc kiểm thử JSON cục bộ không đủ để chứng minh kết nối thật.
3. Owner/Admin mở Integrations → GitHub → chọn Space → nhập `owner/repo`. Có thể bật Auto-update status. Sao chép Payload URL và Secret ngay khi tạo.
4. Trong repo GitHub, Settings → Webhooks → Add webhook. Chọn Content type application/json, điền URL/Secret, chọn Pushes và Pull requests. Kiểm tra Recent Deliveries. Khi quay vòng secret, cập nhật GitHub trước khi gửi lại delivery.
5. Trong TM mở một ticket có quyền sửa → Development → chọn repo → Link. Sao chép ticket key `TM-<uuid>`; đặt vào tên branch, commit message hoặc PR title/body. Ví dụ branch `feature/TM-01234567-89ab-cdef-0123-456789abcdef` (thay UUID thật).
6. Push: Open → In Progress. PR mở không ở draft: Open/In Progress/Done → In Review. Merge: chuyển Completed. PR đóng chưa merge không tự chuyển. Completed không tự lùi. Tắt Auto status để chỉ đồng bộ thông tin. GitHub không được tự tạo ticket hoặc cập nhật ticket chưa link.
7. Owner/Admin xem 50 delivery thành công mới nhất. Delivery gửi trùng ID không được thực thi lại. Webhook kiểm tra HMAC SHA-256 trên raw body; chỉ repo đã cấu hình mới được xử lý. Lỗi chữ ký không được ghi nội dung payload. Repo có thể bị tắt khi quản trị viên mất quyền; người quản trị còn lại cần bật lại và rotate secret nếu cần. Xóa repo/link cũng xóa dữ liệu phát triển thuộc liên kết.

Lưu ý: đây là inbound webhook, không đọc repository qua OAuth/GitHub App, không cần cấp quyền access token kho mã. GitHub không đồng bộ ngược. Tên branch/commit/PR được lưu trong TM với quyền đọc ticket, nên chỉ liên kết nội dung phù hợp với người có quyền xem ticket. Giới hạn mỗi Space 10 repo, mỗi webhook 1 MiB, 30 commit đầu và 10 ticket được xử lý. Tài liệu GitHub: https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries

## API tokens

Mở Integrations → API tokens. Chọn Space, tên, scope, thời hạn 7/30/90 ngày. Secret chỉ hiển thị một lần; chỉ lưu SHA-256 trong MySQL. Read có thể xem ticket được phép; Write được tạo ticket và thay status theo quyền hiện tại. Viewer chỉ tạo Read. Thu hồi token ngay khi không dùng. Khi rời Space, token bị thu hồi; khi hạ quyền viewer, write token bị thu hồi. Không dùng token trong session route. Rate limit theo IP và token trong từng backend process.

Endpoint có version:

| Method | Path                              | Scope      |
| ------ | --------------------------------- | ---------- |
| GET    | /api/v1/spaces/:space/tickets     | read/write |
| GET    | /api/v1/spaces/:space/tickets/:id | read/write |
| POST   | /api/v1/spaces/:space/tickets     | write      |
| PATCH  | /api/v1/spaces/:space/tickets/:id | write      |

Thêm header `Authorization: Bearer YOUR_TOKEN`. POST JSON ví dụ `{"title":"Prepare release","priority":"normal"}`; PATCH JSON ví dụ `{"status":"in progress"}`. Trạng thái hợp lệ: open, in progress, done, in review, completed. List trả `data.items` (tối đa 100) và `data.nextCursor`; dùng `?after=...` ở lần tiếp theo. Không hỗ trợ DELETE hoặc gán người / tag qua API công khai. Các mutation dùng transaction và hàm nghiệp vụ ticket hiện có.

## Automation history

Workflows → Automation: thêm điều kiện Priority (optional). Điều kiện kiểm tra priority trước khi các rule được chạy cho event. Rule đầu tiên phù hợp với mỗi loại action có ưu tiên; không ghi đè deadline có sẵn. Integrations → Automation history hiển thị 100 lần thực thi gần nhất cho ticket mà Owner/Admin được phép xem: applied, no change, skipped priority, skipped conflict. Chỉ có lịch sử kể từ phiên bản migration 11.

## Recovery

Bản restore-check vẫn chạy trong container tách biệt. Nếu backup có bảng mới, script revoke API tokens và tắt GitHub integrations, ngoài vô hiệu hóa session và reset token cũ. Không chạy restore thay thế trực tiếp database đang dùng.

Đồng bộ Google Calendar hai chiều, báo cáo email theo lịch, GitHub issue sync hai chiều và webhook outbound là các phần mở rộng riêng, chưa thuộc bản này.
