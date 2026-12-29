"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  X,
} from "lucide-react";
import type { SafeUser } from "@/lib/auth";

interface Props {
  open: boolean;
  /** true = bắt buộc đổi mật khẩu lần đầu (không thể đóng khi chưa đổi xong) */
  forced?: boolean;
  username: string;
  onClose: () => void;
  onChanged?: (user: SafeUser) => void;
}

function RuleItem({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li
      className={`flex items-center gap-1.5 text-[11px] ${
        ok ? "text-emerald-700" : "text-slate-400"
      }`}
    >
      <span
        className={`flex h-4 w-4 items-center justify-center rounded-full ${
          ok ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-400"
        }`}
      >
        {ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
      </span>
      {label}
    </li>
  );
}

export default function ChangePasswordModal({
  open,
  forced = false,
  username,
  onClose,
  onChanged,
}: Props) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successUser, setSuccessUser] = useState<SafeUser | null>(null);

  useEffect(() => {
    if (open) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowCurrent(false);
      setShowNew(false);
      setSubmitting(false);
      setError(null);
      setSuccessUser(null);
    }
  }, [open]);

  if (!open) return null;

  const ruleLength = newPassword.length >= 8;
  const ruleLetter = /[A-Za-z]/.test(newPassword);
  const ruleDigit = /[0-9]/.test(newPassword);
  const ruleNoSpace = newPassword.length > 0 && !/\s/.test(newPassword);
  const ruleDifferent =
    newPassword.length > 0 && currentPassword.length > 0 && newPassword !== currentPassword;
  const ruleMatch = newPassword.length > 0 && newPassword === confirmPassword;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("Vui lòng nhập đầy đủ mật khẩu hiện tại, mật khẩu mới và xác nhận.");
      return;
    }
    if (!ruleLength) {
      setError("Mật khẩu mới phải có ít nhất 8 ký tự.");
      return;
    }
    if (!ruleLetter || !ruleDigit) {
      setError("Mật khẩu mới phải có ít nhất 1 chữ cái và 1 chữ số.");
      return;
    }
    if (/\s/.test(newPassword)) {
      setError("Mật khẩu mới không được chứa khoảng trắng.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Mật khẩu mới phải khác mật khẩu hiện tại.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Xác nhận mật khẩu mới không khớp.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      let data: { ok?: boolean; error?: string; user?: SafeUser } = {};
      try {
        data = await res.json();
      } catch {
        // bỏ qua
      }

      if (!res.ok || !data.ok) {
        setError(data.error || "Không thể đổi mật khẩu. Vui lòng thử lại.");
        setSubmitting(false);
        return;
      }

      setSubmitting(false);
      if (data.user) {
        setSuccessUser(data.user);
        onChanged?.(data.user);
      } else {
        // Trường hợp hiếm: server không trả user → vẫn coi như thành công
        setSuccessUser({
          id: "",
          username,
          displayName: null,
          role: "ADMIN",
          canCreateOrders: true,
          mustChangePassword: false,
          lastLoginAt: null,
          passwordUpdatedAt: null,
        });
      }
    } catch {
      setError("Không kết nối được tới máy chủ. Vui lòng thử lại.");
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        // Chỉ đóng khi click nền nếu không bắt buộc
        if (e.target === e.currentTarget && !forced && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between border-b px-6 py-4 ${
            forced ? "border-amber-200 bg-amber-50" : "border-slate-100"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                forced ? "bg-amber-100 text-amber-700" : "bg-rose-50 text-rose-700"
              }`}
            >
              {forced ? <ShieldAlert className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
            </span>
            <div>
              <h2 id="change-password-title" className="text-base font-bold text-slate-900">
                {forced ? "Đổi mật khẩu lần đầu" : "Đổi mật khẩu"}
              </h2>
              <p className="text-[11px] text-slate-500">
                Tài khoản: <span className="font-semibold text-slate-700">{username}</span>
              </p>
            </div>
          </div>
          {!forced && (
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Đóng"
              className="cursor-pointer rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {successUser ? (
          /* ===== Trạng thái thành công ===== */
          <div className="px-6 py-8 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h3 className="mt-4 text-lg font-bold text-slate-900">Đổi mật khẩu thành công!</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              Mật khẩu mới đã được lưu. Hãy dùng mật khẩu mới cho những lần đăng nhập tiếp theo.
              {forced && (
                <>
                  {" "}
                  Mật khẩu tự sinh ban đầu đã được vô hiệu hóa và các phiên đăng nhập ở thiết bị
                  khác đã bị đăng xuất.
                </>
              )}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-6 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-700 text-sm font-bold text-white shadow-sm transition hover:bg-rose-800"
            >
              <CheckCircle2 className="h-4 w-4" />
              {forced ? "Tiếp tục sử dụng hệ thống" : "Đóng"}
            </button>
          </div>
        ) : (
          /* ===== Form đổi mật khẩu ===== */
          <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5" noValidate>
            {forced && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Bạn đang đăng nhập bằng <strong>mật khẩu tự sinh</strong>. Vì lý do bảo mật, vui
                  lòng đặt mật khẩu riêng của bạn để tiếp tục sử dụng hệ thống.
                </span>
              </div>
            )}

            <div>
              <label htmlFor="cp-current" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Mật khẩu hiện tại <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="cp-current"
                  type={showCurrent ? "text" : "password"}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={forced ? "Nhập mật khẩu tự sinh vừa đăng nhập" : "Nhập mật khẩu hiện tại"}
                  disabled={submitting}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-10 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-100 disabled:bg-slate-50"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((v) => !v)}
                  aria-label={showCurrent ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="cp-new" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Mật khẩu mới <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="cp-new"
                  type={showNew ? "text" : "password"}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Ít nhất 8 ký tự, gồm chữ và số"
                  disabled={submitting}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-10 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-100 disabled:bg-slate-50"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  aria-label={showNew ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <ul className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5">
                <RuleItem ok={ruleLength} label="Ít nhất 8 ký tự" />
                <RuleItem ok={ruleLetter && ruleDigit} label="Có chữ cái và chữ số" />
                <RuleItem ok={ruleNoSpace} label="Không chứa khoảng trắng" />
                <RuleItem
                  ok={ruleDifferent && newPassword.toLowerCase() !== username.toLowerCase()}
                  label="Khác mật khẩu cũ & tên đăng nhập"
                />
              </ul>
            </div>

            <div>
              <label htmlFor="cp-confirm" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Xác nhận mật khẩu mới <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="cp-confirm"
                  type={showNew ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu mới"
                  disabled={submitting}
                  className={`h-10 w-full rounded-xl border bg-white pl-10 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:ring-4 disabled:bg-slate-50 ${
                    confirmPassword.length > 0
                      ? ruleMatch
                        ? "border-emerald-300 focus:border-emerald-400 focus:ring-emerald-100"
                        : "border-rose-300 focus:border-rose-400 focus:ring-rose-100"
                      : "border-slate-200 focus:border-rose-400 focus:ring-rose-100"
                  }`}
                />
              </div>
              {confirmPassword.length > 0 && !ruleMatch && (
                <p className="mt-1 text-[11px] text-rose-600">Xác nhận mật khẩu mới chưa khớp.</p>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              {!forced && (
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="h-10 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Hủy
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-700 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Đang lưu...
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4" /> Cập nhật mật khẩu
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
