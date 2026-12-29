import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isAdminUser,
  requireAdminApi,
  revokeUserSessions,
} from "@/lib/auth";
import { generatePassword, hashPassword } from "@/lib/password";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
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
 * PATCH /api/users/[id] (chỉ ADMIN)
 * - { canCreateOrders: boolean }: cấp / thu hồi quyền tạo đơn hàng của nhân viên.
 * - { displayName: string }: đổi tên hiển thị.
 * - { action: "reset_password" }: cấp lại mật khẩu tạm tự sinh, thu hồi mọi phiên cũ.
 */
export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const guard = await requireAdminApi();
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      return NextResponse.json({ error: "Không tìm thấy tài khoản" }, { status: 404 });
    }
    if (isAdminUser(target)) {
      return NextResponse.json(
        { error: "Không thể thay đổi quyền hoặc đặt lại mật khẩu của tài khoản quản trị." },
        { status: 403 }
      );
    }

    let body: { action?: unknown; canCreateOrders?: unknown; displayName?: unknown };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Dữ liệu gửi lên không hợp lệ." }, { status: 400 });
    }

    if (body.action === "reset_password") {
      const initialPassword = generatePassword();
      const updated = await prisma.user.update({
        where: { id: target.id },
        data: {
          passwordHash: hashPassword(initialPassword),
          mustChangePassword: true,
          passwordUpdatedAt: null,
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
      await revokeUserSessions(target.id);
      return NextResponse.json({
        ok: true,
        user: serializeManagedUser(updated),
        initialPassword,
        generatedPassword: true,
      });
    }

    const data: { canCreateOrders?: boolean; displayName?: string | null } = {};
    if (typeof body.canCreateOrders === "boolean") {
      data.canCreateOrders = body.canCreateOrders;
    }
    if (body.displayName !== undefined) {
      const displayName = String(body.displayName ?? "").trim();
      if (displayName.length > 80) {
        return NextResponse.json(
          { error: "Tên hiển thị tối đa 80 ký tự." },
          { status: 400 }
        );
      }
      data.displayName = displayName || null;
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "Không có thay đổi hợp lệ." }, { status: 400 });
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data,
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

    return NextResponse.json({ ok: true, user: serializeManagedUser(updated) });
  } catch (error) {
    console.error("PATCH /api/users/[id] error:", error);
    return NextResponse.json({ error: "Không thể cập nhật tài khoản nhân viên" }, { status: 500 });
  }
}
