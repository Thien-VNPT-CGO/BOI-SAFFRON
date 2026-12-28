"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Wifi,
  X,
} from "lucide-react";

interface WebsiteLogItem {
  id: string;
  status: string;
  orderCode: string | null;
  message: string;
  createdAt: string;
}

interface WebsiteLastSync {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: "SUCCESS" | "PARTIAL" | "FAILED" | null;
  lastMessage: string;
  checked: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  totalOrders: number | null;
  durationMs: number;
}

interface WebsiteData {
  configured: boolean;
  adminUrl: string;
  username: string;
  hasPassword: boolean;
  pollIntervalSeconds: number;
  autoSync: boolean;
  importedOrderCount: number;
  lastSync: WebsiteLastSync | null;
  logs: WebsiteLogItem[];
}

interface SavedConfig {
  adminUrl: string;
  username: string;
  pollIntervalSeconds: string;
  autoSync: boolean;
  hasPassword: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onOrdersUpdated?: () => void;
}

const INTERVAL_OPTIONS = [
  { value: "30", label: "30 giây (nhanh nhất)" },
  { value: "60", label: "60 giây (khuyên dùng)" },
  { value: "120", label: "2 phút" },
  { value: "300", label: "5 phút" },
  { value: "600", label: "10 phút" },
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export default function WebsiteConnectModal({ open, onClose, onOrdersUpdated }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [adminUrl, setAdminUrl] = useState("https://boisaffron.vn/@admin/");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [hasPassword, setHasPassword] = useState(false);
  const [pollIntervalSeconds, setPollIntervalSeconds] = useState("60");
  const [autoSync, setAutoSync] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [importedOrderCount, setImportedOrderCount] = useState(0);
  const [lastSync, setLastSync] = useState<WebsiteLastSync | null>(null);
  const [logs, setLogs] = useState<WebsiteLogItem[]>([]);
  const [savedConfig, setSavedConfig] = useState<SavedConfig | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const applyData = useCallback((data: WebsiteData) => {
    const interval = String(data.pollIntervalSeconds || 60);
    setAdminUrl(data.adminUrl || "https://boisaffron.vn/@admin/");
    setUsername(data.username || "");
    setHasPassword(Boolean(data.hasPassword));
    setPollIntervalSeconds(interval);
    setAutoSync(data.autoSync !== false);
    setConfigured(Boolean(data.configured));
    setImportedOrderCount(Number(data.importedOrderCount) || 0);
    setLastSync(data.lastSync || null);
    setLogs(data.logs || []);
    setSavedConfig({
      adminUrl: data.adminUrl || "https://boisaffron.vn/@admin/",
      username: data.username || "",
      pollIntervalSeconds: interval,
      autoSync: data.autoSync !== false,
      hasPassword: Boolean(data.hasPassword),
    });
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/website", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Không thể tải cấu hình website");
      }
      applyData(data as WebsiteData);
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể tải cấu hình website",
      });
    } finally {
      setLoading(false);
    }
  }, [applyData]);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    setPassword("");
    setShowPassword(false);
    void loadData();
  }, [open, loadData]);

  if (!open) return null;

  const dirty = Boolean(
    savedConfig &&
      (adminUrl.trim() !== savedConfig.adminUrl ||
        username.trim() !== savedConfig.username ||
        password.length > 0 ||
        pollIntervalSeconds !== savedConfig.pollIntervalSeconds ||
        autoSync !== savedConfig.autoSync)
  );
  const busy = loading || saving || testing || syncing;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/website", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          adminUrl,
          username,
          password: password || undefined,
          pollIntervalSeconds: Number(pollIntervalSeconds) || 60,
          autoSync,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Lưu cấu hình thất bại");
      applyData(data as WebsiteData);
      setPassword("");
      setHasPassword(Boolean(data.hasPassword));
      setFeedback({
        type: "ok",
        text: autoSync
          ? `Đã lưu cấu hình! Hệ thống sẽ tự động kiểm tra đơn mới mỗi ${
              Number(data.pollIntervalSeconds) || 60
            } giây. Bạn có thể bấm “Kiểm tra kết nối” hoặc “Đồng bộ ngay”.`
          : "Đã lưu cấu hình! Chế độ tự động đang tắt — bạn vẫn có thể bấm “Đồng bộ ngay” thủ công.",
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi khi lưu cấu hình website",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (testing) return;
    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/website", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test",
          adminUrl,
          username,
          password: password || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Không thể kết nối tới website");
      }
      setFeedback({
        type: "ok",
        text: data.message || "Kết nối website thành công!",
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi kiểm tra kết nối website",
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleSyncNow() {
    if (syncing) return;
    if (dirty) {
      setFeedback({
        type: "err",
        text: "Bạn có thay đổi chưa lưu. Vui lòng bấm “Lưu cấu hình” trước khi đồng bộ.",
      });
      return;
    }
    if (!configured) {
      setFeedback({
        type: "err",
        text: "Vui lòng nhập tài khoản quản trị website và bấm “Lưu cấu hình” trước khi đồng bộ.",
      });
      return;
    }
    setSyncing(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/website", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_now" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && !data.message) {
        throw new Error(data.error || "Đồng bộ website thất bại");
      }
      if (!res.ok && data.ok === false) {
        throw new Error(data.error || data.message || "Đồng bộ website thất bại");
      }
      const detailErrors: string[] = Array.isArray(data.errors) ? data.errors : [];
      const text =
        (data.message as string) ||
        "Đã kiểm tra trang đơn hàng website.";
      setFeedback({
        type: data.failed > 0 ? "err" : "ok",
        text:
          detailErrors.length > 0
            ? `${text} Chi tiết lỗi: ${detailErrors.slice(0, 2).join("; ")}${
                detailErrors.length > 2 ? "…" : ""
              }`
            : text,
      });
      await loadData();
      onOrdersUpdated?.();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi đồng bộ website",
      });
      await loadData();
    } finally {
      setSyncing(false);
    }
  }

  const statusTone =
    lastSync?.lastStatus === "SUCCESS"
      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
      : lastSync?.lastStatus === "PARTIAL"
      ? "border-amber-200 bg-amber-50/70 text-amber-900"
      : lastSync?.lastStatus === "FAILED"
      ? "border-rose-200 bg-rose-50/70 text-rose-900"
      : "border-slate-200 bg-slate-50 text-slate-700";

  const statusLabel =
    lastSync?.lastStatus === "SUCCESS"
      ? "Đồng bộ thành công"
      : lastSync?.lastStatus === "PARTIAL"
      ? "Đồng bộ một phần"
      : lastSync?.lastStatus === "FAILED"
      ? "Đồng bộ lỗi"
      : "Chưa đồng bộ";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="website-modal-title"
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-indigo-600" />
            <h2 id="website-modal-title" className="text-lg font-bold text-slate-900">
              Liên kết Website boisaffron.vn
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            title="Đóng"
            className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Hướng dẫn nhanh */}
        <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5 text-xs text-indigo-950">
          <p className="font-semibold">Cách hoạt động (chỉ cần cấu hình 1 lần):</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-4">
            <li>
              Nhập tài khoản quản trị dùng để đăng nhập trang{" "}
              <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">
                boisaffron.vn/@admin
              </code>{" "}
              (tài khoản của bạn, không phải tài khoản app). Thông tin được lưu phía server và
              không hiển thị lại mật khẩu.
            </li>
            <li>
              Bấm <strong>Lưu cấu hình</strong> → <strong>Kiểm tra kết nối</strong> →{" "}
              <strong>Đồng bộ ngay</strong> để lấy các đơn mới nhất.
            </li>
            <li>
              Khi bật tự động, hệ thống kiểm tra đơn mới theo chu kỳ (30–60 giây). Đơn mới hoặc
              đơn vừa đổi trạng thái sẽ tự vào app với nguồn{" "}
              <strong>Web boisaffron.vn</strong> và tự đẩy sang Google Sheet (nếu đã cấu hình).
            </li>
          </ol>
          <p className="mt-2 text-[11px] text-indigo-800">
            Website không có webhook/API công khai nên dữ liệu được cập nhật theo chu kỳ. Hệ thống
            chỉ đọc đơn hàng, không chỉnh sửa hay xóa đơn trên website.
          </p>
        </div>

        {/* Trạng thái đồng bộ gần nhất */}
        {!loading && (
          <div className={`mt-4 rounded-xl border p-3.5 text-xs ${statusTone}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                {lastSync?.lastStatus === "FAILED" ? (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                ) : lastSync?.lastStatus === "SUCCESS" ? (
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                ) : (
                  <Clock className="h-4 w-4 shrink-0" />
                )}
                <span>{statusLabel}</span>
                {lastSync?.lastAttemptAt && (
                  <span className="font-normal opacity-80">
                    · {formatDateTime(lastSync.lastAttemptAt)}
                  </span>
                )}
              </div>
              <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-black/5">
                Đã nhập {importedOrderCount} đơn từ website
              </span>
            </div>
            {lastSync?.lastMessage && (
              <p className="mt-1.5 leading-relaxed opacity-90">{lastSync.lastMessage}</p>
            )}
            {!lastSync && (
              <p className="mt-1 opacity-80">
                Chưa có lần đồng bộ nào. Hãy lưu cấu hình rồi bấm “Kiểm tra kết nối”.
              </p>
            )}
            {lastSync && lastSync.checked > 0 && (
              <p className="mt-1 text-[11px] opacity-80">
                Lần gần nhất: kiểm tra {lastSync.checked} đơn · mới {lastSync.created} · cập nhật{" "}
                {lastSync.updated} · không đổi {lastSync.unchanged}
                {lastSync.skipped > 0 ? ` · bỏ qua ${lastSync.skipped}` : ""}
                {lastSync.failed > 0 ? ` · lỗi ${lastSync.failed}` : ""}
              </p>
            )}
          </div>
        )}

        {feedback && (
          <div
            role={feedback.type === "err" ? "alert" : "status"}
            className={`mt-4 flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${
              feedback.type === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {feedback.type === "ok" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-10 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <form onSubmit={handleSave} className="mt-4 space-y-3.5 text-sm">
            <div>
              <label htmlFor="website-admin-url" className="mb-1 block font-medium text-slate-700">
                Link quản trị website *
              </label>
              <input
                id="website-admin-url"
                value={adminUrl}
                onChange={(e) => setAdminUrl(e.target.value)}
                placeholder="https://boisaffron.vn/@admin/"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Có thể dán nguyên link danh sách đơn hàng; hệ thống tự lấy phần địa chỉ quản trị.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="website-username"
                  className="mb-1 block font-medium text-slate-700"
                >
                  Tên đăng nhập quản trị website *
                </label>
                <input
                  id="website-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Tài khoản đăng nhập /@admin"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              <div>
                <label
                  htmlFor="website-password"
                  className="mb-1 flex items-center justify-between font-medium text-slate-700"
                >
                  <span>Mật khẩu quản trị website *</span>
                  {hasPassword && (
                    <span className="text-[11px] font-semibold text-emerald-600">
                      ✓ Đã lưu mật khẩu
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    id="website-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      hasPassword
                        ? "Để trống nếu giữ nguyên mật khẩu hiện tại..."
                        : "Nhập mật khẩu đăng nhập /@admin"
                    }
                    autoComplete="new-password"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 pr-10 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    title={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="website-interval"
                  className="mb-1 block font-medium text-slate-700"
                >
                  Tần suất tự động kiểm tra đơn mới
                </label>
                <select
                  id="website-interval"
                  value={pollIntervalSeconds}
                  onChange={(e) => setPollIntervalSeconds(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                >
                  {INTERVAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  {!INTERVAL_OPTIONS.some((o) => o.value === pollIntervalSeconds) && (
                    <option value={pollIntervalSeconds}>{pollIntervalSeconds} giây</option>
                  )}
                </select>
              </div>

              <div className="flex flex-col justify-end">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={autoSync}
                    onChange={(e) => setAutoSync(e.target.checked)}
                    className="h-4 w-4 cursor-pointer accent-indigo-600"
                  />
                  <span className="text-xs font-medium text-slate-700">
                    Tự động lấy đơn mới &amp; cập nhật trạng thái realtime
                  </span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleSyncNow}
                  disabled={busy || dirty || !configured}
                  title={
                    dirty
                      ? "Lưu cấu hình trước khi đồng bộ"
                      : "Kiểm tra trang đơn hàng mới nhất và nhập các đơn mới/có thay đổi"
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {syncing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {syncing ? "Đang đồng bộ..." : "Đồng bộ ngay"}
                </button>

                <button
                  type="button"
                  onClick={handleTest}
                  disabled={busy}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wifi className="h-3.5 w-3.5" />
                  )}
                  {testing ? "Đang kiểm tra..." : "Kiểm tra kết nối"}
                </button>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {saving ? "Đang lưu..." : "Lưu cấu hình"}
              </button>
            </div>

            {dirty && (
              <p className="text-[11px] font-medium text-amber-700">
                Có thay đổi chưa lưu — bấm “Lưu cấu hình” để áp dụng trước khi đồng bộ.
              </p>
            )}
          </form>
        )}

        {/* Lịch sử đồng bộ website */}
        {logs.length > 0 && (
          <div className="mt-6 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Lịch sử đồng bộ website gần nhất
            </h3>
            <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-xs">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-start justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5"
                >
                  <div>
                    <span
                      className={`mr-1.5 font-bold ${
                        log.status === "SUCCESS" ? "text-emerald-600" : "text-rose-600"
                      }`}
                    >
                      [{log.status}]
                    </span>
                    {log.orderCode && (
                      <span className="mr-1.5 font-semibold text-slate-800">{log.orderCode}</span>
                    )}
                    <span className="text-slate-600">{log.message}</span>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {new Date(log.createdAt).toLocaleTimeString("vi-VN")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
