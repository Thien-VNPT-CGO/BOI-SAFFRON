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

export type InvoiceBuyerType = "RETAIL" | "CORPORATE";
export type InvoiceFieldSource = "auto" | "manual";

/** Các trường của đơn hàng cần cho việc dựng thông tin xuất hóa đơn */
export interface InvoiceSourceOrder {
  orderCode: string;
  customerType: string;
  source?: string | null;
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
  // Thông tin bên mua nhập tay (đè lên dữ liệu tự động từ đơn hàng)
  invoiceBuyerType?: string | null;
  invoiceBuyerName?: string | null;
  invoiceTaxCode?: string | null;
  invoicePhone?: string | null;
  invoiceAddress?: string | null;
  invoiceEmail?: string | null;
  invoiceContractNumber?: string | null;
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

export interface InvoiceBuyerSources {
  type: InvoiceFieldSource;
  name: InvoiceFieldSource;
  phone: InvoiceFieldSource;
  email: InvoiceFieldSource;
  address: InvoiceFieldSource;
  taxCode: InvoiceFieldSource;
  contractNumber: InvoiceFieldSource;
}

export interface InvoiceBuyer {
  type: InvoiceBuyerType;
  name: string;
  contactName: string;
  phone: string;
  email: string | null;
  address: string | null;
  taxCode: string | null;
  contractNumber: string | null;
  sources: InvoiceBuyerSources;
  hasManualOverrides: boolean;
  /** Nơi lấy dữ liệu tự động: Haravan / Website Bối Saffron / Đơn nội bộ */
  sourceLabel: string;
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
  buyer: InvoiceBuyer;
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

/** Loại khách hàng mặc định (tự động) của hóa đơn dựa trên dữ liệu đơn hàng */
export function getAutoInvoiceBuyerType(
  order: Pick<InvoiceSourceOrder, "customerType" | "companyName" | "taxCode">
): InvoiceBuyerType {
  if (
    order.customerType === "CORPORATE" ||
    Boolean(order.companyName?.trim()) ||
    Boolean(order.taxCode?.trim())
  ) {
    return "CORPORATE";
  }
  return "RETAIL";
}

/** Loại hóa đơn thực tế: ưu tiên lựa chọn nhập tay, sau đó đến dữ liệu tự động */
export function resolveInvoiceBuyerType(
  order: Pick<
    InvoiceSourceOrder,
    "customerType" | "companyName" | "taxCode" | "invoiceBuyerType"
  >
): InvoiceBuyerType {
  if (order.invoiceBuyerType === "CORPORATE" || order.invoiceBuyerType === "RETAIL") {
    return order.invoiceBuyerType;
  }
  return getAutoInvoiceBuyerType(order);
}

/** Nhãn nguồn dữ liệu tự động của đơn hàng */
export function getInvoiceSourceLabel(source: string | null | undefined): string {
  switch (source) {
    case "WEBSITE":
      return "Website Bối Saffron";
    case "HARAVAN_SALE":
    case "FACEBOOK":
      return "Haravan";
    default:
      return "Đơn nội bộ";
  }
}

function cleanText(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}

function resolveField(
  override: string | null | undefined,
  auto: string | null | undefined
): { value: string | null; source: InvoiceFieldSource } {
  const manual = cleanText(override);
  if (manual) return { value: manual, source: "manual" };
  return { value: cleanText(auto), source: "auto" };
}

/**
 * Tự động tổng hợp toàn bộ thông tin xuất hóa đơn từ dữ liệu đơn hàng:
 * - Khách lẻ: Hóa đơn bán hàng (họ tên, SĐT, email, địa chỉ).
 * - Doanh nghiệp: Hóa đơn GTGT (công ty, MST, số hợp đồng, người liên hệ...).
 * - Thông tin bên mua lấy tự động từ Haravan/Website đã đồng bộ về đơn;
 *   trường nào nhập tay (invoice*) sẽ được ưu tiên đè lên dữ liệu tự động.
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
  const autoType = getAutoInvoiceBuyerType(order);
  const manualType =
    order.invoiceBuyerType === "CORPORATE" || order.invoiceBuyerType === "RETAIL"
      ? order.invoiceBuyerType
      : null;
  const buyerType: InvoiceBuyerType = manualType ?? autoType;
  const isCorporate = buyerType === "CORPORATE";
  const issued = Boolean(order.vatIssued);
  const suggestedInvoiceNumber = `BS-${order.orderCode}`;
  const paymentStatusLabel =
    PAYMENT_STATUS_META[order.paymentStatus as PaymentStatus]?.label || order.paymentStatus;
  const orderStatusLabel =
    ORDER_STATUS_META[order.orderStatus as OrderStatus]?.label || order.orderStatus;
  const createdLabel = order.createdAt ? formatDateVN(order.createdAt) : "—";

  // Giá trị tự động lấy từ đơn hàng (đã đồng bộ từ Haravan / Website Bối Saffron)
  const autoBuyerName = isCorporate
    ? cleanText(order.companyName) || cleanText(order.customerName)
    : cleanText(order.customerName);
  const autoTaxCode = isCorporate ? cleanText(order.taxCode) : null;
  const autoPhone = cleanText(order.phone);
  const autoEmail = cleanText(order.customerEmail);
  const autoAddress = cleanText(order.address);
  const autoContractNumber = isCorporate ? cleanText(order.contractNumber) : null;

  const nameRes = resolveField(order.invoiceBuyerName, autoBuyerName);
  const phoneRes = resolveField(order.invoicePhone, autoPhone);
  const emailRes = resolveField(order.invoiceEmail, autoEmail);
  const addressRes = resolveField(order.invoiceAddress, autoAddress);
  const taxRes = isCorporate
    ? resolveField(order.invoiceTaxCode, autoTaxCode)
    : { value: null, source: "auto" as InvoiceFieldSource };
  const contractRes = isCorporate
    ? resolveField(order.invoiceContractNumber, autoContractNumber)
    : { value: null, source: "auto" as InvoiceFieldSource };
  const typeManual = Boolean(manualType);

  const buyerSources: InvoiceBuyerSources = {
    type: typeManual ? "manual" : "auto",
    name: nameRes.source,
    phone: phoneRes.source,
    email: emailRes.source,
    address: addressRes.source,
    taxCode: taxRes.source,
    contractNumber: contractRes.source,
  };
  const hasManualOverrides = Object.values(buyerSources).some((s) => s === "manual");

  const sourceLabel = getInvoiceSourceLabel(order.source);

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
      type: buyerType,
      name: nameRes.value || "",
      contactName: cleanText(order.customerName) || "",
      phone: phoneRes.value || "",
      email: emailRes.value,
      address: addressRes.value,
      taxCode: taxRes.value,
      contractNumber: contractRes.value,
      sources: buyerSources,
      hasManualOverrides,
      sourceLabel,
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
