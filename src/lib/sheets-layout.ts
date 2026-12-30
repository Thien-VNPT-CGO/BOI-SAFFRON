import { Order } from "@prisma/client";
import {
  ORDER_STATUS_META,
  OrderSource,
  OrderStatus,
  PAYMENT_STATUS_META,
  PaymentStatus,
  SOURCE_LABELS,
} from "@/lib/constants";
import { BRAND_NAME, COMPANY_ADDRESS, COMPANY_NAME } from "@/lib/brand";

/* ============================================================================
 *  THÔNG TIN THƯƠNG HIỆU & CÔNG TY (nguồn chuẩn: src/lib/brand.ts)
 *  Hiển thị trên banner 2 tab Google Sheets
 * ========================================================================== */
export { BRAND_NAME, COMPANY_ADDRESS, COMPANY_NAME } from "@/lib/brand";

/** Tên 2 tab mặc định: Khach_Le (Cá nhân) & Doanh_Nghiep (Doanh nghiệp) */
export const DEFAULT_RETAIL_SHEET_NAME = "Khach_Le";
export const DEFAULT_CORPORATE_SHEET_NAME = "Doanh_Nghiep";

/* ============================================================================
 *  CẤU TRÚC BẢNG TÍNH (LAYOUT)
 *  Row 1: Banner thương hiệu (gộp toàn bộ cột)
 *  Row 2: Tên công ty + địa chỉ + thương hiệu (gộp toàn bộ cột)
 *  Row 3: Nhãn các thẻ KPI (gộp 4 cột / thẻ)
 *  Row 4: Công thức KPI (tự cập nhật realtime)
 *  Row 5: Dòng tiêu đề cột (đóng băng)
 *  Row 6+: Dữ liệu đơn hàng
 * ========================================================================== */
export const GRID_ROWS = 2000; // tổng số dòng mỗi tab (gồm 5 dòng đầu)
export const HEADER_ROW = 5; // 1-based
export const DATA_START_ROW = 6; // 1-based
export const DATA_START_INDEX = DATA_START_ROW - 1; // 0-based cho GridRange
export const LAYOUT_MARKER = "BỐI SAFFRON";

export const PALETTE = {
  brandRed: "#7A1F2B",
  brandRedDark: "#5C1620",
  brandRedLight: "#A33A4A",
  gold: "#C9A227",
  goldSoft: "#F5E3B8",
  goldPale: "#FBF1DC",
  cream: "#FFFDF8",
  bandAlt: "#FBF4E7",
  text: "#1F2937",
  white: "#FFFFFF",
  borderGold: "#E3D0A6",
} as const;

/* ============================================================================
 *  DANH SÁCH CỘT (TRƯỜNG DỮ LIỆU) — thứ tự khớp 1-1 với mapOrderToRow()
 * ========================================================================== */
export const RETAIL_HEADERS = [
  "Mã đơn",
  "Ngày tạo",
  "Nguồn đơn",
  "Sale phụ trách",
  "Ngày giao hàng",
  "Trạng thái thanh toán",
  "Trạng thái đơn hàng",
  "Tên khách hàng",
  "SĐT",
  "Địa chỉ giao",
  "Sản phẩm & Số lượng",
  "Tổng tiền (VNĐ)",
  "Đã cọc / Đã thu (VNĐ)",
  "Còn phải thu (VNĐ)",
  "Lưu ý giao hàng",
  "Ghi chú",
  "Thông tin xuất hóa đơn",
  "File Logo (PDF)",
];

export const CORPORATE_HEADERS = [
  "Mã đơn",
  "Ngày tạo",
  "Nguồn đơn",
  "Sale phụ trách",
  "Ngày giao hàng",
  "Hạn thanh toán",
  "Trạng thái thanh toán",
  "Trạng thái đơn hàng",
  "Tên Công ty",
  "Mã số thuế",
  "Số hợp đồng",
  "Xuất VAT",
  "Người liên hệ",
  "SĐT",
  "Địa chỉ giao",
  "Chi tiết đơn hàng",
  "Tổng giá trị HĐ (VNĐ)",
  "Đã cọc / Đã thu (VNĐ)",
  "Còn phải thu (VNĐ)",
  "Ghi chú",
  "Thông tin xuất hóa đơn",
  "File Logo (PDF)",
];

const RETAIL_WIDTHS = [
  110, 100, 145, 120, 115, 150, 145, 190, 112, 290, 340, 130, 135, 130, 200, 220, 240, 190,
];
const CORPORATE_WIDTHS = [
  110, 100, 145, 120, 115, 115, 150, 145, 220, 115, 130, 105, 170, 112, 290, 340,
  140, 135, 130, 220, 240, 190,
];

export interface KpiSpec {
  label: string;
  formula: string;
  startCol: number; // 0-based, inclusive
  endCol: number; // 0-based, inclusive
}

export interface SheetTabSpec {
  kind: "RETAIL" | "CORPORATE";
  tabName: string;
  title: string;
  subtitle: string;
  headers: string[];
  widths: number[];
  dateCols: number[];
  moneyCols: number[];
  centerCols: number[];
  paymentCol: number;
  statusCol: number;
  deliveryCol: number;
  tabColor: string;
  kpis: KpiSpec[];
}

/** Tạo đặc tả layout cho từng tab (Khach_Le = Cá nhân / Doanh_Nghiep = Doanh nghiệp) */
export function buildTabSpec(kind: "RETAIL" | "CORPORATE", tabName: string): SheetTabSpec {
  const subtitle =
    `${COMPANY_NAME}   •   Trụ sở: ${COMPANY_ADDRESS}   •   Thương hiệu: ${BRAND_NAME}` +
    `   •   Dữ liệu cập nhật tự động realtime từ ${BRAND_NAME} Order Hub`;

  if (kind === "CORPORATE") {
    return {
      kind,
      tabName,
      title: `${BRAND_NAME}   •   SỔ ĐƠN HÀNG TẾT — DOANH NGHIỆP (B2B)`,
      subtitle,
      headers: CORPORATE_HEADERS,
      widths: CORPORATE_WIDTHS,
      dateCols: [1, 4, 5],
      moneyCols: [16, 17, 18],
      centerCols: [0, 1, 4, 5, 6, 7, 9, 11, 13],
      paymentCol: 6,
      statusCol: 7,
      deliveryCol: 4,
      tabColor: PALETTE.brandRed,
      kpis: [
        { label: "TỔNG SỐ ĐƠN", formula: "=COUNTA($A$6:$A)", startCol: 0, endCol: 3 },
        {
          label: "TỔNG GIÁ TRỊ HỢP ĐỒNG (VNĐ)",
          formula: "=SUM(Q6:Q)",
          startCol: 4,
          endCol: 7,
        },
        { label: "ĐÃ THU / ĐÃ CỌC (VNĐ)", formula: "=SUM(R6:R)", startCol: 8, endCol: 11 },
        { label: "CÒN PHẢI THU (VNĐ)", formula: "=SUM(S6:S)", startCol: 12, endCol: 15 },
        {
          // Dùng SUMPRODUCT 1 đối số (không có dấu phẩy) để công thức chạy đúng với mọi locale Google Sheets
          label: "ĐƠN CHƯA GIAO",
          formula:
            '=SUMPRODUCT(($H$6:$H<>"Đã giao hàng")*($H$6:$H<>"Đã hủy")*($A$6:$A<>""))',
          startCol: 16,
          endCol: 19,
        },
      ],
    };
  }

  return {
    kind,
    tabName,
    title: `${BRAND_NAME}   •   SỔ ĐƠN HÀNG TẾT — KHÁCH LẺ (CÁ NHÂN)`,
    subtitle,
    headers: RETAIL_HEADERS,
    widths: RETAIL_WIDTHS,
    dateCols: [1, 4],
    moneyCols: [11, 12, 13],
    centerCols: [0, 1, 4, 5, 6, 8],
    paymentCol: 5,
    statusCol: 6,
    deliveryCol: 4,
    tabColor: PALETTE.gold,
    kpis: [
      { label: "TỔNG SỐ ĐƠN", formula: "=COUNTA($A$6:$A)", startCol: 0, endCol: 3 },
      { label: "TỔNG GIÁ TRỊ ĐƠN (VNĐ)", formula: "=SUM(L6:L)", startCol: 4, endCol: 7 },
      { label: "ĐÃ THU / ĐÃ CỌC (VNĐ)", formula: "=SUM(M6:M)", startCol: 8, endCol: 11 },
      { label: "CÒN PHẢI THU (VNĐ)", formula: "=SUM(N6:N)", startCol: 12, endCol: 15 },
    ],
  };
}

/* ============================================================================
 *  TIỆN ÍCH
 * ========================================================================== */
export function colLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Bọc tên tab trong nháy đơn cho A1 notation (escape nháy đơn bên trong) */
export function quoteTab(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

/** Ngày dạng YYYY-MM-DD theo múi giờ Việt Nam (để Google Sheets hiểu là kiểu Date) */
export function toVnISODate(d: Date | string | null | undefined): string {
  if (!d) return "";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (isNaN(dt.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dt);
}

/** Chống lỗi công thức (chuỗi bắt đầu bằng = + - @) và ép kiểu text cho SĐT */
export function safeText(v: string | null | undefined, opts?: { forceText?: boolean }): string {
  const s = String(v ?? "").replace(/\r\n/g, "\n");
  if (!s.trim()) return "";
  if (opts?.forceText) return `'${s}`;
  if (/^[=+\-@]/.test(s)) return `'${s}`;
  return s;
}

/**
 * Link công khai (tuyệt đối) để mở file logo PDF của đơn hàng.
 * Trả về chuỗi rỗng nếu đơn chưa có file logo hoặc chưa biết URL gốc của app.
 */
export function buildOrderLogoUrl(
  order: Pick<Order, "id" | "logoFileName" | "logoUploadedAt">,
  baseUrl?: string
): string {
  const base = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!order.logoFileName || !base) return "";
  const version = order.logoUploadedAt ? new Date(order.logoUploadedAt).getTime() : 0;
  return `${base}/api/orders/${order.id}/logo?v=${version}`;
}

export interface MapOrderRowOptions {
  /** URL gốc công khai của app, dùng để tạo link file logo PDF trong Sheet */
  logoBaseUrl?: string;
}

/** Map 1 đơn hàng → mảng giá trị đúng thứ tự cột của tab tương ứng */
export function mapOrderToRow(
  order: Order,
  opts?: MapOrderRowOptions
): (string | number)[] {
  const sourceLabel = SOURCE_LABELS[order.source as OrderSource]?.label || order.source;
  const paymentLabel =
    PAYMENT_STATUS_META[order.paymentStatus as PaymentStatus]?.label || order.paymentStatus;
  const statusLabel =
    ORDER_STATUS_META[order.orderStatus as OrderStatus]?.label || order.orderStatus;
  const createdStr = toVnISODate(order.createdAt);
  const deliveryStr = toVnISODate(order.deliveryDate);
  const logoUrl = buildOrderLogoUrl(order, opts?.logoBaseUrl);

  if (order.customerType === "CORPORATE") {
    const notes = [order.deliveryNote, order.notes].filter(Boolean).join(" | ");
    return [
      safeText(order.orderCode, { forceText: true }),
      createdStr,
      sourceLabel,
      safeText(order.salesRep),
      deliveryStr,
      toVnISODate(order.paymentDueDate),
      paymentLabel,
      statusLabel,
      safeText(order.companyName),
      safeText(order.taxCode, { forceText: true }),
      safeText(order.contractNumber, { forceText: true }),
      order.vatIssued ? "Đã xuất VAT" : "Chưa xuất",
      safeText(order.customerName),
      safeText(order.phone, { forceText: true }),
      safeText(order.address),
      safeText(order.itemsSummary),
      order.totalAmount,
      order.depositAmount,
      order.remainingAmount,
      safeText(notes),
      safeText(order.invoiceInfo),
      logoUrl,
    ];
  }

  return [
    safeText(order.orderCode, { forceText: true }),
    createdStr,
    sourceLabel,
    safeText(order.salesRep),
    deliveryStr,
    paymentLabel,
    statusLabel,
    safeText(order.customerName),
    safeText(order.phone, { forceText: true }),
    safeText(order.address),
    safeText(order.itemsSummary),
    order.totalAmount,
    order.depositAmount,
    order.remainingAmount,
    safeText(order.deliveryNote),
    safeText(order.notes),
    safeText(order.invoiceInfo),
    logoUrl,
  ];
}
