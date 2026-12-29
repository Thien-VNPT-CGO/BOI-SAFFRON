"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Store,
  User,
  Users,
} from "lucide-react";
import {
  APP_NAME,
  BRAND_NAME,
  COMPANY_ADDRESS,
  COMPANY_NAME,
  SEASON_LABEL,
} from "@/lib/brand";

interface Props {
  defaultUsername: string;
  temporaryPassword: string | null;
  mustChangePassword: boolean;
  /** Đường dẫn nội bộ cần quay lại sau khi đăng nhập (VD: link file logo PDF từ Google Sheet) */
  nextPath?: string | null;
}

export default function LoginForm({
  defaultUsername,
  temporaryPassword,
  nextPath,
}: Props) {
  const [username, setUsername] = useState(defaultUsername);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const year = new Date().getFullYear();

  async function handleCopy() {
    if (!temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Không thể sao chép tự động. Vui lòng bôi đen và sao chép mật khẩu thủ công.");
    }
  }

  function fillTemporaryPassword() {
    if (!temporaryPassword) return;
    setUsername(defaultUsername);
    setPassword(temporaryPassword);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    setError(null);

    if (!username.trim() || !password) {
      setError("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });

      let data: {
        ok?: boolean;
        error?: string;
        remainingAttempts?: number;
        mustChangePassword?: boolean;
      } = {};
      try {
        data = await res.json();
      } catch {
        // bỏ qua nếu body không phải JSON
      }

      if (!res.ok || !data.ok) {
        let message = data.error || "Đăng nhập thất bại. Vui lòng thử lại.";
        if (typeof data.remainingAttempts === "number" && data.remainingAttempts > 0) {
          message += ` Còn ${data.remainingAttempts} lần thử.`;
        }
        setError(message);
        setLoading(false);
        return;
      }

      // Đăng nhập thành công → quay lại link đang mở (nếu có) hoặc vào trang quản trị.
      // Nếu bắt buộc đổi mật khẩu lần đầu thì luôn vào trang quản trị để đổi mật khẩu trước.
      const safeNext =
        typeof nextPath === "string" &&
        nextPath.startsWith("/") &&
        !nextPath.startsWith("//") &&
        !nextPath.startsWith("/\\")
          ? nextPath
          : null;
      window.location.assign(!data.mustChangePassword && safeNext ? safeNext : "/");
    } catch {
      setError("Không kết nối được tới máy chủ. Vui lòng kiểm tra mạng và thử lại.");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-rose-50 via-amber-50/70 to-rose-50 p-4 sm:p-6">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-rose-100 bg-white shadow-2xl shadow-rose-900/10 lg:grid-cols-[1.05fr_1fr]">
        {/* ===== Cột trái: thương hiệu ===== */}
        <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-rose-950 via-rose-800 to-amber-700 p-9 text-white lg:flex">
          <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-amber-400/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-rose-400/20 blur-3xl" />

          <div className="relative">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/25 backdrop-blur">
                <Store className="h-6 w-6 text-amber-200" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-2xl font-extrabold tracking-tight">{BRAND_NAME}</span>
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-200 ring-1 ring-white/20">
                    Order Hub
                  </span>
                </div>
                <p className="text-xs font-medium text-rose-100/80">{SEASON_LABEL}</p>
              </div>
            </div>

            <h2 className="mt-10 text-3xl font-bold leading-tight tracking-tight">
              Sổ đơn hàng Tết,
              <br />
              đồng bộ realtime về
              <br />
              <span className="text-amber-300">Google Sheets.</span>
            </h2>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-rose-100/85">
              Một màn hình duy nhất để tiếp nhận, theo dõi giao hàng, công nợ và đồng bộ đơn
              Khách lẻ – Doanh nghiệp B2B lên 2 tab Google Sheets.
            </p>

            <ul className="mt-8 space-y-3.5 text-sm text-rose-50/95">
              <li className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <Users className="h-4 w-4 text-amber-200" />
                </span>
                <span>Quản lý đơn Khách lẻ &amp; Hợp đồng Doanh nghiệp B2B tập trung</span>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-300" />
                </span>
                <span>Đồng bộ realtime 2 tab <strong className="font-semibold">Khach_Le</strong> &amp; <strong className="font-semibold">Doanh_Nghiep</strong></span>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <RefreshCw className="h-4 w-4 text-sky-300" />
                </span>
                <span>Tự động nhận đơn từ Haravan, Website, Facebook &amp; Zalo B2B</span>
              </li>
            </ul>
          </div>

          <div className="relative mt-10 border-t border-white/15 pt-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-200">
              {COMPANY_NAME}
            </p>
            <p className="mt-1 text-xs text-rose-100/75">Trụ sở: {COMPANY_ADDRESS}</p>
          </div>
        </div>

        {/* ===== Cột phải: form đăng nhập ===== */}
        <div className="flex flex-col justify-center p-7 sm:p-10">
          {/* Logo gọn cho màn hình nhỏ */}
          <div className="mb-7 flex items-center gap-3 lg:hidden">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-rose-800 via-rose-600 to-amber-500 text-white shadow-sm">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-extrabold tracking-tight text-rose-800">
                  {BRAND_NAME}
                </span>
                <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  Order Hub
                </span>
              </div>
              <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                {COMPANY_NAME}
              </p>
            </div>
          </div>

          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Khu vực quản trị nội bộ
            </div>
            <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
              Đăng nhập hệ thống
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Sử dụng tài khoản được cấp để truy cập {APP_NAME}.
            </p>
          </div>

          {/* Thông báo mật khẩu tự sinh của tài khoản admin */}
          {temporaryPassword && (
            <div className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4">
              <div className="flex items-start gap-2.5">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-amber-800">
                    Tài khoản mặc định “{defaultUsername}” — mật khẩu tự sinh
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-amber-900/90">
                    Hệ thống vừa khởi tạo tài khoản quản trị mặc định với mật khẩu ngẫu nhiên.
                    Hãy sao chép mật khẩu bên dưới để đăng nhập, sau đó{" "}
                    <strong>đổi mật khẩu mới ngay khi được yêu cầu</strong>. Mật khẩu tạm này chỉ
                    hiển thị cho đến khi bạn đổi mật khẩu lần đầu.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <code className="select-all rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-base font-bold tracking-wider text-amber-950 shadow-xs">
                      {temporaryPassword}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" /> Đã chép
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Sao chép
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={fillTemporaryPassword}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-600 px-2.5 py-2 text-xs font-semibold text-white transition hover:bg-amber-700"
                    >
                      <LogIn className="h-3.5 w-3.5" /> Điền vào ô mật khẩu
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="username" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Tên đăng nhập
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  disabled={loading}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-100 disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  disabled={loading}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-11 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-100 disabled:bg-slate-50"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  title={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-700 to-rose-600 text-sm font-bold text-white shadow-md shadow-rose-600/20 transition hover:from-rose-800 hover:to-rose-700 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang kiểm tra đăng nhập...
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" /> Đăng nhập
                </>
              )}
            </button>
          </form>

          <p className="mt-5 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-400">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
            Mật khẩu được mã hóa một chiều (scrypt + salt) và phiên đăng nhập lưu bằng cookie
            HttpOnly, tự động hết hạn sau 7 ngày.
          </p>

          <div className="mt-8 border-t border-slate-100 pt-4 text-[11px] leading-relaxed text-slate-400">
            <p className="font-semibold text-slate-600">
              {BRAND_NAME}
              <span className="mx-1.5 font-normal text-slate-300">|</span>
              {COMPANY_NAME}
            </p>
            <p className="mt-0.5">
              Trụ sở: {COMPANY_ADDRESS} · © {year} {BRAND_NAME}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
