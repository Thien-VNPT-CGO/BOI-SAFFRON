import { NextRequest, NextResponse } from "next/server";

/**
 * Lớp bảo vệ nhanh ở biên (Edge):
 * - Chưa có cookie phiên đăng nhập → chuyển trang về /login, API trả 401 JSON.
 * - Việc xác thực phiên thật sự (DB, hạn dùng, thu hồi) luôn được kiểm tra lại
 *   ở server (page.tsx + requireApiUser() trong từng API route).
 * - Các route công khai: /login, /api/auth/*, /api/webhooks/* (Haravan gọi trực tiếp).
 * - Riêng GET /api/orders/[id]/logo được đi qua để route tự xử lý: nếu người dùng
 *   bấm link file logo PDF từ Google Sheet khi chưa đăng nhập, trình duyệt sẽ được
 *   chuyển về /login?next=... thay vì nhận JSON 401.
 */
const SESSION_COOKIE_NAME = "bs_session";

const PUBLIC_PAGE_PATHS = new Set(["/login"]);
const PUBLIC_API_PREFIXES = ["/api/auth/", "/api/webhooks/"];
const ORDER_LOGO_PATH = /^\/api\/orders\/[^/]+\/logo\/?$/;

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSessionCookie = Boolean(req.cookies.get(SESSION_COOKIE_NAME)?.value);

  // ===== API =====
  if (pathname.startsWith("/api/")) {
    if (PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
      return NextResponse.next();
    }
    if (req.method === "GET" && ORDER_LOGO_PATH.test(pathname)) {
      return NextResponse.next();
    }
    if (!hasSessionCookie) {
      return NextResponse.json(
        { error: "Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." },
        { status: 401 }
      );
    }
    return NextResponse.next();
  }

  // ===== Trang =====
  if (PUBLIC_PAGE_PATHS.has(pathname)) {
    // Không redirect ở đây (cookie có thể đã hết hạn/thu hồi) — trang /login tự kiểm tra phiên thật
    return NextResponse.next();
  }

  if (!hasSessionCookie) {
    return NextResponse.redirect(buildLoginRedirectUrl(req));
  }

  return NextResponse.next();
}

/**
 * Tạo URL /login theo đúng tên miền người dùng đang truy cập.
 * Khi chạy sau reverse proxy (nginx trên VPS), `req.nextUrl` của Next.js có thể
 * mang host nội bộ `localhost:3100`; đọc Host / X-Forwarded-* để tránh chuyển
 * người dùng về `https://localhost:3100/login`.
 */
function buildLoginRedirectUrl(req: NextRequest): URL {
  const firstValue = (value: string | null) => value?.split(",")[0]?.trim() || "";
  const forwardedHost = firstValue(req.headers.get("x-forwarded-host"));
  const host = forwardedHost || firstValue(req.headers.get("host"));
  const forwardedProto = firstValue(req.headers.get("x-forwarded-proto")).toLowerCase();
  const proto =
    forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : req.nextUrl.protocol.replace(/:$/, "") || "http";

  if (host) {
    try {
      return new URL("/login", `${proto}://${host}`);
    } catch {
      // Host không hợp lệ — dùng URL nội bộ của request bên dưới.
    }
  }

  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  return loginUrl;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|txt|woff2?)$).*)"],
};
