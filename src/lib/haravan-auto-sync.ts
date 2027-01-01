import { prisma } from "@/lib/prisma";
import {
  getHaravanAdminBase,
  getHaravanConfig,
  haravanAdminFetchJson,
  loadHaravanBrandCatalog,
  resolveHaravanBrandMatchSync,
  resolveHaravanOrderBrand,
  upsertOrderFromHaravan,
  type HaravanBrandCatalog,
  type HaravanBrandMatchSource,
  type HaravanConfig,
  type HaravanOrderPayload,
} from "@/lib/haravan";

/**
 * Tự động kéo đơn mới/cập nhật từ Haravan theo chu kỳ.
 *
 * Trước đây Haravan chỉ có webhook + nút bấm thủ công, nên khi webhook chưa được
 * đăng ký/không tới được VPS thì đơn Haravan mới không bao giờ về hệ thống.
 * Bộ hẹn giờ này quét các đơn Haravan mới nhất (mặc định 2 trang = 100 đơn),
 * chỉ nhập đơn thuộc thương hiệu cấu hình (HARAVAN_BRAND_FILTER) và chỉ gọi
 * upsert + đồng bộ Google Sheet khi đơn thực sự mới hoặc có cập nhật mới hơn
 * (updated_at của Haravan > updatedAt trong DB) để tránh ghi Sheet lặp lại.
 */

type HaravanOrderWithUpdatedAt = HaravanOrderPayload & { updated_at?: string | null };

const SETTING_KEYS = {
  autoSync: "HARAVAN_AUTO_SYNC",
  pollInterval: "HARAVAN_POLL_INTERVAL_SECONDS",
  lastSync: "HARAVAN_LAST_SYNC_STATE",
} as const;

const DEFAULT_POLL_INTERVAL_SECONDS = 60;
const MIN_POLL_INTERVAL_SECONDS = 15;
const MAX_POLL_INTERVAL_SECONDS = 3600;
const HARAVAN_PAGE_LIMIT = 50;
/** Quét tối đa 200 trang (10.000 đơn) cho mỗi lượt bù để không bao giờ bỏ sót khi tồn đọng lớn. */
const MAX_SCAN_PAGES = 200;
/** Lùi lại 10 phút trước mốc đồng bộ thành công gần nhất để bắt cả đơn vừa cập nhật sát biên. */
const INCREMENTAL_OVERLAP_MS = 10 * 60 * 1000;
/** Lần đầu chưa có mốc quét gần đây: quét bù đơn tạo mới trong 7 ngày. */
const INITIAL_SAFETY_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;
/** Các lượt sau: định kỳ quét bù đơn tạo mới trong 24 giờ gần nhất. */
const RECENT_SAFETY_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const RECENT_SAFETY_INTERVAL_MS = 15 * 60 * 1000;

export interface HaravanAutoSyncState {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: "SUCCESS" | "PARTIAL" | "FAILED" | null;
  lastMessage: string;
  fetched: number;
  matched: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  durationMs: number;
  /** Mốc lần gần nhất đã quét bù theo created_at_min (để tránh quét lặp mỗi phút). */
  recentScanAt?: string | null;
}

export interface HaravanAutoSyncResult extends HaravanAutoSyncState {
  ok: boolean;
  trigger: "auto" | "manual";
  error?: string;
}

export interface HaravanAutoSyncConfig {
  autoSync: boolean;
  pollIntervalSeconds: number;
}

function normalizePollInterval(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_POLL_INTERVAL_SECONDS;
  return Math.min(MAX_POLL_INTERVAL_SECONDS, Math.max(MIN_POLL_INTERVAL_SECONDS, Math.round(n)));
}

export async function getHaravanAutoSyncConfig(): Promise<HaravanAutoSyncConfig> {
  const rows = await prisma.appSetting.findMany({
    where: {
      key: { in: [SETTING_KEYS.autoSync, SETTING_KEYS.pollInterval] },
    },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const autoRaw = map.get(SETTING_KEYS.autoSync);
  const envAutoRaw = process.env[SETTING_KEYS.autoSync];
  const autoValue = (autoRaw ?? envAutoRaw ?? "1").trim();
  const autoSync = autoValue !== "0" && autoValue.toLowerCase() !== "false";
  const pollRaw = map.get(SETTING_KEYS.pollInterval) ?? process.env[SETTING_KEYS.pollInterval];
  return {
    autoSync,
    pollIntervalSeconds: normalizePollInterval(pollRaw),
  };
}

export async function getHaravanAutoSyncState(): Promise<HaravanAutoSyncState | null> {
  const row = await prisma.appSetting.findUnique({ where: { key: SETTING_KEYS.lastSync } });
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as Partial<HaravanAutoSyncState>;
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
      fetched: Number(parsed.fetched) || 0,
      matched: Number(parsed.matched) || 0,
      created: Number(parsed.created) || 0,
      updated: Number(parsed.updated) || 0,
      unchanged: Number(parsed.unchanged) || 0,
      skipped: Number(parsed.skipped) || 0,
      failed: Number(parsed.failed) || 0,
      durationMs: Number(parsed.durationMs) || 0,
      recentScanAt: typeof parsed.recentScanAt === "string" ? parsed.recentScanAt : null,
    };
  } catch {
    return null;
  }
}

async function writeHaravanAutoSyncState(state: HaravanAutoSyncState): Promise<void> {
  const value = JSON.stringify(state);
  await prisma.appSetting.upsert({
    where: { key: SETTING_KEYS.lastSync },
    update: { value },
    create: { key: SETTING_KEYS.lastSync, value },
  });
}

function parseTimestampMs(value: string | null | undefined): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

function orderCodeFromHaravan(order: HaravanOrderPayload): string {
  const rawNumber = String(order.order_number || order.name || order.id).replace(/^#/, "");
  return rawNumber.toUpperCase().startsWith("HRV-") ? rawNumber : `HRV-${rawNumber}`;
}

type HaravanOrdersFilterKey = "updated_at_min" | "created_at_min";

function getHaravanOrdersUrl(
  cfg: HaravanConfig,
  page: number,
  filterKey: HaravanOrdersFilterKey,
  sinceIso: string
): string {
  const params = new URLSearchParams({
    limit: String(HARAVAN_PAGE_LIMIT),
    page: String(page),
    [filterKey]: sinceIso,
  });
  return `${getHaravanAdminBase(cfg)}/orders.json?${params.toString()}`;
}

async function fetchHaravanOrdersPage(
  cfg: HaravanConfig,
  page: number,
  filterKey: HaravanOrdersFilterKey,
  sinceIso: string
): Promise<HaravanOrderWithUpdatedAt[]> {
  const data = await haravanAdminFetchJson(
    cfg,
    getHaravanOrdersUrl(cfg, page, filterKey, sinceIso)
  );
  return Array.isArray(data?.orders) ? (data.orders as HaravanOrderWithUpdatedAt[]) : [];
}

async function resolveBrandForAuto(
  order: HaravanOrderPayload,
  cfg: HaravanConfig,
  getCatalog: () => Promise<HaravanBrandCatalog>
): Promise<HaravanBrandMatchSource | null> {
  // Khớp nhanh theo vendor / tên kho có sẵn trong payload (không tốn request danh mục)
  const quick = resolveHaravanBrandMatchSync(order, cfg.brandFilter);
  if (quick) return quick;

  const catalog = await getCatalog();
  const full = await resolveHaravanOrderBrand(order, cfg, { catalog });
  return full.matched ? full.source : null;
}

/** Chạy 1 lượt quét Haravan mới nhất (dùng cho timer tự động hoặc gọi thủ công). */
export async function runHaravanAutoSync(
  trigger: "auto" | "manual" = "auto"
): Promise<HaravanAutoSyncResult> {
  const startedAt = new Date();
  const previous = await getHaravanAutoSyncState();
  const cfg = await getHaravanConfig();

  let fetched = 0;
  let matched = 0;
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];

  if (!cfg.accessToken) {
    const message = "Chưa cấu hình Haravan Access Token.";
    const state: HaravanAutoSyncState = {
      lastAttemptAt: startedAt.toISOString(),
      lastSuccessAt: previous?.lastSuccessAt ?? null,
      lastStatus: "FAILED",
      lastMessage: message,
      fetched: 0,
      matched: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      failed: 0,
      durationMs: 0,
      recentScanAt: previous?.recentScanAt ?? null,
    };
    return { ok: false, trigger, error: message, ...state };
  }

  try {
    let catalogPromise: Promise<HaravanBrandCatalog> | null = null;
    const getCatalog = () => {
      if (!catalogPromise) catalogPromise = loadHaravanBrandCatalog(cfg);
      return catalogPromise;
    };

    const nowMs = startedAt.getTime();
    const previousSuccessMs = previous?.lastSuccessAt ? Date.parse(previous.lastSuccessAt) : 0;
    const incrementalSinceMs =
      Number.isFinite(previousSuccessMs) && previousSuccessMs > 0
        ? Math.min(nowMs, previousSuccessMs - INCREMENTAL_OVERLAP_MS)
        : nowMs - INITIAL_SAFETY_LOOKBACK_MS;

    // Lượt bù theo created_at: lần đầu quét 7 ngày, sau đó định kỳ 15 phút quét 24 giờ.
    // Giúp bắt lại đơn tạo mới dù chu kỳ cập nhật có bị gián đoạn hoặc nhiều đơn khác chen vào.
    const previousRecentScanMs = previous?.recentScanAt ? Date.parse(previous.recentScanAt) : 0;
    const hasRecentScan = Number.isFinite(previousRecentScanMs) && previousRecentScanMs > 0;
    const needRecentSafetyScan = !hasRecentScan || nowMs - previousRecentScanMs >= RECENT_SAFETY_INTERVAL_MS;
    const recentSinceMs =
      nowMs - (hasRecentScan ? RECENT_SAFETY_LOOKBACK_MS : INITIAL_SAFETY_LOOKBACK_MS);

    const scanPasses: Array<{ filterKey: HaravanOrdersFilterKey; sinceIso: string }> = [
      { filterKey: "updated_at_min", sinceIso: new Date(incrementalSinceMs).toISOString() },
    ];
    if (needRecentSafetyScan) {
      scanPasses.push({ filterKey: "created_at_min", sinceIso: new Date(recentSinceMs).toISOString() });
    }

    const seenOrderIds = new Set<string>();

    for (const scanPass of scanPasses) {
      for (let page = 1; page <= MAX_SCAN_PAGES; page++) {
        const pageOrders = await fetchHaravanOrdersPage(
          cfg,
          page,
          scanPass.filterKey,
          scanPass.sinceIso
        );
        if (pageOrders.length === 0) break;

        for (const hOrder of pageOrders) {
          const orderKey = String(hOrder.id ?? hOrder.order_number ?? "");
          if (orderKey) {
            if (seenOrderIds.has(orderKey)) continue;
            seenOrderIds.add(orderKey);
          }
          fetched++;

          let brandSource: HaravanBrandMatchSource | null = null;
          try {
            brandSource = await resolveBrandForAuto(hOrder, cfg, getCatalog);
          } catch (err) {
            failed++;
            if (errors.length < 5) {
              const msg = err instanceof Error ? err.message : String(err);
              errors.push(`#${String(hOrder.order_number || hOrder.id).replace(/^#/, "")}: ${msg}`);
            }
            continue;
          }
          if (!brandSource) {
            skipped++;
            continue;
          }
          matched++;

          const externalId = `haravan:${hOrder.id}`;
          const orderCode = orderCodeFromHaravan(hOrder);
          const existing = await prisma.order.findFirst({
            where: { OR: [{ externalId }, { orderCode }] },
            select: { id: true, isFake: true, updatedAt: true },
          });

          if (existing) {
            // Đơn người dùng đã chủ động đánh dấu "đơn ảo" → không tự cập nhật lại
            if (existing.isFake) {
              skipped++;
              continue;
            }
            const haravanUpdatedMs =
              parseTimestampMs(hOrder.updated_at) || parseTimestampMs(hOrder.created_at);
            // Chỉ cập nhật khi Haravan thực sự có thay đổi mới hơn bản trong DB
            if (haravanUpdatedMs > 0 && haravanUpdatedMs > existing.updatedAt.getTime() + 1000) {
              try {
                const res = await upsertOrderFromHaravan(hOrder, { skipBrandCheck: true });
                if (res.skipped) skipped++;
                else updated++;
              } catch (err) {
                failed++;
                if (errors.length < 5) {
                  const msg = err instanceof Error ? err.message : String(err);
                  errors.push(`${orderCode}: ${msg}`);
                }
              }
            } else {
              unchanged++;
            }
            continue;
          }

          // Đơn mới hoàn toàn → lưu DB và tự đẩy sang Google Sheet (trong upsertOrderFromHaravan)
          try {
            const res = await upsertOrderFromHaravan(hOrder, { skipBrandCheck: true });
            if (res.skipped) skipped++;
            else created++;
          } catch (err) {
            failed++;
            if (errors.length < 5) {
              const msg = err instanceof Error ? err.message : String(err);
              errors.push(`${orderCode}: ${msg}`);
            }
          }
        }

        if (pageOrders.length < HARAVAN_PAGE_LIMIT) break;
        if (page === MAX_SCAN_PAGES) {
          failed++;
          errors.push(`Dữ liệu Haravan vượt quá ${MAX_SCAN_PAGES * HARAVAN_PAGE_LIMIT} đơn trong một lượt quét bù`);
        }
      }
    }

    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt.getTime();
    const message = `Tự động kiểm tra ${fetched} đơn Haravan (cập nhật${needRecentSafetyScan ? " + quét bù" : ""}): nhận ${matched} đơn thương hiệu "${cfg.brandFilter}" (${created} đơn mới, ${updated} cập nhật, ${unchanged} không đổi${
      skipped ? `, ${skipped} bỏ qua` : ""
    }${failed ? `, ${failed} lỗi` : ""}).`;

    const state: HaravanAutoSyncState = {
      lastAttemptAt: startedAt.toISOString(),
      lastSuccessAt:
        failed === 0 ? finishedAt.toISOString() : previous?.lastSuccessAt ?? null,
      lastStatus: failed === 0 ? "SUCCESS" : "PARTIAL",
      lastMessage: message,
      fetched,
      matched,
      created,
      updated,
      unchanged,
      skipped,
      failed,
      durationMs,
      recentScanAt:
        failed === 0 && needRecentSafetyScan
          ? finishedAt.toISOString()
          : previous?.recentScanAt ?? null,
    };
    await writeHaravanAutoSyncState(state);

    // Chỉ ghi SyncLog khi có đơn mới/cập nhật hoặc lỗi để tránh rác log mỗi phút
    if (created > 0 || updated > 0 || failed > 0) {
      await prisma.syncLog
        .create({
          data: {
            direction: "FROM_HARAVAN",
            status: failed === 0 ? "SUCCESS" : "FAILED",
            orderCode: null,
            message: `${message}${errors.length ? ` Lỗi: ${errors.join(" | ")}` : ""}`.slice(0, 900),
          },
        })
        .catch(() => undefined);
    }

    return {
      ok: failed === 0,
      trigger,
      error: errors.length ? errors[0] : failed > 0 ? "Một số đơn Haravan xử lý lỗi" : undefined,
      ...state,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const finishedAt = new Date();
    const state: HaravanAutoSyncState = {
      lastAttemptAt: startedAt.toISOString(),
      lastSuccessAt: previous?.lastSuccessAt ?? null,
      lastStatus: "FAILED",
      lastMessage: message,
      fetched,
      matched,
      created,
      updated,
      unchanged,
      skipped,
      failed: failed + 1,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      recentScanAt: previous?.recentScanAt ?? null,
    };
    await writeHaravanAutoSyncState(state);

    // Tránh ghi lặp cùng một lỗi mỗi phút
    if (
      trigger === "manual" ||
      previous?.lastStatus !== "FAILED" ||
      previous?.lastMessage !== message
    ) {
      await prisma.syncLog
        .create({
          data: {
            direction: "FROM_HARAVAN",
            status: "FAILED",
            orderCode: null,
            message: `Lỗi tự động kéo đơn Haravan: ${message}`.slice(0, 900),
          },
        })
        .catch(() => undefined);
    }
    return { ok: false, trigger, error: message, ...state };
  }
}

interface HaravanAutoRuntimeState {
  pullPromise: Promise<HaravanAutoSyncResult> | null;
  autoTimer: ReturnType<typeof setInterval> | null;
  autoKick: ReturnType<typeof setTimeout> | null;
}

const runtimeGlobal = globalThis as unknown as {
  __bsHaravanAutoRuntime?: HaravanAutoRuntimeState;
};

function getRuntimeState(): HaravanAutoRuntimeState {
  if (!runtimeGlobal.__bsHaravanAutoRuntime) {
    runtimeGlobal.__bsHaravanAutoRuntime = {
      pullPromise: null,
      autoTimer: null,
      autoKick: null,
    };
  }
  return runtimeGlobal.__bsHaravanAutoRuntime;
}

export function runHaravanAutoSyncOnce(
  trigger: "auto" | "manual" = "manual"
): Promise<HaravanAutoSyncResult> {
  const runtime = getRuntimeState();
  if (runtime.pullPromise) return runtime.pullPromise;
  const promise = runHaravanAutoSync(trigger).finally(() => {
    if (runtime.pullPromise === promise) runtime.pullPromise = null;
  });
  runtime.pullPromise = promise;
  return promise;
}

export async function maybeRunHaravanAutoSync(): Promise<HaravanAutoSyncResult | null> {
  const runtime = getRuntimeState();
  if (runtime.pullPromise) return null;

  let cfg: HaravanAutoSyncConfig;
  let last: HaravanAutoSyncState | null;
  try {
    [cfg, last] = await Promise.all([getHaravanAutoSyncConfig(), getHaravanAutoSyncState()]);
  } catch {
    return null;
  }
  if (!cfg.autoSync) return null;

  const haravanCfg = await getHaravanConfig().catch(() => null);
  if (!haravanCfg?.accessToken) return null;

  if (runtime.pullPromise) return null;

  const lastAttemptMs = last?.lastAttemptAt ? Date.parse(last.lastAttemptAt) : 0;
  const intervalMs = cfg.pollIntervalSeconds * 1000;
  if (
    Number.isFinite(lastAttemptMs) &&
    lastAttemptMs > 0 &&
    Date.now() - lastAttemptMs < intervalMs
  ) {
    return null;
  }

  return runHaravanAutoSyncOnce("auto");
}

/** Bộ hẹn giờ chạy nền (gọi 1 lần từ src/instrumentation.ts). */
export function startHaravanAutoSyncTimer(): void {
  const runtime = getRuntimeState();
  if (runtime.autoTimer) return;

  const tick = () => {
    void maybeRunHaravanAutoSync().catch((err) => {
      console.error("[haravan-auto] Lỗi đồng bộ Haravan tự động:", err);
    });
  };

  runtime.autoKick = setTimeout(tick, 9000);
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
