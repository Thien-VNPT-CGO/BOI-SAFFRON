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

export default async function LoginPage() {
  // Nếu đã có phiên hợp lệ → vào thẳng trang quản trị
  const user = await getCurrentUser();
  if (user) redirect("/");

  // Đảm bảo tài khoản mặc định "admin" luôn tồn tại; lấy mật khẩu tự sinh (nếu chưa đổi lần đầu)
  const info = await getLoginBootstrapInfo();

  return (
    <LoginForm
      defaultUsername={info.username}
      temporaryPassword={info.temporaryPassword}
      mustChangePassword={info.mustChangePassword}
    />
  );
}
