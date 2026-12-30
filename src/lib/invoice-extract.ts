/**
 * Trích xuất thông tin xuất hóa đơn từ ghi chú / thuộc tính đơn hàng
 * (Haravan `note`, `note_attributes`, website `txtGhiChu`).
 *
 * Ví dụ ghi chú khách nhập:
 *   "Xuất hóa đơn công ty: Công ty TNHH ABC, MST: 0312345678, email: ketoan@abc.vn"
 *   "MST 0101234567-001 - Công ty CP XYZ"
 */

export interface ExtractedInvoiceInfo {
  companyName: string | null;
  taxCode: string | null;
  email: string | null;
}

function cleanValue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw
    .replace(/^[\s:：\-–—]+/, "")
    .replace(/[\s,;|.]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return v || null;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const TAX_CODE_RE =
  /(?:mã\s*số\s*thuế|ma\s*so\s*thue|mst|tax\s*(?:code|id|number)|mã\s*st)\s*(?:[:：\-–—]\s*|\s+)?(\d{10}(?:[-\s]?\d{3})?)/i;
const COMPANY_LABEL_RE =
  /(?:tên\s*(?:công\s*ty|doanh\s*nghiệp|đơn\s*vị)|công\s*ty|cty|doanh\s*nghiệp|đơn\s*vị\s*mua\s*hàng)\s*(?:[:：\-–—]\s*|\s+)?([^\n\r,;|]+)/i;
const COMPANY_HINT_RE = /(?:công\s*ty|cty|tnhh|cp\b|cổ\s*phần|doanh\s*nghiệp)/i;

function extractCompanyFromLine(line: string): string | null {
  const labeled = line.match(COMPANY_LABEL_RE);
  if (!labeled) return null;
  let candidate = labeled[1] || "";
  // "Công ty CP XYZ" bị regex tách "Công ty" thành nhãn → ghép lại đầy đủ tên công ty
  const prefix = labeled[0].slice(0, labeled[0].length - labeled[1].length).trim();
  if (
    /^(?:công\s*ty|cty|doanh\s*nghiệp)\s*[:：\-–—]?$/i.test(prefix) &&
    !/^(?:công\s*ty|cty|doanh\s*nghiệp)\b/i.test(candidate.trim())
  ) {
    candidate = `${prefix.replace(/[:：\-–—]+$/, "").trim()} ${candidate.trim()}`;
  }
  // Cắt tại các nhãn khác nếu khách nhập liền một dòng (MST, địa chỉ, email, SĐT...)
  candidate = candidate
    .split(/\s*[|;,]\s*/)[0]
    .replace(
      /\s+(?:mst|mã\s*số\s*thuế|ma\s*so\s*thue|địa\s*chỉ|dia\s*chi|email|e-mail|sđt|điện\s*thoại|tel|phone)\s*[:：\-–—]?\s*.*$/i,
      ""
    );
  candidate = cleanValue(candidate) || "";
  const looksLikeCompany =
    candidate.length >= 3 &&
    (COMPANY_HINT_RE.test(candidate) || labeled[0].toLowerCase().includes("tên"));
  return looksLikeCompany ? candidate : null;
}

export function extractInvoiceInfoFromText(text: string | null | undefined): ExtractedInvoiceInfo {
  const result: ExtractedInvoiceInfo = { companyName: null, taxCode: null, email: null };
  if (!text) return result;
  const normalized = String(text).replace(/\r\n?/g, "\n");

  const taxMatch = normalized.match(TAX_CODE_RE);
  if (taxMatch?.[1]) {
    result.taxCode = taxMatch[1].replace(/\s+/g, "");
  }

  const emailMatch = normalized.match(EMAIL_RE);
  if (emailMatch?.[0]) {
    result.email = emailMatch[0].trim().toLowerCase();
  }

  // Ưu tiên dòng có nhãn "Tên công ty/Công ty"; sau đó dòng có từ khóa công ty + dấu hiệu hóa đơn
  const lines = normalized
    .split(/[\n;|]+/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    const company = extractCompanyFromLine(line);
    if (company) {
      result.companyName = company;
      break;
    }
  }
  if (!result.companyName) {
    const invoiceLine = lines.find(
      (line) => COMPANY_HINT_RE.test(line) && /hóa\s*đơn|hoá\s*đơn|invoice|vat|thuế/i.test(normalized)
    );
    if (invoiceLine) {
      const inline = invoiceLine.match(
        /((?:công\s*ty|cty|doanh\s*nghiệp)[^\n\r,;|]*)/i
      );
      const candidate = cleanValue(inline?.[1]);
      if (candidate && candidate.length >= 3) result.companyName = candidate;
    }
  }

  return result;
}

export function hasExtractedInvoiceInfo(info: ExtractedInvoiceInfo): boolean {
  return Boolean(info.companyName || info.taxCode || info.email);
}
