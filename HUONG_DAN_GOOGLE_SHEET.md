# HƯỚNG DẪN KẾT NỐI GOOGLE SHEETS — BỐI SAFFRON

> **Mục tiêu:** Sau khi làm theo hướng dẫn này, hệ thống sẽ **tự động tạo 2 tab** trong Google Sheet của bạn:
> - **`Khach_Le`** — Sổ đơn hàng **Khách lẻ (Cá nhân)**
> - **`Doanh_Nghiep`** — Sổ đơn hàng **Doanh nghiệp (B2B)**
>
> Hệ thống tự tạo toàn bộ **tiêu đề cột**, **banner thương hiệu**, **thẻ chỉ số KPI**, **định dạng màu sắc** và **tự cập nhật dữ liệu realtime** mỗi khi có đơn mới / đơn thay đổi / đơn bị xóa.

**Thông tin in trên mỗi tab:**
- **Thương hiệu:** BỐI SAFFRON
- **Công ty:** CÔNG TY TNHH UNIQUE&NICHE GROUP
- **Trụ sở:** Số 10 Đường Thai Mai, P. Cầu Kiệu, TP. Hồ Chí Minh
- **Dòng trạng thái:** Dữ liệu cập nhật tự động realtime từ BỐI SAFFRON Order Hub

---

## 1. SƠ ĐỒ HOẠT ĐỘNG

```
[Web App Quản Lý Đơn Hàng]  [Haravan Webhook / Kéo đơn]  [Sửa nhanh trên bảng]
              \                        |                        /
               \                       v                       /
                +------->  SQLite (Prisma) – nguồn dữ liệu chuẩn
                                   |
                                   | syncOrderToGoogleSheet() – upsert theo "Mã đơn"
                                   v
                 Google Sheets API v4 (Service Account)
                    /                               \
           Tab "Khach_Le"                     Tab "Doanh_Nghiep"
        (Khách lẻ / Cá nhân)                  (Doanh nghiệp B2B)
```

- **Một chiều realtime:** App / Haravan → Google Sheet (đúng với yêu cầu đồng bộ thời gian thực).
- **Upsert theo Mã đơn:** đơn đã có trên Sheet thì **cập nhật đúng dòng cũ**; đơn mới thì **thêm xuống dòng trống tiếp theo** → không bao giờ bị trùng đơn.
- **Đổi phân loại Cá nhân ↔ Doanh nghiệp:** đơn tự được chuyển sang tab mới và dòng cũ ở tab kia tự động bị xóa.
- **Xóa đơn trong app:** dòng tương ứng trên Sheet cũng tự được xóa.

---

## 2. PHẦN A — TẠO SERVICE ACCOUNT & BẬT GOOGLE SHEETS API

> Chỉ làm **1 lần**. Không cần thẻ thanh toán / billing.

### Bước A1. Tạo project trên Google Cloud Console
1. Truy cập <https://console.cloud.google.com/> và đăng nhập bằng tài khoản Google của bạn.
2. Ở góc trên bên trái, bấm vào ô chọn project → **New Project** (Tạo dự án mới).
3. Đặt tên, ví dụ: `BoiSaffron Sheet Sync` → bấm **Create**.

### Bước A2. Bật Google Sheets API
1. Trong project vừa tạo, vào menu **APIs & Services → Library** (Thư viện API).
2. Gõ tìm **Google Sheets API** → bấm vào kết quả → bấm **Enable** (Bật).
3. Đợi vài giây để trạng thái chuyển sang *Enabled*.

### Bước A3. Tạo Service Account
1. Vào **APIs & Services → Credentials** (hoặc **IAM & Admin → Service Accounts**).
2. Bấm **+ Create credentials → Service account** (hoặc **Create service account**).
3. Điền:
   - **Service account name:** `boisaffron-sheet-sync`
   - **Service account ID:** hệ thống tự sinh (ví dụ `boisaffron-sheet-sync@ten-project.iam.gserviceaccount.com`)
4. Bấm **Create and continue** → phần *Grant this service account access to project* **bỏ qua** (không cần gán role) → bấm **Done**.

### Bước A4. Tải file khóa JSON
1. Trong danh sách Service Accounts, bấm vào tài khoản `boisaffron-sheet-sync@...`.
2. Chọn tab **Keys** → **Add key → Create new key**.
3. Chọn **JSON** → bấm **Create**.
4. Trình duyệt tải về 1 file dạng `ten-project-xxxxxxxxxxxx.json`. **Giữ bí mật file này.**
5. Mở file bằng Notepad, bạn sẽ thấy dạng:

```json
{
  "type": "service_account",
  "project_id": "boisaffron-sheet-sync",
  "private_key_id": "...",
  "private_key": "-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----\n",
  "client_email": "boisaffron-sheet-sync@boisaffron-sheet-sync.iam.gserviceaccount.com",
  ...
}
```

Ghi nhớ 2 thông tin:
- **`client_email`** — địa chỉ email của Service Account (dùng để chia sẻ Google Sheet).
- **Toàn bộ nội dung file JSON** — dùng để dán vào app (app tự tách `private_key` và `client_email`).

---

## 3. PHẦN B — TẠO FILE GOOGLE SHEET & CHIA SẺ QUYỀN

### Bước B1. Tạo file Google Sheet
1. Mở <https://sheets.new> để tạo bảng tính mới (hoặc dùng file có sẵn đang trống).
2. Đặt tên gợi ý: `BỐI SAFFRON — SỔ ĐƠN HÀNG TẾT`.
3. **Không cần tự tạo tab.** Hệ thống sẽ tự tạo 2 tab `Khach_Le` và `Doanh_Nghiep`, rồi tự xóa tab mặc định `Sheet1` / `Trang tính1` nếu tab đó đang trống.
   - ⚠️ Nếu bạn đã tự tạo tab tên `Khach_Le` hoặc `Doanh_Nghiep` **có chứa dữ liệu tự nhập**, hệ thống sẽ báo lỗi an toàn và không ghi đè. Khi đó hãy dùng file Google Sheet mới hoặc đổi tên tab khác trong phần Cài đặt.

### Bước B2. Chia sẻ quyền **Editor** cho Service Account
1. Trong Google Sheet, bấm nút **Share** (Chia sẻ) ở góc trên bên phải.
2. Dán **`client_email`** của Service Account (ví dụ `boisaffron-sheet-sync@boisaffron-sheet-sync.iam.gserviceaccount.com`).
3. Chọn quyền **Editor** (Người chỉnh sửa).
4. Bấm **Send / Share** (có thể bỏ chọn gửi thông báo email).

> ❗ **Bắt buộc:** Không chia sẻ quyền này thì Google sẽ trả lỗi `403 The caller does not have permission`.

### Bước B3. Lấy link Google Sheet
- Copy đường dẫn trên trình duyệt, dạng:
  `https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz1234567890/edit#gid=0`
- Có thể dán **nguyên link** hoặc chỉ **chuỗi ID** giữa `/d/` và `/edit` — app đều tự nhận diện.

---

## 4. PHẦN C — NHẬP CẤU HÌNH VÀO WEB APP

1. Mở Web App (đang chạy local: <http://localhost:3000>).
2. Bấm nút **Cài đặt Google Sheet** trên thanh đầu trang.
3. Nhập các trường:

| Trường | Giá trị cần nhập |
|---|---|
| **Link Google Sheet hoặc Sheet ID** | Dán link Sheet ở Bước B3 |
| **Service Account Email** | Có thể để trống nếu dán nguyên file JSON ở ô dưới (hệ thống tự điền), hoặc điền `client_email` |
| **Private Key (hoặc dán nguyên nội dung file JSON key)** | Dán **toàn bộ** nội dung file JSON vừa tải (từ dấu `{` đến dấu `}`), hoặc chỉ dán chuỗi `-----BEGIN PRIVATE KEY-----...` |
| **Tên Tab Khách lẻ** | Mặc định `Khach_Le` (có thể đổi, tối đa 90 ký tự, không chứa `: \ / ? * [ ]`) |
| **Tên Tab Doanh nghiệp** | Mặc định `Doanh_Nghiep` |

4. Bấm **Lưu cấu hình**.
   - Nếu ô Private Key đang có dấu ✓ "Đã lưu Private Key", lần sau chỉ cần để trống ô này nếu không đổi khóa.
   - Có thể kiểm tra nhanh cấu hình đã lưu qua API: `GET http://localhost:3000/api/settings` → `"configured": true`.
5. Bấm **Test kết nối & Tạo 2 Tab**.
   - Nút này **tạo mới hoặc dựng lại toàn bộ giao diện chuẩn** cho cả 2 tab: banner, dòng công ty/địa chỉ, thẻ KPI, tiêu đề cột, màu sắc, định dạng ngày `dd/mm/yyyy`, tiền `#,##0`, banding, tô màu trạng thái, bộ lọc. Nếu trước đó tab bị lỗi định dạng (ví dụ ngày hiện số `46383`, tiền không có dấu phân cách), chỉ cần bấm nút này để sửa lại.
   - Thành công sẽ hiện thông báo dạng:
     `Kết nối thành công tới "<tên file Sheet>"! 2 tab sẵn sàng: Khach_Le & Doanh_Nghiep — đã kiểm tra & dựng lại giao diện chuẩn cho 2 tab.`
   - Mở Google Sheet lên kiểm tra: 2 tab đã có banner, KPI, tiêu đề cột và màu sắc.
6. Bấm **Đồng bộ tất cả đơn** để đẩy toàn bộ đơn hiện có trong app lên Sheet.
   - Thao tác này cũng dựng lại giao diện chuẩn cho 2 tab trước khi ghi dữ liệu.
   - Sau này nếu có đơn bị lỗi/chờ đồng bộ, bấm **Đẩy đơn còn thiếu** để chỉ đẩy các đơn chưa `SYNCED`.

> 💡 **Mẹo:** Bạn có thể không cần bấm "Test kết nối" trước — chỉ cần lưu cấu hình rồi thêm/sửa đơn, lần đồng bộ đầu tiên hệ thống cũng tự tạo 2 tab. Tuy nhiên nên bấm Test để xác nhận quyền truy cập ngay.

---

## 5. KẾT QUẢ HỆ THỐNG TỰ ĐỘNG TẠO TRÊN MỖI TAB

### 5.1. Bố cục 5 dòng đầu (được đóng băng khi cuộn)

| Dòng | Nội dung | Định dạng |
|---|---|---|
| **1** | `BỐI SAFFRON • SỔ ĐƠN HÀNG TẾT — KHÁCH LẺ (CÁ NHÂN)` (hoặc `... DOANH NGHIỆP (B2B)`) | Nền đỏ rượu vang `#7A1F2B`, chữ trắng đậm 16px, gộp toàn bộ cột |
| **2** | `CÔNG TY TNHH UNIQUE&NICHE GROUP • Trụ sở: Số 10 Đường Thai Mai, P. Cầu Kiệu, TP. Hồ Chí Minh • Thương hiệu: BỐI SAFFRON • Dữ liệu cập nhật tự động realtime từ BỐI SAFFRON Order Hub` | Nền vàng kem, chữ đỏ đô, gộp toàn bộ cột |
| **3** | Nhãn các thẻ KPI | Nền vàng đậm, chữ đỏ đô in hoa |
| **4** | Công thức KPI tự tính | Chữ số lớn đỏ, định dạng `#,##0` |
| **5** | Dòng tiêu đề cột | Nền đỏ rượu vang, chữ trắng đậm, canh giữa, viền vàng, bật lọc |
| **6+** | Dữ liệu đơn hàng | Nền trắng – kem xen kẽ (banding), tự xuống dòng, định dạng ngày `dd/mm/yyyy` |

- **Đóng băng:** 5 dòng đầu (banner + KPI + tiêu đề cột); cột Mã đơn không đóng băng để banner và thẻ KPI gộp ô được xuyên suốt toàn bảng (Google Sheets không cho gộp ô giữa cột đóng băng và cột không đóng băng).
- **Tông màu thương hiệu:** đỏ rượu vang `#7A1F2B` – vàng saffron `#C9A227` – kem `#FFFDF8`.
- **Tự tô màu trạng thái:**
  - *Trạng thái thanh toán:* Chưa thanh toán (đỏ nhạt), Đã cọc (vàng), Đã TT toàn bộ (xanh lá), Thu COD (xanh dương), Công nợ B2B (tím).
  - *Trạng thái đơn hàng:* Mới tiếp nhận (xám), Đã xác nhận (cyan), Đang đóng gói (tím), Đang giao hàng (xanh dương), Đã giao hàng (xanh lá), Đã hủy (đỏ).
  - *Ngày giao hàng:* **tô đỏ + in đậm** nếu ngày giao đã qua (`< TODAY()`) mà đơn chưa *Đã giao hàng* / *Đã hủy*.

### 5.2. Thẻ KPI tự động (dòng 3–4)

**Tab `Khach_Le` (17 cột A→Q, 4 thẻ KPI):**

| Thẻ | Ô hiển thị | Công thức |
|---|---|---|
| TỔNG SỐ ĐƠN | A3:A4 (gộp A–D) | `=COUNTA($A$6:$A)` |
| TỔNG GIÁ TRỊ ĐƠN (VNĐ) | E3:E4 (gộp E–H) | `=SUM(L6:L)` |
| ĐÃ THU / ĐÃ CỌC (VNĐ) | I3:I4 (gộp I–L) | `=SUM(M6:M)` |
| CÒN PHẢI THU (VNĐ) | M3:M4 (gộp M–P) | `=SUM(N6:N)` |

**Tab `Doanh_Nghiep` (21 cột A→U, 5 thẻ KPI):**

| Thẻ | Ô hiển thị | Công thức |
|---|---|---|
| TỔNG SỐ ĐƠN | A3:A4 (gộp A–D) | `=COUNTA($A$6:$A)` |
| TỔNG GIÁ TRỊ HỢP ĐỒNG (VNĐ) | E3:E4 (gộp E–H) | `=SUM(Q6:Q)` |
| ĐÃ THU / ĐÃ CỌC (VNĐ) | I3:I4 (gộp I–L) | `=SUM(R6:R)` |
| CÒN PHẢI THU (VNĐ) | M3:M4 (gộp M–P) | `=SUM(S6:S)` |
| ĐƠN CHƯA GIAO | Q3:Q4 (gộp Q–T) | `=SUMPRODUCT(($H$6:$H<>"Đã giao hàng")*($H$6:$H<>"Đã hủy")*($A$6:$A<>""))` |

> Các công thức được viết **không dùng dấu phẩy phân cách đối số** để hoạt động đúng trên mọi locale Google Sheets (kể cả locale dùng dấu `;`). Khi bạn thêm/sửa/xóa dòng dữ liệu, KPI tự cập nhật ngay.

### 5.3. Danh sách cột — Tab `Khach_Le` (Cá nhân)

| Cột | Tiêu đề | Kiểu dữ liệu |
|---|---|---|
| A | Mã đơn | Text (khóa upsert) |
| B | Ngày tạo | Date `dd/mm/yyyy` |
| C | Nguồn đơn | Web boisaffron.vn / Sale Haravan / Facebook (Zalo Bill) / Khác |
| D | Sale phụ trách | Text |
| E | Ngày giao hàng | Date `dd/mm/yyyy` |
| F | Trạng thái thanh toán | Màu theo trạng thái |
| G | Trạng thái đơn hàng | Màu theo trạng thái |
| H | Tên khách hàng | Text |
| I | SĐT | Text (giữ số 0 đầu) |
| J | Địa chỉ giao | Text |
| K | Sản phẩm & Số lượng | Text |
| L | Tổng tiền (VNĐ) | Số `#,##0` |
| M | Đã cọc / Đã thu (VNĐ) | Số `#,##0` |
| N | Còn phải thu (VNĐ) | Số `#,##0` |
| O | Lưu ý giao hàng | Text |
| P | Ghi chú | Text (chống chèn công thức) |
| Q | File Logo (PDF) | Link mở file logo PDF của đơn hàng (tô xanh, gạch chân) |

### 5.4. Danh sách cột — Tab `Doanh_Nghiep` (B2B)

| Cột | Tiêu đề | Kiểu dữ liệu |
|---|---|---|
| A | Mã đơn | Text (khóa upsert) |
| B | Ngày tạo | Date |
| C | Nguồn đơn | Text |
| D | Sale phụ trách | Text |
| E | Ngày giao hàng | Date |
| F | Hạn thanh toán | Date |
| G | Trạng thái thanh toán | Màu theo trạng thái |
| H | Trạng thái đơn hàng | Màu theo trạng thái |
| I | Tên Công ty | Text |
| J | Mã số thuế | Text |
| K | Số hợp đồng | Text |
| L | Xuất VAT | `Đã xuất VAT` / `Chưa xuất` |
| M | Người liên hệ | Text |
| N | SĐT | Text |
| O | Địa chỉ giao | Text |
| P | Chi tiết đơn hàng | Text |
| Q | Tổng giá trị HĐ (VNĐ) | Số `#,##0` |
| R | Đã cọc / Đã thu (VNĐ) | Số `#,##0` |
| S | Còn phải thu (VNĐ) | Số `#,##0` |
| T | Ghi chú | Text (gộp Lưu ý giao hàng + Ghi chú) |
| U | File Logo (PDF) | Link mở file logo PDF của đơn hàng (tô xanh, gạch chân) |

> **Cột `File Logo (PDF)`:** Khi tải lên / thay thế / xóa file logo PDF cho một đơn hàng trong app, link file (dạng `https://<tên-miền-app>/api/orders/<id>/logo?v=...`) được tự động ghi vào ô tương ứng ở cột cuối của tab chứa đơn đó. Bấm vào link trên Google Sheet để mở file PDF (cần đăng nhập app; nếu chưa đăng nhập, trình duyệt tự chuyển về trang đăng nhập rồi quay lại file). Với tab đã tạo từ trước, hệ thống tự bổ sung cột mới và dựng lại định dạng khi đồng bộ (bấm **Test kết nối & Tạo 2 Tab** hoặc **Đồng bộ tất cả** để cập nhật toàn bộ các dòng cũ).

---

## 6. CƠ CHẾ CẬP NHẬT REALTIME — CHI TIẾT

### 6.1. Những hành động tự động đẩy lên Google Sheet ngay lập tức

| # | Hành động | Luồng xử lý | Kết quả trên Sheet |
|---|---|---|---|
| 1 | **Thêm đơn mới** trên app | `POST /api/orders` → lưu DB → `syncOrderToGoogleSheet()` | Append dòng mới vào đúng tab |
| 2 | **Sửa nhanh** trên bảng (thanh toán, trạng thái đơn, ngày giao, ghi chú, đổi cọc…) | `PATCH /api/orders/[id]` → cập nhật DB → `syncOrderToGoogleSheet()` | Cập nhật **đúng dòng cũ** (tìm theo Mã đơn ở cột A) |
| 3 | **Đổi phân loại** Cá nhân ↔ Doanh nghiệp | `PATCH /api/orders/[id]` → upsert tab mới → xóa dòng ở tab cũ | Dòng cũ biến mất khỏi tab cũ, xuất hiện ở tab mới |
| 4 | **Xóa đơn** | `DELETE /api/orders/[id]` → `removeOrderFromGoogleSheet()` | Xóa trắng dòng của đơn trên cả 2 tab |
| 5 | **Bấm icon đồng bộ** trên 1 dòng | `POST /api/sync/sheets` với `{ action: "sync_one", orderId }` | Upsert riêng đơn đó |
| 6 | **Haravan gửi webhook** (đơn mới/cập nhật/thanh toán/giao/hủy) | `POST /api/webhooks/haravan` → xác thực HMAC → lọc thương hiệu `Bối Saffron` (vendor / kho lấy hàng / danh mục sản phẩm) → `upsertOrderFromHaravan()` → `syncOrderToGoogleSheet()` | Tự thêm/cập nhật đơn trên Sheet trong vài giây |
| 7 | **Kéo đơn từ Haravan** | Nút trong modal Haravan → `POST /api/haravan/sync` (`pull`, cần đăng nhập) → quét đơn mới nhất, nhận diện thương hiệu theo 3 dấu hiệu → upsert + sync | Thêm/cập nhật các đơn Bối Saffron trên Sheet |
| 8 | **Đồng bộ tất cả / đơn còn thiếu** | `POST /api/sync/sheets` với `sync_all` / `sync_pending` | Gom lô 100 dòng/lần (batch) để tiết kiệm quota |
| 9 | **Kiểm tra kết nối** | `POST /api/sync/sheets` với `{ action: "test" }` | Tạo 2 tab nếu chưa có + **dựng lại toàn bộ giao diện chuẩn** (tự phục hồi định dạng) |
| 10 | **Tải lên / thay thế / xóa file logo PDF** của 1 đơn | `POST` / `DELETE /api/orders/[id]/logo` → lưu file trên máy chủ → `syncOrderToGoogleSheet()` | Cập nhật ô **File Logo (PDF)** ở đúng dòng của đơn trên Sheet (link file hoặc để trống nếu đã xóa) |

### 6.2. Quy tắc tìm & cập nhật dòng (chống trùng)

- Mỗi lần sync, hệ thống đọc **cột A từ dòng 6** của tab đích và tìm giá trị trùng với `Mã đơn`.
  - **Tìm thấy** → ghi đè toàn bộ dòng đó bằng dữ liệu mới nhất (giữ nguyên vị trí dòng).
  - **Không tìm thấy** → thêm dòng mới vào cuối vùng dữ liệu.
- Mã đơn được ghi dạng text (kể cả mã chỉ gồm số) để không bị mất số 0 đầu hoặc bị đổi định dạng.
- Số điện thoại, mã số thuế, số hợp đồng được ép kiểu text; chuỗi bắt đầu bằng `=`, `+`, `-`, `@` được thêm dấu `'` để tránh bị Google Sheets hiểu nhầm là công thức.
- Đơn mới **không chèn thêm dòng** (`INSERT_ROWS`) mà được ghi trực tiếp vào dòng trống kế tiếp bằng `values.update`, nhờ vậy **giữ nguyên định dạng** của dòng dữ liệu: ngày `dd/mm/yyyy`, tiền `#,##0`, tự xuống dòng, căn lề, banding và màu trạng thái. (Trước đây chèn dòng mới làm Google Sheets reset định dạng về mặc định khiến ngày hiện `46383` và tiền mất dấu phân cách — đã được khắc phục.)

### 6.3. Trạng thái đồng bộ & nhật ký

- Mỗi đơn có `syncStatus`:
  - `PENDING` — chưa đồng bộ (hoặc vừa sửa, đang chờ đẩy).
  - `SYNCED` — đã có trên Sheet; lưu `sheetName`, `sheetRowIndex`, `lastSyncedAt`.
  - `FAILED` — lỗi khi gọi Google Sheets API (xem chi tiết trong log).
- Mọi lần sync đều ghi vào bảng `SyncLog` (`TO_SHEET`, `FROM_HARAVAN`) và hiển thị trong mục **Lịch sử đồng bộ gần nhất** của modal Cài đặt.
- Khi Google Sheets **chưa được cấu hình**, đơn vẫn được lưu bình thường ở trạng thái `PENDING`. Sau khi kết nối xong, bấm **Đẩy đơn còn thiếu** để đẩy toàn bộ đơn đang chờ/lỗi.
- Nếu gọi API Google bị lỗi, cache layout 5 phút được xóa để lần sau tự kiểm tra/tạo lại tab nếu cần.

### 6.4. Độ trễ & giới hạn

- Đơn tạo/sửa trong app: Sheet cập nhật **ngay khi API trả về** (thường 0,5–2 giây, tùy tốc độ mạng tới Google). API chờ sync xong mới trả kết quả về giao diện.
- Haravan webhook: **gần như tức thì** sau khi Haravan gửi sự kiện (vài giây), miễn là webhook gọi được tới server của bạn.
- Google Sheets API quota cho Service Account: khoảng **300 request/phút** cho mỗi tài khoản. Chế độ đồng bộ hàng loạt đã gom lô 100 dòng/lần nên rất tiết kiệm request.
- Không có tác vụ chạy nền tự động retry theo giờ: nếu lỗi mạng thì đơn chuyển `FAILED`, bạn bấm **Đẩy đơn còn thiếu** (hoặc icon đồng bộ trên dòng) để đẩy lại.

### 6.5. Lưu ý quan trọng về chỉnh sửa trên Sheet

- Hướng hiện tại là **App/Haravan → Google Sheet**. App là nguồn dữ liệu chuẩn.
- **Không nên sửa tay trực tiếp** các ô dữ liệu (từ dòng 6 trở đi) trên Google Sheet, vì lần đồng bộ kế tiếp của đơn đó sẽ **ghi đè** bằng dữ liệu trong app.
- Muốn thay đổi thông tin đơn (trạng thái, cọc, ngày giao, ghi chú…): sửa trên Web App → Sheet tự cập nhật.
- Nếu cần **đồng bộ 2 chiều** (sửa trên Sheet → app tự nhận), cần bật thêm Apps Script/OnEdit trigger + endpoint riêng trong app; hãy yêu cầu khi bạn cần tính năng này.

---

## 7. KẾT NỐI HARAVAN WEBHOOK ĐỂ REALTIME TỪ HARAVAN

> Chỉ cần thiết nếu muốn đơn Haravan tự chảy về app và lên Sheet ngay khi phát sinh, không phải bấm kéo thủ công.

### Bước 1. Đưa web app lên địa chỉ HTTPS công khai
- Haravan không thể gọi `http://localhost:3000`.
- Khi chạy thử ở máy local, dùng tunnel như **Cloudflare Tunnel** (`cloudflared`) hoặc **ngrok** để có URL HTTPS công khai.
- Khi triển khai thật, dùng domain HTTPS (ví dụ Vercel / VPS có SSL).

### Bước 2. Cấu hình trong app
Trong modal Haravan của app (hoặc qua `AppSetting` / `.env`):
- **Verify token** mặc định: `boisaffron-haravan-verify-2026` (có thể đổi trong app).
- **Webhook secret**: nhập một chuỗi bí mật (ví dụ `boisaffron-haravan-secret-2026`) và dùng đúng chuỗi này khi khai báo webhook trên Haravan.

### Bước 3. Khai báo webhook trên Haravan
- URL nhận webhook: `https://<domain-cua-ban>/api/webhooks/haravan`
- Các topic cần bật:
  - `orders/create`
  - `orders/updated`
  - `orders/paid`
  - `orders/fulfilled`
  - `orders/cancelled`
- Haravan sẽ gọi `GET /api/webhooks/haravan?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...` để xác thực URL; endpoint trả lại đúng `hub.challenge`.
- Khi có sự kiện, Haravan gọi `POST /api/webhooks/haravan` kèm chữ ký `X-Haravan-Hmac-Sha256`. App kiểm tra HMAC-SHA256 với `webhookSecret`:
  - Sai chữ ký → `401`, ghi log `FAILED`.
  - Đúng → kiểm tra thương hiệu: **chỉ đơn thuộc thương hiệu "Bối Saffron" mới được lưu và sync lên Sheet**; đơn thương hiệu khác trả `200 { skipped: true }` để Haravan không gửi lại. Đơn được nhận nếu khớp **1 trong 3 dấu hiệu**:
    1. **Vendor sản phẩm trong đơn:** ít nhất 1 `line_items[].vendor` = `Bối Saffron` (không phân biệt hoa/thường, có/không dấu).
    2. **Kho lấy hàng:** `assigned_location_name` / `location_name` / `fulfillments[].location_name` (hoặc tra từ `location_id` qua API kho) = `BỐI SAFFRON` — chính là dòng “Kho lấy hàng: BỐI SAFFRON” trên trang đơn Haravan.
    3. **Danh mục sản phẩm:** `line_items[].product_id` thuộc danh mục sản phẩm Haravan có `vendor = Bối Saffron` (bao gồm cả sản phẩm combo như `SET THE BLOOM GIFT`).
- Có thể kiểm tra nhanh endpoint: mở `https://<domain>/api/webhooks/haravan` trên trình duyệt → thấy JSON `{ ok: true, service: "BỐI SAFFRON Haravan Webhook Receiver", brand: "BỐI SAFFRON", company: "CÔNG TY TNHH UNIQUE&NICHE GROUP", ... }`.

### Nhận diện đơn Bối Saffron trên Haravan (kiểm tra thực tế 28/12/2026)
- Shop `boiboi-5.myharavan.com` là shop đa thương hiệu: **4.175 đơn**, **1.038 sản phẩm** (trong đó **26 sản phẩm** có `vendor = "Bối Saffron"`), **6 kho lấy hàng**: `KEN STORE`, `Kho trung gian`, `Bối Bối Outlet`, `MỐT LAB`, **`BỐI SAFFRON`** (id `3562386`), `KHO NEW ERA DŨNG`.
- Đơn **`#14179`** (POS, `SET THE BLOOM GIFT - 980.000`, thanh toán khi tạo, 980.000đ) khớp **cả 3 dấu hiệu**:
  - `line_items[0].vendor = "Bối Saffron"`
  - `assigned_location_name` / `location_name` = `"BỐI SAFFRON"` (Kho lấy hàng)
  - `line_items[0].product_id = "1078678676"` — sản phẩm thuộc danh mục Bối Saffron
- Vì shop có nhiều thương hiệu khác (NEW ERA, EVISU, ARCTERYX…), hệ thống **không nhập** các đơn khác thương hiệu; chỉ các đơn khớp một trong ba dấu hiệu trên mới vào app và lên Google Sheet.
- Khi bấm **Kéo đơn Bối Saffron từ Haravan**, danh mục kho + sản phẩm được tải mới từ Haravan (10 phút gần nhất sẽ dùng cache cho webhook) để nhận diện cả sản phẩm/kho mới thêm sau này. Nếu sản phẩm Bối Saffron mới tạo chưa có `vendor = Bối Saffron`, hãy gắn vendor trong Haravan hoặc gán đơn về kho `BỐI SAFFRON`.

### Ngày giao hàng khi nhập đơn từ Haravan
Haravan không có trường “Ngày giao hàng dự kiến” riêng trên đơn, nên hệ thống lấy **Ngày giao hàng** theo thứ tự ưu tiên:
1. `note_attributes` của đơn có tên chứa `giao` / `delivery` / `date` / `ngay` (nếu shop có nhập).
2. Nội dung `note` có ngày (vd “Giao ngày 29/12/2026”, “giao 29/12”).
3. `note_attributes` của từng lần giao (`fulfillments[]`) nếu có.
4. Mốc giao hàng thực tế trên Haravan (`fulfillments[]`): `delivered_date` (đã giao) → `delivering_date` (đang giao) → `ready_to_pick_date` (đã lấy hàng) → `created_at` (ngày tạo vận đơn). Timestamp được đổi sang **ngày theo giờ Việt Nam (UTC+7)**.
5. Đơn mới hoàn toàn chưa có thông tin giao hàng → tạm lấy **ngày tạo đơn** làm Ngày giao hàng mặc định (giống mặc định khi tạo đơn thủ công trên app); bạn vẫn sửa trực tiếp được trên bảng.

> Khi đơn đã có Ngày giao hàng trên app, các lần kéo đơn / webhook sau đó **không ghi đè** nếu Haravan không có dữ liệu giao hàng mới; nếu Haravan có mốc giao hàng mới (vd khách đã nhận hàng) thì Ngày giao hàng được cập nhật theo mốc đó.
>
> Ví dụ đơn `#14179`: `note = "TEST"`, `fulfillments[0].delivered_date = 2026-12-28T04:19:02Z` → Ngày giao hàng = **28/12/2026** (đã kiểm tra trên app và Google Sheet tab `Khach_Le` dòng 6).

---

## 8. KIỂM TRA NHANH & XỬ LÝ LỖI

### 8.1. Checklist kiểm tra sau khi kết nối
- [ ] `GET /api/settings` trả `"configured": true` và `"hasPrivateKey": true`.
- [ ] Bấm **Test kết nối & Tạo 2 Tab** thấy báo thành công; Google Sheet xuất hiện đúng 2 tab `Khach_Le`, `Doanh_Nghiep` (tab `Sheet1` trống đã bị xóa).
- [ ] Mỗi tab có banner đỏ + dòng công ty/địa chỉ, 4–5 thẻ KPI, dòng tiêu đề cột ở dòng 5.
- [ ] Dữ liệu đúng định dạng: ngày hiển thị `dd/mm/yyyy` (ví dụ `30/12/2026`), tiền có dấu phân cách nghìn (ví dụ `1.230.000`), trạng thái thanh toán / trạng thái đơn được tô màu.
- [ ] Tạo 1 đơn thử trên app → thấy đơn xuất hiện trên đúng tab sau vài giây; sửa trạng thái → dòng cập nhật, không nhân đôi.
- [ ] Tạo 1 đơn Doanh nghiệp có "Hạn thanh toán" → cột **Hạn thanh toán** trên tab `Doanh_Nghiep` hiển thị đúng ngày.
- [ ] Đổi đơn Cá nhân ↔ Doanh nghiệp → dòng cũ ở tab cũ bị xóa, dòng mới ở tab mới vẫn giữ định dạng chuẩn.
- [ ] Xóa đơn thử → dòng trên Sheet bị xóa; xóa xong có thể xóa log test nếu muốn.

### 8.2. Bảng xử lý lỗi thường gặp

| Thông báo / triệu chứng | Nguyên nhân & cách xử lý |
|---|---|
| `Chưa cấu hình đầy đủ Google Sheet ID, Service Account Email hoặc Private Key` | Chưa nhập đủ 3 trường hoặc chưa bấm **Lưu cấu hình**. Nhập đủ rồi lưu lại. |
| `The caller does not have permission` / `403` | Chưa share Google Sheet cho `client_email` quyền Editor, hoặc share nhầm file. Share lại đúng file. |
| `Requested entity was not found` / `404` | Sai link/ID Sheet (hoặc Sheet ID bị cắt). Copy lại link trên trình duyệt và lưu lại. |
| `Google Sheets API has not been used in project ... or it is disabled` | Chưa bật Google Sheets API ở Bước A2. Bật rồi đợi 1–2 phút. |
| `error:1E08010C:DECODER routines::unsupported` / `Invalid JWT` / `invalid_grant` | Private key bị sai, thiếu dòng, hoặc dán thiếu. Dán lại **nguyên nội dung file JSON** vào ô Private Key → Lưu → Test. |
| `Tab "Khach_Le" đang có dữ liệu không do hệ thống tạo` | Tab đã có dữ liệu tự nhập. Dùng file Sheet mới, hoặc đổi tên tab khác (trống) trong Cài đặt, hoặc tự sao lưu & xóa dữ liệu tab đó rồi thử lại. |
| Test thành công nhưng Sheet không có đơn | Chưa có đơn trong app (bấm **Đồng bộ tất cả đơn**), hoặc đơn đang `FAILED` (bấm **Đẩy đơn còn thiếu**), hoặc đang xem nhầm tab. |
| Ô ngày hiển thị số `46383`, ô tiền hiện `1230000` không có dấu phân cách | Dòng dữ liệu bị mất định dạng (thường do dữ liệu cũ được tạo trước khi sửa lỗi chèn dòng). Bấm **Test kết nối & Tạo 2 Tab** (hoặc **Đồng bộ tất cả đơn**) để dựng lại giao diện chuẩn rồi **Đẩy đơn còn thiếu** nếu cần. |
| Cột "Hạn thanh toán" trống | Đơn Doanh nghiệp chưa được nhập `paymentDueDate`. Gọi API tạo/sửa đơn với `paymentDueDate: "YYYY-MM-DD"` hoặc bổ sung khi tạo đơn. |
| Sửa đơn trên app nhưng Sheet không đổi | Xem **Lịch sử đồng bộ gần nhất**: nếu có dòng `[FAILED]` → xử lý theo lỗi; nếu không có log → kiểm tra cấu hình Sheet; bấm icon đồng bộ cạnh dòng đơn để thử lại. |
| `Quota exceeded` / `429 Too Many Requests` | Vượt quota tạm thời (~300 request/phút). Đợi 1 phút rồi bấm **Đẩy đơn còn thiếu**. |
| `Invalid requests[...]` / `mergeCells` / `addBanding` | Thường do bạn đã tự sửa/xóa cấu trúc tab hoặc đổi tên tab. Đổi lại đúng tên tab, hoặc bấm Test lại; nếu vẫn lỗi, dùng file Sheet mới. |
| Dữ liệu Haravan không về | Kiểm tra Access Token/domain Haravan; với webhook, kiểm tra URL HTTPS công khai, verify token, webhook secret và log `FROM_HARAVAN`. Hệ thống chỉ nhận đơn khớp 1 trong 3 dấu hiệu Bối Saffron: `line_items[].vendor`, kho lấy hàng `BỐI SAFFRON`, hoặc `product_id` thuộc danh mục sản phẩm có vendor `Bối Saffron`. |
| Bấm kéo đơn báo “KHÔNG có đơn nào thuộc thương hiệu Bối Saffron” | Đơn chưa có sản phẩm gắn `vendor = Bối Saffron`, chưa gán kho lấy hàng `BỐI SAFFRON`, và sản phẩm trong đơn cũng chưa có vendor Bối Saffron trong danh mục. Kiểm tra lại 1 trong 3 yếu tố trên ở Haravan Admin rồi bấm kéo lại. |
| API trả `401` khi gọi từ ngoài | Các API nghiệp vụ (`/api/orders`, `/api/haravan/sync`, `/api/sync/sheets`…) yêu cầu đăng nhập; hãy đăng nhập ở `/login` trước. Riêng `/api/webhooks/haravan` vẫn công khai cho Haravan. |

---

## 9. BẢO MẬT

- File JSON Service Account là **chìa khóa toàn quyền** với các Sheet được share cho email đó. **Không** đưa file JSON lên chat, email, hay commit lên git.
- Ứng dụng lưu thông tin này trong bảng `AppSetting` của database nội bộ (`prisma/dev.db`), không hiển thị lại Private Key ra giao diện.
- Chỉ chia sẻ Google Sheet cần đồng bộ cho `client_email` của Service Account.
- Nếu lộ khóa: vào Google Cloud → Service Accounts → Keys → xóa key cũ → tạo key JSON mới → dán lại vào app → Lưu → Test.
- Khi triển khai thật, nên đặt các biến môi trường `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `HARAVAN_*` trong phần Environment Variables của nhà cung cấp hosting thay vì lưu trong DB/`.env` local.

---

## 10. TÙY CHỈNH THƯƠNG HIỆU / MẪU SHEET

| File | Nội dung có thể sửa |
|---|---|
| `src/lib/sheets-layout.ts` | `BRAND_NAME`, `COMPANY_NAME`, `COMPANY_ADDRESS`, tên tab mặc định, danh sách cột, độ rộng cột, công thức KPI, hàm map đơn → dòng |
| `src/lib/sheets-styling.ts` | Màu sắc, font, gộp ô, chi viền, banding, định dạng tiền/ngày, điều kiện tô màu |
| `src/lib/google-sheets.ts` | Luồng tạo tab, upsert, xóa dòng, đồng bộ hàng loạt, test kết nối |
| `src/components/SheetSettingsModal.tsx` | Giao diện cài đặt Google Sheet và lịch sử đồng bộ |
| `src/app/api/settings/route.ts` | Lưu cấu hình, kiểm tra tên tab hợp lệ, xóa cache layout |
| `src/app/api/sync/sheets/route.ts` | API test / sync_one / sync_pending / sync_all |
| `src/app/api/orders/route.ts`, `src/app/api/orders/[id]/route.ts` | Tự sync sau khi thêm/sửa/xóa đơn |

> Sau khi sửa code, Next.js dev server tự hot-reload. Nếu đổi cấu trúc/thương hiệu trên một Sheet đã tạo trước đó, hãy dùng file Sheet mới hoặc xóa 2 tab cũ (để trống) rồi bấm Test để hệ thống tạo lại layout mới.

---

## 11. TÓM TẮT 6 BƯỚC NHANH

1. Google Cloud Console → tạo project → bật **Google Sheets API**.
2. Tạo **Service Account** → **Keys → JSON** → tải file JSON.
3. Tạo **Google Sheet mới** → **Share** cho `client_email` quyền **Editor** → copy link Sheet.
4. Web App → **Cài đặt Google Sheet** → dán link Sheet + dán nguyên file JSON → **Lưu cấu hình**.
5. Bấm **Test kết nối & Tạo 2 Tab** → xem 2 tab `Khach_Le` & `Doanh_Nghiep` được tạo với giao diện đẹp.
6. Bấm **Đồng bộ tất cả đơn** → từ đó mọi thay đổi trong app/Haravan tự cập nhật realtime lên Sheet.
