# NhipFlow — GitHub Issues Sync

Giữ nguyên GitHub App, PR/commit/CI activity, API tokens, MySQL và Custom Space Workflows.
Tính năng dùng GitHub App installation access token ngắn hạn, giới hạn đúng repository đã được
Owner/Admin của Space xác thực. Không yêu cầu người dùng tạo Personal Access Token.

## Chức năng

- **Integrations → GitHub → GitHub Issues**: chọn repository đã kết nối, nhập số Issue và Import issue.
  Tạo ticket thực trong Space đang chọn; chặn nếu Issue đã liên kết hoặc workflow không cho tạo.
- **Ticket detail → Development → GitHub Issue**: Create issue để xuất ticket đang hoạt động
  sang GitHub; hoặc Link issue để liên kết ticket hiện có với Issue hiện có, không ghi đè khi liên kết.
- **Pull from GitHub / Push to GitHub**: đồng bộ title, description và trạng thái open/closed.
  Chỉ Completed tương ứng closed; Open, In Progress, Done, In Review và các stage tùy chỉnh
  thuộc nhóm chưa Completed tương ứng open. Issue đang open không làm mất stage làm việc hiện tại.
  Reopened chỉ chuyển Completed về một Open stage nếu workflow cho phép.
- **Webhook Issues**: edited, closed, reopened tự cập nhật ticket đã liên kết nếu không có xung đột
  và người liên kết còn quyền. Webhook không tự import Issue mới. Chỉ sử dụng GitHub App webhook,
  chữ ký HMAC, installation ID, repository ID, Issue ID và delivery ID.
- **Conflict**: khi dữ liệu sẽ bị ghi đè hoặc event khác nội dung nhưng cùng timestamp, yêu cầu
  mở Issue trên GitHub để đối chiếu. Keep GitHub version hoặc Keep ticket version giải quyết
  có xác nhận. Workflow luôn được kiểm tra trước khi áp dụng trạng thái nhập về.
- **Workflow blocked**: xử lý checklist/assignee/transition trên NhipFlow rồi Pull lại.
- **Creation pending**: nếu POST có kết quả không chắc chắn, NhipFlow giữ reservation.
  Kiểm tra repo trên GitHub; nếu Issue đã xuất hiện, nhập số và Reconnect. Nếu chắc chắn chưa có,
  Disconnect issue rồi tạo lại. Không tự retry POST để tránh tạo trùng.
- **Disconnect issue** chỉ bỏ liên kết đồng bộ, không xóa Issue hoặc ticket. Repository development
  link vẫn được giữ riêng; bỏ repository integration sẽ bỏ các liên kết của nó.

Quyền quản lý Issue: Space Owner/Admin đồng thời có quyền edit ticket (khi thao tác ticket).
Owner/Admin tạo/import bằng quyền GitHub App đã được cấp cho repo. Người xem ticket trong Space
chỉ thấy trạng thái liên kết. Không tự đăng dữ liệu nội bộ lên repository: mọi Push/Create đều
cần xác nhận. Import/Link cho phép dữ liệu Issue được chia sẻ theo quyền truy cập ticket NhipFlow.
Kiểm tra các mô tả nhạy cảm trước khi gửi lên repo, đặc biệt repo public.

Giới hạn hiện tại: đồng bộ GitHub → NhipFlow tự động theo webhook; NhipFlow → GitHub push có chủ đích.
Không đồng bộ comment, assignee, label, attachments, custom fields hoặc priority. Mỗi ticket liên kết
tối đa một Issue; cùng một Issue không thể import/link nhiều lần cho cùng repo trong một Space.
GitHub API không có giao dịch nguyên tử cùng MySQL; nếu request lỗi sau khi ghi remote, Pull/đối chiếu
trước khi thử lại. Kiểm tra version trước khi PATCH giúp tránh ghi đè thông thường, nhưng không thể
loại trừ thay đổi xảy ra đồng thời đúng giữa GET và PATCH.

## 1. Cập nhật code ở local

```powershell
git switch development
git pull --ff-only origin development
git switch -c feature/github-issues-sync
# Giải nén patch vào root NhipFlow.
docker compose up -d --build --wait --wait-timeout 240
docker compose logs migrate --tail 80
docker compose run --rm demo node --test scripts/TestGithubIssues.mjs
docker compose run --rm demo node --test scripts/TestIntegrations.mjs
```

Migration `SetupGithubIssues.mjs` thêm bảng `github_issue_links` và schema marker
`github_issues_v1`. Compose migrate và Railway PrepareCloud chạy tự động; chạy lại được.
Không xóa database, volume hoặc cấu hình GitHub đang có. Local không Docker: chạy
`npm run db:github-issues` sau khi các migration trước đã hoàn thành.

## 2. Thiết lập GitHub App trước khi bật

Lặp riêng cho GitHub App staging và production đang dùng, không thay callback URL/webhook URL cũ.

1. GitHub → Settings → Developer settings → GitHub Apps → Edit App.
2. Permissions & events → Repository permissions → Issues → **Read and write**.
   Giữ nguyên các quyền hiện có. Subscribe to events → tick **Issues**, giữ các events đang dùng.
   Save changes.
3. Nếu GitHub yêu cầu, chủ installation phải chấp thuận quyền mới trong Settings → Applications →
   Installed GitHub Apps (hoặc phần GitHub Apps của organization).
4. App → General → Private keys → Generate a private key; tải file PEM. Tạo riêng cho mỗi App.
   Base64 chỉ là encoding để giữ nguyên xuống dòng PEM, không phải mã hóa. Ở PowerShell:

```powershell
$pem = "C:\duong-dan-an-toan\nhipflow-staging.private-key.pem"
[Convert]::ToBase64String([System.IO.File]::ReadAllBytes($pem)) | Set-Clipboard
```

5. Railway → NhipFlow → staging → service application → Variables: thêm
   `GITHUB_APP_PRIVATE_KEY_BASE64` và dán clipboard. Giữ nguyên 4 biến GitHub App cũ.
   Chỉ lưu ở server; không commit PEM, Base64 hoặc .env lên GitHub (repo public). Patch cũng bổ sung ignore và CI check đối với file .pem/.key.
   Với Docker local, đặt biến trong .env root. Sau khi dán, xóa clipboard (`Set-Clipboard -Value ""`)
   và bảo quản PEM an toàn.
6. Deploy staging qua CI/CD hiện tại, kiểm thử trên một repository thử nghiệm. Nếu UI báo
   permission, approve quyền mới hoặc authorize/reconnect App trong Integrations.
7. Khi staging OK, cấu hình key riêng của App production rồi phê duyệt promote cùng commit.
   Không dùng chung key hoặc database giữa hai môi trường. Nếu chưa đặt key, PR/commit/CI
   activity cũ vẫn chạy, Issue UI báo chưa cấu hình.

Tài liệu chính thức:

- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app
- https://docs.github.com/en/rest/issues/issues

## 3. Kiểm tra staging

1. Tạo ticket Open có title và description thử nghiệm, Create issue và xác nhận.
2. Mở Issue GitHub theo link trong Development, sửa title/body; kiểm tra NhipFlow tự cập nhật.
3. Chuyển ticket sang Completed (đảm bảo workflow cho phép), Push to GitHub. Issue phải đóng.
   Reopen Issue trên GitHub, kiểm tra NhipFlow chuyển về Open nếu được phép.
4. Thử sửa local và remote trước khi đồng bộ; chọn phiên bản cần giữ sau khi đối chiếu.
5. Thử import Issue khác và import trùng; lần hai phải báo lỗi.
6. Tạo stage yêu cầu assignee/checklist, đóng Issue từ GitHub; NhipFlow phải giữ ticket ở trạng thái cũ
   nếu chưa đạt yêu cầu. Đáp ứng điều kiện rồi Pull lại.
7. Kiểm tra GitHub App → Advanced → Recent deliveries, chọn event issues và xem phản hồi 2xx;
   kiểm tra delivery history trong Integrations. Không cần tạo webhook thủ công cho mỗi repo.

TestGithubIssues.mjs dùng REST GitHub giả lập có xác minh JWT và MySQL thật; không gọi
repository thật. Cần test phía staging để xác nhận cấu hình app, quyền mới, webhook Internet.
