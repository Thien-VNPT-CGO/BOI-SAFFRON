"use client";

import React, { useMemo, useState } from "react";
import {
  RevenueGroup,
  TrendPoint,
  formatNumberVN,
  formatPercentVN,
  formatVNDShort,
} from "@/lib/accounting";

/* ============================================================================
 *  TIỆN ÍCH TRỤC & MÀU
 * ========================================================================== */

/** Làm tròn trần trục Y lên mốc đẹp (1, 2, 2.5, 5 × 10^n) */
export function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1_000_000;
  const exponent = Math.floor(Math.log10(value));
  const fraction = value / 10 ** exponent;
  let niceFraction: number;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 2.5) niceFraction = 2.5;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;
  return niceFraction * 10 ** exponent;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/* ============================================================================
 *  BIỂU ĐỒ XU HƯỚNG DOANH THU & TIỀN THU (CỘT + ĐƯỜNG)
 * ========================================================================== */

interface TrendChartProps {
  points: TrendPoint[];
  granularity: "day" | "month";
}

export function TrendChart({ points, granularity }: TrendChartProps) {
  const [active, setActive] = useState<number | null>(null);

  const VB_W = 820;
  const VB_H = 306;
  const M = { top: 22, right: 18, bottom: 40, left: 66 };
  const plotW = VB_W - M.left - M.right;
  const plotH = VB_H - M.top - M.bottom;

  const n = points.length;
  const maxRaw = points.reduce((m, p) => Math.max(m, p.revenue, p.collected), 0);
  const yMax = niceCeil(maxRaw > 0 ? maxRaw : 1_000_000);
  const tickCount = 4;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => (yMax / tickCount) * i);

  const slot = n > 0 ? plotW / n : plotW;
  const barW = Math.max(5, Math.min(34, slot * 0.46));
  const radius = Math.min(5, barW / 2);

  const xPos = (i: number) => M.left + slot * (i + 0.5);
  const yPos = (v: number) => M.top + plotH - (Math.max(0, v) / yMax) * plotH;

  const labelIdx = useMemo(() => {
    const set = new Set<number>();
    if (n === 0) return set;
    const maxLabels = n <= 8 ? n : 9;
    const step = Math.max(1, Math.ceil(n / maxLabels));
    for (let i = 0; i < n; i += step) set.add(i);
    if (!set.has(n - 1)) {
      const last = Math.max(...set);
      if (n - 1 - last >= Math.ceil(step / 2)) set.add(n - 1);
    }
    return set;
  }, [n]);

  const linePath = useMemo(() => {
    if (n === 0) return "";
    return points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xPos(i).toFixed(2)} ${yPos(p.collected).toFixed(2)}`)
      .join(" ");
  }, [points, n, yMax]); // eslint-disable-line react-hooks/exhaustive-deps

  const areaPath = useMemo(() => {
    if (n === 0) return "";
    const base = M.top + plotH;
    const line = points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xPos(i).toFixed(2)} ${yPos(p.collected).toFixed(2)}`)
      .join(" ");
    return `${line} L ${xPos(n - 1).toFixed(2)} ${base} L ${xPos(0).toFixed(2)} ${base} Z`;
  }, [points, n, yMax]); // eslint-disable-line react-hooks/exhaustive-deps

  const activePoint = active !== null && active >= 0 && active < n ? points[active] : null;
  const hasRevenue = points.some((p) => p.revenue > 0 || p.collected > 0);

  // Vị trí tooltip (HTML) theo % chiều ngang
  const tooltipLeftPct = active !== null && n > 0 ? (xPos(active) / VB_W) * 100 : 50;
  const tooltipShift = tooltipLeftPct < 18 ? "0%" : tooltipLeftPct > 82 ? "-100%" : "-50%";

  if (n === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-sm text-slate-400">
        Chưa có dữ liệu để vẽ biểu đồ.
      </div>
    );
  }

  return (
    <div>
      {/* Chú giải */}
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] font-medium text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-b from-rose-600 to-rose-400" />
          Doanh thu ghi nhận (TK 511)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="relative inline-flex h-[3px] w-5 items-center rounded-full bg-teal-600">
            <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-teal-600 bg-white" />
          </span>
          Tiền đã thu (TK 111, 112)
        </span>
        <span className="ml-auto hidden text-[10.5px] text-slate-400 sm:inline">
          Đơn vị: VNĐ · {granularity === "day" ? "theo ngày giao hàng" : "theo tháng giao hàng"}
        </span>
      </div>

      <div className="relative select-none">
        <svg
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          className="h-auto w-full overflow-visible"
          role="img"
          aria-label="Biểu đồ xu hướng doanh thu và tiền đã thu"
          onMouseLeave={() => setActive(null)}
        >
          <defs>
            <linearGradient id="revBarGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#be123c" />
              <stop offset="100%" stopColor="#fb7185" />
            </linearGradient>
            <linearGradient id="revBarGradActive" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#881337" />
              <stop offset="100%" stopColor="#f43f5e" />
            </linearGradient>
            <linearGradient id="colLineGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0d9488" stopOpacity="0.20" />
              <stop offset="100%" stopColor="#0d9488" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Lưới ngang + nhãn trục Y */}
          {ticks.map((t, i) => {
            const y = M.top + plotH - (t / yMax) * plotH;
            return (
              <g key={i}>
                <line
                  x1={M.left}
                  x2={VB_W - M.right}
                  y1={y}
                  y2={y}
                  stroke={i === 0 ? "#cbd5e1" : "#e2e8f0"}
                  strokeWidth={i === 0 ? 1.2 : 1}
                  strokeDasharray={i === 0 ? undefined : "3 4"}
                />
                <text
                  x={M.left - 9}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400"
                  style={{ fontSize: 10.5, fontVariantNumeric: "tabular-nums" }}
                >
                  {formatVNDShort(t)}
                </text>
              </g>
            );
          })}

          {/* Vùng tô dưới đường tiền thu */}
          {hasRevenue && areaPath ? <path d={areaPath} fill="url(#colLineGrad)" /> : null}

          {/* Cột doanh thu */}
          {points.map((p, i) => {
            const h = (Math.max(0, p.revenue) / yMax) * plotH;
            if (h <= 0) return null;
            const x = xPos(i) - barW / 2;
            const y = M.top + plotH - h;
            const r = Math.min(radius, h, barW / 2);
            const isActive = active === i;
            const dim = active !== null && !isActive;
            // Bo góc trên, đáy phẳng
            const d =
              h <= r
                ? `M ${x} ${y + h} L ${x} ${y + h / 2} Q ${x} ${y} ${x + r} ${y} L ${x + barW - r} ${y} Q ${x + barW} ${y} ${x + barW} ${y + h / 2} L ${x + barW} ${y + h} Z`
                : `M ${x} ${y + h} L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} L ${x + barW - r} ${y} Q ${x + barW} ${y} ${x + barW} ${y + r} L ${x + barW} ${y + h} Z`;
            return (
              <path
                key={p.key}
                d={d}
                fill={isActive ? "url(#revBarGradActive)" : "url(#revBarGrad)"}
                opacity={dim ? 0.32 : 0.94}
                style={{ transition: "opacity 180ms ease, fill 180ms ease" }}
              />
            );
          })}

          {/* Đường tiền đã thu */}
          {hasRevenue ? (
            <>
              <path
                d={linePath}
                fill="none"
                stroke="#0f766e"
                strokeWidth={2.4}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity={active === null ? 1 : 0.85}
              />
              {points.map((p, i) => {
                if (p.collected <= 0 && p.revenue <= 0) return null;
                const isActive = active === i;
                return (
                  <circle
                    key={p.key}
                    cx={xPos(i)}
                    cy={yPos(p.collected)}
                    r={isActive ? 5 : 3.2}
                    fill={isActive ? "#0f766e" : "#ffffff"}
                    stroke="#0f766e"
                    strokeWidth={2.2}
                    style={{ transition: "r 150ms ease, fill 150ms ease" }}
                  />
                );
              })}
            </>
          ) : null}

          {/* Đường gióng khi hover */}
          {active !== null && active < n ? (
            <line
              x1={xPos(active)}
              x2={xPos(active)}
              y1={M.top - 4}
              y2={M.top + plotH}
              stroke="#94a3b8"
              strokeWidth={1}
              strokeDasharray="4 3"
              className="pointer-events-none"
            />
          ) : null}

          {/* Nhãn trục X */}
          {points.map((p, i) =>
            labelIdx.has(i) ? (
              <text
                key={p.key}
                x={xPos(i)}
                y={VB_H - 14}
                textAnchor="middle"
                className={active === i ? "fill-rose-700 font-semibold" : "fill-slate-500"}
                style={{ fontSize: 10.5 }}
              >
                {p.label}
              </text>
            ) : null
          )}

          {/* Vùng bắt sự kiện hover / chạm */}
          {points.map((p, i) => (
            <rect
              key={p.key}
              x={M.left + slot * i}
              y={M.top}
              width={slot}
              height={plotH + 22}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={() => setActive(i)}
              onClick={() => setActive((cur) => (cur === i ? null : i))}
            />
          ))}

          {/* Thông báo khi chưa có doanh thu */}
          {!hasRevenue ? (
            <text
              x={M.left + plotW / 2}
              y={M.top + plotH / 2}
              textAnchor="middle"
              className="fill-slate-400"
              style={{ fontSize: 12.5 }}
            >
              Chưa phát sinh doanh thu trong kỳ này
            </text>
          ) : null}
        </svg>

        {/* Tooltip */}
        {activePoint ? (
          <div
            className="pointer-events-none absolute top-0 z-10 min-w-[196px] max-w-[240px] rounded-xl border border-slate-700/60 bg-slate-900/95 px-3.5 py-3 text-white shadow-xl backdrop-blur"
            style={{
              left: `${tooltipLeftPct}%`,
              transform: `translate(${tooltipShift}, 0)`,
            }}
          >
            <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">
              {activePoint.tooltipLabel}
            </div>
            <div className="mt-2 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <span className="h-2 w-2 rounded-sm bg-rose-400" />
                  Doanh thu
                </span>
                <span className="font-bold tabular-nums">
                  {formatNumberVN(activePoint.revenue)} đ
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-teal-400" />
                  Tiền đã thu
                </span>
                <span className="font-bold tabular-nums">
                  {formatNumberVN(activePoint.collected)} đ
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-1.5 text-slate-300">
                <span>Số đơn ghi nhận</span>
                <span className="font-semibold tabular-nums text-white">
                  {activePoint.orders} đơn
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ============================================================================
 *  BIỂU ĐỒ VÀNH KHĂN (DONUT) CÓ CHÚ GIẢI TƯƠNG TÁC
 * ========================================================================== */

interface DonutChartProps {
  data: RevenueGroup[];
  total: number;
  centerCaption: string;
  emptyText?: string;
}

export function DonutChart({ data, total, centerCaption, emptyText = "Chưa có dữ liệu" }: DonutChartProps) {
  const [active, setActive] = useState<string | null>(null);
  const items = data.filter((d) => d.revenue > 0);
  const sum = items.reduce((s, d) => s + d.revenue, 0);

  const R = 74;
  const STROKE = 24;
  const STROKE_ACTIVE = 29;
  const C = 2 * Math.PI * R;
  const VB = 220;

  const activeItem = active ? items.find((d) => d.key === active) || null : null;

  // Tính offset tích lũy
  let cumulative = 0;
  const segments = items.map((item) => {
    const fraction = sum > 0 ? item.revenue / sum : 0;
    const start = cumulative;
    cumulative += fraction;
    const dash = Math.max(0, fraction * C - (items.length > 1 ? 2 : 0));
    return {
      item,
      dash,
      offset: -start * C,
      fraction,
    };
  });

  return (
    <div>
      <div className="relative mx-auto h-[208px] w-[208px]">
        <svg viewBox={`0 0 ${VB} ${VB}`} className="h-full w-full -rotate-90" role="img" aria-label={centerCaption}>
          <circle cx={VB / 2} cy={VB / 2} r={R} fill="none" stroke="#f1f5f9" strokeWidth={STROKE} />
          {segments.map(({ item, dash, offset }) => {
            const isActive = active === item.key;
            const dim = active !== null && !isActive;
            return (
              <circle
                key={item.key}
                cx={VB / 2}
                cy={VB / 2}
                r={R}
                fill="none"
                stroke={item.color}
                strokeWidth={isActive ? STROKE_ACTIVE : STROKE}
                strokeDasharray={`${dash} ${C - dash}`}
                strokeDashoffset={offset}
                strokeLinecap="butt"
                opacity={dim ? 0.35 : 1}
                className="cursor-pointer"
                style={{
                  transition:
                    "stroke-width 200ms ease, opacity 200ms ease, stroke-dasharray 650ms cubic-bezier(0.22, 1, 0.36, 1), stroke-dashoffset 650ms cubic-bezier(0.22, 1, 0.36, 1)",
                }}
                onMouseEnter={() => setActive(item.key)}
                onMouseLeave={() => setActive(null)}
                onClick={() => setActive((cur) => (cur === item.key ? null : item.key))}
              />
            );
          })}
        </svg>

        {/* Nội dung giữa vòng */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          {sum > 0 ? (
            activeItem ? (
              <>
                <span className="max-w-[130px] truncate text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                  {activeItem.label}
                </span>
                <span className="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900">
                  {formatVNDShort(activeItem.revenue)}
                </span>
                <span className="mt-0.5 text-[11px] font-semibold text-rose-700">
                  {formatPercentVN(activeItem.share)} · {activeItem.orders} đơn
                </span>
              </>
            ) : (
              <>
                <span className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                  {centerCaption}
                </span>
                <span className="mt-0.5 text-xl font-extrabold tabular-nums text-slate-900">
                  {formatVNDShort(sum)}
                </span>
                <span className="mt-0.5 text-[11px] text-slate-500">
                  {items.reduce((s, d) => s + d.orders, 0)} đơn đã giao
                </span>
              </>
            )
          ) : (
            <>
              <span className="text-xs font-semibold text-slate-400">{emptyText}</span>
              <span className="mt-1 text-lg font-bold tabular-nums text-slate-300">0 đ</span>
            </>
          )}
        </div>
      </div>

      {/* Chú giải */}
      {items.length > 0 ? (
        <ul className="mt-5 space-y-2.5">
          {items.map((item) => {
            const isActive = active === item.key;
            const dim = active !== null && !isActive;
            return (
              <li
                key={item.key}
                onMouseEnter={() => setActive(item.key)}
                onMouseLeave={() => setActive(null)}
                onClick={() => setActive((cur) => (cur === item.key ? null : item.key))}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1 text-xs transition ${
                  isActive ? "bg-slate-50" : ""
                } ${dim ? "opacity-55" : ""}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="truncate font-medium text-slate-700">{item.label}</span>
                  <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                    {item.orders} đơn
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-bold tabular-nums text-slate-900">
                    {formatVNDShort(item.revenue)}
                  </span>
                  <span className="block text-[10.5px] font-semibold text-slate-400">
                    {formatPercentVN(item.share)}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-4 text-center text-xs text-slate-400">
          Doanh thu trong kỳ sẽ được phân bổ theo tỷ trọng tại đây.
        </p>
      )}
      {total > 0 && sum > 0 && Math.abs(total - sum) > 1 ? (
        <p className="mt-2 text-center text-[10.5px] text-slate-400">
          Tổng hiển thị: {formatNumberVN(sum)} đ
        </p>
      ) : null}
    </div>
  );
}

/* ============================================================================
 *  THANH PHÂN ĐOẠN (STACKED BAR) — DÙNG CHO CƠ CẤU KHÁCH HÀNG / PHỄU ĐƠN
 * ========================================================================== */

export interface StackedSegment {
  key: string;
  label: string;
  color: string;
  value: number;
}

interface StackedBarProps {
  segments: StackedSegment[];
  height?: number;
  activeKey?: string | null;
  onActiveKeyChange?: (key: string | null) => void;
  emptyText?: string;
}

export function StackedBar({
  segments,
  height = 14,
  activeKey = null,
  onActiveKeyChange,
  emptyText = "Chưa có dữ liệu",
}: StackedBarProps) {
  const visible = segments.filter((s) => s.value > 0);
  const total = visible.reduce((s, x) => s + x.value, 0);

  if (total <= 0) {
    return (
      <div
        className="flex items-center justify-center rounded-full bg-slate-100 text-[10.5px] font-medium text-slate-400"
        style={{ height }}
      >
        {emptyText}
      </div>
    );
  }

  return (
    <div
      className="flex w-full overflow-hidden rounded-full bg-slate-100"
      style={{ height }}
      onMouseLeave={() => onActiveKeyChange?.(null)}
    >
      {visible.map((seg) => {
        const pct = (seg.value / total) * 100;
        const isActive = activeKey === seg.key;
        const dim = activeKey !== null && !isActive;
        return (
          <div
            key={seg.key}
            title={`${seg.label}: ${formatPercentVN(seg.value / total)}`}
            onMouseEnter={() => onActiveKeyChange?.(seg.key)}
            onClick={() => onActiveKeyChange?.(activeKey === seg.key ? null : seg.key)}
            className="h-full cursor-pointer transition-all duration-300 first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${pct}%`,
              backgroundColor: seg.color,
              opacity: dim ? 0.32 : 1,
              minWidth: pct > 0 ? 3 : 0,
            }}
          />
        );
      })}
    </div>
  );
}

/* ============================================================================
 *  SPARKLINE NHỎ CHO THẺ KPI
 * ========================================================================== */

interface SparklineProps {
  values: number[];
  color: string;
  id: string;
}

export function Sparkline({ values, color, id }: SparklineProps) {
  const W = 132;
  const H = 40;
  const PAD = 3;
  const max = Math.max(...values, 0);
  const min = 0;
  const span = max - min || 1;
  const n = values.length;

  const pts = values.map((v, i) => {
    const x = n <= 1 ? W / 2 : PAD + (i / (n - 1)) * (W - PAD * 2);
    const y = H - PAD - ((v - min) / span) * (H - PAD * 2);
    return [x, y] as const;
  });

  const line =
    pts.length > 0
      ? pts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`).join(" ")
      : "";
  const area =
    pts.length > 0
      ? `${line} L ${pts[pts.length - 1][0].toFixed(1)} ${H} L ${pts[0][0].toFixed(1)} ${H} Z`
      : "";
  const last = pts[pts.length - 1];

  if (n === 0 || max <= 0) {
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="h-10 w-[132px]" aria-hidden="true">
        <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} stroke="#e2e8f0" strokeWidth={2} strokeDasharray="4 4" />
      </svg>
    );
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-10 w-[132px]" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      {last ? <circle cx={last[0]} cy={last[1]} r={3} fill="#fff" stroke={color} strokeWidth={2} /> : null}
    </svg>
  );
}

/* ============================================================================
 *  ĐỒNG HỒ TỶ LỆ THU TIỀN (GAUGE)
 * ========================================================================== */

interface GaugeProps {
  ratio: number; // 0..1
  color?: string;
}

export function CollectionGauge({ ratio, color = "#0d9488" }: GaugeProps) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const R = 30;
  const C = 2 * Math.PI * R;
  const dash = clamped * C;
  return (
    <div className="relative h-[78px] w-[78px] shrink-0">
      <svg viewBox="0 0 78 78" className="h-full w-full -rotate-90">
        <circle cx="39" cy="39" r={R} fill="none" stroke="currentColor" strokeWidth="8" className="text-slate-100" />
        <circle
          cx="39"
          cy="39"
          r={R}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${C - dash}`}
          style={{ transition: "stroke-dasharray 700ms cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-sm font-extrabold tabular-nums text-slate-800">
          {(clamped * 100).toLocaleString("vi-VN", { maximumFractionDigits: 0 })}%
        </span>
      </div>
    </div>
  );
}

/** Định dạng ngày giờ cập nhật (giờ VN) cho nhãn realtime */
export function formatUpdatedTimeVN(date: Date | null): string {
  if (!date) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export { pad2 };
