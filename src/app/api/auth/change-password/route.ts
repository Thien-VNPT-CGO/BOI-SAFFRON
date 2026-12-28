import { NextRequest, NextResponse } from "next/server";
import { changeUserPassword, requireApiUser, unauthorizedResponse } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/change-password
 * Body: { currentPassword, newPassword }
 * Đổi mật khẩu tài khoản đang đăng nhập; thu hồi các phiên khác.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    let body: { currentPassword?: unknown; newPassword?: unknown };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
    }

    const result = await changeUserPassword({
      userId: auth.user.id,
      currentSessionId: auth.sessionId,
      currentPassword: typeof body.currentPassword === "string" ? body.currentPassword : "",
      newPassword: typeof body.newPassword === "string" ? body.newPassword : "",
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ ok: true, user: result.user });
  } catch (error) {
    console.error("POST /api/auth/change-password error:", error);
    return NextResponse.json({ error: "Không thể đổi mật khẩu lúc này. Vui lòng thử lại." }, { status: 500 });
  }
}
