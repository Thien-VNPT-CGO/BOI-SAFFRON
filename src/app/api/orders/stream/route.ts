import { NextRequest } from "next/server";
import { requireApiUser, unauthorizedResponse } from "@/lib/auth";
import { subscribeOrderChanges } from "@/lib/order-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/orders/stream — kênh Server-Sent Events (SSE) báo cho trình duyệt biết
 * ngay khi có đơn hàng thay đổi trong DB (tạo/sửa/xóa/đồng bộ website/Haravan...).
 * Client nhận sự kiện `orders` sẽ gọi lại GET /api/orders để cập nhật bảng đơn và
 * báo cáo doanh thu theo quyền của tài khoản đang đăng nhập.
 *
 * Có heartbeat mỗi 20 giây để giữ kết nối qua reverse proxy (nginx) và tự kết nối lại
 * ở phía trình duyệt (EventSource) nếu mạng chập chờn.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiUser();
  if (!auth) return unauthorizedResponse();

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let unsubscribe: (() => void) | null = null;

      const close = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        unsubscribe?.();
        try {
          controller.close();
        } catch {
          // Stream đã đóng
        }
      };

      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          close();
        }
      };

      unsubscribe = subscribeOrderChanges((event) => {
        send(`event: orders\ndata: ${JSON.stringify(event)}\n\n`);
      });

      heartbeat = setInterval(() => {
        send(`: ping ${Date.now()}\n\n`);
      }, 20000);

      req.signal.addEventListener("abort", close);
      cleanup = close;

      send("retry: 3000\n\n");
      send(`event: ready\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
