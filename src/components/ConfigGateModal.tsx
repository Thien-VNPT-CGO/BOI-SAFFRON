"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe,
  Link2,
  Loader2,
  Lock,
  X,
} from "lucide-react";

export type ConfigGateFeature = "haravan" | "sheets" | "website";

interface Props {
  open: boolean;
  feature: ConfigGateFeature | null;
  onClose: () => void;
  /** Gọi sau khi server xác nhận mật khẩu đúng (cookie mở khóa đã được cấp) */
  onUnlocked: () => void;
}

const FEATURE_META: Record<
  ConfigGateFeature,
  { title: string; subtitle: string; iconWrapClass: string; icon: React.ReactNode }
> = {
  haravan: {
    title: "Xác thực mở Liên kết Haravan",
    subtitle: "Nhập mật khẩu để vào cấu hình kết nối Haravan.",
    iconWrapClass: "bg-sky-50 text-sky-600 ring-1 ring-sky-100",
    icon: <Link2 className="h-5 w-5" />,
  },
  sheets: {
    title: "Xác thực mở Cài đặt Google Sheet",
    subtitle: "Nhập mật khẩu để vào cấu hình đồng bộ Google Sheets.",
    iconWrapClass: "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100",
    icon: <FileSpreadsheet className="h-5 w-5" />,
  },
  website: {
    title: "Xác thực mở Liên kết Website",
    subtitle: "Nhập mật khẩu để vào cấu hình lấy đơn hàng từ boisaffron.vn.",
    iconWrapClass: "bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100",
    icon: <Globe className="h-5 w-5" />,
  },
};

export default function ConfigGateModal({ open, feature, onClose, onUnlocked }: Props) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Mỗi lần mở hộp thoại: xóa sạch trạng thái cũ và tự focus ô mật khẩu
  useEffect(() => {
    if (!open) return;
    setPassword("");
    setShowPassword(false);
    setError(null);
    setSubmitting(false);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open, feature]);

  // Phím Esc để đóng (trừ khi đang kiểm tra mật khẩu)
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  // Ô mật khẩu bị disabled trong lúc kiểm tra nên mất focus;
  // khi kiểm tra xong mà có lỗi → tự focus lại để người dùng nhập ngay.
  useEffect(() => {
    if (open && !submitting && error) {
      inputRef.current?.focus();
    }
  }, [open, submitting, error]);

  if (!open || !feature) return null;

  const meta = FEATURE_META[feature];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!password) {
      setError("Vui lòng nhập mật khẩu.");
      inputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({} as { error?: string }));

      if (res.status === 401) {
        setError(
          data.error ||
            "Mật khẩu bảo vệ cấu hình không đúng. Vui lòng thử lại (lưu ý: đây không phải mật khẩu đăng nhập app hay website)."
        );
        setPassword("");
        inputRef.current?.focus();
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || "Không thể xác thực mật khẩu. Vui lòng thử lại.");
      }

      onUnlocked();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể kết nối tới máy chủ. Vui lòng thử lại."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="config-gate-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${meta.iconWrapClass}`}
            >
              {meta.icon}
            </span>
            <div>
              <h2 id="config-gate-title" className="text-base font-bold text-slate-900">
                {meta.title}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">{meta.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng"
            title="Đóng"
            className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3" noValidate>
          <div className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Chức năng này được bảo vệ bằng mật khẩu cấu hình riêng (không phải mật khẩu
              đăng nhập app hay website). Vui lòng nhập mật khẩu để tiếp tục.
            </span>
          </div>

          <div>
            <label
              htmlFor="config-gate-password"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Mật khẩu truy cập
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="config-gate-password"
                name="config-gate-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Nhập mật khẩu..."
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={submitting}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "config-gate-error" : undefined}
                className={`w-full rounded-lg border px-3 py-2.5 pr-11 text-sm outline-none transition focus:ring-2 disabled:bg-slate-50 ${
                  error
                    ? "border-rose-300 focus:border-rose-400 focus:ring-rose-100"
                    : "border-slate-200 focus:border-rose-400 focus:ring-rose-100"
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                disabled={submitting}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                title={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center text-slate-400 hover:text-slate-700 disabled:cursor-not-allowed"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              id="config-gate-error"
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="cursor-pointer rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting || password.length === 0}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              {submitting ? "Đang kiểm tra..." : "Mở khóa"}
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-400">
            Mỗi lần mở “Liên kết Website”, “Liên kết Haravan” hoặc “Cài đặt Google Sheet”, bạn
            đều cần nhập mật khẩu. Liên hệ quản trị viên hệ thống nếu quên mật khẩu.
          </p>
        </form>
      </div>
    </div>
  );
}
