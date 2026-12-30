import { google, sheets_v4 } from "googleapis";
import { Order, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  CORPORATE_HEADERS,
  DATA_START_ROW,
  DEFAULT_CORPORATE_SHEET_NAME,
  DEFAULT_RETAIL_SHEET_NAME,
  GRID_ROWS,
  LAYOUT_MARKER,
  RETAIL_HEADERS,
  SheetTabSpec,
  buildTabSpec,
  colLetter,
  mapOrderToRow,
  quoteTab,
} from "@/lib/sheets-layout";
import { buildHeaderValueData, buildNewSheetProperties, buildTabStyleRequests } from "@/lib/sheets-styling";
import { getAppBaseUrl } from "@/lib/app-url";

export {
  BRAND_NAME,
  COMPANY_ADDRESS,
  COMPANY_NAME,
  CORPORATE_HEADERS,
  DEFAULT_CORPORATE_SHEET_NAME,
  DEFAULT_RETAIL_SHEET_NAME,
  RETAIL_HEADERS,
} from "@/lib/sheets-layout";

export interface GoogleSheetsConfig {
  sheetId: string;
  clientEmail: string;
  privateKey: string;
  retailSheetName: string;
  corporateSheetName: string;
}

export async function getGoogleSheetsConfig(): Promise<GoogleSheetsConfig> {
  const settings = await prisma.appSetting.findMany();
  const map = new Map(settings.map((s) => [s.key, s.value]));

  const rawSheetId = map.get("GOOGLE_SHEET_ID") || process.env.GOOGLE_SHEET_ID || "";
  // Cho phép người dùng dán cả URL Google Sheet hoặc chỉ ID
  const sheetIdMatch = rawSheetId.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const sheetId = sheetIdMatch ? sheetIdMatch[1] : rawSheetId.trim();

  return {
    sheetId,
    clientEmail: (
      map.get("GOOGLE_SERVICE_ACCOUNT_EMAIL") ||
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL ||
      ""
    ).trim(),
    privateKey: (
      map.get("GOOGLE_PRIVATE_KEY") ||
      process.env.GOOGLE_PRIVATE_KEY ||
      ""
    )
      .trim()
      .replace(/\\n/g, "\n"),
    retailSheetName:
      map.get("RETAIL_SHEET_NAME")?.trim() || DEFAULT_RETAIL_SHEET_NAME,
    corporateSheetName:
      map.get("CORPORATE_SHEET_NAME")?.trim() || DEFAULT_CORPORATE_SHEET_NAME,
  };
}

export function isConfigReady(cfg: GoogleSheetsConfig): boolean {
  return Boolean(cfg.sheetId && cfg.clientEmail && cfg.privateKey);
}

function createSheetsClient(cfg: GoogleSheetsConfig): sheets_v4.Sheets {
  const auth = new google.auth.JWT({
    email: cfg.clientEmail,
    key: cfg.privateKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  return google.sheets({ version: "v4", auth });
}

/** Cache trạng thái "2 tab đã được tạo + định dạng" để tránh gọi API lặp lại */
const layoutCache = new Map<string, number>();
// Tăng thời gian cache để giảm request đọc Google Sheets (service account đang dùng chung
// với hệ thống nhân sự nên quota Read requests/phút rất dễ bị vượt).
const LAYOUT_CACHE_TTL_MS = 60 * 60 * 1000;

function isSheetsQuotaError(err: unknown): boolean {
  const e = err as { code?: number; status?: number; response?: { status?: number }; message?: string } | null;
  const status = e?.code ?? e?.status ?? e?.response?.status;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /quota exceeded|rateLimitExceeded|Read requests per minute|429/i.test(msg);
}

/**
 * Thử lại khi Google Sheets trả lỗi 429 do vượt quota đọc dùng chung.
 * Chỉ dùng cho các lệnh đọc (metadata / kiểm tra mã đơn), không dùng cho luồng ghi đơn.
 */
async function withSheetsQuotaRetry<T>(
  fn: () => Promise<T>,
  opts?: { label?: string; attempts?: number; delaysMs?: number[] }
): Promise<T> {
  const attempts = Math.max(1, opts?.attempts ?? 4);
  const delays = opts?.delaysMs ?? [4000, 10000, 20000];
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isSheetsQuotaError(err) || i === attempts - 1) throw err;
      const delayMs = delays[Math.min(i, delays.length - 1)] ?? 10000;
      console.warn(
        `[google-sheets] ${opts?.label || "Đọc dữ liệu"} bị giới hạn quota (429), thử lại sau ${Math.round(
          delayMs / 1000
        )}s...`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

function cacheKey(cfg: GoogleSheetsConfig): string {
  return `${cfg.sheetId}|${cfg.retailSheetName}|${cfg.corporateSheetName}`;
}

export function clearSheetsLayoutCache(): void {
  layoutCache.clear();
}

/* ============================================================================
 *  TỰ ĐỘNG TẠO 2 TAB "Khach_Le" (Cá nhân) & "Doanh_Nghiep" (Doanh nghiệp)
 *  + TIÊU ĐỀ CỘT + GIAO DIỆN ĐẸP
 * ========================================================================== */
interface ExistingTabStyleState {
  bandedRangeIds: number[];
  conditionalFormatCount: number;
  rowCount: number;
  merges: sheets_v4.Schema$GridRange[];
}

/** Ghi banner, KPI và tiêu đề cột (dùng chung cho tạo mới & sửa lại giao diện) */
async function writeHeaderValues(
  sheets: sheets_v4.Sheets,
  cfg: GoogleSheetsConfig,
  spec: SheetTabSpec
): Promise<void> {
  const tab = quoteTab(spec.tabName);
  const valueData = buildHeaderValueData(spec).map((d) => ({
    range: `${tab}!${d.range}`,
    values: d.values,
  }));
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: cfg.sheetId,
    requestBody: { valueInputOption: "USER_ENTERED", data: valueData },
  });
}

/** Áp dụng định dạng cho tab; nếu tab đã có banding/CF/merge cũ thì xóa trước để tránh trùng lặp */
async function applyTabStyles(
  sheets: sheets_v4.Sheets,
  cfg: GoogleSheetsConfig,
  sheetId: number,
  spec: SheetTabSpec,
  existing: ExistingTabStyleState
): Promise<void> {
  const cleanup: sheets_v4.Schema$Request[] = [];
  for (const bandedRangeId of existing.bandedRangeIds) {
    cleanup.push({ deleteBanding: { bandedRangeId } });
  }
  // Xóa lần lượt phần tử đầu tiên cho tới khi hết rule cũ (index luôn = 0)
  for (let i = 0; i < existing.conditionalFormatCount; i++) {
    cleanup.push({ deleteConditionalFormatRule: { sheetId, index: 0 } });
  }
  if (existing.merges.length > 0) {
    cleanup.push({ unmergeCells: { range: { sheetId, startRowIndex: 0, endRowIndex: 5 } } });
  }
  const requests = [
    ...cleanup,
    ...buildTabStyleRequests(sheetId, spec, existing.rowCount),
  ];
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: cfg.sheetId,
    requestBody: { requests },
  });
}

async function ensureTabLayout(
  sheets: sheets_v4.Sheets,
  cfg: GoogleSheetsConfig,
  sheetId: number,
  spec: SheetTabSpec,
  isNew: boolean,
  existing: ExistingTabStyleState,
  forceRestyle: boolean
): Promise<void> {
  const tab = quoteTab(spec.tabName);
  let rows: string[][] = [];

  if (!isNew) {
    // Đọc 5 dòng đầu của toàn bộ cột đang có (range 1:5) để không lỗi "vượt quá giới hạn cột"
    // khi tab cũ chưa được nới thêm cột mới (VD: cột "File Logo (PDF)").
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: cfg.sheetId,
      range: `${tab}!1:5`,
    });
    rows = (res.data.values as string[][]) || [];
  }

  const a1 = String(rows[0]?.[0] || "").trim();
  const hasAnyContent = rows.some((r) => r.some((c) => String(c || "").trim() !== ""));

  if (a1.startsWith(LAYOUT_MARKER)) {
    if (forceRestyle) {
      // Chế độ "Test kết nối" / "Đồng bộ tất cả": ghi lại banner + KPI + tiêu đề cột và
      // dựng lại toàn bộ định dạng (màu, gộp ô, độ rộng, ngày dd/mm/yyyy, tiền #,##0,
      // banding, conditional formatting, bộ lọc) — tự phục hồi tab bị lỗi định dạng.
      // LƯU Ý: dựng định dạng (nới grid đủ cột mới) TRƯỚC khi ghi tiêu đề, vì nếu tab cũ
      // ít cột hơn (VD: 16 cột so với 17 cột mới) thì ghi vào cột mới sẽ lỗi vượt giới hạn cột.
      await applyTabStyles(sheets, cfg, sheetId, spec, existing);
      await writeHeaderValues(sheets, cfg, spec);
      return;
    }

    // Tab đã được hệ thống tạo trước đó → kiểm tra tiêu đề cột có khớp phiên bản mới nhất không.
    // Nếu thiếu cột (VD: tab cũ chưa có cột "File Logo (PDF)") hoặc tiêu đề lệch → nới rộng
    // grid + dựng lại định dạng chuẩn trước, rồi ghi lại banner + KPI + tiêu đề cột.
    const headerRow = (rows[4] || []).map((c) => String(c || "").trim());
    const headersMatch =
      headerRow.length === spec.headers.length &&
      spec.headers.every((h, i) => headerRow[i] === h);
    if (!headersMatch) {
      await applyTabStyles(sheets, cfg, sheetId, spec, existing);
      await writeHeaderValues(sheets, cfg, spec);
      return;
    }

    // Tự phục hồi tab bị tạo dở dang (đã có chữ banner nhưng chưa có banding/định dạng
    // do lần tạo trước bị lỗi giữa chừng) → áp dụng lại toàn bộ giao diện.
    const layoutMissing =
      existing.bandedRangeIds.length === 0 || existing.conditionalFormatCount === 0;
    if (layoutMissing) {
      await applyTabStyles(sheets, cfg, sheetId, spec, existing);
    }
    return;
  }

  if (hasAnyContent) {
    throw new Error(
      `Tab "${spec.tabName}" đang có dữ liệu không do hệ thống tạo. ` +
        `Hãy dùng file Google Sheet mới (hoặc đổi tên tab khác trong Cài đặt) để hệ thống tự tạo bảng chuẩn.`
    );
  }

  // 1) Ghi banner, KPI và tiêu đề cột
  await writeHeaderValues(sheets, cfg, spec);

  // 2) Định dạng giao diện (màu thương hiệu, gộp ô, độ rộng cột, banding, conditional formatting…)
  await applyTabStyles(sheets, cfg, sheetId, spec, {
    bandedRangeIds: [],
    conditionalFormatCount: 0,
    rowCount: GRID_ROWS,
    merges: [],
  });
}

function isDefaultBlankTabName(title: string): boolean {
  return /^(sheet1|trang tính1|trang tinh1|sheet 1)$/i.test(title.trim());
}

export async function ensureSheetTabsAndHeaders(
  sheets: sheets_v4.Sheets,
  cfg: GoogleSheetsConfig,
  opts?: { forceRestyle?: boolean }
): Promise<{
  spreadsheetTitle: string;
  spreadsheetUrl?: string;
  tabs: string[];
  createdTabs: string[];
}> {
  const forceRestyle = Boolean(opts?.forceRestyle);
  const meta = await sheets.spreadsheets.get({
    spreadsheetId: cfg.sheetId,
    fields:
      "spreadsheetId,spreadsheetUrl,properties.title,sheets(properties,bandedRanges,conditionalFormats,merges)",
  });

  const sheetIdByTitle = new Map<string, number>();
  const existingStateById = new Map<number, ExistingTabStyleState>();
  for (const s of meta.data.sheets || []) {
    const title = s.properties?.title;
    const id = s.properties?.sheetId;
    if (title && id !== undefined && id !== null) {
      sheetIdByTitle.set(title, id);
      existingStateById.set(id, {
        bandedRangeIds: (s.bandedRanges || [])
          .map((b) => b.bandedRangeId)
          .filter((x): x is number => typeof x === "number"),
        conditionalFormatCount: (s.conditionalFormats || []).length,
        rowCount: s.properties?.gridProperties?.rowCount || GRID_ROWS,
        merges: s.merges || [],
      });
    }
  }

  const specs: SheetTabSpec[] = [
    buildTabSpec("RETAIL", cfg.retailSheetName),
    buildTabSpec("CORPORATE", cfg.corporateSheetName),
  ];
  const createdTabs: string[] = [];

  // Tạo các tab còn thiếu trong 1 lần gọi
  const addRequests: sheets_v4.Schema$Request[] = [];
  const addingSpecs: SheetTabSpec[] = [];
  specs.forEach((spec, index) => {
    if (!sheetIdByTitle.has(spec.tabName)) {
      addRequests.push({
        addSheet: { properties: buildNewSheetProperties(spec, index) },
      });
      addingSpecs.push(spec);
    }
  });

  if (addRequests.length > 0) {
    const addRes = await sheets.spreadsheets.batchUpdate({
      spreadsheetId: cfg.sheetId,
      requestBody: { requests: addRequests },
    });
    addRes.data.replies?.forEach((reply, i) => {
      const id = reply.addSheet?.properties?.sheetId;
      const spec = addingSpecs[i];
      if (spec && id !== undefined && id !== null) {
        sheetIdByTitle.set(spec.tabName, id);
        createdTabs.push(spec.tabName);
      }
    });
  }

  // Thiết lập layout cho từng tab
  for (const spec of specs) {
    const sheetId = sheetIdByTitle.get(spec.tabName);
    if (sheetId === undefined) continue;
    await ensureTabLayout(
      sheets,
      cfg,
      sheetId,
      spec,
      createdTabs.includes(spec.tabName),
      existingStateById.get(sheetId) ?? {
        bandedRangeIds: [],
        conditionalFormatCount: 0,
        rowCount: GRID_ROWS,
        merges: [],
      },
      forceRestyle
    );
  }

  // Dọn tab mặc định trống (Sheet1 / Trang tính1) nếu có
  const targetTabNames = new Set(specs.map((s) => s.tabName));
  for (const s of meta.data.sheets || []) {
    const title = s.properties?.title || "";
    const id = s.properties?.sheetId;
    if (id === undefined || id === null) continue;
    if (targetTabNames.has(title)) continue;
    if (!isDefaultBlankTabName(title)) continue;
    try {
      const vals = await sheets.spreadsheets.values.get({
        spreadsheetId: cfg.sheetId,
        range: `${quoteTab(title)}!A1:Z20`,
      });
      const empty = !(vals.data.values || []).some((r) => r.some((c) => String(c || "").trim() !== ""));
      if (empty) {
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId: cfg.sheetId,
          requestBody: { requests: [{ deleteSheet: { sheetId: id } }] },
        });
      }
    } catch {
      // không xóa được thì bỏ qua, không ảnh hưởng luồng chính
    }
  }

  return {
    spreadsheetTitle: meta.data.properties?.title || "Google Spreadsheet",
    spreadsheetUrl: meta.data.spreadsheetUrl || undefined,
    tabs: specs.map((s) => s.tabName),
    createdTabs,
  };
}

async function ensureLayoutCached(
  sheets: sheets_v4.Sheets,
  cfg: GoogleSheetsConfig
): Promise<void> {
  const key = cacheKey(cfg);
  const hit = layoutCache.get(key);
  if (hit && Date.now() - hit < LAYOUT_CACHE_TTL_MS) return;
  await withSheetsQuotaRetry(() => ensureSheetTabsAndHeaders(sheets, cfg), {
    label: "Kiểm tra layout Google Sheet",
  });
  layoutCache.set(key, Date.now());
}

/* ============================================================================
 *  TEST KẾT NỐI + TẠO 2 TAB
 * ========================================================================== */
export async function testGoogleSheetsConnection(): Promise<{
  ok: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  tabs?: string[];
  createdTabs?: string[];
  error?: string;
}> {
  try {
    const cfg = await getGoogleSheetsConfig();
    if (!isConfigReady(cfg)) {
      return {
        ok: false,
        error: "Chưa cấu hình đầy đủ Google Sheet ID, Service Account Email hoặc Private Key.",
      };
    }

    const sheets = createSheetsClient(cfg);
    // Test luôn dựng lại toàn bộ giao diện 2 tab để tự phục hồi nếu định dạng bị lệch
    const info = await withSheetsQuotaRetry(
      () => ensureSheetTabsAndHeaders(sheets, cfg, { forceRestyle: true }),
      { label: "Kiểm tra kết nối Google Sheet" }
    );
    layoutCache.set(cacheKey(cfg), Date.now());

    await prisma.syncLog.create({
      data: {
        direction: "TO_SHEET",
        status: "SUCCESS",
        message: `Kết nối thành công tới "${info.spreadsheetTitle}" — 2 tab: ${info.tabs.join(
          " & "
        )}${info.createdTabs.length ? ` (vừa tạo mới: ${info.createdTabs.join(", ")})` : ""}`,
      },
    });

    return { ok: true, ...info };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.syncLog.create({
      data: {
        direction: "TO_SHEET",
        status: "FAILED",
        message: `Lỗi kết nối Google Sheets: ${msg}`,
      },
    });
    return { ok: false, error: msg };
  }
}

/* ============================================================================
 *  ĐỒNG BỘ ĐƠN HÀNG (UPSERT THEO MÃ ĐƠN — REALTIME)
 * ========================================================================== */
/** Đọc danh sách mã đơn (cột A từ dòng 6, đã trim, bỏ các dòng trống cuối). */
async function readSheetOrderCodes(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  tabName: string
): Promise<string[]> {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${quoteTab(tabName)}!A${DATA_START_ROW}:A`,
  });
  const rows = res.data.values || [];
  const codes = rows.map((r) => String(r?.[0] || "").trim());
  let last = codes.length - 1;
  while (last >= 0 && !codes[last]) last--;
  return codes.slice(0, last + 1);
}

/**
 * Đọc cột A (Mã đơn) từ dòng 6. Trả về danh sách mã (đã trim, cắt bỏ dòng trống cuối)
 * và số dòng trống kế tiếp cần ghi cho đơn mới.
 */
async function readOrderCodeColumn(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  tabName: string
): Promise<{ codes: string[]; nextRow: number }> {
  const codes = await readSheetOrderCodes(sheets, spreadsheetId, tabName);
  return {
    codes,
    nextRow: DATA_START_ROW + codes.length,
  };
}

function sheetCodesMatch(actual: string[], orders: Order[]): boolean {
  if (actual.length !== orders.length) return false;
  for (let i = 0; i < orders.length; i++) {
    if (actual[i] !== orders[i].orderCode.trim()) return false;
  }
  return true;
}

/* ============================================================================
 *  SẮP XẾP DỮ LIỆU TRÊN SHEET: ĐƠN MỚI NHẤT LÊN ĐẦU, ĐƠN CŨ DẦN VỀ SAU
 *  (cùng thứ tự với danh sách đơn hàng trong app)
 * ========================================================================== */

type SheetTabKind = "RETAIL" | "CORPORATE";

const SHEET_ORDER_BY: Prisma.OrderOrderByWithRelationInput[] = [
  { createdAt: "desc" },
  { deliveryDate: "desc" },
  { orderCode: "desc" },
];

function tabKindOf(order: Pick<Order, "customerType">): SheetTabKind {
  return order.customerType === "CORPORATE" ? "CORPORATE" : "RETAIL";
}

function tabKindWhere(kind: SheetTabKind): Prisma.OrderWhereInput {
  // Đơn ảo bị loại khỏi Google Sheet (chỉ lưu trong tab "Danh sách đơn ảo" của ứng dụng).
  return kind === "CORPORATE"
    ? { customerType: "CORPORATE", isFake: false }
    : { customerType: { not: "CORPORATE" }, isFake: false };
}

function tabConfigForKind(cfg: GoogleSheetsConfig, kind: SheetTabKind) {
  const tabName = kind === "CORPORATE" ? cfg.corporateSheetName : cfg.retailSheetName;
  return { tabName, spec: buildTabSpec(kind, tabName) };
}

/**
 * Hàng đợi tuần tự cho mọi thao tác ghi dữ liệu đơn lên Google Sheet trong tiến trình server,
 * tránh 2 luồng (VD: đồng bộ website chạy nền + người dùng bấm "Đồng bộ") ghi đè lẫn nhau.
 */
let sheetMutationChain: Promise<unknown> = Promise.resolve();
function runSheetMutationExclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = sheetMutationChain.then(task, task);
  sheetMutationChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

interface TabRewriteResult {
  rowIndexById: Map<string, number>;
  previousCodes: string[];
}

/**
 * Ghi lại toàn bộ vùng dữ liệu (từ dòng 6) của 1 tab theo đúng danh sách `orders`
 * (đã sắp xếp mới nhất → cũ nhất) và xóa các dòng cũ còn sót phía dưới.
 * Không chèn/xóa dòng vật lý nên giữ nguyên định dạng, banding, conditional formatting…
 */
async function rewriteTabRows(
  sheets: sheets_v4.Sheets,
  cfg: GoogleSheetsConfig,
  spec: SheetTabSpec,
  orders: Order[],
  logoBaseUrl: string,
  opts?: { readPreviousCodes?: boolean; verify?: boolean }
): Promise<TabRewriteResult> {
  const tab = quoteTab(spec.tabName);
  const lastCol = colLetter(spec.headers.length - 1);

  // Mặc định KHÔNG đọc trước cột mã đơn: giảm tối đa request đọc Google Sheets
  // (quota Read requests đang bị chia sẻ với hệ thống nhân sự). Chỉ đọc khi thật cần
  // biết danh sách mã cũ (vd. xóa đơn) hoặc khi bật xác minh.
  let previousCodes: string[] = [];
  let previousLastRow = GRID_ROWS;
  if (opts?.readPreviousCodes) {
    const { codes, nextRow } = await readOrderCodeColumn(sheets, cfg.sheetId, spec.tabName);
    previousCodes = codes;
    previousLastRow = nextRow - 1;
  }
  const lastNewRow = orders.length > 0 ? DATA_START_ROW + orders.length - 1 : DATA_START_ROW - 1;

  if (lastNewRow > GRID_ROWS) {
    throw new Error(
      `Tab "${spec.tabName}" đã đầy (tối đa ${GRID_ROWS - DATA_START_ROW + 1} đơn). ` +
        `Hãy tăng GRID_ROWS trong src/lib/sheets-layout.ts.`
    );
  }

  const rowIndexById = new Map<string, number>();

  const writeRowsOnce = async (): Promise<void> => {
    for (let i = 0; i < orders.length; i += 100) {
      const chunk = orders.slice(i, i + 100);
      const startRow = DATA_START_ROW + i;
      const endRow = startRow + chunk.length - 1;
      await sheets.spreadsheets.values.update({
        spreadsheetId: cfg.sheetId,
        range: `${tab}!A${startRow}:${lastCol}${endRow}`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: chunk.map((order) => mapOrderToRow(order, { logoBaseUrl })) },
      });
      chunk.forEach((order, idx) => rowIndexById.set(order.id, startRow + idx));
    }

    // Xóa các dòng dữ liệu cũ còn sót phía dưới khi số đơn giảm bớt.
    // Khi không đọc trước, xóa tới cuối vùng dữ liệu (GRID_ROWS) để dọn mọi dòng thừa.
    if (previousLastRow > lastNewRow) {
      const clearStart = Math.max(DATA_START_ROW, lastNewRow + 1);
      await sheets.spreadsheets.values.clear({
        spreadsheetId: cfg.sheetId,
        range: `${tab}!A${clearStart}:${lastCol}${previousLastRow}`,
      });
    }
  };

  await writeRowsOnce();

  if (opts?.verify) {
    // Tùy chọn đọc lại để xác minh (chỉ dùng khi thật cần, tốn quota đọc).
    let actualCodes = await readSheetOrderCodes(sheets, cfg.sheetId, spec.tabName);
    if (!sheetCodesMatch(actualCodes, orders)) {
      await writeRowsOnce();
      actualCodes = await readSheetOrderCodes(sheets, cfg.sheetId, spec.tabName);
      if (!sheetCodesMatch(actualCodes, orders)) {
        throw new Error(
          `Ghi tab "${spec.tabName}" chưa khớp: Sheet có ${actualCodes.length}/${orders.length} đơn sau khi ghi lại.`
        );
      }
    }
  }

  return { rowIndexById, previousCodes };
}

/** Cập nhật lại sheetName / sheetRowIndex (và trạng thái SYNCED nếu cần) sau khi ghi lại tab */
async function persistSheetOrdering(
  tabName: string,
  orders: Order[],
  rowIndexById: Map<string, number>,
  opts?: { forceSyncedOrderId?: string; markAllSynced?: boolean; now?: Date }
): Promise<void> {
  if (orders.length === 0) return;
  const now = opts?.now ?? new Date();
  const current = await prisma.order.findMany({
    where: { id: { in: orders.map((o) => o.id) } },
    select: { id: true, sheetName: true, sheetRowIndex: true },
  });
  const currentById = new Map(current.map((o) => [o.id, o]));

  const ops: Prisma.PrismaPromise<unknown>[] = [];
  for (const order of orders) {
    const rowIndex = rowIndexById.get(order.id) ?? null;
    const cur = currentById.get(order.id);
    const positionChanged = !cur || cur.sheetName !== tabName || cur.sheetRowIndex !== rowIndex;
    const markSynced = Boolean(opts?.markAllSynced || order.id === opts?.forceSyncedOrderId);

    if (markSynced) {
      ops.push(
        prisma.order.update({
          where: { id: order.id },
          data: {
            sheetName: tabName,
            sheetRowIndex: rowIndex,
            syncStatus: "SYNCED",
            lastSyncedAt: now,
          },
        })
      );
    } else if (positionChanged) {
      ops.push(
        prisma.order.update({
          where: { id: order.id },
          data: { sheetName: tabName, sheetRowIndex: rowIndex },
        })
      );
    }
  }

  for (let i = 0; i < ops.length; i += 100) {
    await prisma.$transaction(ops.slice(i, i + 100));
  }
}

export function syncOrderToGoogleSheet(
  orderId: string,
  opts?: { previousTab?: string; previousCustomerType?: string; baseUrl?: string }
): Promise<{ synced: boolean; skipped?: boolean; error?: string; rowIndex?: number }> {
  return runSheetMutationExclusive(() => syncOrderToGoogleSheetUnlocked(orderId, opts));
}

async function syncOrderToGoogleSheetUnlocked(
  orderId: string,
  opts?: { previousTab?: string; previousCustomerType?: string; baseUrl?: string }
): Promise<{ synced: boolean; skipped?: boolean; error?: string; rowIndex?: number }> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return { synced: false, error: "Không tìm thấy đơn hàng" };

  const cfg = await getGoogleSheetsConfig();
  if (!isConfigReady(cfg)) {
    return { synced: false, skipped: true, error: "Chưa cấu hình Google Sheets" };
  }

  const targetKind = tabKindOf(order);
  const { tabName: targetTab, spec } = tabConfigForKind(cfg, targetKind);
  const logoBaseUrl = (opts?.baseUrl || "").trim().replace(/\/+$/, "") || getAppBaseUrl();

  // Tab cũ cần dọn nếu đơn vừa đổi phân loại Cá nhân ↔ Doanh nghiệp
  const previousTab =
    opts?.previousTab && opts.previousTab !== targetTab
      ? opts.previousTab
      : opts?.previousCustomerType &&
        opts.previousCustomerType !== order.customerType
      ? opts.previousCustomerType === "CORPORATE"
        ? cfg.corporateSheetName
        : cfg.retailSheetName
      : undefined;

  try {
    const sheets = createSheetsClient(cfg);
    await ensureLayoutCached(sheets, cfg);
    const now = new Date();

    // Đơn vừa đổi phân loại → ghi lại tab cũ theo dữ liệu hiện có trong DB (đơn đã không còn thuộc tab đó)
    if (previousTab && previousTab !== targetTab) {
      const prevKind: SheetTabKind =
        previousTab === cfg.corporateSheetName ? "CORPORATE" : "RETAIL";
      const prevCfg = tabConfigForKind(cfg, prevKind);
      const prevOrders = await prisma.order.findMany({
        where: tabKindWhere(prevKind),
        orderBy: SHEET_ORDER_BY,
      });
      const prevRewrite = await rewriteTabRows(sheets, cfg, prevCfg.spec, prevOrders, logoBaseUrl);
      await persistSheetOrdering(prevCfg.tabName, prevOrders, prevRewrite.rowIndexById, { now });
    }

    // Ghi lại toàn bộ tab đích theo thứ tự mới nhất → cũ nhất (giữ đúng vị trí đơn vừa cập nhật)
    const tabOrders = await prisma.order.findMany({
      where: tabKindWhere(targetKind),
      orderBy: SHEET_ORDER_BY,
    });
    const rewrite = await rewriteTabRows(sheets, cfg, spec, tabOrders, logoBaseUrl);
    await persistSheetOrdering(targetTab, tabOrders, rewrite.rowIndexById, {
      // Đơn ảo không có dòng trên Sheet → không đánh dấu SYNCED cho chính nó
      forceSyncedOrderId: order.isFake ? undefined : order.id,
      now,
    });
    const finalRowNumber = rewrite.rowIndexById.get(order.id) ?? 0;

    await prisma.syncLog.create({
      data: {
        direction: "TO_SHEET",
        status: "SUCCESS",
        orderCode: order.orderCode,
        message: `Đã đồng bộ realtime vào tab "${targetTab}" (dòng ${finalRowNumber || "?"})`,
      },
    });

    return { synced: true, rowIndex: finalRowNumber > 0 ? finalRowNumber : undefined };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    layoutCache.delete(cacheKey(cfg));
    await prisma.order
      .update({ where: { id: order.id }, data: { syncStatus: "FAILED" } })
      .catch(() => undefined);
    await prisma.syncLog.create({
      data: {
        direction: "TO_SHEET",
        status: "FAILED",
        orderCode: order.orderCode,
        message: `Lỗi đồng bộ: ${msg}`,
      },
    });
    return { synced: false, error: msg };
  }
}

/** Xóa dòng đơn khỏi Google Sheets (dùng khi xóa đơn trong app) */
export function removeOrderFromGoogleSheet(
  orderCode: string,
  customerType: string
): Promise<{ removed: boolean; skipped?: boolean; error?: string }> {
  return runSheetMutationExclusive(() => removeOrderFromGoogleSheetUnlocked(orderCode, customerType));
}

async function removeOrderFromGoogleSheetUnlocked(
  orderCode: string,
  customerType: string
): Promise<{ removed: boolean; skipped?: boolean; error?: string }> {
  const cfg = await getGoogleSheetsConfig();
  if (!isConfigReady(cfg)) return { removed: false, skipped: true };

  try {
    const sheets = createSheetsClient(cfg);
    await ensureLayoutCached(sheets, cfg);
    const logoBaseUrl = getAppBaseUrl();
    const now = new Date();
    let removed = false;

    // Đơn đã bị xóa khỏi DB (hàm được gọi sau khi xóa) → ghi lại cả 2 tab theo dữ liệu còn lại
    // để dồn dòng và giữ đúng thứ tự mới nhất → cũ nhất.
    for (const kind of ["RETAIL", "CORPORATE"] as const) {
      const { tabName, spec } = tabConfigForKind(cfg, kind);
      const list = await prisma.order.findMany({
        where: tabKindWhere(kind),
        orderBy: SHEET_ORDER_BY,
      });
      const rewrite = await rewriteTabRows(sheets, cfg, spec, list, logoBaseUrl, {
        readPreviousCodes: true,
      });
      if (rewrite.previousCodes.includes(orderCode.trim())) removed = true;
      await persistSheetOrdering(tabName, list, rewrite.rowIndexById, { now });
    }

    if (removed) {
      await prisma.syncLog.create({
        data: {
          direction: "TO_SHEET",
          status: "SUCCESS",
          orderCode,
          message: `Đã xóa dòng đơn ${orderCode} khỏi Google Sheets`,
        },
      });
    }
    return { removed };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.syncLog
      .create({
        data: {
          direction: "TO_SHEET",
          status: "FAILED",
          orderCode,
          message: `Lỗi xóa dòng đơn ${orderCode} khỏi Google Sheets: ${msg}`,
        },
      })
      .catch(() => undefined);
    return { removed: false, error: msg };
  }
}

/* ============================================================================
 *  ĐỒNG BỘ HÀNG LOẠT (GHI LẠI TOÀN BỘ TAB THEO THỨ TỰ MỚI NHẤT → CŨ NHẤT)
 * ========================================================================== */
export function syncAllOrdersToGoogleSheet(onlyPending = false): Promise<{
  ok: boolean;
  total: number;
  synced: number;
  failed: number;
  error?: string;
}> {
  return runSheetMutationExclusive(() => syncAllOrdersToGoogleSheetUnlocked(onlyPending));
}

async function syncAllOrdersToGoogleSheetUnlocked(onlyPending = false): Promise<{
  ok: boolean;
  total: number;
  synced: number;
  failed: number;
  error?: string;
}> {
  const cfg = await getGoogleSheetsConfig();
  if (!isConfigReady(cfg)) {
    return {
      ok: false,
      total: 0,
      synced: 0,
      failed: 0,
      error: "Chưa cấu hình Google Sheets trong mục Cài đặt.",
    };
  }

  const sheets = createSheetsClient(cfg);
  let orders: Order[] = [];
  let synced = 0;
  let failed = 0;
  let tabErrors = 0;

  try {
    // Đảm bảo 2 tab đã tồn tại (dùng cache để không gọi metadata/restyle mỗi lần đồng bộ)
    await ensureLayoutCached(sheets, cfg);

    orders = await prisma.order.findMany({
      where: onlyPending ? { syncStatus: { not: "SYNCED" }, isFake: false } : { isFake: false },
      orderBy: SHEET_ORDER_BY,
    });

    const pendingByKind: Record<SheetTabKind, number> = { RETAIL: 0, CORPORATE: 0 };
    for (const order of orders) pendingByKind[tabKindOf(order)] += 1;

    const logoBaseUrl = getAppBaseUrl();
    const now = new Date();
    for (const kind of ["RETAIL", "CORPORATE"] as const) {
      const { tabName, spec } = tabConfigForKind(cfg, kind);
      try {
        // Ghi lại toàn bộ tab theo thứ tự mới nhất → cũ nhất (kể cả các đơn đã đồng bộ
        // trước đó) để đơn mới / đơn vừa đổi trạng thái nằm đúng vị trí.
        const tabOrders = await prisma.order.findMany({
          where: tabKindWhere(kind),
          orderBy: SHEET_ORDER_BY,
        });
        const rewrite = await rewriteTabRows(sheets, cfg, spec, tabOrders, logoBaseUrl);
        await persistSheetOrdering(tabName, tabOrders, rewrite.rowIndexById, {
          markAllSynced: true,
          now,
        });
        synced += pendingByKind[kind];
      } catch (err) {
        failed += pendingByKind[kind];
        tabErrors += 1;
        // Tab có thể vừa bị xóa/đổi tên bên ngoài → xóa cache để lần sau tự tạo/dựng lại layout
        layoutCache.delete(cacheKey(cfg));
        const msg = err instanceof Error ? err.message : String(err);
        await prisma.syncLog.create({
          data: {
            direction: "TO_SHEET",
            status: "FAILED",
            message: `Lỗi đồng bộ hàng loạt tab "${tabName}": ${msg}`,
          },
        });
      }
    }

    const ok = failed === 0 && tabErrors === 0;
    await prisma.syncLog.create({
      data: {
        direction: "TO_SHEET",
        status: ok ? "SUCCESS" : "FAILED",
        message: `Đồng bộ hàng loạt ${synced}/${orders.length} đơn lên Google Sheets (${
          ok ? "thành công toàn bộ" : `${failed} đơn lỗi${tabErrors ? `, ${tabErrors} tab lỗi` : ""}`
        })`,
      },
    });

    return {
      ok,
      total: orders.length,
      synced,
      failed,
      error: ok ? undefined : "Không ghi được một số tab Google Sheet",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    layoutCache.delete(cacheKey(cfg));
    await prisma.syncLog.create({
      data: {
        direction: "TO_SHEET",
        status: "FAILED",
        message: `Lỗi đồng bộ Google Sheets: ${msg}`,
      },
    });
    return { ok: false, total: orders.length, synced, failed: orders.length - synced, error: msg };
  }
}

/* ============================================================================
 *  TỰ KIỂM TRA ĐỊNH KỲ: SO KHỚP GOOGLE SHEET VỚI ỨNG DỤNG & TỰ ĐỒNG BỘ LẠI
 * ========================================================================== */

let sheetGuardKick: ReturnType<typeof setTimeout> | null = null;
let sheetGuardTimer: ReturnType<typeof setInterval> | null = null;
let sheetGuardRunning = false;

/**
 * So sánh danh sách mã đơn trên từng tab Google Sheet với CSDL ứng dụng.
 * Nếu thiếu/thừa/lệch thứ tự (VD: Sheet bị xóa dòng ngoài ý muốn) thì tự ghi lại toàn bộ tab.
 */
export function checkAndHealGoogleSheetDrift(): Promise<{
  checked: boolean;
  healed?: boolean;
  detail?: string;
}> {
  if (sheetGuardRunning) return Promise.resolve({ checked: false });
  sheetGuardRunning = true;

  const run = async (): Promise<{ checked: boolean; healed?: boolean; detail?: string }> => {
    try {
      const cfg = await getGoogleSheetsConfig();
      if (!isConfigReady(cfg)) return { checked: false };

      const sheets = createSheetsClient(cfg);
      const mismatches: string[] = [];

      // Đọc ngoài khóa ghi để không chặn luồng đồng bộ đơn mới; chỉ khóa khi cần ghi lại tab.
      for (const kind of ["RETAIL", "CORPORATE"] as const) {
        const { tabName } = tabConfigForKind(cfg, kind);
        const expected = await prisma.order.findMany({
          where: tabKindWhere(kind),
          orderBy: SHEET_ORDER_BY,
          select: { orderCode: true },
        });
        const expectedCodes = expected.map((o) => o.orderCode.trim());
        const actualCodes = await withSheetsQuotaRetry(
          () => readSheetOrderCodes(sheets, cfg.sheetId, tabName),
          { label: `Tự kiểm tra tab ${tabName}`, attempts: 2, delaysMs: [12000] }
        );
        const same =
          actualCodes.length === expectedCodes.length &&
          expectedCodes.every((code, i) => code === actualCodes[i]);
        if (!same) {
          mismatches.push(`${tabName}: Sheet ${actualCodes.length}/${expectedCodes.length} đơn`);
        }
      }

      const unsyncedCount = await prisma.order.count({
        where: { isFake: false, syncStatus: { not: "SYNCED" } },
      });
      if (unsyncedCount > 0) {
        mismatches.push(`${unsyncedCount} đơn chưa đồng bộ`);
      }

      if (mismatches.length === 0) return { checked: true, healed: false };

      const detail = mismatches.join("; ");
      return await runSheetMutationExclusive(async () => {
        const res = await syncAllOrdersToGoogleSheetUnlocked(false);
        await prisma.syncLog
          .create({
            data: {
              direction: "TO_SHEET",
              status: res.ok ? "SUCCESS" : "FAILED",
              message: res.ok
                ? `Tự kiểm tra phát hiện Google Sheet lệch (${detail}) → đã đồng bộ lại ${res.synced}/${res.total} đơn`
                : `Tự kiểm tra phát hiện Google Sheet lệch (${detail}) → đồng bộ lại thất bại: ${
                    res.error || "lỗi không xác định"
                  }`,
            },
          })
          .catch(() => undefined);

        return { checked: true, healed: res.ok, detail };
      });
    } catch (err) {
      if (isSheetsQuotaError(err)) {
        console.warn("[sheet-guard] Bỏ qua lượt kiểm tra do quota đọc Google Sheets (429), sẽ thử lại sau.");
      } else {
        console.error("[sheet-guard] Lỗi tự kiểm tra Google Sheet:", err);
      }
      return { checked: false };
    } finally {
      sheetGuardRunning = false;
    }
  };

  return run();
}

/** Bộ hẹn giờ tự kiểm tra Google Sheet (gọi 1 lần từ src/instrumentation.ts). */
export function startGoogleSheetGuardTimer(): void {
  if (sheetGuardTimer) return;

  const tick = () => {
    void checkAndHealGoogleSheetDrift();
  };

  sheetGuardKick = setTimeout(tick, 30000);
  // Giãn chu kỳ tự kiểm tra để giảm request đọc (quota đang dùng chung với hệ thống nhân sự).
  sheetGuardTimer = setInterval(tick, 120000);

  const unref = (handle: unknown) => {
    const maybe = handle as { unref?: () => void } | null;
    try {
      maybe?.unref?.();
    } catch {
      // Không bắt buộc phải unref
    }
  };
  unref(sheetGuardKick);
  unref(sheetGuardTimer);
}
