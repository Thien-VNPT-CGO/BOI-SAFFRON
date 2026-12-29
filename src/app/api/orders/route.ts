import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncOrderToGoogleSheet } from "@/lib/google-sheets";
import {
  canUserCreateOrders,
  forbiddenResponse,
  isAdminUser,
  requireApiUser,
  unauthorizedResponse,
} from "@/lib/auth";
import { maybeRunWebsiteAutoSync } from "@/lib/website-orders";
import { getRequestBaseUrl } from "@/lib/app-url";
import { notifyOrdersChanged } from "@/lib/order-events";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    const { searchParams } = new URL(req.url);
    const customerType = searchParams.get("customerType");
    const source = searchParams.get("source");
    const paymentStatus = searchParams.get("paymentStatus");
    const orderStatus = searchParams.get("orderStatus");
    const q = searchParams.get("q")?.trim();

    const where: Record<string, unknown> = {};
    // Nhân viên chỉ thấy/quản lý các đơn do chính mình tạo; ADMIN thấy toàn bộ.
    if (!isAdminUser(auth.user)) where.createdById = auth.user.id;
    if (customerType && customerType !== "ALL") where.customerType = customerType;
    if (source && source !== "ALL") where.source = source;
    if (paymentStatus && paymentStatus !== "ALL") where.paymentStatus = paymentStatus;
    if (orderStatus && orderStatus !== "ALL") where.orderStatus = orderStatus;

    if (q) {
      where.OR = [
        { orderCode: { contains: q } },
        { customerName: { contains: q } },
        { phone: { contains: q } },
        { companyName: { contains: q } },
        { itemsSummary: { contains: q } },
        { notes: { contains: q } },
        { deliveryNote: { contains: q } },
        { logoFileName: { contains: q } },
      ];
    }

    const orders = await prisma.order.findMany({
      where,
      // Đơn mới nhất lên đầu, đơn cũ dần về sau (ưu tiên thời điểm tạo đơn;
      // cùng thời điểm thì xếp theo ngày giao gần nhất rồi mã đơn giảm dần).
      orderBy: [{ createdAt: "desc" }, { deliveryDate: "desc" }, { orderCode: "desc" }],
    });

    // Mỗi lần dashboard làm mới danh sách (10 giây/lần) sẽ kiểm tra xem đã tới chu kỳ
    // đồng bộ website boisaffron.vn chưa; chạy nền để không làm chậm phản hồi API.
    void maybeRunWebsiteAutoSync().catch((err) => {
      console.error("Website auto sync trigger error:", err);
    });

    return NextResponse.json({ orders });
  } catch (error) {
    console.error("GET /api/orders error:", error);
    return NextResponse.json({ error: "Không thể tải danh sách đơn hàng" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();
    if (!canUserCreateOrders(auth.user)) {
      return forbiddenResponse(
        "Tài khoản của bạn chưa được cấp quyền tạo đơn hàng. Vui lòng liên hệ quản trị viên."
      );
    }

    const body = await req.json();
    const customerType = body.customerType === "CORPORATE" ? "CORPORATE" : "RETAIL";
    const totalAmount = Math.max(0, Number(body.totalAmount) || 0);
    const depositAmount =
      body.paymentStatus === "PAID_FULL"
        ? totalAmount
        : Math.max(0, Math.min(totalAmount, Number(body.depositAmount) || 0));
    const remainingAmount = Math.max(0, totalAmount - depositAmount);

    const prefix =
      customerType === "CORPORATE"
        ? "B2B"
        : body.source === "WEBSITE"
        ? "WEB"
        : body.source === "HARAVAN_SALE"
        ? "HRV"
        : "FB";
    const orderCode =
      body.orderCode?.trim() ||
      `${prefix}-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.floor(
        100 + Math.random() * 900
      )}`;

    const order = await prisma.order.create({
      data: {
        orderCode,
        customerType,
        source: body.source || (customerType === "CORPORATE" ? "ZALO_B2B" : "FACEBOOK"),
        salesRep: body.salesRep?.trim() || null,
        createdById: auth.user.id,
        createdByUsername: auth.user.username,
        createdByName: auth.user.displayName || auth.user.username,
        deliveryDate: body.deliveryDate ? new Date(body.deliveryDate) : null,
        paymentDueDate: body.paymentDueDate ? new Date(body.paymentDueDate) : null,
        deliveryNote: body.deliveryNote?.trim() || null,
        paymentStatus: body.paymentStatus || "UNPAID",
        orderStatus: body.orderStatus || "NEW",
        totalAmount,
        depositAmount,
        remainingAmount,
        customerName: body.customerName?.trim() || "Khách hàng",
        phone: body.phone?.trim() || "",
        address: body.address?.trim() || null,
        itemsSummary: body.itemsSummary?.trim() || "",
        notes: body.notes?.trim() || null,
        companyName: customerType === "CORPORATE" ? body.companyName?.trim() || null : null,
        taxCode: customerType === "CORPORATE" ? body.taxCode?.trim() || null : null,
        contractNumber: customerType === "CORPORATE" ? body.contractNumber?.trim() || null : null,
        vatIssued: Boolean(body.vatIssued),
        sheetName: customerType === "CORPORATE" ? "Doanh_Nghiep" : "Khach_Le",
        syncStatus: "PENDING",
        logs: {
          create: {
            action: "CREATED",
            detail: `Tạo mới đơn hàng (${customerType === "CORPORATE" ? "Doanh nghiệp" : "Khách lẻ"})`,
            actor: auth.user.username,
          },
        },
      },
    });
    notifyOrdersChanged("order-created");

    // Tự động đồng bộ sang Google Sheet nếu đã cấu hình
    await syncOrderToGoogleSheet(order.id, { baseUrl: getRequestBaseUrl(req) });
    const freshOrder = await prisma.order.findUnique({ where: { id: order.id } });
    notifyOrdersChanged("order-created");

    return NextResponse.json({ order: freshOrder ?? order }, { status: 201 });
  } catch (error) {
    console.error("POST /api/orders error:", error);
    return NextResponse.json({ error: "Không thể tạo đơn hàng mới" }, { status: 500 });
  }
}
