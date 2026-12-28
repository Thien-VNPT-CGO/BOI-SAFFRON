import {
  createHash,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

/**
 * Các hàm thuần xử lý mật khẩu / token (không phụ thuộc Next.js hay Prisma)
 * để dùng chung cho API, server component và script CLI.
 */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;

function normalizePassword(password: string): string {
  // Chuẩn hóa Unicode để cùng một mật khẩu gõ trên các thiết bị khác nhau cho cùng kết quả
  return password.normalize("NFKC");
}

/** Băm mật khẩu bằng scrypt với salt ngẫu nhiên. Định dạng lưu: scrypt$<salt hex>$<hash hex> */
export function hashPassword(password: string): string {
  const salt = randomBytes(SCRYPT_SALT_BYTES).toString("hex");
  const derived = scryptSync(normalizePassword(password), salt, SCRYPT_KEY_LENGTH);
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

/** So sánh mật khẩu với chuỗi đã băm (constant-time) */
export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const parts = storedHash.split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return false;
    const [, salt, hashHex] = parts;
    if (!salt || !hashHex) return false;
    const expected = Buffer.from(hashHex, "hex");
    if (expected.length === 0) return false;
    const actual = scryptSync(normalizePassword(password), salt, expected.length);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

// Bộ ký tự tránh các ký tự dễ nhìn nhầm: 0/O, 1/l/I
const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** Sinh mật khẩu ngẫu nhiên mạnh, định dạng XXXX-XXXX-XXXX (12 ký tự) */
export function generatePassword(groups = 3, groupLength = 4): string {
  const parts: string[] = [];
  for (let g = 0; g < groups; g++) {
    let part = "";
    for (let i = 0; i < groupLength; i++) {
      part += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
    }
    parts.push(part);
  }
  return parts.join("-");
}

/** Trả về thông báo lỗi (tiếng Việt) nếu mật khẩu không đạt yêu cầu, hoặc null nếu hợp lệ */
export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Mật khẩu mới phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Mật khẩu mới không được vượt quá ${MAX_PASSWORD_LENGTH} ký tự.`;
  }
  if (!/[A-Za-z]/.test(password)) {
    return "Mật khẩu mới phải có ít nhất 1 chữ cái.";
  }
  if (!/[0-9]/.test(password)) {
    return "Mật khẩu mới phải có ít nhất 1 chữ số.";
  }
  if (/\s/.test(password)) {
    return "Mật khẩu mới không được chứa khoảng trắng.";
  }
  return null;
}

/** Sinh token phiên đăng nhập ngẫu nhiên 256-bit */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Băm token phiên bằng SHA-256 để lưu DB (không lưu token gốc) */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
