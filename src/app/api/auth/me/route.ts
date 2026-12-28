import { NextResponse } from "next/server";
import { getAuthContext, unauthorizedResponse } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/auth/me
 * Trả về thông tin tài khoản đang đăng nhập.
 */
export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return unauthorizedResponse();
  return NextResponse.json({ user: auth.user });
}
