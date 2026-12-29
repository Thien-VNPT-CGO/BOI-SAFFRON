import { google, sheets_v4 } from "googleapis";
import { Order } from "@prisma/client";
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
const LAYOUT_CACHE_TTL_MS = 5 * 60 * 1000;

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
  await ensureSheetTabsAndHeaders(sheets, cfg);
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
    const info = await ensureSheetTabsAndHeaders(sheets, cfg, { forceRestyle: true });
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
/**
 * Đọc cột A (Mã đơn) từ dòng 6. Trả về danh sách mã (đã trim, cắt bỏ dòng trống cuối)
 * và số dòng trống kế tiếp cần ghi cho đơn mới.
 */
async function readOrderCodeColumn(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  tabName: string
): Promise<{ codes: string[]; nextRow: number }> {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${quoteTab(tabName)}!A${DATA_START_ROW}:A`,
  });
  const rows = res.data.values || [];
  const codes = rows.map((r) => String(r?.[0] || "").trim());
  let last = codes.length - 1;
  while (last >= 0 && !codes[last]) last--;
  return {
    codes: codes.slice(0, last + 1),
    nextRow: DATA_START_ROW + last + 1,
  };
}

async function findOrderRow(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  tabName: string,
  orderCode: string
): Promise<number> {
  const { codes } = await readOrderCodeColumn(sheets, spreadsheetId, tabName);
  const idx = codes.indexOf(orderCode.trim());
  return idx >= 0 ? DATA_START_ROW + idx : -1;
}

async function clearOrderRowOnTab(
  sheets: sheets_v4.Sheets,
  cfg: GoogleSheetsConfig,
  tabName: string,
  orderCode: string
): Promise<boolean> {
  try {
    if (tabName !== cfg.retailSheetName && tabName !== cfg.corporateSheetName) return false;
    const row = await findOrderRow(sheets, cfg.sheetId, tabName, orderCode);
    if (row < 0) return false;
    const spec = buildTabSpec(
      tabName === cfg.corporateSheetName ? "CORPORATE" : "RETAIL",
      tabName
    );
    const lastCol = colLetter(spec.headers.length - 1);
    await sheets.spreadsheets.values.clear({
      spreadsheetId: cfg.sheetId,
      range: `${quoteTab(tabName)}!A${row}:${lastCol}${row}`,
    });
    return true;
  } catch {
    return false;
  }
}

async function upsertRowOnTab(
  sheets: sheets_v4.Sheets,
  cfg: GoogleSheetsConfig,
  spec: SheetTabSpec,
  rowValues: (string | number)[],
  orderCode: string
): Promise<number> {
  const tab = quoteTab(spec.tabName);
  const lastCol = colLetter(spec.headers.length - 1);
  const { codes, nextRow } = await readOrderCodeColumn(sheets, cfg.sheetId, spec.tabName);
  const idx = codes.indexOf(orderCode.trim());

  if (idx >= 0) {
    const existingRow = DATA_START_ROW + idx;
    await sheets.spreadsheets.values.update({
      spreadsheetId: cfg.sheetId,
      range: `${tab}!A${existingRow}:${lastCol}${existingRow}`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [rowValues] },
    });
    return existingRow;
  }

  // Ghi vào dòng trống kế tiếp bằng values.update (KHÔNG dùng append + INSERT_ROWS):
  // chèn dòng mới sẽ làm mất định dạng đã thiết lập (ngày dd/mm/yyyy, tiền #,##0, wrap…).
  if (nextRow > GRID_ROWS) {
    throw new Error(
      `Tab "${spec.tabName}" đã đầy (tối đa ${GRID_ROWS - DATA_START_ROW + 1} đơn). ` +
        `Hãy tăng GRID_ROWS trong src/lib/sheets-layout.ts.`
    );
  }
  await sheets.spreadsheets.values.update({
    spreadsheetId: cfg.sheetId,
    range: `${tab}!A${nextRow}:${lastCol}${nextRow}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [rowValues] },
  });
  return nextRow;
}

export async function syncOrderToGoogleSheet(
  orderId: string,
  opts?: { previousTab?: string; previousCustomerType?: string; baseUrl?: string }
): Promise<{ synced: boolean; skipped?: boolean; error?: string; rowIndex?: number }> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return { synced: false, error: "Không tìm thấy đơn hàng" };

  const cfg = await getGoogleSheetsConfig();
  if (!isConfigReady(cfg)) {
    return { synced: false, skipped: true, error: "Chưa cấu hình Google Sheets" };
  }

  const isCorporate = order.customerType === "CORPORATE";
  const targetTab = isCorporate ? cfg.corporateSheetName : cfg.retailSheetName;
  const spec = buildTabSpec(isCorporate ? "CORPORATE" : "RETAIL", targetTab);
  const logoBaseUrl = (opts?.baseUrl || "").trim().replace(/\/+$/, "") || getAppBaseUrl();
  const rowValues = mapOrderToRow(order, { logoBaseUrl });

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
    const finalRowNumber = await upsertRowOnTab(sheets, cfg, spec, rowValues, order.orderCode);

    if (previousTab && previousTab !== targetTab) {
      await clearOrderRowOnTab(sheets, cfg, previousTab, order.orderCode);
    }

    await prisma.order.update({
      where: { id: order.id },
      data: {
        sheetName: targetTab,
        sheetRowIndex: finalRowNumber > 0 ? finalRowNumber : null,
        syncStatus: "SYNCED",
        lastSyncedAt: new Date(),
      },
    });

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
export async function removeOrderFromGoogleSheet(
  orderCode: string,
  customerType: string
): Promise<{ removed: boolean; skipped?: boolean; error?: string }> {
  const cfg = await getGoogleSheetsConfig();
  if (!isConfigReady(cfg)) return { removed: false, skipped: true };

  try {
    const sheets = createSheetsClient(cfg);
    await ensureLayoutCached(sheets, cfg);
    const first = customerType === "CORPORATE" ? cfg.corporateSheetName : cfg.retailSheetName;
    const second = customerType === "CORPORATE" ? cfg.retailSheetName : cfg.corporateSheetName;
    let removed = false;
    if (await clearOrderRowOnTab(sheets, cfg, first, orderCode)) removed = true;
    if (await clearOrderRowOnTab(sheets, cfg, second, orderCode)) removed = true;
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
 *  ĐỒNG BỘ HÀNG LOẠT (TỐI ƯU QUOTA: GOM BATCH, CHỈ VÀI REQUEST CHO 500 ĐƠN)
 * ========================================================================== */
async function bulkUpsertTab(
  sheets: sheets_v4.Sheets,
  cfg: GoogleSheetsConfig,
  spec: SheetTabSpec,
  list: Order[],
  logoBaseUrl: string
): Promise<{ synced: number }> {
  const tab = quoteTab(spec.tabName);
  const lastCol = colLetter(spec.headers.length - 1);

  const { codes, nextRow } = await readOrderCodeColumn(sheets, cfg.sheetId, spec.tabName);
  const rowByCode = new Map<string, number>();
  codes.forEach((code, i) => {
    if (code) rowByCode.set(code, DATA_START_ROW + i);
  });

  const updates: sheets_v4.Schema$ValueRange[] = [];
  const toAppend: Order[] = [];
  const rowIndexById = new Map<string, number>();

  for (const order of list) {
    const existing = rowByCode.get(order.orderCode.trim());
    if (existing) {
      updates.push({
        range: `${tab}!A${existing}:${lastCol}${existing}`,
        values: [mapOrderToRow(order, { logoBaseUrl })],
      });
      rowIndexById.set(order.id, existing);
    } else {
      toAppend.push(order);
    }
  }

  // Cập nhật các dòng đã tồn tại (mỗi batch ~100 dòng)
  for (let i = 0; i < updates.length; i += 100) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: cfg.sheetId,
      requestBody: {
        valueInputOption: "USER_ENTERED",
        data: updates.slice(i, i + 100),
      },
    });
  }

  // Thêm các đơn mới bằng values.update vào các dòng trống kế tiếp (mỗi lần ~100 dòng).
  // Không dùng append + INSERT_ROWS vì chèn dòng mới sẽ làm mất định dạng cột (ngày, tiền…).
  let writeRow = nextRow;
  for (let i = 0; i < toAppend.length; i += 100) {
    const chunk = toAppend.slice(i, i + 100);
    const endRow = writeRow + chunk.length - 1;
    if (endRow > GRID_ROWS) {
      throw new Error(
        `Tab "${spec.tabName}" đã đầy (tối đa ${GRID_ROWS - DATA_START_ROW + 1} đơn). ` +
          `Hãy tăng GRID_ROWS trong src/lib/sheets-layout.ts.`
      );
    }
    await sheets.spreadsheets.values.update({
      spreadsheetId: cfg.sheetId,
      range: `${tab}!A${writeRow}:${lastCol}${endRow}`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: chunk.map((order) => mapOrderToRow(order, { logoBaseUrl })) },
    });
    chunk.forEach((order, idx) => rowIndexById.set(order.id, writeRow + idx));
    writeRow += chunk.length;
  }

  const now = new Date();
  for (const order of list) {
    await prisma.order.update({
      where: { id: order.id },
      data: {
        sheetName: spec.tabName,
        sheetRowIndex: rowIndexById.get(order.id) ?? null,
        syncStatus: "SYNCED",
        lastSyncedAt: now,
      },
    });
  }

  return { synced: list.length };
}

export async function syncAllOrdersToGoogleSheet(onlyPending = false): Promise<{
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

  try {
    // Luôn kiểm tra/tạo 2 tab + dựng lại định dạng trước khi đồng bộ (kể cả khi chưa có đơn nào)
    await ensureSheetTabsAndHeaders(sheets, cfg, { forceRestyle: true });
    layoutCache.set(cacheKey(cfg), Date.now());

    orders = await prisma.order.findMany({
      where: onlyPending ? { syncStatus: { not: "SYNCED" } } : undefined,
      orderBy: [{ createdAt: "asc" }],
    });
    if (orders.length === 0) {
      return { ok: true, total: 0, synced: 0, failed: 0 };
    }

    const groups: Array<{ spec: SheetTabSpec; list: Order[] }> = [
      {
        spec: buildTabSpec("RETAIL", cfg.retailSheetName),
        list: orders.filter((o) => o.customerType !== "CORPORATE"),
      },
      {
        spec: buildTabSpec("CORPORATE", cfg.corporateSheetName),
        list: orders.filter((o) => o.customerType === "CORPORATE"),
      },
    ];

    const logoBaseUrl = getAppBaseUrl();
    for (const grp of groups) {
      if (grp.list.length === 0) continue;
      try {
        const res = await bulkUpsertTab(sheets, cfg, grp.spec, grp.list, logoBaseUrl);
        synced += res.synced;
      } catch (err) {
        failed += grp.list.length;
        const msg = err instanceof Error ? err.message : String(err);
        await prisma.syncLog.create({
          data: {
            direction: "TO_SHEET",
            status: "FAILED",
            message: `Lỗi đồng bộ hàng loạt tab "${grp.spec.tabName}": ${msg}`,
          },
        });
      }
    }

    await prisma.syncLog.create({
      data: {
        direction: "TO_SHEET",
        status: failed === 0 ? "SUCCESS" : "FAILED",
        message: `Đồng bộ hàng loạt ${synced}/${orders.length} đơn lên Google Sheets (${
          failed === 0 ? "thành công toàn bộ" : `${failed} đơn lỗi`
        })`,
      },
    });

    return { ok: failed === 0, total: orders.length, synced, failed };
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
