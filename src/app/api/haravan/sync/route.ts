import { NextRequest, NextResponse } from "next/server";
import {
  pullRecentOrdersFromHaravan,
  testHaravanConnection,
  upsertOrderFromHaravan,
} from "@/lib/haravan";
import { requireApiUser, unauthorizedResponse } from "@/lib/auth";
import { requireConfigGateUnlocked } from "@/lib/config-gate";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();
    const locked = await requireConfigGateUnlocked();
    if (locked) return locked;

    const body = await req.json();
    const action = body.action as string;

    if (action === "test") {
      const result = await testHaravanConnection();
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    if (action === "pull") {
      const limit = Number(body.limit) || 50;
      const result = await pullRecentOrdersFromHaravan(limit);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    // Chạy thử luồng xử lý bằng 1 đơn mẫu chuẩn định dạng Haravan JSON
    if (action === "simulate") {
      const randomNum = Math.floor(20000 + Math.random() * 70000);
      const result = await upsertOrderFromHaravan({
        id: Date.now(),
        order_number: `#${randomNum}`,
        source_name: "haravan_draft_order",
        financial_status: "partially_paid",
        fulfillment_status: null,
        confirmed_status: "confirmed",
        gateway: "Chuyển khoản ngân hàng",
        total_price: 4200000,
        total_outstanding: 2200000,
        note: "Giao ngày 29/12/2026 trước 15h - Đơn test từ Haravan Webhook",
        shipping_address: {
          name: "Chị Mai (Test Haravan)",
          phone: "0908999888",
          address1: "55 Pasteur",
          district: "Quận 1",
          province: "TP.HCM",
        },
        line_items: [
          {
            title: "Hộp Quà Tết Saffron Hoàng Gia",
            variant_title: "Set Đỏ Gold",
            vendor: "Bối Saffron",
            quantity: 2,
          },
        ],
      });
      if (result.skipped || !result.order) {
        return NextResponse.json({ ok: true, skipped: true, reason: result.reason });
      }
      return NextResponse.json({
        ok: true,
        orderCode: result.order.orderCode,
        sheetName: result.order.sheetName,
        syncStatus: result.order.syncStatus,
      });
    }

    return NextResponse.json({ error: "Hành động không hợp lệ" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/haravan/sync error:", error);
    return NextResponse.json({ error: "Lỗi đồng bộ Haravan" }, { status: 500 });
  }
}
