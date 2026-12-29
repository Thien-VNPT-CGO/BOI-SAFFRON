import { randomBytes } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { MAX_LOGO_PDF_MB } from "@/lib/constants";

/* ============================================================================
 *  LƯU TRỮ FILE LOGO PDF THEO TỪNG ĐƠN HÀNG
 *  - Mỗi đơn hàng có tối đa 1 file logo PDF: <LOGO_UPLOAD_DIR>/logos/<orderId>.pdf
 *  - Tên file trên ổ đĩa lấy theo id đơn (cuid) nên không lo path traversal;
 *    tên file gốc của người dùng chỉ lưu trong DB để hiển thị / tải về.
 *  - Mặc định lưu tại <thư mục chạy app>/uploads/logos (đã nằm trong .gitignore,
 *    không bị xóa khi deploy). Có thể đổi bằng biến môi trường LOGO_UPLOAD_DIR.
 * ========================================================================== */

export const MAX_LOGO_PDF_BYTES = MAX_LOGO_PDF_MB * 1024 * 1024;

/** Thư mục chứa các file logo PDF (tạo mới khi cần) */
export function getLogoStorageDir(): string {
  const custom = (process.env.LOGO_UPLOAD_DIR || "").trim();
  if (custom) return path.resolve(custom);
  return path.join(process.cwd(), "uploads", "logos");
}

function safeOrderId(orderId: string): string {
  const id = String(orderId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!id) throw new Error("Mã đơn hàng không hợp lệ");
  return id;
}

/** Đường dẫn file logo PDF của 1 đơn hàng */
export function logoFilePath(orderId: string): string {
  return path.join(getLogoStorageDir(), `${safeOrderId(orderId)}.pdf`);
}

/** Làm sạch tên file gốc để hiển thị / đặt trong header Content-Disposition */
export function sanitizeLogoFileName(name: string | undefined | null, fallback: string): string {
  const raw = String(name || "").replace(/\\/g, "/");
  let base = path
    .basename(raw)
    .replace(/[\u0000-\u001F\u007F"<>|:*?]/g, "")
    .trim();
  if (!base) base = fallback;
  if (!/\.pdf$/i.test(base)) base += ".pdf";
  return base.slice(0, 180);
}

/** Kiểm tra nội dung có thực sự là PDF (header %PDF-x.y) hay không */
export function isPdfBuffer(buf: Buffer): boolean {
  if (buf.length < 5) return false;
  const head = buf.subarray(0, Math.min(buf.length, 1024)).toString("latin1");
  return /%PDF-\d\.\d/.test(head);
}

/** Ghi file logo PDF (ghi file tạm rồi đổi tên để thay thế an toàn, không ghi dở) */
export async function saveLogoPdf(orderId: string, data: Buffer): Promise<number> {
  const dir = getLogoStorageDir();
  await fs.mkdir(dir, { recursive: true });
  const target = logoFilePath(orderId);
  const tmp = path.join(
    dir,
    `.${path.basename(target)}.${randomBytes(6).toString("hex")}.tmp`
  );
  try {
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, target);
  } catch (err) {
    await fs.unlink(tmp).catch(() => undefined);
    throw err;
  }
  return data.length;
}

export async function logoFileExists(orderId: string): Promise<boolean> {
  try {
    await fs.access(logoFilePath(orderId));
    return true;
  } catch {
    return false;
  }
}

export async function readLogoPdf(orderId: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(logoFilePath(orderId));
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw err;
  }
}

/** Xóa file logo PDF của đơn hàng (không lỗi nếu file không tồn tại) */
export async function deleteLogoPdf(orderId: string): Promise<void> {
  try {
    await fs.unlink(logoFilePath(orderId));
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return;
    throw err;
  }
}
