/**
 * Trung tâm sự kiện đơn hàng trong tiến trình server.
 *
 * Mỗi khi đơn hàng trong DB thay đổi (tạo / sửa / xóa / upload logo / đồng bộ website /
 * đồng bộ Haravan), API gọi notifyOrdersChanged(). Route SSE `/api/orders/stream` lắng nghe
 * và đẩy sự kiện ngay tới mọi trình duyệt đang mở app để bảng đơn và báo cáo doanh thu
 * tự làm mới tức thì (không phải chờ tới nhịp polling 10 giây).
 *
 * Dùng globalThis để giữ danh sách listener qua hot-reload ở môi trường dev.
 */

export interface OrderChangeEvent {
  at: string;
  reason: string;
}

type OrderChangeListener = (event: OrderChangeEvent) => void;

const globalForOrderEvents = globalThis as unknown as {
  __boiSaffronOrderListeners?: Set<OrderChangeListener>;
};

function getListeners(): Set<OrderChangeListener> {
  if (!globalForOrderEvents.__boiSaffronOrderListeners) {
    globalForOrderEvents.__boiSaffronOrderListeners = new Set();
  }
  return globalForOrderEvents.__boiSaffronOrderListeners;
}

export function subscribeOrderChanges(listener: OrderChangeListener): () => void {
  const listeners = getListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyOrdersChanged(reason = "order-change"): void {
  const event: OrderChangeEvent = { at: new Date().toISOString(), reason };
  for (const listener of [...getListeners()]) {
    try {
      listener(event);
    } catch {
      // Một listener lỗi không được làm ảnh hưởng các listener khác
    }
  }
}
