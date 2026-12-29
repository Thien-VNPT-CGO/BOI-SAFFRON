import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  generatePassword,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  validatePasswordStrength,
  verifyPassword,
} from "@/lib/password";

/* ============================================================================
 *  HỆ THỐNG ĐĂNG NHẬP — TÀI KHOẢN MẶC ĐỊNH "admin" + MẬT KHẨU TỰ SINH
 *  - Mật khẩu băm bằng scrypt (salt ngẫu nhiên), không lưu plaintext.
 *  - Phiên đăng nhập lưu DB (Session), trình duyệt giữ cookie HttpOnly.
 * ========================================================================== */

export const SESSION_COOKIE_NAME = "bs_session";
export const SESSION_TTL_DAYS = 7;
export const SESSION_TTL_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;

export const DEFAULT_ADMIN_USERNAME = "admin";
export const DEFAULT_ADMIN_DISPLAY_NAME = "Quản trị viên";
/** Khóa AppSetting lưu mật khẩu tạm tự sinh (chỉ tồn tại đến khi admin đổi mật khẩu lần đầu) */
export const ADMIN_TEMP_PASSWORD_KEY = "ADMIN_TEMP_PASSWORD";

export interface SafeUser {
  id: string;
  username: string;
  displayName: string | null;
  role: string;
  /** Quyền tạo đơn hàng hiệu lực (ADMIN luôn có quyền) */
  canCreateOrders: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  passwordUpdatedAt: string | null;
}

export interface AuthContext {
  user: SafeUser;
  sessionId: string;
  tokenHash: string;
}

export function toSafeUser(user: {
  id: string;
  username: string;
  displayName: string | null;
  role: string;
  canCreateOrders?: boolean;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  passwordUpdatedAt: Date | null;
}): SafeUser {
  const isAdmin = isAdminUser(user);
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    canCreateOrders: isAdmin || Boolean(user.canCreateOrders),
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    passwordUpdatedAt: user.passwordUpdatedAt ? user.passwordUpdatedAt.toISOString() : null,
  };
}

/** Tài khoản quản trị (ADMIN) được xem/quản lý toàn bộ đơn hàng và tài khoản nhân viên. */
export function isAdminUser(user: { role?: string | null }): boolean {
  return String(user.role || "").toUpperCase() === "ADMIN";
}

/** Quyền tạo đơn hàng: ADMIN luôn được phép; nhân viên cần được admin cấp quyền. */
export function canUserCreateOrders(user: { role?: string | null; canCreateOrders?: boolean | null }): boolean {
  return isAdminUser(user) || Boolean(user.canCreateOrders);
}

/** Chỉ ADMIN hoặc chính người tạo đơn mới được xem/sửa/xóa đơn hàng đó. */
export function canUserManageOrder(
  user: { id: string; role?: string | null },
  order: { createdById?: string | null }
): boolean {
  if (isAdminUser(user)) return true;
  return Boolean(order.createdById && order.createdById === user.id);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

/**
 * Đảm bảo luôn có tài khoản mặc định "admin".
 * Nếu chưa có → tự sinh mật khẩu mạnh, băm lưu DB, bật cờ bắt đổi mật khẩu,
 * đồng thời lưu mật khẩu tạm vào AppSetting để hiển thị 1 lần trên trang đăng nhập.
 */
export async function ensureDefaultAdmin(): Promise<{
  created: boolean;
  username: string;
  generatedPassword?: string;
}> {
  const existing = await prisma.user.findUnique({
    where: { username: DEFAULT_ADMIN_USERNAME },
  });
  if (existing) {
    return { created: false, username: existing.username };
  }

  const generatedPassword = generatePassword();
  const passwordHash = hashPassword(generatedPassword);

  try {
    await prisma.user.create({
      data: {
        username: DEFAULT_ADMIN_USERNAME,
        displayName: DEFAULT_ADMIN_DISPLAY_NAME,
        role: "ADMIN",
        canCreateOrders: true,
        passwordHash,
        mustChangePassword: true,
      },
    });
    await prisma.appSetting.upsert({
      where: { key: ADMIN_TEMP_PASSWORD_KEY },
      update: { value: generatedPassword },
      create: { key: ADMIN_TEMP_PASSWORD_KEY, value: generatedPassword },
    });
    console.log(
      `[auth] Đã khởi tạo tài khoản mặc định "${DEFAULT_ADMIN_USERNAME}" với mật khẩu tự sinh. ` +
        "Mật khẩu tạm hiển thị trên trang /login cho đến khi bạn đổi mật khẩu lần đầu."
    );
    return { created: true, username: DEFAULT_ADMIN_USERNAME, generatedPassword };
  } catch (error) {
    // Hai request đồng thời cùng khởi tạo → request còn lại đọc tài khoản đã có
    if (isUniqueViolation(error)) {
      return { created: false, username: DEFAULT_ADMIN_USERNAME };
    }
    throw error;
  }
}

/**
 * Thông tin hiển thị trên trang đăng nhập:
 * - Tài khoản mặc định (nếu chưa có sẽ tự khởi tạo)
 * - Mật khẩu tự sinh (chỉ trả về khi admin CHƯA đổi mật khẩu lần đầu)
 */
export async function getLoginBootstrapInfo(): Promise<{
  username: string;
  temporaryPassword: string | null;
  mustChangePassword: boolean;
}> {
  const ensured = await ensureDefaultAdmin();
  const user = await prisma.user.findUnique({
    where: { username: DEFAULT_ADMIN_USERNAME },
  });

  if (!user || !user.mustChangePassword) {
    return { username: DEFAULT_ADMIN_USERNAME, temporaryPassword: null, mustChangePassword: false };
  }

  if (ensured.generatedPassword) {
    return {
      username: user.username,
      temporaryPassword: ensured.generatedPassword,
      mustChangePassword: true,
    };
  }

  const hint = await prisma.appSetting.findUnique({
    where: { key: ADMIN_TEMP_PASSWORD_KEY },
  });
  return {
    username: user.username,
    temporaryPassword: hint?.value ?? null,
    mustChangePassword: true,
  };
}

/** Tạo phiên đăng nhập mới trong DB, trả về token gốc để đặt vào cookie */
export async function createSession(
  userId: string,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await prisma.session.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
      ipAddress: meta?.ipAddress ? meta.ipAddress.slice(0, 200) : null,
      userAgent: meta?.userAgent ? meta.userAgent.slice(0, 500) : null,
    },
  });
  await prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: new Date() },
  });

  // Dọn phiên đã hết hạn (không chặn đăng nhập nếu lỗi)
  prisma.session
    .deleteMany({ where: { expiresAt: { lt: new Date() } } })
    .catch(() => undefined);

  return { token, expiresAt };
}

/** Lấy phiên đăng nhập hiện tại từ cookie (kiểm tra DB, hạn dùng, trạng thái thu hồi) */
export async function getAuthContext(): Promise<AuthContext | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;

    const tokenHash = hashSessionToken(token);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (!session) return null;
    if (session.revokedAt) return null;
    if (session.expiresAt.getTime() <= Date.now()) return null;

    return {
      user: toSafeUser(session.user),
      sessionId: session.id,
      tokenHash,
    };
  } catch (error) {
    console.error("[auth] Lỗi đọc phiên đăng nhập:", error);
    return null;
  }
}

export async function getCurrentUser(): Promise<SafeUser | null> {
  const ctx = await getAuthContext();
  return ctx?.user ?? null;
}

/** Trả về ctx nếu đã đăng nhập, ngược lại trả về null (dùng cho API route) */
export async function requireApiUser(): Promise<AuthContext | null> {
  return getAuthContext();
}

export function unauthorizedResponse(): NextResponse {
  return NextResponse.json(
    { error: "Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." },
    { status: 401 }
  );
}

export function forbiddenResponse(
  message = "Bạn không có quyền thực hiện thao tác này."
): NextResponse {
  return NextResponse.json({ error: message }, { status: 403 });
}

/** Dùng cho API chỉ dành riêng cho ADMIN (VD: quản lý tài khoản nhân viên). */
export async function requireAdminApi(): Promise<
  { ok: true; auth: AuthContext } | { ok: false; response: NextResponse }
> {
  const auth = await requireApiUser();
  if (!auth) return { ok: false, response: unauthorizedResponse() };
  if (!isAdminUser(auth.user)) {
    return {
      ok: false,
      response: forbiddenResponse("Chỉ quản trị viên mới có quyền thực hiện chức năng này."),
    };
  }
  return { ok: true, auth };
}

/** Thu hồi 1 phiên theo token gốc (dùng khi đăng xuất) */
export async function revokeSessionByToken(token: string): Promise<void> {
  try {
    const tokenHash = hashSessionToken(token);
    await prisma.session.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  } catch (error) {
    console.error("[auth] Lỗi thu hồi phiên:", error);
  }
}

/** Thu hồi tất cả phiên của người dùng (trừ phiên hiện tại nếu có) */
export async function revokeUserSessions(
  userId: string,
  exceptSessionId?: string
): Promise<void> {
  await prisma.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date() },
  });
}

/** Xác thực thông tin đăng nhập. Trả về user (kèm passwordHash nội bộ) hoặc null */
export async function verifyCredentials(username: string, password: string) {
  const normalized = username.trim().toLowerCase();
  if (!normalized || !password) return null;

  // Đảm bảo tài khoản admin mặc định luôn tồn tại trước khi kiểm tra
  if (normalized === DEFAULT_ADMIN_USERNAME) {
    await ensureDefaultAdmin();
  }

  const user = await prisma.user.findUnique({ where: { username: normalized } });
  if (!user) return null;
  if (!verifyPassword(password, user.passwordHash)) return null;
  return user;
}

/** Đổi mật khẩu cho user đang đăng nhập; trả về lỗi tiếng Việt nếu không hợp lệ */
export async function changeUserPassword(params: {
  userId: string;
  currentSessionId: string;
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: true; user: SafeUser } | { ok: false; status: number; error: string }> {
  const { userId, currentSessionId, currentPassword, newPassword } = params;

  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return { ok: false, status: 400, error: "Dữ liệu không hợp lệ." };
  }
  if (!currentPassword) {
    return { ok: false, status: 400, error: "Vui lòng nhập mật khẩu hiện tại." };
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    return { ok: false, status: 404, error: "Không tìm thấy tài khoản." };
  }
  if (!verifyPassword(currentPassword, user.passwordHash)) {
    return { ok: false, status: 400, error: "Mật khẩu hiện tại không đúng." };
  }

  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) {
    return { ok: false, status: 400, error: strengthError };
  }
  if (newPassword === currentPassword) {
    return {
      ok: false,
      status: 400,
      error: "Mật khẩu mới phải khác mật khẩu hiện tại.",
    };
  }
  if (newPassword.toLowerCase() === user.username.toLowerCase()) {
    return { ok: false, status: 400, error: "Mật khẩu mới không được trùng với tên đăng nhập." };
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: hashPassword(newPassword),
      mustChangePassword: false,
      passwordUpdatedAt: new Date(),
    },
  });

  // Mật khẩu tự sinh ban đầu không còn giá trị → xóa khỏi AppSetting
  await prisma.appSetting.deleteMany({ where: { key: ADMIN_TEMP_PASSWORD_KEY } });

  // Thu hồi mọi phiên khác (thiết bị khác) nhưng giữ phiên hiện tại
  await revokeUserSessions(user.id, currentSessionId);

  return { ok: true, user: toSafeUser(updated) };
}

/* ------------------------- Tiện ích cookie cho API ------------------------- */

export function applySessionCookie(res: NextResponse, token: string, expiresAt: Date) {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}
