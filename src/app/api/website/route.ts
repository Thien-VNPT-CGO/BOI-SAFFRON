import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, unauthorizedResponse } from "@/lib/auth";
import { requireConfigGateUnlocked } from "@/lib/config-gate";
import {
  getWebsiteStatus,
  runWebsiteSync,
  saveWebsiteSettings,
  testWebsiteConnection,
} from "@/lib/website-orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function recentWebsiteLogs() {
  return prisma.syncLog.findMany({
    where: { direction: "FROM_WEBSITE" },
    orderBy: { createdAt: "desc" },
    take: 15,
  });
}

async function buildStatusResponse() {
  const [status, logs] = await Promise.all([getWebsiteStatus(), recentWebsiteLogs()]);
  return { ...status, logs };
}

export async function GET() {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();
    const locked = await requireConfigGateUnlocked();
    if (locked) return locked;

    return NextResponse.json(await buildStatusResponse());
  } catch (error) {
    console.error("GET /api/website error:", error);
    return NextResponse.json(
      { error: "Không thể tải trạng thái kết nối website" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();
    const locked = await requireConfigGateUnlocked();
    if (locked) return locked;

    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Dữ liệu gửi lên không hợp lệ." }, { status: 400 });
    }
    const action = String(body.action || "");

    if (action === "save") {
      const result = await saveWebsiteSettings({
        adminUrl: body.adminUrl,
        username: body.username,
        password: body.password,
        pollIntervalSeconds: body.pollIntervalSeconds,
        autoSync: body.autoSync,
      });
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }
      return NextResponse.json({
        ok: true,
        ...result.status,
        logs: await recentWebsiteLogs(),
      });
    }

    if (action === "test") {
      const result = await testWebsiteConnection({
        adminUrl: typeof body.adminUrl === "string" ? body.adminUrl : undefined,
        username: typeof body.username === "string" ? body.username : undefined,
        password: typeof body.password === "string" ? body.password : undefined,
      });
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    if (action === "sync_now") {
      const status = await getWebsiteStatus();
      if (!status.configured) {
        return NextResponse.json(
          { ok: false, error: "Vui lòng lưu cấu hình tài khoản quản trị website trước khi đồng bộ." },
          { status: 400 }
        );
      }
      const result = await runWebsiteSync("manual");
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    return NextResponse.json({ error: "Hành động không hợp lệ" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/website error:", error);
    return NextResponse.json({ error: "Lỗi xử lý kết nối website" }, { status: 500 });
  }
}
