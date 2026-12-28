import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  applySessionCookie,
  createSession,
  toSafeUser,
  verifyCredentials,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Giới hạn số lần đăng nhập sai (lưu trong bộ nhớ tiến trình, đủ dùng cho 1 máy chủ) */
const MAX_FAILED_ATTEMPTS = 10;
const WINDOW_MS = 10 * 60 * 1000;

type AttemptInfo = { count: number; firstAt: number };
const globalForLogin = globalThis as unknown as {
  __bsLoginAttempts?: Map<string, AttemptInfo>;
};
const attempts = (globalForLogin.__bsLoginAttempts ??= new Map<string, AttemptInfo>());

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

function cleanupAttempts(now: number) {
  for (const [key, info] of attempts) {
    if (now - info.firstAt > WINDOW_MS) attempts.delete(key);
  }
}

/**
 * POST /api/auth/login
 * Body: { username, password }
 */
export async function POST(req: NextRequest) {
  try {
    let body: { username?: unknown; password?: unknown };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Dữ liệu đăng nhập không hợp lệ." }, { status: 400 });
    }

    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!username || !password) {
      return NextResponse.json(
        { error: "Vui lòng nhập tên đăng nhập và mật khẩu." },
        { status: 400 }
      );
    }

    const now = Date.now();
    cleanupAttempts(now);
    const ip = getClientIp(req);
    const attemptKey = `${ip}|${username.toLowerCase()}`;
    const info = attempts.get(attemptKey);

    if (info && info.count >= MAX_FAILED_ATTEMPTS && now - info.firstAt <= WINDOW_MS) {
      const waitMinutes = Math.max(1, Math.ceil((WINDOW_MS - (now - info.firstAt)) / 60000));
      return NextResponse.json(
        { error: `Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau khoảng ${waitMinutes} phút.` },
        { status: 429 }
      );
    }

    const user = await verifyCredentials(username, password);
    if (!user) {
      if (!info || now - info.firstAt > WINDOW_MS) {
        attempts.set(attemptKey, { count: 1, firstAt: now });
      } else {
        info.count += 1;
      }
      const remaining = Math.max(
        0,
        MAX_FAILED_ATTEMPTS - (attempts.get(attemptKey)?.count ?? 1)
      );
      return NextResponse.json(
        {
          error: "Tên đăng nhập hoặc mật khẩu không đúng.",
          ...(remaining <= 3 ? { remainingAttempts: remaining } : {}),
        },
        { status: 401 }
      );
    }

    attempts.delete(attemptKey);

    const { token, expiresAt } = await createSession(user.id, {
      ipAddress: ip,
      userAgent: req.headers.get("user-agent"),
    });

    const fresh = (await prisma.user.findUnique({ where: { id: user.id } })) ?? user;
    const safeUser = toSafeUser(fresh);

    const res = NextResponse.json({
      ok: true,
      user: safeUser,
      mustChangePassword: safeUser.mustChangePassword,
    });
    applySessionCookie(res, token, expiresAt);
    return res;
  } catch (error) {
    console.error("POST /api/auth/login error:", error);
    return NextResponse.json({ error: "Không thể đăng nhập lúc này. Vui lòng thử lại." }, { status: 500 });
  }
}
