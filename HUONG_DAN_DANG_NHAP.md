# Hướng dẫn đăng nhập & tài khoản quản trị — BỐI SAFFRON Order Hub

## 1. Tài khoản mặc định `admin` và mật khẩu tự sinh

- Hệ thống tự khởi tạo tài khoản quản trị mặc định:
  - **Tên đăng nhập:** `admin`
  - **Mật khẩu:** **tự sinh ngẫu nhiên** dạng `XXXX-XXXX-XXXX` (12 ký tự, bỏ các ký tự dễ nhầm như `0/O`, `1/l/I`).
- Mật khẩu **không lưu dạng văn bản thuần** trong DB: chỉ lưu chuỗi băm `scrypt` kèm salt ngẫu nhiên (so sánh constant-time).
- Mật khẩu tự sinh được hiển thị trong **khung màu vàng** ngay trên trang đăng nhập `/login` (có nút **Sao chép** và **Điền vào ô mật khẩu**). Khung này **chỉ hiển thị cho đến khi bạn đổi mật khẩu lần đầu**; sau đó mật khẩu tạm bị xóa khỏi hệ thống.

> Khi chưa đăng nhập, mọi trang đều chuyển hướng về `/login` và mọi API nghiệp vụ đều trả `401`.

## 2. Quy trình sử dụng lần đầu

1. Mở ứng dụng (`http://localhost:3000`) → tự chuyển tới `/login`.
2. Sao chép **mật khẩu tự sinh** trong khung vàng → bấm **Điền vào ô mật khẩu** (hoặc tự dán) → **Đăng nhập**.
3. Vào trang quản trị, hệ thống **bắt buộc hiện hộp thoại “Đổi mật khẩu lần đầu”** (không thể bỏ qua):
   - Nhập mật khẩu tự sinh vừa dùng ở ô *Mật khẩu hiện tại*.
   - Nhập mật khẩu mới (tối thiểu **8 ký tự**, có **chữ cái** và **chữ số**, **không dấu cách**, khác mật khẩu cũ và tên đăng nhập).
   - Nhập lại mật khẩu mới để xác nhận → **Cập nhật mật khẩu**.
4. Sau khi đổi thành công:
   - Mật khẩu tự sinh bị vô hiệu hóa, khung mật khẩu tạm trên `/login` biến mất.
   - Mọi phiên đăng nhập ở thiết bị/trình duyệt khác bị đăng xuất; phiên hiện tại được giữ lại.
   - Các lần đăng nhập sau dùng **mật khẩu mới** của bạn.

## 3. Đổi mật khẩu về sau

- Ở góc phải header trang quản trị: bấm **Đổi mật khẩu** (biểu tượng chìa khóa) → nhập mật khẩu hiện tại + mật khẩu mới → **Cập nhật mật khẩu**.
- Bấm **Đăng xuất** để kết thúc phiên và quay lại trang đăng nhập.

## 4. Quên mật khẩu / muốn cấp lại mật khẩu tự sinh

Chạy lệnh sau tại thư mục dự án:

```bash
npm run auth:reset-admin
```

Script sẽ:
- Sinh **mật khẩu tự sinh mới** cho `admin` (in ra terminal và lưu tạm để hiện trên `/login`).
- Bật lại cờ **bắt buộc đổi mật khẩu** ở lần đăng nhập kế tiếp.
- **Thu hồi toàn bộ phiên đăng nhập cũ** (mọi thiết bị phải đăng nhập lại).

## 5. Cơ chế bảo mật

| Hạng mục | Cách hoạt động |
|---|---|
| Mã hóa mật khẩu | `scrypt` (Node.js crypto) + salt ngẫu nhiên 16 byte; không thể dịch ngược |
| Phiên đăng nhập | Token ngẫu nhiên 256-bit lưu trong cookie `bs_session` (`HttpOnly`, `SameSite=Lax`, hết hạn sau **7 ngày**) |
| Lưu phiên trong DB | Bảng `Session` chỉ lưu **SHA-256 của token** (không lưu token gốc), có `expiresAt`, `revokedAt`, IP, User-Agent |
| Đăng xuất | Thu hồi phiên trong DB + xóa cookie |
| Đổi mật khẩu | Xác thực mật khẩu hiện tại, kiểm tra độ mạnh, thu hồi các phiên khác, xóa mật khẩu tạm |
| Giới hạn dò mật khẩu | Tối đa **10 lần sai / 10 phút** cho mỗi cặp IP + tên đăng nhập → trả `429` |
| Lớp bảo vệ | `src/middleware.ts` chặn nhanh theo cookie + kiểm tra phiên thật ở `page.tsx` và `requireApiUser()` trong từng API route |

### Route công khai (không cần đăng nhập)

- `GET /login`, `POST /api/auth/login`
- `GET/POST /api/webhooks/haravan` (Haravan gọi trực tiếp, xác thực bằng verify_token / chữ ký HMAC-SHA256)
- `GET /api/webhooks/haravan` trả thông tin nhận diện dịch vụ

### Route được bảo vệ (cần phiên hợp lệ)

- Trang `/`
- `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/change-password`
- Toàn bộ `/api/orders*`, `/api/users*`, `/api/settings`, `/api/sync/*`, `/api/haravan/sync`, `/api/website`
- Riêng `/api/users*`, `/api/settings` (trừ `/api/settings/unlock`), `/api/sync/logs`, `/api/haravan/sync`, `/api/website` và `/api/sync/sheets` (trừ `sync_one`) chỉ dành cho **ADMIN**; các API cấu hình còn cần **mở khóa bằng mật khẩu cấu hình** (mục 6)

## 6. Mật khẩu bảo vệ 3 chức năng cấu hình (Website, Haravan & Google Sheet)

- Ba chức năng **Liên kết Website**, **Liên kết Haravan** và **Cài đặt Google Sheet** được bảo vệ thêm bằng một lớp mật khẩu riêng:
  - **Mật khẩu mặc định:** `Master@2027`
  - Có thể đổi bằng biến môi trường `CONFIG_GATE_PASSWORD` trong `.env` (sau khi sửa, khởi động lại / để Next.js nạp lại `.env`).
- **Cách hoạt động:**
  1. Bấm **Liên kết Website**, **Liên kết Haravan** hoặc **Cài đặt Google Sheet** ở header → hiện hộp thoại **“Xác thực mở …”** yêu cầu nhập mật khẩu (có nút con mắt ẩn/hiện, `Esc` hoặc **Hủy** để đóng, `Enter` để mở khóa).
  2. Nhập đúng mật khẩu → server cấp cookie `bs_config_gate` (`HttpOnly`, `SameSite=Lax`, hết hạn **30 phút**, ký HMAC-SHA256, không chứa mật khẩu gốc) rồi mới mở modal cấu hình tương ứng.
  3. **Đóng modal** (hoặc **Đăng xuất**) → server thu hồi phiên mở khóa ngay và xóa cookie; lần mở sau phải nhập mật khẩu lại.
  4. Sai mật khẩu → báo lỗi “Mật khẩu bảo vệ cấu hình không đúng. Vui lòng thử lại…”, không cấp cookie, không mở modal. Khoảng trắng thừa ở đầu/cuối khi dán mật khẩu được tự bỏ qua.
  - **Lưu ý:** Đây là mật khẩu bảo vệ cấu hình (mặc định `Master@2027`, phân biệt chữ hoa/thường), **không phải** mật khẩu đăng nhập app và **không phải** mật khẩu quản trị website boisaffron.vn.
- **Chặn ở phía server** (không chỉ ẩn giao diện): khi chưa mở khóa, các API sau trả `403` kèm mã `CONFIG_GATE_LOCKED`:
  - `GET/POST /api/settings`
  - `GET /api/sync/logs`
  - `POST /api/haravan/sync`
  - `GET/POST /api/website`
  - `POST /api/sync/sheets` (trừ `action: "sync_one"` là nút đồng bộ nhanh 1 đơn ngay trên bảng đơn hàng)
- Mở khóa qua `POST /api/settings/unlock` (`{ "password": "..." }`), kiểm tra trạng thái `GET /api/settings/unlock`, khóa lại `DELETE /api/settings/unlock`.
- Lưu ý: đây là lớp bảo vệ **bổ sung** sau khi đã đăng nhập tài khoản quản trị.

## 7. Tài khoản nhân viên & phân quyền tạo đơn hàng

- Chỉ **ADMIN** thấy nút **Quản lý tài khoản** ở header và gọi được `/api/users*`.
- Trong hộp thoại **Quản lý tài khoản nhân viên**, admin có thể:
  - Tạo tài khoản nhân viên (`role = STAFF`) với tên đăng nhập, tên hiển thị, mật khẩu ban đầu (hoặc để trống để hệ thống tự sinh dạng `XXXX-XXXX-XXXX`) và bật/tắt **Cho phép tạo đơn hàng**.
  - Bật/tắt quyền tạo đơn hàng của từng nhân viên bất cứ lúc nào (có hiệu lực ngay ở phía server).
  - **Cấp lại MK**: sinh mật khẩu tạm mới, bật lại cờ bắt buộc đổi mật khẩu và thu hồi mọi phiên đăng nhập cũ của nhân viên đó.
- Nhân viên được cấp quyền tạo đơn hàng sẽ thấy nút **Tạo đơn mới**; khi tạo đơn, hệ thống ghi nhận người tạo (`createdById`, `createdByUsername`, `createdByName`).
- Nhân viên (mọi vai trò không phải ADMIN) **chỉ thấy và quản lý được các đơn hàng do chính mình tạo**: danh sách, tìm kiếm, cập nhật, xóa, xem/tải lên/xóa file logo PDF và đồng bộ nhanh 1 đơn. Mọi API đều kiểm tra quyền sở hữu ở server, không chỉ ẩn giao diện.
- Đơn hàng cũ chưa có người tạo (hoặc đơn do hệ thống đồng bộ từ Website/Haravan) chỉ ADMIN nhìn thấy.
- Nhân viên bị thu hồi quyền tạo đơn vẫn xem/quản lý được các đơn mình đã tạo trước đó nhưng không tạo thêm đơn mới được.
- Tài khoản nhân viên mới luôn bị bắt đổi mật khẩu ở lần đăng nhập đầu tiên (áp dụng cả khi admin tự nhập mật khẩu ban đầu).

## 8. Cấu trúc mã nguồn chính

| File | Vai trò |
|---|---|
| `src/lib/password.ts` | Băm/kiểm tra mật khẩu (`scrypt`), sinh mật khẩu mạnh, kiểm tra độ mạnh, sinh/băm token phiên |
| `src/lib/auth.ts` | Tạo `admin` mặc định + mật khẩu tự sinh, quản lý `Session`, đọc phiên từ cookie, đổi mật khẩu, cookie helpers |
| `src/middleware.ts` | Chặn nhanh request chưa có cookie phiên (chuyển trang / trả 401 JSON) |
| `src/app/login/page.tsx` | Trang đăng nhập (server component) — tự khởi tạo admin, truyền mật khẩu tạm |
| `src/components/LoginForm.tsx` | Giao diện đăng nhập theo thương hiệu BỐI SAFFRON |
| `src/components/ChangePasswordModal.tsx` | Hộp thoại đổi mật khẩu (bắt buộc lần đầu & tự nguyện về sau) |
| `src/app/api/auth/login/route.ts` | `POST` đăng nhập (kiểm tra mật khẩu, rate limit, tạo phiên, đặt cookie) |
| `src/app/api/auth/logout/route.ts` | `POST` đăng xuất |
| `src/app/api/auth/me/route.ts` | `GET` thông tin tài khoản đang đăng nhập |
| `src/app/api/auth/change-password/route.ts` | `POST` đổi mật khẩu |
| `src/lib/config-gate.ts` | Kiểm tra mật khẩu cấu hình, ký/kiểm tra token, cấp/thu hồi phiên mở khóa 3 chức năng Website, Haravan & Google Sheet |
| `src/components/ConfigGateModal.tsx` | Hộp thoại nhập mật khẩu trước khi mở Liên kết Website / Liên kết Haravan / Cài đặt Google Sheet |
| `src/components/UserManagementModal.tsx` | Hộp thoại quản lý tài khoản nhân viên: tạo tài khoản, cấp/thu hồi quyền tạo đơn, cấp lại mật khẩu tạm |
| `src/app/api/users/route.ts`, `src/app/api/users/[id]/route.ts` | API danh sách/tạo/cập nhật tài khoản nhân viên (chỉ ADMIN) |
| `src/app/api/settings/unlock/route.ts` | `POST` mở khóa, `GET` kiểm tra trạng thái, `DELETE` khóa lại |
| `src/lib/website-orders.ts` | Kết nối website `boisaffron.vn/@admin` (đăng nhập, đọc danh sách/chi tiết đơn, ánh xạ, đồng bộ định kỳ) — xem `HUONG_DAN_LIEN_KET_WEBSITE.md` |
| `src/app/api/website/route.ts` | `GET` trạng thái cấu hình; `POST` lưu cấu hình / kiểm tra kết nối / đồng bộ ngay (đều yêu cầu đăng nhập + mở khóa cấu hình) |
| `src/components/WebsiteConnectModal.tsx` | Giao diện “Liên kết Website boisaffron.vn” |
| `src/instrumentation.ts` | Khởi động bộ hẹn giờ đồng bộ website chạy nền khi server khởi động |
| `scripts/reset-admin.ts` | Lệnh `npm run auth:reset-admin` cấp lại mật khẩu tự sinh |
| `prisma/schema.prisma` | Model `User`, `Session` |

## 9. Kiểm tra nhanh (dành cho quản trị)

```bash
# 1. Chưa đăng nhập: API phải trả 401
curl -i http://localhost:3000/api/orders

# 2. Trang chủ phải chuyển hướng về /login (307)
curl -i http://localhost:3000/

# 2b. Gọi API cấu hình website khi chưa đăng nhập → 401; sau khi đăng nhập nhưng chưa nhập mật khẩu cấu hình → 403 CONFIG_GATE_LOCKED
curl -i http://localhost:3000/api/website

# 3. Xem mật khẩu tự sinh đang hiển thị trên trang đăng nhập
#    (mở trình duyệt http://localhost:3000/login → khung vàng "mật khẩu tự sinh")
```

> **Lưu ý triển khai:** khi chạy production qua HTTPS, cookie phiên tự bật cờ `Secure`. Nếu chạy sau nhiều tiến trình (load balancer), rate limit đăng nhập nên chuyển sang Redis; còn phiên đăng nhập đã lưu trong DB nên hoạt động đúng trên nhiều tiến trình.
