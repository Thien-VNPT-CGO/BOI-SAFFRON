# Bối Saffron Order Hub

Web app quản lý đơn hàng Tết tập trung cho thương hiệu **Bối Saffron (boisaffron.vn)** — Next.js 15 + Prisma (SQLite), giao diện tiếng Việt.

## Tính năng chính

- **Dashboard điều hành**: đơn giao hôm nay/ngày mai, cảnh báo quá hạn/chưa cọc, tổng tiền cần thu COD & công nợ, báo cáo doanh thu.
- **2 bảng quản lý tách biệt**: Khách lẻ (`Khach_Le`) & Doanh nghiệp (`Doanh_Nghiep`), bộ lọc đa chiều, cập nhật nhanh trạng thái/giao hàng/ghi chú ngay trên bảng, phân trang, tìm kiếm.
- **Đăng nhập & phân quyền**: cookie phiên HttpOnly, vai trò ADMIN / nhân viên (tương thích SALE / ACCOUNTANT); admin tạo tài khoản nhân viên, cấp/thu hồi quyền tạo đơn hàng và cấp lại mật khẩu tạm; nhân viên chỉ thấy và quản lý các đơn do chính mình tạo; bắt đổi mật khẩu lần đầu.
- **Liên kết Website boisaffron.vn**: tự động đăng nhập trang quản trị `/@admin`, đồng bộ đơn mới & cập nhật trạng thái theo chu kỳ (polling 30–600 giây), ánh xạ trạng thái đơn/thanh toán, lưu log `FROM_WEBSITE`.
- **Liên kết Haravan**: webhook `orders/create|updated|paid|fulfilled` + đồng bộ đơn thủ công.
- **Google Sheets**: tự động đẩy/upsert đơn sang 2 tab `Khach_Le` / `Doanh_Nghiep` (Service Account), cấu hình Sheet ID & khóa ngay trong app.
- **File logo PDF theo từng đơn hàng**: tải lên / thay thế / xóa file logo PDF (tối đa 10 MB) ngay trên bảng đơn hàng hoặc khi tạo đơn mới; file lưu tại `uploads/logos` trên máy chủ và link file tự động đồng bộ vào cột `File Logo (PDF)` trên Google Sheet.
- **Cổng mật khẩu bảo vệ cấu hình**: 3 chức năng Liên kết Website, Liên kết Haravan, Cài đặt Google Sheet (chỉ ADMIN) đều yêu cầu nhập mật khẩu cấu hình (`CONFIG_GATE_PASSWORD`, mặc định `Master@2027`).
- **AI Quick-Parse**: bóc tách text/ảnh chụp đơn Facebook/Zalo & hợp đồng B2B (Gemini API).

## Công nghệ

- Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS v4 + lucide-react
- Prisma ORM 6 + SQLite (`prisma/dev.db`)
- Google Sheets API (`googleapis`), Haravan webhook, Gemini API

## Chạy cục bộ

```bash
npm install
# Tạo file .env (KHÔNG commit) với tối thiểu các dòng sau:
#   DATABASE_URL="file:./dev.db"
#   CONFIG_GATE_PASSWORD="..."      # mật khẩu bảo vệ 3 chức năng cấu hình, nên đổi khác mặc định
npx prisma db push                # tạo CSDL SQLite
npm run db:seed                   # (tùy chọn) dữ liệu mẫu
npm run dev                       # http://localhost:3000
```

> File mẫu đầy đủ `deploy/env.example` nằm ở nhánh `vps` (cùng bộ file triển khai VPS).

Tạo/đặt lại mật khẩu admin: `npm run auth:reset-admin` (mật khẩu mới hiển thị trên terminal và trang `/login` cho tới khi đổi).
Quản trị viên tạo tài khoản nhân viên và cấp quyền tạo đơn hàng ngay trong ứng dụng tại nút **Quản lý tài khoản** ở header.

## Biến môi trường & dữ liệu nhạy cảm

- `.env`, `prisma/dev.db`, backup CSDL, log, file tạm, thư mục `uploads/` (file logo PDF người dùng tải lên) đều **đã nằm trong `.gitignore`** và không bao giờ được push lên GitHub.
- Cấu hình Google Sheets, Haravan, Website và tài khoản người dùng nằm trong `prisma/dev.db` — hãy bảo vệ file này và sao lưu định kỳ. File logo PDF lưu tại `uploads/logos/` (đổi bằng `LOGO_UPLOAD_DIR`) cũng cần được sao lưu.
- Biến môi trường tùy chọn `APP_PUBLIC_URL` (mặc định `https://boi-saffron.duckdns.org`) dùng để tạo link tuyệt đối của file logo PDF ghi vào Google Sheet.

## Tài liệu

- [Hướng dẫn đăng nhập & mật khẩu bảo vệ cấu hình](HUONG_DAN_DANG_NHAP.md)
- [Hướng dẫn liên kết Website boisaffron.vn](HUONG_DAN_LIEN_KET_WEBSITE.md)
- [Hướng dẫn Google Sheets](HUONG_DAN_GOOGLE_SHEET.md)
- [Hướng dẫn báo cáo doanh thu](HUONG_DAN_BAO_CAO_DOANH_THU.md)
## Triển khai VPS

Mã nguồn chạy production trên VPS nằm ở nhánh **`vps`** (kèm thư mục `deploy/`: systemd, nginx, script cập nhật, hướng dẫn triển khai). Bản thân repo chỉ chứa mã nguồn — `.env` và `prisma/dev.db` (dữ liệu thật) được copy riêng lên VPS qua SSH, không lưu trên GitHub.
