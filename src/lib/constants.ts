export type CustomerType = "RETAIL" | "CORPORATE";
export type OrderSource = "WEBSITE" | "HARAVAN_SALE" | "FACEBOOK" | "ZALO_B2B" | "OTHER";
export type PaymentStatus = "UNPAID" | "DEPOSITED" | "PAID_FULL" | "COD" | "DEBT";
export type OrderStatus = "NEW" | "CONFIRMED" | "PACKING" | "SHIPPING" | "DELIVERED" | "CANCELLED";

export const SOURCE_LABELS: Record<OrderSource, { label: string; badgeClass: string }> = {
  WEBSITE: {
    label: "Web boisaffron.vn",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  HARAVAN_SALE: {
    label: "Sale Haravan",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  FACEBOOK: {
    label: "Facebook (Zalo Bill)",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
  },
  ZALO_B2B: {
    label: "Hợp đồng Zalo B2B",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  OTHER: {
    label: "Khác",
    badgeClass: "bg-slate-50 text-slate-700 border-slate-200",
  },
};

export const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; badgeClass: string }> = {
  UNPAID: {
    label: "Chưa thanh toán",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
  DEPOSITED: {
    label: "Đã cọc",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  PAID_FULL: {
    label: "Đã TT toàn bộ",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  COD: {
    label: "Thu COD",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  DEBT: {
    label: "Công nợ B2B",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
  },
};

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; badgeClass: string }> = {
  NEW: {
    label: "Mới tiếp nhận",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  CONFIRMED: {
    label: "Đã xác nhận",
    badgeClass: "bg-cyan-50 text-cyan-700 border-cyan-200",
  },
  PACKING: {
    label: "Đang đóng gói",
    badgeClass: "bg-violet-50 text-violet-700 border-violet-200",
  },
  SHIPPING: {
    label: "Đang giao hàng",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
  },
  DELIVERED: {
    label: "Đã giao hàng",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  CANCELLED: {
    label: "Đã hủy",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
};

export function formatVND(amount: number): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount);
}

/** Dung lượng tối đa cho file logo PDF của mỗi đơn hàng (MB) */
export const MAX_LOGO_PDF_MB = 10;

/** Định dạng dung lượng file cho dễ đọc (VD: 512 KB, 1.8 MB) */
export function formatFileSize(bytes: number | null | undefined): string {
  const n = Number(bytes) || 0;
  if (n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

export function formatDateVN(date: Date | string | null | undefined): string {
  if (!date) return "Chưa chốt ngày";
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

export function getDeliveryUrgency(
  deliveryDate: Date | string | null | undefined,
  orderStatus: string
): "OVERDUE" | "TODAY" | "TOMORROW" | "UPCOMING" | "DONE" | "NONE" {
  if (orderStatus === "DELIVERED" || orderStatus === "CANCELLED") return "DONE";
  if (!deliveryDate) return "NONE";

  const target = new Date(deliveryDate);
  target.setHours(0, 0, 0, 0);

  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const diffDays = Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return "OVERDUE";
  if (diffDays === 0) return "TODAY";
  if (diffDays === 1) return "TOMORROW";
  return "UPCOMING";
}
