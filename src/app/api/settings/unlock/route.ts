import { NextRequest, NextResponse } from "next/server";
import { requireApiUser, unauthorizedResponse } from "@/lib/auth";
import {
  activateConfigGate,
  clearConfigGateCookie,
  createConfigGateToken,
  deactivateConfigGate,
  isConfigGateUnlocked,
  setConfigGateCookie,
  verifyConfigGatePassword,
} from "@/lib/config-gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** GET /api/settings/unlock — kiểm tra phiên mở khóa cấu hình còn hiệu lực không */
export async function GET() {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    return NextResponse.json({ unlocked: await isConfigGateUnlocked() });
  } catch (error) {
    console.error("GET /api/settings/unlock error:", error);
    return NextResponse.json(
      { error: "Không thể kiểm tra trạng thái mở khóa" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/settings/unlock
 * Body: { password: string }
 * Mật khẩu đúng → cấp cookie HttpOnly "bs_config_gate" (30 phút) để gọi các API cấu hình.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    let body: { password?: unknown } = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Dữ liệu gửi lên không hợp lệ." }, { status: 400 });
    }

    const password = typeof body.password === "string" ? body.password : "";
    if (!password) {
      return NextResponse.json({ error: "Vui lòng nhập mật khẩu." }, { status: 400 });
    }

    if (!verifyConfigGatePassword(password)) {
      // Giảm tốc độ dò mật khẩu
      await sleep(350);
      return NextResponse.json(
        {
          error:
            "Mật khẩu bảo vệ cấu hình không đúng. Vui lòng thử lại (lưu ý: đây không phải mật khẩu đăng nhập app hay website).",
        },
        { status: 401 }
      );
    }

    const { token, maxAgeSeconds } = createConfigGateToken();
    // Ghi nhận phiên mở khóa mới nhất trên server (phiên cũ nếu có tự mất hiệu lực)
    await activateConfigGate(token);
    const res = NextResponse.json({
      ok: true,
      unlocked: true,
      expiresInSeconds: maxAgeSeconds,
    });
    setConfigGateCookie(res, token, maxAgeSeconds);
    return res;
  } catch (error) {
    console.error("POST /api/settings/unlock error:", error);
    return NextResponse.json({ error: "Không thể xác thực mật khẩu" }, { status: 500 });
  }
}

/** DELETE /api/settings/unlock — khóa lại ngay (xóa cookie mở khóa) */
export async function DELETE() {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    // Thu hồi ngay trên server để cookie cũ (nếu bị sao chép) cũng không dùng lại được
    await deactivateConfigGate();
    const res = NextResponse.json({ ok: true, unlocked: false });
    clearConfigGateCookie(res);
    return res;
  } catch (error) {
    console.error("DELETE /api/settings/unlock error:", error);
    return NextResponse.json({ error: "Không thể khóa lại cấu hình" }, { status: 500 });
  }
}
