/* ============================================================================
 *  SẢN PHẨM TRONG SET/COMBO HARAVAN
 *  - Trên Haravan, sản phẩm SET chỉ là 1 dòng hàng (vd. "SET THE BLOOM GIFT - 980.000"),
 *    không kèm danh sách món bên trong.
 *  - Cấu hình các món trong set nằm ở trang sản phẩm trên website (biến giftConfigMap:
 *    danh sách món cố định / tự chọn + ghi chú món kèm như mật ong).
 *  - Module này đọc cấu hình đó (có cache) và tra ảnh từng món từ danh mục sản phẩm Haravan
 *    để lưu vào OrderItem.setItems → popup chi tiết đơn hiển thị đủ sản phẩm của set.
 * ========================================================================== */

import { prisma } from "@/lib/prisma";
import type { OrderSetComponent } from "@/lib/order-items";

export interface HaravanSetResolveContext {
  adminBase: string;
  accessToken: string;
  brandFilter: string;
}

interface HaravanProductDetail {
  title: string;
  bodyHtml: string;
  handle: string;
}

interface GiftRuleItem {
  ten_mon: string;
  co_dinh?: number | string;
}

interface GiftRule {
  max?: number;
  note?: string;
  items?: GiftRuleItem[];
}

type GiftConfigMap = Record<string, GiftRule>;

interface BrandProductLite {
  title: string;
  imageUrl: string | null;
}

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
}

const TTL_MS = 30 * 60 * 1000;
const NEGATIVE_TTL_MS = 5 * 60 * 1000;

const globalForSets = globalThis as unknown as {
  __haravanSetProductCache?: Map<string, CacheEntry<HaravanProductDetail | null>>;
  __haravanBrandProductsCache?: Map<string, CacheEntry<BrandProductLite[]>>;
  __websiteGiftConfigCache?: Map<string, CacheEntry<GiftConfigMap | null>>;
  __websiteOriginCache?: CacheEntry<string> | null;
};

function getProductCache() {
  return (globalForSets.__haravanSetProductCache ??= new Map());
}
function getBrandProductsCache() {
  return (globalForSets.__haravanBrandProductsCache ??= new Map());
}
function getGiftConfigCache() {
  return (globalForSets.__websiteGiftConfigCache ??= new Map());
}

/** Chuyển tiếng Việt có dấu → ASCII thường để so khớp tên món */
function normalizeText(raw: string | null | undefined): string {
  return (raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokenize(raw: string | null | undefined): Set<string> {
  const tokens = normalizeText(raw).split(" ").filter((t) => t.length >= 2 && !/^\d+[a-z]*$/.test(t));
  return new Set(tokens);
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function browserHeaders(): Record<string, string> {
  return {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
    Accept: "text/html,application/xhtml+xml",
    "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
  };
}

async function loadWebsiteOrigin(): Promise<string> {
  const cached = globalForSets.__websiteOriginCache;
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) return cached.value;
  let origin = "https://boisaffron.vn";
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: "WEBSITE_ADMIN_URL" } });
    if (row?.value) {
      const u = new URL(row.value);
      if (u.protocol === "https:" || u.protocol === "http:") origin = u.origin;
    }
  } catch {
    // dùng mặc định
  }
  globalForSets.__websiteOriginCache = { value: origin, fetchedAt: Date.now() };
  return origin;
}

async function loadHaravanProductDetail(
  ctx: HaravanSetResolveContext,
  productId: string
): Promise<HaravanProductDetail | null> {
  const cache = getProductCache();
  const key = `${ctx.adminBase}|${productId}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < (cached.value ? TTL_MS : NEGATIVE_TTL_MS)) {
    return cached.value;
  }
  try {
    const res = await fetch(
      `${ctx.adminBase}/products/${encodeURIComponent(productId)}.json`,
      {
        headers: {
          Authorization: `Bearer ${ctx.accessToken}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
      }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const p = data?.product;
    const detail: HaravanProductDetail | null = p
      ? {
          title: String(p.title || ""),
          bodyHtml: String(p.body_html || p.body_plain || ""),
          handle: String(p.handle || ""),
        }
      : null;
    cache.set(key, { value: detail, fetchedAt: Date.now() });
    return detail;
  } catch {
    cache.set(key, { value: null, fetchedAt: Date.now() });
    return null;
  }
}

/**
 * Danh mục sản phẩm thương hiệu trên Haravan (tên + ảnh) để tra ảnh từng món trong set.
 * Quét products.json (50 SP/trang, tối đa 40 trang), cache 30 phút.
 */
async function loadBrandProducts(ctx: HaravanSetResolveContext): Promise<BrandProductLite[]> {
  if (!ctx.accessToken) return [];
  const cache = getBrandProductsCache();
  const key = `${ctx.adminBase}|${normalizeText(ctx.brandFilter)}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) return cached.value;

  const target = normalizeText(ctx.brandFilter);
  const found: BrandProductLite[] = [];
  const seen = new Set<string>();
  try {
    const MAX_PAGES = 40;
    const BATCH = 6;
    for (let start = 1; start <= MAX_PAGES; start += BATCH) {
      const pages = Array.from({ length: BATCH }, (_, i) => start + i);
      const results = await Promise.all(
        pages.map(async (page) => {
          try {
            const res = await fetch(`${ctx.adminBase}/products.json?limit=50&page=${page}`, {
              headers: {
                Authorization: `Bearer ${ctx.accessToken}`,
                "Content-Type": "application/json",
              },
              cache: "no-store",
            });
            if (!res.ok) return [] as any[];
            const data = await res.json();
            return Array.isArray(data?.products) ? (data.products as any[]) : [];
          } catch {
            return [] as any[];
          }
        })
      );
      let reachedEnd = false;
      for (const list of results) {
        if (list.length < 50) reachedEnd = true;
        for (const p of list) {
          const id = String(p?.id ?? "");
          if (id && seen.has(id)) continue;
          if (id) seen.add(id);
          if (!target || normalizeText(p?.vendor) !== target) continue;
          const rawImage =
            p?.image?.src ||
            (Array.isArray(p?.images) ? p.images[0]?.src : null) ||
            null;
          found.push({
            title: String(p?.title || ""),
            imageUrl:
              typeof rawImage === "string" && rawImage.trim() ? rawImage.trim() : null,
          });
        }
      }
      if (reachedEnd) break;
    }
    cache.set(key, { value: found, fetchedAt: Date.now() });
  } catch {
    cache.set(key, { value: found, fetchedAt: Date.now() });
  }
  return found;
}

function findBestProductMatch(
  componentName: string,
  products: BrandProductLite[]
): BrandProductLite | null {
  const wanted = tokenize(componentName);
  if (wanted.size === 0) return null;
  let best: { product: BrandProductLite; score: number } | null = null;
  for (const product of products) {
    if (!product.imageUrl) continue;
    const have = tokenize(product.title);
    let overlap = 0;
    for (const t of wanted) if (have.has(t)) overlap++;
    const score = overlap / wanted.size;
    if (score < 0.6) continue;
    if (
      !best ||
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 && product.title.length < best.product.title.length)
    ) {
      best = { product, score };
    }
  }
  return best?.product ?? null;
}

/** Đọc giftConfigMap (cấu hình các món trong set) từ trang sản phẩm website */
async function loadGiftConfigMap(
  slug: string
): Promise<GiftConfigMap | null> {
  const origin = await loadWebsiteOrigin();
  const cache = getGiftConfigCache();
  const key = `${origin}|${slug}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < (cached.value ? TTL_MS : NEGATIVE_TTL_MS)) {
    return cached.value;
  }
  try {
    const res = await fetch(`${origin}/${encodeURIComponent(slug)}.html`, {
      headers: browserHeaders(),
      cache: "no-store",
    });
    const html = await res.text();
    const m = html.match(/var\s+giftConfigMap\s*=\s*(\{[\s\S]*?\})\s*;/);
    if (!m) {
      cache.set(key, { value: null, fetchedAt: Date.now() });
      return null;
    }
    const parsed = JSON.parse(m[1]) as GiftConfigMap;
    if (!parsed || typeof parsed !== "object") {
      cache.set(key, { value: null, fetchedAt: Date.now() });
      return null;
    }
    cache.set(key, { value: parsed, fetchedAt: Date.now() });
    return parsed;
  } catch {
    cache.set(key, { value: null, fetchedAt: Date.now() });
    return null;
  }
}

/** "SET THE BLOOM GIFT - 980.000" → "the-bloom-gift" (slug trang sản phẩm trên website) */
function buildWebsiteSlug(title: string): string | null {
  let s = title.trim();
  s = s.replace(/^\s*(set|combo)\s+/i, "");
  s = s.replace(/\s*[-–—]\s*\d[\d.,]*\s*$/i, "");
  const slug = normalizeText(s).replace(/\s+/g, "-");
  return slug || null;
}

/** Có phải dòng sản phẩm SET/COMBO không (vd. "SET THE BLOOM GIFT - 980.000") */
export function isHaravanSetTitle(title: string | null | undefined): boolean {
  const ascii = normalizeText(title);
  return /^(set|combo)\b/.test(ascii);
}

/** Chọn đúng rule trong giftConfigMap theo mô tả sản phẩm Haravan (vd. "5 món mứt bánh + mật ong saffron") */
function pickGiftRule(
  config: GiftConfigMap,
  bodyHtml: string | null | undefined
): GiftRule | null {
  const rules = Object.values(config).filter((r) => r && Array.isArray(r.items) && r.items.length > 0);
  if (rules.length === 0) return null;

  const bodyNorm = normalizeText(stripHtml(bodyHtml || ""));
  const withHoney = /mat ong/.test(bodyNorm);
  const countMatch = bodyNorm.match(/(\d+)\s*mon\b/);
  const snackCount = countMatch ? Number(countMatch[1]) : 0;

  let candidates = rules.filter((r) =>
    withHoney ? Boolean((r.note || "").trim()) : !(r.note || "").trim()
  );
  if (candidates.length === 0) candidates = rules;

  if (snackCount > 0) {
    const maxMatch = candidates.find((r) => Number(r.max) === snackCount);
    if (maxMatch) return maxMatch;
  }
  return candidates[0] ?? null;
}

/** Ghi chú món kèm thường gặp: "+ Kèm 1 Mật ong đen kiều mạch Saffron" → { name, quantity } */
function parseHoneyNote(note: string | null | undefined): { name: string; quantity: number } | null {
  const cleaned = (note || "").trim().replace(/^\+\s*/, "");
  if (!cleaned) return null;
  const qtyMatch = cleaned.match(/(?:k[eè]m\s*)?(\d+)/i);
  const quantity = Math.max(1, Number(qtyMatch?.[1]) || 1);
  const name = cleaned
    .replace(/^k[eè]m\s*/i, "")
    .replace(/^\d+\s*/, "")
    .trim();
  if (!name) return null;
  return { name, quantity };
}

export interface ResolvedHaravanSet {
  setItems: OrderSetComponent[];
  setMax: number | null;
  setNote: string | null;
}

/**
 * Phân giải danh sách sản phẩm của 1 dòng hàng SET từ Haravan.
 * Trả về null nếu không phải set hoặc không tìm thấy cấu hình trên website.
 */
export async function resolveHaravanSetForLineItem(
  ctx: HaravanSetResolveContext,
  line: {
    title?: string | null;
    product_id?: number | string | null;
  }
): Promise<ResolvedHaravanSet | null> {
  const title = (line.title || "").trim();
  if (!isHaravanSetTitle(title)) return null;

  const productId =
    line.product_id !== undefined && line.product_id !== null
      ? String(line.product_id).trim()
      : "";

  // 1) Lấy thông tin sản phẩm Haravan (body_html cho biết set 4/5 món + có mật ong hay không)
  const detail = productId ? await loadHaravanProductDetail(ctx, productId) : null;
  const slug = buildWebsiteSlug(detail?.title || title);
  if (!slug) return null;

  // 2) Đọc cấu hình các món trong set từ trang sản phẩm website
  const config = await loadGiftConfigMap(slug);
  if (!config) return null;
  const rule = pickGiftRule(config, detail?.bodyHtml || "");
  if (!rule || !Array.isArray(rule.items) || rule.items.length === 0) return null;

  // 3) Tra ảnh từng món từ danh mục sản phẩm thương hiệu trên Haravan (best-effort)
  const brandProducts = await loadBrandProducts(ctx);

  const setItems: OrderSetComponent[] = rule.items
    .filter((it) => it && typeof it.ten_mon === "string" && it.ten_mon.trim())
    .map((it) => {
      const name = it.ten_mon.trim();
      const match = findBestProductMatch(name, brandProducts);
      return {
        name,
        quantity: 1,
        imageUrl: match?.imageUrl ?? null,
        fixed: Number(it.co_dinh) === 1,
      };
    });

  const note = (rule.note || "").trim() || null;
  const honey = parseHoneyNote(note);
  if (honey) {
    const match = findBestProductMatch(honey.name, brandProducts);
    setItems.push({
      name: honey.name,
      quantity: honey.quantity,
      imageUrl: match?.imageUrl ?? null,
      fixed: true,
      extra: true,
    });
  }

  if (setItems.length === 0) return null;
  const setMax = Number(rule.max) > 0 ? Number(rule.max) : null;
  return { setItems, setMax, setNote: note };
}
