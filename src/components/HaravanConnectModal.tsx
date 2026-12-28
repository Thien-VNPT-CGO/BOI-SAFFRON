"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Link2,
  Loader2,
  Play,
  Webhook,
  X,
} from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
  onOrdersUpdated?: () => void;
}

export default function HaravanConnectModal({ open, onClose, onOrdersUpdated }: Props) {
  const [tab, setTab] = useState<"API" | "WEBHOOK">("API");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [pullLimit, setPullLimit] = useState(50);
  const [simulating, setSimulating] = useState(false);

  const [accessToken, setAccessToken] = useState("");
  const [hasAccessToken, setHasAccessToken] = useState(false);
  const [shopDomain, setShopDomain] = useState("");
  const [b2bThresholdVnd, setB2bThresholdVnd] = useState("10000000");

  const [webhookSecret, setWebhookSecret] = useState("");
  const [hasWebhookSecret, setHasWebhookSecret] = useState(false);
  const [verifyToken, setVerifyToken] = useState("boisaffron-haravan-verify-2026");
  const [brandFilter, setBrandFilter] = useState("Bối Saffron");

  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [origin, setOrigin] = useState("http://localhost:3000");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  async function loadConfig() {
    setLoading(true);
    try {
      const res = await fetch("/api/settings");
      if (res.ok) {
        const data = await res.json();
        setB2bThresholdVnd(String(data.b2bThresholdVnd || 10000000));
        if (data.haravan) {
          setHasAccessToken(Boolean(data.haravan.hasAccessToken));
          setShopDomain(data.haravan.shopDomain || "");
          setHasWebhookSecret(Boolean(data.haravan.hasWebhookSecret));
          setVerifyToken(data.haravan.verifyToken || "boisaffron-haravan-verify-2026");
          setBrandFilter(data.haravan.brandFilter || "Bối Saffron");
        }
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      setFeedback(null);
      setAccessToken("");
      setWebhookSecret("");
      loadConfig();
    }
  }, [open]);

  if (!open) return null;

  const webhookUrl = `${origin}/api/webhooks/haravan`;

  function copyText(text: string, label: string) {
    navigator.clipboard.writeText(text);
    setFeedback({ type: "ok", text: `Đã copy ${label}!` });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          haravanAccessToken: accessToken || undefined,
          haravanShopDomain: shopDomain,
          haravanWebhookSecret: webhookSecret || undefined,
          haravanVerifyToken: verifyToken,
          b2bThresholdVnd: Number(b2bThresholdVnd) || 10000000,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lưu thất bại");
      if (accessToken) setHasAccessToken(true);
      if (webhookSecret) setHasWebhookSecret(true);
      setAccessToken("");
      setWebhookSecret("");
      setFeedback({ type: "ok", text: "Đã lưu cấu hình Haravan thành công!" });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi khi lưu cấu hình Haravan",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/haravan/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Kết nối Haravan thất bại");
      setFeedback({
        type: "ok",
        text: `Kết nối Haravan thành công! (${data.endpoint})`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi kết nối Haravan",
      });
    } finally {
      setTesting(false);
    }
  }

  async function handlePullOrders() {
    setPulling(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/haravan/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pull", limit: pullLimit }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Không thể kéo đơn từ Haravan");
      const detectedParts: string[] = [];
      if (Array.isArray(data.brandLocations) && data.brandLocations.length > 0) {
        detectedParts.push(`kho ${data.brandLocations.join(", ")}`);
      }
      if (typeof data.brandProductsFound === "number" && data.brandProductsFound > 0) {
        detectedParts.push(`${data.brandProductsFound} sản phẩm thương hiệu`);
      }
      const detectionNote = detectedParts.length
        ? ` Nhận diện theo: vendor sản phẩm trong đơn + ${detectedParts.join(" + ")}.`
        : "";
      if (data.matched > 0) {
        setFeedback({
          type: "ok",
          text: `Đã quét ${data.fetched} đơn trên Haravan: nhận ${data.matched} đơn thương hiệu "${data.brandFilter}" (${data.created} mới, ${data.updated} cập nhật), bỏ qua ${data.skipped} đơn thương hiệu khác.${detectionNote}`,
        });
      } else {
        setFeedback({
          type: "err",
          text: `Đã quét toàn bộ ${data.fetched} đơn trên Haravan nhưng KHÔNG có đơn nào thuộc thương hiệu "${data.brandFilter}" (bỏ qua ${data.skipped} đơn khác thương hiệu).${detectionNote}`,
        });
      }
      onOrdersUpdated?.();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi kéo đơn Haravan",
      });
    } finally {
      setPulling(false);
    }
  }

  async function handleSimulate() {
    setSimulating(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/haravan/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "simulate" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Không thể chạy thử");
      setFeedback({
        type: "ok",
        text: `Đã nhận đơn test ${data.orderCode} → phân vào tab ${data.sheetName} (Trạng thái Sheet: ${data.syncStatus}).`,
      });
      onOrdersUpdated?.();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi chạy thử",
      });
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-sky-600" />
            <h2 className="text-lg font-bold text-slate-900">Liên kết thật với Haravan</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="mt-4 flex gap-2 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setTab("API")}
            className={`border-b-2 px-3 py-2 text-sm font-semibold transition cursor-pointer ${
              tab === "API"
                ? "border-sky-600 text-sky-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            1. Kéo đơn bằng Access Token (Chạy ngay)
          </button>
          <button
            type="button"
            onClick={() => setTab("WEBHOOK")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold transition cursor-pointer ${
              tab === "WEBHOOK"
                ? "border-sky-600 text-sky-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Webhook className="h-4 w-4" />
            2. Webhook Real-time (Tự động tức thì)
          </button>
        </div>

        {feedback && (
          <div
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
          <form onSubmit={handleSave} className="mt-4 space-y-4 text-sm">
            {tab === "API" ? (
              <>
                <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-3.5 text-xs text-sky-900">
                  <p className="font-semibold">Cách lấy Haravan Access Token (2 phút):</p>
                  <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                    <li>
                      Đăng nhập quản trị <strong>Haravan Admin</strong> → vào <strong>Ứng dụng</strong> →{" "}
                      <strong>Ứng dụng riêng (Private App)</strong> → <strong>Tạo ứng dụng mới</strong>.
                    </li>
                    <li>
                      Cấp quyền <strong>Đọc đơn hàng</strong> (<code className="rounded bg-white px-1">com.read_orders</code>).
                    </li>
                    <li>
                      Copy <strong>Access Token</strong> dán vào ô bên dưới → bấm <strong>Lưu</strong> → bấm{" "}
                      <strong>Kéo đơn Haravan ngay</strong>.
                    </li>
                  </ol>
                  <div className="mt-2 rounded-lg bg-white/70 px-2.5 py-1.5 text-sky-900">
                    <p className="font-semibold">
                      Ràng buộc thương hiệu: chỉ nhập đơn thuộc{" "}
                      <span className="text-rose-700">{brandFilter}</span> — đơn thương hiệu khác tự động bỏ qua.
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed">
                      Hệ thống nhận diện đơn <strong>{brandFilter}</strong> nếu khớp <strong>1 trong 3 dấu hiệu</strong>:
                      (1) sản phẩm trong đơn có Thương hiệu (vendor) = {brandFilter};
                      (2) kho lấy hàng của đơn có tên {brandFilter} (vd “Kho lấy hàng: BỐI SAFFRON”);
                      (3) sản phẩm trong đơn (theo mã sản phẩm, kể cả combo) thuộc danh mục sản phẩm có vendor = {brandFilter}.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="mb-1 flex items-center justify-between font-medium text-slate-700">
                    <span>Haravan Access Token *</span>
                    {hasAccessToken && (
                      <span className="text-xs font-semibold text-emerald-600">
                        ✓ Đã lưu Access Token
                      </span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder={
                      hasAccessToken
                        ? "Để trống nếu giữ nguyên Token hiện tại..."
                        : "Dán Haravan Access Token tại đây"
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      Shop Domain (tùy chọn)
                    </label>
                    <input
                      value={shopDomain}
                      onChange={(e) => setShopDomain(e.target.value)}
                      placeholder="Để trống = apis.haravan.com/com"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      Ngưỡng tự động vào Sheet Doanh nghiệp (VNĐ)
                    </label>
                    <input
                      type="number"
                      value={b2bThresholdVnd}
                      onChange={(e) => setB2bThresholdVnd(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleTestConnection}
                      disabled={testing || !hasAccessToken}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
                    >
                      {testing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Test kết nối
                    </button>

                    <select
                      value={pullLimit}
                      onChange={(e) => setPullLimit(Number(e.target.value))}
                      disabled={pulling}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs text-slate-700 disabled:opacity-50"
                      title="Số đơn gần nhất cần kéo từ Haravan"
                    >
                      <option value={50}>Tối đa 50 đơn {brandFilter}</option>
                      <option value={100}>Tối đa 100 đơn {brandFilter}</option>
                      <option value={200}>Tối đa 200 đơn {brandFilter}</option>
                      <option value={500}>Tối đa 500 đơn {brandFilter}</option>
                    </select>

                    <button
                      type="button"
                      onClick={handlePullOrders}
                      disabled={pulling || !hasAccessToken}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
                    >
                      {pulling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      Kéo đơn {brandFilter} từ Haravan
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? "Đang lưu..." : "Lưu cấu hình"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-xl border border-amber-100 bg-amber-50/70 p-3.5 text-xs text-amber-900">
                  <p className="font-semibold">Cách bật Webhook Real-time trên Haravan:</p>
                  <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                    <li>
                      Khi chạy trên máy cá nhân (<code className="rounded bg-white px-1">localhost</code>),
                      Haravan cần một link HTTPS công khai (deploy lên <strong>Vercel</strong> miễn phí hoặc chạy{" "}
                      <strong>Cloudflare Tunnel / ngrok</strong>).
                    </li>
                    <li>
                      Trong Haravan Partner / App → mục <strong>Webhook</strong>, đăng ký các sự kiện:{" "}
                      <code className="rounded bg-white px-1">orders/create</code>,{" "}
                      <code className="rounded bg-white px-1">orders/updated</code>,{" "}
                      <code className="rounded bg-white px-1">orders/paid</code>,{" "}
                      <code className="rounded bg-white px-1">orders/fulfilled</code>.
                    </li>
                    <li>
                      Dán <strong>Webhook URL</strong> và <strong>Verify Token</strong> bên dưới vào Haravan.
                    </li>
                  </ol>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">Webhook URL</label>
                  <div className="flex gap-2">
                    <input
                      readOnly
                      value={webhookUrl}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => copyText(webhookUrl, "Webhook URL")}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      Verify Token (hub.verify_token)
                    </label>
                    <div className="flex gap-2">
                      <input
                        value={verifyToken}
                        onChange={(e) => setVerifyToken(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => copyText(verifyToken, "Verify Token")}
                        className="rounded-lg border border-slate-200 px-2.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 flex items-center justify-between font-medium text-slate-700">
                      <span>App Secret (xác thực HMAC)</span>
                      {hasWebhookSecret && (
                        <span className="text-[11px] font-semibold text-emerald-600">✓ Đã lưu</span>
                      )}
                    </label>
                    <input
                      type="password"
                      value={webhookSecret}
                      onChange={(e) => setWebhookSecret(e.target.value)}
                      placeholder={
                        hasWebhookSecret ? "Để trống nếu giữ nguyên..." : "Tùy chọn (nên nhập khi deploy)"
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={handleSimulate}
                    disabled={simulating}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    {simulating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    Chạy thử 1 đơn Haravan mẫu
                  </button>

                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? "Đang lưu..." : "Lưu cấu hình Webhook"}
                  </button>
                </div>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
