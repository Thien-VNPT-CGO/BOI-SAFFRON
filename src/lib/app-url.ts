import type { NextRequest } from "next/server";

/* ============================================================================
 *  URL CÔNG KHAI CỦA APP
 *  Dùng để tạo link tuyệt đối (VD: link file logo PDF) ghi vào Google Sheet.
 *  Ưu tiên: biến môi trường APP_PUBLIC_URL → host của request hiện tại →
 *  tên miền VPS mặc định.
 * ========================================================================== */

/** Tên miền công khai mặc định của Order Hub trên VPS */
export const DEFAULT_APP_BASE_URL = "https://boi-saffron.duckdns.org";

function normalizeBaseUrl(raw: string | undefined | null): string {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s) return "";
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

function configuredBaseUrl(): string {
  return normalizeBaseUrl(process.env.APP_PUBLIC_URL || process.env.NEXT_PUBLIC_APP_URL);
}

/** URL gốc công khai của app (dùng cho các luồng đồng bộ chạy nền, không có request) */
export function getAppBaseUrl(): string {
  return configuredBaseUrl() || DEFAULT_APP_BASE_URL;
}

/** URL gốc theo request hiện tại (xử lý đúng sau reverse proxy nginx) */
export function getRequestBaseUrl(req: NextRequest): string {
  const configured = configuredBaseUrl();
  if (configured) return configured;

  const firstValue = (value: string | null) => value?.split(",")[0]?.trim() || "";
  const host = firstValue(req.headers.get("x-forwarded-host")) || firstValue(req.headers.get("host"));
  const protoHeader = firstValue(req.headers.get("x-forwarded-proto")).toLowerCase();
  const proto =
    protoHeader === "https" || protoHeader === "http"
      ? protoHeader
      : req.nextUrl.protocol.replace(/:$/, "") || "http";

  if (host) {
    try {
      return new URL(`${proto}://${host}`).origin;
    } catch {
      // Host không hợp lệ — dùng tên miền mặc định bên dưới
    }
  }
  return getAppBaseUrl();
}
