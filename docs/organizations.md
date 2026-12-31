# Organizations và phân quyền theo Space

NhipFlow hiện hỗ trợ nhiều Organization trong cùng một tài khoản, với cơ sở dữ liệu dùng chung. Đây là lớp tổ chức và kiểm soát truy cập theo hàng dữ liệu, không phải database riêng cho mỗi khách hàng.

## Cập nhật

Sao lưu MySQL production trước khi phát hành. Giải nén patch vào repo root trên feature branch từ development.

```powershell
docker compose up -d --build --wait --wait-timeout 240
docker compose logs migrate --tail 80
docker compose run --rm --build demo node --test scripts/TestOrganizations.mjs
docker compose run --rm demo node --test scripts/TestIntegrations.mjs
```

Compose và Railway tự chạy SetupOrganizations sau migration integrations; readiness kiểm tra marker organizations_v1 và hai hàm đọc mới. Migration additive, idempotent; không di chuyển, reset hoặc xóa dữ liệu cũ. Đối với MySQL local không dùng Docker, chạy `node --env-file-if-exists=apps/backend/.env scripts/SetupOrganizations.mjs` sau các migration cũ. Tài khoản migration cần quyền CREATE ROUTINE và cấu hình log_bin_trust_function_creators phù hợp như schema hiện tại.

Không dùng Docker Compose down --volumes. Sau khi bắt đầu dùng managed Spaces, không rollback về code cũ không hiểu Organization: restore/recovery phải đi cùng bản code tương thích schema. Nếu cần rollback release, giữ tổ chức chưa sử dụng cho tới khi staging được xác nhận.

## Sử dụng

1. Spaces → New organization → nhập tên, ví dụ Engineering.
2. Chọn Organization trong bộ lọc Spaces. Organization settings hiển thị vai trò và thành viên.
3. Owner/Admin có thể tạo Space mới thuộc Organization. Tại bộ lọc All my Spaces hoặc Independent Spaces, New space vẫn tạo Space độc lập.
4. Add registered member bằng username/email đã đăng ký. Member vào tổ chức nhưng chưa được quyền xem Space. Trong Space Settings, Owner/Admin Space thêm thành viên đã thuộc Organization.
5. Để đưa Space cũ vào tổ chức, Owner của Space đồng thời là Owner/Admin của Organization chọn Adopt an existing independent Space. Thêm mọi thành viên Space vào Organization trước. Thao tác một chiều và không thay đổi ID, tickets, pages, GitHub integration hoặc lịch sử. Người từng có quyền theo creator/assignment/share nhưng không còn là thành viên Space không còn quyền đọc tài nguyên sau adoption.
6. Đổi role hoặc remove thành viên ở Organization settings. Cần gỡ các quyền Space trước khi remove khỏi Organization; không thể remove chủ Space đang thuộc Organization. Điều này cũng áp dụng với Space đã soft-delete để tránh phục hồi cấp quyền bất ngờ.

## Quyền

| Hành động                                    | Org Owner      | Org Admin      | Org Member     |
| -------------------------------------------- | -------------- | -------------- | -------------- |
| Đổi tên Organization                         | Có             | Có             | Không          |
| Thêm Member                                  | Có             | Có             | Không          |
| Chỉ định hoặc thay đổi Admin                 | Có             | Không          | Không          |
| Tạo Space trực thuộc                         | Có             | Có             | Không          |
| Adopt Space do chính mình sở hữu             | Có             | Có             | Không          |
| Xóa Organization khi chưa có Space           | Có             | Không          | Không          |
| Đọc nội dung bất kỳ Space trong Organization | Không mặc định | Không mặc định | Không mặc định |

Organization role không thay thế role ở Space. Để đọc ticket/page trong managed Space phải có membership Organization, membership Space còn hiệu lực, và quyền đọc tài nguyên cũ theo creator/assignment/share. Chủ Organization không mặc định đọc được Space của Admin khác. Việc gỡ quyền Space chặn đọc ngay cả khi người dùng từng tạo tài nguyên. Search, timeline, notification, email, GitHub activity, realtime, analytics đều dùng cùng hàm quyền đọc mới.

Các Spaces độc lập giữ nguyên chính sách quyền trước đây để không làm thay đổi dữ liệu/quy trình cũ. Danh sách toàn bộ công việc, lịch, dashboard vẫn tổng hợp các Space người dùng có quyền, không phải bộ lọc tenant toàn ứng dụng. Bộ lọc Organization hiện nằm trong trang Spaces.

## Phát hành và kiểm thử

- PR feature → development, rồi development → production để CI/CD staging tự deploy.
- Tạo hai Organization bằng tài khoản A và B. Test B không xem danh sách thành viên, Space, ticket/page hoặc kết quả tìm kiếm của A.
- Thử role Organization Member tạo Space (403), thử org Admin cấp Admin (403).
- Thử mời người ngoài Organization trực tiếp vào managed Space (403).
- Thử gỡ Space member đã từng viết ticket/page; URL cũ phải trả 404, search không còn trả title.
- Thử đưa Space độc lập có thành viên chưa nằm trong Organization (409); sau khi mời đủ, adoption thành công và ID/nội dung giữ nguyên.
- Kiểm tra GitHub App, ticket, notification và workflow cũ. Sau đó mới duyệt production.

## Phạm vi hiện tại

Chưa có billing/quota, SSO doanh nghiệp, domain verification, email invitation/acceptance, chuyển chủ sở hữu, chuyển Space giữa hai tổ chức, tự động revoke toàn bộ Space từ Organization, tenant switch toàn app, hoặc audit log riêng toàn Organization. Member được thêm trực tiếp theo cách quản lý Space trước đây; thông tin hồ sơ cơ bản hiển thị cho các thành viên cùng Organization. Không gán nhầm Organization nếu là nhóm riêng tư.

Thứ tự phát triển tiếp theo: custom workflow theo Space → GitHub Issues Sync hai chiều → Sprint Analytics nâng cao → AI Assistant với quyền theo Space → PWA và production hardening.
