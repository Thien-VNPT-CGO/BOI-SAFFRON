"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Settings,
  X,
  AlertCircle,
} from "lucide-react";
import { BRAND_NAME, COMPANY_ADDRESS, COMPANY_NAME } from "@/lib/brand";

interface SyncLogItem {
  id: string;
  direction: string;
  status: string;
  orderCode: string | null;
  message: string;
  createdAt: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onSynced?: () => void;
}

export default function SheetSettingsModal({ open, onClose, onSynced }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingPending, setSyncingPending] = useState(false);

  const [googleSheetId, setGoogleSheetId] = useState("");
  const [serviceAccountEmail, setServiceAccountEmail] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [hasPrivateKey, setHasPrivateKey] = useState(false);
  const [retailSheetName, setRetailSheetName] = useState("Khach_Le");
  const [corporateSheetName, setCorporateSheetName] = useState("Doanh_Nghiep");
  const [configured, setConfigured] = useState(false);

  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [logs, setLogs] = useState<SyncLogItem[]>([]);

  async function loadData() {
    setLoading(true);
    try {
      const [settingsRes, logsRes] = await Promise.all([
        fetch("/api/settings"),
        fetch("/api/sync/logs"),
      ]);
      if (settingsRes.ok) {
        const s = await settingsRes.json();
        setGoogleSheetId(s.googleSheetId || "");
        setServiceAccountEmail(s.serviceAccountEmail || "");
        setHasPrivateKey(Boolean(s.hasPrivateKey));
        setRetailSheetName(s.retailSheetName || "Khach_Le");
        setCorporateSheetName(s.corporateSheetName || "Doanh_Nghiep");
        setConfigured(Boolean(s.configured));
      }
      if (logsRes.ok) {
        const l = await logsRes.json();
        setLogs(l.logs || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      setFeedback(null);
      setPrivateKey("");
      loadData();
    }
  }, [open]);

  if (!open) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          googleSheetId,
          serviceAccountEmail,
          privateKey: privateKey || undefined,
          retailSheetName,
          corporateSheetName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lưu thất bại");
      setConfigured(Boolean(data.configured));
      setHasPrivateKey(Boolean(data.hasPrivateKey));
      setGoogleSheetId(data.googleSheetId || googleSheetId);
      setServiceAccountEmail(data.serviceAccountEmail || serviceAccountEmail);
      setPrivateKey("");
      setFeedback({ type: "ok", text: "Đã lưu cấu hình Google Sheets thành công!" });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi khi lưu cấu hình",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/sync/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Kết nối thất bại");
      }
      setFeedback({
        type: "ok",
        text: `Kết nối thành công tới "${data.spreadsheetTitle}"! 2 tab sẵn sàng: ${data.tabs.join(
          " & "
        )}${
          data.createdTabs?.length
            ? ` — vừa tự tạo mới & định dạng: ${data.createdTabs.join(", ")}`
            : " — đã kiểm tra & dựng lại giao diện chuẩn cho 2 tab"
        }.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi kết nối Google Sheets",
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleSyncAll() {
    setSyncingAll(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/sync/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_all" }),
      });
      const data = await res.json();
      if (!res.ok && data.total === undefined) {
        throw new Error(data.error || "Đồng bộ thất bại");
      }
      setFeedback({
        type: data.failed === 0 ? "ok" : "err",
        text:
          data.total === 0
            ? "Chưa có đơn nào trong hệ thống. Hệ thống đã kiểm tra và sẵn sàng 2 tab trên Google Sheet."
            : `Đã đồng bộ ${data.synced}/${data.total} đơn lên Google Sheets${
                data.failed > 0 ? ` (${data.failed} đơn lỗi)` : ""
              }.`,
      });
      await loadData();
      onSynced?.();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi khi đồng bộ toàn bộ",
      });
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleSyncPending() {
    setSyncingPending(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/sync/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_pending" }),
      });
      const data = await res.json();
      if (!res.ok && data.total === undefined) {
        throw new Error(data.error || "Đồng bộ thất bại");
      }
      setFeedback({
        type: data.failed === 0 ? "ok" : "err",
        text:
          data.total === 0
            ? "Tất cả đơn hàng đã được đồng bộ lên Google Sheets, không có đơn nào đang chờ."
            : `Đã đẩy ${data.synced}/${data.total} đơn còn thiếu lên Google Sheets${
                data.failed > 0 ? ` (${data.failed} đơn lỗi)` : ""
              }.`,
      });
      await loadData();
      onSynced?.();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Lỗi khi đồng bộ đơn còn thiếu",
      });
    } finally {
      setSyncingPending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-emerald-600" />
            <h2 className="text-lg font-bold text-slate-900">
              Cài đặt Đồng bộ Google Sheets (2 Tab)
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Hướng dẫn nhanh */}
        <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3.5 text-xs text-emerald-900">
          <p className="font-semibold">Hướng dẫn kết nối nhanh (chỉ làm 1 lần):</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-4">
            <li>
              Tạo 1 file Google Sheet mới. Hệ thống sẽ tự tạo 2 tab{" "}
              <strong>Khach_Le</strong> (Khách lẻ / Cá nhân) &amp; <strong>Doanh_Nghiep</strong>{" "}
              (Doanh nghiệp) kèm tiêu đề cột, banner công ty và định dạng đẹp.
            </li>
            <li>
              Google Cloud Console → bật <strong>Google Sheets API</strong> → tạo{" "}
              <strong>Service Account</strong> → tạo khóa <strong>JSON key</strong> và tải về máy.
            </li>
            <li>
              <strong>Chia sẻ (Share)</strong> file Google Sheet cho{" "}
              <code className="rounded bg-white px-1 py-0.5 font-mono">client_email</code> trong file
              JSON với quyền <strong>Editor</strong>.
            </li>
            <li>
              Dán link Google Sheet + dán nguyên nội dung file JSON vào ô Private Key bên dưới →{" "}
              <strong>Lưu cấu hình</strong> → bấm <strong>Test kết nối &amp; Tạo 2 Tab</strong>. Nút này
              tạo mới hoặc dựng lại toàn bộ giao diện chuẩn (banner, KPI, tiêu đề cột, màu sắc, định
              dạng ngày/tiền) cho cả 2 tab.
            </li>
          </ol>
          <p className="mt-2 text-[11px] text-emerald-800">
            Banner tự động trên mỗi tab: <strong>{BRAND_NAME}</strong> • {COMPANY_NAME} • Trụ sở:{" "}
            {COMPANY_ADDRESS}. Sau khi kết nối, mọi đơn tạo/sửa/xóa trong app hoặc từ Haravan sẽ tự
            cập nhật realtime vào đúng tab (upsert theo Mã đơn).
          </p>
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
          <form onSubmit={handleSave} className="mt-4 space-y-3.5 text-sm">
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                Link Google Sheet hoặc Sheet ID *
              </label>
              <input
                value={googleSheetId}
                onChange={(e) => setGoogleSheetId(e.target.value)}
                placeholder="Dán link https://docs.google.com/spreadsheets/d/... hoặc Sheet ID"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">
                Service Account Email
              </label>
              <input
                value={serviceAccountEmail}
                onChange={(e) => setServiceAccountEmail(e.target.value)}
                placeholder="VD: boisaffron-sync@project-id.iam.gserviceaccount.com"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 flex items-center justify-between font-medium text-slate-700">
                <span>Private Key (hoặc dán nguyên nội dung file JSON key)</span>
                {hasPrivateKey && (
                  <span className="text-xs font-semibold text-emerald-600">
                    ✓ Đã lưu Private Key
                  </span>
                )}
              </label>
              <textarea
                rows={3}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder={
                  hasPrivateKey
                    ? "Để trống nếu giữ nguyên Private Key hiện tại..."
                    : "Dán -----BEGIN PRIVATE KEY-----... hoặc nguyên nội dung file JSON key"
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Tên Tab Khách lẻ</label>
                <input
                  value={retailSheetName}
                  onChange={(e) => setRetailSheetName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  Tên Tab Doanh nghiệp
                </label>
                <input
                  value={corporateSheetName}
                  onChange={(e) => setCorporateSheetName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing || !configured}
                  title="Kiểm tra kết nối, tạo mới hoặc dựng lại giao diện chuẩn cho 2 tab Khach_Le & Doanh_Nghiep"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                  )}
                  Test kết nối &amp; Tạo 2 Tab
                </button>

                <button
                  type="button"
                  onClick={handleSyncAll}
                  disabled={syncingAll || !configured}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
                >
                  {syncingAll ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Đồng bộ tất cả đơn
                </button>

                <button
                  type="button"
                  onClick={handleSyncPending}
                  disabled={syncingPending || !configured}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                >
                  {syncingPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Đẩy đơn còn thiếu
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
          </form>
        )}

        {/* Recent Sync Logs */}
        {logs.length > 0 && (
          <div className="mt-6 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Lịch sử đồng bộ gần nhất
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
