import { NextRequest, NextResponse } from "next/server";

/**
 * Lớp bảo vệ nhanh ở biên (Edge):
 * - Chưa có cookie phiên đăng nhập → chuyển trang về /login, API trả 401 JSON.
 * - Việc xác thực phiên thật sự (DB, hạn dùng, thu hồi) luôn được kiểm tra lại
 *   ở server (page.tsx + requireApiUser() trong từng API route).
 * - Các route công khai: /login, /api/auth/*, /api/webhooks/* (Haravan gọi trực tiếp).
 */
const SESSION_COOKIE_NAME = "bs_session";

const PUBLIC_PAGE_PATHS = new Set(["/login"]);
const PUBLIC_API_PREFIXES = ["/api/auth/", "/api/webhooks/"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSessionCookie = Boolean(req.cookies.get(SESSION_COOKIE_NAME)?.value);

  // ===== API =====
  if (pathname.startsWith("/api/")) {
    if (PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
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
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|txt|woff2?)$).*)"],
};
