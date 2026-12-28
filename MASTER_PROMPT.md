# MASTER PROMPT: XÂY DỰNG WEB APP QUẢN LÝ ĐƠN HÀNG ĐA KÊNH & TỰ ĐỘNG ĐỒNG BỘ GOOGLE SHEETS (BOISAFFRON)

## 1. VAI TRÒ & MỤC TIÊU
Bạn là Senior Full-Stack Architect & E-commerce Automation Engineer. Hãy thiết kế và xây dựng một Web App quản lý đơn hàng tập trung (tối ưu cho mùa cao điểm đơn hàng Tết) cho thương hiệu **BoiSaffron (`boisaffron.vn`)**.

**Mục tiêu cốt lõi:**
- Tập trung hóa toàn bộ đơn hàng từ 4 nguồn thực tế:
  1. **Website `boisaffron.vn`** (Web mua ngoài, không có source code) → Tự động bắt đơn qua **Email thông báo đơn hàng (Gmail/Apps Script Webhook)** + dự phòng **AI đọc ảnh chụp đơn**.
  2. **Sale chốt trực tiếp trên Haravan** → Tự động bắt đơn qua **Haravan Webhook** (`orders/create`, `orders/updated`, `orders/paid`, `orders/fulfilled`).
  3. **Facebook (theo mẫu chốt đơn trên nhóm Zalo "Bill order")** → Nhập siêu tốc bằng **AI Quick-Parse** (dán text mẫu chốt đơn → tự bóc tách vào đúng cột).
  4. **Doanh nghiệp (Hợp đồng gửi lên nhóm Zalo "Bill order")** → Upload ảnh/PDF hợp đồng vào **AI Quick-Parse B2B** → tự bóc tách & phân vào luồng Doanh nghiệp.
- Tự động đồng bộ dữ liệu theo thời gian thực (real-time) sang **Google Sheets** được chia rõ làm **2 sheet riêng biệt**: `Khach_Le` và `Doanh_Nghiep`.
- Làm nổi bật và kiểm soát chặt chẽ **3 thông tin sống còn nhất của mỗi đơn hàng**:
  1. **Ngày giao hàng** (`delivery_date`)
  2. **Trạng thái thanh toán** (`payment_status`: Chưa thanh toán, Đã cọc, Đã thanh toán toàn bộ, Thu COD, Công nợ)
  3. **Trạng thái đơn hàng** (`order_status`: Mới, Đã xác nhận, Đang đóng gói, Đang giao, Đã giao hàng, Hủy)

---

## 2. KIẾN TRÚC KỸ THUẬT (TECH STACK)
- **Frontend & Backend:** Next.js (App Router) + TypeScript + Tailwind CSS + Lucide Icons.
- **Database:** Prisma ORM (SQLite cho chạy local tức thì, sẵn sàng chuyển PostgreSQL/Supabase khi deploy production).
- **Tích hợp tự động hóa:**
  - **Website `boisaffron.vn` (Không cần source code):** Cung cấp Endpoint `/api/webhooks/email-order` + đoạn **Google Apps Script (Gmail Trigger)** chạy mỗi 1–5 phút tự động quét email báo đơn mới từ `boisaffron.vn`, gửi nội dung email về Web App để AI/Parser bóc tách thành đơn hàng và đẩy lên Google Sheet hoàn toàn tự động.
  - **Haravan Webhook (`/api/webhooks/haravan`):** Nhận tự động đơn Sale chốt trên Haravan, xác thực chữ ký HMAC-SHA256, map trạng thái thanh toán & giao hàng.
  - **Google Sheets API v4 (Service Account):** Tự động append dòng mới và update (upsert) dòng cũ theo `order_code` lên đúng 1 trong 2 tab `Khach_Le` hoặc `Doanh_Nghiep`.
  - **AI Smart Parser (Gemini API):** Bóc tách dữ liệu từ mẫu chốt đơn Facebook, email `boisaffron.vn`, ảnh chụp đơn hàng hoặc PDF/ảnh hợp đồng doanh nghiệp.

---

## 3. THIẾT KẾ CƠ SỞ DỮ LIỆU (DATABASE SCHEMA)
Bảng chính `Order` (kèm `OrderLog`, `SyncLog`, `AppSetting`):
- `id`, `orderCode` (unique, ví dụ `WEB-2026-001`, `HRV-10234`, `FB-2026-001`, `B2B-2026-001`)
- `customerType`: `RETAIL` (Khách lẻ) | `CORPORATE` (Doanh nghiệp)
- `source`: `WEBSITE` | `HARAVAN_SALE` | `FACEBOOK` | `ZALO_B2B` | `OTHER`
- `externalId`: ID đơn từ Haravan hoặc Message-ID từ Email (chống trùng đơn tuyệt đối)
- `salesRep`: Tên Sale phụ trách
- **3 trường ưu tiên cao nhất:**
  - `deliveryDate`: Ngày giao hàng + `deliveryNote` (khung giờ/lưu ý giao)
  - `paymentStatus`: `UNPAID` | `DEPOSITED` | `PAID_FULL` | `COD` | `DEBT`
  - `orderStatus`: `NEW` | `CONFIRMED` | `PACKING` | `SHIPPING` | `DELIVERED` | `CANCELLED`
- **Tài chính:** `totalAmount`, `depositAmount`, `remainingAmount` (`totalAmount - depositAmount`)
- **Khách hàng & sản phẩm:** `customerName`, `phone`, `address`, `itemsSummary`, `notes`
- **Trường riêng Doanh nghiệp (`CORPORATE`):** `companyName`, `taxCode`, `contractNumber`, `contractUrl`, `vatIssued`, `paymentDueDate`
- **Metadata đồng bộ Google Sheets:** `sheetName` (`Khach_Le` | `Doanh_Nghiep`), `sheetRowIndex`, `syncStatus` (`SYNCED` | `PENDING` | `FAILED`), `lastSyncedAt`

---

## 4. CÁC PHÂN HỆ CHỨC NĂNG CỐT LÕI
1. **Dashboard Điều Hành:** Tập trung 3 trụ cột (Đơn giao hôm nay/ngày mai, cảnh báo quá hạn/chưa cọc, tổng tiền còn phải thu COD & Công nợ, lịch giao hàng theo ngày).
2. **2 Bảng Quản Lý Tách Biệt (`Khách lẻ` & `Doanh nghiệp`):** Bộ lọc nhanh theo Ngày giao, Trạng thái thanh toán, Trạng thái đơn hàng, Nguồn đơn, Sale; hỗ trợ **Inline Quick-Update** tự đồng bộ sang Google Sheet.
3. **Tự Động Hóa Đầu Vào 4 Nguồn:**
   - Email Auto-Sync cho `boisaffron.vn` (không cần source code web).
   - Haravan Webhook cho đơn Sale chốt trên Haravan.
   - AI Quick-Parse cho mẫu chốt đơn Facebook, ảnh chụp bill & hợp đồng B2B từ nhóm Zalo "Bill order".
4. **Google Sheets Sync Engine:** Tự động tạo 2 tab `Khach_Le` & `Doanh_Nghiep`, Upsert thông minh chống trùng, Retry Log, kèm Apps Script đồng bộ ngược 2 chiều.
5. **Cài Đặt & Phân Quyền:** Quản lý Google Sheet ID, Webhook URLs, ngưỡng phân loại B2B, tài khoản Admin/Sale/Kế toán-Kho.

---

## 5. LỘ TRÌNH TRIỂN KHAI
- **Phase 1:** Khởi tạo dự án Next.js + TypeScript + Tailwind CSS + Prisma Schema + Seed dữ liệu mẫu (Khách lẻ & Doanh nghiệp) + Giao diện nền tảng & Dashboard xem trước.
- **Phase 2:** Hoàn thiện quản lý 2 bảng `Khách lẻ` / `Doanh nghiệp` với bộ lọc đa chiều, tạo/sửa đơn thủ công và Inline Quick-Update 3 trường trọng tâm.
- **Phase 3:** Tích hợp **Google Sheets Sync Engine** (tự tạo header, upsert 2 tab `Khach_Le` & `Doanh_Nghiep`, trang Cài đặt & Test kết nối).
- **Phase 4:** Tích hợp **Haravan Webhook**, **Email Order Webhook + Gmail Apps Script cho `boisaffron.vn`**, và **AI Quick-Parse** (Facebook text / ảnh bill / hợp đồng B2B).
- **Phase 5:** Hoàn thiện phân quyền, Sync Logs, Apps Script đồng bộ 2 chiều và hướng dẫn triển khai.
