# Merge và phát triển tính năng

## 1. Kiểm tra nhánh

Chạy trong PowerShell ở thư mục gốc. Hoàn tất hoặc lưu riêng phần việc còn dở trước khi chuyển nhánh.

```powershell
git status --short
git fetch origin --prune
git branch -r
```

Các ví dụ dùng `production` làm nhánh phát hành. Nếu remote dùng `product`, thay tên trong các lệnh. Workflow chạy cho cả hai tên. Giữ các file `.env` thật ở máy cá nhân, chỉ commit mẫu `.env.example`.

## 2. Tạo PR vào development

Tạo nhánh từ bản mới nhất rồi làm một task trên nhánh đó. Ví dụ cho luồng đăng nhập sau đợt chỉnh cấu trúc này.

```powershell
git switch -c feat/auth-session origin/development
```

Sau khi sửa code, xem lại từng file trước khi commit. Nếu cần thêm thư viện, cài từ gốc bằng npm và commit cả `package-lock.json`.

```powershell
git add -A
git diff --cached --stat
git diff --cached --check
npm ci --include=optional
npm run check
```

Chỉ tiếp tục sau khi các lệnh kiểm tra thành công. Nếu `check:env` báo file đã được theo dõi, dùng `git rm --cached -- <đường-dẫn>` với đúng file được báo. Lệnh giữ file tại máy hiện tại. Chạy lại `npm run check`.

```powershell
git commit -m "feat: add login and session handling"
git push -u origin HEAD
```

Tạo PR với **base** là `development` và **compare** là nhánh task. Mô tả hành vi đã thay đổi, cách test và tác động tới database. Gộp sau khi job `quality` thành công và nhóm đã review.

## 3. Kiểm tra trước khi đưa lên production

Chỉ thực hiện sau khi PR vào `development` đã được merge. Nếu push lên nhánh phát hành tự kích hoạt deploy cho người dùng, kiểm tra trước trên môi trường thử nghiệm. Bản nền chưa có API cấp phiên nên cần hoàn thiện đăng nhập trước khi mở cho người dùng tự truy cập lịch.

```powershell
git fetch origin --prune
git log --oneline --left-right origin/production...origin/development
git diff --stat origin/production origin/development
git ls-tree -r --name-only origin/production | Select-String '(^|/)\.env($|\.)'
git merge-tree --write-tree origin/production origin/development
```

Nếu Git báo hai nhánh không có tổ tiên chung, dừng lại để kiểm tra đúng remote và lịch sử. Nếu Git quá cũ để chạy `merge-tree --write-tree`, có thể kiểm tra trên nhánh thử riêng ở bước 4.

Khi hai nhánh merge sạch và không còn file môi trường thật trong kết quả, mở PR với **base** là `production`, **compare** là `development`. Chọn **Create a merge commit** nếu repository cho phép để giữ lịch sử giữa hai nhánh lâu dài. Đợi CI của chính PR này chạy xong.

## 4. Nếu có xung đột hoặc production vẫn giữ file .env

Tạo thư mục làm việc riêng để giữ nguyên file cấu hình ở thư mục đang phát triển. Chọn tên thư mục và nhánh chưa tồn tại. Nếu có `.env` được theo dõi, sao lưu cấu hình cần giữ ở ngoài repo trước khi đồng đội cập nhật nhánh.

```powershell
git worktree add -b release/tm-base ..\TM-release origin/production
Set-Location ..\TM-release
git merge --no-ff --no-commit origin/development
git status --short
git diff --name-only --diff-filter=U
```

Nếu có conflict, chỉnh từng file để giữ các thay đổi hợp lệ của cả hai nhánh rồi `git add` đúng file đã giải quyết. Nếu Git báo lỗi ngoài conflict hoặc không có merge đang diễn ra, kiểm tra `git status` trước khi tiếp tục. Có thể hủy một merge đang dở bằng `git merge --abort`.

- Giữ entry point import `dotenv/config` và khởi động ứng dụng từ `App.ts`. Kiểm tra cả hai router có `requireSession`.
- Dùng cấu hình `eslint.config.mjs`. Nếu còn `eslint.config.js` cũ, đối chiếu các rule rồi bỏ bản trùng.
- Giữ MySQL và các thay đổi độc lập trên production. Đối chiếu `package.json` trước khi xử lý lockfile. Nếu có phụ thuộc riêng trên production, hợp nhất chúng rồi chạy `npm install --package-lock-only --include=optional` từ worktree sạch và kiểm tra diff.
- Nếu `apps/backend/.env` còn trong Git, bỏ theo dõi bằng lệnh dưới đây. Giữ `.env.example` làm mẫu.

```powershell
git rm --cached --ignore-unmatch -- apps/backend/.env
git diff --name-only --diff-filter=U
git diff --cached --check
git diff --cached --stat
npm ci --include=optional
npm run check
```

Khi danh sách conflict trống và mọi kiểm tra đều đạt, tạo commit trên nhánh phát hành.

```powershell
git commit -m "chore: integrate development for the MySQL release"
git push -u origin release/tm-base
```

Mở PR `release/tm-base` vào `production`. Nếu bước xử lý conflict tạo khác biệt cần đưa về development, tạo PR đồng bộ `production` vào `development` trước khi tách nhánh tính năng mới. Sau khi PR đã kết thúc, quay về thư mục dự án ban đầu. Chỉ dọn worktree khi đã lưu mọi cấu hình cần giữ bên ngoài nó.

## 5. Kiểm tra khi phát hành

- Cấu hình biến môi trường của backend tại nơi chạy ứng dụng. Dùng đúng MySQL hiện tại. Bản chỉnh cấu trúc không yêu cầu chạy lại SQL.
- Đảm bảo frontend chuyển `/api` đến Express. Proxy của Vite chỉ dùng khi phát triển. Máy chủ web cần trả `index.html` khi mở trực tiếp đường dẫn frontend như `/schedule`.
- `GET /api/health` trả 200. `GET /api/tickets` và `GET /api/schedule` khi thiếu phiên trả 401. Nếu có phiên hợp lệ, kiểm tra lịch, phân quyền và deadline trên dữ liệu thử.
- Nếu phát hiện lỗi sau release, tạo PR revert cho lần phát hành đó và đồng bộ bản sửa về development.
