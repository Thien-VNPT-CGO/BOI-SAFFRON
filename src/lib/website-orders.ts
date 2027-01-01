import { createHash } from "node:crypto";
import type { Order } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { syncOrderToGoogleSheet } from "@/lib/google-sheets";
import { notifyOrdersChanged } from "@/lib/order-events";
import {
  parseItemsSummaryFallback,
  parseOrderItemsJson,
  serializeOrderItems,
  type OrderItem,
} from "@/lib/order-items";
import { extractInvoiceInfoFromText } from "@/lib/invoice-extract";

/* ============================================================================
 *  KẾT NỐI WEBSITE QUẢN TRỊ BOISAFFRON.VN (REALTIME POLLING)
 *
 *  - Đăng nhập bằng tài khoản quản trị website (lưu phía server, không trả về client).
 *  - Đọc trang danh sách đơn hàng mới nhất, phát hiện đơn mới / đơn có thay đổi,
 *    chỉ tải trang chi tiết cho các đơn đó rồi ghi vào bảng Order (nguồn WEBSITE).
 *  - Sau khi lưu, tự động đẩy sang Google Sheets qua syncOrderToGoogleSheet().
 *  - Không ghi/sửa/xóa bất kỳ dữ liệu nào trên website; chỉ đọc.
 *
 *  Lưu ý: website không có webhook/API công khai nên "realtime" = tự động kiểm tra
 *  theo chu kỳ (mặc định 60 giây, tối thiểu 30 giây).
 * ========================================================================== */

export const WEBSITE_SETTING_KEYS = {
  adminUrl: "WEBSITE_ADMIN_URL",
  username: "WEBSITE_ADMIN_USERNAME",
  password: "WEBSITE_ADMIN_PASSWORD",
  pollIntervalSeconds: "WEBSITE_POLL_INTERVAL_SECONDS",
  autoSync: "WEBSITE_AUTO_SYNC",
  snapshots: "WEBSITE_ORDER_SNAPSHOTS_JSON",
  lastSync: "WEBSITE_LAST_SYNC_STATE",
} as const;

export const DEFAULT_WEBSITE_ADMIN_URL = "https://boisaffron.vn/@admin/";
export const DEFAULT_WEBSITE_POLL_INTERVAL_SECONDS = 60;
export const MIN_WEBSITE_POLL_INTERVAL_SECONDS = 30;
export const MAX_WEBSITE_POLL_INTERVAL_SECONDS = 3600;
export const WEBSITE_EXTERNAL_ID_PREFIX = "website:";

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

export type WebsiteSyncStatus = "SUCCESS" | "PARTIAL" | "FAILED";

export interface WebsiteConfig {
  adminUrl: string;
  username: string;
  password: string;
  pollIntervalSeconds: number;
  autoSync: boolean;
}

export interface WebsiteLastSyncState {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: WebsiteSyncStatus | null;
  lastMessage: string;
  checked: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  /** Số đơn cũ được bổ sung lại ảnh/chi tiết sản phẩm trong lần đồng bộ này */
  itemsBackfilled?: number;
  totalOrders: number | null;
  durationMs: number;
  /** Số trang danh sách đơn đã quét trong lần đồng bộ gần nhất */
  pagesScanned?: number;
  /** Trang tiếp theo trong vòng quét luân phiên các trang cũ (bắt đầu từ trang 3) */
  sweepPage?: number;
  /** ID đơn website lớn nhất đã biết (mốc phân biệt đơn mới với lịch sử cũ) */
  maxKnownOrderId?: number;
}

export interface WebsiteStatus {
  configured: boolean;
  adminUrl: string;
  username: string;
  hasPassword: boolean;
  pollIntervalSeconds: number;
  autoSync: boolean;
  lastSync: WebsiteLastSyncState | null;
  importedOrderCount: number;
}

export interface WebsiteOrderCard {
  id: string;
  code: string;
  totalAmount: number;
  statusLabel: string;
  customerName: string;
  phone: string;
  address: string;
  paymentMethod: string;
  paymentStatusLabel: string;
}

export interface WebsiteParsedOrderList {
  orders: WebsiteOrderCard[];
  totalOrders: number | null;
  totalPages: number | null;
  currentPage: number | null;
}

export interface WebsiteOrderItem {
  name: string;
  quantity: number;
  price: number;
  /** Ảnh sản phẩm lấy từ trang chi tiết đơn hàng trên website (nếu có) */
  imageUrl: string | null;
  /** Link sản phẩm trên website (nếu có) */
  productUrl?: string | null;
}

export interface WebsiteOrderDetail {
  code: string | null;
  orderDate: Date | null;
  orderDateOnly: Date | null;
  customerName: string;
  phone: string;
  email: string;
  address: string;
  items: WebsiteOrderItem[];
  itemsSummary: string;
  totalAmount: number | null;
  paymentMethod: string;
  paymentStatusLabel: string;
  paymentStatusCode: string | null;
  orderStatusLabel: string;
  orderStatusCode: string | null;
  note: string;
}

export interface WebsiteSyncResult {
  ok: boolean;
  trigger: WebsiteSyncTrigger;
  message: string;
  error?: string;
  errors?: string[];
  checked: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  itemsBackfilled?: number;
  totalOrders: number | null;
  durationMs: number;
  finishedAt: string;
}

export type WebsiteSyncTrigger = "manual" | "auto" | "timer";

interface WebsiteCardSnapshot {
  code: string;
  totalAmount: number;
  statusLabel: string;
  customerName: string;
  phone: string;
  address: string;
  paymentMethod: string;
  paymentStatusLabel: string;
}

interface WebsiteOrderSnapshot {
  card: WebsiteCardSnapshot;
  orderCode: string;
  updatedAt: string;
}

type WebsiteSnapshotMap = Record<string, WebsiteOrderSnapshot>;

export class WebsiteError extends Error {
  code: string;
  constructor(message: string, code = "WEBSITE_ERROR") {
    super(message);
    this.name = "WebsiteError";
    this.code = code;
  }
}

/* ============================================================================
 *  TIỆN ÍCH HTML (không cần thêm thư viện ngoài)
 * ========================================================================== */

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripHtml(input: string | null | undefined): string {
  if (!input) return "";
  return decodeHtmlEntities(
    input
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]*>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getAttr(openTag: string, name: string): string | null {
  const re = new RegExp(`\\b${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = re.exec(openTag);
  if (!m) return null;
  return decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? "");
}

function getClassTokens(openTag: string): string[] {
  const cls = getAttr(openTag, "class");
  return cls ? cls.split(/\s+/).filter(Boolean) : [];
}

function hasAllClasses(openTag: string, classes: string[]): boolean {
  const tokens = getClassTokens(openTag);
  return classes.every((c) => tokens.includes(c));
}

interface HtmlElementEntry {
  open: string;
  attrs: string;
  inner: string;
}

/** Quét nội dung bên trong thẻ (tính cả thẻ con cùng tên) bắt đầu từ sau thẻ mở. */
function scanElementInner(html: string, tagName: string, contentStart: number): string {
  const tagRe = new RegExp(`<\\/?${tagName}\\b[^>]*>`, "gi");
  tagRe.lastIndex = contentStart;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html))) {
    const token = match[0];
    if (/^<\//.test(token)) {
      depth--;
      if (depth === 0) return html.slice(contentStart, match.index);
    } else if (!/\/\s*>$/.test(token)) {
      depth++;
    }
  }
  return html.slice(contentStart);
}

const VOID_HTML_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

function findElements(
  html: string,
  tagName: string,
  predicate: (openTag: string) => boolean
): HtmlElementEntry[] {
  const results: HtmlElementEntry[] = [];
  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  const isVoid = VOID_HTML_TAGS.has(tagName.toLowerCase());
  let match: RegExpExecArray | null;
  while ((match = openRe.exec(html))) {
    const open = match[0];
    if (!predicate(open)) continue;
    const contentStart = match.index + open.length;
    const inner =
      isVoid || /\/\s*>$/.test(open) ? "" : scanElementInner(html, tagName, contentStart);
    results.push({
      open,
      attrs: open.slice(tagName.length + 1, open.endsWith(">") ? -1 : undefined),
      inner,
    });
  }
  return results;
}

function findFirstByClasses(
  html: string,
  tagName: string,
  classes: string[]
): HtmlElementEntry | null {
  const list = findElements(html, tagName, (open) => hasAllClasses(open, classes));
  return list.length ? list[0] : null;
}

function innerByClasses(html: string, tagName: string, classes: string[]): string | null {
  return findFirstByClasses(html, tagName, classes)?.inner ?? null;
}

function parseMoney(text: string | null | undefined): number | null {
  if (!text) return null;
  const cleaned = stripHtml(text);
  const match = cleaned.match(/\d[\d.,]*/);
  if (!match) return null;
  const digits = match[0].replace(/[^\d]/g, "");
  if (!digits) return null;
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
}

function parseIntegerAttr(value: string | null): number | null {
  if (!value) return null;
  const digits = value.replace(/[^\d]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

function normalizeLabel(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parseVnDateTime(
  text: string | null | undefined
): { actual: Date; dateOnly: Date } | null {
  if (!text) return null;
  const m = text.match(
    /(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
  );
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const hour = m[4] ? Number(m[4]) : 0;
  const minute = m[5] ? Number(m[5]) : 0;
  const second = m[6] ? Number(m[6]) : 0;
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  const actual = new Date(
    `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T` +
      `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(
        second
      ).padStart(2, "0")}+07:00`
  );
  if (isNaN(actual.getTime())) return null;

  // Cùng quy ước với Haravan: ngày giao lưu dạng 09:00 giờ máy chủ để input date hiển thị đúng ngày.
  const dateOnly = new Date(year, month - 1, day, 9, 0, 0);
  if (isNaN(dateOnly.getTime())) return null;
  return { actual, dateOnly };
}

/* ============================================================================
 *  PARSER TRANG DANH SÁCH ĐƠN HÀNG
 * ========================================================================== */

function extractOrderCardId(openTag: string, inner: string): string | null {
  const idAttr = getAttr(openTag, "id");
  const fromId = idAttr?.match(/^(\d+)ordercode$/i);
  if (fromId) return fromId[1];

  const checkbox = findElements(inner, "input", (open) => getAttr(open, "name") === "orderlist[]");
  for (const input of checkbox) {
    const value = getAttr(input.open, "value");
    if (value && /^\d+$/.test(value.trim())) return value.trim();
  }
  return null;
}

function parseOrderCard(openTag: string, inner: string): WebsiteOrderCard | null {
  const id = extractOrderCardId(openTag, inner);
  if (!id) return null;

  let code = "";
  for (const a of findElements(inner, "a", (open) => hasAllClasses(open, ["btn-quick-order"]))) {
    const text = stripHtml(a.inner);
    if (/^#+\d/.test(text)) {
      code = text.split(/\s+/)[0];
      break;
    }
  }
  if (!code) code = `#${id}`;

  const totalText = innerByClasses(inner, "span", ["text-price"]);
  const totalAmount = parseMoney(totalText) ?? 0;

  let statusLabel = "";
  const pillBadges = findElements(inner, "span", (open) =>
    hasAllClasses(open, ["badge", "rounded-pill"])
  );
  if (pillBadges.length) statusLabel = stripHtml(pillBadges[0].inner);

  let customerName = "";
  let phone = "";
  let address = "";
  let paymentMethod = "";
  let paymentStatusLabel = "";

  const columns = findElements(inner, "div", (open) => hasAllClasses(open, ["stream-col"]));
  for (const col of columns) {
    const label = normalizeLabel(innerByClasses(col.inner, "span", ["stream-col-label"]) ?? "");
    const valueHtml = innerByClasses(col.inner, "span", ["stream-col-value"]) ?? "";

    if (label.includes("khach hang")) {
      customerName = stripHtml(valueHtml);
    } else if (label.includes("dien thoai")) {
      const withoutCopy = valueHtml.replace(
        /<div\b[^>]*class=["'][^"']*\bcopy-btn\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi,
        " "
      );
      phone = stripHtml(withoutCopy);
      if (!phone) {
        const tel = findElements(withoutCopy, "a", (open) => /^tel:/i.test(getAttr(open, "href") || ""))[0];
        phone = stripHtml(tel?.inner ?? "");
      }
    } else if (label.includes("dia chi")) {
      address = stripHtml(valueHtml);
    } else if (label.includes("thanh toan")) {
      paymentMethod = stripHtml(innerByClasses(valueHtml, "div", ["name-payment"]) ?? "");
      const badge = findFirstByClasses(valueHtml, "span", ["badge"]);
      paymentStatusLabel = stripHtml(badge?.inner ?? "");
    }
  }

  return {
    id,
    code,
    totalAmount,
    statusLabel,
    customerName,
    phone,
    address,
    paymentMethod,
    paymentStatusLabel,
  };
}

export function parseWebsiteOrderList(html: string): WebsiteParsedOrderList {
  const cardEntries = findElements(html, "div", (open) =>
    hasAllClasses(open, ["stream-rich-item", "order-rich-item"])
  );

  const orders: WebsiteOrderCard[] = [];
  for (const entry of cardEntries) {
    const parsed = parseOrderCard(entry.open, entry.inner);
    if (parsed) orders.push(parsed);
  }

  let totalOrders: number | null = null;
  const totalEl = findFirstByClasses(html, "span", ["totalform"]);
  if (totalEl) totalOrders = parseMoney(totalEl.inner);

  let totalPages: number | null = null;
  let currentPage: number | null = null;
  const pageInput = findElements(html, "input", (open) =>
    hasAllClasses(open, ["page-input-number"])
  )[0];
  if (pageInput) {
    totalPages = parseIntegerAttr(getAttr(pageInput.open, "data-total"));
    currentPage = parseIntegerAttr(getAttr(pageInput.open, "data-current"));
  }

  return { orders, totalOrders, totalPages, currentPage };
}

/* ============================================================================
 *  PARSER TRANG CHI TIẾT ĐƠN HÀNG
 * ========================================================================== */

interface ParsedSelect {
  selectedValue: string | null;
  selectedLabel: string | null;
  options: Array<{ value: string; label: string; selected: boolean }>;
}

function extractSelectByName(html: string, name: string): ParsedSelect | null {
  const select = findElements(html, "select", (open) => getAttr(open, "name") === name)[0];
  if (!select) return null;
  const options: ParsedSelect["options"] = [];
  const optionRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optionRe.exec(select.inner))) {
    const attrs = m[1];
    const value = getAttr(`<option ${attrs}>`, "value") ?? stripHtml(m[2]);
    const label = stripHtml(m[2]);
    const selected = /\bselected\b/i.test(attrs);
    options.push({ value, label, selected });
  }
  const selected = options.find((o) => o.selected) ?? null;
  return {
    selectedValue: selected?.value ?? (options.length === 1 ? options[0].value : null),
    selectedLabel: selected?.label ?? null,
    options,
  };
}

function parseCustomerInfo(html: string): {
  customerName: string;
  phone: string;
  email: string;
  address: string;
} {
  const result = { customerName: "", phone: "", email: "", address: "" };
  const lists = findElements(html, "ul", (open) => hasAllClasses(open, ["list-unstyled"]));
  const infoList = lists.find((ul) => /Name\s*:|Điện thoại\s*:|Điện thoại:/i.test(stripHtml(ul.inner))) ??
    lists.find((ul) => /<b>\s*(Name|Điện thoại|Địa chỉ)\s*:?/i.test(ul.inner));
  if (!infoList) return result;

  const items = findElements(infoList.inner, "li", () => true);
  for (const li of items) {
    const b = findElements(li.inner, "b", () => true)[0];
    const rawLabel = b ? stripHtml(b.inner) : "";
    const key = normalizeLabel(rawLabel.replace(/[:：]\s*$/, ""));
    const finalValue = b
      ? stripHtml(li.inner.replace(/^[\s\S]*?<\/b>/i, ""))
      : stripHtml(li.inner);

    if (key === "name" || key.includes("nguoi nhan") || key.includes("ten")) {
      result.customerName = finalValue;
    } else if (key.includes("dien thoai") || key === "phone" || key.includes("sdt")) {
      result.phone = finalValue;
    } else if (key.includes("dia chi") || key === "address") {
      result.address = finalValue;
    } else if (key === "email") {
      result.email = finalValue;
    }
  }
  return result;
}

export function parseWebsiteOrderDetail(html: string): WebsiteOrderDetail {
  const orderCodeBlock = innerByClasses(html, "div", ["order-code"]) ?? "";
  const codeStrong = findElements(orderCodeBlock, "strong", () => true)[0];
  const code = stripHtml(codeStrong?.inner ?? "") || null;

  let orderDate: Date | null = null;
  let orderDateOnly: Date | null = null;
  const dateBlocks = findElements(orderCodeBlock, "div", (open) =>
    hasAllClasses(open, ["date"])
  );
  for (const block of dateBlocks) {
    const parsed = parseVnDateTime(stripHtml(block.inner));
    if (parsed) {
      orderDate = parsed.actual;
      orderDateOnly = parsed.dateOnly;
      break;
    }
  }

  const customer = parseCustomerInfo(html);

  const items: WebsiteOrderItem[] = [];
  const productBlocks = findElements(html, "div", (open) =>
    hasAllClasses(open, ["infor-product-item"])
  );
  for (const block of productBlocks) {
    const linkHtml = innerByClasses(block.inner, "div", ["product-link"]) ?? "";
    const nameHtml = linkHtml.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, " ");
    const name = stripHtml(nameHtml) || "Sản phẩm";
    const qtyText = stripHtml(innerByClasses(block.inner, "div", ["numberPro"]) ?? "");
    const qtyMatch = qtyText.match(/(\d+)/);
    const quantity = qtyMatch ? Math.max(1, Number(qtyMatch[1])) : 1;
    const price = parseMoney(innerByClasses(block.inner, "div", ["price"])) ?? 0;

    // Ảnh sản phẩm: ưu tiên ảnh trong khối tên sản phẩm, sau đó tới toàn bộ khối sản phẩm
    const imgEl =
      findElements(linkHtml, "img", () => true)[0] ??
      findElements(block.inner, "img", () => true)[0] ??
      null;
    // Ưu tiên ảnh thật trong data-src (lazy-load) trước, bỏ qua ảnh placeholder dạng data:
    const imgCandidates = imgEl
      ? [
          getAttr(imgEl.open, "data-src"),
          getAttr(imgEl.open, "data-original"),
          getAttr(imgEl.open, "data-lazy-src"),
          getAttr(imgEl.open, "src"),
        ]
      : [];
    const rawImg =
      imgCandidates.find((v) => v && v.trim() && !/^data:/i.test(v.trim())) ?? null;
    let imageUrl: string | null = null;
    if (rawImg) {
      try {
        imageUrl = new URL(rawImg.trim(), "https://boisaffron.vn/").toString();
      } catch {
        imageUrl = null;
      }
    }

    let productUrl: string | null = null;
    const anchorEl = findElements(linkHtml, "a", (open) => Boolean(getAttr(open, "href")))[0];
    const rawHref = anchorEl ? getAttr(anchorEl.open, "href") : null;
    if (rawHref && !/^(javascript:|#)/i.test(rawHref.trim())) {
      try {
        productUrl = new URL(rawHref.trim(), "https://boisaffron.vn/").toString();
      } catch {
        productUrl = null;
      }
    }

    items.push({ name, quantity, price, imageUrl, productUrl });
  }
  const itemsSummary = items
    .map((item) => `${item.quantity}x ${item.name}`)
    .join(", ");

  let totalAmount: number | null = null;
  const priceSection =
    innerByClasses(html, "div", ["infor-order-price"]) ??
    innerByClasses(html, "div", ["list-price"]) ??
    "";
  if (priceSection) {
    const priceRows = findElements(priceSection, "div", (open) =>
      hasAllClasses(open, ["price"])
    );
    const rows = priceRows.map((row) => ({ text: stripHtml(row.inner), inner: row.inner }));
    const totalRow =
      rows.find((row) => normalizeLabel(row.text).startsWith("thanh tien")) ??
      rows.find((row) => normalizeLabel(row.text).startsWith("tong tien")) ??
      rows.find((row) => /<b>\s*[\d.,]+\s*đ?\s*<\/b>/i.test(row.inner));
    if (totalRow) totalAmount = parseMoney(totalRow.text);
  }

  const paymentMethodEl = innerByClasses(html, "div", ["name-payment"]);
  let paymentMethod = stripHtml(paymentMethodEl ?? "");
  if (!paymentMethod) {
    const iconWrap = findFirstByClasses(html, "div", ["icon-payment"]);
    const img = iconWrap ? findElements(iconWrap.inner, "img", () => true)[0] : null;
    const alt = img ? getAttr(img.open, "alt") : null;
    if (alt) paymentMethod = alt.trim();
  }

  const paySelect = extractSelectByName(html, "payment_status_code");
  const statusSelect = extractSelectByName(html, "status_code");

  const payBadge = stripHtml(innerByClasses(html, "span", ["badge-status-order"]) ?? "");
  const statusBlock = innerByClasses(html, "div", ["status"]) ?? "";
  const statusBadge = stripHtml(
    innerByClasses(statusBlock, "span", ["badge-status"]) ??
      innerByClasses(html, "span", ["badge-status"]) ??
      ""
  );

  const paymentStatusLabel = paySelect?.selectedLabel || payBadge || "";
  const orderStatusLabel = statusSelect?.selectedLabel || statusBadge || "";

  const note = stripHtml(innerByClasses(html, "textarea", ["form-control"]) ?? "");

  return {
    code,
    orderDate,
    orderDateOnly,
    customerName: customer.customerName,
    phone: customer.phone,
    email: customer.email,
    address: customer.address,
    items,
    itemsSummary,
    totalAmount,
    paymentMethod,
    paymentStatusLabel,
    paymentStatusCode: paySelect?.selectedValue ?? null,
    orderStatusLabel,
    orderStatusCode: statusSelect?.selectedValue ?? null,
    note,
  };
}

/* ============================================================================
 *  CẤU HÌNH & TRẠNG THÁI (AppSetting)
 * ========================================================================== */

export function normalizeWebsiteAdminUrl(raw: string): string | null {
  const trimmed = (raw || "").trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    let pathname = url.pathname.replace(/\/+$/, "");
    if (!pathname || pathname === "/") pathname = "/@admin";
    if (!pathname.endsWith(".php")) pathname += "/";
    url.pathname = pathname;
    return url.toString();
  } catch {
    return null;
  }
}

function normalizePollInterval(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_WEBSITE_POLL_INTERVAL_SECONDS;
  return Math.min(
    MAX_WEBSITE_POLL_INTERVAL_SECONDS,
    Math.max(MIN_WEBSITE_POLL_INTERVAL_SECONDS, Math.round(n))
  );
}

export async function getWebsiteConfig(): Promise<WebsiteConfig> {
  const rows = await prisma.appSetting.findMany({
    where: {
      key: {
        in: [
          WEBSITE_SETTING_KEYS.adminUrl,
          WEBSITE_SETTING_KEYS.username,
          WEBSITE_SETTING_KEYS.password,
          WEBSITE_SETTING_KEYS.pollIntervalSeconds,
          WEBSITE_SETTING_KEYS.autoSync,
        ],
      },
    },
  });
  const map = new Map(rows.map((row) => [row.key, row.value]));
  const rawUrl = map.get(WEBSITE_SETTING_KEYS.adminUrl) || DEFAULT_WEBSITE_ADMIN_URL;
  const adminUrl = normalizeWebsiteAdminUrl(rawUrl) ?? DEFAULT_WEBSITE_ADMIN_URL;
  return {
    adminUrl,
    username: (map.get(WEBSITE_SETTING_KEYS.username) || "").trim(),
    password: map.get(WEBSITE_SETTING_KEYS.password) || "",
    pollIntervalSeconds: normalizePollInterval(
      map.get(WEBSITE_SETTING_KEYS.pollIntervalSeconds)
    ),
    autoSync: map.get(WEBSITE_SETTING_KEYS.autoSync) !== "0",
  };
}

export function isWebsiteConfigComplete(cfg: WebsiteConfig): boolean {
  return Boolean(cfg.adminUrl && cfg.username && cfg.password);
}

async function readSnapshots(): Promise<WebsiteSnapshotMap> {
  const row = await prisma.appSetting.findUnique({
    where: { key: WEBSITE_SETTING_KEYS.snapshots },
  });
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as WebsiteSnapshotMap;
    }
  } catch {
    // JSON hỏng → bỏ qua, coi như chưa có snapshot
  }
  return {};
}

async function writeSnapshots(snapshots: WebsiteSnapshotMap): Promise<void> {
  const value = JSON.stringify(snapshots);
  await prisma.appSetting.upsert({
    where: { key: WEBSITE_SETTING_KEYS.snapshots },
    update: { value },
    create: { key: WEBSITE_SETTING_KEYS.snapshots, value },
  });
}

export async function getWebsiteLastSyncState(): Promise<WebsiteLastSyncState | null> {
  const row = await prisma.appSetting.findUnique({
    where: { key: WEBSITE_SETTING_KEYS.lastSync },
  });
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as Partial<WebsiteLastSyncState>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      lastAttemptAt: typeof parsed.lastAttemptAt === "string" ? parsed.lastAttemptAt : null,
      lastSuccessAt: typeof parsed.lastSuccessAt === "string" ? parsed.lastSuccessAt : null,
      lastStatus:
        parsed.lastStatus === "SUCCESS" ||
        parsed.lastStatus === "PARTIAL" ||
        parsed.lastStatus === "FAILED"
          ? parsed.lastStatus
          : null,
      lastMessage: typeof parsed.lastMessage === "string" ? parsed.lastMessage : "",
      checked: Number(parsed.checked) || 0,
      created: Number(parsed.created) || 0,
      updated: Number(parsed.updated) || 0,
      unchanged: Number(parsed.unchanged) || 0,
      skipped: Number(parsed.skipped) || 0,
      failed: Number(parsed.failed) || 0,
      itemsBackfilled: Number(parsed.itemsBackfilled) || 0,
      totalOrders:
        parsed.totalOrders === null || parsed.totalOrders === undefined
          ? null
          : Number(parsed.totalOrders) || 0,
      durationMs: Number(parsed.durationMs) || 0,
      pagesScanned: Number(parsed.pagesScanned) || 0,
      sweepPage: Number(parsed.sweepPage) || 3,
      maxKnownOrderId: Number(parsed.maxKnownOrderId) || 0,
    };
  } catch {
    return null;
  }
}

async function writeLastSyncState(state: WebsiteLastSyncState): Promise<void> {
  const value = JSON.stringify(state);
  await prisma.appSetting.upsert({
    where: { key: WEBSITE_SETTING_KEYS.lastSync },
    update: { value },
    create: { key: WEBSITE_SETTING_KEYS.lastSync, value },
  });
}

export async function getWebsiteStatus(): Promise<WebsiteStatus> {
  const [cfg, lastSync, importedOrderCount] = await Promise.all([
    getWebsiteConfig(),
    getWebsiteLastSyncState(),
    prisma.order.count({
      where: {
        source: "WEBSITE",
        externalId: { startsWith: WEBSITE_EXTERNAL_ID_PREFIX },
      },
    }),
  ]);
  return {
    configured: isWebsiteConfigComplete(cfg),
    adminUrl: cfg.adminUrl,
    username: cfg.username,
    hasPassword: Boolean(cfg.password),
    pollIntervalSeconds: cfg.pollIntervalSeconds,
    autoSync: cfg.autoSync,
    lastSync,
    importedOrderCount,
  };
}

export interface SaveWebsiteSettingsInput {
  adminUrl?: unknown;
  username?: unknown;
  password?: unknown;
  pollIntervalSeconds?: unknown;
  autoSync?: unknown;
}

export async function saveWebsiteSettings(input: SaveWebsiteSettingsInput): Promise<
  | { ok: true; status: WebsiteStatus }
  | { ok: false; error: string }
> {
  const existing = await getWebsiteConfig();

  const rawUrl =
    typeof input.adminUrl === "string" && input.adminUrl.trim()
      ? input.adminUrl
      : existing.adminUrl;
  const adminUrl = normalizeWebsiteAdminUrl(rawUrl);
  if (!adminUrl) {
    return {
      ok: false,
      error: "Link quản trị website không hợp lệ. Ví dụ đúng: https://boisaffron.vn/@admin/",
    };
  }

  const username =
    typeof input.username === "string" ? input.username.trim() : existing.username;
  if (!username) {
    return { ok: false, error: "Vui lòng nhập tên đăng nhập quản trị website." };
  }

  const newPassword =
    typeof input.password === "string" && input.password !== ""
      ? input.password
      : existing.password;
  if (!newPassword) {
    return { ok: false, error: "Vui lòng nhập mật khẩu đăng nhập quản trị website." };
  }

  const pollIntervalSeconds =
    input.pollIntervalSeconds !== undefined
      ? normalizePollInterval(input.pollIntervalSeconds)
      : existing.pollIntervalSeconds;
  const autoSync =
    input.autoSync !== undefined ? Boolean(input.autoSync) : existing.autoSync;

  const connectionChanged =
    adminUrl !== existing.adminUrl ||
    username !== existing.username ||
    newPassword !== existing.password;

  const updates: Array<[string, string]> = [
    [WEBSITE_SETTING_KEYS.adminUrl, adminUrl],
    [WEBSITE_SETTING_KEYS.username, username],
    [WEBSITE_SETTING_KEYS.password, newPassword],
    [WEBSITE_SETTING_KEYS.pollIntervalSeconds, String(pollIntervalSeconds)],
    [WEBSITE_SETTING_KEYS.autoSync, autoSync ? "1" : "0"],
  ];

  await prisma.$transaction(
    updates.map(([key, value]) =>
      prisma.appSetting.upsert({
        where: { key },
        update: { value },
        create: { key, value },
      })
    )
  );

  if (connectionChanged) {
    clearWebsiteSession();
    // Cho phép chu kỳ tự động chạy lại ngay với cấu hình mới
    const last = await getWebsiteLastSyncState();
    if (last) {
      await writeLastSyncState({ ...last, lastAttemptAt: null });
    }
  }

  return { ok: true, status: await getWebsiteStatus() };
}

/* ============================================================================
 *  HTTP CLIENT + PHIÊN ĐĂNG NHẬP WEBSITE
 * ========================================================================== */

class CookieJar {
  private cookies = new Map<string, string>();

  absorb(setCookieHeaders: string[]): void {
    for (const raw of setCookieHeaders) {
      const parts = raw.split(";");
      const pair = parts.shift() || "";
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;

      const maxAgeAttr = parts.find((p) => /^\s*max-age\s*=/i.test(p));
      const expiresAttr = parts.find((p) => /^\s*expires\s*=/i.test(p));
      let expired = false;
      if (maxAgeAttr) {
        const seconds = Number(maxAgeAttr.split("=")[1]);
        if (Number.isFinite(seconds) && seconds <= 0) expired = true;
      } else if (expiresAttr) {
        const dt = new Date(expiresAttr.slice(expiresAttr.indexOf("=") + 1).trim());
        if (!isNaN(dt.getTime()) && dt.getTime() <= Date.now()) expired = true;
      }

      if (expired || value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  toHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }
}

function collectSetCookies(headers: Headers): string[] {
  const withGetter = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withGetter.getSetCookie === "function") {
    return withGetter.getSetCookie();
  }
  const raw = headers.get("set-cookie");
  if (!raw) return [];
  return raw.split(/,(?=\s*[^;,=\s]+=)/g);
}

interface FetchTextResult {
  status: number;
  html: string;
  location: string | null;
  contentType: string;
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

const WEBSITE_FETCH_MAX_ATTEMPTS = 3;

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(value);
  if (Number.isFinite(at)) return Math.max(0, at - Date.now());
  return null;
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

async function fetchText(
  jar: CookieJar,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
  timeoutMs = 15000
): Promise<FetchTextResult> {
  const baseHeaders = new Headers(init.headers);
  baseHeaders.set("User-Agent", BROWSER_USER_AGENT);
  baseHeaders.set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
  baseHeaders.set("Accept-Language", "vi-VN,vi;q=0.9,en;q=0.8");
  baseHeaders.set("Cache-Control", "no-cache");
  baseHeaders.set("Pragma", "no-cache");

  let lastTimedOut = false;
  let lastNetworkCode: string | undefined;

  for (let attempt = 1; attempt <= WEBSITE_FETCH_MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = new Headers(baseHeaders);
    const cookieHeader = jar.toHeader();
    if (cookieHeader) headers.set("Cookie", cookieHeader);

    try {
      const res = await fetch(url, {
        method: init.method || "GET",
        headers,
        body: init.body,
        redirect: "manual",
        signal: controller.signal,
      });
      jar.absorb(collectSetCookies(res.headers));

      if (isRetryableHttpStatus(res.status) && attempt < WEBSITE_FETCH_MAX_ATTEMPTS) {
        await res.text().catch(() => "");
        const retryAfter = parseRetryAfterMs(res.headers.get("retry-after"));
        const backoffMs = Math.min(8000, retryAfter ?? 600 * attempt);
        await sleepMs(backoffMs);
        continue;
      }

      const html = await res.text();
      return {
        status: res.status,
        html,
        location: res.headers.get("location"),
        contentType: res.headers.get("content-type") || "",
      };
    } catch (err) {
      if (controller.signal.aborted) {
        lastTimedOut = true;
        lastNetworkCode = undefined;
      } else {
        lastTimedOut = false;
        const cause = (err as { cause?: { code?: string } })?.cause;
        lastNetworkCode = cause?.code;
      }
      if (attempt < WEBSITE_FETCH_MAX_ATTEMPTS) {
        await sleepMs(700 * attempt);
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastTimedOut) {
    throw new WebsiteError(
      `Website không phản hồi sau ${Math.round(timeoutMs / 1000)} giây. Vui lòng thử lại.`,
      "TIMEOUT"
    );
  }
  const code = lastNetworkCode ? ` (${lastNetworkCode})` : "";
  throw new WebsiteError(
    `Không kết nối được tới website${code}. Vui lòng kiểm tra địa chỉ mạng.`,
    "NETWORK_ERROR"
  );
}

function isLoginUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const mod = (u.searchParams.get("mod") || "").toLowerCase();
    const act = (u.searchParams.get("act") || "").toLowerCase();
    return mod === "user" && (act === "login" || act === "loginotp");
  } catch {
    return false;
  }
}

function isLoginPageHtml(html: string): boolean {
  return (
    /<input\b[^>]*\bname\s*=\s*["']password["']/i.test(html) ||
    (/checkLogin\s*\(/i.test(html) && /act=login\b/i.test(html))
  );
}

function isMaintenanceNotice(html: string): boolean {
  return (
    /<title>\s*Notice\b/i.test(html) &&
    /(maintenance|being updated|bảo trì|nâng cấp)/i.test(html)
  );
}

function extractLoginAlert(html: string): string {
  const alert = findFirstByClasses(html, "div", ["alert-danger"]);
  if (!alert) return "";
  return stripHtml(alert.inner).slice(0, 200);
}

function buildAdminUrl(cfg: Pick<WebsiteConfig, "adminUrl">, params: Record<string, string>): string {
  const url = new URL(cfg.adminUrl);
  url.search = "";
  url.hash = "";
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

function isOrderListHtml(html: string): boolean {
  return (
    /Danh\s+sách\s+đơn\s+hàng/i.test(stripHtml(html)) &&
    (/\bstream-rich-item\b/.test(html) ||
      /id\s*=\s*["']formfilter["']/i.test(html) ||
      /name\s*=\s*["']orderlist\[\]["']/i.test(html))
  );
}

/**
 * Trang tổng quan (/@admin/) cũng có formfilter + chữ "Danh sách đơn hàng gần nhất",
 * nên nếu tài khoản không có quyền vào module đơn hàng, website sẽ chuyển hướng về đây.
 * Cần nhận diện để báo lỗi rõ ràng thay vì coi như danh sách có 0 đơn.
 */
function isAdminDashboardHtml(html: string): boolean {
  // Từ bản cập nhật CMS 28/12/2026, trang "Danh sách đơn hàng" (?mod=order&menu=13.5)
  // cũng nhúng biểu đồ doanh thu và biến modulePage = '?mod=order&act=statistical'
  // giống trang tổng quan. Vì vậy phải loại trừ trang có thẻ đơn / ô chọn đơn / ô phân trang
  // trước khi kết luận đây là dashboard (nếu không sẽ báo lỗi quyền sai).
  const looksLikeOrderListPage =
    /id\s*=\s*["']\d+ordercode["']/i.test(html) ||
    /name\s*=\s*["']orderlist\[\]["']/i.test(html) ||
    /\bpage-input-number\b/.test(html);
  if (looksLikeOrderListPage) return false;

  const text = stripHtml(html);
  return (
    /Danh\s+sách\s+đơn\s+hàng\s+gần\s+nhất/i.test(text) ||
    /modulePage\s*=\s*['"]\?mod=order&act=statistical['"]/i.test(html)
  );
}

interface WebsiteSession {
  jar: CookieJar;
}

interface WebsiteRuntimeState {
  session: { key: string; jar: CookieJar } | null;
  loginPromise: { key: string; promise: Promise<{ key: string; jar: CookieJar }> } | null;
  syncPromise: Promise<WebsiteSyncResult> | null;
  autoTimer: ReturnType<typeof setInterval> | null;
  autoKick: ReturnType<typeof setTimeout> | null;
}

const runtimeGlobal = globalThis as unknown as { __bsWebsiteRuntime?: WebsiteRuntimeState };

function getRuntimeState(): WebsiteRuntimeState {
  if (!runtimeGlobal.__bsWebsiteRuntime) {
    runtimeGlobal.__bsWebsiteRuntime = {
      session: null,
      loginPromise: null,
      syncPromise: null,
      autoTimer: null,
      autoKick: null,
    };
  }
  return runtimeGlobal.__bsWebsiteRuntime;
}

function sessionKey(cfg: Pick<WebsiteConfig, "adminUrl" | "username" | "password">): string {
  const passwordHash = createHash("sha256").update(cfg.password, "utf8").digest("hex");
  return `${cfg.adminUrl}|${cfg.username}|${passwordHash}`;
}

export function clearWebsiteSession(): void {
  const runtime = getRuntimeState();
  runtime.session = null;
  runtime.loginPromise = null;
}

async function loginWebsite(cfg: WebsiteConfig): Promise<CookieJar> {
  const jar = new CookieJar();
  const loginUrl = buildAdminUrl(cfg, { mod: "user", act: "login" });
  const origin = new URL(cfg.adminUrl).origin;

  // Mở trang đăng nhập trước để nhận cookie khởi tạo (nếu có)
  const getLogin = await fetchText(jar, loginUrl, { method: "GET" }, 15000);
  if (isMaintenanceNotice(getLogin.html)) {
    throw new WebsiteError("Website đang bảo trì, vui lòng thử lại sau.", "MAINTENANCE");
  }

  const body = new URLSearchParams({
    username: cfg.username,
    password: cfg.password,
  }).toString();

  let currentUrl = loginUrl;
  let res = await fetchText(
    jar,
    loginUrl,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: origin,
        Referer: loginUrl,
      },
      body,
    },
    20000
  );

  let hops = 0;
  while (isRedirectStatus(res.status) && res.location && hops < 6) {
    currentUrl = new URL(res.location, currentUrl).toString();
    res = await fetchText(
      jar,
      currentUrl,
      { method: "GET", headers: { Referer: loginUrl } },
      15000
    );
    hops++;
  }

  if (isMaintenanceNotice(res.html) || res.status === 503) {
    throw new WebsiteError("Website đang bảo trì, vui lòng thử lại sau.", "MAINTENANCE");
  }

  if (isLoginUrl(currentUrl) && /act=loginotp\b/i.test(currentUrl)) {
    throw new WebsiteError(
      "Tài khoản quản trị website đang yêu cầu xác thực OTP. Vui lòng tắt OTP hoặc dùng tài khoản không yêu cầu OTP để đồng bộ tự động.",
      "OTP_REQUIRED"
    );
  }

  if (isLoginPageHtml(res.html) || (isLoginUrl(currentUrl) && /alert-danger/i.test(res.html))) {
    const alert = extractLoginAlert(res.html);
    if (alert && /otp/i.test(alert)) {
      throw new WebsiteError(
        "Tài khoản quản trị website đang yêu cầu xác thực OTP. Vui lòng tắt OTP hoặc dùng tài khoản không yêu cầu OTP để đồng bộ tự động.",
        "OTP_REQUIRED"
      );
    }
    const suffix = alert
      ? `: ${alert}`
      : ". Vui lòng kiểm tra lại tên đăng nhập và mật khẩu quản trị website.";
    throw new WebsiteError(`Đăng nhập website thất bại${suffix}`, "AUTH_FAILED");
  }

  if (res.status >= 400) {
    throw new WebsiteError(`Website trả về lỗi HTTP ${res.status} khi đăng nhập.`, "HTTP_ERROR");
  }

  if (!jar.toHeader()) {
    throw new WebsiteError(
      "Website không cấp phiên đăng nhập. Vui lòng kiểm tra lại tài khoản quản trị website.",
      "AUTH_FAILED"
    );
  }

  return jar;
}

async function getWebsiteSession(cfg: WebsiteConfig, forceLogin = false): Promise<WebsiteSession> {
  const runtime = getRuntimeState();
  const key = sessionKey(cfg);
  if (!forceLogin && runtime.session && runtime.session.key === key) {
    return { jar: runtime.session.jar };
  }

  if (runtime.loginPromise && runtime.loginPromise.key === key) {
    const existing = await runtime.loginPromise.promise;
    return { jar: existing.jar };
  }

  const promise = (async () => {
    const jar = await loginWebsite(cfg);
    const session = { key, jar };
    runtime.session = session;
    return session;
  })();

  runtime.loginPromise = { key, promise };
  try {
    const session = await promise;
    return { jar: session.jar };
  } catch (err) {
    runtime.session = null;
    throw err;
  } finally {
    if (runtime.loginPromise?.promise === promise) runtime.loginPromise = null;
  }
}

async function fetchAdminPage(
  cfg: WebsiteConfig,
  params: Record<string, string>,
  timeoutMs = 15000
): Promise<{ html: string; url: string }> {
  const targetUrl = buildAdminUrl(cfg, params);

  for (let attempt = 0; attempt < 2; attempt++) {
    const session = await getWebsiteSession(cfg, attempt > 0);
    let currentUrl = targetUrl;
    let res = await fetchText(
      session.jar,
      currentUrl,
      { method: "GET", headers: { Referer: cfg.adminUrl } },
      timeoutMs
    );

    let hops = 0;
    let redirectedToLogin = false;
    while (isRedirectStatus(res.status) && res.location && hops < 5) {
      const nextUrl = new URL(res.location, currentUrl).toString();
      if (isLoginUrl(nextUrl)) {
        redirectedToLogin = true;
        break;
      }
      currentUrl = nextUrl;
      res = await fetchText(
        session.jar,
        currentUrl,
        { method: "GET", headers: { Referer: cfg.adminUrl } },
        timeoutMs
      );
      hops++;
    }

    const authLost = redirectedToLogin || isLoginUrl(currentUrl) || isLoginPageHtml(res.html);
    if (authLost) {
      if (attempt === 0) {
        clearWebsiteSession();
        continue;
      }
      const alert = extractLoginAlert(res.html);
      throw new WebsiteError(
        alert
          ? `Website từ chối phiên đăng nhập: ${alert}`
          : "Phiên đăng nhập website không hợp lệ. Vui lòng kiểm tra lại tài khoản quản trị.",
        "AUTH_FAILED"
      );
    }

    if (isMaintenanceNotice(res.html) || res.status === 503) {
      throw new WebsiteError("Website đang bảo trì, vui lòng thử lại sau.", "MAINTENANCE");
    }
    if (res.status >= 400) {
      throw new WebsiteError(`Website trả về lỗi HTTP ${res.status}.`, "HTTP_ERROR");
    }

    return { html: res.html, url: currentUrl };
  }

  throw new WebsiteError("Không thể xác thực phiên đăng nhập website.", "AUTH_FAILED");
}

async function fetchOrderListPage(cfg: WebsiteConfig, page: number): Promise<WebsiteParsedOrderList> {
  const { html } = await fetchAdminPage(
    cfg,
    // URL chuẩn của danh sách đơn hàng sau bản cập nhật CMS 28/12/2026
    // (menu=6.5 / menu=12.6 cũ được website chuyển hướng 303 về menu=13.5).
    { mod: "order", menu: "13.5", page: String(page) },
    20000
  );
  if (isAdminDashboardHtml(html)) {
    throw new WebsiteError(
      "Tài khoản quản trị website không có quyền truy cập mục Quản lý đơn hàng (website chuyển về trang tổng quan). Vui lòng cấp quyền Quản lý đơn hàng cho tài khoản này hoặc dùng tài khoản quản trị có quyền xem đơn hàng.",
      "ORDER_PERMISSION_DENIED"
    );
  }
  if (!isOrderListHtml(html)) {
    throw new WebsiteError(
      "Không nhận diện được trang danh sách đơn hàng. Vui lòng kiểm tra lại link quản trị website.",
      "PARSE_ERROR"
    );
  }
  return parseWebsiteOrderList(html);
}

async function fetchOrderDetail(cfg: WebsiteConfig, orderId: string): Promise<WebsiteOrderDetail> {
  const { html } = await fetchAdminPage(
    cfg,
    { mod: "order", act: "detail", id: orderId, menu: "13.5" },
    20000
  );
  if (
    !/Chi\s+Tiết\s+Đơn\s+Hàng/i.test(stripHtml(html)) &&
    !/\bformUpdate\b/.test(html) &&
    !/id\s*=\s*["']order-code["']/i.test(html)
  ) {
    throw new WebsiteError(`Không đọc được trang chi tiết đơn hàng #${orderId}.`, "PARSE_ERROR");
  }
  return parseWebsiteOrderDetail(html);
}

function toWebsiteErrorMessage(err: unknown): string {
  if (err instanceof WebsiteError) return err.message;
  if (err instanceof Error && err.message) return err.message.slice(0, 300);
  return "Lỗi không xác định khi kết nối website.";
}

/* ============================================================================
 *  KIỂM TRA KẾT NỐI
 * ========================================================================== */

export interface WebsiteTestResult {
  ok: boolean;
  message?: string;
  error?: string;
  totalOrders?: number | null;
  latestOrderCode?: string | null;
}

export async function testWebsiteConnection(draft?: {
  adminUrl?: string;
  username?: string;
  password?: string;
}): Promise<WebsiteTestResult> {
  const saved = await getWebsiteConfig();
  const rawUrl = draft?.adminUrl?.trim() ? draft.adminUrl : saved.adminUrl;
  const adminUrl = normalizeWebsiteAdminUrl(rawUrl);
  if (!adminUrl) {
    return {
      ok: false,
      error: "Link quản trị website không hợp lệ. Ví dụ đúng: https://boisaffron.vn/@admin/",
    };
  }
  const username = (draft?.username ?? saved.username).trim();
  if (!username) {
    return { ok: false, error: "Vui lòng nhập tên đăng nhập quản trị website." };
  }
  const password =
    draft?.password !== undefined && draft.password !== ""
      ? draft.password
      : saved.password;
  if (!password) {
    return { ok: false, error: "Vui lòng nhập mật khẩu đăng nhập quản trị website." };
  }

  const cfg: WebsiteConfig = { ...saved, adminUrl, username, password };
  try {
    const list = await fetchOrderListPage(cfg, 1);
    const total = list.totalOrders ?? list.orders.length;
    const latest = list.orders[0]?.code ?? null;
    return {
      ok: true,
      totalOrders: total,
      latestOrderCode: latest,
      message: `Kết nối website thành công! Hiện có ${total} đơn hàng trên website${
        latest ? `, đơn mới nhất ${latest}` : ""
      }.`,
    };
  } catch (err) {
    return { ok: false, error: toWebsiteErrorMessage(err) };
  }
}

/* ============================================================================
 *  ÁNH XẠ ĐƠN WEBSITE → ORDER APP
 * ========================================================================== */

function mapWebsitePaymentStatus(
  detail: WebsiteOrderDetail,
  card: WebsiteOrderCard,
  totalAmount: number
): { paymentStatus: string; depositAmount: number } {
  const payLabel = normalizeLabel(detail.paymentStatusLabel || card.paymentStatusLabel);
  const method = normalizeLabel(detail.paymentMethod || card.paymentMethod);
  const statusCode = detail.paymentStatusCode;

  const isPaid =
    statusCode === "1" ||
    (payLabel.includes("da thanh toan") && !payLabel.includes("chua thanh toan"));
  if (isPaid) {
    return { paymentStatus: "PAID_FULL", depositAmount: totalAmount };
  }

  const isCod = method.includes("cod") || method.includes("nhan hang") || method.includes("khi giao");
  if (isCod) {
    return { paymentStatus: "COD", depositAmount: 0 };
  }

  // Chờ thanh toán / thanh toán lỗi / hủy thanh toán / đang xử lý / chuyển khoản chưa xác nhận
  return { paymentStatus: "UNPAID", depositAmount: 0 };
}

function mapWebsiteOrderStatus(detail: WebsiteOrderDetail, card: WebsiteOrderCard): string {
  const statusCode = detail.orderStatusCode;
  const label = normalizeLabel(detail.orderStatusLabel || card.statusLabel);

  if (statusCode === "5" || label.includes("cancel") || label.includes("huy")) {
    return "CANCELLED";
  }
  if (
    statusCode === "2" ||
    label.includes("successful delivery") ||
    label.includes("giao hang thanh cong") ||
    label.includes("delivered")
  ) {
    return "DELIVERED";
  }
  if (
    statusCode === "4" ||
    label.includes("being transported") ||
    label.includes("dang van chuyen") ||
    label.includes("dang giao") ||
    label.includes("shipping")
  ) {
    return "SHIPPING";
  }
  if (
    statusCode === "3" ||
    label.includes("order success") ||
    label.includes("xac nhan") ||
    label.includes("confirmed")
  ) {
    return "CONFIRMED";
  }
  // Processing (1), Unpaid (6) hoặc trạng thái lạ → đơn mới tiếp nhận
  return "NEW";
}

interface MappedWebsiteOrder {
  orderCode: string;
  externalId: string;
  customerType: "RETAIL" | "CORPORATE";
  source: "WEBSITE";
  salesRep: string;
  paymentStatus: string;
  orderStatus: string;
  totalAmount: number;
  depositAmount: number;
  remainingAmount: number;
  customerName: string;
  phone: string;
  address: string | null;
  customerEmail: string | null;
  companyName: string | null;
  taxCode: string | null;
  itemsSummary: string;
  itemsJson: string;
  sheetName: string;
  notes: string | null;
  orderDate: Date | null;
  orderDateOnly: Date | null;
}

function mapWebsiteDetailToOrder(
  detail: WebsiteOrderDetail,
  card: WebsiteOrderCard
): MappedWebsiteOrder {
  const totalAmount = Math.max(0, Math.round(detail.totalAmount ?? card.totalAmount ?? 0));
  const { paymentStatus, depositAmount } = mapWebsitePaymentStatus(detail, card, totalAmount);
  const remainingAmount = Math.max(0, totalAmount - depositAmount);
  const orderStatus = mapWebsiteOrderStatus(detail, card);

  // Ghi chú đơn trên website có thể chứa thông tin xuất hóa đơn (công ty, MST, email)
  const invoiceFromNote = extractInvoiceInfoFromText(detail.note);
  const isCorporate =
    Boolean(invoiceFromNote.taxCode) ||
    Boolean(
      invoiceFromNote.companyName && /hóa\s*đơn|hoá\s*đơn|invoice|vat/i.test(detail.note || "")
    );
  const customerName = detail.customerName || card.customerName || "Khách website";
  const customerEmail = detail.email?.trim() || invoiceFromNote.email || null;

  return {
    orderCode: `WEB-${card.id}`,
    externalId: `${WEBSITE_EXTERNAL_ID_PREFIX}${card.id}`,
    customerType: isCorporate ? "CORPORATE" : "RETAIL",
    source: "WEBSITE",
    salesRep: "Website boisaffron.vn",
    paymentStatus,
    orderStatus,
    totalAmount,
    depositAmount,
    remainingAmount,
    customerName,
    phone: detail.phone || card.phone || "",
    address: detail.address || card.address || null,
    customerEmail,
    companyName: isCorporate ? invoiceFromNote.companyName || customerName : null,
    taxCode: isCorporate ? invoiceFromNote.taxCode : null,
    itemsSummary: detail.itemsSummary || `Đơn hàng website ${card.code}`,
    itemsJson: serializeOrderItems(detail.items),
    sheetName: isCorporate ? "Doanh_Nghiep" : "Khach_Le",
    notes: detail.note || null,
    orderDate: detail.orderDate,
    orderDateOnly: detail.orderDateOnly,
  };
}

/* ============================================================================
 *  BỔ SUNG ẢNH / CHI TIẾT SẢN PHẨM CHO ĐƠN WEBSITE CŨ
 *  - Đơn nhập trước khi có itemsJson (hoặc thiếu ảnh) sẽ được tải lại trang chi tiết.
 *  - Nếu đơn không còn trên website (trang chi tiết lỗi 404/500) thì lấy ảnh đại diện
 *    từ trang sản phẩm (og:image) theo tên món để popup vẫn có hình ảnh.
 * ========================================================================== */

function websiteItemsNeedEnrichment(itemsJson: string | null | undefined): boolean {
  const items = parseOrderItemsJson(itemsJson);
  if (items.length === 0) return true;
  return items.some((item) => !item.imageUrl);
}

interface WebsiteProductLookupResult {
  imageUrl: string | null;
  productUrl: string | null;
}

const websiteLookupGlobal = globalThis as unknown as {
  __bsWebsiteProductLookupCache?: Map<
    string,
    { value: WebsiteProductLookupResult | null; fetchedAt: number }
  >;
};

function getWebsiteProductLookupCache() {
  return (websiteLookupGlobal.__bsWebsiteProductLookupCache ??= new Map());
}

function toProductSlug(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function lookupWebsiteProductImage(
  origin: string,
  productName: string
): Promise<WebsiteProductLookupResult | null> {
  const candidates: string[] = [];
  const fullSlug = toProductSlug(productName);
  if (fullSlug) candidates.push(fullSlug);
  // Tên set trên website có dạng "THE GOLDEN GIFT (Xoài nhúng ...)" → slug là "the-golden-gift"
  const parenIdx = productName.indexOf(" (");
  if (parenIdx > 0) {
    const baseSlug = toProductSlug(productName.slice(0, parenIdx));
    if (baseSlug && !candidates.includes(baseSlug)) candidates.push(baseSlug);
  }
  if (candidates.length === 0) return null;

  const cache = getWebsiteProductLookupCache();
  const TTL_MS = 30 * 60 * 1000;
  for (const slug of candidates.slice(0, 2)) {
    const key = `${origin}|${slug}`;
    const cached = cache.get(key);
    if (cached && Date.now() - cached.fetchedAt < TTL_MS) {
      if (cached.value) return cached.value;
      continue;
    }
    let value: WebsiteProductLookupResult | null = null;
    try {
      const res = await fetch(`${origin}/${slug}.html`, {
        headers: {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
        },
        redirect: "follow",
      });
      // Website chuyển hướng slug không tồn tại về trang chủ (vẫn trả 200 + ảnh og mặc định)
      // → chỉ nhận trang sản phẩm thật có đường dẫn kết thúc bằng /<slug>.html.
      const finalPath = (() => {
        try {
          return new URL(res.url || `${origin}/${slug}.html`).pathname.toLowerCase();
        } catch {
          return "";
        }
      })();
      const isProductPage = res.ok && finalPath.endsWith(`/${slug.toLowerCase()}.html`);
      if (isProductPage) {
        const html = await res.text();
        const ogMatch =
          html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ??
          html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
        const rawOg = ogMatch?.[1]?.trim();
        if (rawOg && !/^data:/i.test(rawOg) && !/(social-boi|logo)/i.test(rawOg)) {
          try {
            value = {
              imageUrl: new URL(rawOg, `${origin}/`).toString(),
              productUrl: `${origin}/${slug}.html`,
            };
          } catch {
            value = null;
          }
        }
        if (!value) {
          const imgMatches = [...html.matchAll(/<img[^>]+(?:data-src|src)=["']([^"']+)["'][^>]*>/gi)];
          for (const m of imgMatches) {
            const raw = (m[1] || "").trim();
            if (!raw || /^data:/i.test(raw) || /logo/i.test(raw)) continue;
            try {
              value = {
                imageUrl: new URL(raw, `${origin}/`).toString(),
                productUrl: `${origin}/${slug}.html`,
              };
              break;
            } catch {
              // thử ảnh kế tiếp
            }
          }
        }
      }
    } catch {
      value = null;
    }
    cache.set(key, { value, fetchedAt: Date.now() });
    if (value) return value;
  }
  return null;
}

function mergeWebsiteItems(fresh: OrderItem[], existing: OrderItem[]): OrderItem[] {
  const existingByName = new Map(existing.map((it) => [it.name.trim().toLowerCase(), it]));
  return fresh.map((item, idx) => {
    const prev = existingByName.get(item.name.trim().toLowerCase()) ?? existing[idx];
    if (!prev) return item;
    return {
      ...item,
      price: item.price > 0 ? item.price : prev.price,
      imageUrl: item.imageUrl || prev.imageUrl || null,
      productUrl: item.productUrl || prev.productUrl || null,
    };
  });
}

async function buildWebsiteItemsFromSummary(
  summary: string | null | undefined,
  origin: string
): Promise<OrderItem[]> {
  const parts = parseItemsSummaryFallback(summary);
  const items: OrderItem[] = [];
  for (const part of parts) {
    const found = await lookupWebsiteProductImage(origin, part.name);
    items.push({
      ...part,
      imageUrl: found?.imageUrl ?? part.imageUrl,
      productUrl: found?.productUrl ?? part.productUrl ?? null,
    });
  }
  return items;
}

/**
 * Quét các đơn website cũ bị thiếu itemsJson / thiếu ảnh sản phẩm (kể cả đơn đã
 * ra khỏi 30 đơn mới nhất trên trang quản trị) và bổ sung chi tiết từ website.
 */
const websiteDetailFailureGlobal = globalThis as unknown as {
  __bsWebsiteDetailFailureCache?: Map<string, number>;
};

function getWebsiteDetailFailureCache() {
  return (websiteDetailFailureGlobal.__bsWebsiteDetailFailureCache ??= new Map());
}

const websiteEmailProbeGlobal = globalThis as unknown as {
  __bsWebsiteEmailProbeCache?: Map<string, number>;
};

/** Cache các đơn đã thử lấy email từ website nhưng khách không nhập email (tránh gọi lại mỗi lần sync) */
function getWebsiteEmailProbeCache() {
  return (websiteEmailProbeGlobal.__bsWebsiteEmailProbeCache ??= new Map());
}

async function backfillWebsiteOrderItems(cfg: WebsiteConfig): Promise<number> {
  const stale = await prisma.order.findMany({
    where: {
      externalId: { startsWith: WEBSITE_EXTERNAL_ID_PREFIX },
      OR: [
        { itemsJson: null },
        { itemsJson: "" },
        { itemsJson: "[]" },
        { itemsJson: { contains: '"imageUrl":null' } },
        { customerEmail: null },
      ],
    },
    select: {
      id: true,
      externalId: true,
      itemsSummary: true,
      itemsJson: true,
      customerEmail: true,
      companyName: true,
      taxCode: true,
      customerType: true,
    },
    orderBy: { createdAt: "desc" },
    take: 80,
  });
  if (stale.length === 0) return 0;

  const origin = new URL(cfg.adminUrl).origin;
  const failureCache = getWebsiteDetailFailureCache();
  const probeCache = getWebsiteEmailProbeCache();
  const DETAIL_FAILURE_TTL_MS = 30 * 60 * 1000;
  const EMAIL_PROBE_TTL_MS = 6 * 60 * 60 * 1000;
  const MAX_DETAIL_FETCHES_PER_RUN = 20;
  let detailFetches = 0;
  let processed = 0;
  let filled = 0;
  const now = Date.now();
  for (const row of stale) {
    if (processed >= 20) break;
    const orderId = (row.externalId || "").slice(WEBSITE_EXTERNAL_ID_PREFIX.length);
    if (!orderId) continue;
    const needItems = websiteItemsNeedEnrichment(row.itemsJson);
    const emailProbedAt = probeCache.get(orderId);
    const emailRecentlyProbed =
      typeof emailProbedAt === "number" && now - emailProbedAt < EMAIL_PROBE_TTL_MS;
    const needEmail = !row.customerEmail && !emailRecentlyProbed;
    if (!needItems && !needEmail) continue;
    if (!needItems && detailFetches >= MAX_DETAIL_FETCHES_PER_RUN) continue;
    processed++;
    const existingItems = parseOrderItemsJson(row.itemsJson);
    let nextItems: OrderItem[] | null = needItems ? null : existingItems;
    let detailEmail: string | null = null;
    let detailTaxCode: string | null = null;
    let detailCompanyName: string | null = null;

    const failedAt = failureCache.get(orderId);
    const detailRecentlyFailed =
      typeof failedAt === "number" && now - failedAt < DETAIL_FAILURE_TTL_MS;
    if (!detailRecentlyFailed && detailFetches < MAX_DETAIL_FETCHES_PER_RUN) {
      detailFetches++;
      try {
        const detail = await fetchOrderDetail(cfg, orderId);
        const extractedFromNote = extractInvoiceInfoFromText(detail.note);
        detailEmail = detail.email?.trim() || extractedFromNote.email || null;
        detailTaxCode = extractedFromNote.taxCode;
        detailCompanyName = extractedFromNote.companyName;
        if (needEmail) probeCache.set(orderId, now);
        if (needItems && detail.items.length > 0) {
          nextItems = mergeWebsiteItems(detail.items, existingItems);
        }
      } catch {
        // Trang chi tiết đơn không còn trên website (đơn test bị xoá / lỗi 500)
        // → thử lấy ảnh sản phẩm theo tên món bên dưới, tránh gọi lại liên tục.
        failureCache.set(orderId, now);
      }
    }
    if (needItems && (!nextItems || nextItems.length === 0)) {
      const fallback = await buildWebsiteItemsFromSummary(row.itemsSummary, origin);
      if (fallback.some((it) => it.imageUrl)) {
        nextItems = mergeWebsiteItems(fallback, existingItems);
      }
    }

    const nextEmail = detailEmail || row.customerEmail || null;
    const nextTaxCode = row.taxCode || detailTaxCode || null;
    const nextCompanyName = row.companyName || detailCompanyName || null;
    const becomeCorporate = Boolean(detailTaxCode) && row.customerType !== "CORPORATE";
    const nextItemsJson =
      needItems && nextItems && nextItems.length > 0
        ? serializeOrderItems(nextItems)
        : row.itemsJson;
    const itemsChanged = nextItemsJson !== row.itemsJson;
    const emailChanged = (nextEmail || null) !== (row.customerEmail || null);
    const taxCodeChanged = (nextTaxCode || null) !== (row.taxCode || null);
    const companyNameChanged = (nextCompanyName || null) !== (row.companyName || null);
    if (
      !itemsChanged &&
      !emailChanged &&
      !taxCodeChanged &&
      !companyNameChanged &&
      !becomeCorporate
    ) {
      continue;
    }

    try {
      await prisma.order.update({
        where: { id: row.id },
        data: {
          ...(itemsChanged ? { itemsJson: nextItemsJson } : {}),
          ...(emailChanged ? { customerEmail: nextEmail } : {}),
          ...(taxCodeChanged ? { taxCode: nextTaxCode } : {}),
          ...(companyNameChanged ? { companyName: nextCompanyName } : {}),
          ...(becomeCorporate
            ? { customerType: "CORPORATE", sheetName: "Doanh_Nghiep" }
            : {}),
        },
      });
      filled++;
    } catch (err) {
      console.warn(
        `[website] Không cập nhật được ảnh/email cho đơn ${row.externalId}:`,
        err instanceof Error ? err.message : err
      );
    }
  }
  if (probeCache.size > 500) {
    for (const [key, ts] of probeCache) {
      if (now - ts >= EMAIL_PROBE_TTL_MS) probeCache.delete(key);
    }
  }
  return filled;
}

function cardToSnapshot(card: WebsiteOrderCard): WebsiteCardSnapshot {
  return {
    code: card.code,
    totalAmount: card.totalAmount,
    statusLabel: card.statusLabel,
    customerName: card.customerName,
    phone: card.phone,
    address: card.address,
    paymentMethod: card.paymentMethod,
    paymentStatusLabel: card.paymentStatusLabel,
  };
}

function normalizeSnapshotText(value: string | null | undefined): string {
  return (value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function cardSnapshotsEqual(a: WebsiteCardSnapshot, b: WebsiteCardSnapshot): boolean {
  return (
    a.totalAmount === b.totalAmount &&
    normalizeSnapshotText(a.statusLabel) === normalizeSnapshotText(b.statusLabel) &&
    normalizeSnapshotText(a.customerName) === normalizeSnapshotText(b.customerName) &&
    normalizeSnapshotText(a.phone) === normalizeSnapshotText(b.phone) &&
    normalizeSnapshotText(a.address) === normalizeSnapshotText(b.address) &&
    normalizeSnapshotText(a.paymentMethod) === normalizeSnapshotText(b.paymentMethod) &&
    normalizeSnapshotText(a.paymentStatusLabel) === normalizeSnapshotText(b.paymentStatusLabel)
  );
}

async function upsertWebsiteOrder(
  detail: WebsiteOrderDetail,
  card: WebsiteOrderCard,
  existing: Order | null
): Promise<{ order: Order; isNew: boolean; changed: boolean }> {
  const mapped = mapWebsiteDetailToOrder(detail, card);

  if (!existing) {
    const created = await prisma.order.create({
      data: {
        orderCode: mapped.orderCode,
        externalId: mapped.externalId,
        customerType: mapped.customerType,
        source: mapped.source,
        salesRep: mapped.salesRep,
        deliveryDate: mapped.orderDateOnly,
        paymentStatus: mapped.paymentStatus,
        orderStatus: mapped.orderStatus,
        totalAmount: mapped.totalAmount,
        depositAmount: mapped.depositAmount,
        remainingAmount: mapped.remainingAmount,
        customerName: mapped.customerName,
        phone: mapped.phone,
        address: mapped.address,
        customerEmail: mapped.customerEmail,
        companyName: mapped.companyName,
        taxCode: mapped.taxCode,
        itemsSummary: mapped.itemsSummary,
        itemsJson: mapped.itemsJson,
        notes: mapped.notes,
        sheetName: mapped.sheetName,
        syncStatus: "PENDING",
        createdAt: mapped.orderDate ?? new Date(),
        logs: {
          create: {
            action: "WEBSITE_SYNC",
            detail: `Nhận mới đơn từ website boisaffron.vn (${detail.orderStatusLabel || card.statusLabel || "Mới"} / ${
              detail.paymentStatusLabel || card.paymentStatusLabel || "Chưa thanh toán"
            })`,
            actor: "Website",
          },
        },
      },
    });

    await prisma.syncLog.create({
      data: {
        direction: "FROM_WEBSITE",
        status: "SUCCESS",
        orderCode: created.orderCode,
        message: `Nhận mới đơn từ website boisaffron.vn → ${created.sheetName}`,
      },
    });

    // Báo realtime ngay khi đơn đã vào DB (không chờ đồng bộ Google Sheet)
    notifyOrdersChanged("website-sync");
    await syncOrderToGoogleSheet(created.id);
    const fresh = await prisma.order.findUnique({ where: { id: created.id } });
    return { order: fresh ?? created, isNew: true, changed: true };
  }

  const nextAddress = mapped.address || existing.address;
  const nextItems = mapped.itemsSummary || existing.itemsSummary;
  const nextEmail = mapped.customerEmail || existing.customerEmail || null;
  const nextCompanyName = mapped.companyName || existing.companyName || null;
  const nextTaxCode = mapped.taxCode || existing.taxCode || null;
  const fieldsChanged =
    existing.customerType !== mapped.customerType ||
    existing.source !== mapped.source ||
    existing.paymentStatus !== mapped.paymentStatus ||
    existing.orderStatus !== mapped.orderStatus ||
    existing.totalAmount !== mapped.totalAmount ||
    existing.depositAmount !== mapped.depositAmount ||
    existing.remainingAmount !== mapped.remainingAmount ||
    existing.customerName !== mapped.customerName ||
    existing.phone !== mapped.phone ||
    (existing.address || null) !== (nextAddress || null) ||
    (existing.customerEmail || null) !== nextEmail ||
    (existing.companyName || null) !== nextCompanyName ||
    (existing.taxCode || null) !== nextTaxCode ||
    existing.itemsSummary !== nextItems ||
    (existing.itemsJson ?? null) !== mapped.itemsJson ||
    existing.sheetName !== mapped.sheetName;

  if (!fieldsChanged) {
    return { order: existing, isNew: false, changed: false };
  }

  const updated = await prisma.order.update({
    where: { id: existing.id },
    data: {
      externalId: mapped.externalId,
      customerType: mapped.customerType,
      source: mapped.source,
      salesRep: existing.salesRep || mapped.salesRep,
      deliveryDate: existing.deliveryDate ?? mapped.orderDateOnly,
      paymentStatus: mapped.paymentStatus,
      orderStatus: mapped.orderStatus,
      totalAmount: mapped.totalAmount,
      depositAmount: mapped.depositAmount,
      remainingAmount: mapped.remainingAmount,
      customerName: mapped.customerName,
      phone: mapped.phone,
      address: nextAddress,
      customerEmail: nextEmail,
      companyName: nextCompanyName,
      taxCode: nextTaxCode,
      itemsSummary: nextItems,
      itemsJson: mapped.itemsJson,
      sheetName: mapped.sheetName,
      syncStatus: "PENDING",
      logs: {
        create: {
          action: "WEBSITE_SYNC",
          detail: `Cập nhật từ website boisaffron.vn (${mapped.orderStatus} / ${mapped.paymentStatus})`,
          actor: "Website",
        },
      },
    },
  });

  await prisma.syncLog.create({
    data: {
      direction: "FROM_WEBSITE",
      status: "SUCCESS",
      orderCode: updated.orderCode,
      message: `Cập nhật đơn từ website boisaffron.vn → ${updated.sheetName}`,
    },
  });

  // Báo realtime ngay khi DB đã cập nhật trạng thái/giá trị đơn từ website
  notifyOrdersChanged("website-sync");
  await syncOrderToGoogleSheet(updated.id);
  const fresh = await prisma.order.findUnique({ where: { id: updated.id } });
  return { order: fresh ?? updated, isNew: false, changed: true };
}

/* ============================================================================
 *  ĐỒNG BỘ ĐƠN MỚI / CẬP NHẬT
 * ========================================================================== */

function emptyLastState(): WebsiteLastSyncState {
  return {
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastStatus: null,
    lastMessage: "",
    checked: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    skipped: 0,
    failed: 0,
    itemsBackfilled: 0,
    totalOrders: null,
    durationMs: 0,
    pagesScanned: 0,
    sweepPage: 3,
    maxKnownOrderId: 0,
  };
}

function parseWebsiteCardId(cardId: string): number {
  const n = Number(String(cardId || "").trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function executeWebsiteSync(trigger: WebsiteSyncTrigger): Promise<WebsiteSyncResult> {
  const startedAt = Date.now();
  const cfg = await getWebsiteConfig();

  if (!isWebsiteConfigComplete(cfg)) {
    const message = "Chưa cấu hình tài khoản quản trị website boisaffron.vn.";
    return {
      ok: false,
      trigger,
      message,
      error: message,
      checked: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      failed: 0,
      totalOrders: null,
      durationMs: Date.now() - startedAt,
      finishedAt: new Date().toISOString(),
    };
  }

  const previousState = await getWebsiteLastSyncState();

  try {
    const firstList = await fetchOrderListPage(cfg, 1);
    const totalPages = Math.max(1, firstList.totalPages ?? 1);
    const snapshots = await readSnapshots();

    // Mốc ID đơn lớn nhất đã biết (chỉ tăng khi đã quét đủ trang tới biên cũ).
    // Dùng để phân biệt đơn MỚI thực sự với lịch sử ~1.200 đơn cũ chưa từng nhập.
    let knownMaxOrderId = Number(previousState?.maxKnownOrderId) || 0;
    if (knownMaxOrderId <= 0) {
      for (const key of Object.keys(snapshots)) {
        const n = Number(key);
        if (Number.isFinite(n) && n > knownMaxOrderId) knownMaxOrderId = n;
      }
      const existingWebsiteRows = await prisma.order.findMany({
        where: {
          source: "WEBSITE",
          externalId: { startsWith: WEBSITE_EXTERNAL_ID_PREFIX },
        },
        select: { externalId: true },
      });
      for (const row of existingWebsiteRows) {
        const rawId = (row.externalId || "").slice(WEBSITE_EXTERNAL_ID_PREFIX.length);
        const n = Number(rawId);
        if (Number.isFinite(n) && n > knownMaxOrderId) knownMaxOrderId = n;
      }
    }

    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let skipped = 0;
    let failed = 0;
    const errors: string[] = [];

    const pages: Array<{ page: number; list: WebsiteParsedOrderList }> = [
      { page: 1, list: firstList },
    ];

    // 1) Luôn kiểm tra 2 trang đầu (60 đơn mới nhất) để bắt cập nhật trạng thái nhanh.
    // 2) Nếu có đơn mới (ID > mốc đã biết) ở trang cuối vừa quét, quét tiếp trang kế
    //    cho tới khi hết đơn mới → không bỏ sót khi có >30 đơn mới trong một chu kỳ.
    let frontierFailed = false;
    let needFrontierPage = firstList.orders.some(
      (c) => parseWebsiteCardId(c.id) > knownMaxOrderId
    );
    for (let page = 2; page <= totalPages && (page <= 2 || needFrontierPage); page++) {
      try {
        const list = await fetchOrderListPage(cfg, page);
        pages.push({ page, list });
        needFrontierPage = list.orders.some(
          (c) => parseWebsiteCardId(c.id) > knownMaxOrderId
        );
      } catch (err) {
        frontierFailed = true;
        failed++;
        if (errors.length < 8) {
          errors.push(`Trang ${page}: ${toWebsiteErrorMessage(err)}`);
        }
        break;
      }
    }

    // 3) Luân phiên quét thêm 1 trang cũ (từ trang 3 trở đi) mỗi chu kỳ để bắt
    //    thay đổi trạng thái của các đơn đã nhập nhưng đã trôi khỏi 60 đơn đầu.
    const scannedPageSet = new Set(pages.map((p) => p.page));
    let nextSweepPage = 3;
    if (totalPages >= 3) {
      let candidate = Number(previousState?.sweepPage) || 3;
      if (candidate < 3 || candidate > totalPages) candidate = 3;
      while (candidate <= totalPages && scannedPageSet.has(candidate)) candidate++;
      if (candidate > totalPages) {
        candidate = 3;
        while (candidate <= totalPages && scannedPageSet.has(candidate)) candidate++;
      }
      if (candidate <= totalPages) {
        try {
          const list = await fetchOrderListPage(cfg, candidate);
          pages.push({ page: candidate, list });
          scannedPageSet.add(candidate);
        } catch (err) {
          failed++;
          if (errors.length < 8) {
            errors.push(`Trang ${candidate}: ${toWebsiteErrorMessage(err)}`);
          }
        }
        nextSweepPage = candidate + 1 > totalPages ? 3 : candidate + 1;
      }
    }

    // Gộp thẻ đơn theo ID (đề phòng đơn dịch trang giữa các lần tải).
    const cardMap = new Map<string, WebsiteOrderCard>();
    for (const entry of pages) {
      for (const card of entry.list.orders) {
        if (!cardMap.has(card.id)) cardMap.set(card.id, card);
      }
    }
    const cards = [...cardMap.values()];
    const pagesScanned = pages.length;

    let maxSeenOrderId = knownMaxOrderId;
    for (const card of cards) {
      const idNum = parseWebsiteCardId(card.id);
      if (idNum > maxSeenOrderId) maxSeenOrderId = idNum;
    }

    const externalIds = cards.map((c) => `${WEBSITE_EXTERNAL_ID_PREFIX}${c.id}`);
    const existingOrders = externalIds.length
      ? await prisma.order.findMany({ where: { externalId: { in: externalIds } } })
      : [];
    const existingByExternalId = new Map(existingOrders.map((o) => [o.externalId || "", o]));

    for (const card of cards) {
      const externalId = `${WEBSITE_EXTERNAL_ID_PREFIX}${card.id}`;
      const existing = existingByExternalId.get(externalId) ?? null;
      const prevSnapshot = snapshots[card.id];
      const cardSnapshot = cardToSnapshot(card);

      // Đơn đã có đủ chi tiết sản phẩm (itemsJson) và thẻ đơn không đổi → bỏ qua.
      // Nếu đơn cũ chưa có itemsJson (trước khi nâng cấp) thì vẫn tải trang chi tiết
      // 1 lần để bổ sung ảnh sản phẩm / đơn giá cho popup chi tiết đơn hàng.
      if (
        existing &&
        prevSnapshot &&
        cardSnapshotsEqual(prevSnapshot.card, cardSnapshot) &&
        existing.itemsJson !== null &&
        !websiteItemsNeedEnrichment(existing.itemsJson)
      ) {
        unchanged++;
        continue;
      }

      // Đơn đã từng nhập nhưng bị xóa khỏi app → không tự nhập lại (tránh đơn "sống lại")
      if (!existing && prevSnapshot) {
        skipped++;
        continue;
      }

      // Không tự nhập lịch sử cũ: chỉ tạo đơn mới có ID lớn hơn mốc đã biết.
      if (!existing && !prevSnapshot) {
        const idNum = parseWebsiteCardId(card.id);
        if (idNum <= 0 || idNum <= knownMaxOrderId) {
          continue;
        }
      }

      try {
        const detail = await fetchOrderDetail(cfg, card.id);
        const outcome = await upsertWebsiteOrder(detail, card, existing);
        if (outcome.isNew) created++;
        else if (outcome.changed) updated++;
        else unchanged++;

        snapshots[card.id] = {
          card: cardSnapshot,
          orderCode: outcome.order.orderCode,
          updatedAt: new Date().toISOString(),
        };
      } catch (err) {
        failed++;
        if (errors.length < 8) {
          errors.push(`#${card.id}: ${toWebsiteErrorMessage(err)}`);
        }
      }
    }

    await writeSnapshots(snapshots);

    // Chỉ nâng mốc ID khi đã quét trọn vẹn vùng đơn mới (không bị lỗi tải trang).
    // Nếu lỗi giữa chừng, giữ mốc cũ để chu kỳ sau quét bù tiếp các đơn mới còn lại.
    const frontierComplete = !frontierFailed && (!needFrontierPage || pagesScanned >= totalPages || scannedPageSet.has(totalPages));
    const nextMaxKnownOrderId = frontierComplete
      ? Math.max(knownMaxOrderId, maxSeenOrderId)
      : knownMaxOrderId;

    // Bổ sung ảnh/chi tiết sản phẩm cho các đơn website cũ còn thiếu (kể cả đơn đã
    // ra khỏi 30 đơn mới nhất hoặc không còn trang chi tiết trên website).
    let itemsBackfilled = 0;
    try {
      itemsBackfilled = await backfillWebsiteOrderItems(cfg);
    } catch (err) {
      console.warn(
        "[website] Không bổ sung được chi tiết sản phẩm cho đơn cũ:",
        err instanceof Error ? err.message : err
      );
    }

    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt;
    const extras = [
      failed ? `${failed} lỗi` : "",
      itemsBackfilled > 0 ? `bổ sung chi tiết ${itemsBackfilled} đơn cũ` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const message = `Đã kiểm tra ${pagesScanned} trang (${cards.length} đơn): ${created} đơn mới, ${updated} cập nhật, ${unchanged} không đổi${
      skipped ? `, ${skipped} bỏ qua` : ""
    }${extras ? `, ${extras}` : ""}.`;

    const state: WebsiteLastSyncState = {
      lastAttemptAt: new Date(startedAt).toISOString(),
      lastSuccessAt: failed === 0 ? finishedAt.toISOString() : previousState?.lastSuccessAt ?? null,
      lastStatus: failed === 0 ? "SUCCESS" : "PARTIAL",
      lastMessage: message,
      checked: cards.length,
      created,
      updated,
      unchanged,
      skipped,
      failed,
      itemsBackfilled,
      totalOrders: firstList.totalOrders,
      durationMs,
      pagesScanned,
      sweepPage: nextSweepPage,
      maxKnownOrderId: nextMaxKnownOrderId,
    };
    await writeLastSyncState(state);

    // Có đơn mới hoặc đơn đổi trạng thái → báo ngay tới mọi trình duyệt đang mở app
    // để bảng đơn và báo cáo doanh thu cập nhật tức thì.
    if (created > 0 || updated > 0 || itemsBackfilled > 0) {
      notifyOrdersChanged("website-sync");
    }

    return {
      ok: true,
      trigger,
      message,
      error: failed > 0 ? errors[0] : undefined,
      errors: errors.length ? errors : undefined,
      checked: cards.length,
      created,
      updated,
      unchanged,
      skipped,
      failed,
      itemsBackfilled,
      totalOrders: firstList.totalOrders,
      durationMs,
      finishedAt: finishedAt.toISOString(),
    };
  } catch (err) {
    const message = toWebsiteErrorMessage(err);
    const finishedAt = new Date();
    const previous = previousState ?? (await getWebsiteLastSyncState());
    const failedState: WebsiteLastSyncState = {
      ...(previous ?? emptyLastState()),
      lastAttemptAt: new Date(startedAt).toISOString(),
      lastStatus: "FAILED",
      lastMessage: message,
      checked: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      failed: 0,
      itemsBackfilled: 0,
      durationMs: finishedAt.getTime() - startedAt,
    };
    await writeLastSyncState(failedState);

    // Tránh ghi log lỗi lặp lại mỗi chu kỳ tự động nếu cùng một lỗi
    if (
      trigger === "manual" ||
      previous?.lastStatus !== "FAILED" ||
      previous?.lastMessage !== message
    ) {
      await prisma.syncLog
        .create({
          data: {
            direction: "FROM_WEBSITE",
            status: "FAILED",
            orderCode: null,
            message: `Lỗi đồng bộ website: ${message}`.slice(0, 900),
          },
        })
        .catch(() => undefined);
    }

    return {
      ok: false,
      trigger,
      message,
      error: message,
      checked: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      failed: 0,
      totalOrders: null,
      durationMs: finishedAt.getTime() - startedAt,
      finishedAt: finishedAt.toISOString(),
    };
  }
}

/** Chạy đồng bộ (có khóa chống chạy chồng nhau trong cùng tiến trình). */
export function runWebsiteSync(trigger: WebsiteSyncTrigger = "manual"): Promise<WebsiteSyncResult> {
  const runtime = getRuntimeState();
  if (runtime.syncPromise) return runtime.syncPromise;

  const promise = executeWebsiteSync(trigger).finally(() => {
    if (runtime.syncPromise === promise) runtime.syncPromise = null;
  });
  runtime.syncPromise = promise;
  return promise;
}

/**
 * Được gọi định kỳ bởi timer và khi dashboard gọi /api/orders.
 * Tự bỏ qua nếu chưa cấu hình, đang tắt tự động, chưa tới chu kỳ hoặc đang đồng bộ.
 */
export async function maybeRunWebsiteAutoSync(): Promise<WebsiteSyncResult | null> {
  const runtime = getRuntimeState();
  if (runtime.syncPromise) return null;

  let cfg: WebsiteConfig;
  let last: WebsiteLastSyncState | null;
  try {
    [cfg, last] = await Promise.all([getWebsiteConfig(), getWebsiteLastSyncState()]);
  } catch {
    return null;
  }

  if (!cfg.autoSync || !isWebsiteConfigComplete(cfg)) return null;
  if (runtime.syncPromise) return null;

  const lastAttemptMs = last?.lastAttemptAt ? Date.parse(last.lastAttemptAt) : 0;
  const intervalMs = cfg.pollIntervalSeconds * 1000;
  if (Number.isFinite(lastAttemptMs) && lastAttemptMs > 0 && Date.now() - lastAttemptMs < intervalMs) {
    return null;
  }

  return runWebsiteSync("auto");
}

/**
 * Bộ hẹn giờ chạy nền (gọi 1 lần từ src/instrumentation.ts).
 * Dùng globalThis để tránh tạo trùng khi Next.js hot-reload ở môi trường dev.
 */
export function startWebsiteAutoSyncTimer(): void {
  const runtime = getRuntimeState();
  if (runtime.autoTimer) return;

  const tick = () => {
    void maybeRunWebsiteAutoSync().catch((err) => {
      console.error("[website-sync] Lỗi đồng bộ tự động:", err);
    });
  };

  runtime.autoKick = setTimeout(tick, 6000);
  runtime.autoTimer = setInterval(tick, 15000);

  const unref = (handle: unknown) => {
    const maybe = handle as { unref?: () => void } | null;
    try {
      maybe?.unref?.();
    } catch {
      // Không bắt buộc phải unref
    }
  };
  unref(runtime.autoKick);
  unref(runtime.autoTimer);
}
