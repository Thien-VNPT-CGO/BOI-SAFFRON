import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, clearSessionCookie, revokeSessionByToken } from "@/lib/auth";
import { clearConfigGateCookie, deactivateConfigGate } from "@/lib/config-gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/logout
 * Thu hồi phiên đăng nhập hiện tại và xóa cookie.
 */
export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      await revokeSessionByToken(token);
    }
    // Đăng xuất cũng thu hồi phiên mở khóa cấu hình (nếu đang có)
    await deactivateConfigGate();
  } catch (error) {
    // Dù lỗi DB vẫn xóa cookie phía trình duyệt
    console.error("POST /api/auth/logout error:", error);
  }

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  // Đăng xuất cũng khóa lại 2 chức năng cấu hình (nếu đang mở khóa)
  clearConfigGateCookie(res);
  return res;
}
