import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  clearSheetsLayoutCache,
  getGoogleSheetsConfig,
  isConfigReady,
} from "@/lib/google-sheets";
import { getHaravanConfig, normalizeHaravanShopDomain } from "@/lib/haravan";
import { requireApiUser, unauthorizedResponse } from "@/lib/auth";
import { requireConfigGateUnlocked } from "@/lib/config-gate";

export async function GET() {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();
    const locked = await requireConfigGateUnlocked();
    if (locked) return locked;

    const [cfg, hrvCfg] = await Promise.all([
      getGoogleSheetsConfig(),
      getHaravanConfig(),
    ]);

    return NextResponse.json({
      configured: isConfigReady(cfg),
      googleSheetId: cfg.sheetId,
      serviceAccountEmail: cfg.clientEmail,
      hasPrivateKey: Boolean(cfg.privateKey),
      retailSheetName: cfg.retailSheetName,
      corporateSheetName: cfg.corporateSheetName,
      b2bThresholdVnd: hrvCfg.b2bThresholdVnd,
      haravan: {
        configured: Boolean(hrvCfg.accessToken),
        hasAccessToken: Boolean(hrvCfg.accessToken),
        shopDomain: hrvCfg.shopDomain,
        hasWebhookSecret: Boolean(hrvCfg.webhookSecret),
        verifyToken: hrvCfg.verifyToken,
        brandFilter: hrvCfg.brandFilter,
      },
    });
  } catch (error) {
    console.error("GET /api/settings error:", error);
    return NextResponse.json({ error: "Không thể tải cài đặt" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();
    const locked = await requireConfigGateUnlocked();
    if (locked) return locked;

    const body = await req.json();

    let serviceAccountEmail = (body.serviceAccountEmail || "").trim();
    let privateKey = (body.privateKey || "").trim();

    // Hỗ trợ tiện lợi: Nếu người dùng dán nguyên nội dung file JSON của Service Account vào ô Private Key
    if (privateKey.startsWith("{")) {
      try {
        const parsed = JSON.parse(privateKey);
        if (parsed.private_key) privateKey = parsed.private_key;
        if (parsed.client_email && !serviceAccountEmail) {
          serviceAccountEmail = parsed.client_email;
        }
      } catch {
        // Giữ nguyên nếu không phải JSON
      }
    }

    const nextRetail =
      body.retailSheetName !== undefined ? String(body.retailSheetName).trim() : "";
    const nextCorporate =
      body.corporateSheetName !== undefined ? String(body.corporateSheetName).trim() : "";

    // Google Sheets không cho phép các ký tự : \ / ? * [ ] trong tên tab
    const invalidChars = /[:\\/?*\[\]]/;
    for (const [label, name] of [
      ["Tab Khách lẻ", nextRetail],
      ["Tab Doanh nghiệp", nextCorporate],
    ] as const) {
      if (!name) continue;
      if (invalidChars.test(name) || name.length > 90) {
        return NextResponse.json(
          {
            error: `${label} không hợp lệ: tên tab tối đa 90 ký tự và không chứa : \\ / ? * [ ]`,
          },
          { status: 400 }
        );
      }
    }
    if (nextRetail && nextCorporate && nextRetail.toLowerCase() === nextCorporate.toLowerCase()) {
      return NextResponse.json(
        { error: "Tên 2 tab Khách lẻ và Doanh nghiệp phải khác nhau." },
        { status: 400 }
      );
    }

    const updates: Array<[string, string]> = [];
    if (body.googleSheetId !== undefined) {
      updates.push(["GOOGLE_SHEET_ID", String(body.googleSheetId).trim()]);
    }
    if (serviceAccountEmail) {
      updates.push(["GOOGLE_SERVICE_ACCOUNT_EMAIL", serviceAccountEmail]);
    }
    if (privateKey) {
      updates.push(["GOOGLE_PRIVATE_KEY", privateKey]);
    }
    if (nextRetail) {
      updates.push(["RETAIL_SHEET_NAME", nextRetail]);
    }
    if (nextCorporate) {
      updates.push(["CORPORATE_SHEET_NAME", nextCorporate]);
    }
    if (body.b2bThresholdVnd !== undefined) {
      updates.push(["B2B_THRESHOLD_VND", String(Number(body.b2bThresholdVnd) || 10000000)]);
    }
    if (body.haravanAccessToken) {
      updates.push(["HARAVAN_ACCESS_TOKEN", String(body.haravanAccessToken).trim()]);
    }
    if (body.haravanShopDomain !== undefined) {
      updates.push([
        "HARAVAN_SHOP_DOMAIN",
        normalizeHaravanShopDomain(String(body.haravanShopDomain)),
      ]);
    }
    if (body.haravanWebhookSecret) {
      updates.push(["HARAVAN_WEBHOOK_SECRET", String(body.haravanWebhookSecret).trim()]);
    }
    if (body.haravanVerifyToken) {
      updates.push(["HARAVAN_VERIFY_TOKEN", String(body.haravanVerifyToken).trim()]);
    }

    for (const [key, value] of updates) {
      await prisma.appSetting.upsert({
        where: { key },
        update: { value },
        create: { key, value },
      });
    }

    // Cấu hình Sheet/tên tab thay đổi → xóa cache layout để lần đồng bộ tới kiểm tra lại 2 tab
    clearSheetsLayoutCache();

    const cfg = await getGoogleSheetsConfig();
    return NextResponse.json({
      ok: true,
      configured: isConfigReady(cfg),
      googleSheetId: cfg.sheetId,
      serviceAccountEmail: cfg.clientEmail,
      hasPrivateKey: Boolean(cfg.privateKey),
      retailSheetName: cfg.retailSheetName,
      corporateSheetName: cfg.corporateSheetName,
    });
  } catch (error) {
    console.error("POST /api/settings error:", error);
    return NextResponse.json({ error: "Không thể lưu cài đặt" }, { status: 500 });
  }
}
