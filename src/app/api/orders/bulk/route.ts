import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncOrderToGoogleSheet } from "@/lib/google-sheets";
import {
  canUserManageOrder,
  forbiddenResponse,
  requireApiUser,
  unauthorizedResponse,
} from "@/lib/auth";
import { getRequestBaseUrl } from "@/lib/app-url";
import { notifyOrdersChanged } from "@/lib/order-events";

/**
 * PATCH /api/orders/bulk
 * Body: { ids: string[], fake: boolean }
 * - fake = true:  chuyển các đơn đã chọn sang tab "Danh sách đơn ảo"
 *                 (ẩn khỏi các tab thường, xóa khỏi Google Sheet, không tính doanh thu).
 * - fake = false: khôi phục các đơn khỏi danh sách đơn ảo.
 */
export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    const body = await req.json().catch(() => ({}));
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
    const ids = Array.from(
      new Set(rawIds.map((value) => String(value || "").trim()).filter(Boolean))
    );
    if (ids.length === 0) {
      return NextResponse.json({ error: "Chưa chọn đơn hàng nào" }, { status: 400 });
    }
    if (typeof body.fake !== "boolean") {
      return NextResponse.json({ error: "Trạng thái đơn ảo không hợp lệ" }, { status: 400 });
    }
    const fake: boolean = body.fake;

    const existing = await prisma.order.findMany({ where: { id: { in: ids } } });
    const manageable = existing.filter((order) => canUserManageOrder(auth.user, order));
    if (manageable.length === 0) {
      return forbiddenResponse("Bạn chỉ có thể quản lý các đơn hàng do chính bạn tạo.");
    }

    const toChange = manageable.filter((order) => order.isFake !== fake);
    if (toChange.length === 0) {
      return NextResponse.json({ orders: manageable, updatedIds: [], skippedIds: [] });
    }

    const changedIds = toChange.map((order) => order.id);
    const now = new Date();
    const actorName = auth.user.displayName || auth.user.username;

    await prisma.$transaction([
      prisma.order.updateMany({
        where: { id: { in: changedIds } },
        data: fake
          ? {
              isFake: true,
              fakeMarkedAt: now,
              fakeMarkedById: auth.user.id,
              fakeMarkedByName: actorName,
              syncStatus: "PENDING",
            }
          : {
              isFake: false,
              fakeMarkedAt: null,
              fakeMarkedById: null,
              fakeMarkedByName: null,
              syncStatus: "PENDING",
            },
      }),
      prisma.orderLog.createMany({
        data: toChange.map((order) => ({
          orderId: order.id,
          action: fake ? "FAKE_MARKED" : "FAKE_UNMARKED",
          detail: fake
            ? "Chuyển vào danh sách đơn ảo (không tính doanh thu)"
            : "Khôi phục đơn khỏi danh sách đơn ảo",
          actor: auth.user.username,
        })),
      }),
    ]);

    notifyOrdersChanged(fake ? "orders-marked-fake" : "orders-unmarked-fake");

    // Ghi lại mỗi tab Google Sheet bị ảnh hưởng đúng 1 lần (đơn ảo bị loại khỏi Sheet).
    const baseUrl = getRequestBaseUrl(req);
    const kindOf = (customerType: string) =>
      customerType === "CORPORATE" ? "CORPORATE" : "RETAIL";
    const touchedKinds = Array.from(new Set(toChange.map((order) => kindOf(order.customerType))));
    const syncedKinds = new Set<string>();
    for (const kind of touchedKinds) {
      const representative = toChange.find((order) => kindOf(order.customerType) === kind);
      if (!representative) continue;
      try {
        const result = await syncOrderToGoogleSheet(representative.id, { baseUrl });
        if (result.synced) syncedKinds.add(kind);
      } catch (err) {
        console.error("Bulk sheet sync error:", err);
      }
    }

    // Các đơn vừa khôi phục đã được ghi lại lên Sheet cùng tab → đánh dấu đã đồng bộ
    if (!fake) {
      const restoredSyncedIds = toChange
        .filter((order) => syncedKinds.has(kindOf(order.customerType)))
        .map((order) => order.id);
      if (restoredSyncedIds.length > 0) {
        await prisma.order.updateMany({
          where: { id: { in: restoredSyncedIds }, isFake: false },
          data: { syncStatus: "SYNCED", lastSyncedAt: new Date() },
        });
      }
    }

    const fresh = await prisma.order.findMany({ where: { id: { in: changedIds } } });
    notifyOrdersChanged(fake ? "orders-marked-fake" : "orders-unmarked-fake");

    return NextResponse.json({
      orders: fresh,
      updatedIds: changedIds,
      skippedIds: ids.filter((id) => !changedIds.includes(id)),
    });
  } catch (error) {
    console.error("PATCH /api/orders/bulk error:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật danh sách đơn ảo" },
      { status: 500 }
    );
  }
}
