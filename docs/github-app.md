# NhipFlow — GitHub App

Bản nâng cấp giữ nguyên manual webhooks và API tokens. GitHub App cho phép Owner/Admin của Space
chọn repository thật mà họ có quyền quản trị trên GitHub. Không yêu cầu PAT; phần PR/commit/CI không yêu cầu GitHub private key. Đồng bộ GitHub Issues sử dụng key server-side tùy chọn, xem [hướng dẫn GitHub Issues](github-issues.md).
Phần development activity chỉ đọc sự kiện GitHub; không tạo PR, commit, deploy hoặc chỉnh sửa mã nguồn thay người dùng. Issue sync có thể tạo/chỉnh sửa Issue khi được người dùng xác nhận.

## 1. Cập nhật source

Giải nén bản patch vào root repository, trên feature branch tách từ `development`.
Không thay thế toàn bộ source, không xóa database hoặc Docker volume.

```powershell
git switch development
git pull --ff-only origin development
git switch -c feature/github-app
# Giải nén patch vào root tại đây.
docker compose up -d --build --wait --wait-timeout 240
docker compose logs migrate --tail 80
docker compose run --rm demo node --test scripts/TestIntegrations.mjs
```

Migration tự thêm các cột/index và mở rộng enum trên bảng tích hợp cũ; không xóa dữ liệu.
Trên Railway, migration chạy khi app khởi động. `/api/ready` kiểm tra marker github_app_v1.
Không cần chạy lại MySQL init. Backup database production trước khi release.

## 2. Đăng ký GitHub App

Tạo riêng hai GitHub Apps cho staging và production (hai webhook URL và hai secret khác nhau).
Không dùng chung một App với hai môi trường; webhook App có một URL đích.

GitHub → Settings (tài khoản) → Developer settings → GitHub Apps → New GitHub App
(https://github.com/settings/apps/new). Nếu dùng organization, tạo ở Developer settings của organization.

| Trường                                         | Staging                                                       | Production                                                       |
| ---------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------- |
| GitHub App name                                | NhipFlow Staging (hoặc tên còn trống)                         | NhipFlow (hoặc tên còn trống)                                    |
| Homepage URL                                   | HTTPS origin staging                                          | HTTPS origin production                                          |
| Callback URL                                   | `https://STAGING_DOMAIN/api/integrations/github-app/callback` | `https://PRODUCTION_DOMAIN/api/integrations/github-app/callback` |
| Setup URL                                      | Để trống                                                      | Để trống                                                         |
| Request user authorization during installation | Không bật                                                     | Không bật                                                        |
| Expire user authorization tokens               | Bật                                                           | Bật                                                              |
| Webhook Active                                 | Bật                                                           | Bật                                                              |
| Webhook URL                                    | `https://STAGING_DOMAIN/api/hooks/github/app`                 | `https://PRODUCTION_DOMAIN/api/hooks/github/app`                 |
| Webhook secret                                 | Chuỗi hex ngẫu nhiên riêng                                    | Chuỗi hex ngẫu nhiên riêng                                       |

Thay DOMAIN bằng domain Railway đã generate; không thêm dấu / ở cuối origin. Giữ SSL verification.
Tạo webhook secret bằng PowerShell, chạy riêng cho mỗi App:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### Repository permissions (read-only)

- Actions: Read-only (workflow run).
- Checks: Read-only (check run).
- Contents: Read-only (push).
- Pull requests: Read-only (pull request, pull request review).
- Metadata: Read-only (mặc định).
- Các quyền khác: No access. Không cấp Administration write hoặc Contents write.

### Subscribe to events

- Push
- Pull request
- Pull request review
- Check run
- Workflow run

Các sự kiện lifecycle installation/repository selection được GitHub gửi cho App theo cơ chế installation.
Với project cá nhân, chọn **Only on this account**. Nếu cho người thuộc account/organization
khác cài đặt, phải chuyển visibility phù hợp và kiểm soát quyền, phạm vi dữ liệu.
Chọn **Only select repositories** khi cài App, không cần cài vào tất cả repo.

Sau khi tạo App, vào General để tìm Client ID, tạo Client Secret. Slug là đoạn cuối trong URL
`https://github.com/apps/<slug>` (không phải App ID). Không cần Generate private key trong thiết kế này:
NhipFlow dùng GitHub App user access token cho bước chọn repo, sau đó nhận webhook đã ký.

## 3. Railway Variables

Trong service app của đúng environment (không đặt trong MySQL, không commit GitHub secrets):

```dotenv
GITHUB_APP_SLUG=slug-thuc-te
GITHUB_APP_CLIENT_ID=client-id
GITHUB_APP_CLIENT_SECRET=client-secret
GITHUB_APP_WEBHOOK_SECRET=webhook-secret-vua-tao
```

Nhập cùng lúc bốn biến. Bản cloud sẽ kiểm tra cấu hình khi khởi động.
Giữ nguyên `TM_INTEGRATIONS_KEY` nếu còn sử dụng webhook thủ công. Các khóa không thay thế lẫn nhau.
Tránh thay biến production trong lúc phát hành một commit mới chưa được kiểm thử trên staging.
Nếu dùng local, đặt bốn biến trong .env root và restart backend qua Docker. GitHub webhook vẫn cần
public HTTPS; local chỉ kiểm thử OAuth/HTTP nếu callback đã đăng ký phù hợp.

## 4. Kết nối thật trên NhipFlow

1. Đăng nhập → Integrations → GitHub → chọn đúng Space (Owner/Admin).
2. Bấm Install on GitHub, chọn repository được phép và hoàn tất cài đặt.
3. Quay lại NhipFlow, bấm Authorize GitHub. OAuth dùng PKCE + state, ràng buộc session và Space.
4. Sau khi callback thành công, chọn repository có quyền admin. Bật Auto-update status nếu muốn.
5. Connect selected repository. Kết nối cũ cùng repo sẽ được nâng cấp tại chỗ, giữ ticket links và
   lịch sử. Xóa webhook thủ công cũ ở repo GitHub sau khi App hoạt động; endpoint cũ sẽ từ chối
   sự kiện của repo đã chuyển sang App.
6. Trạng thái Awaiting delivery nghĩa là đã xác minh quyền chọn repo, chưa nhận webhook thật.
   Sau một sự kiện hợp lệ, bấm Refresh để thấy Webhook verified và Last delivery.
7. Mở ticket → Development → Link repository. Sao chép lệnh tạo branch và ticket key.
8. Push branch hoặc commit gắn ticket key; mở PR có key ở title, body hoặc branch.
   Check/Workflow được liên kết dựa trên branch, PR hoặc SHA đã lưu. Không cần lặp key trong tên workflow.
9. Pull-request review và CI được hiển thị theo nhóm trong Development. Auto status chỉ áp dụng
   cho push/PR theo chính sách cũ: Open → In Progress → In Review → Completed khi merge.
   Review/CI không tự chuyển trạng thái hoặc kích hoạt production deployment.

## 5. Test trên một repository riêng

Không dùng nhánh production/development thật làm thử nghiệm. Tạo một repo thử nghiệm, ví dụ
`nhipflow-integration-test`, cài GitHub App staging chỉ cho repo này.
Tạo ticket thử, link repo, lấy đúng key từ ticket thay cho TM-UUID:

```powershell
git switch -c feature/TM-UUID
git commit --allow-empty -m "test: verify TM-UUID"
git push -u origin HEAD
```

Mở PR về default branch của repo thử nghiệm và kiểm tra In Review, review từ tài khoản được phép,
CI workflow, rồi merge PR thử nghiệm để kiểm tra Completed. Không merge PR test vào repo thật.
Kiểm tra GitHub App Settings → Advanced → Recent Deliveries; HTTP 200 và delivery trong NhipFlow.
Sau đó test lại production với repository/ticket phù hợp, không seed dữ liệu demo.

## 6. Vì sao an toàn hơn manual webhook

- Chỉ liên kết repo trong installation được GitHub xác thực và người dùng có quyền admin; xác minh
  lại quyền ngay trước khi lưu. Chỉ Space Owner/Admin được thiết lập.
- OAuth state dùng một lần, PKCE và session binding; token GitHub chỉ ở RAM trong tối đa 10 phút,
  không trả về frontend, không ghi DB, không dùng refresh token. Clear authorization xóa phiên
  lựa chọn repo; không thu hồi authorization trên GitHub. Muốn thu hồi, dùng GitHub Settings.
- Webhook signature SHA-256 kiểm tra trên raw body trước khi xử lý, route bằng installation/repo
  ID và kiểm tra tên repo, chống replay theo delivery ID. Không ghi payload lớn hoặc secrets vào log.
- Nếu GitHub App bị gỡ/suspend hoặc repository bị loại khỏi installation, kết nối bị vô hiệu hóa.
  Cần authorize lại để bật, không tự khôi phục. Repo rename cũng cần authorize lại.
- Người tạo link vẫn phải có quyền sửa ticket và Space, kể cả lúc webhook đến.
- CI/PR review chỉ ghi metadata, không ghi nội dung source hoặc cấp quyền ghi code.
- Khi restore backup, tích hợp bị tắt theo chính sách recovery hiện tại.

## 7. Giới hạn và vận hành

Một instance backend giữ authorization tạm thời trong RAM; authorization phải làm lại
sau restart, không hỗ trợ multi-replica OAuth state ở bản này. UI tải tối đa 10 installations,
300 repo mỗi installation; nếu vượt giới hạn sẽ hiển thị cảnh báo. Tối đa 10 repo mỗi Space.
App chỉ đồng bộ sự kiện đến sau khi đã link, chưa backfill lịch sử cũ. Check/CI từ fork
có thể không chứa đủ dữ liệu để liên kết. Không đảm bảo mọi loại event hoặc repository
rất lớn được nhận (giới hạn 1 MiB, 30 commit/10 ticket mỗi webhook). Nếu delivery thất bại
hãy kiểm tra và redeliver từ GitHub App Settings, không bỏ qua kiểm tra chữ ký.
Kết nối được xác minh khi nhận sự kiện đã ký, không đồng nghĩa đã giám sát uptime liên tục.

GitHub App chưa triển khai tạo branch/PR bằng API, issue sync hai chiều, hoặc thao tác ghi.
Tạo branch và PR vẫn thực hiện bằng Git/GitHub; NhipFlow cung cấp lệnh và đường dẫn hỗ trợ.
GitHub Actions vẫn là CI/CD của project với approval production riêng, không bị GitHub App thay đổi.

## Tài liệu chính thức

- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
- https://docs.github.com/en/rest/apps/installations
- https://docs.github.com/en/webhooks/webhook-events-and-payloads
- https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
