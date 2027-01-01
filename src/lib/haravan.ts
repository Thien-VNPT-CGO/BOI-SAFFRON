import crypto from "crypto";
import type { Order } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { syncOrderToGoogleSheet } from "@/lib/google-sheets";
import { notifyOrdersChanged } from "@/lib/order-events";
import {
  parseOrderItemsJson,
  serializeOrderItems,
  type OrderItem,
} from "@/lib/order-items";
import { isHaravanSetTitle, resolveHaravanSetForLineItem } from "@/lib/haravan-sets";
import { extractInvoiceInfoFromText } from "@/lib/invoice-extract";

export interface HaravanConfig {
  accessToken: string;
  shopDomain: string; // Optional: e.g. "boisaffron.myharavan.com" (nếu trống dùng apis.haravan.com/com)
  webhookSecret: string;
  verifyToken: string;
  b2bThresholdVnd: number;
  /** Chỉ nhập các đơn Haravan có sản phẩm thuộc thương hiệu (vendor) này */
  brandFilter: string;
}

export const DEFAULT_HARAVAN_BRAND_FILTER = "Bối Saffron";

export interface HaravanAddress {
  name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  company?: string | null;
  address1?: string | null;
  address2?: string | null;
  ward?: string | null;
  district?: string | null;
  province?: string | null;
}

export interface HaravanLineItem {
  title?: string | null;
  name?: string | null;
  variant_title?: string | null;
  /** Thương hiệu sản phẩm (Haravan gọi là vendor) */
  vendor?: string | null;
  quantity?: number;
  price?: number | string;
  product_id?: number | string | null;
  variant_id?: number | string | null;
  /** Ảnh sản phẩm (nếu payload Haravan có kèm — dạng URL hoặc object { src }) */
  image?: string | { src?: string | null } | null;
  sku?: string | null;
  type?: string | null;
}

export interface HaravanFulfillment {
  status?: string | null;
  carrier_status_code?: string | null;
  carrier_status_name?: string | null;
  /** Kho lấy hàng (location) của lần giao hàng này */
  location_id?: number | string | null;
  location_name?: string | null;
  /** Mốc thời gian giao hàng thực tế (ISO) do Haravan ghi nhận */
  created_at?: string | null;
  updated_at?: string | null;
  delivered_date?: string | null;
  delivering_date?: string | null;
  ready_to_pick_date?: string | null;
  /** Thuộc tính tuỳ chỉnh của lần giao hàng (có thể chứa ngày giao dự kiến) */
  note_attributes?: Array<{ name?: string | null; value?: string | null }> | null;
}

export interface HaravanTransaction {
  kind?: string | null;
  status?: string | null;
  amount?: number | string;
}

export interface HaravanOrderPayload {
  id: number | string;
  order_number?: string | number | null;
  name?: string | null;
  created_at?: string | null;
  cancelled_at?: string | null;
  cancelled_status?: string | null;
  confirmed_status?: string | null;
  financial_status?: string | null;
  fulfillment_status?: string | null;
  gateway?: string | null;
  source_name?: string | null;
  source?: string | null;
  tags?: string | null;
  note?: string | null;
  note_attributes?: Array<{ name?: string | null; value?: string | null }> | null;
  total_price?: number | string | null;
  total_outstanding?: number | string | null;
  user_id?: number | string | null;
  email?: string | null;
  /** Kho lấy hàng được gán cho đơn (vd: "BỐI SAFFRON") */
  location_id?: number | string | null;
  location_name?: string | null;
  assigned_location_id?: number | string | null;
  assigned_location_name?: string | null;
  customer?: {
    first_name?: string | null;
    last_name?: string | null;
    phone?: string | null;
    email?: string | null;
  } | null;
  shipping_address?: HaravanAddress | null;
  billing_address?: HaravanAddress | null;
  line_items?: HaravanLineItem[] | null;
  fulfillments?: HaravanFulfillment[] | null;
  transactions?: HaravanTransaction[] | null;
}

/**
 * Chuẩn hóa Shop Domain về dạng `{slug}.myharavan.com`.
 * Chấp nhận nhiều kiểu người dùng hay dán:
 *  - "boiboi-5"                                   → "boiboi-5.myharavan.com"
 *  - "boiboi-5.myharavan.com"                     → giữ nguyên
 *  - "https://boiboi-5.myharavan.com/admin/..."   → "boiboi-5.myharavan.com"
 *  - "https://admin.haravan.com/store/boiboi-5"   → "boiboi-5.myharavan.com"
 */
export function normalizeHaravanShopDomain(raw: string): string {
  let v = (raw || "").trim();
  if (!v) return "";
  v = v.replace(/^https?:\/\//i, "").replace(/\/+$/, "");

  // URL trang quản trị Haravan: admin.haravan.com/store/{slug}[/...]
  const adminMatch = v.match(/^[^/]+\/store\/([^/?#]+)/i);
  if (adminMatch) {
    return `${adminMatch[1].toLowerCase()}.myharavan.com`;
  }

  // Người dùng chỉ nhập slug (không có dấu chấm)
  if (!v.includes(".")) {
    return `${v.toLowerCase()}.myharavan.com`;
  }

  // Có path phía sau → chỉ lấy host
  const host = v.split(/[/?#]/)[0].toLowerCase();
  return host;
}

export async function getHaravanConfig(): Promise<HaravanConfig> {
  const settings = await prisma.appSetting.findMany();
  const map = new Map(settings.map((s) => [s.key, s.value]));

  return {
    accessToken: (
      map.get("HARAVAN_ACCESS_TOKEN") ||
      process.env.HARAVAN_ACCESS_TOKEN ||
      ""
    ).trim(),
    shopDomain: normalizeHaravanShopDomain(
      map.get("HARAVAN_SHOP_DOMAIN") ||
      process.env.HARAVAN_SHOP_DOMAIN ||
      ""
    ),
    webhookSecret: (
      map.get("HARAVAN_WEBHOOK_SECRET") ||
      process.env.HARAVAN_WEBHOOK_SECRET ||
      ""
    ).trim(),
    verifyToken: (
      map.get("HARAVAN_VERIFY_TOKEN") ||
      process.env.HARAVAN_VERIFY_TOKEN ||
      "boisaffron-haravan-verify-2026"
    ).trim(),
    b2bThresholdVnd: Number(map.get("B2B_THRESHOLD_VND") || 10000000),
    brandFilter:
      (
        map.get("HARAVAN_BRAND_FILTER") ||
        process.env.HARAVAN_BRAND_FILTER ||
        DEFAULT_HARAVAN_BRAND_FILTER
      ).trim() || DEFAULT_HARAVAN_BRAND_FILTER,
  };
}

/** So khớp không phân biệt hoa/thường, có/không dấu tiếng Việt, khoảng trắng thừa */
function normalizeForCompare(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Các thương hiệu (vendor) xuất hiện trong đơn hàng */
export function getHaravanOrderBrands(order: HaravanOrderPayload): string[] {
  return getHaravanOrderBrandSignals(order).vendors;
}

/* ============================================================================
 *  NHẬN DIỆN ĐƠN THUỘC THƯƠNG HIỆU (mặc định: "Bối Saffron")
 *  Một đơn được nhận nếu khớp MỘT TRONG BA dấu hiệu:
 *   1. vendor  — ít nhất 1 line_item có "Thương hiệu" (vendor) trùng tên thương hiệu
 *   2. location — kho lấy hàng của đơn / lần giao hàng có tên trùng thương hiệu
 *                 (Haravan Admin hiển thị "Kho lấy hàng: BỐI SAFFRON")
 *   3. product  — sản phẩm trong đơn (theo product_id) thuộc danh mục sản phẩm
 *                 có vendor trùng thương hiệu (kể cả sản phẩm combo)
 * ========================================================================== */

export interface HaravanOrderBrandSignals {
  vendors: string[];
  /** Tên kho lấy hàng lấy trực tiếp từ payload đơn (assigned_location_name, location_name, fulfillments[].location_name) */
  locations: string[];
  /** ID kho lấy hàng (để tra tên kho qua API locations nếu payload không kèm tên) */
  locationIds: string[];
  /** ID sản phẩm trong đơn (để đối chiếu vendor trong danh mục sản phẩm) */
  productIds: string[];
}

export function getHaravanOrderBrandSignals(order: HaravanOrderPayload): HaravanOrderBrandSignals {
  const vendors = new Set<string>();
  const productIds = new Set<string>();

  for (const item of order.line_items || []) {
    const v = (item.vendor || "").trim();
    if (v) vendors.add(v);
    if (item.product_id !== undefined && item.product_id !== null) {
      const pid = String(item.product_id).trim();
      if (pid) productIds.add(pid);
    }
  }

  const locations = new Set<string>();
  const locationIds = new Set<string>();
  const addLocation = (name?: string | null, id?: number | string | null) => {
    const n = (name || "").trim();
    if (n) locations.add(n);
    if (id !== undefined && id !== null) {
      const i = String(id).trim();
      if (i) locationIds.add(i);
    }
  };

  addLocation(order.assigned_location_name, order.assigned_location_id);
  addLocation(order.location_name, order.location_id);
  for (const f of order.fulfillments || []) {
    addLocation(f.location_name, f.location_id);
  }

  return {
    vendors: [...vendors],
    locations: [...locations],
    locationIds: [...locationIds],
    productIds: [...productIds],
  };
}

/**
 * Tên kho có khớp thương hiệu không (vd "BỐI SAFFRON", "Kho Bối Saffron", "BỐI SAFFRON - HCM").
 * Không khớp các kho khác như "Bối Bối Outlet", "KEN STORE", "MỐT LAB".
 */
export function matchesBrandLocationName(locationName: string, targetNormalized: string): boolean {
  const n = normalizeForCompare(locationName);
  if (!n || !targetNormalized) return false;
  if (n === targetNormalized) return true;
  if (n.startsWith(targetNormalized + " ") || n.endsWith(" " + targetNormalized)) return true;
  return n.includes(" " + targetNormalized + " ");
}

export type HaravanBrandMatchSource = "vendor" | "location" | "product";

export interface HaravanBrandCatalog {
  /** ID các sản phẩm trong danh mục Haravan có vendor trùng thương hiệu */
  brandProductIds: Set<string>;
  /** id kho → tên kho (từ API /admin/locations.json) */
  locationNamesById: Map<string, string>;
  productsLoaded: boolean;
  locationsLoaded: boolean;
  fetchedAt: number;
}

export interface HaravanBrandMatchContext {
  locationNamesById?: Map<string, string> | Record<string, string>;
  brandProductIds?: Set<string> | string[];
}

const HARAVAN_CATALOG_TTL_MS = 10 * 60 * 1000;
const HARAVAN_PRODUCT_LOOKUP_TTL_MS = 10 * 60 * 1000;
const HARAVAN_MAX_PRODUCT_PAGES = 100; // tối đa 5.000 sản phẩm

const globalForHaravan = globalThis as unknown as {
  __haravanBrandCatalogCache?: Map<string, HaravanBrandCatalog>;
  __haravanProductVendorCache?: Map<string, { vendor: string | null; fetchedAt: number }>;
  __haravanProductImageCache?: Map<string, { imageUrl: string | null; fetchedAt: number }>;
};

function getHaravanCatalogCache() {
  return (globalForHaravan.__haravanBrandCatalogCache ??= new Map<string, HaravanBrandCatalog>());
}

function getHaravanProductVendorCache() {
  return (globalForHaravan.__haravanProductVendorCache ??= new Map<
    string,
    { vendor: string | null; fetchedAt: number }
  >());
}

function getHaravanProductImageCache() {
  return (globalForHaravan.__haravanProductImageCache ??= new Map<
    string,
    { imageUrl: string | null; fetchedAt: number }
  >());
}

function brandCacheKey(cfg: HaravanConfig): string {
  return `${cfg.shopDomain || "apis.haravan.com"}|${normalizeForCompare(cfg.brandFilter)}`;
}

/** So khớp đồng bộ theo dấu hiệu có sẵn trong payload (+ danh mục nếu được truyền vào) */
export function resolveHaravanBrandMatchSync(
  order: HaravanOrderPayload,
  brandFilter: string,
  ctx?: HaravanBrandMatchContext
): HaravanBrandMatchSource | null {
  const target = normalizeForCompare(brandFilter);
  if (!target) return "vendor"; // Không đặt lọc thương hiệu → nhận tất cả

  const signals = getHaravanOrderBrandSignals(order);

  // 1. Vendor (Thương hiệu) của sản phẩm trong đơn
  if (signals.vendors.some((v) => normalizeForCompare(v) === target)) {
    return "vendor";
  }

  // 2. Tên kho lấy hàng có sẵn trong payload
  if (signals.locations.some((l) => matchesBrandLocationName(l, target))) {
    return "location";
  }

  // 2b. Tên kho tra từ ID kho (qua danh mục / API locations)
  if (ctx?.locationNamesById) {
    for (const id of signals.locationIds) {
      const name =
        ctx.locationNamesById instanceof Map
          ? ctx.locationNamesById.get(id)
          : ctx.locationNamesById[id];
      if (name && matchesBrandLocationName(name, target)) return "location";
    }
  }

  // 3. Sản phẩm thuộc danh mục thương hiệu (theo product_id)
  if (ctx?.brandProductIds) {
    const ids = ctx.brandProductIds;
    const hit = signals.productIds.some((pid) =>
      ids instanceof Set ? ids.has(pid) : ids.includes(pid)
    );
    if (hit) return "product";
  }

  return null;
}

/**
 * Kiểm tra đơn có thuộc thương hiệu cần nhập hay không (đồng bộ, dùng dữ liệu có sẵn trong payload).
 */
export function orderMatchesHaravanBrand(
  order: HaravanOrderPayload,
  brandFilter: string,
  ctx?: HaravanBrandMatchContext
): boolean {
  return resolveHaravanBrandMatchSync(order, brandFilter, ctx) !== null;
}

const HARAVAN_API_TIMEOUT_MS = 20000;
const HARAVAN_API_MAX_ATTEMPTS = 3;

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * API REST Haravan (token private app) luôn nằm ở apis.haravan.com/com.
 * Không dùng `{shop}.myharavan.com/admin` vì host đó trả 404 cho Bearer token.
 * Có thể ghi đè bằng biến môi trường HARAVAN_API_BASE nếu cần.
 */
export function getHaravanAdminBase(_cfg?: HaravanConfig): string {
  const override = (process.env.HARAVAN_API_BASE || "").trim().replace(/\/+$/, "");
  return override || "https://apis.haravan.com/com";
}

/**
 * Gọi API Haravan có timeout + tự thử lại khi lỗi mạng / 429 / 5xx.
 * Lỗi 4xx (trừ 429) trả về ngay để không lặp vô ích.
 */
export async function haravanAdminFetchJson(
  cfg: HaravanConfig,
  url: string,
  options?: { timeoutMs?: number; attempts?: number }
): Promise<any> {
  const timeoutMs = options?.timeoutMs ?? HARAVAN_API_TIMEOUT_MS;
  const attempts = Math.max(1, options?.attempts ?? HARAVAN_API_MAX_ATTEMPTS);
  const safeUrl = url.replace(/access_token=[^&]+/gi, "access_token=***");
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${cfg.accessToken}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        signal: controller.signal,
      });

      const retryableStatus =
        res.status === 429 || res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504;
      if (retryableStatus && attempt < attempts) {
        await res.text().catch(() => "");
        await sleepMs(500 * attempt);
        continue;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Haravan API lỗi HTTP ${res.status} (${safeUrl}): ${text.slice(0, 160)}`);
      }
      return await res.json();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Lỗi HTTP 4xx không phải 429 → không thử lại
      if (/^Haravan API lỗi HTTP 4\d\d\b/.test(message) && !/^Haravan API lỗi HTTP 429\b/.test(message)) {
        throw err;
      }
      lastError = err;
      if (attempt < attempts) {
        await sleepMs(500 * attempt);
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastError instanceof Error) {
    if (lastError.name === "AbortError") {
      throw new Error(`Haravan API không phản hồi sau ${Math.round(timeoutMs / 1000)} giây (${safeUrl}).`);
    }
    throw lastError;
  }
  throw new Error(`Không gọi được Haravan API (${safeUrl}).`);
}

/**
 * Tải danh mục nhận diện thương hiệu từ Haravan:
 * - locations.json → id → tên kho (nhận diện theo kho lấy hàng)
 * - products.json  → các product_id có vendor trùng thương hiệu (nhận diện theo sản phẩm)
 * Có cache bộ nhớ 10 phút; lỗi quyền/API không làm hỏng luồng kéo đơn (trả catalog rỗng).
 */
export async function loadHaravanBrandCatalog(
  cfg: HaravanConfig,
  options?: { forceRefresh?: boolean }
): Promise<HaravanBrandCatalog> {
  const cache = getHaravanCatalogCache();
  const key = brandCacheKey(cfg);
  const now = Date.now();
  const cached = cache.get(key);
  if (!options?.forceRefresh && cached && now - cached.fetchedAt < HARAVAN_CATALOG_TTL_MS) {
    return cached;
  }

  const catalog: HaravanBrandCatalog = {
    brandProductIds: new Set(),
    locationNamesById: new Map(),
    productsLoaded: false,
    locationsLoaded: false,
    fetchedAt: now,
  };

  const target = normalizeForCompare(cfg.brandFilter);
  if (!cfg.accessToken || !target) {
    cache.set(key, catalog);
    return catalog;
  }

  const base = getHaravanAdminBase(cfg);

  // --- Kho lấy hàng ---
  try {
    const data = await haravanAdminFetchJson(cfg, `${base}/locations.json`);
    for (const loc of Array.isArray(data?.locations) ? data.locations : []) {
      if (loc?.id !== undefined && loc?.id !== null && loc?.name) {
        catalog.locationNamesById.set(String(loc.id), String(loc.name));
      }
    }
    catalog.locationsLoaded = true;
  } catch (err) {
    console.warn(
      "[haravan] Không tải được danh sách kho (locations.json):",
      err instanceof Error ? err.message : err
    );
  }

  // --- Danh mục sản phẩm ---
  try {
    for (let page = 1; page <= HARAVAN_MAX_PRODUCT_PAGES; page++) {
      const data = await haravanAdminFetchJson(
        cfg,
        `${base}/products.json?limit=50&page=${page}`
      );
      const list: any[] = Array.isArray(data?.products) ? data.products : [];
      if (page === 1) catalog.productsLoaded = true;
      for (const p of list) {
        if (p?.id !== undefined && p?.id !== null && normalizeForCompare(p.vendor || "") === target) {
          catalog.brandProductIds.add(String(p.id));
        }
      }
      if (list.length < 50) break;
    }
  } catch (err) {
    console.warn(
      "[haravan] Không tải được danh mục sản phẩm (products.json):",
      err instanceof Error ? err.message : err
    );
  }

  catalog.fetchedAt = Date.now();
  if (cache.size > 20) cache.clear();
  cache.set(key, catalog);
  return catalog;
}

/** Tra vendor của 1 sản phẩm theo product_id (có cache) — dùng khi chưa tải được danh mục sản phẩm */
async function lookupHaravanProductVendor(
  cfg: HaravanConfig,
  productId: string
): Promise<string | null> {
  const cache = getHaravanProductVendorCache();
  const key = `${cfg.shopDomain || "apis.haravan.com"}|${productId}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < HARAVAN_PRODUCT_LOOKUP_TTL_MS) {
    return cached.vendor;
  }
  try {
    const data = await haravanAdminFetchJson(
      cfg,
      `${getHaravanAdminBase(cfg)}/products/${encodeURIComponent(productId)}.json`
    );
    const vendor = data?.product?.vendor != null ? String(data.product.vendor) : null;
    cache.set(key, { vendor, fetchedAt: Date.now() });
    return vendor;
  } catch {
    return null;
  }
}

/** Tra ảnh đại diện của 1 sản phẩm Haravan theo product_id (có cache) — best-effort */
async function lookupHaravanProductImage(
  cfg: HaravanConfig,
  productId: string
): Promise<string | null> {
  const cache = getHaravanProductImageCache();
  const key = `${cfg.shopDomain || "apis.haravan.com"}|${productId}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < HARAVAN_PRODUCT_LOOKUP_TTL_MS) {
    return cached.imageUrl;
  }
  try {
    const data = await haravanAdminFetchJson(
      cfg,
      `${getHaravanAdminBase(cfg)}/products/${encodeURIComponent(productId)}.json`
    );
    const product = data?.product;
    const raw =
      product?.image?.src ||
      product?.image?.url ||
      (Array.isArray(product?.images) ? product.images[0]?.src || product.images[0]?.url : null) ||
      product?.avatar ||
      null;
    let imageUrl = typeof raw === "string" && raw.trim() ? raw.trim() : null;
    if (imageUrl && imageUrl.startsWith("//")) imageUrl = `https:${imageUrl}`;
    cache.set(key, { imageUrl, fetchedAt: Date.now() });
    return imageUrl;
  } catch {
    cache.set(key, { imageUrl: null, fetchedAt: Date.now() });
    return null;
  }
}

function extractLineItemImage(it: HaravanLineItem): string | null {
  const raw = it.image;
  if (typeof raw === "string") return raw.trim() || null;
  if (raw && typeof raw === "object" && typeof raw.src === "string") {
    return raw.src.trim() || null;
  }
  return null;
}

/**
 * Dựng danh sách sản phẩm chi tiết (tên, số lượng, đơn giá, ảnh) cho đơn Haravan.
 * Ảnh ưu tiên lấy từ line_item; nếu thiếu thì tra API sản phẩm Haravan (best-effort, có cache).
 */
async function buildHaravanOrderItems(
  order: HaravanOrderPayload,
  cfg: HaravanConfig
): Promise<string> {
  const lineItems = Array.isArray(order.line_items) ? order.line_items : [];
  const items: OrderItem[] = lineItems.map((it) => {
    const title = it.title || it.name || "Sản phẩm";
    const variant =
      it.variant_title && it.variant_title !== "Default Title"
        ? ` (${it.variant_title})`
        : "";
    return {
      name: `${title}${variant}`,
      quantity: Math.max(1, Math.round(Number(it.quantity) || 1)),
      price: Math.max(0, Math.round(Number(it.price) || 0)),
      imageUrl: extractLineItemImage(it),
      productUrl: null,
    };
  });

  // Sản phẩm SET/COMBO (vd. "SET THE BLOOM GIFT - 980.000"): bổ sung danh sách món trong set
  // (món cố định / tự chọn + món kèm) từ cấu hình trang sản phẩm website để hiển thị ở popup chi tiết.
  if (cfg.accessToken) {
    const setCtx = {
      adminBase: getHaravanAdminBase(cfg),
      accessToken: cfg.accessToken,
      brandFilter: cfg.brandFilter,
    };
    await Promise.all(
      lineItems.map(async (it, idx) => {
        const title = it.title || it.name || "";
        if (!isHaravanSetTitle(title)) return;
        try {
          const resolved = await resolveHaravanSetForLineItem(setCtx, {
            title,
            product_id: it.product_id,
          });
          if (!resolved) return;
          items[idx].setItems = resolved.setItems;
          if (resolved.setMax) items[idx].setMax = resolved.setMax;
          items[idx].setNote = resolved.setNote;
        } catch (err) {
          console.warn(
            `[haravan] Không lấy được danh sách món của set "${title}":`,
            err instanceof Error ? err.message : err
          );
        }
      })
    );
  }

  // Bổ sung ảnh còn thiếu từ danh mục sản phẩm Haravan (tối đa 8 sản phẩm / đơn)
  if (cfg.accessToken && items.some((item) => !item.imageUrl)) {
    const productIds = lineItems.map((it) =>
      it.product_id !== undefined && it.product_id !== null ? String(it.product_id).trim() : ""
    );
    const uniqueIds = Array.from(new Set(productIds.filter(Boolean))).slice(0, 8);
    const imageByProductId = new Map<string, string | null>();
    await Promise.all(
      uniqueIds.map(async (pid) => {
        imageByProductId.set(pid, await lookupHaravanProductImage(cfg, pid));
      })
    );
    items.forEach((item, idx) => {
      if (item.imageUrl) return;
      const pid = productIds[idx];
      if (pid && imageByProductId.get(pid)) item.imageUrl = imageByProductId.get(pid) || null;
    });
  }

  return serializeOrderItems(items);
}

/**
 * Giữ lại ảnh sản phẩm đã lưu trước đó nếu lần đồng bộ này không lấy được ảnh
 * (payload thiếu line_items hoặc API sản phẩm Haravan tạm lỗi) — tránh làm mất ảnh đang có.
 */
function mergeHaravanItemsWithExisting(
  builtJson: string,
  existingJson: string | null | undefined
): string {
  const built = parseOrderItemsJson(builtJson);
  if (built.length === 0) {
    return parseOrderItemsJson(existingJson).length > 0 ? (existingJson as string) : builtJson;
  }
  const prev = parseOrderItemsJson(existingJson);
  if (prev.length === 0) return builtJson;
  const prevByName = new Map(prev.map((p) => [p.name.trim().toLowerCase(), p]));
  const merged = built.map((item, idx) => {
    const match = prevByName.get(item.name.trim().toLowerCase()) ?? prev[idx];
    const hasSet = Boolean(item.setItems && item.setItems.length > 0);
    if (item.imageUrl && hasSet) return item;
    if (!match) return item;
    // Giữ ảnh/danh sách món của set đã lưu trước đó nếu lần đồng bộ này không lấy được
    return {
      ...item,
      imageUrl: item.imageUrl || match.imageUrl || null,
      setItems: hasSet ? item.setItems : match.setItems,
      setMax: item.setMax ?? match.setMax,
      setNote: item.setNote ?? match.setNote,
    };
  });
  return serializeOrderItems(merged);
}

export interface HaravanBrandMatchResult {
  matched: boolean;
  source: HaravanBrandMatchSource | null;
  signals: HaravanOrderBrandSignals;
}

/**
 * Kiểm tra đầy đủ (async) một đơn Haravan có thuộc thương hiệu hay không:
 * vendor trong đơn → tên kho trong đơn → tên kho theo location_id → product_id thuộc danh mục thương hiệu.
 */
export async function resolveHaravanOrderBrand(
  order: HaravanOrderPayload,
  cfg: HaravanConfig,
  options?: { catalog?: HaravanBrandCatalog }
): Promise<HaravanBrandMatchResult> {
  const signals = getHaravanOrderBrandSignals(order);
  const target = normalizeForCompare(cfg.brandFilter);
  if (!target) return { matched: true, source: null, signals };

  // 1. Vendor trong line_items
  if (signals.vendors.some((v) => normalizeForCompare(v) === target)) {
    return { matched: true, source: "vendor", signals };
  }

  // 2. Tên kho có sẵn trong payload
  if (signals.locations.some((l) => matchesBrandLocationName(l, target))) {
    return { matched: true, source: "location", signals };
  }

  if (!cfg.accessToken) return { matched: false, source: null, signals };

  // 3. Cần danh mục kho / sản phẩm
  let catalog = options?.catalog;
  const needsProductCatalog =
    signals.productIds.length > 0 && (!catalog || !catalog.productsLoaded);
  const needsLocationCatalog =
    signals.locationIds.length > 0 && (!catalog || !catalog.locationsLoaded);
  if (!catalog || needsProductCatalog || needsLocationCatalog) {
    catalog = await loadHaravanBrandCatalog(cfg);
  }

  // 2b. Kho theo location_id
  for (const id of signals.locationIds) {
    const name = catalog.locationNamesById.get(id);
    if (name && matchesBrandLocationName(name, target)) {
      return { matched: true, source: "location", signals };
    }
  }

  // 3. Sản phẩm thuộc danh mục thương hiệu
  if (signals.productIds.some((pid) => catalog!.brandProductIds.has(pid))) {
    return { matched: true, source: "product", signals };
  }

  // 3b. Danh mục sản phẩm chưa tải được (vd thiếu quyền) → tra trực tiếp từng sản phẩm
  if (!catalog.productsLoaded) {
    for (const pid of signals.productIds.slice(0, 5)) {
      const vendor = await lookupHaravanProductVendor(cfg, pid);
      if (vendor && normalizeForCompare(vendor) === target) {
        return { matched: true, source: "product", signals };
      }
    }
  }

  return { matched: false, source: null, signals };
}

export function verifyHaravanHmac(rawBody: string, hmacHeader: string | null, secret: string): boolean {
  if (!secret) return true; // Nếu chưa đặt secret thì cho qua để dễ test giai đoạn đầu
  if (!hmacHeader) return false;
  const computed = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("base64");
  const a = Buffer.from(computed);
  const b = Buffer.from(hmacHeader.trim());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getHaravanOrdersBaseUrl(cfg: HaravanConfig): string {
  return `${getHaravanAdminBase(cfg)}/orders.json`;
}

type HaravanNoteAttribute = { name?: string | null; value?: string | null };

function isDeliveryAttrName(name: string | null | undefined): boolean {
  const k = String(name || "").toLowerCase();
  return k.includes("giao") || k.includes("delivery") || k.includes("date") || k.includes("ngay");
}

function readDeliveryDateFromAttributes(
  attrs: HaravanNoteAttribute[] | null | undefined
): Date | null {
  if (!Array.isArray(attrs)) return null;
  for (const attr of attrs) {
    if (!attr || !isDeliveryAttrName(attr.name)) continue;
    const parsed = tryParseDateVN(String(attr.value || ""));
    if (parsed) return parsed;
  }
  return null;
}

/**
 * Lấy ngày giao hàng của 1 lần giao (fulfillment) trên Haravan.
 * Ưu tiên note_attributes có tên ngày giao → mốc thời gian thực tế:
 *   delivered_date (đã giao) → delivering_date (đang giao) → ready_to_pick_date (đã lấy hàng) → created_at (tạo vận đơn).
 */
function parseDeliveryDateFromFulfillment(f: HaravanFulfillment): Date | null {
  const fromAttrs = readDeliveryDateFromAttributes(f.note_attributes);
  if (fromAttrs) return fromAttrs;

  const candidates = [
    f.delivered_date,
    f.delivering_date,
    f.ready_to_pick_date,
    f.created_at,
  ];
  for (const value of candidates) {
    const parsed = parseVnDateFromTimestamp(value);
    if (parsed) return parsed;
  }
  return null;
}

export function parseDeliveryDateFromOrder(order: HaravanOrderPayload): Date | null {
  // 1. Kiểm tra note_attributes (nhiều shop lưu trường Ngày giao hàng ở đây)
  const fromOrderAttrs = readDeliveryDateFromAttributes(order.note_attributes);
  if (fromOrderAttrs) return fromOrderAttrs;

  // 2. Kiểm tra trong note (VD: "Giao ngày 28/12/2026" hoặc "giao 28/12")
  if (order.note) {
    const parsed = tryParseDateVN(order.note);
    if (parsed) return parsed;
  }

  // 3. Mốc giao hàng thực tế trên Haravan (delivered_date / ready_to_pick_date / created_at của fulfillment)
  for (const f of order.fulfillments || []) {
    if (!f) continue;
    const parsed = parseDeliveryDateFromFulfillment(f);
    if (parsed) return parsed;
  }

  return null;
}

/**
 * Chuyển chuỗi timestamp ISO (vd "2026-12-28T04:19:02Z") → Date đại diện đúng NGÀY theo múi giờ Việt Nam.
 * VD: "2026-12-27T18:30:00Z" → 28/12/2026 (giờ VN).
 */
export function parseVnDateFromTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;
  const m = text.match(
    /(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?/i
  );
  if (!m) return null;

  const [, ys, ms, ds, , , , tz] = m;
  let y = Number(ys);
  let mo = Number(ms);
  let d = Number(ds);

  if (tz) {
    const dt = new Date(m[0]);
    if (isNaN(dt.getTime())) return null;
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(dt);
    y = Number(parts.find((p) => p.type === "year")?.value);
    mo = Number(parts.find((p) => p.type === "month")?.value);
    d = Number(parts.find((p) => p.type === "day")?.value);
  }

  if (!y || !mo || !d || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const result = new Date(y, mo - 1, d, 9, 0, 0);
  return isNaN(result.getTime()) ? null : result;
}

function tryParseDateVN(text: string | null | undefined): Date | null {
  if (!text) return null;
  // Ưu tiên timestamp ISO có giờ (Z / offset) → đổi về ngày theo giờ VN
  const ts = parseVnDateFromTimestamp(text);
  if (ts) return ts;
  // Format YYYY-MM-DD
  const iso = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 9, 0, 0);
    if (!isNaN(d.getTime())) return d;
  }
  // Format DD/MM/YYYY hoặc DD-MM-YYYY hoặc DD/MM
  const vn = text.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
  if (vn) {
    const day = Number(vn[1]);
    const month = Number(vn[2]);
    let year = vn[3] ? Number(vn[3]) : new Date().getFullYear();
    if (year < 100) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const d = new Date(year, month - 1, day, 9, 0, 0);
      if (!isNaN(d.getTime())) return d;
    }
  }
  return null;
}

/**
 * Tổng tiền khách đã thanh toán thực tế theo danh sách transactions của Haravan.
 * Lưu ý dữ liệu thật Haravan: giao dịch "capture" thường có status = null
 * (không phải "success" như tài liệu cũ) → coi status rỗng là thành công.
 */
function sumCapturedTransactions(order: HaravanOrderPayload): number {
  let paid = 0;
  if (Array.isArray(order.transactions)) {
    for (const tx of order.transactions) {
      const kind = (tx.kind || "").toLowerCase();
      const status = (tx.status || "").toLowerCase();
      if (
        ["sale", "capture", "payment"].includes(kind) &&
        (status === "" || status === "success")
      ) {
        paid += Number(tx.amount) || 0;
      }
    }
  }
  return paid;
}

function mapHaravanPaymentStatus(
  order: HaravanOrderPayload,
  totalAmount: number
): { paymentStatus: string; depositAmount: number } {
  const fin = (order.financial_status || "").toLowerCase();
  const gateway = (order.gateway || "").toLowerCase();

  if (fin === "paid") {
    return { paymentStatus: "PAID_FULL", depositAmount: totalAmount };
  }

  if (fin === "partially_paid") {
    let paid = sumCapturedTransactions(order);
    if (paid === 0 && order.total_outstanding !== undefined && order.total_outstanding !== null) {
      paid = Math.max(0, totalAmount - (Number(order.total_outstanding) || 0));
    }
    return {
      paymentStatus: "DEPOSITED",
      depositAmount: Math.min(totalAmount, Math.max(0, Math.round(paid))),
    };
  }

  if (
    gateway.includes("cod") ||
    gateway.includes("khi nhận hàng") ||
    gateway.includes("khi giao hàng")
  ) {
    return { paymentStatus: "COD", depositAmount: 0 };
  }

  return { paymentStatus: "UNPAID", depositAmount: 0 };
}

function mapHaravanOrderStatus(order: HaravanOrderPayload): string {
  if (order.cancelled_at || (order.cancelled_status || "").toLowerCase() === "cancelled") {
    return "CANCELLED";
  }

  const ful = (order.fulfillment_status || "").toLowerCase();
  const latestFul = Array.isArray(order.fulfillments) ? order.fulfillments[0] : undefined;
  const carrierCode = (latestFul?.carrier_status_code || "").toLowerCase();

  if (carrierCode === "delivered") return "DELIVERED";
  if (carrierCode === "delivering" || carrierCode === "picked") return "SHIPPING";
  if (carrierCode === "readytopick" || carrierCode === "picking") return "PACKING";

  if (ful === "fulfilled") return "DELIVERED";
  if (ful === "partial") return "PACKING";
  if ((order.confirmed_status || "").toLowerCase() === "confirmed") return "CONFIRMED";
  return "NEW";
}

function detectCustomerType(order: HaravanOrderPayload, totalAmount: number, b2bThreshold: number) {
  const tags = (order.tags || "").toLowerCase();
  const company = (
    order.shipping_address?.company ||
    order.billing_address?.company ||
    ""
  ).trim();

  const hasB2BTag =
    tags.includes("b2b") ||
    tags.includes("doanhnghiep") ||
    tags.includes("doanh nghiệp") ||
    tags.includes("congty") ||
    tags.includes("công ty") ||
    tags.includes("vat");

  if (hasB2BTag || Boolean(company) || totalAmount >= b2bThreshold) {
    return { customerType: "CORPORATE" as const, companyName: company || null };
  }
  return { customerType: "RETAIL" as const, companyName: null };
}

export interface HaravanUpsertResult {
  order: Order | null;
  isNew: boolean;
  /** true nếu đơn bị bỏ qua vì không thuộc thương hiệu cần nhập */
  skipped: boolean;
  reason?: string;
  /** Dấu hiệu giúp nhận diện đơn thuộc thương hiệu (vendor | location | product) */
  matchedBy?: HaravanBrandMatchSource | null;
}

export async function upsertOrderFromHaravan(
  order: HaravanOrderPayload,
  options?: {
    /** Bỏ qua bước kiểm tra thương hiệu (dùng khi vòng lặp kéo đơn đã kiểm tra trước đó) */
    skipBrandCheck?: boolean;
    /** Danh mục thương hiệu đã tải sẵn để tránh gọi API lặp lại */
    catalog?: HaravanBrandCatalog;
  }
): Promise<HaravanUpsertResult> {
  const cfg = await getHaravanConfig();

  // RÀNG BUỘC THƯƠNG HIỆU: chỉ nhập đơn thuộc brandFilter (mặc định "Bối Saffron").
  // Nhận diện theo 1 trong 3 dấu hiệu: vendor sản phẩm trong đơn, tên kho lấy hàng, hoặc
  // sản phẩm (product_id) thuộc danh mục thương hiệu trên Haravan.
  let matchedBy: HaravanBrandMatchSource | null = null;
  if (!options?.skipBrandCheck) {
    const match = await resolveHaravanOrderBrand(order, cfg, options?.catalog ? { catalog: options.catalog } : undefined);
    if (!match.matched) {
      const brands = match.signals.vendors.join(", ") || "trống";
      const locations = match.signals.locations.join(", ") || "trống";
      return {
        order: null,
        isNew: false,
        skipped: true,
        reason: `Bỏ qua đơn #${String(order.order_number || order.id).replace(/^#/, "")}: không có sản phẩm/kho thuộc thương hiệu "${cfg.brandFilter}" (thương hiệu: ${brands}; kho: ${locations})`,
      };
    }
    matchedBy = match.source;
  }

  const externalId = `haravan:${order.id}`;
  const rawNumber = String(order.order_number || order.name || order.id).replace(/^#/, "");
  const orderCode = rawNumber.toUpperCase().startsWith("HRV-") ? rawNumber : `HRV-${rawNumber}`;

  const totalAmount = Math.max(0, Math.round(Number(order.total_price) || 0));
  const { paymentStatus, depositAmount } = mapHaravanPaymentStatus(order, totalAmount);
  const remainingAmount = Math.max(0, totalAmount - depositAmount);
  const orderStatus = mapHaravanOrderStatus(order);
  const { customerType, companyName } = detectCustomerType(order, totalAmount, cfg.b2bThresholdVnd);

  const ship = order.shipping_address;
  const bill = order.billing_address;
  const cust = order.customer;
  const orderAttrs = Array.isArray(order.note_attributes) ? order.note_attributes : [];
  const attrValue = (pattern: RegExp): string | null => {
    const hit = orderAttrs.find((a) => a && pattern.test(String(a.name || "").trim()));
    const value = hit?.value ? String(hit.value).trim() : "";
    return value || null;
  };
  // Thông tin xuất hóa đơn khách nhập trên Haravan (note / note_attributes)
  const invoiceTextFromHaravan = [
    order.note || "",
    ...orderAttrs.map((a) => `${a?.name || ""}: ${a?.value || ""}`),
  ].join("\n");
  const extractedInvoice = extractInvoiceInfoFromText(invoiceTextFromHaravan);
  const taxCodeFromAttrs =
    attrValue(/mã số thuế|ma so thue|^mst$/i) || extractedInvoice.taxCode;
  const companyFromAttrs =
    attrValue(/tên công ty|cong ty|company/i) || extractedInvoice.companyName;
  const emailFromAttrs = attrValue(/^email$/i) || extractedInvoice.email;
  const resolvedCompanyName = companyName || companyFromAttrs || null;
  const customerEmail =
    (
      order.email ||
      cust?.email ||
      (bill as { email?: string | null } | null | undefined)?.email ||
      emailFromAttrs ||
      ""
    ).trim() || null;

  const customerName =
    ship?.name?.trim() ||
    [ship?.last_name, ship?.first_name].filter(Boolean).join(" ").trim() ||
    [cust?.last_name, cust?.first_name].filter(Boolean).join(" ").trim() ||
    bill?.name?.trim() ||
    "Khách Haravan";

  const phone = (ship?.phone || cust?.phone || bill?.phone || "").trim();
  const address = [ship?.address1, ship?.ward, ship?.district, ship?.province]
    .filter(Boolean)
    .join(", ");

  const itemsSummary = Array.isArray(order.line_items)
    ? order.line_items
        .map((it) => {
          const title = it.title || it.name || "Sản phẩm";
          const variant =
            it.variant_title && it.variant_title !== "Default Title"
              ? ` (${it.variant_title})`
              : "";
          return `${it.quantity || 1}x ${title}${variant}`;
        })
        .join(", ")
    : "Đơn hàng Haravan";

  const sourceRaw = (order.source_name || order.source || "").toLowerCase();
  const source =
    sourceRaw.includes("harasocial") || sourceRaw.includes("facebook")
      ? "FACEBOOK"
      : "HARAVAN_SALE";

  // Ngày giao hàng: ưu tiên note_attributes → note → mốc giao hàng thực tế của fulfillment
  // (delivered_date / delivering_date / ready_to_pick_date / created_at).
  const parsedDeliveryDate = parseDeliveryDateFromOrder(order);
  // Đơn mới chưa có thông tin giao hàng trên Haravan → lấy ngày tạo đơn làm ngày giao mặc định.
  const newOrderDeliveryDate =
    parsedDeliveryDate ?? parseVnDateFromTimestamp(order.created_at);
  const sheetName = customerType === "CORPORATE" ? "Doanh_Nghiep" : "Khach_Le";

  // Tìm theo externalId hoặc orderCode để chống trùng tuyệt đối
  const existing = await prisma.order.findFirst({
    where: {
      OR: [{ externalId }, { orderCode }],
    },
  });

  // Chi tiết sản phẩm + ảnh: dựng mới từ payload/API Haravan, giữ ảnh cũ nếu lần này thiếu
  const itemsJson = mergeHaravanItemsWithExisting(
    await buildHaravanOrderItems(order, cfg),
    existing?.itemsJson
  );

  const saved = existing
    ? await prisma.order.update({
        where: { id: existing.id },
        data: {
          externalId,
          customerType,
          source,
          paymentStatus,
          orderStatus,
          totalAmount,
          depositAmount,
          remainingAmount,
          customerName,
          phone,
          address: address || existing.address,
          customerEmail: customerEmail || existing.customerEmail,
          itemsSummary,
          itemsJson,
          notes: order.note || existing.notes,
          companyName: resolvedCompanyName || existing.companyName,
          deliveryDate: parsedDeliveryDate || existing.deliveryDate,
          sheetName,
          syncStatus: "PENDING",
          logs: {
            create: {
              action: "HARAVAN_SYNC",
              detail: `Cập nhật từ Haravan (${paymentStatus} / ${orderStatus})`,
              actor: "Haravan",
            },
          },
        },
      })
    : await prisma.order.create({
        data: {
          orderCode,
          externalId,
          customerType,
          source,
          salesRep: order.user_id ? `Haravan User #${order.user_id}` : "Sale Haravan",
          deliveryDate: newOrderDeliveryDate,
          paymentStatus,
          orderStatus,
          totalAmount,
          depositAmount,
          remainingAmount,
          customerName,
          phone,
          address: address || null,
          customerEmail,
          itemsSummary,
          itemsJson,
          notes: order.note || null,
          companyName: resolvedCompanyName,
          taxCode: taxCodeFromAttrs || null,
          sheetName,
          syncStatus: "PENDING",
          logs: {
            create: {
              action: "HARAVAN_SYNC",
              detail: `Đồng bộ đơn mới từ Haravan (${sourceRaw || "haravan"})`,
              actor: "Haravan",
            },
          },
        },
      });

  await prisma.syncLog.create({
    data: {
      direction: "FROM_HARAVAN",
      status: "SUCCESS",
      orderCode: saved.orderCode,
      message: `${existing ? "Cập nhật" : "Nhận mới"} đơn từ Haravan → ${sheetName}`,
    },
  });

  notifyOrdersChanged("haravan-sync");

  // Tự động đẩy sang Google Sheets nếu đã cấu hình (kèm xử lý đổi tab nếu phân loại thay đổi)
  await syncOrderToGoogleSheet(saved.id, {
    previousCustomerType: existing?.customerType,
  });
  const fresh = await prisma.order.findUnique({ where: { id: saved.id } });
  notifyOrdersChanged("haravan-sync");
  return { order: fresh ?? saved, isNew: !existing, skipped: false, matchedBy };
}

export async function testHaravanConnection(): Promise<{
  ok: boolean;
  ordersCountSample?: number;
  endpoint?: string;
  error?: string;
}> {
  const cfg = await getHaravanConfig();
  if (!cfg.accessToken) {
    return { ok: false, error: "Chưa nhập Haravan Access Token." };
  }

  const endpoint = `${getHaravanOrdersBaseUrl(cfg)}?limit=1`;
  try {
    const res = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Haravan API trả về HTTP ${res.status}: ${text.slice(0, 200)}`);
    }

    const data = await res.json();
    const count = Array.isArray(data.orders) ? data.orders.length : 0;

    await prisma.syncLog.create({
      data: {
        direction: "FROM_HARAVAN",
        status: "SUCCESS",
        message: `Test kết nối Haravan thành công (${endpoint})`,
      },
    });

    return { ok: true, ordersCountSample: count, endpoint };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.syncLog.create({
      data: {
        direction: "FROM_HARAVAN",
        status: "FAILED",
        message: `Lỗi kết nối Haravan: ${msg}`,
      },
    });
    return { ok: false, endpoint, error: msg };
  }
}

export interface HaravanPullResult {
  ok: boolean;
  /** Tổng số đơn đã quét trên Haravan */
  fetched: number;
  /** Số đơn đúng thương hiệu (vendor / kho lấy hàng / danh mục sản phẩm = brandFilter) đã nhập/cập nhật */
  matched: number;
  /** Số đơn bị bỏ qua vì khác thương hiệu */
  skipped: number;
  created: number;
  updated: number;
  scannedPages: number;
  brandFilter: string;
  /** Số sản phẩm thuộc thương hiệu trong danh mục Haravan (nếu tải được) */
  brandProductsFound?: number;
  /** Các kho lấy hàng khớp thương hiệu (nếu tải được) */
  brandLocations?: string[];
  /** Số đơn Haravan cũ được bổ sung ảnh/chi tiết sản phẩm trong lần đồng bộ này */
  itemsBackfilled?: number;
  error?: string;
}

/**
 * Bổ sung chi tiết sản phẩm + ảnh cho các đơn Haravan cũ (đồng bộ trước khi có tính năng ảnh):
 * đọc từng đơn theo externalId "haravan:<id>", tối đa 20 đơn mỗi lần kéo để không làm chậm đồng bộ.
 */
async function backfillHaravanOrderItems(cfg: HaravanConfig): Promise<number> {
  if (!cfg.accessToken) return 0;
  const stale = await prisma.order.findMany({
    where: {
      externalId: { startsWith: "haravan:" },
      OR: [
        { itemsJson: null },
        { itemsJson: "[]" },
        // Đơn đã có ảnh nhưng là đơn SET từ trước khi có tính năng hiển thị món trong set
        {
          AND: [
            { itemsJson: { contains: "\"name\":\"SET " } },
            { NOT: { itemsJson: { contains: "\"setItems\"" } } },
          ],
        },
      ],
    },
    select: { id: true, externalId: true, itemsJson: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  let filled = 0;
  for (const row of stale) {
    const haravanId = (row.externalId || "").replace(/^haravan:/, "").trim();
    if (!haravanId) continue;
    try {
      const data = await haravanAdminFetchJson(
        cfg,
        `${getHaravanAdminBase(cfg)}/orders/${encodeURIComponent(haravanId)}.json`
      );
      const order = (data?.order ?? data) as HaravanOrderPayload;
      if (!order || typeof order !== "object") continue;
      const itemsJson = mergeHaravanItemsWithExisting(
        await buildHaravanOrderItems(order, cfg),
        row.itemsJson
      );
      const parsed = parseOrderItemsJson(itemsJson);
      if (parsed.length === 0) continue;
      const hasSetItems = parsed.some((it) => (it.setItems?.length ?? 0) > 0);
      const wasEmpty = !row.itemsJson || row.itemsJson === "[]";
      if (!wasEmpty && !hasSetItems) continue;
      await prisma.order.update({ where: { id: row.id }, data: { itemsJson } });
      filled++;
    } catch (err) {
      console.warn(
        `[haravan] Không bổ sung được ảnh cho đơn ${row.externalId}:`,
        err instanceof Error ? err.message : err
      );
    }
  }
  if (filled > 0) notifyOrdersChanged("haravan-sync");
  return filled;
}

export async function pullRecentOrdersFromHaravan(limit = 50): Promise<HaravanPullResult> {
  const cfg = await getHaravanConfig();
  const base = {
    fetched: 0,
    matched: 0,
    skipped: 0,
    created: 0,
    updated: 0,
    scannedPages: 0,
    brandFilter: cfg.brandFilter,
  };
  if (!cfg.accessToken) {
    return { ok: false, ...base, error: "Chưa cấu hình Haravan Access Token." };
  }

  // limit = số đơn ĐÚNG THƯƠNG HIỆU cần nhập (tối đa 500)
  const safeLimit = Math.min(Math.max(1, Math.floor(limit) || 50), 500);
  const perPage = 50; // Haravan giới hạn tối đa 50 đơn / trang
  const MAX_SCAN_PAGES = 200; // quét tối đa 10.000 đơn gần nhất

  let fetched = 0;
  let matched = 0;
  let skipped = 0;
  let created = 0;
  let updated = 0;
  let scannedPages = 0;

  try {
    // Tải danh mục nhận diện thương hiệu (kho lấy hàng + sản phẩm thuộc thương hiệu).
    // Làm mới mỗi lần người dùng bấm kéo đơn để phản ánh sản phẩm/kho mới thêm trên Haravan.
    const catalog = await loadHaravanBrandCatalog(cfg, { forceRefresh: true });
    const brandLocations = [...catalog.locationNamesById.values()].filter((name) =>
      matchesBrandLocationName(name, normalizeForCompare(cfg.brandFilter))
    );

    for (let page = 1; page <= MAX_SCAN_PAGES && matched < safeLimit; page++) {
      const endpoint = `${getHaravanOrdersBaseUrl(cfg)}?limit=${perPage}&page=${page}`;
      const data = await haravanAdminFetchJson(cfg, endpoint);
      const pageList: HaravanOrderPayload[] = Array.isArray(data.orders) ? data.orders : [];
      scannedPages = page;
      if (pageList.length === 0) break;
      fetched += pageList.length;

      for (const hOrder of pageList) {
        // RÀNG BUỘC THƯƠNG HIỆU: nhận đơn khớp 1 trong 3 dấu hiệu
        // (vendor sản phẩm trong đơn | tên kho lấy hàng | sản phẩm thuộc danh mục thương hiệu)
        const brandMatch = await resolveHaravanOrderBrand(hOrder, cfg, { catalog });
        if (!brandMatch.matched) {
          skipped++;
          continue;
        }
        const result = await upsertOrderFromHaravan(hOrder, { skipBrandCheck: true, catalog });
        if (result.skipped) {
          skipped++;
          continue;
        }
        matched++;
        if (result.isNew) created++;
        else updated++;
        if (matched >= safeLimit) break;
      }

      if (pageList.length < perPage) break;
    }

    // Bổ sung ảnh/chi tiết sản phẩm cho các đơn Haravan cũ chưa có (nếu có)
    const itemsBackfilled = await backfillHaravanOrderItems(cfg);

    await prisma.syncLog.create({
      data: {
        direction: "FROM_HARAVAN",
        status: "SUCCESS",
        message: `Quét ${fetched} đơn Haravan → nhận ${matched} đơn thương hiệu "${cfg.brandFilter}" (${created} mới, ${updated} cập nhật${
          itemsBackfilled > 0 ? `, bổ sung ảnh ${itemsBackfilled} đơn cũ` : ""
        }), bỏ qua ${skipped} đơn khác thương hiệu`,
      },
    });

    return {
      ok: true,
      fetched,
      matched,
      skipped,
      created,
      updated,
      scannedPages,
      brandFilter: cfg.brandFilter,
      brandProductsFound: catalog.brandProductIds.size,
      brandLocations,
      itemsBackfilled,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.syncLog.create({
      data: {
        direction: "FROM_HARAVAN",
        status: "FAILED",
        message: `Lỗi kéo đơn Haravan: ${msg}`,
      },
    });
    return {
      ok: false,
      fetched,
      matched,
      skipped,
      created,
      updated,
      scannedPages,
      brandFilter: cfg.brandFilter,
      error: msg,
    };
  }
}
