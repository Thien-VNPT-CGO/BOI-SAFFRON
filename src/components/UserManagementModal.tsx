"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { SafeUser } from "@/lib/auth";

interface ManagedUser {
  id: string;
  username: string;
  displayName: string | null;
  role: string;
  canCreateOrders: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  orderCount?: number;
}

interface Credentials {
  title: string;
  username: string;
  password: string;
  generated: boolean;
}

interface Props {
  open: boolean;
  currentUser: SafeUser;
  onClose: () => void;
}

function isAdminRole(role: string): boolean {
  return String(role || "").toUpperCase() === "ADMIN";
}

function formatDateTimeVN(value: string | null | undefined): string {
  if (!value) return "Chưa đăng nhập";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export default function UserManagementModal({ open, currentUser, onClose }: Props) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [copied, setCopied] = useState(false);

  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [canCreateOrders, setCanCreateOrders] = useState(true);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/users", { cache: "no-store" });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        users?: ManagedUser[];
        error?: string;
      };
      if (!res.ok || !data.users) {
        setLoadError(data.error || "Không thể tải danh sách tài khoản.");
        setUsers([]);
        return;
      }
      setUsers(data.users);
    } catch {
      setLoadError("Không kết nối được tới máy chủ. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setCredentials(null);
    setCopied(false);
    setFormError(null);
    setUsername("");
    setDisplayName("");
    setPassword("");
    setShowPassword(false);
    setCanCreateOrders(true);
    void loadUsers();
  }, [open, loadUsers]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !creating && !busyId) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, creating, busyId, onClose]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!open) return null;

  async function copyCredentials() {
    if (!credentials) return;
    const text = `Tên đăng nhập: ${credentials.username}\nMật khẩu: ${credentials.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Trình duyệt chặn clipboard — admin có thể bôi đen và sao chép thủ công
    }
  }

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (creating) return;
    setFormError(null);

    const normalizedUsername = username.trim().toLowerCase();
    if (!normalizedUsername) {
      setFormError("Vui lòng nhập tên đăng nhập cho nhân viên.");
      return;
    }
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(normalizedUsername)) {
      setFormError(
        "Tên đăng nhập phải dài 3–32 ký tự, chỉ gồm chữ thường, số, dấu chấm, gạch dưới hoặc gạch ngang."
      );
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: normalizedUsername,
          displayName: displayName.trim(),
          password: password.trim() ? password : undefined,
          canCreateOrders,
        }),
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: ManagedUser;
        initialPassword?: string;
        generatedPassword?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.user || !data.initialPassword) {
        setFormError(data.error || "Không thể tạo tài khoản nhân viên. Vui lòng thử lại.");
        return;
      }

      setUsers((prev) => [...prev, data.user!]);
      setCredentials({
        title: "Đã tạo tài khoản nhân viên",
        username: data.user.username,
        password: data.initialPassword,
        generated: Boolean(data.generatedPassword),
      });
      setCopied(false);
      setUsername("");
      setDisplayName("");
      setPassword("");
      setShowPassword(false);
      setCanCreateOrders(true);
    } catch {
      setFormError("Không kết nối được tới máy chủ. Vui lòng kiểm tra mạng và thử lại.");
    } finally {
      setCreating(false);
    }
  }

  async function togglePermission(target: ManagedUser) {
    if (busyId || isAdminRole(target.role)) return;
    const nextValue = !target.canCreateOrders;
    setBusyId(target.id);
    setLoadError(null);
    try {
      const res = await fetch(`/api/users/${target.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ canCreateOrders: nextValue }),
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: ManagedUser;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.user) {
        setLoadError(data.error || "Không thể cập nhật quyền tạo đơn hàng.");
        return;
      }
      setUsers((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, ...data.user!, orderCount: item.orderCount }
            : item
        )
      );
    } catch {
      setLoadError("Không kết nối được tới máy chủ. Vui lòng thử lại.");
    } finally {
      setBusyId(null);
    }
  }

  async function resetPassword(target: ManagedUser) {
    if (busyId || isAdminRole(target.role)) return;
    if (
      !window.confirm(
        `Cấp lại mật khẩu tạm cho tài khoản "${target.username}"? Mọi phiên đăng nhập hiện tại của nhân viên này sẽ bị đăng xuất.`
      )
    ) {
      return;
    }
    setBusyId(target.id);
    setLoadError(null);
    try {
      const res = await fetch(`/api/users/${target.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_password" }),
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: ManagedUser;
        initialPassword?: string;
        generatedPassword?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.user || !data.initialPassword) {
        setLoadError(data.error || "Không thể cấp lại mật khẩu tạm.");
        return;
      }
      setUsers((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, ...data.user!, orderCount: item.orderCount }
            : item
        )
      );
      setCredentials({
        title: "Đã cấp lại mật khẩu tạm",
        username: data.user.username,
        password: data.initialPassword,
        generated: Boolean(data.generatedPassword),
      });
      setCopied(false);
    } catch {
      setLoadError("Không kết nối được tới máy chủ. Vui lòng thử lại.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !creating && !busyId) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-management-title"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700 ring-1 ring-rose-100">
              <Users className="h-5 w-5" />
            </span>
            <div>
              <h2 id="user-management-title" className="text-base font-bold text-slate-900 sm:text-lg">
                Quản lý tài khoản nhân viên
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Tạo tài khoản, cấp quyền tạo đơn hàng và cấp lại mật khẩu cho nhân viên.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={creating || Boolean(busyId)}
            aria-label="Đóng"
            className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Thông báo thông tin đăng nhập vừa tạo / vừa cấp lại */}
          {credentials && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-sm font-bold text-emerald-900">{credentials.title}</p>
                    <p className="mt-0.5 text-xs text-emerald-800/80">
                      Gửi thông tin dưới đây cho nhân viên. Hệ thống sẽ bắt buộc đổi mật khẩu ở lần
                      đăng nhập đầu tiên.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCredentials(null)}
                  aria-label="Ẩn thông tin đăng nhập"
                  className="cursor-pointer rounded-lg p-1 text-emerald-700/60 transition hover:bg-emerald-100 hover:text-emerald-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex flex-col gap-2 rounded-xl border border-emerald-200 bg-white p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="text-slate-700">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                      Tên đăng nhập:{" "}
                    </span>
                    <span className="font-bold text-slate-900">{credentials.username}</span>
                  </p>
                  <p className="text-slate-700">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                      Mật khẩu tạm:{" "}
                    </span>
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm font-bold text-rose-700">
                      {credentials.password}
                    </code>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {credentials.generated
                      ? "Mật khẩu do hệ thống tự sinh — chỉ hiển thị một lần."
                      : "Mật khẩu do bạn nhập — hãy lưu lại để gửi cho nhân viên."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyCredentials()}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? "Đã sao chép" : "Sao chép"}
                </button>
              </div>
            </div>
          )}

          {/* Form tạo tài khoản */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-600 text-white shadow-sm">
                <UserPlus className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Tạo tài khoản nhân viên</h3>
                <p className="text-[11px] text-slate-500">
                  Nhân viên chỉ xem và thao tác trên các đơn hàng do chính mình tạo.
                </p>
              </div>
            </div>

            <form onSubmit={handleCreate} className="mt-4 space-y-3" noValidate>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="um-username"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Tên đăng nhập <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="um-username"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="VD: nhanvien1"
                    disabled={creating}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-100 disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="um-display-name"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Tên hiển thị
                  </label>
                  <input
                    id="um-display-name"
                    type="text"
                    autoComplete="off"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="VD: Nguyễn Văn A"
                    disabled={creating}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-100 disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="um-password"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Mật khẩu ban đầu
                  </label>
                  <div className="relative">
                    <input
                      id="um-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Để trống để tự sinh"
                      disabled={creating}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-3 pr-9 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-100 disabled:bg-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2">
                  <input
                    type="checkbox"
                    checked={canCreateOrders}
                    onChange={(e) => setCanCreateOrders(e.target.checked)}
                    disabled={creating}
                    className="mt-0.5 h-4 w-4 cursor-pointer accent-rose-600"
                  />
                  <span className="text-xs">
                    <span className="block font-semibold text-slate-800">
                      Cho phép tạo đơn hàng
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      Nhân viên sẽ thấy nút “Tạo đơn mới” và chỉ quản lý đơn do mình tạo.
                    </span>
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {creating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Đang tạo...
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-4 w-4" /> Tạo tài khoản
                    </>
                  )}
                </button>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}
            </form>
          </section>

          {/* Danh sách tài khoản */}
          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Danh sách tài khoản{" "}
                <span className="font-semibold text-slate-400">({users.length})</span>
              </h3>
              <button
                type="button"
                onClick={() => void loadUsers()}
                disabled={loading}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Làm mới
              </button>
            </div>

            {loadError && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{loadError}</span>
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-slate-200">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Tài khoản</th>
                      <th className="px-4 py-2.5">Vai trò</th>
                      <th className="px-4 py-2.5">Quyền tạo đơn</th>
                      <th className="px-4 py-2.5 text-center">Đơn đã tạo</th>
                      <th className="px-4 py-2.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading && users.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                          <span className="inline-flex items-center gap-2 text-xs">
                            <Loader2 className="h-4 w-4 animate-spin" /> Đang tải danh sách tài khoản...
                          </span>
                        </td>
                      </tr>
                    ) : users.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-400">
                          Chưa có tài khoản nào.
                        </td>
                      </tr>
                    ) : (
                      users.map((item) => {
                        const admin = isAdminRole(item.role);
                        const busy = busyId === item.id;
                        const isSelf = item.id === currentUser.id;
                        return (
                          <tr key={item.id} className="bg-white hover:bg-slate-50/70">
                            <td className="px-4 py-3 align-top">
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold uppercase ${
                                    admin
                                      ? "bg-slate-900 text-amber-300"
                                      : "bg-sky-100 text-sky-700"
                                  }`}
                                >
                                  {item.username.slice(0, 1)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-slate-900">
                                      {item.displayName || item.username}
                                    </span>
                                    {isSelf && (
                                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                                        Bạn
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-500">@{item.username}</div>
                                  <div className="mt-0.5 text-[10px] text-slate-400">
                                    Đăng nhập gần nhất: {formatDateTimeVN(item.lastLoginAt)}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 align-top">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                  admin
                                    ? "border-amber-200 bg-amber-50 text-amber-800"
                                    : "border-sky-200 bg-sky-50 text-sky-700"
                                }`}
                              >
                                {admin ? (
                                  <ShieldCheck className="h-3 w-3" />
                                ) : (
                                  <Users className="h-3 w-3" />
                                )}
                                {admin ? "Quản trị viên" : "Nhân viên"}
                              </span>
                              {!admin && item.mustChangePassword && (
                                <div className="mt-1 text-[10px] font-medium text-amber-700">
                                  Chờ đổi mật khẩu lần đầu
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top">
                              {admin ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                                  <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
                                  Toàn quyền
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void togglePermission(item)}
                                  disabled={busy}
                                  aria-pressed={item.canCreateOrders}
                                  title={
                                    item.canCreateOrders
                                      ? "Bấm để thu hồi quyền tạo đơn hàng"
                                      : "Bấm để cấp quyền tạo đơn hàng"
                                  }
                                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                                    item.canCreateOrders
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                      : "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100"
                                  }`}
                                >
                                  {busy ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : item.canCreateOrders ? (
                                    <Check className="h-3 w-3" />
                                  ) : (
                                    <X className="h-3 w-3" />
                                  )}
                                  {item.canCreateOrders ? "Được tạo đơn" : "Chưa cấp quyền"}
                                </button>
                              )}
                            </td>
                            <td className="px-4 py-3 text-center align-top">
                              <span className="inline-flex min-w-8 items-center justify-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold tabular-nums text-slate-700">
                                {item.orderCount ?? 0}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right align-top">
                              {admin ? (
                                <span className="text-[11px] text-slate-400">—</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void resetPassword(item)}
                                  disabled={busy}
                                  title="Cấp lại mật khẩu tạm và đăng xuất mọi phiên của nhân viên"
                                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {busy ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <KeyRound className="h-3 w-3" />
                                  )}
                                  Cấp lại MK
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              <strong>Lưu ý:</strong> Nhân viên chỉ thấy và quản lý được các đơn hàng do chính tài
              khoản đó tạo. Khi thu hồi quyền tạo đơn, nhân viên vẫn có thể xem các đơn mình đã tạo
              nhưng không thể tạo đơn mới.
            </p>
          </section>
        </div>

        <div className="flex justify-end border-t border-slate-100 bg-slate-50/60 px-5 py-3 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            disabled={creating || Boolean(busyId)}
            className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
