import { BRAND_NAME, COMPANY_ADDRESS, COMPANY_NAME } from "@/lib/brand";
import {
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
  type OrderStatus,
  type PaymentStatus,
  formatDateVN,
  formatVND,
} from "@/lib/constants";
import {
  parseItemsSummaryFallback,
  parseOrderItemsJson,
  type OrderItem,
} from "@/lib/order-items";

/** Các trường của đơn hàng cần cho việc dựng thông tin xuất hóa đơn */
export interface InvoiceSourceOrder {
  orderCode: string;
  customerType: string;
  customerName: string;
  phone: string;
  address: string | null;
  customerEmail?: string | null;
  itemsSummary: string;
  itemsJson: string | null;
  notes: string | null;
  deliveryNote?: string | null;
  companyName: string | null;
  taxCode: string | null;
  contractNumber: string | null;
  vatIssued: boolean;
  invoiceNumber?: string | null;
  invoiceIssuedAt?: string | null;
  paymentDueDate?: string | null;
  salesRep?: string | null;
  createdByName?: string | null;
  createdByUsername?: string | null;
  totalAmount: number;
  depositAmount: number;
  remainingAmount: number;
  paymentStatus: string;
  orderStatus: string;
  createdAt: string;
}

export interface InvoiceLine {
  stt: number;
  name: string;
  quantity: number;
  price: number;
  amount: number;
  /** Danh sách món con của set/combo (nếu có) */
  setItems: string[];
  extraNote?: string | null;
}

export interface InvoiceData {
  kind: "SALES" | "VAT";
  title: string;
  kindLabel: string;
  orderCode: string;
  seller: {
    companyName: string;
    brandName: string;
    address: string;
    taxCode: string | null;
  };
  buyer: {
    name: string;
    contactName: string;
    phone: string;
    email: string | null;
    address: string | null;
    taxCode: string | null;
    contractNumber: string | null;
  };
  lines: InvoiceLine[];
  subtotal: number;
  totalAmount: number;
  depositAmount: number;
  remainingAmount: number;
  paymentStatusLabel: string;
  orderStatusLabel: string;
  createdAtLabel: string;
  issuedAtLabel: string | null;
  paymentDueDateLabel: string | null;
  invoiceNumber: string | null;
  suggestedInvoiceNumber: string;
  issued: boolean;
  notes: string | null;
  deliveryNote: string | null;
  salesRep: string | null;
  hasStructuredPrice: boolean;
}

/**
 * Tự động tổng hợp toàn bộ thông tin xuất hóa đơn từ dữ liệu đơn hàng:
 * - Khách lẻ: Hóa đơn bán hàng (họ tên, SĐT, email, địa chỉ).
 * - Doanh nghiệp: Hóa đơn GTGT (công ty, MST, số hợp đồng, người liên hệ...).
 * - Hàng hóa, đơn giá, thành tiền, thanh toán, ghi chú...
 */
export function buildInvoiceData(order: InvoiceSourceOrder): InvoiceData {
  const structured = parseOrderItemsJson(order.itemsJson);
  const rawItems: OrderItem[] =
    structured.length > 0 ? structured : parseItemsSummaryFallback(order.itemsSummary);
  const hasStructuredPrice = rawItems.some((it) => it.price > 0);

  const lines: InvoiceLine[] = rawItems.map((item, index) => ({
    stt: index + 1,
    name: item.name,
    quantity: item.quantity,
    price: item.price,
    amount: item.price > 0 ? item.price * item.quantity : 0,
    setItems: (item.setItems || []).map(
      (sub) => `${sub.quantity > 1 ? `${sub.quantity}x ` : ""}${sub.name}`
    ),
    extraNote: item.setNote || null,
  }));

  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0);
  const isCorporate = order.customerType === "CORPORATE";
  const issued = Boolean(order.vatIssued);
  const suggestedInvoiceNumber = `BS-${order.orderCode}`;
  const paymentStatusLabel =
    PAYMENT_STATUS_META[order.paymentStatus as PaymentStatus]?.label || order.paymentStatus;
  const orderStatusLabel =
    ORDER_STATUS_META[order.orderStatus as OrderStatus]?.label || order.orderStatus;
  const createdLabel = order.createdAt ? formatDateVN(order.createdAt) : "—";

  return {
    kind: isCorporate ? "VAT" : "SALES",
    title: isCorporate ? "HÓA ĐƠN GIÁ TRỊ GIA TĂNG" : "HÓA ĐƠN BÁN HÀNG",
    kindLabel: isCorporate ? "Doanh nghiệp (B2B)" : "Khách lẻ",
    orderCode: order.orderCode,
    seller: {
      companyName: COMPANY_NAME,
      brandName: BRAND_NAME,
      address: COMPANY_ADDRESS,
      taxCode: null,
    },
    buyer: {
      name: isCorporate ? order.companyName || order.customerName : order.customerName,
      contactName: order.customerName,
      phone: order.phone || "",
      email: order.customerEmail?.trim() || null,
      address: order.address || null,
      taxCode: isCorporate ? order.taxCode || null : null,
      contractNumber: isCorporate ? order.contractNumber || null : null,
    },
    lines,
    subtotal: subtotal > 0 ? subtotal : order.totalAmount,
    totalAmount: order.totalAmount,
    depositAmount: order.depositAmount,
    remainingAmount: order.remainingAmount,
    paymentStatusLabel,
    orderStatusLabel,
    createdAtLabel: createdLabel,
    issuedAtLabel:
      issued && order.invoiceIssuedAt ? formatDateVN(order.invoiceIssuedAt) : null,
    paymentDueDateLabel: order.paymentDueDate
      ? formatDateVN(order.paymentDueDate)
      : null,
    invoiceNumber: order.invoiceNumber?.trim() || null,
    suggestedInvoiceNumber,
    issued,
    notes: order.notes || null,
    deliveryNote: order.deliveryNote || null,
    salesRep: order.salesRep || order.createdByName || order.createdByUsername || null,
    hasStructuredPrice,
  };
}

export function formatInvoiceMoney(amount: number): string {
  return formatVND(amount);
}
