import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/* ============================================================================
 *  KHÓA MẬT KHẨU CHO 3 CHỨC NĂNG CẤU HÌNH
 *  - "Liên kết Website"
 *  - "Liên kết Haravan"
 *  - "Cài đặt Google Sheet"
 *
 *  Mật khẩu mặc định: Master@2027 (có thể đổi qua biến môi trường CONFIG_GATE_PASSWORD).
 *  Khi nhập đúng, server cấp cookie HttpOnly ngắn hạn (30 phút) đã ký HMAC và ghi nhận
 *  phiên mở khóa duy nhất trong AppSetting. Đóng modal / đăng xuất sẽ thu hồi ngay
 *  phiên mở khóa đó nên cookie cũ không thể dùng lại.
 *  Các API cấu hình kiểm tra cookie này, không chỉ dựa vào ẩn/hiện giao diện.
 * ========================================================================== */

export const CONFIG_GATE_COOKIE_NAME = "bs_config_gate";
export const CONFIG_GATE_TTL_SECONDS = 30 * 60;
export const DEFAULT_CONFIG_GATE_PASSWORD = "Master@2027";
export const CONFIG_GATE_LOCKED_CODE = "CONFIG_GATE_LOCKED";
export const CONFIG_GATE_LOCKED_MESSAGE =
  "Chức năng này được bảo vệ bằng mật khẩu. Vui lòng nhập mật khẩu để tiếp tục.";
/** Khóa AppSetting lưu hash phiên mở khóa đang hiệu lực (chỉ 1 phiên tại một thời điểm) */
export const CONFIG_GATE_SETTING_KEY = "CONFIG_GATE_ACTIVE_TOKEN_HASH";

export function getConfigGatePassword(): string {
  const fromEnv = process.env.CONFIG_GATE_PASSWORD;
  return fromEnv && fromEnv.trim().length > 0 ? fromEnv.trim() : DEFAULT_CONFIG_GATE_PASSWORD;
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function verifyConfigGatePassword(input: string): boolean {
  if (typeof input !== "string" || input.length === 0 || input.length > 256) return false;
  // Bỏ khoảng trắng/xuống dòng thừa ở đầu/cuối (thường gặp khi dán hoặc gõ nhầm trên điện thoại)
  const normalized = input.normalize("NFKC").trim();
  if (normalized.length === 0) return false;
  return timingSafeEqual(sha256(normalized), sha256(getConfigGatePassword()));
}

function signPayload(payload: string): string {
  const key = `bs-config-gate:${getConfigGatePassword()}`;
  return createHmac("sha256", key).update(payload).digest("hex");
}

/** Token dạng: <exp unix giây>.<nonce hex>.<chữ ký HMAC hex> */
export function createConfigGateToken(nowMs = Date.now()): {
  token: string;
  maxAgeSeconds: number;
} {
  const exp = Math.floor(nowMs / 1000) + CONFIG_GATE_TTL_SECONDS;
  const payload = `${exp}.${randomBytes(8).toString("hex")}`;
  return {
    token: `${payload}.${signPayload(payload)}`,
    maxAgeSeconds: CONFIG_GATE_TTL_SECONDS,
  };
}

/** Kiểm tra chữ ký HMAC + hạn dùng của token (hàm thuần, không đụng DB) */
export function verifyConfigGateToken(
  token: string | undefined | null,
  nowMs = Date.now()
): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  if (!/^\d+$/.test(expStr) || !/^[0-9a-f]{16}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) {
    return false;
  }
  if (Number(expStr) <= Math.floor(nowMs / 1000)) return false;
  const expected = signPayload(`${expStr}.${nonce}`);
  return timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expected, "utf8"));
}

/** Ghi nhận phiên mở khóa mới (thay thế phiên cũ nếu có) */
export async function activateConfigGate(token: string): Promise<void> {
  const tokenHash = sha256Hex(token);
  await prisma.appSetting.upsert({
    where: { key: CONFIG_GATE_SETTING_KEY },
    update: { value: tokenHash },
    create: { key: CONFIG_GATE_SETTING_KEY, value: tokenHash },
  });
}

/** Thu hồi phiên mở khóa ngay trên server */
export async function deactivateConfigGate(): Promise<void> {
  try {
    await prisma.appSetting.deleteMany({ where: { key: CONFIG_GATE_SETTING_KEY } });
  } catch (error) {
    console.error("[config-gate] Không thể thu hồi phiên mở khóa:", error);
  }
}

export async function isConfigGateUnlocked(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(CONFIG_GATE_COOKIE_NAME)?.value;
  if (!verifyConfigGateToken(token)) return false;
  if (!token) return false;

  try {
    const active = await prisma.appSetting.findUnique({
      where: { key: CONFIG_GATE_SETTING_KEY },
      select: { value: true },
    });
    if (!active?.value) return false;
    const actual = sha256Hex(token);
    return (
      active.value.length === actual.length &&
      timingSafeEqual(Buffer.from(active.value, "utf8"), Buffer.from(actual, "utf8"))
    );
  } catch (error) {
    console.error("[config-gate] Lỗi kiểm tra phiên mở khóa:", error);
    return false;
  }
}

export function setConfigGateCookie(res: NextResponse, token: string, maxAgeSeconds: number) {
  res.cookies.set({
    name: CONFIG_GATE_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function clearConfigGateCookie(res: NextResponse) {
  res.cookies.set({
    name: CONFIG_GATE_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function configGateLockedResponse(): NextResponse {
  return NextResponse.json(
    { error: CONFIG_GATE_LOCKED_MESSAGE, code: CONFIG_GATE_LOCKED_CODE },
    { status: 403 }
  );
}

/** Trả về response 403 nếu chưa nhập đúng mật khẩu cấu hình; trả về null nếu đã mở khóa. */
export async function requireConfigGateUnlocked(): Promise<NextResponse | null> {
  const unlocked = await isConfigGateUnlocked();
  return unlocked ? null : configGateLockedResponse();
}
