# NhipFlow — CI/CD và release trên Railway

## 1. Kiến trúc phát hành

```mermaid
flowchart LR
    F[feature / fix] -->|PR| D[development]
    D -->|PR + CI| P[production]
    P --> Q[CI: quality + Docker + cloud + security]
    Q -->|Thành công| S[Railway staging]
    S --> V[Smoke test + kiểm tra thủ công]
    V -->|Run workflow + DEPLOY| A[Railway production]
    A --> H[Smoke test production]
```

- `development` tích hợp code, không triển khai cloud. `production` là nguồn phát hành duy nhất.
- CI bảo vệ PR tới cả hai nhánh. PR vào production phải xuất phát từ đúng nhánh
  `development` của chính repository, không phải nhánh đồng tên ở fork.
- Push production chạy lại CI trên commit thật đã merge. Stage Deploy staging chỉ chạy
  sau khi các job kiểm tra đều pass và đã bật cấu hình triển khai.
- Chạy Production Deploy từ production, nhập run ID staging đã pass và xác nhận
  `DEPLOY`. Workflow kiểm tra lại run, commit hiện tại và staging đang phục vụ đúng commit.
- Không deploy từ PR, nhánh feature hoặc development. Không lưu token trong code.
- Hai deployment dùng cùng source SHA và lockfile, nhưng Railway CLI build hai lần,
  vì vậy không cam kết hai image có cùng digest. Có thể nâng cấp sang GHCR digest promotion
  sau nếu cần build-once/deploy-many. Railway Hobby và repo công khai không bắt buộc
  phải sử dụng registry này.

## 2. Lần đầu đưa pipeline lên GitHub

Trên máy local, kiểm tra `git remote -v` để chắc chắn `origin` là repo NhipFlow của bạn,
không phải repo Seminar-WEB của nhóm. Giữ lịch sử và attribution; xác nhận quyền public
source nhóm và không công khai các thông tin bí mật trong toàn bộ lịch sử Git.

Tạo branch từ development, giải nén bản nâng cấp vào root và ghi đè các file cùng tên.

```powershell
git switch development
git pull --ff-only origin development
git switch -c chore/ci-cd
# Giải nén patch vào thư mục repository.
npm run format:check
npm run lint
npm run typecheck
npm test
node --test scripts/TestDeployment.mjs
git add .github apps/backend/src/App.ts apps/backend/src/ReleaseInfo.ts apps/backend/test/Api.test.mjs scripts/PrepareRelease.mjs scripts/VerifyDeployment.mjs scripts/TestDeployment.mjs docs README.md
git diff --cached --stat
git commit -m "ci: add staged Railway release pipeline"
git push -u origin chore/ci-cd
```

Mở PR `chore/ci-cd → development`, chờ CI. Sau đó mở PR `development → production`.
Nếu repo chưa có development, tạo branch đó từ production trước khi bắt đầu.
Nếu production chưa là default branch, đổi tại Settings → General → Default branch
(để workflow_dispatch nhận được workflow trên nhánh mặc định). Pipeline staging mặc định
chưa chạy khi không có `DEPLOY_STAGING_ENABLED=true`. Đây là chủ ý để bootstrap hạ tầng
và tránh đẩy nhầm app. Sau khi đã cấu hình, rerun **toàn bộ** CI run của commit production
mới nhất (hoặc merge PR mới) để kích hoạt staging. GitHub có thể không cho rerun run quá cũ.

## 3. Ruleset GitHub

Settings → Rules → Rulesets → New branch ruleset. Tạo riêng hai ruleset.
Enforcement status: Active. Target branch: Include by pattern chính xác.

| Thiết lập                             | development                    | production                                                               |
| ------------------------------------- | ------------------------------ | ------------------------------------------------------------------------ |
| Branch pattern                        | `development`                  | `production`                                                             |
| Restrict deletions                    | Bật                            | Bật                                                                      |
| Block force pushes                    | Bật                            | Bật                                                                      |
| Require a pull request before merging | Bật                            | Bật                                                                      |
| Required approvals                    | 0 khi chỉ có mình bạn          | 0 khi chỉ có mình bạn                                                    |
| Require conversation resolution       | Bật                            | Bật                                                                      |
| Require status checks to pass         | Bật                            | Bật                                                                      |
| Require branches to be up to date     | Khuyến nghị                    | Có thể tắt để tránh vòng đồng bộ nhánh; CI push kiểm tra lại commit thực |
| Bypass list                           | Không đặt bypass nếu không cần | Không đặt bypass nếu không cần                                           |

Chọn các required checks sau khi đã chạy workflow ít nhất một lần:

- `Validate PR source`
- `quality`
- `Docker integration`
- `Railway image smoke test`
- `Security audit`

Không thêm `Deploy staging` hoặc `Deploy production` làm required PR check, vì chúng
chỉ chạy sau merge hoặc khi dispatch. Không bật Restrict updates nếu nó chặn luôn
merge PR. Tránh required approval = 1 khi chỉ có một contributor: GitHub không cho
tự approve PR của mình. Khi có teammate, có thể đặt 1 review và CODEOWNERS cho
`.github/workflows/`, scripts release và Dockerfile. Không copy CODEOWNERS của project
e-learning vì quyền reviewer thuộc project đó.

Trong Settings → General → Pull Requests, cho phép merge commits để merge
development → production giữ được ancestry (không squash mỗi lần phát hành).
Tùy ý squash PR feature → development. Sau khi merge production, đồng bộ production
về development bằng PR nếu cần. Không force-push nhánh được bảo vệ.

Ruleset + required check là cơ chế bảo vệ quy trình; người quản trị repo vẫn có
quyền thay đổi ruleset/workflow. Với repo public, chỉ cấp quyền write cho người tin cậy;
không chạy workflow deploy trên `pull_request_target` hoặc PR từ fork.

## 4. Railway — tạo hai môi trường

Tạo project Railway NhipFlow, dùng plan Hobby theo lựa chọn hiện tại.
Tạo riêng `staging` và `production` (chính xác chữ thường). Có thể tạo environment trống
để không vô tình copy database/secrets. Trong mỗi environment tạo:

| Service                 | Staging                 | Production              |
| ----------------------- | ----------------------- | ----------------------- |
| App (Node + frontend)   | `nhipflow`              | `nhipflow`              |
| Database                | `mysql`                 | `mysql`                 |
| MySQL volume            | riêng, `/var/lib/mysql` | riêng, `/var/lib/mysql` |
| Public domain           | URL staging riêng       | URL production riêng    |
| Secrets / project token | riêng                   | riêng                   |

Hai DB rỗng, riêng biệt, không dùng DB của máy local. Không public MySQL port.
Chi phí tính theo tài nguyên sử dụng; hai environment luôn chạy có thể phát sinh
nhiều hơn một môi trường, kiểm tra Usage/budget trước khi tạo services.

**Quan trọng:** tạo app bằng Empty Service, không kết nối GitHub auto-deploy.
Nếu đã liên kết repo, tắt auto-deploy hoặc disconnect GitHub source của app.
Nếu không, Railway sẽ tự deploy production khi merge và bỏ qua approval.

### Khởi tạo MySQL một lần cho từng environment

Tạo empty service `mysql`, gắn volume trước khi deploy, cấu hình biến theo
[railway.md](railway.md), đặc biệt `RAILWAY_DOCKERFILE_PATH=docker/mysql/Dockerfile`.
Dùng checkout sạch của production (không chứa .env local) để deploy schema gốc
bằng CLI. Tránh deploy lại DB chỉ vì UI thay đổi.

```powershell
npm install -g @railway/cli@5.77.0
railway login
# Thay UUID thực tế; chọn đúng project và environment.
railway up --project PROJECT_ID --environment staging --service mysql --ci
railway up --project PROJECT_ID --environment production --service mysql --ci
```

Mỗi lần kiểm tra log initialization thành công và volume được gắn đúng trước khi
chuyển sang environment tiếp theo. Không seed demo trên production.
Nếu trên Railway đã có MySQL chứa dữ liệu, không chạy init lại hoặc xóa volume;
backup và kiểm tra schema trước.

### App

Cấu hình app trong từng environment theo [railway.md](railway.md), với references
trỏ tới mysql của chính environment đó. Railway Healthcheck Path `/api/ready`,
target port 3000, một replica, không sleep. Node runtime sử dụng NODE_ENV=production
cho cả staging lẫn production. App tự migrate trước khi start.

- Staging: `EMAIL_WORKER_ENABLED=false`, không cung cấp SMTP/Resend production;
  OAuth/webhook và API key test riêng; dùng tài khoản test và dữ liệu giả.
- Production: bật email worker khi nhà cung cấp mail đã cấu hình; secrets riêng.
- Domain staging không có ý nghĩa là hệ thống private: tránh dữ liệu thật; nếu muốn
  bảo vệ staging bằng gateway xác thực, cần thiết kế lại smoke test tương ứng.
- Generate Domain ở cả hai app, lưu origin HTTPS không chứa path.

## 5. GitHub Environments, Variables và Secrets

Settings → Environments → tạo `staging` và `production`.
Trong mỗi environment chọn Deployment branches and tags → Selected branches and tags
→ chỉ thêm **branch production**. Không cho phép tag hoặc nhánh khác deploy.
Khi repo public, GitHub Environments và protection rules có thể dùng theo plan hỗ trợ.

Railway project → Settings → Tokens → tạo **Project Token** riêng theo environment
staging và production. Đặt tên phân biệt, không sử dụng token cấp account/workspace.

Trong GitHub Settings → Environments → staging → Environment secrets, tạo
`RAILWAY_TOKEN` bằng token staging. Lặp lại cho production bằng token production.
Không tạo secret cùng tên ở repository scope; môi trường production phải có token riêng.
Không gửi giá trị token vào chat, log hay commit.

Settings → Secrets and variables → Actions → Variables → New repository variable:

| Variable                        | Giá trị                                        |
| ------------------------------- | ---------------------------------------------- |
| `RAILWAY_PROJECT_ID`            | UUID Railway project                           |
| `RAILWAY_STAGING_SERVICE_ID`    | UUID app service staging (không phải mysql)    |
| `RAILWAY_PRODUCTION_SERVICE_ID` | UUID app service production                    |
| `STAGING_PUBLIC_URL`            | `https://<staging-domain>`                     |
| `PRODUCTION_PUBLIC_URL`         | `https://<production-domain>`                  |
| `DEPLOY_STAGING_ENABLED`        | `true` khi hạ tầng staging đã sẵn sàng         |
| `DEPLOY_PRODUCTION_ENABLED`     | `false` cho tới khi sẵn sàng phát hành lần đầu |

Railway Project/Service IDs lấy từ dashboard service/project hoặc CLI.
UUID service có thể được chia sẻ giữa các environment tùy cách Railway tạo environment;
destination được ràng buộc bởi environment và Project Token. Hai domain phải khác nhau.

Khi làm một mình, workflow_dispatch + nhập `DEPLOY` là cổng duyệt thủ công chủ động.
Nếu có người duyệt thứ hai, tại GitHub environment production bật Required reviewers
và Prevent self-review; workflow sẽ dừng thêm một lần để người đó duyệt. Không bật
Prevent self-review khi chỉ mình bạn được phép approve, nếu không sẽ tự khóa release.
Không đặt reviewer cho staging (phải tự động).

## 6. Quy trình release hàng ngày

1. PR feature → development, qua CI, merge.
2. PR development → production, qua CI, merge.
3. Tab Actions → CI → run mới nhất có event push production. CI trên commit thật chạy
   quality, tích hợp Docker/MySQL (bao gồm recovery), cloud image smoke và npm audit.
4. Job Deploy staging đẩy checkout sạch, gắn SHA compile-time, kiểm tra HTTPS
   `/api/version`, `/api/health`, `/api/ready`, SPA và API auth guard.
5. Mở staging, đăng nhập test, kiểm tra ticket, notification, lịch, quyền truy cập,
   hành vi tích hợp bằng dữ liệu giả. Không duyệt nếu bất kỳ kiểm tra nào thất bại.
6. Trong Summary của CI run lấy Run ID (cũng là số cuối URL `/actions/runs/123...`).
7. Bật `DEPLOY_PRODUCTION_ENABLED=true` khi đã sẵn sàng release. Actions →
   **Production Deploy** → Run workflow → Branch production → staging_run_id →
   confirmation `DEPLOY` → Run workflow. Duyệt environment nếu có reviewer.
8. Workflow từ chối run PR, run không phải CI, run có staging skipped/failed, commit
   không phải tip production, hoặc staging hiện chạy commit khác. Staging và production
   jobs dùng concurrency chung để không triển khai hai bản cùng lúc.
9. Kiểm tra Summary và live URL production; `/api/version` phải cùng SHA với staging.
   Sau khi workflow pass, mở app kiểm tra lại chức năng tối thiểu.

Không bắt buộc production phải tự cập nhật khi staging có bản mới. Nếu bạn chưa
duyệt, production tiếp tục phục vụ bản đang chạy. GitHub concurrency có thể thay
thế một run đang pending bởi run mới; kiểm tra lại staging tip trước khi dispatch.
Một commit mới được merge lúc deployment đã upload thì không thể hủy atomic bằng GitHub;
nếu vậy cần duyệt riêng commit mới sau khi staging pass.

### Lỗi, rollback và dữ liệu

- CI fail: sửa feature trên development, PR lại; không bỏ qua status check.
- Build hoặc readiness fail: Railway giữ bản healthy cũ nếu rollout/healthcheck hỗ trợ.
  Kiểm tra Railway logs, healthcheck và DB private variables.
- Smoke fail: không approve production; nếu lỗi ở production đã deploy, có thể rollback
  app tới deployment healthy trước đó qua Railway dashboard rồi kiểm tra `/api/version`
  và `/api/ready`. Rollback là thao tác sự cố có chủ đích, không tự động.
- Migration chạy trên DB chính khi app khởi động. **Rollback image không rollback DB**.
  Trước migration production, tạo backup, xác nhận khả năng khôi phục, áp dụng
  expand/contract và migration tương thích ngược. Không tự động chạy restore đè DB live.
- Bật backup định kỳ cho hai volume theo plan; thử restore ở database cô lập.
- Các lần thay domain, variables hoặc deploy thủ công ngoài workflow có thể làm mất
  chứng cứ release; kiểm tra lại staging/production sau thay đổi.

### Giám sát định kỳ

Workflow Scheduled Smoke chạy một lần mỗi ngày (02:17 UTC / 09:17 Việt Nam), cũng
có thể chạy thủ công. Nó kiểm tra HTTPS, readiness, frontend, auth guard và SHA
đang chạy cho từng môi trường đã bật; không đòi production phải bằng branch tip
vì production có thể cố ý chờ duyệt. Workflow không cần Railway token và không
triển khai hoặc sửa dữ liệu. Đây là health check định kỳ, không thay thế uptime
monitoring liên tục. GitHub Actions sẽ hiển thị lỗi nếu smoke không đạt.

## 7. Tham chiếu và phạm vi

- Railway CLI up: https://docs.railway.com/cli/up
- Railway project tokens: https://docs.railway.com/cli/deploying
- Railway environments: https://docs.railway.com/environments
- GitHub deployment environments: https://docs.github.com/en/actions/deployment/targeting-different-environments/managing-environments-for-deployment
- GitHub rulesets: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets

So với e-learning (Render + GHCR), giữ release proof theo SHA, PR gate, security gate,
staging verification, manual production release, scheduled smoke, action SHA pinning và Dependabot;
thay integration Python bằng test Node/Docker/MySQL của NhipFlow. Chưa áp dụng
GHCR image digest promotion hoặc Trivy image scan; npm audit kiểm tra dependencies
runtime chứ không thay thế SAST/image scanning. Không cần thêm một máy chủ frontend.
