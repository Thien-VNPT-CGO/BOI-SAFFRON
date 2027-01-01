# Hướng dẫn liên kết website boisaffron.vn để lấy đơn hàng realtime

## 1. Mục đích & nguyên lý hoạt động

- Chức năng **Liên kết Website** (nút màu xanh tím ở header) giúp app tự động lấy **đơn hàng mới** và **cập nhật trạng thái đơn** từ trang quản trị `https://boisaffron.vn/@admin/` vào bảng đơn hàng của app (nguồn **Web boisaffron.vn**) rồi đẩy sang Google Sheets (tab `Khach_Le`).
- Website không có webhook/API công khai nên “realtime” ở đây là **đồng bộ theo chu kỳ (polling)**:
  - Mặc định **60 giây/lần** (có thể chọn 30 giây, 2 phút, 5 phút, 10 phút; tối thiểu 30 giây).
  - Bộ hẹn giờ chạy nền trong server (khởi động từ `src/instrumentation.ts`), kiểm tra mỗi 15 giây xem đã tới chu kỳ chưa; dashboard gọi `/api/orders` (10 giây/lần) cũng kích hoạt kiểm tra tương tự.
  - Có khóa chống chạy chồng nhau trong tiến trình, dùng lại phiên đăng nhập website và tự đăng nhập lại khi phiên hết hạn.
- Hệ thống **chỉ đọc** dữ liệu từ website: không tạo/sửa/xóa đơn, không đổi trạng thái, không gửi bình luận — chỉ gửi form đăng nhập và tải trang danh sách/chi tiết đơn.
- Tài khoản quản trị website được lưu **phía server** (bảng `AppSetting`), không bao giờ trả mật khẩu về trình duyệt (chỉ trả cờ `hasPassword`).

## 2. Cách cấu hình trên giao diện (chỉ làm 1 lần)

> **Điều kiện tiên quyết trên website:** tài khoản quản trị `/@admin` phải được cấp quyền **Đơn hàng → Danh sách đơn hàng**. Vào `/@admin` → **Admin → Groups** → nhóm chứa tài khoản (nhóm `Admin`, ID #5) → **Phân quyền** → tích **Đơn hàng** (`act[13]`, gồm cả **Danh sách đơn hàng**) → Lưu. Nếu chưa tích (hoặc website đang lỗi/khóa module), mọi truy cập `?mod=order...` sẽ bị chuyển về trang tổng quan và app báo lỗi *"Tài khoản quản trị website không có quyền truy cập mục Quản lý đơn hàng"*.
>
> **Đường dẫn chuẩn (sau bản cập nhật CMS 28/12/2026):** `https://boisaffron.vn/@admin/?mod=order&menu=13.5` (link cũ `menu=6.5` / `menu=12.6` được website chuyển hướng 303 về `menu=13.5`; trang chi tiết `?mod=order&act=detail&id=<id>&menu=13.5`). Trang danh sách mới có 30 đơn/trang, tổng số đơn ở `span.totalform` (hiện ~1.229 đơn), phân trang ở `input.page-input-number` (`data-total`, `data-current`).

1. Đăng nhập app bằng tài khoản quản trị.
2. Bấm **Liên kết Website** ở header → nhập **mật khẩu bảo vệ cấu hình** (mặc định `Master@2027`, xem mục 6 của `HUONG_DAN_DANG_NHAP.md`) → **Mở khóa**.
3. Trong hộp thoại **Liên kết Website boisaffron.vn**:
   - **Link quản trị website:** mặc định `https://boisaffron.vn/@admin/`. Có thể dán nguyên link danh sách đơn hàng (`https://boisaffron.vn/@admin/?mod=order&menu=13.5`), hệ thống tự lấy phần địa chỉ quản trị.
   - **Tên đăng nhập quản trị website:** tài khoản bạn dùng để đăng nhập `/@admin` (không phải tài khoản của app).
   - **Mật khẩu quản trị website:** nhập một lần; các lần sau **để trống** nếu muốn giữ nguyên mật khẩu đã lưu (có nút con mắt để hiện/ẩn khi nhập). **Lưu ý:** chỉ nhập khi thật sự muốn đổi mật khẩu — nhập lại mật khẩu cũ/sai sẽ ghi đè mật khẩu đúng đang lưu và đồng bộ sẽ báo `Đăng nhập website thất bại: Wrong username or password`.
   - **Tần suất tự động kiểm tra đơn mới:** mặc định 60 giây (khuyên dùng).
   - **Tự động lấy đơn mới & cập nhật trạng thái realtime:** bật mặc định.
4. Bấm **Lưu cấu hình** → thông báo “Đã lưu cấu hình!”, hiện nhãn **✓ Đã lưu mật khẩu**, ô mật khẩu được xóa trắng.
5. Bấm **Kiểm tra kết nối** để xác nhận đăng nhập được và đọc được danh sách đơn (báo tổng số đơn và đơn mới nhất).
6. Bấm **Đồng bộ ngay** để nhập các đơn mới nhất ngay lập tức (không cần chờ chu kỳ). Khi bật tự động, các chu kỳ sau đó do server tự chạy nền.

> Đóng hộp thoại sẽ khóa lại lớp mật khẩu cấu hình (cookie `bs_config_gate` bị thu hồi); mở lại phải nhập mật khẩu cấu hình.

## 3. Cơ chế đồng bộ chi tiết

Mỗi chu kỳ (hoặc khi bấm **Đồng bộ ngay**):

1. Đăng nhập lại nếu chưa có phiên (GET trang đăng nhập để nhận cookie khởi tạo → POST `username`/`password` → theo dõi chuyển hướng; phát hiện lỗi qua hộp `.alert-danger`, trang đăng nhập, hoặc thông báo bảo trì).
2. Tải danh sách đơn hàng và bóc tách từng thẻ đơn: mã đơn, tổng tiền, nhãn trạng thái, khách hàng, điện thoại, địa chỉ, phương thức và trạng thái thanh toán. Mỗi chu kỳ luôn kiểm tra **2 trang đầu** (60 đơn mới nhất); nếu phát hiện đơn mới (ID lớn hơn mốc đã biết) ở trang cuối vừa quét thì tự động quét tiếp các trang sau cho tới khi hết đơn mới, nên không bỏ sót kể cả khi phát sinh hơn 30–60 đơn trong một chu kỳ. Đồng thời mỗi chu kỳ quét luân phiên thêm 1 trang cũ (từ trang 3 trở đi) để bắt thay đổi trạng thái của các đơn đã nhập đã trôi khỏi các trang đầu.
3. So sánh “ảnh chụp nhanh” (snapshot) của thẻ đơn với snapshot đã lưu ở `WEBSITE_ORDER_SNAPSHOTS_JSON`:
   - **Đơn mới** (chưa có trong app, chưa từng nhập) → tải trang chi tiết → tạo đơn mới → ghi log `FROM_WEBSITE` → đẩy sang Google Sheets.
   - **Đơn đã có trong app nhưng thẻ đơn trên website thay đổi** (trạng thái, thanh toán, tổng tiền, thông tin khách…) → tải trang chi tiết → cập nhật đơn → ghi log → đẩy lại Google Sheets.
   - **Không thay đổi** → bỏ qua, không tải chi tiết, không ghi log (tránh spam log).
   - **Đơn đã từng nhập nhưng bị xóa khỏi app** → bỏ qua, không tự nhập lại (“không sống lại”).
   - Đơn đã có trong app nhưng chưa từng có snapshot (hiếm) → được tải chi tiết để đối chiếu/cập nhật.
4. Lưu snapshot mới và trạng thái lần đồng bộ gần nhất (`WEBSITE_LAST_SYNC_STATE`: thời điểm, kết quả, số đơn kiểm tra/mới/cập nhật/không đổi/bỏ qua/lỗi, tổng đơn trên website, thông báo).
5. Nếu lỗi (sai mật khẩu, bảo trì, mất mạng…): lưu trạng thái `FAILED` kèm thông báo; tự động chỉ ghi **1 log lỗi** cho tới khi thông báo lỗi thay đổi (không spam mỗi chu kỳ). Lần đồng bộ thủ công luôn ghi log lỗi.

Ghi chú: nếu một đơn lỗi khi tải chi tiết, các đơn khác vẫn tiếp tục; kết quả ghi `PARTIAL` (Đồng bộ một phần).

## 4. Ánh xạ dữ liệu website → app

| Trường trong app | Giá trị lấy từ website |
|---|---|
| `orderCode` | `WEB-<id đơn website>` (ví dụ `WEB-1296`) |
| `externalId` | `website:<id>` (duy nhất, chống trùng) |
| `source` | `WEBSITE` → hiển thị **Web boisaffron.vn** |
| `customerType` | `RETAIL` (Khách lẻ) |
| `salesRep` | `Website boisaffron.vn` |
| `sheetName` | `Khach_Le` |
| `customerName`, `phone`, `address` | Trang chi tiết đơn (nếu thiếu thì lấy từ thẻ danh sách) |
| `itemsSummary` | Danh sách sản phẩm dạng `2x Tên sản phẩm, 1x ...` |
| `totalAmount` | Dòng **Thành tiền** ở trang chi tiết (thiếu thì lấy giá trị thẻ danh sách) |
| `createdAt` | **Ngày đặt** thật trên website (giờ Việt Nam UTC+07:00) |
| `deliveryDate` | Ngày đặt lúc **09:00** giờ máy chủ (cùng quy ước với đơn Haravan, để ô ngày giao hiển thị đúng ngày; người dùng có thể sửa lại trong app) |
| `notes` | Ghi chú đơn trên website (chỉ điền khi tạo mới; các lần cập nhật sau **giữ nguyên ghi chú trong app**) |
| `syncStatus` | `PENDING` khi tạo/cập nhật, sau đó `SYNCED` nếu đẩy Google Sheets thành công |

Khi **cập nhật** đơn đã có, hệ thống giữ nguyên các trường người dùng đã chỉnh trong app: **ngày giao (`deliveryDate`), ghi chú (`notes`), nhân viên sale (`salesRep`), thời điểm tạo (`createdAt`)**; chỉ cập nhật các trường do website quản lý (trạng thái đơn, thanh toán, tổng tiền, thông tin khách hàng, sản phẩm…).

### 4.1. Ánh xạ trạng thái đơn hàng

| Trạng thái trên website | Mã trong app |
|---|---|
| `Processing` (mã 1), `Unpaid` (mã 6) hoặc khác | `NEW` — Mới tiếp nhận |
| `Order Success` (mã 3) | `CONFIRMED` — Đã xác nhận |
| `Being transported` (mã 4) | `SHIPPING` — Đang giao hàng |
| `Successful delivery` (mã 2) | `DELIVERED` — Đã giao hàng |
| `Cancelled` (mã 5) | `CANCELLED` — Đã hủy |

### 4.2. Ánh xạ thanh toán

| Trạng thái / phương thức trên website | `paymentStatus` | Đã cọc / còn lại |
|---|---|---|
| Nhãn `Đã thanh toán` (mã 1) | `PAID_FULL` — Đã TT toàn bộ | Cọc = tổng tiền, còn lại = 0 |
| Chưa thanh toán + phương thức COD / nhận hàng / khi giao | `COD` — Thu COD | Cọc = 0, còn lại = tổng tiền |
| Chờ thanh toán / thanh toán lỗi / hủy thanh toán / đang xử lý + chuyển khoản | `UNPAID` — Chưa thanh toán | Cọc = 0, còn lại = tổng tiền |

> Ứng dụng vẫn cho phép sửa tay trạng thái đơn / thanh toán trên bảng. Nếu website chưa đổi gì, chỉnh sửa tay trong app được giữ nguyên; khi thẻ đơn trên website thay đổi, trạng thái/thanh toán sẽ được cập nhật theo website.

## 5. Cấu hình lưu ở đâu

| Khóa `AppSetting` | Nội dung |
|---|---|
| `WEBSITE_ADMIN_URL` | Địa chỉ quản trị đã chuẩn hóa (mặc định `https://boisaffron.vn/@admin/`) |
| `WEBSITE_ADMIN_USERNAME` | Tên đăng nhập quản trị website |
| `WEBSITE_ADMIN_PASSWORD` | Mật khẩu quản trị website (chỉ server đọc; API không trả về) |
| `WEBSITE_POLL_INTERVAL_SECONDS` | Chu kỳ kiểm tra (30–3600 giây) |
| `WEBSITE_AUTO_SYNC` | `1` bật / `0` tắt tự động |
| `WEBSITE_ORDER_SNAPSHOTS_JSON` | Snapshot thẻ đơn của các đơn đã nhập (chống trùng, phát hiện thay đổi, không nhập lại đơn đã xóa) |
| `WEBSITE_LAST_SYNC_STATE` | Trạng thái lần đồng bộ gần nhất (JSON) |

Lịch sử đồng bộ website ghi vào `SyncLog` với `direction = "FROM_WEBSITE"` (hiển thị trong hộp thoại Liên kết Website).

## 6. API (đều yêu cầu đăng nhập **và** đã mở khóa mật khẩu cấu hình)

- `GET /api/website` → trạng thái cấu hình hiện tại (không gồm mật khẩu): `configured`, `adminUrl`, `username`, `hasPassword`, `pollIntervalSeconds`, `autoSync`, `lastSync`, `importedOrderCount`, `logs` (15 log `FROM_WEBSITE` gần nhất).
- `POST /api/website` với body `{ "action": "..." }`:
  - `save`: `{ adminUrl, username, password?, pollIntervalSeconds?, autoSync? }` — bỏ trống `password` để giữ mật khẩu cũ. Trả về trạng thái mới. Nếu đổi URL/username/mật khẩu, phiên đăng nhập website cũ bị xóa và chu kỳ tự động được phép chạy lại ngay.
  - `test`: `{ adminUrl?, username?, password? }` — kiểm tra đăng nhập + đọc trang danh sách (dùng cấu hình đã lưu cho trường thiếu). Trả `{ ok, totalOrders, latestOrderCode, message }` hoặc lỗi `400`.
  - `sync_now`: chạy đồng bộ thủ công ngay (dùng khóa chống chạy chồng; nếu chu kỳ tự động đang chạy thì trả về kết quả của lần chạy đó).
- Chưa mở khóa cấu hình → `403` `{ code: "CONFIG_GATE_LOCKED" }`; chưa đăng nhập → `401`.

## 7. Xử lý sự cố thường gặp

| Thông báo | Cách xử lý |
|---|---|
| `Đăng nhập website thất bại: ...` | Sai tên đăng nhập/mật khẩu quản trị website, hoặc website báo lỗi cụ thể trong hộp đỏ. Nhập lại mật khẩu trong **Liên kết Website** → Lưu cấu hình → Kiểm tra kết nối. |
| `Tài khoản quản trị website đang yêu cầu xác thực OTP...` | Tài khoản đang bật OTP nên không thể đăng nhập tự động. Tắt OTP cho tài khoản này hoặc tạo/dùng tài khoản quản trị không yêu cầu OTP. |
| `Website đang bảo trì, vui lòng thử lại sau.` | Website tạm bảo trì/nâng cấp — hệ thống sẽ tự thử lại ở chu kỳ sau. |
| `Website không phản hồi sau 15 giây...` / `Không kết nối được tới website (ENOTFOUND, ECONNREFUSED...)` | Kiểm tra mạng/máy chủ, DNS, tường lửa; thử lại. |
| `Tài khoản quản trị website không có quyền truy cập mục Quản lý đơn hàng...` | Tài khoản `/@admin` đang thiếu quyền **Đơn hàng** (`act[13]`), hoặc website đang lỗi/khóa module `order` (website chuyển `?mod=order...` về trang tổng quan `/@admin/`). Kiểm tra: đăng nhập `/@admin` bằng trình duyệt, mở **Đơn hàng → Danh sách đơn hàng** (hoặc bấm "Xem tất cả đơn" ở dashboard) — nếu chính trình duyệt cũng bị chuyển về trang tổng quan thì lỗi thuộc website (báo đơn vị phát triển website kiểm tra bản cập nhật CMS/template, khôi phục module `order` + menu `?mod=order&menu=13.5`). Nếu trình duyệt xem được bình thường thì vào **Admin → Groups** → nhóm `Admin` (ID #5) → **Phân quyền** → tích **Đơn hàng** (`act[13]`) → Lưu, rồi bấm **Kiểm tra kết nối** lại. |
| `Không nhận diện được trang danh sách đơn hàng...` / `Không đọc được trang chi tiết đơn hàng #...` | Website đổi giao diện hoặc đường dẫn quản trị khác; kiểm tra lại **Link quản trị website**. Nếu website vừa thay đổi cấu trúc HTML, cần cập nhật bộ đọc dữ liệu trong `src/lib/website-orders.ts`. |
| `Phiên đăng nhập website không hợp lệ...` | Phiên bị từ chối ngay sau khi đăng nhập — lưu lại mật khẩu và thử **Kiểm tra kết nối**. |
| Nút **Đồng bộ ngay** bị khóa | Đang có thay đổi chưa lưu → bấm **Lưu cấu hình** trước; hoặc chưa cấu hình tài khoản website. |

## 8. Giới hạn & lưu ý

- **Không bỏ sót đơn mới dù có >30 đơn trong một chu kỳ**: hệ thống quét 2 trang đầu và quét tiếp các trang kế tiếp nếu còn đơn mới (ID lớn hơn mốc đã biết). Nếu một trang lỗi giữa chừng, mốc ID chưa được nâng để chu kỳ sau tự quét bù tiếp. Khi cao điểm vẫn nên để tần suất **30–60 giây**.
- **Cập nhật trạng thái đơn cũ**: mỗi chu kỳ quét luân phiên thêm 1 trang cũ (từ trang 3 trở đi) nên các đơn đã nhập vẫn được kiểm tra thay đổi trạng thái/thanh toán trong vòng vài chục phút.
- **Không tự nhập lịch sử đơn cũ** (khoảng 1.200 đơn trước đây): chỉ đơn mới phát sinh (ID lớn hơn mốc đã biết) hoặc đơn đang nằm trong 60 đơn mới nhất tại thời điểm đồng bộ đầu tiên được nhập.
- Cần **server Node.js chạy liên tục** (`npm run dev` hoặc `npm run build && npm start`) để bộ hẹn giờ nền hoạt động; không phù hợp với static export hoặc nền tảng serverless giới hạn thời gian chạy ngắn.
- Tài khoản quản trị website được lưu dạng văn bản trong DB nội bộ (giống token Haravan / khóa Google Sheets hiện có) — hãy bảo vệ máy chủ và file `prisma/dev.db`; nên chạy app qua HTTPS khi đưa lên mạng.
- Website có thể có cơ chế chống bot (OneShield…); nếu nhà cung cấp chặn/IP chặn đăng nhập tự động từ máy chủ, đồng bộ sẽ báo lỗi đăng nhập — khi đó cần liên hệ bên website để được hỗ trợ.
- Khi website đổi cấu trúc HTML/trạng thái mới, cần rà soát lại bộ đọc và bảng ánh xạ trạng thái.

## 9. Mã nguồn chính

| File | Vai trò |
|---|---|
| `src/lib/website-orders.ts` | Toàn bộ logic: cấu hình, HTTP client + cookie jar, đăng nhập, parser danh sách/chi tiết, ánh xạ trạng thái/thanh toán, snapshot, ghi DB + đẩy Google Sheets, khóa chống chạy chồng, tự động theo chu kỳ |
| `src/app/api/website/route.ts` | API `GET/POST /api/website` (đăng nhập + cổng mật khẩu cấu hình) |
| `src/components/WebsiteConnectModal.tsx` | Hộp thoại cấu hình, kiểm tra kết nối, đồng bộ ngay, trạng thái & lịch sử đồng bộ |
| `src/components/ConfigGateModal.tsx`, `src/lib/config-gate.ts` | Cổng mật khẩu bảo vệ 3 chức năng cấu hình (đã bổ sung `"website"`) |
| `src/components/OrdersDashboard.tsx` | Nút **Liên kết Website** ở header, luồng mở khóa → mở modal → làm mới bảng đơn |
| `src/app/api/orders/route.ts` | Gọi `maybeRunWebsiteAutoSync()` chạy nền sau mỗi lần dashboard làm mới danh sách |
| `src/instrumentation.ts` | Khởi động bộ hẹn giờ đồng bộ website khi server Next.js khởi động (chỉ Node.js runtime, bỏ qua lúc build) |

## 10. Kiểm tra nhanh sau khi cấu hình

1. Bấm **Liên kết Website** → nhập mật khẩu cấu hình → nhập tài khoản `/@admin` → **Lưu cấu hình** → **Kiểm tra kết nối** thấy thông báo “Kết nối website thành công! Hiện có … đơn hàng trên website, đơn mới nhất #…”.
2. Bấm **Đồng bộ ngay** → thấy “Đã kiểm tra … trang (… đơn): X đơn mới, Y cập nhật…” và danh sách **Lịch sử đồng bộ website gần nhất** toàn `[SUCCESS]`.
3. Đóng hộp thoại → bảng đơn hàng xuất hiện các đơn mã `WEB-…` với nhãn nguồn **Web boisaffron.vn**, tab `Sheet Khách lẻ`; Google Sheets (nếu đã cấu hình) có thêm dòng tương ứng.
4. Để kiểm tra tự động: giữ hộp thoại mở, chờ qua chu kỳ (ví dụ 60 giây) → thời điểm **Đồng bộ thành công** và số đơn **Đã nhập … đơn từ website** tự cập nhật; hoặc tạo thử đơn mới trên website và chờ đúng chu kỳ.
