import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { removeOrderFromGoogleSheet, syncOrderToGoogleSheet } from "@/lib/google-sheets";
import {
  canUserManageOrder,
  forbiddenResponse,
  requireApiUser,
  unauthorizedResponse,
} from "@/lib/auth";
import { getRequestBaseUrl } from "@/lib/app-url";
import { deleteLogoPdf } from "@/lib/logo-files";
import { notifyOrdersChanged } from "@/lib/order-events";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    const { id } = await context.params;
    const body = await req.json();

    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }
    if (!canUserManageOrder(auth.user, existing)) {
      return forbiddenResponse("Bạn chỉ có thể quản lý các đơn hàng do chính bạn tạo.");
    }

    const totalAmount =
      body.totalAmount !== undefined ? Math.max(0, Number(body.totalAmount) || 0) : existing.totalAmount;

    let depositAmount =
      body.depositAmount !== undefined
        ? Math.max(0, Number(body.depositAmount) || 0)
        : existing.depositAmount;

    const nextPaymentStatus = body.paymentStatus ?? existing.paymentStatus;
    if (body.paymentStatus === "PAID_FULL") {
      depositAmount = totalAmount;
    } else if (body.paymentStatus === "UNPAID" || body.paymentStatus === "COD") {
      if (body.depositAmount === undefined) depositAmount = 0;
    }

    const remainingAmount = Math.max(0, totalAmount - depositAmount);
    const nextCustomerType = body.customerType ?? existing.customerType;
    const nextSheetName = nextCustomerType === "CORPORATE" ? "Doanh_Nghiep" : "Khach_Le";
    const nextNotes =
      body.notes !== undefined ? String(body.notes ?? "").trim() || null : existing.notes;

    const changes: string[] = [];
    if (body.paymentStatus && body.paymentStatus !== existing.paymentStatus) {
      changes.push(`TT thanh toán: ${existing.paymentStatus} → ${body.paymentStatus}`);
    }
    if (body.orderStatus && body.orderStatus !== existing.orderStatus) {
      changes.push(`TT đơn hàng: ${existing.orderStatus} → ${body.orderStatus}`);
    }
    if (body.deliveryDate !== undefined) {
      changes.push(`Ngày giao hàng: ${body.deliveryDate || "Chưa chốt"}`);
    }
    if (nextNotes !== existing.notes) {
      changes.push(nextNotes ? "Cập nhật ghi chú đơn hàng" : "Xóa ghi chú đơn hàng");
    }

    const updated = await prisma.order.update({
      where: { id },
      data: {
        customerType: nextCustomerType,
        sheetName: nextSheetName,
        deliveryDate:
          body.deliveryDate !== undefined
            ? body.deliveryDate
              ? new Date(body.deliveryDate)
              : null
            : existing.deliveryDate,
        paymentDueDate:
          body.paymentDueDate !== undefined
            ? body.paymentDueDate
              ? new Date(body.paymentDueDate)
              : null
            : existing.paymentDueDate,
        deliveryNote: body.deliveryNote !== undefined ? body.deliveryNote : existing.deliveryNote,
        notes: nextNotes,
        paymentStatus: nextPaymentStatus,
        orderStatus: body.orderStatus ?? existing.orderStatus,
        totalAmount,
        depositAmount,
        remainingAmount,
        vatIssued: body.vatIssued !== undefined ? Boolean(body.vatIssued) : existing.vatIssued,
        syncStatus: "PENDING",
        logs: changes.length
          ? {
              create: {
                action: "UPDATED",
                detail: changes.join(" | "),
                actor: auth.user.username,
              },
            }
          : undefined,
      },
    });

    // Báo realtime ngay khi DB đã cập nhật (không chờ đồng bộ Google Sheet xong)
    // để bảng đơn và báo cáo doanh thu ở mọi trình duyệt cập nhật tức thì.
    notifyOrdersChanged("order-updated");

    // Tự động cập nhật dòng tương ứng trên Google Sheet nếu đã cấu hình.
    // Nếu đơn đổi phân loại Cá nhân ↔ Doanh nghiệp, hệ thống tự xóa dòng cũ ở tab kia.
    await syncOrderToGoogleSheet(updated.id, {
      previousCustomerType: existing.customerType,
      baseUrl: getRequestBaseUrl(req),
    });
    const freshOrder = await prisma.order.findUnique({ where: { id: updated.id } });
    notifyOrdersChanged("order-updated");

    return NextResponse.json({ order: freshOrder ?? updated });
  } catch (error) {
    console.error("PATCH /api/orders/[id] error:", error);
    return NextResponse.json({ error: "Không thể cập nhật đơn hàng" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    const { id } = await context.params;
    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }
    if (!canUserManageOrder(auth.user, existing)) {
      return forbiddenResponse("Bạn chỉ có thể quản lý các đơn hàng do chính bạn tạo.");
    }
    await prisma.order.delete({ where: { id } });
    notifyOrdersChanged("order-deleted");

    // Xóa file logo PDF đính kèm trên ổ đĩa (nếu có) — lỗi file không ảnh hưởng việc xóa đơn
    await deleteLogoPdf(existing.id).catch((err) => {
      console.error("DELETE order logo file error:", err);
    });

    // Xóa dòng tương ứng trên Google Sheet (nếu đã cấu hình) để Sheet không còn đơn đã xóa
    await removeOrderFromGoogleSheet(existing.orderCode, existing.customerType);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/orders/[id] error:", error);
    return NextResponse.json({ error: "Không thể xóa đơn hàng" }, { status: 500 });
  }
}
