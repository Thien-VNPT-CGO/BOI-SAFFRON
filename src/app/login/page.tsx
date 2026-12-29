import type { Metadata } from "next";
import { redirect } from "next/navigation";
import LoginForm from "@/components/LoginForm";
import { getCurrentUser, getLoginBootstrapInfo } from "@/lib/auth";
import { APP_NAME, BRAND_NAME } from "@/lib/brand";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Đăng nhập — ${APP_NAME}`,
  description: `Đăng nhập hệ thống quản lý đơn hàng Tết của ${BRAND_NAME}.`,
};

/** Chỉ chấp nhận đường dẫn nội bộ (bắt đầu bằng "/") để tránh open-redirect */
function sanitizeNextPath(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const s = String(value || "").trim();
  if (!s || !s.startsWith("/") || s.startsWith("//") || s.startsWith("/\\")) return null;
  if (/[\r\n]/.test(s)) return null;
  return s;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next);

  // Nếu đã có phiên hợp lệ → vào thẳng trang quản trị (hoặc quay lại link đang mở)
  const user = await getCurrentUser();
  if (user) redirect(user.mustChangePassword ? "/" : nextPath || "/");

  // Đảm bảo tài khoản mặc định "admin" luôn tồn tại; lấy mật khẩu tự sinh (nếu chưa đổi lần đầu)
  const info = await getLoginBootstrapInfo();

  return (
    <LoginForm
      defaultUsername={info.username}
      temporaryPassword={info.temporaryPassword}
      mustChangePassword={info.mustChangePassword}
      nextPath={nextPath}
    />
  );
}
