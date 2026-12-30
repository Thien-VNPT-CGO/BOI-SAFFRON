/* ============================================================================
 *  CHI TIẾT SẢN PHẨM TRONG ĐƠN HÀNG
 *  - Lưu trong cột Order.itemsJson (JSON array) khi đồng bộ từ Website / Haravan.
 *  - Dùng chung cho server (parser website, Haravan) và client (popup chi tiết đơn).
 * ========================================================================== */

/** Một sản phẩm nằm trong SET/COMBO (vd. SET THE BLOOM GIFT gồm 5 món bánh mứt) */
export interface OrderSetComponent {
  name: string;
  quantity: number;
  imageUrl: string | null;
  /** true = món cố định trong set; false = món tự chọn (khách chọn) */
  fixed: boolean;
  /** true = món kèm thêm ngoài các món tính theo slot của set (vd. mật ong saffron) */
  extra?: boolean;
}

export interface OrderItem {
  name: string;
  quantity: number;
  /** Đơn giá (VNĐ). 0 = chưa rõ giá (đơn nhập tay / dữ liệu cũ) */
  price: number;
  imageUrl: string | null;
  productUrl?: string | null;
  /** Danh sách sản phẩm cấu thành nếu dòng hàng là SET/COMBO; undefined = không phải set */
  setItems?: OrderSetComponent[];
  /** Tổng số món trong set (rule.max trên website; không tính món kèm như mật ong) */
  setMax?: number;
  /** Ghi chú kèm theo của set (vd. "+ Kèm 1 Mật ong đen kiều mạch Saffron") */
  setNote?: string | null;
}

function normalizeSetComponent(raw: unknown): OrderSetComponent | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name =
    typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : "Sản phẩm";
  const quantity = Math.max(1, Math.round(Number(obj.quantity) || 1));
  const imageUrl =
    typeof obj.imageUrl === "string" && obj.imageUrl.trim() ? obj.imageUrl.trim() : null;
  return {
    name,
    quantity,
    imageUrl,
    fixed: Boolean(obj.fixed),
    ...(obj.extra ? { extra: true } : {}),
  };
}

function normalizeItem(raw: unknown): OrderItem | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name =
    typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : "Sản phẩm";
  const quantity = Math.max(1, Math.round(Number(obj.quantity) || 1));
  const price = Math.max(0, Math.round(Number(obj.price) || 0));
  const imageUrl =
    typeof obj.imageUrl === "string" && obj.imageUrl.trim() ? obj.imageUrl.trim() : null;
  const productUrl =
    typeof obj.productUrl === "string" && obj.productUrl.trim() ? obj.productUrl.trim() : null;

  const item: OrderItem = { name, quantity, price, imageUrl, productUrl };

  if (Array.isArray(obj.setItems)) {
    const setItems = obj.setItems
      .map(normalizeSetComponent)
      .filter((c): c is OrderSetComponent => c !== null);
    if (setItems.length > 0) {
      item.setItems = setItems;
      const setMax = Math.round(Number(obj.setMax) || 0);
      if (setMax > 0) item.setMax = setMax;
      item.setNote =
        typeof obj.setNote === "string" && obj.setNote.trim() ? obj.setNote.trim() : null;
    }
  }

  return item;
}

/** Đọc JSON chi tiết sản phẩm đã lưu trong DB (an toàn với dữ liệu hỏng) */
export function parseOrderItemsJson(raw: string | null | undefined): OrderItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeItem)
      .filter((item): item is OrderItem => item !== null);
  } catch {
    return [];
  }
}

/** Tuần tự hóa danh sách sản phẩm để lưu vào Order.itemsJson */
export function serializeOrderItems(items: OrderItem[]): string {
  return JSON.stringify(
    items.map((item) => {
      const out: Record<string, unknown> = {
        name: item.name,
        quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
        price: Math.max(0, Math.round(Number(item.price) || 0)),
        imageUrl: item.imageUrl || null,
        productUrl: item.productUrl || null,
      };
      if (item.setItems && item.setItems.length > 0) {
        out.setItems = item.setItems.map((sub) => ({
          name: sub.name,
          quantity: Math.max(1, Math.round(Number(sub.quantity) || 1)),
          imageUrl: sub.imageUrl || null,
          fixed: Boolean(sub.fixed),
          ...(sub.extra ? { extra: true } : {}),
        }));
        if (item.setMax && item.setMax > 0) out.setMax = Math.round(item.setMax);
        out.setNote = item.setNote || null;
      }
      return out;
    })
  );
}

/**
 * Tách chuỗi itemsSummary dạng "2x Hộp Quà Tết, 1x Mật Ong" thành danh sách sản phẩm
 * (dùng cho đơn nhập tay hoặc đơn cũ chưa có itemsJson).
 * Chỉ tách dấu phẩy ở cấp ngoặc ngoài cùng để không làm vỡ tên SP có ngoặc đơn.
 */
export function parseItemsSummaryFallback(summary: string | null | undefined): OrderItem[] {
  const text = (summary || "").trim();
  if (!text) return [];

  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  return parts.map((part) => {
    const m = part.match(/^(\d+)\s*[x×]\s*(.+)$/i);
    if (m) {
      return {
        name: m[2].trim(),
        quantity: Math.max(1, Number(m[1]) || 1),
        price: 0,
        imageUrl: null,
        productUrl: null,
      };
    }
    return { name: part, quantity: 1, price: 0, imageUrl: null, productUrl: null };
  });
}
