"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  Hash,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Printer,
  Receipt,
  RotateCcw,
  Save,
  Search,
  User,
  X,
} from "lucide-react";
import type { SerializedOrder } from "@/components/OrdersDashboard";
import type { TaxLookupCandidate } from "@/lib/tax-lookup";
import {
  buildInvoiceData,
  formatInvoiceMoney,
  getAutoInvoiceBuyerType,
  getInvoiceSourceLabel,
  type InvoiceBuyerType,
  type InvoiceData,
} from "@/lib/invoice";

interface Props {
  order: SerializedOrder;
  onClose: () => void;
  onSaved: (order: SerializedOrder) => void;
}

const OVERRIDE_KEYS = [
  "invoiceBuyerType",
  "invoiceBuyerName",
  "invoiceTaxCode",
  "invoiceContractNumber",
  "invoicePhone",
  "invoiceEmail",
  "invoiceAddress",
] as const;

type OverrideKey = (typeof OVERRIDE_KEYS)[number];

function toDateInputValue(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function todayDateInputValue(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function autoNameFor(order: SerializedOrder, type: InvoiceBuyerType): string {
  if (type === "CORPORATE") {
    return order.companyName?.trim() || order.customerName?.trim() || "";
  }
  return order.customerName?.trim() || "";
}

function autoTaxFor(order: SerializedOrder, type: InvoiceBuyerType): string {
  return type === "CORPORATE" ? order.taxCode?.trim() || "" : "";
}

function autoContractFor(order: SerializedOrder, type: InvoiceBuyerType): string {
  return type === "CORPORATE" ? order.contractNumber?.trim() || "" : "";
}

function effectiveTypeFor(order: SerializedOrder): InvoiceBuyerType {
  if (order.invoiceBuyerType === "CORPORATE" || order.invoiceBuyerType === "RETAIL") {
    return order.invoiceBuyerType;
  }
  return getAutoInvoiceBuyerType(order);
}

/** Giá trị nhập tay: trùng với dữ liệu tự động hoặc để trống thì coi như dùng tự động (null) */
function toOverride(current: string, autoValue: string): string | null {
  const v = current.trim();
  if (!v) return null;
  return v === autoValue.trim() ? null : v;
}

function buildPrintHtml(data: InvoiceData): string {
  const itemRows = data.lines
    .map((line) => {
      const sub =
        line.setItems.length > 0
          ? `<div class="sub">Gồm: ${escapeHtml(line.setItems.join(", "))}</div>`
          : "";
      return `<tr>
        <td class="center">${line.stt}</td>
        <td><strong>${escapeHtml(line.name)}</strong>${sub}</td>
        <td class="center">${line.quantity}</td>
        <td class="right">${line.price > 0 ? escapeHtml(formatInvoiceMoney(line.price)) : "—"}</td>
        <td class="right">${line.amount > 0 ? escapeHtml(formatInvoiceMoney(line.amount)) : "—"}</td>
      </tr>`;
    })
    .join("");

  const buyerRows = [
    data.kind === "VAT"
      ? `<div class="row"><span class="k">Đơn vị mua hàng:</span><span class="v">${escapeHtml(
          data.buyer.name || "—"
        )}</span></div>
         <div class="row"><span class="k">Mã số thuế:</span><span class="v">${escapeHtml(
           data.buyer.taxCode || "—"
         )}</span></div>`
      : `<div class="row"><span class="k">Họ và tên người mua:</span><span class="v">${escapeHtml(
          data.buyer.name || "—"
        )}</span></div>`,
    data.kind === "VAT"
      ? `<div class="row"><span class="k">Người liên hệ:</span><span class="v">${escapeHtml(
          data.buyer.contactName || "—"
        )}</span></div>`
      : "",
    `<div class="row"><span class="k">Điện thoại:</span><span class="v">${escapeHtml(
      data.buyer.phone || "—"
    )}</span></div>`,
    `<div class="row"><span class="k">Email nhận hóa đơn:</span><span class="v">${escapeHtml(
      data.buyer.email || "—"
    )}</span></div>`,
    `<div class="row"><span class="k">Địa chỉ:</span><span class="v">${escapeHtml(
      data.buyer.address || "—"
    )}</span></div>`,
    data.buyer.contractNumber
      ? `<div class="row"><span class="k">Số hợp đồng:</span><span class="v">${escapeHtml(
          data.buyer.contractNumber
        )}</span></div>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(data.title)} - ${escapeHtml(data.orderCode)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; font-size: 12px; line-height: 1.45; margin: 0; }
  .page { max-width: 190mm; margin: 0 auto; }
  .head { text-align: center; border-bottom: 2px solid #7a1f2b; padding-bottom: 10px; margin-bottom: 14px; }
  .company { font-size: 13px; font-weight: 700; color: #7a1f2b; text-transform: uppercase; }
  .brand { font-size: 11px; color: #475569; margin-top: 2px; }
  .title { font-size: 19px; font-weight: 800; margin-top: 10px; letter-spacing: 0.4px; }
  .meta { margin-top: 6px; font-size: 11.5px; color: #334155; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; }
  .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 9px 11px; }
  .box h3 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #7a1f2b; }
  .row { display: flex; gap: 6px; margin: 2px 0; font-size: 11.5px; }
  .k { color: #64748b; min-width: 108px; flex-shrink: 0; }
  .v { font-weight: 600; word-break: break-word; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 8px; vertical-align: top; }
  th { background: #f8f1e4; color: #7a1f2b; font-size: 11px; text-transform: uppercase; }
  .center { text-align: center; }
  .right { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .sub { font-size: 10.5px; color: #64748b; margin-top: 2px; font-weight: 400; }
  .totals { margin-top: 10px; margin-left: auto; width: 60%; }
  .totals .line { display: flex; justify-content: space-between; padding: 3px 0; font-size: 12px; }
  .totals .grand { border-top: 2px solid #7a1f2b; margin-top: 4px; padding-top: 6px; font-size: 14px; font-weight: 800; color: #7a1f2b; }
  .note { margin-top: 10px; border: 1px dashed #cbd5e1; border-radius: 8px; padding: 8px 10px; font-size: 11.5px; white-space: pre-line; }
  .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 28px; text-align: center; font-size: 11.5px; }
  .signatures .role { font-weight: 700; }
  .signatures .hint { color: #64748b; font-style: italic; font-size: 10.5px; margin-top: 2px; }
  .sign-space { height: 64px; }
  .footer { margin-top: 16px; text-align: center; font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 6px; }
</style>
</head>
<body>
  <div class="page">
    <div class="head">
      <div class="company">${escapeHtml(data.seller.companyName)}</div>
      <div class="brand">${escapeHtml(data.seller.brandName)} • ${escapeHtml(
    data.seller.address
  )}</div>
      <div class="title">${escapeHtml(data.title)}</div>
      <div class="meta">
        Số hóa đơn: <strong>${escapeHtml(
          data.invoiceNumber || data.suggestedInvoiceNumber
        )}</strong>
        &nbsp;•&nbsp; Ngày lập: <strong>${escapeHtml(data.createdAtLabel)}</strong>
        &nbsp;•&nbsp; Mã đơn: <strong>${escapeHtml(data.orderCode)}</strong>
      </div>
      <div class="meta">
        Trạng thái: <strong>${data.issued ? "Đã xuất hóa đơn" : "Chưa xuất hóa đơn"}</strong>
        ${data.issuedAtLabel ? ` • Ngày xuất: <strong>${escapeHtml(data.issuedAtLabel)}</strong>` : ""}
      </div>
    </div>

    <div class="grid">
      <div class="box">
        <h3>Bên bán</h3>
        <div class="row"><span class="k">Đơn vị bán:</span><span class="v">${escapeHtml(
          data.seller.companyName
        )}</span></div>
        <div class="row"><span class="k">Thương hiệu:</span><span class="v">${escapeHtml(
          data.seller.brandName
        )}</span></div>
        <div class="row"><span class="k">Địa chỉ:</span><span class="v">${escapeHtml(
          data.seller.address
        )}</span></div>
      </div>
      <div class="box">
        <h3>Bên mua (${escapeHtml(data.kindLabel)})</h3>
        ${buyerRows || `<div class="row"><span class="v">—</span></div>`}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:34px">STT</th>
          <th>Tên sản phẩm / dịch vụ</th>
          <th style="width:48px">SL</th>
          <th style="width:95px">Đơn giá</th>
          <th style="width:110px">Thành tiền</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows || `<tr><td colspan="5" class="center">Chưa có thông tin sản phẩm</td></tr>`}
      </tbody>
    </table>

    <div class="totals">
      <div class="line"><span>Tổng tiền hàng</span><span><strong>${escapeHtml(
        formatInvoiceMoney(data.subtotal)
      )}</strong></span></div>
      <div class="line"><span>Đã cọc / đã thu</span><span>${escapeHtml(
        formatInvoiceMoney(data.depositAmount)
      )}</span></div>
      <div class="line"><span>Còn phải thu</span><span>${escapeHtml(
        formatInvoiceMoney(data.remainingAmount)
      )}</span></div>
      <div class="line grand"><span>Tổng tiền thanh toán</span><span>${escapeHtml(
        formatInvoiceMoney(data.totalAmount)
      )}</span></div>
      <div class="line"><span>Trạng thái thanh toán</span><span>${escapeHtml(
        data.paymentStatusLabel
      )}</span></div>
    </div>

    ${
      data.notes
        ? `<div class="note"><strong>Ghi chú:</strong> ${escapeHtml(data.notes)}</div>`
        : ""
    }
    ${
      data.deliveryNote
        ? `<div class="note"><strong>Lưu ý giao hàng:</strong> ${escapeHtml(
            data.deliveryNote
          )}</div>`
        : ""
    }

    <div class="signatures">
      <div>
        <div class="role">Người mua hàng</div>
        <div class="hint">(Ký, ghi rõ họ tên)</div>
        <div class="sign-space"></div>
      </div>
      <div>
        <div class="role">Người bán hàng</div>
        <div class="hint">(Ký, đóng dấu)</div>
        <div class="sign-space"></div>
      </div>
    </div>

    <div class="footer">
      Thông tin được lấy tự động từ đơn hàng ${escapeHtml(data.orderCode)} trên hệ thống ${escapeHtml(
    data.seller.brandName
  )} Order Hub.
    </div>
  </div>
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 250); };</script>
</body>
</html>`;
}

export default function OrderInvoiceModal({ order, onClose, onSaved }: Props) {
  const autoType = useMemo(() => getAutoInvoiceBuyerType(order), [order]);
  const initialType = effectiveTypeFor(order);

  const [issued, setIssued] = useState(order.vatIssued);
  const [invoiceNumber, setInvoiceNumber] = useState(order.invoiceNumber || "");
  const [invoiceDate, setInvoiceDate] = useState(
    toDateInputValue(order.invoiceIssuedAt) || (order.vatIssued ? todayDateInputValue() : "")
  );
  const [buyerType, setBuyerType] = useState<InvoiceBuyerType>(initialType);
  const [buyerName, setBuyerName] = useState(
    order.invoiceBuyerName || autoNameFor(order, initialType)
  );
  const [taxCode, setTaxCode] = useState(
    order.invoiceTaxCode || autoTaxFor(order, initialType)
  );
  const [contractNumber, setContractNumber] = useState(
    order.invoiceContractNumber || autoContractFor(order, initialType)
  );
  const [phone, setPhone] = useState(order.invoicePhone || order.phone || "");
  const [email, setEmail] = useState(order.invoiceEmail || order.customerEmail || "");
  const [address, setAddress] = useState(order.invoiceAddress || order.address || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  // Tra cứu MST tự động theo tên công ty
  const [taxLookupLoading, setTaxLookupLoading] = useState(false);
  const [taxCandidates, setTaxCandidates] = useState<TaxLookupCandidate[]>([]);
  const [taxLookupMessage, setTaxLookupMessage] = useState<string | null>(null);
  const [taxLookupError, setTaxLookupError] = useState<string | null>(null);
  const lastAutoLookupRef = useRef<string | null>(null);
  const taxLookupInFlightRef = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saving, onClose]);

  const autoName = autoNameFor(order, buyerType);
  const autoTax = autoTaxFor(order, buyerType);
  const autoContract = autoContractFor(order, buyerType);
  const autoPhone = order.phone?.trim() || "";
  const autoEmail = order.customerEmail?.trim() || "";
  const autoAddress = order.address?.trim() || "";

  // Giá trị nhập tay thực tế sẽ gửi lên server (null = dùng dữ liệu tự động)
  const localOverrides = useMemo<Record<OverrideKey, string | null>>(
    () => ({
      invoiceBuyerType: buyerType !== autoType ? buyerType : null,
      invoiceBuyerName: toOverride(buyerName, autoName),
      invoiceTaxCode: toOverride(taxCode, autoTax),
      invoiceContractNumber: toOverride(contractNumber, autoContract),
      invoicePhone: toOverride(phone, autoPhone),
      invoiceEmail: toOverride(email, autoEmail),
      invoiceAddress: toOverride(address, autoAddress),
    }),
    [
      buyerType,
      autoType,
      buyerName,
      autoName,
      taxCode,
      autoTax,
      contractNumber,
      autoContract,
      phone,
      autoPhone,
      email,
      autoEmail,
      address,
      autoAddress,
    ]
  );

  const previewOrder = useMemo<SerializedOrder>(() => {
    const normalizedDate = invoiceDate ? new Date(`${invoiceDate}T00:00:00`) : null;
    return {
      ...order,
      ...localOverrides,
      vatIssued: issued,
      invoiceNumber: invoiceNumber.trim() || null,
      invoiceIssuedAt:
        issued && normalizedDate && !isNaN(normalizedDate.getTime())
          ? normalizedDate.toISOString()
          : null,
    };
  }, [order, localOverrides, issued, invoiceNumber, invoiceDate]);

  const data = useMemo(() => buildInvoiceData(previewOrder), [previewOrder]);
  const sourceLabel = getInvoiceSourceLabel(order.source);

  function syncStatesFromOrder(updated: SerializedOrder) {
    const nextType = effectiveTypeFor(updated);
    setBuyerType(nextType);
    setBuyerName(updated.invoiceBuyerName || autoNameFor(updated, nextType));
    setTaxCode(updated.invoiceTaxCode || autoTaxFor(updated, nextType));
    setContractNumber(updated.invoiceContractNumber || autoContractFor(updated, nextType));
    setPhone(updated.invoicePhone || updated.phone || "");
    setEmail(updated.invoiceEmail || updated.customerEmail || "");
    setAddress(updated.invoiceAddress || updated.address || "");
    setIssued(updated.vatIssued);
    setInvoiceNumber(updated.invoiceNumber || "");
    setInvoiceDate(
      toDateInputValue(updated.invoiceIssuedAt) ||
        (updated.vatIssued ? todayDateInputValue() : "")
    );
  }

  function handleTypeChange(next: InvoiceBuyerType) {
    if (next === buyerType) return;
    setBuyerType(next);
    // Trường nào đang là dữ liệu tự động của loại cũ thì đổi theo dữ liệu tự động của loại mới
    setBuyerName((prev) => {
      const v = prev.trim();
      return !v || v === autoNameFor(order, buyerType).trim()
        ? autoNameFor(order, next)
        : prev;
    });
    setTaxCode((prev) => {
      const v = prev.trim();
      return !v || v === autoTaxFor(order, buyerType).trim() ? autoTaxFor(order, next) : prev;
    });
    setContractNumber((prev) => {
      const v = prev.trim();
      return !v || v === autoContractFor(order, buyerType).trim()
        ? autoContractFor(order, next)
        : prev;
    });
  }

  function handleResetAuto() {
    setBuyerType(autoType);
    setBuyerName(autoNameFor(order, autoType));
    setTaxCode(autoTaxFor(order, autoType));
    setContractNumber(autoContractFor(order, autoType));
    setPhone(order.phone || "");
    setEmail(order.customerEmail || "");
    setAddress(order.address || "");
    setTaxCandidates([]);
    setTaxLookupMessage(null);
    setTaxLookupError(null);
    lastAutoLookupRef.current = null;
    setSavedMessage("Đã khôi phục toàn bộ thông tin bên mua theo dữ liệu tự động từ đơn hàng.");
    setError(null);
  }

  function applyTaxCandidate(candidate: TaxLookupCandidate) {
    setTaxCode(candidate.taxCode);
    // Chỉ tự điền địa chỉ khi ô địa chỉ đang trống hoặc vẫn đang dùng địa chỉ tự động của đơn
    setAddress((prev) => {
      const cur = prev.trim();
      if ((!cur || cur === autoAddress) && candidate.address) return candidate.address;
      return prev;
    });
    setTaxCandidates([]);
    setTaxLookupError(null);
    setTaxLookupMessage(
      `Đã điền mã số thuế ${candidate.taxCode} – ${candidate.name}${
        candidate.status ? ` (${candidate.status})` : ""
      }.`
    );
  }

  async function runTaxLookup(force = false) {
    const name = buyerName.trim();
    if (name.length < 2) {
      if (force) {
        setTaxLookupError("Vui lòng nhập tên công ty trước khi tra mã số thuế.");
        setTaxLookupMessage(null);
      }
      return;
    }
    const lookupKey = name.toLowerCase();
    if (!force && lastAutoLookupRef.current === lookupKey) return;
    if (taxLookupInFlightRef.current) return;
    lastAutoLookupRef.current = lookupKey;
    taxLookupInFlightRef.current = true;

    setTaxLookupLoading(true);
    setTaxLookupError(null);
    setTaxLookupMessage(null);
    setTaxCandidates([]);
    try {
      const res = await fetch(`/api/tax-lookup?name=${encodeURIComponent(name)}`, {
        method: "GET",
        cache: "no-store",
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      const body = (await res.json().catch(() => ({}))) as {
        results?: TaxLookupCandidate[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(body.error || "Không thể tra cứu mã số thuế lúc này.");
      }
      const results = body.results || [];
      if (results.length === 0) {
        setTaxCandidates([]);
        setTaxLookupMessage(
          "Không tìm thấy mã số thuế phù hợp với tên công ty này. Bạn có thể kiểm tra lại tên hoặc nhập MST thủ công."
        );
        return;
      }
      const [top, second] = results;
      const clearlyBest = results.length === 1 || top.score - (second?.score ?? 0) >= 0.15;
      if (clearlyBest && top.score >= 0.85) {
        applyTaxCandidate(top);
      } else {
        setTaxCandidates(results);
        setTaxLookupMessage(
          `Tìm thấy ${results.length} doanh nghiệp phù hợp — chọn đúng đơn vị bên dưới để điền mã số thuế.`
        );
      }
    } catch (err) {
      lastAutoLookupRef.current = null;
      setTaxLookupError(
        err instanceof Error ? err.message : "Không thể tra cứu mã số thuế lúc này."
      );
    } finally {
      taxLookupInFlightRef.current = false;
      setTaxLookupLoading(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSavedMessage(null);
    try {
      const patch: Record<string, unknown> = {};
      if (issued !== order.vatIssued) patch.vatIssued = issued;
      const nextNumber = invoiceNumber.trim() || null;
      if (nextNumber !== (order.invoiceNumber || null)) patch.invoiceNumber = nextNumber;
      const nextDateIso =
        issued && invoiceDate ? new Date(`${invoiceDate}T00:00:00`).toISOString() : null;
      const existingDateInput = toDateInputValue(order.invoiceIssuedAt);
      if (issued && invoiceDate !== existingDateInput) patch.invoiceIssuedAt = nextDateIso;
      if (!issued && order.invoiceIssuedAt) patch.invoiceIssuedAt = null;
      for (const key of OVERRIDE_KEYS) {
        const nextVal = localOverrides[key];
        const prevVal = (order[key] ?? null) as string | null;
        if ((nextVal ?? null) !== (prevVal ?? null)) patch[key] = nextVal;
      }

      if (Object.keys(patch).length === 0) {
        setSavedMessage("Thông tin hóa đơn không có thay đổi.");
        return;
      }

      const res = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      const body = (await res.json().catch(() => ({}))) as {
        order?: SerializedOrder;
        error?: string;
      };
      if (!res.ok || !body.order) {
        throw new Error(body.error || "Không thể lưu thông tin xuất hóa đơn.");
      }
      onSaved(body.order);
      syncStatesFromOrder(body.order);
      setSavedMessage("Đã lưu thông tin xuất hóa đơn.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu thông tin xuất hóa đơn.");
    } finally {
      setSaving(false);
    }
  }

  function handlePrint() {
    const printWindow = window.open("", "_blank", "width=920,1200");
    if (!printWindow) {
      setError("Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép popup rồi thử lại.");
      return;
    }
    printWindow.document.open();
    printWindow.document.write(buildPrintHtml(data));
    printWindow.document.close();
    printWindow.focus();
  }

  const inputCls =
    "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-rose-400 focus:ring-2 focus:ring-rose-100";

  const fieldBadge = (isManual: boolean) =>
    isManual
      ? "rounded bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-amber-800"
      : "rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-slate-500";

  const labelCls =
    "mb-1 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500";

  const manualName = buyerName.trim() !== autoName.trim() && buyerName.trim() !== "";
  const manualTax =
    buyerType === "CORPORATE" && taxCode.trim() !== autoTax.trim() && taxCode.trim() !== "";
  const manualContract =
    buyerType === "CORPORATE" &&
    contractNumber.trim() !== autoContract.trim() &&
    contractNumber.trim() !== "";
  const manualPhone = phone.trim() !== autoPhone && phone.trim() !== "";
  const manualEmail = email.trim() !== autoEmail && email.trim() !== "";
  const manualAddress = address.trim() !== autoAddress && address.trim() !== "";
  const manualType = buyerType !== autoType;
  const hasAnyManual =
    manualName ||
    manualTax ||
    manualContract ||
    manualPhone ||
    manualEmail ||
    manualAddress ||
    manualType;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="invoice-modal-title"
        className="flex max-h-[96vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl bg-slate-50 shadow-2xl sm:rounded-2xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-rose-50 via-white to-amber-50 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-rose-700">
              Xuất hóa đơn tự động
            </p>
            <h2
              id="invoice-modal-title"
              className="mt-0.5 flex flex-wrap items-center gap-2 text-lg font-extrabold tracking-tight text-slate-900"
            >
              <Receipt className="h-5 w-5 text-rose-600" />
              {data.title}
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {order.orderCode}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                  data.kind === "VAT"
                    ? "bg-amber-100 text-amber-800"
                    : "bg-sky-50 text-sky-700"
                }`}
              >
                {data.kindLabel}
              </span>
            </h2>
            <p className="mt-1 text-[11px] text-slate-500">
              Tự động lấy từ <strong className="text-slate-700">{sourceLabel}</strong>; trường nào
              nền tảng không có, bạn nhập tay ngay bên dưới (dữ liệu nhập tay được ưu tiên lưu lại).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng thông tin xuất hóa đơn"
            className="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="orders-scroll flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Form thông tin xuất hóa đơn */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded-full bg-rose-50 px-2 py-0.5 font-bold text-rose-700">
                  Nguồn: {sourceLabel}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 font-semibold ${
                    hasAnyManual
                      ? "bg-amber-100 text-amber-800"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {hasAnyManual ? "Có thông tin nhập tay" : "Đang dùng dữ liệu tự động"}
                </span>
              </div>
              <button
                type="button"
                onClick={handleResetAuto}
                disabled={saving}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RotateCcw className="h-3 w-3" />
                Khôi phục dữ liệu tự động
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {/* Loại hóa đơn */}
              <div className="sm:col-span-2">
                <span className={labelCls}>
                  <span>Loại hóa đơn</span>
                  <span className={fieldBadge(manualType)}>
                    {manualType ? "Nhập tay" : "Tự động"}
                  </span>
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(["RETAIL", "CORPORATE"] as InvoiceBuyerType[]).map((type) => {
                    const active = buyerType === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => handleTypeChange(type)}
                        disabled={saving}
                        className={`cursor-pointer rounded-lg border px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                          active
                            ? type === "CORPORATE"
                              ? "border-amber-300 bg-amber-50 text-amber-800"
                              : "border-sky-300 bg-sky-50 text-sky-700"
                            : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                        }`}
                      >
                        {type === "CORPORATE" ? "Doanh nghiệp (GTGT)" : "Khách lẻ"}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block">
                <span className={labelCls}>
                  <span className="flex items-center gap-1.5">
                    <Hash className="h-3.5 w-3.5" /> Số hóa đơn
                  </span>
                </span>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder={data.suggestedInvoiceNumber}
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className={labelCls}>
                  <span className="flex items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5" /> Ngày xuất hóa đơn
                  </span>
                </span>
                <input
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  disabled={!issued}
                  className={`${inputCls} disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400`}
                />
              </label>

              <label className="block sm:col-span-2">
                <span className={labelCls}>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-flex h-3.5 w-3.5 items-center justify-center">
                      {buyerType === "CORPORATE" ? (
                        <Building2 className="h-3.5 w-3.5" />
                      ) : (
                        <User className="h-3.5 w-3.5" />
                      )}
                    </span>
                    {buyerType === "CORPORATE" ? "Đơn vị mua hàng" : "Họ tên người mua"}
                  </span>
                  <span className={fieldBadge(manualName)}>
                    {manualName ? "Nhập tay" : "Tự động"}
                  </span>
                </span>
                <input
                  type="text"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  onBlur={() => {
                    if (buyerType === "CORPORATE" && !taxCode.trim()) void runTaxLookup(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && buyerType === "CORPORATE") {
                      e.preventDefault();
                      void runTaxLookup(true);
                    }
                  }}
                  placeholder={
                    buyerType === "CORPORATE" ? "Tên công ty / doanh nghiệp" : "Họ tên khách hàng"
                  }
                  className={inputCls}
                />
                {buyerType === "CORPORATE" && (
                  <span className="mt-1 block text-[10.5px] leading-snug text-slate-400">
                    Nhập tên công ty rồi bấm “Tra MST” (hoặc rời ô) để tự điền mã số thuế.
                  </span>
                )}
              </label>

              {buyerType === "CORPORATE" && (
                <>
                  <div className="block">
                    <span className={labelCls}>
                      <span>Mã số thuế</span>
                      <span className={fieldBadge(manualTax)}>
                        {manualTax ? "Nhập tay" : "Tự động"}
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={taxCode}
                        onChange={(e) => setTaxCode(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void runTaxLookup(true);
                          }
                        }}
                        placeholder="VD: 0312345678"
                        className={inputCls}
                      />
                      <button
                        type="button"
                        onClick={() => void runTaxLookup(true)}
                        disabled={taxLookupLoading || buyerName.trim().length < 2}
                        title="Tra mã số thuế theo tên công ty"
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-bold text-rose-700 transition hover:border-rose-300 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {taxLookupLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Search className="h-3.5 w-3.5" />
                        )}
                        {taxLookupLoading ? "Đang tra..." : "Tra MST"}
                      </button>
                    </div>
                    {taxLookupError && (
                      <p className="mt-1.5 flex items-start gap-1 rounded-md bg-rose-50 px-2 py-1.5 text-[11px] font-medium text-rose-700">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                        {taxLookupError}
                      </p>
                    )}
                    {!taxLookupError && taxLookupMessage && (
                      <p
                        className={`mt-1.5 text-[11px] font-medium ${
                          taxCandidates.length > 0 || taxLookupMessage.startsWith("Không tìm thấy")
                            ? "text-amber-800"
                            : "text-emerald-700"
                        }`}
                      >
                        {taxLookupMessage}
                      </p>
                    )}
                    {taxCandidates.length > 0 && (
                      <div className="mt-1.5 max-h-56 space-y-1 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/40 p-1.5">
                        {taxCandidates.map((c) => (
                          <button
                            key={c.taxCode}
                            type="button"
                            onClick={() => applyTaxCandidate(c)}
                            className="block w-full cursor-pointer rounded-md border border-transparent bg-white px-2.5 py-1.5 text-left transition hover:border-amber-300 hover:bg-amber-50"
                          >
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px]">
                              <strong className="font-bold text-rose-700">{c.taxCode}</strong>
                              <span className="font-semibold text-slate-800">{c.name}</span>
                            </span>
                            {(c.address || c.status) && (
                              <span className="mt-0.5 block text-[10.5px] leading-snug text-slate-500">
                                {[c.address, c.status].filter(Boolean).join(" · ")}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <label className="block">
                    <span className={labelCls}>
                      <span>Số hợp đồng</span>
                      <span className={fieldBadge(manualContract)}>
                        {manualContract ? "Nhập tay" : "Tự động"}
                      </span>
                    </span>
                    <input
                      type="text"
                      value={contractNumber}
                      onChange={(e) => setContractNumber(e.target.value)}
                      placeholder="Số hợp đồng (nếu có)"
                      className={inputCls}
                    />
                  </label>
                </>
              )}

              <label className="block">
                <span className={labelCls}>
                  <span className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5" /> Điện thoại
                  </span>
                  <span className={fieldBadge(manualPhone)}>
                    {manualPhone ? "Nhập tay" : "Tự động"}
                  </span>
                </span>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Số điện thoại"
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className={labelCls}>
                  <span className="flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5" /> Email nhận hóa đơn
                  </span>
                  <span className={fieldBadge(manualEmail)}>
                    {manualEmail ? "Nhập tay" : "Tự động"}
                  </span>
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ten@congty.com"
                  className={inputCls}
                />
              </label>

              <label className="block sm:col-span-2">
                <span className={labelCls}>
                  <span className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" /> Địa chỉ trên hóa đơn
                  </span>
                  <span className={fieldBadge(manualAddress)}>
                    {manualAddress ? "Nhập tay" : "Tự động"}
                  </span>
                </span>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Địa chỉ xuất hóa đơn"
                  className={inputCls}
                />
              </label>

              <div className="flex flex-col justify-end">
                <span className={labelCls}>
                  <span>Trạng thái xuất</span>
                </span>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={issued}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIssued(next);
                      if (next && !invoiceDate) setInvoiceDate(todayDateInputValue());
                      if (!next) setInvoiceDate("");
                    }}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  {issued ? "Đã xuất hóa đơn" : "Chưa xuất hóa đơn"}
                </label>
              </div>
            </div>

            {(error || savedMessage) && (
              <div className="mt-3">
                {error && (
                  <p className="flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {error}
                  </p>
                )}
                {savedMessage && (
                  <p className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {savedMessage}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Bản xem trước hóa đơn đầy đủ */}
          <section className="print-exact rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <div className="border-b-2 border-rose-800 pb-3 text-center">
              <div className="text-sm font-extrabold uppercase tracking-wide text-rose-800">
                {data.seller.companyName}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {data.seller.brandName} • {data.seller.address}
              </div>
              <div className="mt-2 text-lg font-extrabold tracking-tight text-slate-900">
                {data.title}
              </div>
              <div className="mt-1 text-[11px] text-slate-600">
                Số hóa đơn:{" "}
                <strong>{data.invoiceNumber || data.suggestedInvoiceNumber}</strong>
                {" · "}Ngày lập: <strong>{data.createdAtLabel}</strong>
                {" · "}Mã đơn: <strong>{data.orderCode}</strong>
              </div>
              <div className="mt-1 text-[11px] text-slate-600">
                Trạng thái:{" "}
                <strong className={data.issued ? "text-emerald-700" : "text-amber-700"}>
                  {data.issued ? "Đã xuất hóa đơn" : "Chưa xuất hóa đơn"}
                </strong>
                {data.issuedAtLabel ? ` · Ngày xuất: ${data.issuedAtLabel}` : ""}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-rose-700">
                  Bên bán
                </h3>
                <dl className="space-y-1.5 text-xs">
                  <div>
                    <dt className="text-slate-400">Đơn vị bán</dt>
                    <dd className="font-semibold text-slate-800">{data.seller.companyName}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Thương hiệu</dt>
                    <dd className="font-semibold text-slate-800">{data.seller.brandName}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Địa chỉ</dt>
                    <dd className="text-slate-700">{data.seller.address}</dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <h3 className="mb-2 flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wide text-rose-700">
                  <span className="inline-flex items-center gap-1.5">
                    {data.kind === "VAT" ? (
                      <Building2 className="h-3.5 w-3.5" />
                    ) : (
                      <User className="h-3.5 w-3.5" />
                    )}
                    Bên mua ({data.kindLabel})
                  </span>
                  <span className="rounded bg-white px-1.5 py-0.5 text-[9.5px] font-semibold normal-case tracking-normal text-slate-500">
                    {data.buyer.hasManualOverrides
                      ? "Tự động + nhập tay"
                      : `Tự động · ${data.buyer.sourceLabel}`}
                  </span>
                </h3>
                <dl className="space-y-1.5 text-xs">
                  {data.kind === "VAT" ? (
                    <>
                      <div>
                        <dt className="text-slate-400">Đơn vị mua hàng</dt>
                        <dd className="font-semibold text-slate-800">
                          {data.buyer.name || "—"}
                        </dd>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <dt className="text-slate-400">Mã số thuế</dt>
                          <dd className="font-semibold text-slate-800">
                            {data.buyer.taxCode || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">Số hợp đồng</dt>
                          <dd className="font-semibold text-slate-800">
                            {data.buyer.contractNumber || "—"}
                          </dd>
                        </div>
                      </div>
                      <div>
                        <dt className="text-slate-400">Người liên hệ</dt>
                        <dd className="text-slate-700">{data.buyer.contactName || "—"}</dd>
                      </div>
                    </>
                  ) : (
                    <div>
                      <dt className="text-slate-400">Họ và tên người mua</dt>
                      <dd className="font-semibold text-slate-800">{data.buyer.name || "—"}</dd>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <dt className="flex items-center gap-1 text-slate-400">
                        <Phone className="h-3 w-3" /> Điện thoại
                      </dt>
                      <dd className="font-semibold text-slate-800">
                        {data.buyer.phone || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="flex items-center gap-1 text-slate-400">
                        <Mail className="h-3 w-3" /> Email
                      </dt>
                      <dd className="break-all font-semibold text-slate-800">
                        {data.buyer.email || "—"}
                      </dd>
                    </div>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-slate-400">
                      <MapPin className="h-3 w-3" /> Địa chỉ
                    </dt>
                    <dd className="text-slate-700">{data.buyer.address || "—"}</dd>
                  </div>
                </dl>
              </div>
            </div>

            {/* Bảng hàng hóa */}
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-amber-50/80 text-[10.5px] uppercase tracking-wide text-rose-800">
                  <tr>
                    <th className="px-2.5 py-2 font-bold">STT</th>
                    <th className="px-2.5 py-2 font-bold">Tên sản phẩm / dịch vụ</th>
                    <th className="px-2.5 py-2 text-center font-bold">SL</th>
                    <th className="px-2.5 py-2 text-right font-bold">Đơn giá</th>
                    <th className="px-2.5 py-2 text-right font-bold">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.lines.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                        Chưa có thông tin sản phẩm trong đơn hàng.
                      </td>
                    </tr>
                  ) : (
                    data.lines.map((line) => (
                      <tr key={`${line.stt}-${line.name}`} className="align-top">
                        <td className="px-2.5 py-2.5 tabular-nums text-slate-500">{line.stt}</td>
                        <td className="px-2.5 py-2.5">
                          <div className="font-semibold text-slate-900">{line.name}</div>
                          {line.setItems.length > 0 && (
                            <div className="mt-1 text-[11px] leading-snug text-slate-500">
                              Gồm: {line.setItems.join(", ")}
                            </div>
                          )}
                          {line.extraNote && (
                            <div className="mt-0.5 text-[11px] text-amber-700">
                              {line.extraNote}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-semibold tabular-nums text-slate-700">
                          {line.quantity}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-700">
                          {line.price > 0 ? formatInvoiceMoney(line.price) : "—"}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-bold tabular-nums text-slate-900">
                          {line.amount > 0 ? formatInvoiceMoney(line.amount) : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {!data.hasStructuredPrice && data.lines.length > 0 && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
                Đơn cũ / nhập tay chưa lưu đơn giá từng sản phẩm — tổng tiền thanh toán bên dưới
                là số tiền chính xác của đơn hàng.
              </p>
            )}

            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="max-w-md space-y-2 text-xs">
                {data.notes && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                    <div className="font-semibold text-slate-500">Ghi chú đơn hàng</div>
                    <div className="mt-0.5 whitespace-pre-line text-slate-700">{data.notes}</div>
                  </div>
                )}
                {data.deliveryNote && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                    <div className="font-semibold text-slate-500">Lưu ý giao hàng</div>
                    <div className="mt-0.5 whitespace-pre-line text-slate-700">
                      {data.deliveryNote}
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                  <span>
                    Trạng thái đơn: <strong className="text-slate-700">{data.orderStatusLabel}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CreditCard className="h-3 w-3" />
                    Thanh toán:{" "}
                    <strong className="text-slate-700">{data.paymentStatusLabel}</strong>
                  </span>
                  {data.paymentDueDateLabel && (
                    <span>
                      Hạn thanh toán:{" "}
                      <strong className="text-slate-700">{data.paymentDueDateLabel}</strong>
                    </span>
                  )}
                  {data.salesRep && (
                    <span>
                      Sale: <strong className="text-slate-700">{data.salesRep}</strong>
                    </span>
                  )}
                </div>
              </div>

              <div className="w-full shrink-0 space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-sm sm:w-72">
                <div className="flex justify-between gap-3 text-xs">
                  <span className="text-slate-600">Tổng tiền hàng</span>
                  <span className="font-semibold tabular-nums text-slate-800">
                    {formatInvoiceMoney(data.subtotal)}
                  </span>
                </div>
                <div className="flex justify-between gap-3 text-xs">
                  <span className="text-slate-600">Đã cọc / đã thu</span>
                  <span className="font-semibold tabular-nums text-emerald-700">
                    {formatInvoiceMoney(data.depositAmount)}
                  </span>
                </div>
                <div className="flex justify-between gap-3 text-xs">
                  <span className="text-slate-600">Còn phải thu</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      data.remainingAmount > 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    {formatInvoiceMoney(data.remainingAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-1.5">
                  <span className="text-xs font-bold text-slate-700">Tổng tiền thanh toán</span>
                  <span className="text-base font-extrabold tabular-nums text-rose-700">
                    {formatInvoiceMoney(data.totalAmount)}
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-5">
          <p className="text-[11px] leading-snug text-slate-500">
            {data.issued ? (
              <>
                Hóa đơn đã được đánh dấu xuất
                {data.issuedAtLabel ? ` ngày ${data.issuedAtLabel}` : ""}
                {data.invoiceNumber ? ` · Số ${data.invoiceNumber}` : ""}.
              </>
            ) : (
              <>Chọn “Đã xuất hóa đơn” rồi bấm Lưu để ghi nhận trạng thái xuất hóa đơn.</>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={saving}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:border-rose-300 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Printer className="h-4 w-4" />
              In hóa đơn
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-700 px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? "Đang lưu..." : "Lưu thông tin"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
