/**
 * Tra cứu mã số thuế (MST) theo tên công ty / doanh nghiệp:
 *  1. Tìm MST từ nhiều nguồn công khai (dulieudoanhnghiep.vn, masothue.com qua SearXNG/Bing).
 *  2. Xác minh & lấy tên chính thức, địa chỉ, trạng thái từ API VietQR Business (theo MST).
 *  3. Chấm điểm tên để trả về các ứng viên sát nhất.
 *
 * Có cache trong bộ nhớ (30 phút) để tránh gọi lại liên tục.
 */

export interface TaxLookupCandidate {
  taxCode: string;
  name: string;
  address: string | null;
  status: string | null;
  score: number;
}

interface RawCandidate {
  taxCode: string;
  name?: string | null;
  address?: string | null;
  status?: string | null;
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const FETCH_TIMEOUT_MS = 10000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX = 200;

const cache = new Map<string, { expiresAt: number; results: TaxLookupCandidate[] }>();

const STOP_WORDS = new Set([
  "cong",
  "ty",
  "tnhh",
  "mtv",
  "cp",
  "co",
  "phan",
  "doanh",
  "nghiep",
  "va",
  "and",
  "mot",
  "thanh",
  "vien",
]);

export function normalizeTaxLookupText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(name: string): Set<string> {
  const tokens = normalizeTaxLookupText(name)
    .split(" ")
    .filter((t) => t.length > 0 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

export function scoreTaxLookupName(query: string, candidate: string): number {
  const qNorm = normalizeTaxLookupText(query);
  const cNorm = normalizeTaxLookupText(candidate);
  if (!qNorm || !cNorm) return 0;

  const qTokens = tokenize(query);
  const cTokens = tokenize(candidate);
  if (qTokens.size === 0 || cTokens.size === 0) {
    return qNorm === cNorm ? 1 : 0;
  }
  let inter = 0;
  for (const t of qTokens) if (cTokens.has(t)) inter++;
  if (inter === 0) return 0;

  const precision = inter / qTokens.size;
  const recall = inter / cTokens.size;
  const f1 = (2 * precision * recall) / (precision + recall);
  const containment = qNorm.includes(cNorm) || cNorm.includes(qNorm) ? 1 : precision;
  return Math.min(1, 0.5 * f1 + 0.5 * containment);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

function baseTaxCode(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "");
  return digits.slice(0, 10);
}

async function fetchText(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.6",
        Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
      redirect: "follow",
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

/* ------------------------- Nguồn 1: dulieudoanhnghiep.vn ------------------------- */

function cleanMasothueTitle(title: string): string {
  return title
    .replace(/\s*[-–|]\s*MaSoThue.*$/i, "")
    .replace(/^\d{10}(?:-\d{3})?\s*[-–|:]\s*/, "")
    .trim();
}

function parseDulieuCards(html: string): RawCandidate[] {
  const out: RawCandidate[] = [];
  const cardRe =
    /<a\s+href="https:\/\/dulieudoanhnghiep\.vn\/(\d{10})(?:-\d{3})?-[^"]*"[^>]*class="[^"]*dp-company-card[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = cardRe.exec(html))) {
    const taxCode = m[1];
    const block = m[2];
    const titleMatch = block.match(/class="dp-company-card__title"[^>]*>([\s\S]*?)<\/h2>/i);
    const name = titleMatch ? stripTags(titleMatch[1]) : "";
    if (!name) continue;
    const metaMatch = block.match(
      /class="dp-company-card__metadata"[^>]*>([\s\S]*?)<\/div>/i
    );
    const spans = metaMatch
      ? [...metaMatch[1].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi)].map((s) => stripTags(s[1]))
      : [];
    // spans: [MST, người đại diện, địa chỉ]
    const address = spans.length >= 3 ? spans[spans.length - 1] : null;
    const statusMatch = block.match(/class="dp-company-card__status"[^>]*>([\s\S]*?)<\/span>/i);
    const status = statusMatch ? stripTags(statusMatch[1]) : null;
    out.push({ taxCode, name, address, status });
  }
  return out;
}

const COMPANY_PREFIX_WORDS = new Set([
  "cong",
  "ty",
  "tnhh",
  "mtv",
  "co",
  "phan",
  "cp",
  "mot",
  "thanh",
  "vien",
  "doanh",
  "nghiep",
  "tu",
  "nhan",
  "dntn",
  "cty",
]);

/** Bỏ các từ loại hình doanh nghiệp ở đầu tên: "Công ty TNHH Đại Phú Sĩ - Gold one" → "Đại Phú Sĩ - Gold one" */
function stripCompanyPrefix(name: string): string {
  const tokens = name.trim().split(/\s+/);
  let i = 0;
  while (i < tokens.length - 1 && COMPANY_PREFIX_WORDS.has(normalizeTaxLookupText(tokens[i]))) {
    i++;
  }
  const rest = tokens.slice(i).join(" ").trim();
  return rest || name.trim();
}

async function searchDulieu(name: string): Promise<RawCandidate[]> {
  const core = stripCompanyPrefix(name);
  const primary = core.split(/\s+[-–—|]\s+|:\s+/)[0]?.trim() || core;
  const queries = Array.from(new Set([name, core, primary].filter(Boolean)));
  for (const q of queries) {
    const html = await fetchText(
      `https://dulieudoanhnghiep.vn/tra-cuu-ten-cong-ty/${encodeURIComponent(q)}`
    );
    if (!html) continue;
    const cards = parseDulieuCards(html);
    // Lọc sơ bộ theo độ khớp tên để loại các thẻ "doanh nghiệp khác" trên trang không có kết quả
    const relevant = cards.filter((c) => c.name && scoreTaxLookupName(name, c.name) >= 0.3);
    if (relevant.length > 0) {
      return relevant
        .sort((a, b) => scoreTaxLookupName(name, b.name || "") - scoreTaxLookupName(name, a.name || ""))
        .slice(0, 8);
    }
  }
  return [];
}

/* -------------------- Nguồn 2: masothue.com qua SearXNG (DDG/Bing) -------------------- */

function decodeBingRedirect(href: string): string {
  const m = href.match(/[?&](?:amp;)?u=a1([A-Za-z0-9_\-]+)/);
  if (!m) return href;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(b64 + "=".repeat((4 - (b64.length % 4)) % 4), "base64").toString("utf8");
  } catch {
    return href;
  }
}

function taxCodeFromUrl(url: string): string | null {
  const decoded = /bing\.com\/ck\/a/i.test(url) ? decodeBingRedirect(url) : url;
  const m = decoded.match(/masothue\.com\/(\d{10})(?:-\d{3})?/i);
  return m ? m[1] : null;
}

function extractMasothueCodes(html: string): string[] {
  const codes = new Set<string>();
  for (const m of html.matchAll(/masothue\.com\/(\d{10})(?:-\d{3})?/gi)) codes.add(m[1]);
  // Bing bọc link đích trong tham số u=a1<base64> (trong HTML thường là &amp;u=a1...)
  for (const m of html.matchAll(/u=a1([A-Za-z0-9_\-]+)/g)) {
    try {
      const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
      const decoded = Buffer.from(b64 + "=".repeat((4 - (b64.length % 4)) % 4), "base64").toString(
        "utf8"
      );
      const mm = decoded.match(/masothue\.com\/(\d{10})(?:-\d{3})?/i);
      if (mm) codes.add(mm[1]);
    } catch {
      // bỏ qua link không giải mã được
    }
  }
  return [...codes];
}

function parseSearxResults(html: string): RawCandidate[] {
  const out: RawCandidate[] = [];
  const seen = new Set<string>();
  const articleRe = /<article[^>]*class="[^"]*result[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
  let m: RegExpExecArray | null;
  while ((m = articleRe.exec(html))) {
    const block = m[1];
    const hrefMatch = block.match(/<a[^>]+href="([^"]+)"/i);
    if (!hrefMatch) continue;
    const href = decodeHtmlEntities(hrefMatch[1]);
    const code = taxCodeFromUrl(href);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const titleMatch = block.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const name = titleMatch ? cleanMasothueTitle(stripTags(titleMatch[1])) : null;
    out.push({ taxCode: code, name });
  }
  if (out.length === 0) {
    return extractMasothueCodes(html).map((taxCode) => ({ taxCode }));
  }
  return out;
}

async function searchSearx(q: string): Promise<RawCandidate[]> {
  const html = await fetchText(
    `https://searxng.world/search?q=${encodeURIComponent(q)}`,
    15000
  );
  if (!html) return [];
  return parseSearxResults(html);
}

/* ------------------------------ Nguồn 3: Bing HTML ------------------------------ */

function parseBingResults(html: string): RawCandidate[] {
  const out: RawCandidate[] = [];
  const seen = new Set<string>();
  const blockRe = /<li class="b_algo[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html))) {
    const block = m[1];
    const linkMatch = block.match(/<h2[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"/i);
    if (!linkMatch) continue;
    const href = decodeHtmlEntities(linkMatch[1]);
    const code = taxCodeFromUrl(href);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const titleMatch = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const name = titleMatch ? cleanMasothueTitle(stripTags(titleMatch[1])) : null;
    out.push({ taxCode: code, name });
  }
  if (out.length === 0) {
    return extractMasothueCodes(html).map((taxCode) => ({ taxCode }));
  }
  return out;
}

async function searchBingHtml(q: string): Promise<RawCandidate[]> {
  const html = await fetchText(
    `https://www.bing.com/search?q=${encodeURIComponent(q)}&mkt=vi-VN&form=QBLH&count=20`
  );
  if (!html) return [];
  return parseBingResults(html);
}

/* --------------------------------- VietQR verify --------------------------------- */

interface VietQrBusiness {
  id?: string;
  name?: string;
  internationalName?: string | null;
  shortName?: string | null;
  address?: string | null;
  status?: string | null;
}

const vietQrCache = new Map<string, { expiresAt: number; data: VietQrBusiness | null }>();
const VIETQR_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const VIETQR_MISS_TTL_MS = 10 * 60 * 1000;

async function fetchVietQrBusiness(taxCode: string): Promise<VietQrBusiness | null> {
  const cached = vietQrCache.get(taxCode);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  try {
    const res = await fetch(`https://api.vietqr.io/v2/business/${encodeURIComponent(taxCode)}`, {
      headers: { Accept: "application/json", "User-Agent": BROWSER_UA },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    // 429 = vượt hạn mức tạm thời: không cache, để lần tra cứu sau thử lại
    if (res.status === 429 || res.status >= 500) return null;
    if (!res.ok) {
      if (res.status === 404 || res.status === 400) {
        if (vietQrCache.size > 500) vietQrCache.clear();
        vietQrCache.set(taxCode, { expiresAt: Date.now() + VIETQR_MISS_TTL_MS, data: null });
      }
      return null;
    }
    const json = (await res.json()) as { code?: string; data?: VietQrBusiness | null };
    if (json?.code !== "00" || !json.data) {
      if (vietQrCache.size > 500) vietQrCache.clear();
      vietQrCache.set(taxCode, { expiresAt: Date.now() + VIETQR_MISS_TTL_MS, data: null });
      return null;
    }
    if (vietQrCache.size > 500) vietQrCache.clear();
    vietQrCache.set(taxCode, { expiresAt: Date.now() + VIETQR_CACHE_TTL_MS, data: json.data });
    return json.data;
  } catch {
    return null;
  }
}

function readCache(key: string): TaxLookupCandidate[] | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.results;
}

function writeCache(key: string, results: TaxLookupCandidate[]) {
  if (cache.size >= CACHE_MAX) {
    const now = Date.now();
    for (const [k, v] of cache) {
      if (v.expiresAt < now) cache.delete(k);
    }
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, results });
}

function buildQueryVariants(name: string): { clean: string; normalized: string; tailTokens: string } {
  const clean = name.replace(/["“”]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  const normalized = normalizeTaxLookupText(clean);
  // Tên thương hiệu thường nằm ở cuối tên công ty (VD: "... - Gold one") → thử 2 từ cuối
  const tokens = normalized.split(" ").filter(Boolean);
  const tailTokens = tokens.length > 2 ? tokens.slice(-2).join(" ") : normalized;
  return { clean, normalized, tailTokens };
}

/**
 * Tra cứu MST theo tên công ty. Trả về danh sách ứng viên đã xác minh qua VietQR,
 * sắp xếp theo độ khớp tên giảm dần.
 */
export async function lookupTaxCodeByName(rawName: string): Promise<TaxLookupCandidate[]> {
  const name = rawName.replace(/\s+/g, " ").trim().slice(0, 120);
  if (name.length < 2) return [];

  const normalizedKey = normalizeTaxLookupText(name);
  if (!normalizedKey) return [];

  // Nếu người dùng nhập thẳng MST (10 hoặc 13 số) thì tra trực tiếp VietQR
  const directTax = name.match(/^(\d{10})(?:-\d{3})?$/);
  if (directTax) {
    const data = await fetchVietQrBusiness(directTax[1]);
    if (!data?.name) return [];
    return [
      {
        taxCode: data.id || directTax[1],
        name: data.name,
        address: data.address || null,
        status: data.status || null,
        score: 1,
      },
    ];
  }

  const cached = readCache(normalizedKey);
  if (cached) return cached;

  const { clean, normalized, tailTokens } = buildQueryVariants(name);

  // Gọi song song các nguồn tìm kiếm tên → mã số thuế
  const searxQueries = [`!ddg site:masothue.com ${clean}`, `!bi site:masothue.com ${clean}`];
  const bingQueries = Array.from(
    new Set([
      `site:masothue.com ${clean}`,
      ...(tailTokens && tailTokens !== clean && tailTokens !== normalized
        ? [`site:masothue.com ${tailTokens}`]
        : []),
      ...(normalized !== clean ? [`site:masothue.com ${normalized}`] : []),
      ...(tailTokens && tailTokens !== clean && tailTokens === normalized
        ? [`site:masothue.com ${tailTokens}`]
        : []),
    ])
  );

  const [dulieuRes, searxRes] = await Promise.all([
    searchDulieu(clean),
    Promise.allSettled(searxQueries.map((q) => searchSearx(q))),
  ]);
  // Bing dễ giới hạn tần suất nếu gọi dồn dập → gọi tuần tự, dừng khi đã có kết quả masothue
  const bingRes: RawCandidate[] = [];
  for (const q of bingQueries) {
    try {
      const found = await searchBingHtml(q);
      if (found.length > 0) {
        bingRes.push(...found);
        break;
      }
    } catch {
      // thử truy vấn kế tiếp
    }
  }

  const rawMap = new Map<string, RawCandidate>();
  const nameScore = (n: string | null | undefined) => (n ? scoreTaxLookupName(name, n) : -1);
  const addRaw = (c: RawCandidate) => {
    const code = baseTaxCode(c.taxCode);
    if (code.length !== 10) return;
    const existing = rawMap.get(code);
    if (!existing) {
      rawMap.set(code, { ...c, taxCode: code });
    } else {
      if (c.name && nameScore(c.name) > nameScore(existing.name)) {
        existing.name = c.name;
      }
      if (!existing.address && c.address) existing.address = c.address;
      if (!existing.status && c.status) existing.status = c.status;
    }
  };
  for (const c of dulieuRes) addRaw(c);
  for (const r of searxRes) {
    if (r.status === "fulfilled") for (const c of r.value) addRaw(c);
  }
  for (const c of bingRes) addRaw(c);

  // Ưu tiên ứng viên có tên khớp với tên công ty nhập vào; giới hạn để tiết kiệm hạn mức VietQR
  const rawList = [...rawMap.values()]
    .map((c) => ({
      c,
      preScore: c.name ? scoreTaxLookupName(name, c.name) : 0.35,
    }))
    .sort((a, b) => b.preScore - a.preScore)
    .filter((x) => !x.c.name || x.preScore >= 0.25)
    .slice(0, 8)
    .map((x) => x.c);

  if (rawList.length === 0) {
    writeCache(normalizedKey, []);
    return [];
  }

  // Xác minh tuần tự qua VietQR (có cache 24h) để tránh vượt hạn mức API
  const verified: TaxLookupCandidate[] = [];
  for (const raw of rawList) {
    const data = await fetchVietQrBusiness(raw.taxCode);
    const officialName = data?.name?.trim() || raw.name?.trim() || "";
    if (!officialName) continue;
    const address = data?.address?.trim() || raw.address?.trim() || null;
    const status = data?.status?.trim() || raw.status?.trim() || null;
    const score = Math.max(
      scoreTaxLookupName(name, officialName),
      raw.name ? scoreTaxLookupName(name, raw.name) : 0,
      data?.shortName ? scoreTaxLookupName(name, data.shortName) : 0
    );
    if (score < 0.25) continue;
    verified.push({
      taxCode: data?.id || raw.taxCode,
      name: officialName,
      address,
      status,
      score: Math.round(score * 1000) / 1000,
    });
  }

  const results = verified
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "vi"))
    .slice(0, 5);

  writeCache(normalizedKey, results);
  return results;
}
