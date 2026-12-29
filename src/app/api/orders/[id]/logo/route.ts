import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  canUserManageOrder,
  forbiddenResponse,
  requireApiUser,
  unauthorizedResponse,
} from "@/lib/auth";
import { syncOrderToGoogleSheet } from "@/lib/google-sheets";
import { getRequestBaseUrl } from "@/lib/app-url";
import { notifyOrdersChanged } from "@/lib/order-events";
import { formatFileSize } from "@/lib/constants";
import {
  MAX_LOGO_PDF_BYTES,
  deleteLogoPdf,
  isPdfBuffer,
  readLogoPdf,
  sanitizeLogoFileName,
  saveLogoPdf,
} from "@/lib/logo-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** Trình duyệt điều hướng trực tiếp (bấm link từ Google Sheet / gõ địa chỉ) hay gọi ngầm? */
function isBrowserNavigation(req: NextRequest): boolean {
  const accept = (req.headers.get("accept") || "").toLowerCase();
  return accept.includes("text/html") && !accept.includes("application/pdf");
}

function buildContentDisposition(kind: "inline" | "attachment", fileName: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_") || "logo.pdf";
  // RFC 5987: encodeURIComponent chưa mã hóa ' ( ) * — mã hóa thêm cho đúng chuẩn filename*
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `${kind}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

/* ============================================================================
 *  GET /api/orders/[id]/logo[?download=1]
 *  Xem (inline) hoặc tải về (attachment) file logo PDF của đơn hàng.
 *  - Cần đăng nhập. Nếu người dùng bấm link từ Google Sheet khi chưa đăng nhập,
 *    trình duyệt được chuyển về /login?next=... rồi quay lại đúng file sau khi đăng nhập.
 * ========================================================================== */
export async function GET(req: NextRequest, context: RouteContext) {
  const { id } = await context.params;

  const auth = await requireApiUser();
  if (!auth) {
    if (isBrowserNavigation(req)) {
      const nextPath = `${req.nextUrl.pathname}${req.nextUrl.search}`;
      const loginUrl = `${getRequestBaseUrl(req)}/login?next=${encodeURIComponent(nextPath)}`;
      return NextResponse.redirect(loginUrl);
    }
    return unauthorizedResponse();
  }

  try {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }
    if (!canUserManageOrder(auth.user, order)) {
      return forbiddenResponse("Bạn chỉ có thể xem file của các đơn hàng do chính bạn tạo.");
    }
    if (!order.logoFileName) {
      return NextResponse.json({ error: "Đơn hàng chưa có file logo PDF" }, { status: 404 });
    }

    const data = await readLogoPdf(order.id);
    if (!data) {
      return NextResponse.json(
        { error: "Không tìm thấy file logo PDF trên máy chủ. Vui lòng tải lên lại." },
        { status: 404 }
      );
    }

    const fileName = sanitizeLogoFileName(order.logoFileName, `logo-${order.orderCode}.pdf`);
    const download = req.nextUrl.searchParams.get("download") === "1";

    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(data.length),
        "Content-Disposition": buildContentDisposition(download ? "attachment" : "inline", fileName),
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("GET /api/orders/[id]/logo error:", error);
    return NextResponse.json({ error: "Không thể đọc file logo PDF" }, { status: 500 });
  }
}

/* ============================================================================
 *  POST /api/orders/[id]/logo  (multipart/form-data, field "file")
 *  Tải lên (hoặc thay thế) file logo PDF của đơn hàng rồi đồng bộ link sang Google Sheet.
 * ========================================================================== */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    const { id } = await context.params;
    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }
    if (!canUserManageOrder(auth.user, existing)) {
      return forbiddenResponse("Bạn chỉ có thể tải lên file cho các đơn hàng do chính bạn tạo.");
    }

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json(
        { error: "Dữ liệu tải lên không hợp lệ. Vui lòng chọn lại file PDF." },
        { status: 400 }
      );
    }

    const file = form.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "Vui lòng chọn file logo PDF cần tải lên" }, { status: 400 });
    }

    const rawName = String(file.name || "");
    if (!/\.pdf$/i.test(rawName) || (file.type && file.type !== "application/pdf")) {
      return NextResponse.json({ error: "Chỉ chấp nhận file PDF (.pdf)" }, { status: 400 });
    }
    if (file.size <= 0) {
      return NextResponse.json({ error: "File PDF rỗng. Vui lòng chọn file khác." }, { status: 400 });
    }
    if (file.size > MAX_LOGO_PDF_BYTES) {
      return NextResponse.json(
        { error: `File PDF vượt quá dung lượng cho phép (tối đa ${formatFileSize(MAX_LOGO_PDF_BYTES)}).` },
        { status: 413 }
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    if (!isPdfBuffer(buf)) {
      return NextResponse.json(
        { error: "Nội dung file không phải PDF hợp lệ. Vui lòng kiểm tra lại file." },
        { status: 400 }
      );
    }

    const fileName = sanitizeLogoFileName(rawName, `logo-${existing.orderCode}.pdf`);
    await saveLogoPdf(existing.id, buf);

    const updated = await prisma.order.update({
      where: { id: existing.id },
      data: {
        logoFileName: fileName,
        logoFileSize: buf.length,
        logoUploadedAt: new Date(),
        syncStatus: "PENDING",
        logs: {
          create: {
            action: existing.logoFileName ? "LOGO_REPLACED" : "LOGO_UPLOADED",
            detail: `${existing.logoFileName ? "Thay thế" : "Tải lên"} file logo PDF: ${fileName} (${formatFileSize(buf.length)})`,
            actor: auth.user.username,
          },
        },
      },
    });

    notifyOrdersChanged("order-logo-updated");

    // Đồng bộ ngay dòng đơn (kèm link file logo PDF ở cột cuối) lên Google Sheet
    const sheetSync = await syncOrderToGoogleSheet(updated.id, {
      baseUrl: getRequestBaseUrl(req),
    });
    const freshOrder = await prisma.order.findUnique({ where: { id: updated.id } });
    notifyOrdersChanged("order-logo-updated");

    return NextResponse.json(
      { order: freshOrder ?? updated, sheetSync },
      { status: existing.logoFileName ? 200 : 201 }
    );
  } catch (error) {
    console.error("POST /api/orders/[id]/logo error:", error);
    return NextResponse.json({ error: "Không thể lưu file logo PDF" }, { status: 500 });
  }
}

/* ============================================================================
 *  DELETE /api/orders/[id]/logo
 *  Xóa file logo PDF của đơn hàng và đồng bộ lại dòng (xóa link) lên Google Sheet.
 * ========================================================================== */
export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    const { id } = await context.params;
    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }
    if (!canUserManageOrder(auth.user, existing)) {
      return forbiddenResponse("Bạn chỉ có thể xóa file của các đơn hàng do chính bạn tạo.");
    }

    await deleteLogoPdf(existing.id).catch((err) => {
      console.error("DELETE logo file error:", err);
    });

    const updated = await prisma.order.update({
      where: { id: existing.id },
      data: {
        logoFileName: null,
        logoFileSize: null,
        logoUploadedAt: null,
        syncStatus: "PENDING",
        logs: existing.logoFileName
          ? {
              create: {
                action: "LOGO_DELETED",
                detail: `Xóa file logo PDF: ${existing.logoFileName}`,
                actor: auth.user.username,
              },
            }
          : undefined,
      },
    });

    notifyOrdersChanged("order-logo-deleted");

    const sheetSync = await syncOrderToGoogleSheet(updated.id, {
      baseUrl: getRequestBaseUrl(req),
    });
    const freshOrder = await prisma.order.findUnique({ where: { id: updated.id } });
    notifyOrdersChanged("order-logo-deleted");

    return NextResponse.json({ order: freshOrder ?? updated, sheetSync });
  } catch (error) {
    console.error("DELETE /api/orders/[id]/logo error:", error);
    return NextResponse.json({ error: "Không thể xóa file logo PDF" }, { status: 500 });
  }
}
