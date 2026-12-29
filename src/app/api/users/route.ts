import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_ADMIN_USERNAME,
  isAdminUser,
  requireAdminApi,
} from "@/lib/auth";
import { generatePassword, hashPassword, validatePasswordStrength } from "@/lib/password";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

function serializeManagedUser(user: {
  id: string;
  username: string;
  displayName: string | null;
  role: string;
  canCreateOrders: boolean;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    canCreateOrders: isAdminUser(user) || user.canCreateOrders,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}

/**
 * GET /api/users (chỉ ADMIN)
 * Danh sách tài khoản nhân viên kèm quyền tạo đơn hàng và số đơn đã tạo.
 */
export async function GET() {
  try {
    const guard = await requireAdminApi();
    if (!guard.ok) return guard.response;

    const users = await prisma.user.findMany({
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        canCreateOrders: true,
        mustChangePassword: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });

    const ids = users.map((u) => u.id);
    const grouped = ids.length
      ? await prisma.order.groupBy({
          by: ["createdById"],
          where: { createdById: { in: ids } },
          _count: { _all: true },
        })
      : [];
    const orderCountByUser = new Map<string, number>();
    for (const row of grouped) {
      if (row.createdById) orderCountByUser.set(row.createdById, row._count._all);
    }

    return NextResponse.json({
      users: users.map((u) => ({
        ...serializeManagedUser(u),
        orderCount: orderCountByUser.get(u.id) ?? 0,
      })),
    });
  } catch (error) {
    console.error("GET /api/users error:", error);
    return NextResponse.json({ error: "Không thể tải danh sách tài khoản" }, { status: 500 });
  }
}

/**
 * POST /api/users (chỉ ADMIN)
 * Body: { username, displayName?, password?, canCreateOrders? }
 * Tạo tài khoản nhân viên (role STAFF). Nếu bỏ trống password, hệ thống tự sinh
 * mật khẩu tạm và trả về 1 lần trong response. Nhân viên bắt buộc đổi mật khẩu lần đầu.
 */
export async function POST(req: NextRequest) {
  try {
    const guard = await requireAdminApi();
    if (!guard.ok) return guard.response;

    let body: {
      username?: unknown;
      displayName?: unknown;
      password?: unknown;
      canCreateOrders?: unknown;
    };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Dữ liệu gửi lên không hợp lệ." }, { status: 400 });
    }

    const username = String(body.username ?? "").trim().toLowerCase();
    if (!USERNAME_PATTERN.test(username)) {
      return NextResponse.json(
        {
          error:
            "Tên đăng nhập phải dài 3–32 ký tự, bắt đầu bằng chữ thường hoặc số, chỉ gồm chữ thường, số, dấu chấm, gạch dưới hoặc gạch ngang.",
        },
        { status: 400 }
      );
    }
    if (username === DEFAULT_ADMIN_USERNAME) {
      return NextResponse.json(
        { error: "Tên đăng nhập này đã được dành riêng cho tài khoản quản trị." },
        { status: 409 }
      );
    }

    const displayNameRaw = String(body.displayName ?? "").trim();
    if (displayNameRaw.length > 80) {
      return NextResponse.json(
        { error: "Tên hiển thị tối đa 80 ký tự." },
        { status: 400 }
      );
    }
    const displayName = displayNameRaw || null;

    const rawPassword = typeof body.password === "string" ? body.password : "";
    const generatedPassword = !rawPassword;
    const initialPassword = generatedPassword ? generatePassword() : rawPassword;

    if (!generatedPassword) {
      const strengthError = validatePasswordStrength(initialPassword);
      if (strengthError) {
        return NextResponse.json({ error: strengthError.replace("Mật khẩu mới", "Mật khẩu") }, { status: 400 });
      }
      if (initialPassword.toLowerCase() === username) {
        return NextResponse.json(
          { error: "Mật khẩu không được trùng với tên đăng nhập." },
          { status: 400 }
        );
      }
    }

    try {
      const created = await prisma.user.create({
        data: {
          username,
          displayName,
          role: "STAFF",
          canCreateOrders: Boolean(body.canCreateOrders),
          passwordHash: hashPassword(initialPassword),
          mustChangePassword: true,
        },
        select: {
          id: true,
          username: true,
          displayName: true,
          role: true,
          canCreateOrders: true,
          mustChangePassword: true,
          lastLoginAt: true,
          createdAt: true,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          user: { ...serializeManagedUser(created), orderCount: 0 },
          initialPassword,
          generatedPassword,
        },
        { status: 201 }
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        return NextResponse.json(
          { error: "Tên đăng nhập đã tồn tại. Vui lòng chọn tên khác." },
          { status: 409 }
        );
      }
      throw error;
    }
  } catch (error) {
    console.error("POST /api/users error:", error);
    return NextResponse.json({ error: "Không thể tạo tài khoản nhân viên" }, { status: 500 });
  }
}
