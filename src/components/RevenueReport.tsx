"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Banknote,
  BarChart3,
  BookOpen,
  Building2,
  CalendarRange,
  CircleDollarSign,
  Clock3,
  Coins,
  Download,
  HandCoins,
  Info,
  Landmark,
  Loader2,
  Minus,
  PackageCheck,
  Printer,
  ReceiptText,
  RefreshCw,
  Scale,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  AccountingOrder,
  REPORT_PERIOD_OPTIONS,
  ReportPeriodPreset,
  RevenueReportData,
  buildRevenueReport,
  buildRevenueReportCsv,
  formatNumberVN,
  formatPercentVN,
  formatVNDShort,
} from "@/lib/accounting";
import {
  PAYMENT_STATUS_META,
  PaymentStatus,
  formatVND,
  formatDateVN,
} from "@/lib/constants";
import { BRAND_NAME, COMPANY_NAME } from "@/lib/brand";
import {
  CollectionGauge,
  DonutChart,
  Sparkline,
  StackedBar,
  TrendChart,
  formatUpdatedTimeVN,
} from "@/components/RevenueCharts";

interface Props {
  orders: AccountingOrder[];
  /** Số đơn ảo đã được loại khỏi doanh thu (chỉ hiển thị ghi chú minh bạch) */
  excludedFakeCount?: number;
  lastUpdatedAt: Date | null;
  refreshing: boolean;
  onRefresh: () => void;
}

/* ============================================================================
 *  HIỆU ỨNG ĐẾM SỐ & CÁC THÀNH PHẦN NHỎ
 * ========================================================================== */

function useCountUp(target: number, duration = 700): number {
  const [value, setValue] = useState(0);
  const currentRef = useRef(0);

  useEffect(() => {
    const start = currentRef.current;
    const diff = target - start;
    if (!diff) {
      currentRef.current = target;
      setValue(target);
      return;
    }
    const reduce =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      currentRef.current = target;
      setValue(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const progress = Math.min(1, (t - t0) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = start + diff * eased;
      currentRef.current = next;
      setValue(next);
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setValue(target);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return value;
}

function AnimatedVnd({ value, className = "" }: { value: number; className?: string }) {
  const animated = useCountUp(value);
  return <span className={`tabular-nums ${className}`}>{formatVND(Math.round(animated))}</span>;
}

function AnimatedNumber({ value, className = "" }: { value: number; className?: string }) {
  const animated = useCountUp(value);
  return <span className={`tabular-nums ${className}`}>{formatNumberVN(Math.round(animated))}</span>;
}

function SectionCard({
  title,
  subtitle,
  icon,
  right,
  children,
  className = "",
  bodyClassName = "",
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={`flex flex-col rounded-2xl border border-slate-200/80 bg-white shadow-xs transition hover:shadow-md ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-2 pt-5 sm:px-6 sm:pt-6">
        <div className="flex items-start gap-3">
          {icon ? (
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-50 to-amber-50 text-rose-700 ring-1 ring-rose-100">
              {icon}
            </span>
          ) : null}
          <div>
            <h3 className="text-[15px] font-bold tracking-tight text-slate-900">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{subtitle}</p> : null}
          </div>
        </div>
        {right}
      </div>
      <div className={`flex-1 px-5 pb-5 pt-2 sm:px-6 sm:pb-6 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

function GrowthBadge({ report }: { report: RevenueReportData }) {
  const { kpis, previousPeriodLabel } = report;
  if (kpis.previousRevenue === null) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[10.5px] font-semibold text-slate-500">
        <Minus className="h-3 w-3" />
        Không so sánh kỳ trước
      </span>
    );
  }
  if (kpis.revenueGrowthPct === null) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[10.5px] font-semibold text-slate-600"
        title={previousPeriodLabel ? `Kỳ trước (${previousPeriodLabel}): ${formatVND(kpis.previousRevenue)}` : undefined}
      >
        <Info className="h-3 w-3" />
        {kpis.previousRevenue === 0 ? "Kỳ trước chưa có doanh thu" : "Chưa so sánh được"}
      </span>
    );
  }
  const up = kpis.revenueGrowthPct > 0;
  const flat = Math.abs(kpis.revenueGrowthPct) < 0.05;
  const cls = flat
    ? "bg-slate-100 text-slate-600"
    : up
    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100"
    : "bg-rose-50 text-rose-700 ring-1 ring-rose-100";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10.5px] font-bold ${cls}`}
      title={previousPeriodLabel ? `Kỳ trước (${previousPeriodLabel}): ${formatVND(kpis.previousRevenue)}` : undefined}
    >
      {flat ? (
        <Minus className="h-3 w-3" />
      ) : up ? (
        <TrendingUp className="h-3 w-3" />
      ) : (
        <TrendingDown className="h-3 w-3" />
      )}
      {up ? "+" : ""}
      {kpis.revenueGrowthPct.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}% so với kỳ trước
    </span>
  );
}

/* ============================================================================
 *  THẺ KPI CHÍNH
 * ========================================================================== */

function KpiCard({
  label,
  account,
  value,
  icon,
  accent,
  footer,
  children,
  sparkline,
  highlight = false,
}: {
  label: string;
  account: string;
  value: number;
  icon: React.ReactNode;
  accent: "rose" | "teal" | "amber" | "violet";
  footer?: React.ReactNode;
  children?: React.ReactNode;
  sparkline?: React.ReactNode;
  highlight?: boolean;
}) {
  const styles: Record<
    typeof accent,
    { iconWrap: string; wash: string; bar: string; ring: string }
  > = {
    rose: {
      iconWrap: "bg-gradient-to-br from-rose-600 to-rose-800 text-white shadow-sm shadow-rose-200",
      wash: "from-rose-50/90 via-white to-white",
      bar: "from-rose-600 to-amber-400",
      ring: "border-rose-200/80",
    },
    teal: {
      iconWrap: "bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-sm shadow-teal-200",
      wash: "from-teal-50/80 via-white to-white",
      bar: "from-teal-500 to-emerald-400",
      ring: "border-slate-200/80",
    },
    amber: {
      iconWrap: "bg-gradient-to-br from-amber-400 to-amber-600 text-white shadow-sm shadow-amber-200",
      wash: "from-amber-50/80 via-white to-white",
      bar: "from-amber-400 to-orange-400",
      ring: "border-slate-200/80",
    },
    violet: {
      iconWrap: "bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-sm shadow-violet-200",
      wash: "from-violet-50/80 via-white to-white",
      bar: "from-violet-500 to-indigo-400",
      ring: "border-slate-200/80",
    },
  };
  const s = styles[accent];
  return (
    <div
      className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br ${s.wash} ${s.ring} p-5 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md ${
        highlight ? "ring-1 ring-rose-200/70" : ""
      }`}
    >
      <div className={`absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r ${s.bar}`} />
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
          <div className="mt-0.5 text-[10.5px] font-medium text-slate-400">({account})</div>
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${s.iconWrap}`}>
          {icon}
        </span>
      </div>
      <div className="mt-3">
        <AnimatedVnd
          value={value}
          className={`block text-[26px] font-extrabold leading-tight tracking-tight ${
            accent === "rose" || accent === "amber" ? "text-slate-900" : "text-slate-900"
          }`}
        />
      </div>
      {children ? <div className="mt-2.5">{children}</div> : null}
      {footer ? <div className="mt-3 text-[11px] leading-relaxed text-slate-500">{footer}</div> : null}
      {sparkline ? <div className="pointer-events-none absolute bottom-2 right-2 opacity-90">{sparkline}</div> : null}
    </div>
  );
}

/* ============================================================================
 *  BÁO CÁO CHÍNH
 * ========================================================================== */

export default function RevenueReport({
  orders,
  excludedFakeCount = 0,
  lastUpdatedAt,
  refreshing,
  onRefresh,
}: Props) {
  const [preset, setPreset] = useState<ReportPeriodPreset>("ALL");
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");
  const [pipelineActive, setPipelineActive] = useState<string | null>(null);
  const [customerActive, setCustomerActive] = useState<string | null>(null);
  const [payActive, setPayActive] = useState<string | null>(null);

  const report = useMemo(
    () =>
      buildRevenueReport(orders, {
        preset,
        from: preset === "CUSTOM" ? fromInput : null,
        to: preset === "CUSTOM" ? toInput : null,
        // Mỗi lần dữ liệu được làm mới (realtime hoặc polling) dùng đúng thời điểm cập nhật
        // làm mốc "hiện tại" để kỳ Hôm nay / Tháng này / Năm nay tự chuyển kỳ khi sang ngày mới.
        now: lastUpdatedAt ?? undefined,
      }),
    [orders, preset, fromInput, toInput, lastUpdatedAt]
  );

  const { kpis, period } = report;
  const hasData = orders.length > 0;

  function handleSelectPreset(value: ReportPeriodPreset) {
    setPreset(value);
    if (value === "CUSTOM" && !fromInput && !toInput) {
      // Gợi ý sẵn khoảng thời gian của tháng hiện tại để người dùng chỉnh nhanh
      const today = new Date();
      const y = today.getFullYear();
      const m = String(today.getMonth() + 1).padStart(2, "0");
      setFromInput(`${y}-${m}-01`);
      setToInput(`${y}-${m}-${String(new Date(y, today.getMonth() + 1, 0).getDate()).padStart(2, "0")}`);
    }
  }

  function handleExportCsv() {
    const csv = buildRevenueReportCsv(report);
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const suffix =
      period.fromKey && period.toKey
        ? `${period.fromKey}_${period.toKey}`
        : period.preset.toLowerCase();
    const a = document.createElement("a");
    a.href = url;
    a.download = `bao-cao-doanh-thu_${suffix}.csv`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handlePrint() {
    window.print();
  }

  // ---- Dữ liệu cho biểu đồ ----
  const trendRevenueValues = report.trend.map((p) => p.revenue);
  const trendCollectedValues = report.trend.map((p) => p.collected);

  const pipelineSegments = report.pipeline.map((stage) => ({
    key: stage.status,
    label: `${stage.label}: ${stage.count} đơn`,
    color: stage.color,
    value: stage.value,
  }));
  const pipelineTotalValue = report.pipeline.reduce((s, p) => s + p.value, 0);
  const pipelineTotalCount = report.pipeline.reduce((s, p) => s + p.count, 0);

  const customerSegments = report.byCustomerType.map((g) => ({
    key: g.key,
    label: g.label,
    color: g.color,
    value: g.revenue,
  }));

  const payMax = report.byPayment.reduce((m, g) => Math.max(m, g.revenue), 0);
  const periodReceivable = report.monthlyBreakdown.reduce((s, m) => s + m.receivable, 0);

  const accentTone: Record<string, string> = {
    rose: "border-l-rose-500 bg-rose-50/40",
    amber: "border-l-amber-500 bg-amber-50/40",
    sky: "border-l-sky-500 bg-sky-50/40",
    slate: "border-l-slate-400 bg-slate-50/70",
  };
  const iconTone: Record<string, string> = {
    rose: "text-rose-700",
    amber: "text-amber-700",
    sky: "text-sky-700",
    slate: "text-slate-600",
  };

  return (
    <div id="revenue-report" className="space-y-6 print-exact">
      {/* ================= HERO ================= */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#4c0519] via-[#7f1d35] to-[#3f2416] p-6 text-white shadow-xl ring-1 ring-rose-950/30 sm:p-8">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent via-amber-300 to-transparent" />
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-amber-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-36 -left-20 h-80 w-80 rounded-full bg-rose-400/20 blur-3xl" />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
            backgroundSize: "22px 22px",
          }}
        />

        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-300/15 px-3 py-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-amber-200">
                <Landmark className="h-3.5 w-3.5" />
                Kế toán · VAS 14 / TT 200
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10.5px] font-semibold text-rose-50">
                <CalendarRange className="h-3.5 w-3.5 text-amber-200" />
                {period.label}
                {period.rangeLabel && period.rangeLabel !== period.label ? (
                  <>
                    <span className="text-white/50">·</span>
                    <span className="font-medium text-rose-100/90">{period.rangeLabel}</span>
                  </>
                ) : null}
                {period.fromKey && period.toKey ? (
                  <span className="hidden font-normal text-rose-100/70 sm:inline">
                    ({(kpis.recognizedOrders)} đơn ghi nhận)
                  </span>
                ) : null}
              </span>
            </div>

            <h2 className="mt-4 text-2xl font-extrabold leading-tight tracking-tight sm:text-[32px]">
              Báo cáo doanh thu &amp; công nợ
            </h2>
            <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-rose-100/85">
              Ghi nhận doanh thu theo <strong className="font-semibold text-white">nguyên tắc dồn tích</strong>: chỉ tính
              các đơn đã giao hàng thành công theo ngày giao hàng thực tế. Tiền khách đã cọc / trả trước của đơn chưa
              giao được theo dõi riêng là khoản <strong className="font-semibold text-white">khách trả tiền trước</strong>,
              không cộng nhầm vào doanh thu.
            </p>
            {excludedFakeCount > 0 ? (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-300/15 px-2.5 py-1 text-[11px] font-semibold text-amber-100">
                Đã loại trừ {excludedFakeCount} đơn ảo khỏi toàn bộ báo cáo doanh thu
              </p>
            ) : null}

            <div className="mt-5 flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-amber-200/90">
                  Doanh thu thuần kỳ này (TK 511)
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2.5">
                  <AnimatedVnd
                    value={kpis.recognizedRevenue}
                    className="text-3xl font-extrabold leading-none tracking-tight text-white sm:text-4xl"
                  />
                  <GrowthBadge report={report} />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-rose-100/80">
                  <span>
                    <strong className="font-bold text-white">{kpis.recognizedOrders}</strong> đơn đã giao
                  </span>
                  <span className="text-white/30">•</span>
                  <span>
                    TB/đơn: <strong className="font-semibold text-white">{formatVND(Math.round(kpis.avgOrderValue))}</strong>
                  </span>
                  <span className="text-white/30">•</span>
                  <span>
                    Lũy kế: <strong className="font-semibold text-white">{formatVND(kpis.recognizedRevenueAllTime)}</strong>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Bộ điều khiển kỳ báo cáo + hành động */}
          <div className="report-no-print flex w-full flex-col gap-3 lg:w-[360px] lg:items-end">
            <div className="w-full rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-amber-200">
                  Kỳ báo cáo
                </span>
                <span className="text-[10.5px] text-rose-100/70">Chọn nhanh</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {REPORT_PERIOD_OPTIONS.map((opt) => {
                  const active = preset === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSelectPreset(opt.value)}
                      className={`cursor-pointer rounded-lg px-2 py-1.5 text-[11.5px] font-semibold transition ${
                        active
                          ? "bg-white text-rose-900 shadow-sm"
                          : "bg-white/5 text-rose-50 hover:bg-white/15"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {preset === "CUSTOM" ? (
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-rose-100/75">
                      Từ ngày
                    </span>
                    <input
                      type="date"
                      value={fromInput}
                      onChange={(e) => setFromInput(e.target.value)}
                      className="w-full rounded-lg border border-white/20 bg-white/95 px-2 py-1.5 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-rose-100/75">
                      Đến ngày
                    </span>
                    <input
                      type="date"
                      value={toInput}
                      onChange={(e) => setToInput(e.target.value)}
                      className="w-full rounded-lg border border-white/20 bg-white/95 px-2 py-1.5 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </label>
                </div>
              ) : null}
            </div>

            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-200 ring-1 ring-emerald-300/30">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-70" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-300" />
                </span>
                Dữ liệu trực tiếp
                <span className="font-normal text-emerald-100/80">
                  · {formatUpdatedTimeVN(lastUpdatedAt)}
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={refreshing}
                  title="Làm mới dữ liệu ngay"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {refreshing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Làm mới
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  title="Xuất báo cáo ra file CSV (mở bằng Excel)"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-white/20"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  title="In báo cáo"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-white/20"
                >
                  <Printer className="h-3.5 w-3.5" />
                  In
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= 4 KPI CHÍNH ================= */}
      <section className="report-grid-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Doanh thu ghi nhận"
          account="TK 511 · trong kỳ"
          value={kpis.recognizedRevenue}
          accent="rose"
          highlight
          icon={<Coins className="h-5 w-5" />}
          sparkline={trendRevenueValues.some((v) => v > 0) ? <Sparkline id="sparkRev" values={trendRevenueValues} color="#be123c" /> : undefined}
          footer={
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pr-24">
              <span>
                <strong className="font-semibold text-slate-700">{kpis.recognizedOrders}</strong> đơn đã giao
              </span>
              <span className="text-slate-300">·</span>
              <span>TB {formatVND(Math.round(kpis.avgOrderValue))}/đơn</span>
            </div>
          }
        >
          <GrowthBadge report={report} />
        </KpiCard>

        <KpiCard
          label="Tiền đã thu của kỳ"
          account="TK 111, 112"
          value={kpis.collectedInPeriod}
          accent="teal"
          icon={<HandCoins className="h-5 w-5" />}
          sparkline={trendCollectedValues.some((v) => v > 0) ? <Sparkline id="sparkCol" values={trendCollectedValues} color="#0d9488" /> : undefined}
          footer={
            <div
              className="truncate pr-28"
              title={`Đã thu ${formatVND(kpis.collectedInPeriod)} trên ${formatVND(
                kpis.recognizedRevenue
              )} doanh thu ghi nhận trong kỳ`}
            >
              Thu <strong className="font-semibold text-teal-700">{formatPercentVN(kpis.collectionRate)}</strong>
              <span className="text-slate-300"> · </span>
              còn{" "}
              <strong className="font-semibold text-amber-700">
                {formatVNDShort(Math.max(0, kpis.recognizedRevenue - kpis.collectedInPeriod))}
              </strong>
            </div>
          }
        >
          <div className="flex items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-teal-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-400 transition-all duration-700"
                style={{ width: `${Math.min(100, Math.max(0, kpis.collectionRate * 100))}%` }}
              />
            </div>
            <span className="text-[11px] font-bold tabular-nums text-teal-700">
              {formatPercentVN(kpis.collectionRate)}
            </span>
          </div>
        </KpiCard>

        <KpiCard
          label="Phải thu khách hàng"
          account="TK 131 – dư Nợ · số dư hiện tại"
          value={kpis.receivablesCurrent}
          accent="amber"
          icon={<Wallet className="h-5 w-5" />}
          footer={
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                <strong className="font-semibold text-slate-700">{kpis.receivablesOrders}</strong> đơn đã giao còn phải thu
              </span>
              <span className="text-slate-300">·</span>
              <span>COD thu hộ + công nợ B2B</span>
            </div>
          }
        >
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2 py-1 text-[10.5px] font-semibold text-amber-800 ring-1 ring-amber-100">
            <Clock3 className="h-3 w-3" />
            Theo dõi công nợ thường xuyên
          </div>
        </KpiCard>

        <KpiCard
          label="Khách trả tiền trước"
          account="TK 131 (Có) / 3387 · số dư hiện tại"
          value={kpis.customerAdvancesCurrent}
          accent="violet"
          icon={<Banknote className="h-5 w-5" />}
          footer={
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                <strong className="font-semibold text-slate-700">{kpis.customerAdvancesOrders}</strong> đơn đã cọc / trả trước
              </span>
              <span className="text-slate-300">·</span>
              <span>Chưa ghi nhận doanh thu</span>
            </div>
          }
        >
          <div className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-violet-50 px-2 py-1 text-[10.5px] font-semibold text-violet-700 ring-1 ring-violet-100">
            <PackageCheck className="h-3 w-3 shrink-0" />
            <span className="truncate">
              Đơn đang xử lý: {formatVND(kpis.backlogValue)} · {kpis.backlogOrders} đơn
            </span>
          </div>
        </KpiCard>
      </section>

      {/* ================= DẢI CHỈ TIÊU PHỤ ================= */}
      <section className="report-grid-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <MiniStat
          label="Tỷ trọng khách lẻ"
          value={formatPercentVN(kpis.retailShare)}
          sub={`${kpis.retailOrders} đơn · ${formatVNDShort(kpis.retailRevenue)}`}
          icon={<Users className="h-4 w-4 text-rose-600" />}
        />
        <MiniStat
          label="Tỷ trọng doanh nghiệp"
          value={formatPercentVN(kpis.corporateShare)}
          sub={`${kpis.corporateOrders} đơn · ${formatVNDShort(kpis.corporateRevenue)}`}
          icon={<Building2 className="h-4 w-4 text-amber-600" />}
        />
        <MiniStat
          label="Hóa đơn VAT đã xuất"
          value={`${kpis.vatIssuedCount} đơn`}
          sub={formatVND(kpis.vatIssuedRevenue)}
          icon={<ReceiptText className="h-4 w-4 text-sky-600" />}
        />
        <MiniStat
          label="Đơn hủy trong kỳ"
          value={`${kpis.cancellationsCount} đơn`}
          sub={`Giá trị ${formatVND(kpis.cancellationsValue)}`}
          icon={<XCircle className="h-4 w-4 text-rose-500" />}
          tone={kpis.cancellationsCount > 0 ? "rose" : "slate"}
        />
        <MiniStat
          label="Đơn đang xử lý (backlog)"
          value={formatVNDShort(kpis.backlogValue)}
          sub={`${kpis.backlogOrders} đơn chưa giao`}
          icon={<Activity className="h-4 w-4 text-violet-600" />}
        />
        <MiniStat
          label="Tổng đơn trong hệ thống"
          value={`${kpis.totalOrdersCount} đơn`}
          sub={`Lũy kế đã thu ${formatVNDShort(kpis.collectedAllTime)}`}
          icon={<BarChart3 className="h-4 w-4 text-slate-600" />}
        />
      </section>

      {/* ================= HÀNG BIỂU ĐỒ 1: XU HƯỚNG + KÊNH BÁN ================= */}
      <section className="report-grid-3 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <SectionCard
          className="report-col-2 xl:col-span-2"
          title="Xu hướng doanh thu &amp; dòng tiền"
          subtitle={`So sánh doanh thu ghi nhận (TK 511) và tiền đã thu (TK 111, 112) — ${
            report.trendGranularity === "day" ? "theo từng ngày giao hàng" : "theo từng tháng giao hàng"
          }`}
          icon={<BarChart3 className="h-[18px] w-[18px]" />}
          right={
            <span className="rounded-full bg-rose-50 px-2.5 py-1 text-[10.5px] font-bold text-rose-700 ring-1 ring-rose-100">
              {period.label}
            </span>
          }
        >
          <TrendChart points={report.trend} granularity={report.trendGranularity} />
        </SectionCard>

        <SectionCard
          title="Cơ cấu doanh thu theo kênh bán"
          subtitle="Tỷ trọng đóng góp của từng nguồn đơn trong doanh thu ghi nhận của kỳ"
          icon={<CircleDollarSign className="h-[18px] w-[18px]" />}
        >
          <DonutChart
            data={report.bySource}
            total={kpis.recognizedRevenue}
            centerCaption="Tổng doanh thu"
            emptyText="Chưa có doanh thu"
          />
        </SectionCard>
      </section>

      {/* ================= HÀNG BIỂU ĐỒ 2: KHÁCH HÀNG + PHỄU + THANH TOÁN ================= */}
      <section className="report-grid-3 grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
        {/* Cơ cấu khách lẻ / doanh nghiệp */}
        <SectionCard
          title="Cơ cấu khách lẻ &amp; doanh nghiệp"
          subtitle="Phân tách doanh thu ghi nhận theo nhóm khách hàng"
          icon={<Users className="h-[18px] w-[18px]" />}
        >
          <div className="pt-1">
            <StackedBar
              segments={customerSegments}
              height={16}
              activeKey={customerActive}
              onActiveKeyChange={setCustomerActive}
              emptyText="Chưa có doanh thu trong kỳ"
            />
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {report.byCustomerType.map((g) => {
                const isCorporate = g.key === "CORPORATE";
                const isActive = customerActive === g.key;
                return (
                  <button
                    key={g.key}
                    type="button"
                    onMouseEnter={() => setCustomerActive(g.key)}
                    onMouseLeave={() => setCustomerActive(null)}
                    onClick={() => setCustomerActive((cur) => (cur === g.key ? null : g.key))}
                    className={`cursor-pointer rounded-xl border p-3.5 text-left transition ${
                      isActive
                        ? "border-rose-200 bg-rose-50/40 shadow-xs"
                        : "border-slate-200/80 bg-slate-50/40 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                        <span
                          className={`flex h-6 w-6 items-center justify-center rounded-lg ${
                            isCorporate ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {isCorporate ? <Building2 className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5" />}
                        </span>
                        {g.label}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                          isCorporate ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {formatPercentVN(g.share)}
                      </span>
                    </div>
                    <div className="mt-2.5 text-lg font-extrabold tabular-nums tracking-tight text-slate-900">
                      {formatVND(g.revenue)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {g.orders} đơn đã giao
                      {g.orders > 0 ? ` · TB ${formatVND(Math.round(g.revenue / g.orders))}/đơn` : ""}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </SectionCard>

        {/* Phễu trạng thái đơn */}
        <SectionCard
          title="Phễu trạng thái đơn hàng"
          subtitle="Giá trị đơn theo tiến trình xử lý (toàn bộ đơn chưa hủy, số liệu hiện tại)"
          icon={<PackageCheck className="h-[18px] w-[18px]" />}
          right={
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] font-bold text-slate-600">
              {pipelineTotalCount} đơn · {formatVNDShort(pipelineTotalValue)}
            </span>
          }
        >
          <div className="pt-1">
            <StackedBar
              segments={pipelineSegments}
              height={16}
              activeKey={pipelineActive}
              onActiveKeyChange={setPipelineActive}
              emptyText="Chưa có đơn hàng"
            />
            <ul className="mt-4 space-y-1.5">
              {report.pipeline.map((stage) => {
                const isActive = pipelineActive === stage.status;
                const pct = pipelineTotalValue > 0 ? (stage.value / pipelineTotalValue) * 100 : 0;
                return (
                  <li
                    key={stage.status}
                    onMouseEnter={() => setPipelineActive(stage.status)}
                    onMouseLeave={() => setPipelineActive(null)}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition ${
                      isActive ? "bg-slate-50" : ""
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: stage.color }}
                      />
                      <span className="truncate font-medium text-slate-700">{stage.label}</span>
                      <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                        {stage.count} đơn
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="font-bold tabular-nums text-slate-900">
                        {formatVNDShort(stage.value)}
                      </span>
                      <span className="ml-1.5 text-[10.5px] font-medium tabular-nums text-slate-400">
                        {formatPercentVN(pct / 100)}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-3 flex items-center justify-between rounded-lg border border-rose-100 bg-rose-50/50 px-3 py-2 text-[11px] text-rose-700">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <XCircle className="h-3.5 w-3.5" />
                Đơn đã hủy (không ghi nhận doanh thu)
              </span>
              <span className="font-bold tabular-nums">{kpis.cancelledOrdersCount} đơn</span>
            </div>
          </div>
        </SectionCard>

        {/* Cơ cấu thanh toán */}
        <SectionCard
          title="Cơ cấu thanh toán đơn đã giao"
          subtitle="Hình thức thanh toán của các đơn đã ghi nhận doanh thu trong kỳ"
          icon={<Wallet className="h-[18px] w-[18px]" />}
        >
          {report.byPayment.length > 0 ? (
            <ul className="space-y-4 pt-1">
              {report.byPayment.map((g) => {
                const isActive = payActive === g.key;
                const width = payMax > 0 ? Math.max(2, (g.revenue / payMax) * 100) : 0;
                return (
                  <li
                    key={g.key}
                    onMouseEnter={() => setPayActive(g.key)}
                    onMouseLeave={() => setPayActive(null)}
                    className={`cursor-pointer rounded-lg transition ${isActive ? "opacity-100" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: g.color }} />
                        {g.label}
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                          {g.orders} đơn
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="font-bold tabular-nums text-slate-900">{formatVND(g.revenue)}</span>
                        <span className="ml-2 inline-block w-11 text-right text-[10.5px] font-bold tabular-nums text-slate-500">
                          {formatPercentVN(g.share)}
                        </span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{ width: `${width}%`, backgroundColor: g.color }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex h-[200px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center">
              <Wallet className="h-7 w-7 text-slate-300" />
              <p className="mt-2 text-xs font-medium text-slate-500">
                Chưa có đơn đã giao trong kỳ này
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Cơ cấu thanh toán sẽ hiển thị khi có doanh thu được ghi nhận.
              </p>
            </div>
          )}
        </SectionCard>
      </section>

      {/* ================= BÁO CÁO KẾ TOÁN: KQKD + CÂN ĐỐI ================= */}
      <section className="report-grid-5 grid grid-cols-1 gap-5 xl:grid-cols-5">
        <SectionCard
          className="report-col-3 xl:col-span-3"
          title="Báo cáo kết quả doanh thu (mẫu rút gọn)"
          subtitle="Chỉ tiêu doanh thu theo chuẩn kế toán — đơn vị tính: VNĐ"
          icon={<Scale className="h-[18px] w-[18px]" />}
          right={
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] font-bold text-slate-600">
              {period.label}
            </span>
          }
          bodyClassName="px-0 pb-0 sm:px-0 sm:pb-0"
        >
          <p className="border-b border-slate-100 bg-slate-50/70 px-5 py-1.5 text-[10px] font-medium text-slate-400 sm:hidden">
            ← Vuốt ngang bảng để xem đủ các cột →
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="w-14 px-4 py-3 text-center sm:pl-6">Mã</th>
                  <th className="px-4 py-3">Chỉ tiêu</th>
                  <th className="px-3 py-3 whitespace-nowrap">Tài khoản</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Kỳ báo cáo</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap sm:pr-6">Lũy kế</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.pl.map((row) => (
                  <tr
                    key={row.code}
                    className={
                      row.highlight
                        ? "bg-gradient-to-r from-rose-50/90 via-amber-50/40 to-white"
                        : "bg-white"
                    }
                  >
                    <td className="px-4 py-3.5 text-center align-top sm:pl-6">
                      <span
                        className={`inline-flex h-7 min-w-7 items-center justify-center rounded-lg px-1.5 text-xs font-extrabold ${
                          row.highlight
                            ? "bg-rose-700 text-white shadow-sm"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {row.code}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <div
                        className={`text-[13px] leading-snug ${
                          row.highlight ? "font-extrabold text-rose-900" : "font-semibold text-slate-800"
                        }`}
                      >
                        {row.label}
                        {row.formula ? (
                          <span className="ml-1.5 rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">
                            {row.formula}
                          </span>
                        ) : null}
                      </div>
                      {row.note ? (
                        <p className="mt-1 max-w-md text-[11px] leading-relaxed text-slate-500">{row.note}</p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3.5 align-top whitespace-nowrap">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {row.account}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right align-top tabular-nums whitespace-nowrap ${
                        row.highlight ? "text-[15px] font-extrabold text-rose-800" : "font-bold text-slate-900"
                      }`}
                    >
                      {formatNumberVN(row.period)}
                    </td>
                    <td
                      className={`px-4 py-3.5 pr-4 text-right align-top tabular-nums whitespace-nowrap sm:pr-6 ${
                        row.highlight ? "text-[15px] font-extrabold text-slate-900" : "font-semibold text-slate-600"
                      }`}
                    >
                      {formatNumberVN(row.cumulative)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 mx-4 mb-4 flex items-start gap-2.5 rounded-xl border border-amber-100 bg-amber-50/60 px-3.5 py-3 text-[11.5px] leading-relaxed text-amber-900 sm:mx-6 sm:mb-6">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <strong className="font-bold">Lưu ý chuẩn kế toán:</strong> Giá vốn hàng bán (TK 632), chi phí bán hàng
              (TK 641) và chi phí quản lý doanh nghiệp (TK 642) chưa được theo dõi trong hệ thống đơn hàng, vì vậy báo
              cáo chỉ trình bày chỉ tiêu doanh thu và không tự ước tính lợi nhuận. Khi cần lập Báo cáo kết quả hoạt động
              kinh doanh đầy đủ, kế toán bổ sung các chỉ tiêu giá vốn và chi phí từ phân hệ kế toán.
            </div>
          </div>
        </SectionCard>

        <SectionCard
          className="report-col-2 xl:col-span-2"
          title="Cân đối doanh thu &amp; công nợ"
          subtitle="Số dư tại thời điểm lập báo cáo — đơn vị tính: VNĐ"
          icon={<Landmark className="h-[18px] w-[18px]" />}
          right={
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10.5px] font-bold text-emerald-700 ring-1 ring-emerald-100">
              <ShieldCheck className="h-3 w-3" />
              Dồn tích
            </span>
          }
        >
          <ul className="space-y-3">
            {report.balance.map((row) => (
              <li
                key={row.code}
                className={`rounded-xl border border-slate-200/70 border-l-4 p-3.5 transition hover:border-slate-300 ${accentTone[row.tone]}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-white px-1 text-[10px] font-extrabold text-slate-500 ring-1 ring-slate-200">
                        {row.code}
                      </span>
                      <span className="text-[12.5px] font-bold leading-snug text-slate-800">{row.label}</span>
                    </div>
                    <div className="mt-1 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                      {row.account}
                    </div>
                  </div>
                  <div className={`shrink-0 text-right text-[15px] font-extrabold tabular-nums ${iconTone[row.tone]}`}>
                    {formatNumberVN(row.value)}
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{row.note}</p>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
            <CollectionGauge ratio={kpis.collectionRate} />
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-800">Tỷ lệ thu tiền của doanh thu trong kỳ</div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                Đã thu <strong className="font-semibold text-slate-700">{formatVND(kpis.collectedInPeriod)}</strong> trên{" "}
                <strong className="font-semibold text-slate-700">{formatVND(kpis.recognizedRevenue)}</strong> doanh thu
                ghi nhận. Phần còn lại nằm ở khoản phải thu khách hàng.
              </p>
            </div>
          </div>
        </SectionCard>
      </section>

      {/* ================= BẢNG KÊ DOANH THU THEO THÁNG (SỔ KẾ TOÁN) ================= */}
      <section className="grid grid-cols-1 gap-5">
        <SectionCard
          title="Bảng kê doanh thu theo tháng"
          subtitle={`Sổ chi tiết doanh thu ghi nhận trong kỳ (${period.label}) — đơn vị tính: VNĐ`}
          icon={<CalendarRange className="h-[18px] w-[18px]" />}
          right={
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-semibold text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-rose-600" />
                Khách lẻ
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Doanh nghiệp
              </span>
            </div>
          }
          bodyClassName="px-0 pb-0 sm:px-0 sm:pb-0"
        >
          {report.monthlyBreakdown.length > 0 ? (
            <>
              <p className="border-b border-slate-100 bg-slate-50/70 px-5 py-1.5 text-[10px] font-medium text-slate-400 sm:hidden">
                ← Vuốt ngang bảng để xem đủ các cột →
              </p>
              <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] table-fixed border-collapse text-left text-[12.5px]">
                <colgroup>
                  <col className="w-[132px]" />
                  <col className="w-[74px]" />
                  <col className="w-[132px]" />
                  <col className="w-[124px]" />
                  <col className="w-[124px]" />
                  <col className="w-[128px]" />
                  <col className="w-[128px]" />
                  <col className="w-[132px]" />
                </colgroup>
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    <th className="whitespace-nowrap px-3 py-3 pl-5 sm:pl-6">Tháng</th>
                    <th className="whitespace-nowrap px-2 py-3 text-right">Số đơn</th>
                    <th className="whitespace-nowrap px-2 py-3 text-right">Doanh thu</th>
                    <th className="whitespace-nowrap px-2 py-3 text-right">Đã thu</th>
                    <th className="whitespace-nowrap px-2 py-3 text-right">Còn phải thu</th>
                    <th className="whitespace-nowrap px-2 py-3 text-right">
                      <span className="flex items-center justify-end gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                        Khách lẻ
                      </span>
                    </th>
                    <th className="whitespace-nowrap px-2 py-3 text-right">
                      <span className="flex items-center justify-end gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                        Doanh nghiệp
                      </span>
                    </th>
                    <th className="whitespace-nowrap px-2 py-3 pr-5 text-right sm:pr-6">Tỷ trọng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.monthlyBreakdown.map((m) => (
                    <tr key={m.monthKey} className="bg-white transition hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-3 py-3 pl-5 font-bold text-slate-800 sm:pl-6">
                        {m.label}
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums text-slate-600">{m.orders}</td>
                      <td className="whitespace-nowrap px-2 py-3 text-right font-bold tabular-nums text-slate-900">
                        {formatNumberVN(m.revenue)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums text-teal-700">
                        {formatNumberVN(m.collected)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums ${
                          m.receivable > 0 ? "text-amber-700" : "text-slate-400"
                        }`}
                      >
                        {formatNumberVN(m.receivable)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-2 py-3 text-right tabular-nums ${
                          m.retailRevenue > 0 ? "font-semibold text-rose-800" : "text-slate-300"
                        }`}
                      >
                        {formatNumberVN(m.retailRevenue)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-2 py-3 text-right tabular-nums ${
                          m.corporateRevenue > 0 ? "font-semibold text-amber-800" : "text-slate-300"
                        }`}
                      >
                        {formatNumberVN(m.corporateRevenue)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 pr-5 text-right sm:pr-6">
                        <span className="inline-flex w-full items-center justify-end gap-2">
                          <span className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-slate-100 sm:inline-block">
                            <span
                              className="block h-full rounded-full bg-gradient-to-r from-rose-600 to-amber-400"
                              style={{ width: `${Math.min(100, m.share * 100)}%` }}
                            />
                          </span>
                          <span className="inline-block min-w-[44px] text-right text-[11.5px] font-bold tabular-nums text-slate-700">
                            {formatPercentVN(m.share)}
                          </span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50/80 text-[12px] font-extrabold text-slate-900">
                    <td className="whitespace-nowrap px-3 py-3 pl-5 sm:pl-6">Tổng cộng</td>
                    <td className="px-2 py-3 text-right tabular-nums">{kpis.recognizedOrders}</td>
                    <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">
                      {formatNumberVN(kpis.recognizedRevenue)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums text-teal-700">
                      {formatNumberVN(kpis.collectedInPeriod)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums text-amber-700">
                      {formatNumberVN(periodReceivable)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums text-rose-800">
                      {formatNumberVN(kpis.retailRevenue)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums text-amber-800">
                      {formatNumberVN(kpis.corporateRevenue)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 pr-5 text-right tabular-nums sm:pr-6">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            </>
          ) : (
            <EmptyBlock
              icon={<CalendarRange className="h-7 w-7 text-slate-300" />}
              title="Chưa có doanh thu được ghi nhận trong kỳ"
              hint="Doanh thu chỉ được ghi nhận khi đơn hàng chuyển sang trạng thái “Đã giao hàng”."
            />
          )}
        </SectionCard>
      </section>

      {/* ================= HÀNG BẢNG: TOP ĐƠN + TOP KHÁCH HÀNG ================= */}
      <section className="report-grid-5 grid grid-cols-1 gap-5 xl:grid-cols-5">
        <SectionCard
          className="report-col-3 xl:col-span-3"
          title="Top đơn hàng giá trị cao trong kỳ"
          subtitle="Các đơn đã giao hàng có giá trị lớn nhất — sắp xếp giảm dần"
          icon={<Coins className="h-[18px] w-[18px]" />}
          bodyClassName="px-0 pb-0 sm:px-0 sm:pb-0"
        >
          {report.topOrders.length > 0 ? (
            <>
              <p className="border-b border-slate-100 bg-slate-50/70 px-5 py-1.5 text-[10px] font-medium text-slate-400 sm:hidden">
                ← Vuốt ngang bảng để xem đủ các cột →
              </p>
              <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] table-fixed border-collapse text-left text-[12.5px]">
                <colgroup>
                  <col className="w-[48px]" />
                  <col />
                  <col className="w-[92px]" />
                  <col className="w-[120px]" />
                  <col className="w-[114px]" />
                </colgroup>
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    <th className="px-2 py-2.5 pl-5 text-center sm:pl-6">#</th>
                    <th className="px-2.5 py-2.5">Đơn hàng / Khách hàng</th>
                    <th className="px-2 py-2.5">Ngày giao</th>
                    <th className="px-2 py-2.5 text-right">Giá trị</th>
                    <th className="px-2 py-2.5 pr-5 text-right sm:pr-6">Còn thu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.topOrders.map((o, idx) => {
                    const payMeta = PAYMENT_STATUS_META[o.paymentStatus as PaymentStatus];
                    return (
                      <tr key={o.id} className="bg-white transition hover:bg-slate-50/70">
                        <td className="px-2 py-3 pl-5 text-center align-top sm:pl-6">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold ${
                              idx === 0
                                ? "bg-gradient-to-br from-amber-300 to-amber-500 text-white shadow-sm"
                                : idx === 1
                                ? "bg-slate-300 text-slate-700"
                                : idx === 2
                                ? "bg-orange-200 text-orange-800"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {idx + 1}
                          </span>
                        </td>
                        <td className="px-2.5 py-3 align-top">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-bold text-slate-900">{o.orderCode}</span>
                            {o.customerType === "CORPORATE" ? (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                                B2B
                              </span>
                            ) : null}
                            <span
                              className={`whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                payMeta?.badgeClass || "border-slate-200 bg-slate-50 text-slate-600"
                              }`}
                            >
                              {o.paymentLabel}
                            </span>
                          </div>
                          <div
                            className="mt-0.5 truncate text-[11.5px] text-slate-600"
                            title={o.companyName || o.customerName}
                          >
                            {o.companyName || o.customerName}
                          </div>
                          <div className="mt-0.5 truncate text-[10.5px] text-slate-400">{o.sourceLabel}</div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 align-top text-[11px] tabular-nums text-slate-600">
                          {formatDateVN(o.deliveryDate)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-right align-top font-bold tabular-nums text-slate-900">
                          {formatVND(o.totalAmount)}
                        </td>
                        <td
                          className={`whitespace-nowrap px-2 py-3 pr-5 text-right align-top text-[11.5px] font-semibold tabular-nums sm:pr-6 ${
                            o.receivable > 0 ? "text-amber-700" : "text-emerald-600"
                          }`}
                        >
                          {o.receivable > 0 ? formatVND(o.receivable) : "Đã thu đủ"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          ) : (
            <EmptyBlock
              icon={<Coins className="h-7 w-7 text-slate-300" />}
              title="Chưa có đơn hàng nào được ghi nhận doanh thu"
              hint="Khi đơn hàng giao thành công, đơn sẽ xuất hiện tại đây theo thứ tự giá trị giảm dần."
            />
          )}
        </SectionCard>

        <SectionCard
          className="report-col-2 xl:col-span-2"
          title="Top khách hàng / doanh nghiệp"
          subtitle={`Khách hàng đóng góp doanh thu lớn nhất trong kỳ (${period.label})`}
          icon={<Building2 className="h-[18px] w-[18px]" />}
          bodyClassName="flex flex-col"
        >
          {report.topCustomers.length > 0 ? (
            <>
              <ul className="flex-1 space-y-2.5">
                {report.topCustomers.map((c, idx) => (
                  <li
                    key={`${c.customerType}-${c.name}-${idx}`}
                    className={`rounded-xl border p-2.5 transition ${
                      idx === 0
                        ? "border-amber-200/80 bg-gradient-to-r from-amber-50/80 to-rose-50/40"
                        : "border-slate-200/70 bg-slate-50/40 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-extrabold ${
                            idx === 0
                              ? "bg-gradient-to-br from-amber-300 to-amber-500 text-white shadow-sm"
                              : "bg-white text-slate-500 ring-1 ring-slate-200"
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                            c.customerType === "CORPORATE"
                              ? "bg-amber-100 text-amber-700"
                              : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {c.customerType === "CORPORATE" ? (
                            <Building2 className="h-3.5 w-3.5" />
                          ) : (
                            <Users className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <span
                          className="truncate text-[12.5px] font-bold text-slate-800"
                          title={c.name}
                        >
                          {c.name}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-extrabold tabular-nums ring-1 ${
                          c.customerType === "CORPORATE"
                            ? "bg-amber-50 text-amber-800 ring-amber-100"
                            : "bg-rose-50 text-rose-800 ring-rose-100"
                        }`}
                      >
                        {formatPercentVN(c.share)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide ${
                            c.customerType === "CORPORATE"
                              ? "bg-amber-100/80 text-amber-800"
                              : "bg-rose-100/80 text-rose-800"
                          }`}
                        >
                          {c.customerType === "CORPORATE" ? "Doanh nghiệp" : "Khách lẻ"}
                        </span>
                        {c.orders} đơn đã giao
                      </span>
                      <span className="shrink-0 text-[13px] font-extrabold tabular-nums text-slate-900">
                        {formatVND(c.revenue)}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white ring-1 ring-slate-200/70">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${
                          c.customerType === "CORPORATE"
                            ? "bg-gradient-to-r from-amber-500 to-amber-300"
                            : "bg-gradient-to-r from-rose-700 to-rose-400"
                        }`}
                        style={{ width: `${Math.max(3, Math.min(100, c.share * 100))}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-4 flex items-center gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-[10.5px] leading-relaxed text-slate-500">
                <Info className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                Xếp hạng theo doanh thu ghi nhận trong kỳ. Khách lẻ tính theo tên khách hàng, doanh nghiệp tính
                theo tên công ty.
              </p>
            </>
          ) : (
            <EmptyBlock
              icon={<Users className="h-7 w-7 text-slate-300" />}
              title="Chưa có khách hàng nào phát sinh doanh thu trong kỳ"
              hint="Bảng xếp hạng sẽ tự cập nhật ngay khi đơn hàng được ghi nhận doanh thu."
            />
          )}
        </SectionCard>
      </section>

      {/* ================= NGUYÊN TẮC LẬP BÁO CÁO ================= */}
      <section className="grid grid-cols-1 gap-5">
        <SectionCard
          title="Nguyên tắc lập báo cáo &amp; lưu ý kế toán"
          subtitle="Căn cứ ghi nhận và phạm vi dữ liệu của báo cáo doanh thu"
          icon={<BookOpen className="h-[18px] w-[18px]" />}
        >
          <ul className="grid grid-cols-1 gap-x-8 gap-y-4 text-[12.5px] leading-relaxed text-slate-600 lg:grid-cols-2">
            <PrincipleItem
              icon={<ShieldCheck className="h-4 w-4" />}
              title="Nguyên tắc dồn tích (VAS 14)"
              text="Doanh thu bán hàng được ghi nhận khi quyền sở hữu hàng hóa đã chuyển giao cho khách hàng — tương ứng đơn hàng ở trạng thái “Đã giao hàng”, theo ngày giao hàng thực tế. Đơn đã hủy không được ghi nhận doanh thu."
            />
            <PrincipleItem
              icon={<HandCoins className="h-4 w-4" />}
              title="Phân biệt doanh thu và tiền khách trả trước"
              text="Tiền cọc / khách thanh toán trước của đơn chưa giao là khoản nợ phải trả (TK 131 – dư Có hoặc TK 3387), được theo dõi riêng và chỉ chuyển thành doanh thu khi hàng giao thành công."
            />
            <PrincipleItem
              icon={<Wallet className="h-4 w-4" />}
              title="Phải thu khách hàng (TK 131 – dư Nợ)"
              text="Phần còn phải thu của đơn đã giao được ghi nhận là phải thu khách hàng, bao gồm tiền COD đơn vị vận chuyển thu hộ và công nợ doanh nghiệp (B2B)."
            />
            <PrincipleItem
              icon={<Clock3 className="h-4 w-4" />}
              title="Dữ liệu realtime &amp; thời điểm lập báo cáo"
              text={`Báo cáo tự động cập nhật khi đơn hàng thay đổi (thêm, sửa trạng thái, đồng bộ Haravan) — đang cập nhật trực tiếp (lần cuối ${formatUpdatedTimeVN(
                lastUpdatedAt
              )}). Doanh thu tính theo kỳ ngày giao hàng; số dư công nợ và tiền khách trả trước là số dư hiện tại.`}
            />
            <PrincipleItem
              icon={<Info className="h-4 w-4" />}
              title="Phạm vi dữ liệu"
              text="Báo cáo dựa trên dữ liệu đơn hàng của hệ thống BỐI SAFFRON Order Hub (Web, Haravan, Facebook, Zalo B2B). Hệ thống chưa lưu ngày thu tiền từng giao dịch, giá vốn và chi phí; kế toán đối chiếu thêm với sao kê ngân hàng và sổ kế toán khi lập báo cáo tài chính chính thức."
            />
          </ul>

          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-rose-100 bg-gradient-to-r from-rose-50/80 to-amber-50/60 px-4 py-3">
            <div className="text-[11px] leading-relaxed text-slate-600">
              <div className="font-bold text-rose-900">{BRAND_NAME} · {COMPANY_NAME}</div>
              <div>Báo cáo doanh thu nội bộ phục vụ quản trị · Đơn vị tiền tệ: VNĐ</div>
            </div>
            <span className="hidden shrink-0 rounded-full bg-white px-2.5 py-1 text-[10.5px] font-bold text-rose-700 ring-1 ring-rose-100 sm:inline-block">
              {hasData ? "Đã kết nối dữ liệu đơn hàng" : "Chưa có dữ liệu đơn hàng"}
            </span>
          </div>
        </SectionCard>
      </section>
    </div>
  );
}

/* ============================================================================
 *  THÀNH PHẦN PHỤ
 * ========================================================================== */

function MiniStat({
  label,
  value,
  sub,
  icon,
  tone = "slate",
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
  tone?: "slate" | "rose";
}) {
  return (
    <div
      className={`rounded-xl border p-3.5 shadow-xs transition hover:shadow-sm ${
        tone === "rose"
          ? "border-rose-200/80 bg-rose-50/50"
          : "border-slate-200/80 bg-white"
      }`}
    >
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-50 ring-1 ring-slate-100">
          {icon}
        </span>
        <span className="text-[10.5px] font-bold uppercase leading-tight tracking-wide text-slate-500">
          {label}
        </span>
      </div>
      <div className="mt-2 text-base font-extrabold tabular-nums leading-tight text-slate-900">{value}</div>
      <div className="mt-0.5 truncate text-[10.5px] text-slate-500" title={sub}>
        {sub}
      </div>
    </div>
  );
}

function EmptyBlock({ icon, title, hint }: { icon: React.ReactNode; title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-5 pb-10 pt-6 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-50 ring-1 ring-slate-100">
        {icon}
      </div>
      <p className="mt-3 text-[13px] font-semibold text-slate-600">{title}</p>
      <p className="mt-1 max-w-sm text-[11.5px] leading-relaxed text-slate-400">{hint}</p>
    </div>
  );
}

function PrincipleItem({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-rose-50 to-amber-50 text-rose-700 ring-1 ring-rose-100">
        {icon}
      </span>
      <div>
        <div className="text-[12.5px] font-bold text-slate-800">{title}</div>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{text}</p>
      </div>
    </li>
  );
}
