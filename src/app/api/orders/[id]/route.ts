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

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    const { id } = await context.params;
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        logs: {
          orderBy: { createdAt: "desc" },
          take: 30,
        },
      },
    });
    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }
    if (!canUserManageOrder(auth.user, order)) {
      return forbiddenResponse("Bạn chỉ có thể xem các đơn hàng do chính bạn tạo.");
    }
    return NextResponse.json({ order, logs: order.logs });
  } catch (error) {
    console.error("GET /api/orders/[id] error:", error);
    return NextResponse.json({ error: "Không thể tải chi tiết đơn hàng" }, { status: 500 });
  }
}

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

    // Xác nhận kiểm tra / hoàn tác kiểm tra là thao tác chỉ đổi trạng thái kiểm tra
    // (không thay đổi dữ liệu đơn hàng trên Google Sheet).
    const onlyCheckToggle = Object.keys(body).every((key) => key === "checked");
    if (
      onlyCheckToggle &&
      body.checked !== undefined &&
      Boolean(existing.checkedAt) === Boolean(body.checked)
    ) {
      return NextResponse.json({ order: existing });
    }

    // Đánh dấu / bỏ đánh dấu đơn ảo: đơn ảo bị ẩn khỏi các tab thường,
    // bị xóa khỏi Google Sheet và không tính vào doanh thu trên hệ thống.
    const onlyFakeToggle = Object.keys(body).every((key) => key === "fake");
    if (onlyFakeToggle && body.fake !== undefined && Boolean(existing.isFake) === Boolean(body.fake)) {
      return NextResponse.json({ order: existing });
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

    // Thông tin xuất hóa đơn: trạng thái xuất, số hóa đơn, ngày xuất, email nhận hóa đơn.
    const nextVatIssued =
      body.vatIssued !== undefined ? Boolean(body.vatIssued) : existing.vatIssued;
    const nextInvoiceNumber =
      body.invoiceNumber !== undefined
        ? String(body.invoiceNumber ?? "").trim() || null
        : existing.invoiceNumber;
    let nextInvoiceIssuedAt = existing.invoiceIssuedAt;
    if (body.invoiceIssuedAt !== undefined) {
      if (body.invoiceIssuedAt) {
        const parsedDate = new Date(body.invoiceIssuedAt);
        nextInvoiceIssuedAt = isNaN(parsedDate.getTime()) ? existing.invoiceIssuedAt : parsedDate;
      } else {
        nextInvoiceIssuedAt = null;
      }
    }
    if (nextVatIssued && !nextInvoiceIssuedAt) nextInvoiceIssuedAt = new Date();
    if (!nextVatIssued) nextInvoiceIssuedAt = null;
    const nextCustomerEmail =
      body.customerEmail !== undefined
        ? String(body.customerEmail ?? "").trim() || null
        : existing.customerEmail;

    // Thông tin bên mua trên hóa đơn (nhập tay đè lên dữ liệu tự động từ Haravan/Website)
    const parseInvoiceOverride = (value: unknown, fallback: string | null): string | null => {
      if (value === undefined) return fallback;
      if (value === null) return null;
      return String(value).trim() || null;
    };
    const nextInvoiceBuyerType =
      body.invoiceBuyerType !== undefined
        ? body.invoiceBuyerType === "CORPORATE" || body.invoiceBuyerType === "RETAIL"
          ? body.invoiceBuyerType
          : null
        : existing.invoiceBuyerType;
    const nextInvoiceBuyerName = parseInvoiceOverride(
      body.invoiceBuyerName,
      existing.invoiceBuyerName
    );
    const nextInvoiceTaxCode = parseInvoiceOverride(body.invoiceTaxCode, existing.invoiceTaxCode);
    const nextInvoicePhone = parseInvoiceOverride(body.invoicePhone, existing.invoicePhone);
    const nextInvoiceAddress = parseInvoiceOverride(
      body.invoiceAddress,
      existing.invoiceAddress
    );
    const nextInvoiceEmail = parseInvoiceOverride(body.invoiceEmail, existing.invoiceEmail);
    const nextInvoiceContractNumber = parseInvoiceOverride(
      body.invoiceContractNumber,
      existing.invoiceContractNumber
    );
    // Thông tin xuất hóa đơn nhân viên tự nhập tay (text tự do) — có cột trên Google Sheet
    const nextInvoiceInfo =
      body.invoiceInfo !== undefined
        ? String(body.invoiceInfo ?? "").trim().slice(0, 1000) || null
        : existing.invoiceInfo;

    const invoiceLocalOnlyKeys = [
      "invoiceNumber",
      "invoiceIssuedAt",
      "customerEmail",
      "invoiceBuyerType",
      "invoiceBuyerName",
      "invoiceTaxCode",
      "invoicePhone",
      "invoiceAddress",
      "invoiceEmail",
      "invoiceContractNumber",
    ];
    const invoiceKeys = ["vatIssued", "invoiceInfo", ...invoiceLocalOnlyKeys];
    const onlyInvoiceMetaUpdate =
      Object.keys(body).length > 0 &&
      Object.keys(body).every((key) => invoiceLocalOnlyKeys.includes(key));
    const onlyInvoiceUpdate =
      Object.keys(body).length > 0 &&
      Object.keys(body).every((key) => invoiceKeys.includes(key));

    const changes: string[] = [];
    if (nextVatIssued !== existing.vatIssued) {
      changes.push(
        `Trạng thái xuất hóa đơn: ${existing.vatIssued ? "Đã xuất" : "Chưa xuất"} → ${
          nextVatIssued ? "Đã xuất" : "Chưa xuất"
        }`
      );
    }
    if (nextInvoiceNumber !== existing.invoiceNumber) {
      changes.push(
        nextInvoiceNumber ? `Số hóa đơn: ${nextInvoiceNumber}` : "Xóa số hóa đơn"
      );
    }
    if (
      (nextInvoiceIssuedAt ? nextInvoiceIssuedAt.getTime() : null) !==
      (existing.invoiceIssuedAt ? existing.invoiceIssuedAt.getTime() : null)
    ) {
      changes.push(
        nextInvoiceIssuedAt
          ? `Ngày xuất hóa đơn: ${nextInvoiceIssuedAt.toISOString().slice(0, 10)}`
          : "Xóa ngày xuất hóa đơn"
      );
    }
    if (nextCustomerEmail !== existing.customerEmail) {
      changes.push(
        nextCustomerEmail
          ? `Email nhận hóa đơn: ${nextCustomerEmail}`
          : "Xóa email nhận hóa đơn"
      );
    }
    const logInvoiceField = (
      label: string,
      prev: string | null,
      next: string | null,
      format?: (v: string) => string
    ) => {
      if (prev === next) return;
      const fmt = format ?? ((v: string) => v);
      if (next) changes.push(`${label}: ${fmt(next)}`);
      else changes.push(`Khôi phục tự động ${label.toLowerCase()}`);
    };
    logInvoiceField("Loại hóa đơn", existing.invoiceBuyerType, nextInvoiceBuyerType, (v) =>
      v === "CORPORATE" ? "Doanh nghiệp" : "Khách lẻ"
    );
    logInvoiceField("Tên người mua/đơn vị trên hóa đơn", existing.invoiceBuyerName, nextInvoiceBuyerName);
    logInvoiceField("Mã số thuế trên hóa đơn", existing.invoiceTaxCode, nextInvoiceTaxCode);
    logInvoiceField("Số hợp đồng trên hóa đơn", existing.invoiceContractNumber, nextInvoiceContractNumber);
    logInvoiceField("Điện thoại trên hóa đơn", existing.invoicePhone, nextInvoicePhone);
    logInvoiceField("Email nhận hóa đơn (nhập tay)", existing.invoiceEmail, nextInvoiceEmail);
    logInvoiceField("Địa chỉ trên hóa đơn", existing.invoiceAddress, nextInvoiceAddress);
    if (nextInvoiceInfo !== existing.invoiceInfo) {
      const preview =
        nextInvoiceInfo && nextInvoiceInfo.length > 200
          ? `${nextInvoiceInfo.slice(0, 200)}…`
          : nextInvoiceInfo;
      changes.push(
        preview ? `Thông tin xuất hóa đơn: ${preview}` : "Xóa thông tin xuất hóa đơn"
      );
    }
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

    // Trạng thái kiểm tra đơn hàng: bấm "Xác nhận kiểm tra" → ghi nhận người kiểm tra & thời điểm
    const nextChecked = body.checked !== undefined ? Boolean(body.checked) : Boolean(existing.checkedAt);
    let checkedAt = existing.checkedAt;
    let checkedById = existing.checkedById;
    let checkedByName = existing.checkedByName;
    let checkAction: "CHECKED" | "UNCHECKED" | null = null;
    if (nextChecked && !existing.checkedAt) {
      checkedAt = new Date();
      checkedById = auth.user.id;
      checkedByName = auth.user.displayName || auth.user.username;
      checkAction = "CHECKED";
      changes.push("Xác nhận kiểm tra đơn hàng");
    } else if (!nextChecked && existing.checkedAt) {
      checkedAt = null;
      checkedById = null;
      checkedByName = null;
      checkAction = "UNCHECKED";
      changes.push("Hoàn tác kiểm tra đơn hàng");
    }

    // Trạng thái đơn ảo: bật → ghi nhận người đánh dấu & thời điểm; tắt → khôi phục
    const nextFake = body.fake !== undefined ? Boolean(body.fake) : Boolean(existing.isFake);
    let fakeMarkedAt = existing.fakeMarkedAt;
    let fakeMarkedById = existing.fakeMarkedById;
    let fakeMarkedByName = existing.fakeMarkedByName;
    let fakeAction: "FAKE_MARKED" | "FAKE_UNMARKED" | null = null;
    if (nextFake && !existing.isFake) {
      fakeMarkedAt = new Date();
      fakeMarkedById = auth.user.id;
      fakeMarkedByName = auth.user.displayName || auth.user.username;
      fakeAction = "FAKE_MARKED";
      changes.push("Chuyển vào danh sách đơn ảo (không tính doanh thu)");
    } else if (!nextFake && existing.isFake) {
      fakeMarkedAt = null;
      fakeMarkedById = null;
      fakeMarkedByName = null;
      fakeAction = "FAKE_UNMARKED";
      changes.push("Khôi phục đơn khỏi danh sách đơn ảo");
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
        customerEmail: nextCustomerEmail,
        paymentStatus: nextPaymentStatus,
        orderStatus: body.orderStatus ?? existing.orderStatus,
        totalAmount,
        depositAmount,
        remainingAmount,
        vatIssued: nextVatIssued,
        invoiceNumber: nextInvoiceNumber,
        invoiceIssuedAt: nextInvoiceIssuedAt,
        invoiceBuyerType: nextInvoiceBuyerType,
        invoiceBuyerName: nextInvoiceBuyerName,
        invoiceTaxCode: nextInvoiceTaxCode,
        invoicePhone: nextInvoicePhone,
        invoiceAddress: nextInvoiceAddress,
        invoiceEmail: nextInvoiceEmail,
        invoiceContractNumber: nextInvoiceContractNumber,
        invoiceInfo: nextInvoiceInfo,
        checkedAt,
        checkedById,
        checkedByName,
        isFake: nextFake,
        fakeMarkedAt,
        fakeMarkedById,
        fakeMarkedByName,
        syncStatus: onlyCheckToggle || onlyInvoiceMetaUpdate ? existing.syncStatus : "PENDING",
        logs: changes.length
          ? {
              create: {
                action:
                  fakeAction ??
                  checkAction ??
                  (onlyInvoiceUpdate ? "INVOICE_UPDATED" : "UPDATED"),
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

    // Thao tác xác nhận kiểm tra / cập nhật số hóa đơn, ngày xuất, email nhận hóa đơn
    // chỉ lưu nội bộ (không có cột trên Google Sheet) → trả về ngay, không gọi API Google Sheet.
    if (onlyCheckToggle || onlyInvoiceMetaUpdate) {
      return NextResponse.json({ order: updated });
    }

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
