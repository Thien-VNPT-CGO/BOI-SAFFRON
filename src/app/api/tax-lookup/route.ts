import { NextRequest, NextResponse } from "next/server";
import { requireApiUser, unauthorizedResponse } from "@/lib/auth";
import { lookupTaxCodeByName } from "@/lib/tax-lookup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/tax-lookup?name=<tên công ty>
 * Tra cứu mã số thuế theo tên công ty (nguồn: masothue.com qua Bing + xác minh VietQR).
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();

    const name = (req.nextUrl.searchParams.get("name") || "").trim();
    if (name.length < 2) {
      return NextResponse.json(
        { error: "Vui lòng nhập tên công ty (ít nhất 2 ký tự) để tra mã số thuế.", results: [] },
        { status: 400 }
      );
    }
    if (name.length > 150) {
      return NextResponse.json(
        { error: "Tên công ty quá dài, vui lòng rút gọn để tra cứu.", results: [] },
        { status: 400 }
      );
    }

    const results = await lookupTaxCodeByName(name);
    return NextResponse.json({ results });
  } catch (err) {
    console.error("[tax-lookup] Lỗi tra cứu MST:", err);
    return NextResponse.json(
      {
        error: "Không thể tra cứu mã số thuế lúc này. Vui lòng thử lại hoặc nhập MST thủ công.",
        results: [],
      },
      { status: 500 }
    );
  }
}
