# Hướng dẫn sử dụng tab **Báo cáo doanh thu** (chuẩn kế toán)

Tài liệu này hướng dẫn cách đọc và sử dụng tab **Báo cáo doanh thu** trong web app **BỐI SAFFRON Order Hub** — báo cáo doanh thu, công nợ và dòng tiền được lập theo **nguyên tắc kế toán dồn tích** (VAS 14 – Chuẩn mực kế toán Việt Nam số 14 “Doanh thu và thu nhập khác”, Thông tư 200/2014/TT-BTC), dữ liệu cập nhật **realtime**.

---

## 1. Mở tab báo cáo

1. Đăng nhập vào web app tại `http://localhost:3000`.
2. Ngay dưới thanh tiêu đề có thanh chuyển chế độ xem:
   - **Quản lý đơn hàng**: màn hình danh sách đơn như trước đây.
   - **Báo cáo doanh thu** (nhãn **KẾ TOÁN**): mở báo cáo doanh thu & công nợ.
3. Có thể mở thẳng báo cáo bằng đường dẫn: `http://localhost:3000/?tab=report`.

> Báo cáo chỉ hiển thị cho người đã đăng nhập (dùng chung phiên đăng nhập với web app).

---

## 2. Nguyên tắc ghi nhận doanh thu (chuẩn kế toán)

| Nghiệp vụ | Cách ghi nhận trong báo cáo | Tài khoản kế toán |
|---|---|---|
| Đơn hàng **Đã giao hàng** | Ghi nhận **doanh thu** theo **ngày giao hàng thực tế** (trường “Ngày giao hàng” của đơn). Đơn thiếu ngày giao sẽ tạm dùng ngày tạo đơn. | TK 511 – Doanh thu bán hàng và cung cấp dịch vụ |
| Đơn **Đã hủy** | **Không** ghi nhận doanh thu. Đơn hủy được thống kê riêng theo ngày tạo đơn. | — |
| Đơn **chưa giao** (Mới tiếp nhận, Đã xác nhận, Đang đóng gói, Đang giao hàng) | Chưa phải doanh thu. Phần khách đã cọc / trả trước là khoản **khách hàng trả tiền trước** (nợ phải trả). | TK 131 – dư Có / TK 3387 |
| Đơn **đã giao** còn thiếu tiền (COD thu hộ, công nợ doanh nghiệp) | Là **phải thu khách hàng**. | TK 131 – dư Nợ |
| Tiền khách đã trả (cọc + thanh toán) của đơn đã giao | Là **tiền đã thu** của kỳ (cơ sở tiền tệ, đối chiếu dòng tiền). | TK 111, 112 |

**Điểm quan trọng:** tiền cọc của đơn chưa giao **không** được cộng vào doanh thu. Ví dụ: khách đặt 10 triệu, cọc 5 triệu nhưng chưa nhận hàng → doanh thu kỳ này = 0, “Khách trả tiền trước” = 5 triệu.

---

## 3. Các chỉ tiêu trên báo cáo

### 3.1. 4 thẻ KPI chính

| Thẻ | Ý nghĩa | Nguồn số liệu |
|---|---|---|
| **Doanh thu ghi nhận** (TK 511 · trong kỳ) | Tổng giá trị các đơn “Đã giao hàng” có ngày giao hàng nằm trong kỳ báo cáo | `totalAmount` của đơn `DELIVERED` |
| **Tiền đã thu của kỳ** (TK 111, 112) | Phần khách đã cọc / đã thanh toán của các đơn ghi nhận doanh thu trong kỳ; kèm tỷ lệ thu tiền | `depositAmount` của đơn `DELIVERED` trong kỳ |
| **Phải thu khách hàng** (TK 131 – dư Nợ) | Số dư **hiện tại** còn phải thu của tất cả đơn đã giao (COD + công nợ B2B) | `remainingAmount` của đơn `DELIVERED` |
| **Khách trả tiền trước** (TK 131 – dư Có / TK 3387) | Số dư **hiện tại** tiền khách đã cọc / trả trước của các đơn **chưa giao, chưa hủy** | `depositAmount` của đơn chưa giao, chưa hủy |

Thẻ “Doanh thu ghi nhận” còn hiển thị:
- **Tăng/giảm so với kỳ trước** (cùng độ dài kỳ: tháng trước, quý trước, năm trước…).
- Số đơn đã giao, giá trị trung bình mỗi đơn, doanh thu lũy kế toàn bộ dữ liệu.

### 3.2. Dải chỉ tiêu phụ
Tỷ trọng khách lẻ / doanh nghiệp, hóa đơn VAT đã xuất, đơn hủy trong kỳ, giá trị đơn đang xử lý (backlog), tổng số đơn trong hệ thống.

### 3.3. Biểu đồ & bảng phân tích
- **Xu hướng doanh thu & dòng tiền** (biểu đồ cột + đường): cột = doanh thu ghi nhận theo ngày/tháng giao hàng; đường = tiền đã thu. Rê chuột hoặc chạm vào từng điểm để xem chi tiết.
- **Cơ cấu doanh thu theo kênh bán** (biểu đồ vành khăn): Web boisaffron.vn, Sale Haravan, Facebook, Hợp đồng Zalo B2B, Khác.
- **Cơ cấu khách lẻ & doanh nghiệp** (thanh phân đoạn): tỷ trọng và giá trị từng nhóm.
- **Phễu trạng thái đơn hàng** (thanh phân đoạn): giá trị & số đơn theo từng trạng thái (chưa gồm đơn hủy), kèm thống kê đơn hủy.
- **Cơ cấu thanh toán đơn đã giao**: Đã TT toàn bộ, Thu COD, Công nợ B2B, Đã cọc một phần, Chưa thanh toán.
- **Báo cáo kết quả doanh thu (mẫu rút gọn)**:
  - Mã 01 – Doanh thu bán hàng và cung cấp dịch vụ (TK 511)
  - Mã 02 – Các khoản giảm trừ doanh thu (TK 521): hiện chưa phát sinh dữ liệu
  - Mã 10 – **Doanh thu thuần** = 01 − 02
- **Cân đối doanh thu & công nợ**: phải thu khách hàng, khách trả tiền trước / doanh thu chưa thực hiện, giá trị đơn đang xử lý, tiền đã thu của doanh thu trong kỳ, kèm đồng hồ tỷ lệ thu tiền.
- **Bảng kê doanh thu theo tháng**: số đơn, doanh thu, đã thu, còn phải thu, tỷ trọng.
- **Top đơn hàng giá trị cao** & **Top khách hàng / doanh nghiệp** theo doanh thu trong kỳ.
- **Nguyên tắc lập báo cáo & lưu ý kế toán**.

---

## 4. Bộ lọc kỳ báo cáo

Ở góc phải khối tiêu đề báo cáo, chọn nhanh:

| Nút | Kỳ báo cáo |
|---|---|
| **Toàn bộ kỳ** | Toàn bộ dữ liệu đơn hàng (mặc định) |
| **Tháng này** | Từ ngày 01 đến ngày cuối tháng hiện tại (theo giờ Việt Nam) |
| **Tháng trước** | Tháng liền trước |
| **Quý này** | Quý hiện tại |
| **Năm nay** | Từ 01/01 đến 31/12 năm hiện tại |
| **Tùy chọn** | Tự chọn “Từ ngày” – “Đến ngày” |

- **Doanh thu, tiền đã thu, đơn hủy trong kỳ** được lọc theo kỳ đã chọn (doanh thu theo **ngày giao hàng**, đơn hủy theo **ngày tạo đơn**).
- **Phải thu khách hàng, khách trả tiền trước, backlog, phễu trạng thái** là **số dư hiện tại** tại thời điểm xem — không thay đổi theo kỳ (đúng bản chất báo cáo cân đối tại một thời điểm).
- Biểu đồ xu hướng: kỳ tháng/quý/năm hoặc khoảng tùy chọn ≤ 45 ngày vẽ **theo ngày**; khoảng dài hơn vẽ **theo tháng**.

---

## 5. Dữ liệu realtime

- Báo cáo **tự động tính lại** ngay khi đơn hàng thay đổi: tạo đơn, sửa nhanh ngày giao / thanh toán / trạng thái, xóa đơn, tải/xóa logo PDF, đồng bộ đơn từ website boisaffron.vn hoặc Haravan.
- Server **đẩy sự kiện realtime** (SSE tại `GET /api/orders/stream`) tới mọi trình duyệt đang mở app ngay khi dữ liệu đơn trong DB thay đổi — kể cả khi thay đổi đến từ tài khoản nhân viên khác hoặc tiến trình đồng bộ website chạy nền — nên báo cáo, KPI và biểu đồ cập nhật **tức thì**, không cần tải lại trang.
- Dự phòng: app vẫn tự làm mới danh sách đơn **mỗi 10 giây**, khi quay lại tab trình duyệt, focus cửa sổ hoặc khi kết nối realtime được thiết lập lại → báo cáo, KPI và biểu đồ tự cập nhật theo.
- Nút **Làm mới** cạnh nhãn “Dữ liệu trực tiếp” để tải lại ngay lập tức; nhãn hiển thị **thời điểm cập nhật gần nhất**.

---

## 6. Xuất báo cáo & in ấn

- **CSV**: tải file `bao-cao-doanh-thu_*.csv` (mã hóa UTF-8, phân tách dấu `;`, mở trực tiếp bằng Excel) gồm: thông tin kỳ báo cáo, chỉ tiêu doanh thu, cân đối công nợ, chỉ tiêu phân tích, doanh thu theo kênh, cơ cấu thanh toán, bảng kê theo tháng, xu hướng theo ngày/tháng.
- **In**: mở hộp thoại in của trình duyệt (khổ A4 ngang, giữ màu thương hiệu, ẩn thanh điều hướng và nút thao tác).

---

## 7. Lưu ý & giới hạn (rất quan trọng khi đối chiếu kế toán)

1. **Chưa có giá vốn & chi phí:** hệ thống chỉ quản lý đơn hàng nên chưa theo dõi giá vốn hàng bán (TK 632), chi phí bán hàng (TK 641), chi phí quản lý doanh nghiệp (TK 642). Báo cáo **không tự ước tính lợi nhuận**; khi cần Báo cáo kết quả hoạt động kinh doanh đầy đủ, kế toán bổ sung giá vốn và chi phí từ phân hệ kế toán.
2. **Chưa lưu ngày thu tiền từng giao dịch:** “Tiền đã thu của kỳ” được xác định theo **đơn được ghi nhận doanh thu trong kỳ** (phần đã cọc/thanh toán của đơn đó), không phải ngày thực tế tiền về tài khoản. Khi cần chính xác dòng tiền theo ngày, đối chiếu thêm sao kê ngân hàng.
3. **Điều chỉnh doanh thu / hàng bán trả lại:** hệ thống chưa có chứng từ giảm trừ (TK 521) hay điều chỉnh doanh thu; chỉ tiêu Mã 02 hiện bằng 0.
4. **Khoản phải thu:** gồm phần còn lại (`remainingAmount`) của các đơn đã giao hàng, không có tuổi nợ (aging) và chưa có dự phòng phải thu khó đòi (TK 2293).
5. **Hóa đơn VAT:** chỉ theo dõi cờ “đã xuất hóa đơn VAT” và giá trị đơn, chưa tách thuế GTGT đầu ra (TK 3331) hay doanh thu chưa thuế.
6. **Ngày giao hàng thiếu:** đơn đã giao nhưng không có ngày giao sẽ được ghi nhận theo ngày tạo đơn; chỉ tiêu “đơn thiếu ngày giao” giúp kế toán rà soát (hiển thị trong thông tin KPI/CSV).
7. **Số liệu realtime theo dữ liệu đơn hàng của app** — đảm bảo mọi đơn (Web, Haravan, Facebook, Zalo B2B, nhập tay) đều được nhập đầy đủ trạng thái và số tiền trước khi đối chiếu với sổ kế toán chính thức.

---

## 8. Kiến trúc kỹ thuật (cho lập trình viên)

| Tệp | Vai trò |
|---|---|
| `src/lib/accounting.ts` | Hàm thuần tính toàn bộ báo cáo (`buildRevenueReport`), kỳ báo cáo (`resolveReportPeriod`), kỳ trước (`resolvePreviousPeriod`), xuất CSV (`buildRevenueReportCsv`), định dạng tiền rút gọn (`formatVNDShort`) |
| `src/components/RevenueCharts.tsx` | Biểu đồ SVG tự vẽ (không cần thư viện ngoài): `TrendChart`, `DonutChart`, `StackedBar`, `Sparkline`, `CollectionGauge` |
| `src/components/RevenueReport.tsx` | Giao diện tab báo cáo: hero + bộ lọc kỳ, KPI, biểu đồ, báo cáo kết quả, cân đối, bảng kê, top đơn/khách, CSV, in |
| `src/components/OrdersDashboard.tsx` | Thanh chuyển chế độ xem “Quản lý đơn hàng / Báo cáo doanh thu”, lắng nghe SSE realtime + tự làm mới dự phòng mỗi 10 giây, hỗ trợ `?tab=report` |
| `src/lib/order-events.ts` | Trung tâm sự kiện trong tiến trình server: `notifyOrdersChanged()` / `subscribeOrderChanges()` |
| `src/app/api/orders/stream/route.ts` | Kênh SSE `GET /api/orders/stream` (yêu cầu đăng nhập) đẩy sự kiện `orders` tới trình duyệt |
| `src/app/globals.css` | Kiểu in ấn báo cáo (`@media print`) |

- Báo cáo được tính **phía trình duyệt** từ danh sách đơn đã tải qua `GET /api/orders` (API đã được bảo vệ đăng nhập), nên không phát sinh thêm truy vấn DB và luôn đồng bộ với bảng đơn hàng.
- Không cần cài thêm thư viện biểu đồ; toàn bộ SVG dùng viewBox co giãn theo bề rộng màn hình.
- Chạy kiểm tra kiểu: `npx tsc --noEmit`.
