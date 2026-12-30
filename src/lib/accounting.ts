/**
 * BÁO CÁO DOANH THU CHUẨN KẾ TOÁN (VAS 14 / Thông tư 200 – chế độ kế toán doanh nghiệp)
 *
 * Nguyên tắc ghi nhận:
 *  - Doanh thu bán hàng & cung cấp dịch vụ (TK 511) được ghi nhận khi hàng đã giao
 *    (trạng thái đơn "Đã giao hàng"), theo NGÀY GIAO HÀNG thực tế; không ghi nhận cho đơn hủy.
 *  - Tiền khách đã cọc / trả trước của đơn CHƯA giao là khoản "Khách hàng trả tiền trước"
 *    (TK 131 – dư Có / TK 3387), chưa phải doanh thu.
 *  - Phần còn phải thu của đơn ĐÃ giao là "Phải thu khách hàng" (TK 131 – dư Nợ),
 *    gồm COD thu hộ và công nợ doanh nghiệp.
 *  - Hệ thống chưa theo dõi giá vốn (TK 632) và chi phí (TK 641, TK 642) nên báo cáo
 *    dừng ở chỉ tiêu doanh thu – công nợ – dòng tiền, không tự bịa lợi nhuận.
 *
 * Toàn bộ hàm trong file này là hàm thuần (pure) để dùng chung cho client và kiểm thử.
 */

import type { CustomerType, OrderSource, OrderStatus, PaymentStatus } from "@/lib/constants";
import {
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
  SOURCE_LABELS,
} from "@/lib/constants";

/* ============================================================================
 *  KIỂU DỮ LIỆU ĐẦU VÀO (tương thích SerializedOrder của OrdersDashboard)
 * ========================================================================== */

export interface AccountingOrder {
  id: string;
  orderCode: string;
  customerType: CustomerType;
  source: OrderSource;
  salesRep?: string | null;
  deliveryDate: string | null;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  totalAmount: number;
  depositAmount: number;
  remainingAmount: number;
  customerName: string;
  companyName?: string | null;
  itemsSummary?: string;
  vatIssued?: boolean;
  /** Đơn ảo: bị loại hoàn toàn khỏi doanh thu, công nợ và mọi chỉ tiêu báo cáo */
  isFake?: boolean;
  createdAt: string;
}

/* ============================================================================
 *  MÀU SẮC BIỂU ĐỒ (đồng bộ hệ màu thương hiệu: đỏ rượu vang – vàng saffron)
 * ========================================================================== */

export const SOURCE_COLORS: Record<OrderSource, string> = {
  WEBSITE: "#6366f1",
  HARAVAN_SALE: "#0284c7",
  FACEBOOK: "#2563eb",
  ZALO_B2B: "#d97706",
  OTHER: "#64748b",
};

export const PAYMENT_COLORS: Record<PaymentStatus, string> = {
  PAID_FULL: "#059669",
  COD: "#0ea5e9",
  DEBT: "#7c3aed",
  DEPOSITED: "#d97706",
  UNPAID: "#e11d48",
};

export const CUSTOMER_TYPE_COLORS: Record<CustomerType, string> = {
  RETAIL: "#be123c",
  CORPORATE: "#d97706",
};

export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  RETAIL: "Khách lẻ",
  CORPORATE: "Doanh nghiệp",
};

export const STATUS_COLORS: Record<OrderStatus, string> = {
  NEW: "#64748b",
  CONFIRMED: "#0891b2",
  PACKING: "#7c3aed",
  SHIPPING: "#2563eb",
  DELIVERED: "#059669",
  CANCELLED: "#e11d48",
};

/** Thứ tự hiển thị phễu trạng thái đơn (không gồm Đã hủy) */
export const PIPELINE_STATUSES: OrderStatus[] = [
  "NEW",
  "CONFIRMED",
  "PACKING",
  "SHIPPING",
  "DELIVERED",
];

/* ============================================================================
 *  TIỆN ÍCH NGÀY THÁNG THEO MÚI GIỜ VIỆT NAM (UTC+7)
 * ========================================================================== */

const VN_TZ = "Asia/Ho_Chi_Minh";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Đổi Date/ISO string → khoá ngày YYYY-MM-DD theo giờ Việt Nam */
export function vnDateKey(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: VN_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function formatDateKeyVN(key: string | null | undefined): string {
  if (!key) return "—";
  const [y, m, d] = key.split("-");
  if (!y || !m || !d) return key;
  return `${d}/${m}/${y}`;
}

function ymdKey(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function utcDateFromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function isValidDateKey(key: string | null | undefined): key is string {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const dt = utcDateFromKey(key);
  return dt.toISOString().slice(0, 10) === key;
}

function addDaysKey(key: string, days: number): string {
  const dt = utcDateFromKey(key);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function daysBetweenInclusive(fromKey: string, toKey: string): number {
  return Math.round((utcDateFromKey(toKey).getTime() - utcDateFromKey(fromKey).getTime()) / MS_PER_DAY) + 1;
}

function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function monthBounds(y: number, m: number): { fromKey: string; toKey: string } {
  return { fromKey: ymdKey(y, m, 1), toKey: ymdKey(y, m, lastDayOfMonth(y, m)) };
}

function shiftMonth(y: number, m: number, delta: number): { y: number; m: number } {
  const total = y * 12 + (m - 1) + delta;
  return { y: Math.floor(total / 12), m: (total % 12) + 1 };
}

function monthKeyOf(key: string): string {
  return key.slice(0, 7);
}

function parseMonthKey(key: string): { y: number; m: number } {
  const [y, m] = key.split("-").map(Number);
  return { y, m };
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const { y, m } = parseMonthKey(monthKey);
  const s = shiftMonth(y, m, delta);
  return `${s.y}-${pad2(s.m)}`;
}

function monthDiffInclusive(fromMonthKey: string, toMonthKey: string): number {
  const a = parseMonthKey(fromMonthKey);
  const b = parseMonthKey(toMonthKey);
  return (b.y - a.y) * 12 + (b.m - a.m) + 1;
}

const VN_WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

function dayBucketMeta(key: string): TrendBucket {
  const [y, m, d] = key.split("-").map(Number);
  const wd = VN_WEEKDAYS[utcDateFromKey(key).getUTCDay()];
  return {
    key,
    label: `${pad2(d)}/${pad2(m)}`,
    tooltipLabel: `${wd}, ${pad2(d)}/${pad2(m)}/${y}`,
  };
}

function monthBucketMeta(monthKey: string): TrendBucket {
  const { y, m } = parseMonthKey(monthKey);
  return {
    key: monthKey,
    label: `T${m}/${String(y).slice(-2)}`,
    tooltipLabel: `Tháng ${m}/${y}`,
  };
}

/* ============================================================================
 *  KỲ BÁO CÁO
 * ========================================================================== */

export type ReportPeriodPreset =
  | "ALL"
  | "THIS_MONTH"
  | "LAST_MONTH"
  | "THIS_QUARTER"
  | "THIS_YEAR"
  | "CUSTOM";

export interface ResolvedPeriod {
  preset: ReportPeriodPreset;
  fromKey: string | null;
  toKey: string | null;
  /** Tên kỳ ngắn gọn, vd "Tháng 12/2026" */
  label: string;
  /** Khoảng ngày hiển thị, vd "01/12/2026 – 31/12/2026" */
  rangeLabel: string;
}

export const REPORT_PERIOD_OPTIONS: { value: ReportPeriodPreset; label: string }[] = [
  { value: "ALL", label: "Toàn bộ kỳ" },
  { value: "THIS_MONTH", label: "Tháng này" },
  { value: "LAST_MONTH", label: "Tháng trước" },
  { value: "THIS_QUARTER", label: "Quý này" },
  { value: "THIS_YEAR", label: "Năm nay" },
  { value: "CUSTOM", label: "Tùy chọn" },
];

export function resolveReportPeriod(
  preset: ReportPeriodPreset,
  fromInput?: string | null,
  toInput?: string | null,
  now: Date = new Date()
): ResolvedPeriod {
  const todayKey = vnDateKey(now) || new Date().toISOString().slice(0, 10);
  const [y, m] = todayKey.split("-").map(Number);

  const finish = (fromKey: string | null, toKey: string | null, label: string): ResolvedPeriod => ({
    preset,
    fromKey,
    toKey,
    label,
    rangeLabel:
      fromKey && toKey
        ? `${formatDateKeyVN(fromKey)} – ${formatDateKeyVN(toKey)}`
        : fromKey
        ? `Từ ${formatDateKeyVN(fromKey)}`
        : toKey
        ? `Đến ${formatDateKeyVN(toKey)}`
        : "Toàn bộ kỳ",
  });

  switch (preset) {
    case "THIS_MONTH": {
      const b = monthBounds(y, m);
      return finish(b.fromKey, b.toKey, `Tháng ${m}/${y}`);
    }
    case "LAST_MONTH": {
      const p = shiftMonth(y, m, -1);
      const b = monthBounds(p.y, p.m);
      return finish(b.fromKey, b.toKey, `Tháng ${p.m}/${p.y}`);
    }
    case "THIS_QUARTER": {
      const q = Math.floor((m - 1) / 3) + 1;
      const startMonth = (q - 1) * 3 + 1;
      const endMonth = startMonth + 2;
      return finish(
        ymdKey(y, startMonth, 1),
        ymdKey(y, endMonth, lastDayOfMonth(y, endMonth)),
        `Quý ${q}/${y}`
      );
    }
    case "THIS_YEAR": {
      return finish(ymdKey(y, 1, 1), ymdKey(y, 12, 31), `Năm ${y}`);
    }
    case "CUSTOM": {
      let f = isValidDateKey(fromInput) ? fromInput : null;
      let t = isValidDateKey(toInput) ? toInput : null;
      if (f && t && f > t) [f, t] = [t, f];
      const label =
        f && t
          ? `Tùy chọn`
          : f
          ? "Từ ngày"
          : t
          ? "Đến ngày"
          : "Toàn bộ kỳ";
      return finish(f, t, label);
    }
    case "ALL":
    default:
      return finish(null, null, "Toàn bộ kỳ");
  }
}

/** Kỳ liền trước có cùng độ dài/độ phủ để so sánh tăng trưởng */
export function resolvePreviousPeriod(period: ResolvedPeriod): { fromKey: string; toKey: string } | null {
  switch (period.preset) {
    case "THIS_MONTH":
    case "LAST_MONTH": {
      if (!period.fromKey) return null;
      const { y, m } = parseMonthKey(monthKeyOf(period.fromKey));
      const p = shiftMonth(y, m, -1);
      return monthBounds(p.y, p.m);
    }
    case "THIS_QUARTER": {
      if (!period.fromKey) return null;
      const { y, m } = parseMonthKey(monthKeyOf(period.fromKey));
      const q = Math.floor((m - 1) / 3); // 0..3
      const prevQ = q - 1;
      const py = prevQ < 0 ? y - 1 : y;
      const pq = (prevQ + 4) % 4;
      const startMonth = pq * 3 + 1;
      const endMonth = startMonth + 2;
      return {
        fromKey: ymdKey(py, startMonth, 1),
        toKey: ymdKey(py, endMonth, lastDayOfMonth(py, endMonth)),
      };
    }
    case "THIS_YEAR": {
      if (!period.fromKey) return null;
      const y = Number(period.fromKey.slice(0, 4));
      return { fromKey: ymdKey(y - 1, 1, 1), toKey: ymdKey(y - 1, 12, 31) };
    }
    case "CUSTOM": {
      if (!period.fromKey || !period.toKey) return null;
      const len = daysBetweenInclusive(period.fromKey, period.toKey);
      const toKey = addDaysKey(period.fromKey, -1);
      const fromKey = addDaysKey(toKey, -(len - 1));
      return { fromKey, toKey };
    }
    case "ALL":
    default:
      return null;
  }
}

/* ============================================================================
 *  KẾT QUẢ BÁO CÁO
 * ========================================================================== */

export interface TrendBucket {
  key: string;
  label: string;
  tooltipLabel: string;
}

export interface TrendPoint extends TrendBucket {
  revenue: number;
  collected: number;
  orders: number;
}

export interface RevenueGroup {
  key: string;
  label: string;
  color: string;
  revenue: number;
  orders: number;
  /** Tỷ trọng trên tổng doanh thu ghi nhận trong kỳ (0..1) */
  share: number;
}

export interface PipelineStage {
  status: OrderStatus;
  label: string;
  color: string;
  count: number;
  value: number;
  collected: number;
}

export interface TopOrderRow {
  id: string;
  orderCode: string;
  customerName: string;
  companyName: string | null;
  customerType: CustomerType;
  source: OrderSource;
  sourceLabel: string;
  deliveryDate: string | null;
  totalAmount: number;
  collected: number;
  receivable: number;
  paymentStatus: PaymentStatus;
  paymentLabel: string;
}

export interface TopCustomerRow {
  name: string;
  customerType: CustomerType;
  orders: number;
  revenue: number;
  share: number;
}

export interface MonthlyBreakdownRow {
  monthKey: string;
  label: string;
  orders: number;
  revenue: number;
  collected: number;
  receivable: number;
  retailRevenue: number;
  corporateRevenue: number;
  share: number;
}

export interface PlRow {
  code: string;
  label: string;
  account: string;
  period: number;
  cumulative: number;
  formula?: string;
  note?: string;
  highlight?: boolean;
}

export interface BalanceRow {
  code: string;
  label: string;
  account: string;
  value: number;
  note: string;
  tone: "rose" | "amber" | "sky" | "slate";
}

export interface RevenueKpis {
  /** Doanh thu ghi nhận trong kỳ (TK 511) */
  recognizedRevenue: number;
  recognizedOrders: number;
  /** Doanh thu ghi nhận lũy kế toàn bộ kỳ dữ liệu */
  recognizedRevenueAllTime: number;
  /** Tiền đã thu (cọc + thanh toán) gắn với các đơn đã giao trong kỳ */
  collectedInPeriod: number;
  collectedAllTime: number;
  /** Tỷ lệ thu tiền của doanh thu trong kỳ (0..1) */
  collectionRate: number;
  /** Số dư hiện tại: còn phải thu của các đơn đã giao (TK 131 – Nợ) */
  receivablesCurrent: number;
  receivablesOrders: number;
  /** Số dư hiện tại: khách trả trước của các đơn chưa giao, chưa hủy (TK 131 – Có / 3387) */
  customerAdvancesCurrent: number;
  customerAdvancesOrders: number;
  /** Giá trị các đơn chưa giao, chưa hủy (đang xử lý) */
  backlogValue: number;
  backlogOrders: number;
  /** Doanh thu kỳ liền trước (nếu có) */
  previousRevenue: number | null;
  /** % tăng/giảm so với kỳ trước; null nếu không so sánh được */
  revenueGrowthPct: number | null;
  avgOrderValue: number;
  cancellationsCount: number;
  cancellationsValue: number;
  retailRevenue: number;
  retailOrders: number;
  corporateRevenue: number;
  corporateOrders: number;
  retailShare: number;
  corporateShare: number;
  vatIssuedCount: number;
  vatIssuedRevenue: number;
  /** Đơn đã giao nhưng thiếu ngày giao hàng (phải dùng ngày tạo đơn để ghi nhận) */
  undatedDeliveredCount: number;
  totalOrdersCount: number;
  cancelledOrdersCount: number;
}

export interface RevenueReportData {
  period: ResolvedPeriod;
  previousPeriodLabel: string | null;
  generatedAt: string;
  kpis: RevenueKpis;
  trend: TrendPoint[];
  trendGranularity: "day" | "month";
  bySource: RevenueGroup[];
  byPayment: RevenueGroup[];
  byCustomerType: RevenueGroup[];
  pipeline: PipelineStage[];
  topOrders: TopOrderRow[];
  topCustomers: TopCustomerRow[];
  monthlyBreakdown: MonthlyBreakdownRow[];
  pl: PlRow[];
  balance: BalanceRow[];
}

/* ============================================================================
 *  HÀM TÍNH BÁO CÁO
 * ========================================================================== */

function roundMoney(value: number): number {
  return Math.round(Number.isFinite(value) ? value : 0);
}

function clampMoney(value: number): number {
  return Math.max(0, roundMoney(value));
}

export function isRecognizedRevenueOrder(order: AccountingOrder): boolean {
  return order.orderStatus === "DELIVERED";
}

/** Ngày ghi nhận doanh thu: ngày giao hàng, thiếu thì lấy ngày tạo đơn */
export function getRevenueRecognitionKey(order: AccountingOrder): string | null {
  return vnDateKey(order.deliveryDate) || vnDateKey(order.createdAt);
}

function inRange(key: string | null, fromKey: string | null, toKey: string | null): boolean {
  if (!key) return false;
  if (fromKey && key < fromKey) return false;
  if (toKey && key > toKey) return false;
  return true;
}

function shareOf(value: number, total: number): number {
  return total > 0 ? value / total : 0;
}

function buildBuckets(
  period: ResolvedPeriod,
  orders: AccountingOrder[],
  todayKey: string
): { buckets: TrendBucket[]; granularity: "day" | "month" } {
  const buildDays = (fromKey: string, toKey: string): TrendBucket[] => {
    const list: TrendBucket[] = [];
    let cur = fromKey;
    let guard = 0;
    while (cur <= toKey && guard < 400) {
      list.push(dayBucketMeta(cur));
      cur = addDaysKey(cur, 1);
      guard++;
    }
    return list;
  };

  const buildMonths = (fromMonthKey: string, toMonthKey: string): TrendBucket[] => {
    const list: TrendBucket[] = [];
    let cur = fromMonthKey;
    let guard = 0;
    while (cur <= toMonthKey && guard < 120) {
      list.push(monthBucketMeta(cur));
      cur = shiftMonthKey(cur, 1);
      guard++;
    }
    return list;
  };

  const dataKeys: string[] = [];
  for (const o of orders) {
    const rec = getRevenueRecognitionKey(o);
    if (rec) dataKeys.push(rec);
    const created = vnDateKey(o.createdAt);
    if (created) dataKeys.push(created);
  }
  dataKeys.sort();

  switch (period.preset) {
    case "THIS_MONTH":
    case "LAST_MONTH": {
      if (period.fromKey && period.toKey) {
        return { buckets: buildDays(period.fromKey, period.toKey), granularity: "day" };
      }
      break;
    }
    case "THIS_QUARTER":
    case "THIS_YEAR": {
      if (period.fromKey && period.toKey) {
        return {
          buckets: buildMonths(monthKeyOf(period.fromKey), monthKeyOf(period.toKey)),
          granularity: "month",
        };
      }
      break;
    }
    case "CUSTOM": {
      if (period.fromKey && period.toKey) {
        const span = daysBetweenInclusive(period.fromKey, period.toKey);
        if (span <= 45) {
          return { buckets: buildDays(period.fromKey, period.toKey), granularity: "day" };
        }
        return {
          buckets: buildMonths(monthKeyOf(period.fromKey), monthKeyOf(period.toKey)),
          granularity: "month",
        };
      }
      break;
    }
    case "ALL":
    default:
      break;
  }

  // ALL (hoặc CUSTOM thiếu mốc): trải theo tháng từ dữ liệu sớm nhất → hiện tại / tương lai gần nhất
  const earliest = dataKeys[0] || todayKey;
  const latest = dataKeys[dataKeys.length - 1] || todayKey;
  const minKey = earliest < todayKey ? earliest : todayKey;
  const maxKey = latest > todayKey ? latest : todayKey;
  let fromMonth = monthKeyOf(minKey);
  const toMonth = monthKeyOf(maxKey);
  const span = monthDiffInclusive(fromMonth, toMonth);
  if (span < 6) {
    fromMonth = shiftMonthKey(toMonth, -5);
  } else if (span > 24) {
    fromMonth = shiftMonthKey(toMonth, -23);
  }
  return { buckets: buildMonths(fromMonth, toMonth), granularity: "month" };
}

export function buildRevenueReport(
  orders: AccountingOrder[],
  options: { preset: ReportPeriodPreset; from?: string | null; to?: string | null; now?: Date }
): RevenueReportData {
  // Đơn ảo không được tính vào doanh thu, công nợ, phễu trạng thái hay bất kỳ chỉ tiêu nào.
  orders = orders.filter((order) => !order.isFake);
  const now = options.now || new Date();
  const period = resolveReportPeriod(options.preset, options.from, options.to, now);
  const todayKey = vnDateKey(now) || new Date().toISOString().slice(0, 10);
  const prevPeriod = resolvePreviousPeriod(period);

  // ---- Phân loại đơn ----
  const cancelled = orders.filter((o) => o.orderStatus === "CANCELLED");
  const delivered = orders.filter((o) => o.orderStatus === "DELIVERED");
  const active = orders.filter((o) => o.orderStatus !== "CANCELLED" && o.orderStatus !== "DELIVERED");

  const recognized = delivered.filter((o) =>
    inRange(getRevenueRecognitionKey(o), period.fromKey, period.toKey)
  );

  // ---- Chỉ tiêu doanh thu trong kỳ ----
  const recognizedRevenue = clampMoney(sumBy(recognized, (o) => o.totalAmount));
  const collectedInPeriod = clampMoney(sumBy(recognized, (o) => o.depositAmount));
  const recognizedAllTime = clampMoney(sumBy(delivered, (o) => o.totalAmount));
  const collectedAllTime = clampMoney(sumBy(delivered, (o) => o.depositAmount));

  // ---- Số dư hiện tại ----
  const receivablesCurrent = clampMoney(sumBy(delivered, (o) => o.remainingAmount));
  const receivablesOrders = delivered.filter((o) => o.remainingAmount > 0).length;
  const customerAdvancesCurrent = clampMoney(sumBy(active, (o) => o.depositAmount));
  const customerAdvancesOrders = active.filter((o) => o.depositAmount > 0).length;
  const backlogValue = clampMoney(sumBy(active, (o) => o.totalAmount));

  // ---- So sánh kỳ trước ----
  let previousRevenue: number | null = null;
  let previousPeriodLabel: string | null = null;
  if (prevPeriod) {
    previousRevenue = clampMoney(
      sumBy(
        delivered.filter((o) => inRange(getRevenueRecognitionKey(o), prevPeriod.fromKey, prevPeriod.toKey)),
        (o) => o.totalAmount
      )
    );
    previousPeriodLabel = `${formatDateKeyVN(prevPeriod.fromKey)} – ${formatDateKeyVN(prevPeriod.toKey)}`;
  }
  const revenueGrowthPct =
    previousRevenue !== null && previousRevenue > 0
      ? ((recognizedRevenue - previousRevenue) / previousRevenue) * 100
      : null;

  // ---- Hủy đơn trong kỳ (theo ngày tạo đơn) ----
  const cancelledInPeriod = cancelled.filter((o) =>
    inRange(vnDateKey(o.createdAt), period.fromKey, period.toKey)
  );

  // ---- Theo loại khách ----
  const retail = recognized.filter((o) => o.customerType === "RETAIL");
  const corporate = recognized.filter((o) => o.customerType === "CORPORATE");
  const retailRevenue = clampMoney(sumBy(retail, (o) => o.totalAmount));
  const corporateRevenue = clampMoney(sumBy(corporate, (o) => o.totalAmount));

  // ---- VAT ----
  const vatOrders = recognized.filter((o) => o.vatIssued);

  const kpis: RevenueKpis = {
    recognizedRevenue,
    recognizedOrders: recognized.length,
    recognizedRevenueAllTime: recognizedAllTime,
    collectedInPeriod,
    collectedAllTime,
    collectionRate: shareOf(collectedInPeriod, recognizedRevenue),
    receivablesCurrent,
    receivablesOrders,
    customerAdvancesCurrent,
    customerAdvancesOrders,
    backlogValue,
    backlogOrders: active.length,
    previousRevenue,
    revenueGrowthPct,
    avgOrderValue: recognized.length > 0 ? recognizedRevenue / recognized.length : 0,
    cancellationsCount: cancelledInPeriod.length,
    cancellationsValue: clampMoney(sumBy(cancelledInPeriod, (o) => o.totalAmount)),
    retailRevenue,
    retailOrders: retail.length,
    corporateRevenue,
    corporateOrders: corporate.length,
    retailShare: shareOf(retailRevenue, recognizedRevenue),
    corporateShare: shareOf(corporateRevenue, recognizedRevenue),
    vatIssuedCount: vatOrders.length,
    vatIssuedRevenue: clampMoney(sumBy(vatOrders, (o) => o.totalAmount)),
    undatedDeliveredCount: recognized.filter((o) => !vnDateKey(o.deliveryDate)).length,
    totalOrdersCount: orders.length,
    cancelledOrdersCount: cancelled.length,
  };

  // ---- Xu hướng doanh thu & tiền thu ----
  const { buckets, granularity: trendGranularity } = buildBuckets(period, orders, todayKey);
  const bucketMap = new Map<string, TrendPoint>();
  for (const b of buckets) {
    bucketMap.set(b.key, { ...b, revenue: 0, collected: 0, orders: 0 });
  }
  for (const o of recognized) {
    const recKey = getRevenueRecognitionKey(o);
    if (!recKey) continue;
    const key = trendGranularity === "day" ? recKey : monthKeyOf(recKey);
    const point = bucketMap.get(key);
    if (!point) continue;
    point.revenue += Math.max(0, Number(o.totalAmount) || 0);
    point.collected += Math.max(0, Number(o.depositAmount) || 0);
    point.orders += 1;
  }
  const trend = [...bucketMap.values()].map((p) => ({
    ...p,
    revenue: roundMoney(p.revenue),
    collected: roundMoney(p.collected),
  }));

  // ---- Cơ cấu theo kênh bán ----
  const bySourceMap = new Map<OrderSource, { revenue: number; orders: number }>();
  for (const o of recognized) {
    const cur = bySourceMap.get(o.source) || { revenue: 0, orders: 0 };
    cur.revenue += Math.max(0, Number(o.totalAmount) || 0);
    cur.orders += 1;
    bySourceMap.set(o.source, cur);
  }
  const bySource: RevenueGroup[] = [...bySourceMap.entries()]
    .map(([source, v]) => ({
      key: source,
      label: SOURCE_LABELS[source]?.label || source,
      color: SOURCE_COLORS[source] || "#64748b",
      revenue: roundMoney(v.revenue),
      orders: v.orders,
      share: shareOf(v.revenue, recognizedRevenue),
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // ---- Cơ cấu theo hình thức thanh toán (đơn đã ghi nhận doanh thu) ----
  const byPaymentMap = new Map<PaymentStatus, { revenue: number; orders: number }>();
  for (const o of recognized) {
    const cur = byPaymentMap.get(o.paymentStatus) || { revenue: 0, orders: 0 };
    cur.revenue += Math.max(0, Number(o.totalAmount) || 0);
    cur.orders += 1;
    byPaymentMap.set(o.paymentStatus, cur);
  }
  const byPayment: RevenueGroup[] = [...byPaymentMap.entries()]
    .map(([status, v]) => ({
      key: status,
      label: PAYMENT_STATUS_META[status]?.label || status,
      color: PAYMENT_COLORS[status] || "#64748b",
      revenue: roundMoney(v.revenue),
      orders: v.orders,
      share: shareOf(v.revenue, recognizedRevenue),
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // ---- Cơ cấu khách lẻ / doanh nghiệp ----
  const byCustomerType: RevenueGroup[] = [
    {
      key: "RETAIL",
      label: CUSTOMER_TYPE_LABELS.RETAIL,
      color: CUSTOMER_TYPE_COLORS.RETAIL,
      revenue: retailRevenue,
      orders: retail.length,
      share: kpis.retailShare,
    },
    {
      key: "CORPORATE",
      label: CUSTOMER_TYPE_LABELS.CORPORATE,
      color: CUSTOMER_TYPE_COLORS.CORPORATE,
      revenue: corporateRevenue,
      orders: corporate.length,
      share: kpis.corporateShare,
    },
  ];

  // ---- Phễu trạng thái đơn (toàn bộ đơn chưa hủy, số liệu hiện tại) ----
  const pipeline: PipelineStage[] = PIPELINE_STATUSES.map((status) => {
    const list = orders.filter((o) => o.orderStatus === status);
    return {
      status,
      label: ORDER_STATUS_META[status]?.label || status,
      color: STATUS_COLORS[status],
      count: list.length,
      value: clampMoney(sumBy(list, (o) => o.totalAmount)),
      collected: clampMoney(sumBy(list, (o) => o.depositAmount)),
    };
  });

  // ---- Top đơn hàng giá trị cao trong kỳ ----
  const topOrders: TopOrderRow[] = [...recognized]
    .sort((a, b) => b.totalAmount - a.totalAmount)
    .slice(0, 6)
    .map((o) => ({
      id: o.id,
      orderCode: o.orderCode,
      customerName: o.customerName,
      companyName: o.companyName?.trim() || null,
      customerType: o.customerType,
      source: o.source,
      sourceLabel: SOURCE_LABELS[o.source]?.label || o.source,
      deliveryDate: o.deliveryDate,
      totalAmount: roundMoney(o.totalAmount),
      collected: roundMoney(o.depositAmount),
      receivable: roundMoney(o.remainingAmount),
      paymentStatus: o.paymentStatus,
      paymentLabel: PAYMENT_STATUS_META[o.paymentStatus]?.label || o.paymentStatus,
    }));

  // ---- Top khách hàng / doanh nghiệp ----
  const custMap = new Map<string, { customerType: CustomerType; orders: number; revenue: number }>();
  for (const o of recognized) {
    const name = (o.companyName?.trim() || o.customerName || "Khách lẻ").trim();
    const key = `${o.customerType}|${name.toLowerCase()}`;
    const cur = custMap.get(key) || { customerType: o.customerType, orders: 0, revenue: 0 };
    cur.orders += 1;
    cur.revenue += Math.max(0, Number(o.totalAmount) || 0);
    custMap.set(key, cur);
  }
  const topCustomers: TopCustomerRow[] = [...custMap.entries()]
    .map(([key, v]) => ({
      name: key.split("|").slice(1).join("|"),
      customerType: v.customerType,
      orders: v.orders,
      revenue: roundMoney(v.revenue),
      share: shareOf(v.revenue, recognizedRevenue),
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6)
    .map((row) => ({ ...row, name: displayCustomerName(row.name, recognized) }));

  // ---- Bảng kê doanh thu theo tháng (trong kỳ) ----
  const monthMap = new Map<
    string,
    {
      orders: number;
      revenue: number;
      collected: number;
      receivable: number;
      retailRevenue: number;
      corporateRevenue: number;
    }
  >();
  for (const o of recognized) {
    const recKey = getRevenueRecognitionKey(o);
    if (!recKey) continue;
    const mk = monthKeyOf(recKey);
    const cur = monthMap.get(mk) || {
      orders: 0,
      revenue: 0,
      collected: 0,
      receivable: 0,
      retailRevenue: 0,
      corporateRevenue: 0,
    };
    const amount = Math.max(0, Number(o.totalAmount) || 0);
    cur.orders += 1;
    cur.revenue += amount;
    cur.collected += Math.max(0, Number(o.depositAmount) || 0);
    cur.receivable += Math.max(0, Number(o.remainingAmount) || 0);
    if (o.customerType === "CORPORATE") cur.corporateRevenue += amount;
    else cur.retailRevenue += amount;
    monthMap.set(mk, cur);
  }
  const monthlyBreakdown: MonthlyBreakdownRow[] = [...monthMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([mk, v]) => {
      const { y, m } = parseMonthKey(mk);
      return {
        monthKey: mk,
        label: `Tháng ${m}/${y}`,
        orders: v.orders,
        revenue: roundMoney(v.revenue),
        collected: roundMoney(v.collected),
        receivable: roundMoney(v.receivable),
        retailRevenue: roundMoney(v.retailRevenue),
        corporateRevenue: roundMoney(v.corporateRevenue),
        share: shareOf(v.revenue, recognizedRevenue),
      };
    });

  // ---- Báo cáo kết quả doanh thu (mẫu rút gọn) ----
  const pl: PlRow[] = [
    {
      code: "01",
      label: "Doanh thu bán hàng và cung cấp dịch vụ",
      account: "TK 511",
      period: recognizedRevenue,
      cumulative: recognizedAllTime,
      note: "Giá trị các đơn ở trạng thái “Đã giao hàng”, ghi nhận theo ngày giao hàng thực tế; không gồm đơn đã hủy.",
    },
    {
      code: "02",
      label: "Các khoản giảm trừ doanh thu",
      account: "TK 521",
      period: 0,
      cumulative: 0,
      note: "Chiết khấu thương mại, giảm giá hàng bán, hàng bán bị trả lại — hệ thống chưa phát sinh dữ liệu.",
    },
    {
      code: "10",
      label: "Doanh thu thuần về bán hàng và cung cấp dịch vụ",
      account: "TK 511",
      period: recognizedRevenue,
      cumulative: recognizedAllTime,
      formula: "= 01 − 02",
      note: "Doanh thu thuần dùng để lập Báo cáo kết quả hoạt động kinh doanh.",
      highlight: true,
    },
  ];

  const balance: BalanceRow[] = [
    {
      code: "20",
      label: "Phải thu khách hàng (còn phải thu của đơn đã giao)",
      account: "TK 131 – dư Nợ",
      value: receivablesCurrent,
      note: "Gồm tiền COD thu hộ và công nợ doanh nghiệp của các đơn đã giao hàng.",
      tone: "rose",
    },
    {
      code: "21",
      label: "Khách hàng trả tiền trước / Doanh thu chưa thực hiện",
      account: "TK 131 – dư Có / TK 3387",
      value: customerAdvancesCurrent,
      note: "Tiền khách đã cọc / trả trước của các đơn chưa giao, chưa hủy — chưa ghi nhận doanh thu.",
      tone: "amber",
    },
    {
      code: "22",
      label: "Giá trị đơn hàng đang xử lý (chưa giao, chưa hủy)",
      account: "Theo dõi ngoại bảng",
      value: backlogValue,
      note: "Tổng giá trị các đơn đang xử lý — sẽ ghi nhận doanh thu khi giao hàng thành công.",
      tone: "sky",
    },
    {
      code: "23",
      label: "Tiền đã thu của doanh thu ghi nhận trong kỳ",
      account: "TK 111, 112",
      value: collectedInPeriod,
      note: "Phần đã cọc / đã thanh toán của các đơn đã giao trong kỳ (hệ thống chưa lưu ngày thu từng giao dịch).",
      tone: "slate",
    },
  ];

  return {
    period,
    previousPeriodLabel,
    generatedAt: now.toISOString(),
    kpis,
    trend,
    trendGranularity,
    bySource,
    byPayment,
    byCustomerType,
    pipeline,
    topOrders,
    topCustomers,
    monthlyBreakdown,
    pl,
    balance,
  };
}

function sumBy<T>(list: T[], getValue: (item: T) => number): number {
  let total = 0;
  for (const item of list) {
    const v = Number(getValue(item)) || 0;
    if (Number.isFinite(v)) total += v;
  }
  return total;
}

function displayCustomerName(key: string, recognized: AccountingOrder[]): string {
  for (const o of recognized) {
    const name = (o.companyName?.trim() || o.customerName || "Khách lẻ").trim();
    if (name.toLowerCase() === key) return name;
  }
  return key;
}

/* ============================================================================
 *  ĐỊNH DẠNG SỐ & XUẤT CSV
 * ========================================================================== */

/** Rút gọn số tiền VNĐ cho nhãn biểu đồ: 1,2 tỷ / 980 tr / 250 ng */
export function formatVNDShort(value: number): string {
  const v = Number(value) || 0;
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) {
    return `${(v / 1_000_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${(v / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tr`;
  }
  if (abs >= 1_000) {
    return `${(v / 1_000).toLocaleString("vi-VN", { maximumFractionDigits: 0 })} ng`;
  }
  return v.toLocaleString("vi-VN", { maximumFractionDigits: 0 });
}

/** Định dạng số tiền đầy đủ dùng dấu chấm phân cách nghìn (không kèm ký hiệu tiền tệ) */
export function formatNumberVN(value: number): string {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(Math.round(Number(value) || 0));
}

export function formatPercentVN(ratio: number, digits = 1): string {
  const v = Number(ratio) || 0;
  return `${(v * 100).toLocaleString("vi-VN", { minimumFractionDigits: 0, maximumFractionDigits: digits })}%`;
}

function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[;"\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function csvLine(cells: (string | number | null | undefined)[]): string {
  return cells.map(csvCell).join(";");
}

export function buildRevenueReportCsv(report: RevenueReportData): string {
  const { period, kpis, pl, balance, bySource, byPayment, monthlyBreakdown, trend } = report;
  const lines: string[] = [];

  lines.push(csvLine(["BÁO CÁO DOANH THU & CÔNG NỢ (CHUẨN KẾ TOÁN)"]));
  lines.push(csvLine(["Công ty", "CÔNG TY TNHH UNIQUE&NICHE GROUP"]));
  lines.push(csvLine(["Thương hiệu", "BỐI SAFFRON"]));
  lines.push(csvLine(["Kỳ báo cáo", period.label]));
  lines.push(csvLine(["Khoảng thời gian", period.rangeLabel]));
  lines.push(csvLine(["Ngày lập báo cáo", formatDateKeyVN(vnDateKey(report.generatedAt))]));
  lines.push(csvLine(["Đơn vị tính", "VNĐ"]));
  lines.push("");

  lines.push(csvLine(["CHỈ TIÊU DOANH THU", "Mã", "Tài khoản", "Kỳ báo cáo", "Lũy kế"]));
  for (const row of pl) {
    lines.push(csvLine([row.label, row.code, row.account, row.period, row.cumulative]));
  }
  lines.push("");

  lines.push(csvLine(["CÂN ĐỐI DOANH THU & CÔNG NỢ", "Mã", "Tài khoản", "Giá trị", "Ghi chú"]));
  for (const row of balance) {
    lines.push(csvLine([row.label, row.code, row.account, row.value, row.note]));
  }
  lines.push("");

  lines.push(csvLine(["CHỈ TIÊU PHÂN TÍCH", "Giá trị"]));
  lines.push(csvLine(["Số đơn ghi nhận doanh thu trong kỳ", kpis.recognizedOrders]));
  lines.push(csvLine(["Giá trị trung bình mỗi đơn (VNĐ)", Math.round(kpis.avgOrderValue)]));
  lines.push(csvLine(["Tỷ lệ thu tiền của doanh thu trong kỳ (%)", (kpis.collectionRate * 100).toFixed(1)]));
  lines.push(csvLine(["Doanh thu khách lẻ (VNĐ)", kpis.retailRevenue]));
  lines.push(csvLine(["Doanh thu doanh nghiệp (VNĐ)", kpis.corporateRevenue]));
  lines.push(csvLine(["Đơn hủy trong kỳ (theo ngày tạo đơn)", kpis.cancellationsCount]));
  lines.push(csvLine(["Giá trị đơn hủy trong kỳ (VNĐ)", kpis.cancellationsValue]));
  lines.push("");

  lines.push(csvLine(["DOANH THU THEO KÊNH BÁN", "Số đơn", "Doanh thu (VNĐ)", "Tỷ trọng (%)"]));
  for (const g of bySource) {
    lines.push(csvLine([g.label, g.orders, g.revenue, (g.share * 100).toFixed(1)]));
  }
  lines.push("");

  lines.push(csvLine(["CƠ CẤU THANH TOÁN ĐƠN ĐÃ GIAO", "Số đơn", "Doanh thu (VNĐ)", "Tỷ trọng (%)"]));
  for (const g of byPayment) {
    lines.push(csvLine([g.label, g.orders, g.revenue, (g.share * 100).toFixed(1)]));
  }
  lines.push("");

  lines.push(
    csvLine([
      "BẢNG KÊ DOANH THU THEO THÁNG",
      "Số đơn",
      "Doanh thu (VNĐ)",
      "Đã thu (VNĐ)",
      "Còn phải thu (VNĐ)",
      "Khách lẻ (VNĐ)",
      "Doanh nghiệp (VNĐ)",
      "Tỷ trọng (%)",
    ])
  );
  for (const m of monthlyBreakdown) {
    lines.push(
      csvLine([
        m.label,
        m.orders,
        m.revenue,
        m.collected,
        m.receivable,
        m.retailRevenue,
        m.corporateRevenue,
        (m.share * 100).toFixed(1),
      ])
    );
  }
  lines.push("");

  lines.push(
    csvLine([
      `XU HƯỚNG DOANH THU (${report.trendGranularity === "day" ? "THEO NGÀY" : "THEO THÁNG"})`,
      "Số đơn",
      "Doanh thu ghi nhận (VNĐ)",
      "Tiền đã thu (VNĐ)",
    ])
  );
  for (const p of trend) {
    lines.push(csvLine([p.tooltipLabel, p.orders, p.revenue, p.collected]));
  }

  return lines.join("\r\n");
}
