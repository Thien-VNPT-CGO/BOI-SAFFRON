/**
 * Script CLI: đặt lại mật khẩu tài khoản "admin" về mật khẩu tự sinh mới.
 * Dùng khi quên mật khẩu đăng nhập.
 *
 *   npm run auth:reset-admin
 *
 * Sau khi chạy:
 * - Mọi phiên đăng nhập cũ bị thu hồi.
 * - Mật khẩu mới hiển thị ngay trên terminal + trên trang /login cho đến khi đổi lần đầu.
 */
import { PrismaClient } from "@prisma/client";
import { generatePassword, hashPassword } from "../src/lib/password";

const prisma = new PrismaClient();
const ADMIN_TEMP_PASSWORD_KEY = "ADMIN_TEMP_PASSWORD";
const DEFAULT_ADMIN_USERNAME = "admin";

async function main() {
  const newPassword = generatePassword();
  const passwordHash = hashPassword(newPassword);

  const existing = await prisma.user.findUnique({
    where: { username: DEFAULT_ADMIN_USERNAME },
  });

  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        passwordHash,
        mustChangePassword: true,
        passwordUpdatedAt: null,
        displayName: existing.displayName || "Quản trị viên",
        role: "ADMIN",
        canCreateOrders: true,
      },
    });
    await prisma.session.updateMany({
      where: { userId: existing.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  } else {
    await prisma.user.create({
      data: {
        username: DEFAULT_ADMIN_USERNAME,
        displayName: "Quản trị viên",
        role: "ADMIN",
        canCreateOrders: true,
        passwordHash,
        mustChangePassword: true,
      },
    });
  }

  await prisma.appSetting.upsert({
    where: { key: ADMIN_TEMP_PASSWORD_KEY },
    update: { value: newPassword },
    create: { key: ADMIN_TEMP_PASSWORD_KEY, value: newPassword },
  });

  console.log("========================================================");
  console.log("  ĐÃ ĐẶT LẠI MẬT KHẨU TÀI KHOẢN ADMIN");
  console.log("  Tên đăng nhập : admin");
  console.log(`  Mật khẩu mới  : ${newPassword}`);
  console.log("  (Mật khẩu cũng hiển thị trên trang /login cho đến khi đổi)");
  console.log("========================================================");
}

main()
  .catch((e) => {
    console.error("Lỗi đặt lại mật khẩu admin:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
