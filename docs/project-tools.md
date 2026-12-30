# Project tools

## Cập nhật

Giữ nguyên MySQL volume hiện tại. Chạy `docker compose up -d --build --wait` từ thư mục gốc. Service migrate áp dụng `06-project-tools.sql` (chỉ bổ sung bảng; có thể chạy lại). Không chạy `docker compose down -v` với dữ liệu đang sử dụng.

Nếu chạy Node.js/MySQL trực tiếp, sau các migration cũ chạy `npm run db:project-tools`.

## Attachments

- Mở một ticket, chọn Add file trong phần Attachments. Hỗ trợ PDF, PNG, JPEG, WebP, TXT, CSV, DOCX, XLSX, PPTX.
- Giới hạn 5 MiB/file, 10 file và 25 MiB tổng/ticket. File được lưu vào MySQL cùng metadata, nên backup cơ sở dữ liệu cũng phải chứa các BLOB. Không tạo thư mục upload public.
- Tài khoản có quyền xem ticket có thể tải file; chỉ người có quyền chỉnh sửa đầy đủ ticket được thêm/xóa. File tải xuống dưới dạng attachment, không nhúng trực tiếp vào trang.
- Kiểm tra phần mở rộng, kích thước và chữ ký cơ bản không thay thế việc quét malware. Dữ liệu không đáng tin cậy cần được quét trước khi mở. Soft-delete ticket ẩn file; xóa file trực tiếp là vĩnh viễn. Cần chính sách backup, lưu trữ và malware scanning khi triển khai công khai.

## Custom Fields

- Sidebar Custom Fields: chọn Space, Owner/Admin tạo tối đa 30 field. Kiểu hỗ trợ: Text, Number, Date, Dropdown và Checkbox. Mỗi ticket hiển thị field của Space tương ứng; giá trị lưu độc lập trong MySQL.
- Trên Ticket Detail, người có quyền chỉnh sửa đầy đủ có thể lưu hoặc Clear value. Giá trị 0/false khác với chưa nhập.
- Có thể đổi tên field và thêm lựa chọn dropdown. Kiểu field và lựa chọn đã tồn tại không được đổi/xóa riêng lẻ để tránh làm mất giá trị. Xóa cả field sẽ xóa toàn bộ giá trị liên quan; UI yêu cầu xác nhận.
- Custom Fields chưa được đưa vào bộ lọc, template hay cột Kanban.

## Timeline

- Vào Timeline ở sidebar hoặc menu của Space; lựa chọn tất cả Space hoặc một Space.
- Dữ liệu lấy từ ngày bắt đầu/due date của ticket hiện có; một ngày hiển thị milestone. Ticket chưa có ngày nằm trong Unscheduled, có thể dùng Schedule để đặt cả hai ngày.
- Đổi độ rộng 2/5/12 tuần, chuyển khoảng thời gian, tìm kiếm title, lọc status và assignee. Thanh màu thể hiện status. Đường dependency chỉ hiển thị nếu hai ticket đều được phép xem, nằm cùng trang và hai điểm nối nằm trong vùng đang xem.
- Không kéo thả hay tính critical path tự động. Dùng Edit dates để cập nhật lịch theo quyền chỉnh sửa ticket. Thay đổi áp dụng chung cho Schedule, Tasks và Ticket Detail.

## Kiểm thử

`npm run test:project-tools` chạy integration test với database local dùng để kiểm thử (không chạy production).

```sh
docker compose run --rm --build demo node --test scripts/TestProjectTools.mjs
```
