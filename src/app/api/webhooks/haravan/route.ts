import { NextRequest, NextResponse } from "next/server";
import {
  getHaravanConfig,
  HaravanOrderPayload,
  upsertOrderFromHaravan,
  verifyHaravanHmac,
} from "@/lib/haravan";
import { prisma } from "@/lib/prisma";
import { BRAND_NAME, COMPANY_NAME } from "@/lib/brand";

/**
 * GET /api/webhooks/haravan
 * Haravan Omni Webhook xác thực URL bằng cơ chế hub.challenge khi đăng ký webhook.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const cfg = await getHaravanConfig();

  if (mode === "subscribe" && token && challenge) {
    if (token === cfg.verifyToken) {
      return new NextResponse(challenge, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }
    return NextResponse.json({ error: "Sai verify_token" }, { status: 403 });
  }

  return NextResponse.json({
    ok: true,
    service: `${BRAND_NAME} Haravan Webhook Receiver`,
    brand: BRAND_NAME,
    company: COMPANY_NAME,
    topics: ["orders/create", "orders/updated", "orders/paid", "orders/fulfilled", "orders/cancelled"],
  });
}

/**
 * POST /api/webhooks/haravan
 * Nhận sự kiện đơn hàng real-time từ Haravan, xác thực chữ ký HMAC-SHA256,
 * lưu DB và tự động đẩy sang đúng 1 trong 2 Google Sheets (Khach_Le / Doanh_Nghiep).
 */
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const hmacHeader =
      req.headers.get("x-haravan-hmac-sha256") ||
      req.headers.get("X-Haravan-Hmac-Sha256");
    const topic =
      req.headers.get("x-haravan-topic") ||
      req.headers.get("X-Haravan-Topic") ||
      "orders/webhook";

    const cfg = await getHaravanConfig();
    if (!verifyHaravanHmac(rawBody, hmacHeader, cfg.webhookSecret)) {
      await prisma.syncLog.create({
        data: {
          direction: "FROM_HARAVAN",
          status: "FAILED",
          message: `Từ chối webhook (${topic}): sai chữ ký HMAC-SHA256`,
        },
      });
      return NextResponse.json({ error: "Invalid HMAC signature" }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const orderData: HaravanOrderPayload = payload.order || payload;

    if (!orderData || !orderData.id) {
      return NextResponse.json({ error: "Payload đơn hàng Haravan không hợp lệ" }, { status: 400 });
    }

    const result = await upsertOrderFromHaravan(orderData);
    // Đơn không thuộc thương hiệu cần nhập (mặc định "Bối Saffron") → bỏ qua, vẫn trả 200 để Haravan không retry
    if (result.skipped || !result.order) {
      return NextResponse.json({
        ok: true,
        topic,
        skipped: true,
        reason: result.reason,
      });
    }
    return NextResponse.json({
      ok: true,
      topic,
      skipped: false,
      isNew: result.isNew,
      orderCode: result.order.orderCode,
      sheetName: result.order.sheetName,
      syncStatus: result.order.syncStatus,
    });
  } catch (error) {
    console.error("POST /api/webhooks/haravan error:", error);
    const msg = error instanceof Error ? error.message : String(error);
    await prisma.syncLog.create({
      data: {
        direction: "FROM_HARAVAN",
        status: "FAILED",
        message: `Lỗi xử lý Haravan webhook: ${msg}`,
      },
    });
    return NextResponse.json({ error: "Không thể xử lý Haravan webhook" }, { status: 500 });
  }
}
