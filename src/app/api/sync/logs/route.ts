import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, unauthorizedResponse } from "@/lib/auth";
import { requireConfigGateUnlocked } from "@/lib/config-gate";

export async function GET() {
  try {
    const auth = await requireApiUser();
    if (!auth) return unauthorizedResponse();
    const locked = await requireConfigGateUnlocked();
    if (locked) return locked;

    const logs = await prisma.syncLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 25,
    });
    return NextResponse.json({ logs });
  } catch (error) {
    console.error("GET /api/sync/logs error:", error);
    return NextResponse.json({ error: "Không thể tải lịch sử đồng bộ" }, { status: 500 });
  }
}
