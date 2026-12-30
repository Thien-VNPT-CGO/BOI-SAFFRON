"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  Gift,
  History,
  ImageOff,
  Loader2,
  Mail,
  MapPin,
  Package,
  Phone,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  StickyNote,
  Truck,
  User,
  Wallet,
  X,
} from "lucide-react";
import type { SerializedOrder } from "@/components/OrdersDashboard";
import OrderInvoiceModal from "@/components/OrderInvoiceModal";
import {
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
  SOURCE_LABELS,
  formatDateVN,
  formatFileSize,
  formatVND,
  getDeliveryUrgency,
} from "@/lib/constants";
import {
  parseItemsSummaryFallback,
  parseOrderItemsJson,
  type OrderItem,
} from "@/lib/order-items";
import { buildInvoiceData } from "@/lib/invoice";

interface OrderLogEntry {
  id: string;
  action: string;
  detail: string;
  actor: string;
  createdAt: string;
}

interface Props {
  order: SerializedOrder | null;
  busy: boolean;
  onClose: () => void;
  onConfirmCheck: () => Promise<boolean>;
  onUndoCheck: () => Promise<boolean>;
  /** Cập nhật lại đơn trong danh sách sau khi lưu thông tin xuất hóa đơn */
  onOrderPatched?: (order: SerializedOrder) => void;
}

function formatDateTimeVN(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

const URGENCY_META: Record<
  ReturnType<typeof getDeliveryUrgency>,
  { label: string; className: string }
> = {
  OVERDUE: { label: "Quá hạn giao", className: "bg-rose-50 text-rose-700 border-rose-200" },
  TODAY: { label: "Giao hôm nay", className: "bg-amber-50 text-amber-800 border-amber-200" },
  TOMORROW: { label: "Giao ngày mai", className: "bg-sky-50 text-sky-700 border-sky-200" },
  UPCOMING: { label: "Sắp tới", className: "bg-slate-50 text-slate-600 border-slate-200" },
  DONE: { label: "Hoàn tất", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  NONE: { label: "Chưa chốt ngày giao", className: "bg-slate-50 text-slate-500 border-slate-200" },
};

const LOG_ACTION_META: Record<string, { label: string; className: string }> = {
  CREATED: { label: "Tạo đơn", className: "bg-sky-50 text-sky-700 border-sky-200" },
  UPDATED: { label: "Cập nhật", className: "bg-amber-50 text-amber-800 border-amber-200" },
  CHECKED: { label: "Đã kiểm tra", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  UNCHECKED: { label: "Hoàn tác", className: "bg-slate-100 text-slate-600 border-slate-200" },
  FAKE_MARKED: { label: "Đơn ảo", className: "bg-slate-800 text-amber-200 border-slate-700" },
  FAKE_UNMARKED: { label: "Khôi phục", className: "bg-slate-100 text-slate-600 border-slate-200" },
  HARAVAN_SYNC: { label: "Haravan", className: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  WEBSITE_SYNC: { label: "Website", className: "bg-rose-50 text-rose-700 border-rose-200" },
  INVOICE_UPDATED: { label: "Hóa đơn", className: "bg-amber-50 text-amber-800 border-amber-200" },
};

function ProductImage({
  src,
  alt,
  size = "md",
}: {
  src: string | null;
  alt: string;
  size?: "sm" | "md";
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex shrink-0 flex-col items-center justify-center gap-0.5 border border-dashed border-slate-200 bg-slate-50 text-slate-400 ${
          size === "sm" ? "h-10 w-10 rounded-lg" : "h-16 w-16 rounded-xl"
        }`}
        title={src ? "Không tải được ảnh sản phẩm" : "Chưa có ảnh sản phẩm"}
      >
        <ImageOff className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
        {size === "md" && (
          <span className="text-[9px] font-medium leading-none">Chưa có ảnh</span>
        )}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`shrink-0 border border-slate-200 bg-slate-50 object-cover shadow-xs ${
        size === "sm" ? "h-10 w-10 rounded-lg" : "h-16 w-16 rounded-xl"
      }`}
    />
  );
}

/** Danh sách sản phẩm cấu thành của SET/COMBO (vd. SET THE BLOOM GIFT gồm 5 món bánh mứt) */
function SetItemsPanel({ item }: { item: OrderItem }) {
  const setItems = item.setItems || [];
  if (setItems.length === 0) return null;

  const fixedCount = setItems.filter((c) => c.fixed && !c.extra).length;
  const freeItems = setItems.filter((c) => !c.fixed && !c.extra);
  const extraItems = setItems.filter((c) => c.extra);
  const maxSlots = item.setMax && item.setMax > 0 ? item.setMax : 0;
  const neededFree = maxSlots > 0 ? Math.max(0, maxSlots - fixedCount) : 0;
  const extraQty = extraItems.reduce((s, c) => s + c.quantity, 0);
  const totalIncluded =
    (maxSlots > 0 ? maxSlots : fixedCount + freeItems.length) + extraQty;

  return (
    <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-2.5 sm:ml-[76px]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-800">
          <Gift className="h-3.5 w-3.5" />
          Sản phẩm trong set ({totalIncluded} món)
        </span>
        {maxSlots > 0 && freeItems.length > 0 && neededFree > 0 && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800">
            {neededFree < freeItems.length
              ? `Chọn ${neededFree}/${freeItems.length} món tự chọn`
              : `Chọn ${freeItems.length} món tự chọn`}
          </span>
        )}
      </div>
      <ul className="mt-2 space-y-1.5">
        {setItems.map((sub, i) => (
          <li
            key={`${sub.name}-${i}`}
            className="flex items-center gap-2 rounded-lg border border-amber-100 bg-white/80 px-2 py-1.5"
          >
            <ProductImage src={sub.imageUrl} alt={sub.name} size="sm" />
            <span className="min-w-0 flex-1 break-words text-xs font-semibold text-slate-800">
              {sub.name}
            </span>
            {sub.quantity > 1 && (
              <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-slate-600">
                x{sub.quantity}
              </span>
            )}
            <span
              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                sub.extra
                  ? "bg-rose-100 text-rose-700"
                  : sub.fixed
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {sub.extra ? "Kèm theo" : sub.fixed ? "Cố định" : "Tự chọn"}
            </span>
          </li>
        ))}
      </ul>
      {item.setNote && extraItems.length === 0 && (
        <p className="mt-1.5 text-[10.5px] leading-snug text-amber-700">
          Ghi chú set: {item.setNote}
        </p>
      )}
    </div>
  );
}

function Section({
  icon,
  title,
  extra,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
          {icon}
          {title}
        </h3>
        {extra}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </div>
      <div className="mt-0.5 break-words text-sm text-slate-800">{children}</div>
    </div>
  );
}

function ItemPrice({ item, structured }: { item: OrderItem; structured: boolean }) {
  if (structured && item.price > 0) {
    return (
      <div className="text-right">
        <div className="text-sm font-bold tabular-nums text-slate-900">
          {formatVND(item.price * item.quantity)}
        </div>
        <div className="text-[11px] tabular-nums text-slate-500">
          {formatVND(item.price)} / sản phẩm
        </div>
      </div>
    );
  }
  return (
    <div className="text-right">
      <div className="text-sm font-semibold tabular-nums text-slate-400">—</div>
      <div className="text-[11px] text-slate-400">Chưa rõ đơn giá</div>
    </div>
  );
}

export default function OrderDetailModal({
  order,
  busy,
  onClose,
  onConfirmCheck,
  onUndoCheck,
  onOrderPatched,
}: Props) {
  const [logs, setLogs] = useState<OrderLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoiceOverride, setInvoiceOverride] = useState<Partial<SerializedOrder>>({});

  const orderId = order?.id ?? null;
  const checkedAt = order?.checkedAt ?? null;

  // Đổi đơn hàng khác → đóng hóa đơn & xóa dữ liệu hóa đơn vừa cập nhật cục bộ
  useEffect(() => {
    setInvoiceOpen(false);
    setInvoiceOverride({});
  }, [orderId]);

  // Khóa cuộn trang & đóng bằng phím Esc khi popup đang mở
  useEffect(() => {
    if (!order) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !invoiceOpen) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [order, busy, onClose, invoiceOpen]);

  // Tải lịch sử thao tác của đơn hàng (tải lại sau khi xác nhận / hoàn tác kiểm tra)
  useEffect(() => {
    if (!orderId) {
      setLogs([]);
      setLogsError(false);
      return;
    }
    let cancelled = false;
    setLoadingLogs(true);
    setLogsError(false);
    fetch(`/api/orders/${orderId}`, { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) {
          window.location.assign("/login");
          return null;
        }
        if (!res.ok) throw new Error("load logs failed");
        return (await res.json()) as { logs?: OrderLogEntry[] };
      })
      .then((data) => {
        if (cancelled || !data) return;
        setLogs(Array.isArray(data.logs) ? data.logs : []);
      })
      .catch(() => {
        if (!cancelled) setLogsError(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingLogs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, checkedAt]);

  const structuredItems = useMemo(
    () => parseOrderItemsJson(order?.itemsJson),
    [order?.itemsJson]
  );
  const items = useMemo(() => {
    if (structuredItems.length > 0) return structuredItems;
    return parseItemsSummaryFallback(order?.itemsSummary);
  }, [structuredItems, order?.itemsSummary]);
  const hasStructuredItems = structuredItems.length > 0;

  if (!order) return null;

  // Gộp các thay đổi thông tin xuất hóa đơn vừa lưu để hiển thị ngay trong popup
  const viewOrder: SerializedOrder = { ...order, ...invoiceOverride };
  const invoiceData = buildInvoiceData(viewOrder);

  const sourceMeta = SOURCE_LABELS[order.source] || SOURCE_LABELS.OTHER;
  const paymentMeta = PAYMENT_STATUS_META[order.paymentStatus];
  const statusMeta = ORDER_STATUS_META[order.orderStatus];
  const urgency = getDeliveryUrgency(order.deliveryDate, order.orderStatus);
  const urgencyMeta = URGENCY_META[urgency];
  const checked = Boolean(order.checkedAt);
  const logoVersion = order.logoUploadedAt ? new Date(order.logoUploadedAt).getTime() : 0;
  const logoUrl = `/api/orders/${order.id}/logo?v=${logoVersion}`;
  const syncLabel =
    order.syncStatus === "SYNCED"
      ? "Đã đồng bộ"
      : order.syncStatus === "FAILED"
      ? "Đồng bộ lỗi"
      : "Chờ đồng bộ";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-detail-title"
        className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl bg-slate-50 shadow-2xl sm:rounded-2xl"
      >
        {/* Header */}
        <header className="shrink-0 border-b border-slate-200 bg-gradient-to-r from-rose-50 via-white to-amber-50 px-4 py-4 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-rose-700">
                Chi tiết đơn hàng
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <h2
                  id="order-detail-title"
                  className="text-xl font-extrabold tracking-tight text-slate-900"
                >
                  {order.orderCode}
                </h2>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${sourceMeta.badgeClass}`}
                >
                  {sourceMeta.label}
                </span>
                {order.customerType === "CORPORATE" && (
                  <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                    Doanh nghiệp (B2B)
                  </span>
                )}
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${paymentMeta.badgeClass}`}
                >
                  {paymentMeta.label}
                </span>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                >
                  {statusMeta.label}
                </span>
                {order.isFake && (
                  <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                    Đơn ảo
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Tạo lúc <strong className="font-semibold text-slate-700">{formatDateTimeVN(order.createdAt)}</strong>
                {(order.createdByName || order.createdByUsername) && (
                  <>
                    {" "}· Người tạo:{" "}
                    <strong className="font-semibold text-slate-700">
                      {order.createdByName || order.createdByUsername}
                    </strong>
                  </>
                )}
                {" "}· Sheet:{" "}
                <strong className="font-semibold text-slate-700">{order.sheetName}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              aria-label="Đóng chi tiết đơn hàng"
              title="Đóng (Esc)"
              className="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {order.isFake && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-slate-300 bg-slate-100 px-3 py-2 text-xs text-slate-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>
                Đơn này đang nằm trong <strong>Danh sách đơn ảo</strong>: bị ẩn khỏi các tab thường,
                không đồng bộ Google Sheet và <strong>không được tính vào doanh thu</strong>.
              </span>
            </div>
          )}

          {checked ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <span className="inline-flex items-center gap-1.5 font-bold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Đã kiểm tra đơn hàng lúc {formatDateTimeVN(order.checkedAt)}
                {order.checkedByName ? ` bởi ${order.checkedByName}` : ""}
              </span>
              <span className="text-[11px] text-emerald-700/80">
                · Đơn đang nằm trong tab “Đã kiểm tra đơn hàng”.
              </span>
            </div>
          ) : (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>
                Đơn hàng <strong>chưa được kiểm tra</strong>. Đối chiếu kỹ ảnh sản phẩm, số lượng,
                đơn giá và thông tin nhận hàng rồi bấm{" "}
                <strong>“Xác nhận kiểm tra”</strong> để chuyển đơn sang tab Đã kiểm tra đơn hàng.
              </span>
            </div>
          )}
        </header>

        {/* Body */}
        <div className="orders-scroll flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)]">
            {/* Left column */}
            <div className="space-y-4">
              <Section
                icon={<Package className="h-3.5 w-3.5 text-rose-600" />}
                title="Sản phẩm trong đơn"
                extra={
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                    {items.reduce((sum, it) => sum + it.quantity, 0)} sản phẩm
                  </span>
                }
              >
                {items.length === 0 ? (
                  <p className="text-sm text-slate-400">Chưa có thông tin sản phẩm.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {items.map((item, idx) => (
                      <li key={`${item.name}-${idx}`} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex items-start gap-3">
                        <ProductImage src={item.imageUrl} alt={item.name} />
                        <div className="min-w-0 flex-1">
                          {item.productUrl ? (
                            <a
                              href={item.productUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Mở trang sản phẩm"
                              className="inline-flex items-start gap-1 text-sm font-semibold leading-snug text-slate-900 hover:text-rose-700 hover:underline"
                            >
                              <span className="break-words">{item.name}</span>
                              <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                            </a>
                          ) : (
                            <div className="break-words text-sm font-semibold leading-snug text-slate-900">
                              {item.name}
                            </div>
                          )}
                          <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                            SL: {item.quantity}
                          </div>
                          {hasStructuredItems && item.price > 0 && (
                            <div className="mt-1 text-[11px] tabular-nums text-slate-500 sm:hidden">
                              Đơn giá: {formatVND(item.price)}
                            </div>
                          )}
                        </div>
                        <ItemPrice item={item} structured={hasStructuredItems} />
                        </div>
                        <SetItemsPanel item={item} />
                      </li>
                    ))}
                  </ul>
                )}

                {items.length > 0 && !hasStructuredItems && (
                  <p className="mt-3 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500">
                    Đơn nhập tay / dữ liệu cũ chưa lưu ảnh &amp; đơn giá từng sản phẩm. Tổng tiền
                    đơn hàng bên dưới là số tiền chính xác cần thu.
                  </p>
                )}

                <div className="mt-4 space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-600">Tổng tiền hàng</span>
                    <span className="font-bold tabular-nums text-slate-900">
                      {formatVND(order.totalAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-500">Đã cọc / đã thu</span>
                    <span className="font-semibold tabular-nums text-emerald-700">
                      {formatVND(order.depositAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-1.5">
                    <span className="text-xs font-semibold text-slate-700">Còn phải thu</span>
                    <span
                      className={`text-base font-extrabold tabular-nums ${
                        order.remainingAmount > 0 ? "text-rose-600" : "text-emerald-600"
                      }`}
                    >
                      {formatVND(order.remainingAmount)}
                    </span>
                  </div>
                </div>
              </Section>

              <Section
                icon={<User className="h-3.5 w-3.5 text-rose-600" />}
                title="Thông tin khách hàng"
              >
                <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                  <Field label="Người nhận">{order.customerName}</Field>
                  <Field label="Số điện thoại">
                    {order.phone ? (
                      <a
                        href={`tel:${order.phone}`}
                        className="inline-flex items-center gap-1.5 font-semibold text-rose-700 hover:underline"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        {order.phone}
                      </a>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </Field>
                  <Field label="Email nhận hóa đơn" className="sm:col-span-2">
                    {invoiceData.buyer.email ? (
                      <a
                        href={`mailto:${invoiceData.buyer.email}`}
                        className="inline-flex items-center gap-1.5 font-semibold text-rose-700 hover:underline"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        {invoiceData.buyer.email}
                      </a>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </Field>
                  <Field label="Địa chỉ nhận hàng" className="sm:col-span-2">
                    {order.address ? (
                      <span className="inline-flex items-start gap-1.5">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>{order.address}</span>
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </Field>
                  {order.customerType === "CORPORATE" && (
                    <>
                      <Field label="Công ty" className="sm:col-span-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                          <Building2 className="h-3.5 w-3.5 shrink-0" />
                          {order.companyName || "—"}
                        </span>
                      </Field>
                      <Field label="Mã số thuế">
                        {order.taxCode || <span className="text-slate-400">—</span>}
                      </Field>
                      <Field label="Số hợp đồng">
                        {order.contractNumber || <span className="text-slate-400">—</span>}
                      </Field>
                      <Field label="Xuất hóa đơn VAT">
                        {viewOrder.vatIssued ? (
                          <span className="font-semibold text-emerald-700">
                            Đã xuất VAT
                            {viewOrder.invoiceNumber ? ` · ${viewOrder.invoiceNumber}` : ""}
                          </span>
                        ) : (
                          <span className="text-slate-500">Chưa xuất VAT</span>
                        )}
                      </Field>
                      <Field label="Hạn thanh toán">
                        {order.paymentDueDate ? (
                          formatDateVN(order.paymentDueDate)
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </Field>
                    </>
                  )}
                  <Field label="Sale phụ trách">
                    {order.salesRep || <span className="text-slate-400">—</span>}
                  </Field>
                  <Field label="Người tạo đơn">
                    {order.createdByName || order.createdByUsername || (
                      <span className="text-slate-400">—</span>
                    )}
                  </Field>
                </div>
              </Section>

              <Section
                icon={<Truck className="h-3.5 w-3.5 text-rose-600" />}
                title="Giao hàng & Ghi chú"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                      <Calendar className="h-4 w-4 text-rose-600" />
                      {order.deliveryDate ? formatDateVN(order.deliveryDate) : "Chưa chốt ngày giao"}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${urgencyMeta.className}`}
                    >
                      {urgency === "DONE" && order.orderStatus === "CANCELLED"
                        ? "Đã hủy"
                        : urgencyMeta.label}
                    </span>
                  </div>
                  {order.deliveryNote && (
                    <Field label="Lưu ý giao hàng">{order.deliveryNote}</Field>
                  )}
                  <Field label="Ghi chú đơn hàng">
                    {order.notes ? (
                      <span className="inline-flex items-start gap-1.5 whitespace-pre-line">
                        <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span>{order.notes}</span>
                      </span>
                    ) : (
                      <span className="text-slate-400">Không có ghi chú</span>
                    )}
                  </Field>
                </div>
              </Section>
            </div>

            {/* Right column */}
            <div className="space-y-4">
              <Section
                icon={<Wallet className="h-3.5 w-3.5 text-rose-600" />}
                title="Thanh toán & Trạng thái"
              >
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className={`rounded-xl border p-3 ${paymentMeta.badgeClass}`}>
                      <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide opacity-80">
                        <CreditCard className="h-3 w-3" />
                        TT thanh toán
                      </div>
                      <div className="mt-1 text-sm font-bold">{paymentMeta.label}</div>
                    </div>
                    <div className={`rounded-xl border p-3 ${statusMeta.badgeClass}`}>
                      <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide opacity-80">
                        <Clock className="h-3 w-3" />
                        TT đơn hàng
                      </div>
                      <div className="mt-1 text-sm font-bold">{statusMeta.label}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-center">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Tổng tiền
                      </div>
                      <div className="mt-1 text-xs font-bold tabular-nums text-slate-900">
                        {formatVND(order.totalAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Đã thu
                      </div>
                      <div className="mt-1 text-xs font-bold tabular-nums text-emerald-700">
                        {formatVND(order.depositAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Còn thu
                      </div>
                      <div
                        className={`mt-1 text-xs font-bold tabular-nums ${
                          order.remainingAmount > 0 ? "text-rose-600" : "text-emerald-700"
                        }`}
                      >
                        {formatVND(order.remainingAmount)}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <FileText className="h-3.5 w-3.5" />
                        File logo PDF
                      </span>
                      {order.logoFileName ? (
                        <a
                          href={logoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Mở file logo PDF: ${order.logoFileName}`}
                          className="inline-flex max-w-[190px] items-center gap-1 font-semibold text-rose-700 hover:underline"
                        >
                          <span className="truncate">{order.logoFileName}</span>
                          {order.logoFileSize ? (
                            <span className="shrink-0 text-[10px] font-normal text-slate-400">
                              ({formatFileSize(order.logoFileSize)})
                            </span>
                          ) : null}
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-slate-400">Chưa tải lên</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <RefreshCw className="h-3.5 w-3.5" />
                        Google Sheet ({order.sheetName})
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          order.syncStatus === "SYNCED"
                            ? "bg-emerald-50 text-emerald-700"
                            : order.syncStatus === "FAILED"
                            ? "bg-rose-50 text-rose-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {syncLabel}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Kiểm tra đơn hàng
                      </span>
                      {checked ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                          Đã kiểm tra
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800">
                          Chưa kiểm tra
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </Section>

              <Section
                icon={<Receipt className="h-3.5 w-3.5 text-rose-600" />}
                title="Thông tin xuất hóa đơn"
                extra={
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold text-rose-700">
                    {invoiceData.buyer.hasManualOverrides
                      ? `Nhập tay + ${invoiceData.buyer.sourceLabel}`
                      : `Tự động · ${invoiceData.buyer.sourceLabel}`}
                  </span>
                }
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        invoiceData.kind === "VAT"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-sky-200 bg-sky-50 text-sky-700"
                      }`}
                    >
                      {invoiceData.kind === "VAT"
                        ? "Doanh nghiệp · Hóa đơn GTGT"
                        : "Khách lẻ · Hóa đơn bán hàng"}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        viewOrder.vatIssued
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-slate-50 text-slate-600"
                      }`}
                    >
                      {viewOrder.vatIssued ? "Đã xuất hóa đơn" : "Chưa xuất hóa đơn"}
                    </span>
                  </div>

                  {viewOrder.invoiceInfo && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-900">
                        Thông tin xuất hóa đơn (nhân viên nhập tay)
                      </div>
                      <div className="mt-1 whitespace-pre-line break-words text-xs leading-relaxed text-slate-700">
                        {viewOrder.invoiceInfo}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                    <Field label="Số hóa đơn">
                      {viewOrder.invoiceNumber ? (
                        <span className="font-semibold text-slate-900">
                          {viewOrder.invoiceNumber}
                        </span>
                      ) : (
                        <span className="text-slate-500">
                          Dự kiến:{" "}
                          <strong className="font-semibold text-slate-700">
                            BS-{viewOrder.orderCode}
                          </strong>
                        </span>
                      )}
                    </Field>
                    <Field label="Ngày xuất hóa đơn">
                      {viewOrder.vatIssued && viewOrder.invoiceIssuedAt ? (
                        formatDateVN(viewOrder.invoiceIssuedAt)
                      ) : viewOrder.vatIssued ? (
                        "Đã xuất"
                      ) : (
                        <span className="text-slate-400">Chưa xuất</span>
                      )}
                    </Field>
                    <Field label="Email nhận hóa đơn" className="sm:col-span-2">
                      {invoiceData.buyer.email ? (
                        <a
                          href={`mailto:${invoiceData.buyer.email}`}
                          className="inline-flex items-center gap-1.5 font-semibold text-rose-700 hover:underline"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          {invoiceData.buyer.email}
                        </a>
                      ) : (
                        <span className="text-slate-400">Chưa có email</span>
                      )}
                    </Field>
                    {invoiceData.kind === "VAT" ? (
                      <>
                        <Field label="Đơn vị mua hàng" className="sm:col-span-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                            <Building2 className="h-3.5 w-3.5 shrink-0" />
                            {invoiceData.buyer.name || "—"}
                          </span>
                        </Field>
                        <Field label="Mã số thuế">
                          {invoiceData.buyer.taxCode || (
                            <span className="text-slate-400">—</span>
                          )}
                        </Field>
                        <Field label="Số hợp đồng">
                          {invoiceData.buyer.contractNumber || (
                            <span className="text-slate-400">—</span>
                          )}
                        </Field>
                      </>
                    ) : (
                      <Field label="Người mua hàng" className="sm:col-span-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                          <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          {invoiceData.buyer.name || "—"}
                        </span>
                      </Field>
                    )}
                    <Field label="Điện thoại trên hóa đơn">
                      {invoiceData.buyer.phone || (
                        <span className="text-slate-400">—</span>
                      )}
                    </Field>
                    <Field label="Địa chỉ trên hóa đơn">
                      {invoiceData.buyer.address || (
                        <span className="text-slate-400">—</span>
                      )}
                    </Field>
                  </div>

                  <button
                    type="button"
                    onClick={() => setInvoiceOpen(true)}
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-700 transition hover:border-rose-300 hover:bg-rose-100"
                  >
                    <Printer className="h-4 w-4" />
                    Xem đầy đủ, nhập tay &amp; in hóa đơn
                  </button>
                </div>
              </Section>

              <Section
                icon={<History className="h-3.5 w-3.5 text-rose-600" />}
                title="Lịch sử thao tác"
                extra={
                  loadingLogs ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                  ) : undefined
                }
              >
                {logsError ? (
                  <p className="text-xs text-slate-400">Không tải được lịch sử thao tác.</p>
                ) : !loadingLogs && logs.length === 0 ? (
                  <p className="text-xs text-slate-400">Chưa có lịch sử thao tác.</p>
                ) : (
                  <ol className="space-y-2.5">
                    {logs.slice(0, 12).map((log) => {
                      const meta = LOG_ACTION_META[log.action] || {
                        label: log.action,
                        className: "bg-slate-100 text-slate-600 border-slate-200",
                      };
                      return (
                        <li key={log.id} className="flex items-start gap-2 text-xs">
                          <span
                            className={`mt-0.5 shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="break-words text-slate-700">{log.detail}</div>
                            <div className="mt-0.5 text-[10.5px] text-slate-400">
                              {formatDateTimeVN(log.createdAt)} · {log.actor}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </Section>
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-5">
          <p className="text-[11px] leading-snug text-slate-500">
            {checked ? (
              <>
                Đơn đã được kiểm tra. Nếu phát hiện nhầm đơn, bấm{" "}
                <strong className="font-semibold text-slate-700">Hoàn tác kiểm tra</strong> để đưa
                đơn trở lại danh sách chờ kiểm tra.
              </>
            ) : (
              <>
                Sau khi bấm <strong className="font-semibold text-slate-700">Xác nhận kiểm tra</strong>,
                đơn sẽ được chuyển sang tab{" "}
                <strong className="font-semibold text-slate-700">Đã kiểm tra đơn hàng</strong>.
              </>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Đóng
            </button>
            {checked ? (
              <button
                type="button"
                onClick={() => void onUndoCheck()}
                disabled={busy}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4" />
                )}
                {busy ? "Đang xử lý..." : "Hoàn tác kiểm tra"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onConfirmCheck()}
                disabled={busy}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {busy ? "Đang xác nhận..." : "Xác nhận kiểm tra"}
              </button>
            )}
          </div>
        </footer>
      </div>

      {invoiceOpen && (
        <OrderInvoiceModal
          order={viewOrder}
          onClose={() => setInvoiceOpen(false)}
          onSaved={(updated) => {
            setInvoiceOverride((prev) => ({ ...prev, ...updated }));
            onOrderPatched?.(updated);
          }}
        />
      )}
    </div>
  );
}
