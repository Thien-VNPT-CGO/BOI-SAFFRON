import { NextRequest, NextResponse } from "next/server";
import {
  syncAllOrdersToGoogleSheet,
  syncOrderToGoogleSheet,
  testGoogleSheetsConnection,
} from "@/lib/google-sheets";
import {
  canUserManageOrder,
  forbiddenResponse,
  isAdminUser,
  requireApiUser,
  unauthorizedResponse,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireConfigGateUnlocked } from "@/lib/config-gate";
import { getRequestBaseUrl } from "@/lib/app-url";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    const body = await req.json();
    const action = body.action as string;

    // "sync_one" là nút đồng bộ nhanh 1 đơn ngay trên bảng đơn hàng (không thuộc cài đặt).
    // Các thao tác còn lại trong "Cài đặt Google Sheet" chỉ ADMIN và phải mở khóa cấu hình.
    if (action !== "sync_one") {
      if (!isAdminUser(auth.user)) {
        return forbiddenResponse("Chỉ quản trị viên mới có quyền đồng bộ hàng loạt Google Sheet.");
      }
      const locked = await requireConfigGateUnlocked();
      if (locked) return locked;
    }

    if (action === "test") {
      const result = await testGoogleSheetsConnection();
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    if (action === "sync_one" && body.orderId) {
      const orderId = String(body.orderId);
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true, createdById: true },
      });
      if (!order) {
        return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
      }
      if (!canUserManageOrder(auth.user, order)) {
        return forbiddenResponse("Bạn chỉ có thể đồng bộ các đơn hàng do chính bạn tạo.");
      }
      const result = await syncOrderToGoogleSheet(orderId, {
        baseUrl: getRequestBaseUrl(req),
      });
      return NextResponse.json(result, { status: result.synced ? 200 : 400 });
    }

    if (action === "sync_pending") {
      const result = await syncAllOrdersToGoogleSheet(true);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    if (action === "sync_all") {
      const result = await syncAllOrdersToGoogleSheet(false);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    return NextResponse.json({ error: "Hành động không hợp lệ" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/sync/sheets error:", error);
    return NextResponse.json({ error: "Lỗi khi đồng bộ Google Sheets" }, { status: 500 });
  }
}
