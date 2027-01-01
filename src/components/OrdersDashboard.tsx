"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  FileText,
  Filter,
  Ghost,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Store,
  Trash2,
  Truck,
  Upload,
  Users,
  Wallet,
  X,
} from "lucide-react";
import SheetSettingsModal from "@/components/SheetSettingsModal";
import HaravanConnectModal from "@/components/HaravanConnectModal";
import WebsiteConnectModal from "@/components/WebsiteConnectModal";
import ChangePasswordModal from "@/components/ChangePasswordModal";
import ConfigGateModal, { type ConfigGateFeature } from "@/components/ConfigGateModal";
import RevenueReport from "@/components/RevenueReport";
import UserManagementModal from "@/components/UserManagementModal";
import OrderDetailModal from "@/components/OrderDetailModal";
import type { SafeUser } from "@/lib/auth";
import {
  BRAND_NAME,
  COMPANY_ADDRESS,
  COMPANY_NAME,
  SEASON_LABEL,
} from "@/lib/brand";
import {
  CustomerType,
  MAX_LOGO_PDF_MB,
  ORDER_STATUS_META,
  OrderSource,
  OrderStatus,
  PAYMENT_STATUS_META,
  PaymentStatus,
  SOURCE_LABELS,
  formatDateVN,
  formatFileSize,
  formatVND,
  getDeliveryUrgency,
} from "@/lib/constants";

export interface SerializedOrder {
  id: string;
  orderCode: string;
  customerType: CustomerType;
  source: OrderSource;
  salesRep: string | null;
  createdById: string | null;
  createdByUsername: string | null;
  createdByName: string | null;
  deliveryDate: string | null;
  deliveryNote: string | null;
  paymentDueDate: string | null;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  totalAmount: number;
  depositAmount: number;
  remainingAmount: number;
  customerName: string;
  phone: string;
  address: string | null;
  /** Email khách hàng (dùng để gửi/ xuất hóa đơn) */
  customerEmail: string | null;
  itemsSummary: string;
  /** JSON chi tiết sản phẩm: [{ name, quantity, price, imageUrl, productUrl }] */
  itemsJson: string | null;
  notes: string | null;
  companyName: string | null;
  taxCode: string | null;
  contractNumber: string | null;
  contractUrl: string | null;
  logoFileName: string | null;
  logoFileSize: number | null;
  logoUploadedAt: string | null;
  vatIssued: boolean;
  /** Số hóa đơn đã xuất (nếu có) */
  invoiceNumber: string | null;
  /** Thời điểm xuất hóa đơn */
  invoiceIssuedAt: string | null;
  /** Thông tin bên mua trên hóa đơn nhập tay (null = tự động lấy từ đơn hàng) */
  invoiceBuyerType: string | null;
  invoiceBuyerName: string | null;
  invoiceTaxCode: string | null;
  invoicePhone: string | null;
  invoiceAddress: string | null;
  invoiceEmail: string | null;
  invoiceContractNumber: string | null;
  /** Thông tin xuất hóa đơn do nhân viên tự nhập tay (text tự do) */
  invoiceInfo: string | null;
  sheetName: string;
  syncStatus: string;
  createdAt: string;
  /** Thời điểm xác nhận kiểm tra đơn hàng (null = chưa kiểm tra) */
  checkedAt: string | null;
  checkedById: string | null;
  checkedByName: string | null;
  /** Đơn ảo: nằm ở tab Danh sách đơn ảo, không tính vào doanh thu */
  isFake: boolean;
  fakeMarkedAt: string | null;
  fakeMarkedById: string | null;
  fakeMarkedByName: string | null;
}

/** Phản hồi đồng bộ Google Sheet kèm theo khi tải lên / xóa file logo PDF */
interface LogoSheetSyncResult {
  synced?: boolean;
  skipped?: boolean;
  error?: string;
}

interface Props {
  initialOrders: SerializedOrder[];
  initialUser: SafeUser;
}

/** Số đơn hàng hiển thị trên mỗi trang của bảng Quản lý đơn hàng */
const ORDERS_PER_PAGE = 50;

type PageItem = number | "start-ellipsis" | "end-ellipsis";

/** Tạo danh sách số trang gọn gàng: 1 … (current-1) current (current+1) … cuối */
function buildPageItems(current: number, total: number): PageItem[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const items: PageItem[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) items.push("start-ellipsis");
  for (let p = start; p <= end; p++) items.push(p);
  if (end < total - 1) items.push("end-ellipsis");
  items.push(total);
  return items;
}

const PAGE_ARROW_CLASS =
  "h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition enabled:hover:border-rose-200 enabled:hover:bg-rose-50 enabled:hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40";

/**
 * So sánh mã đơn theo thứ tự số tự nhiên giảm dần (mã lớn/mới hơn lên trước):
 * HRV-14298 → HRV-14297 → ... → WEB-1328 → WEB-1327.
 * Dùng thứ tự cố định theo mã đơn ở mọi tab để danh sách không nhảy khi
 * kiểm tra đơn, đổi trạng thái hay đồng bộ realtime.
 */
function compareOrderCodesDesc(a: string, b: string): number {
  const parseCode = (code: string) => {
    const normalized = (code || "").trim().toUpperCase();
    const dashIndex = normalized.indexOf("-");
    const prefix = dashIndex >= 0 ? normalized.slice(0, dashIndex) : normalized;
    const body = dashIndex >= 0 ? normalized.slice(dashIndex + 1) : "";
    const numbers = (body.match(/\d+/g) || []).map((part) => Number(part));
    return { normalized, prefix, body, numbers };
  };
  const pa = parseCode(a);
  const pb = parseCode(b);
  const maxLen = Math.max(pa.numbers.length, pb.numbers.length);
  for (let i = 0; i < maxLen; i++) {
    const na = pa.numbers[i];
    const nb = pb.numbers[i];
    if (na === undefined && nb === undefined) break;
    if (na === undefined) return 1;
    if (nb === undefined) return -1;
    if (na !== nb) return nb - na;
  }
  return (
    pb.normalized.localeCompare(pa.normalized, "vi", { numeric: true, sensitivity: "base" }) ||
    pb.body.localeCompare(pa.body, "vi", { sensitivity: "base" }) ||
    pb.prefix.localeCompare(pa.prefix, "vi", { sensitivity: "base" })
  );
}

export default function OrdersDashboard({ initialOrders, initialUser }: Props) {
  const [orders, setOrders] = useState<SerializedOrder[]>(initialOrders);
  const [user, setUser] = useState<SafeUser>(initialUser);
  // Bắt buộc đổi mật khẩu ngay sau lần đăng nhập đầu tiên bằng mật khẩu tự sinh
  const [showChangePassword, setShowChangePassword] = useState(initialUser.mustChangePassword);
  const [changePasswordForced, setChangePasswordForced] = useState(initialUser.mustChangePassword);
  const [loggingOut, setLoggingOut] = useState(false);
  const [view, setView] = useState<"ORDERS" | "REPORT">("ORDERS");
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshLock = useRef(false);
  const refreshQueuedRef = useRef<{ manual?: boolean } | null>(null);
  const refreshOrdersRef = useRef<((options?: { manual?: boolean }) => void) | null>(null);
  const [activeTab, setActiveTab] = useState<
    "ALL" | "RETAIL" | "CORPORATE" | "CHECKED" | "FAKE"
  >("ALL");
  // Các đơn đang được tích chọn để chuyển vào / khôi phục khỏi tab Danh sách đơn ảo
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("ALL");
  const [paymentFilter, setPaymentFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [dateFilter, setDateFilter] = useState<"ALL" | "OVERDUE" | "TODAY" | "TOMORROW">("ALL");
  const [page, setPage] = useState(1);
  const tableWrapRef = useRef<HTMLDivElement>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showHaravanModal, setShowHaravanModal] = useState(false);
  const [showWebsiteModal, setShowWebsiteModal] = useState(false);
  const [showUsersModal, setShowUsersModal] = useState(false);
  // Chức năng cấu hình đang chờ người dùng nhập mật khẩu (null = không hiện hộp thoại khóa)
  const [configGateFeature, setConfigGateFeature] = useState<ConfigGateFeature | null>(null);
  const [syncingOneId, setSyncingOneId] = useState<string | null>(null);
  // Popup chi tiết đơn hàng + trạng thái xác nhận kiểm tra
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const isAdmin = user.role.toUpperCase() === "ADMIN";
  const canCreateOrders = isAdmin || user.canCreateOrders;

  const refreshOrders = useCallback(async (options?: { manual?: boolean }) => {
    if (refreshLock.current) {
      // Nếu đang có lượt tải dở (ví dụ đúng lúc polling chạy) thì xếp hàng đúng 1 lượt
      // tiếp theo để không bỏ mất sự kiện realtime / thao tác bấm "Làm mới".
      refreshQueuedRef.current = {
        manual: Boolean(options?.manual || refreshQueuedRef.current?.manual),
      };
      if (options?.manual) setRefreshing(true);
      return;
    }
    refreshLock.current = true;
    if (options?.manual) setRefreshing(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch("/api/orders", { cache: "no-store", signal: controller.signal });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders || []);
        setLastUpdatedAt(new Date());
      }
    } catch {
      // Bỏ qua lỗi mạng tạm thời — lần đồng bộ realtime kế tiếp sẽ tự thử lại
    } finally {
      window.clearTimeout(timeoutId);
      refreshLock.current = false;
      if (options?.manual && !refreshQueuedRef.current?.manual) setRefreshing(false);
      const queued = refreshQueuedRef.current;
      refreshQueuedRef.current = null;
      if (queued) {
        window.setTimeout(() => {
          refreshOrdersRef.current?.(queued);
        }, 0);
      }
    }
  }, []);

  useEffect(() => {
    refreshOrdersRef.current = (options) => {
      void refreshOrders(options);
    };
  }, [refreshOrders]);

  // Đồng bộ realtime: tự làm mới mỗi 10 giây + khi quay lại tab / focus cửa sổ
  useEffect(() => {
    setLastUpdatedAt(new Date());
    const tick = () => {
      if (document.visibilityState === "visible") void refreshOrders();
    };
    const interval = window.setInterval(tick, 10_000);
    const onFocus = () => tick();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refreshOrders();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshOrders]);

  // Realtime đẩy từ server (SSE): khi đơn hàng thay đổi ở bất kỳ đâu (tạo/sửa/xóa,
  // đồng bộ website boisaffron.vn, webhook Haravan...) server báo ngay → tải lại danh sách
  // tức thì để bảng đơn và báo cáo doanh thu cập nhật không phải chờ nhịp polling 10 giây.
  useEffect(() => {
    if (typeof window === "undefined" || typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    let closed = false;
    let connectedBefore = false;
    let debounceTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const scheduleRefresh = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      // Gộp nhiều sự kiện liên tiếp (ví dụ đồng bộ 30 đơn website) thành 1 lần tải
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void refreshOrdersRef.current?.();
      }, 250);
    };

    const connect = () => {
      if (closed) return;
      source = new EventSource("/api/orders/stream");
      source.addEventListener("orders", scheduleRefresh);
      source.addEventListener("ready", () => {
        // Lần kết nối đầu tiên dùng dữ liệu server render sẵn; các lần kết nối lại
        // (server khởi động lại / mạng chập chờn) thì tải lại để bắt kịp thay đổi.
        if (connectedBefore) scheduleRefresh();
        connectedBefore = true;
      });
      source.onerror = () => {
        if (closed) return;
        // EventSource tự kết nối lại khi mạng lỗi; nếu server đóng hẳn (ví dụ 401/500)
        // thì thử lại sau 15 giây. Polling 10 giây vẫn là phương án dự phòng.
        if (source && source.readyState === EventSource.CLOSED) {
          if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 15000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      source?.close();
    };
  }, [refreshOrders]);

  // Hỗ trợ mở thẳng tab báo cáo qua đường dẫn ?tab=report
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab === "report") setView("REPORT");
  }, []);

  function switchView(next: "ORDERS" | "REPORT") {
    setView(next);
    const url = new URL(window.location.href);
    if (next === "REPORT") url.searchParams.set("tab", "report");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url.toString());
    if (next === "REPORT") void refreshOrders();
  }

  function openChangePassword() {
    setChangePasswordForced(false);
    setShowChangePassword(true);
  }

  // Ba chức năng "Liên kết Website", "Liên kết Haravan" và "Cài đặt Google Sheet"
  // luôn yêu cầu nhập mật khẩu trước khi mở
  function requestConfigAccess(feature: ConfigGateFeature) {
    setConfigGateFeature(feature);
  }

  function handleConfigUnlocked() {
    const feature = configGateFeature;
    setConfigGateFeature(null);
    if (feature === "website") setShowWebsiteModal(true);
    else if (feature === "haravan") setShowHaravanModal(true);
    else if (feature === "sheets") setShowSettingsModal(true);
  }

  // Khóa lại ngay khi đóng modal cấu hình để lần mở sau phải nhập mật khẩu lại
  async function lockConfigAccess() {
    try {
      await fetch("/api/settings/unlock", { method: "DELETE" });
    } catch {
      // Mất mạng: cookie mở khóa ngắn hạn (30 phút) vẫn tự hết hạn trên server
    }
  }

  function closeConfigModal(feature: ConfigGateFeature) {
    if (feature === "website") setShowWebsiteModal(false);
    else if (feature === "haravan") setShowHaravanModal(false);
    else setShowSettingsModal(false);
    void lockConfigAccess();
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Kể cả khi lỗi mạng, vẫn chuyển về trang đăng nhập để đăng nhập lại
    } finally {
      window.location.assign("/login");
    }
  }

  async function syncSingleOrder(orderId: string) {
    setSyncingOneId(orderId);
    try {
      const res = await fetch("/api/sync/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_one", orderId }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Chưa cấu hình Google Sheets. Hãy mở Cài đặt Sheet để kết nối.");
        requestConfigAccess("sheets");
      } else {
        await refreshOrders();
      }
    } finally {
      setSyncingOneId(null);
    }
  }

  /** Đóng modal tạo đơn và xóa file logo đã chọn (tránh file cũ còn sót lại khi mở modal lần sau) */
  function closeCreateModal() {
    setShowCreateModal(false);
    setCreateLogoFile(null);
    if (createLogoInputRef.current) createLogoInputRef.current.value = "";
  }

  /** Kiểm tra file người dùng chọn có phải PDF hợp lệ và trong giới hạn dung lượng không */
  function validateLogoFile(file: File): string | null {
    if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")) {
      return "Chỉ chấp nhận file PDF (.pdf).";
    }
    if (file.size <= 0) return "File PDF rỗng. Vui lòng chọn file khác.";
    if (file.size > MAX_LOGO_PDF_MB * 1024 * 1024) {
      return `File PDF tối đa ${MAX_LOGO_PDF_MB} MB.`;
    }
    return null;
  }

  /**
   * Tải lên (hoặc thay thế) file logo PDF của 1 đơn hàng.
   * Trả về đơn hàng đã cập nhật nếu thành công, null nếu thất bại.
   */
  async function uploadLogo(orderId: string, file: File): Promise<SerializedOrder | null> {
    const invalid = validateLogoFile(file);
    if (invalid) {
      alert(invalid);
      return null;
    }
    setLogoBusyId(orderId);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/orders/${orderId}/logo`, {
        method: "POST",
        body: fd,
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return null;
      }
      const data = (await res.json().catch(() => ({}))) as {
        order?: SerializedOrder;
        sheetSync?: LogoSheetSyncResult;
        error?: string;
      };
      if (!res.ok || !data.order) {
        alert(data.error || "Không thể tải lên file logo PDF. Vui lòng thử lại.");
        return null;
      }
      setOrders((prev) => prev.map((item) => (item.id === orderId ? data.order! : item)));
      setLastUpdatedAt(new Date());
      if (data.sheetSync && !data.sheetSync.synced && !data.sheetSync.skipped) {
        alert(
          `Đã lưu file logo PDF nhưng chưa đồng bộ được Google Sheet: ${
            data.sheetSync.error || "Lỗi không xác định"
          }. Bấm "Thử lại" ở cột Sheet Sync để đồng bộ lại.`
        );
      }
      return data.order;
    } catch (err) {
      console.error(err);
      alert("Lỗi kết nối khi tải lên file logo PDF. Vui lòng kiểm tra mạng và thử lại.");
      return null;
    } finally {
      setLogoBusyId(null);
    }
  }

  /** Xóa file logo PDF của 1 đơn hàng (có hỏi xác nhận trước khi xóa) */
  async function deleteLogo(order: SerializedOrder) {
    if (
      !window.confirm(
        `Xóa file logo PDF "${order.logoFileName || ""}" của đơn ${order.orderCode}?`
      )
    ) {
      return;
    }
    setLogoBusyId(order.id);
    try {
      const res = await fetch(`/api/orders/${order.id}/logo`, { method: "DELETE" });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        order?: SerializedOrder;
        sheetSync?: LogoSheetSyncResult;
        error?: string;
      };
      if (!res.ok || !data.order) {
        alert(data.error || "Không thể xóa file logo PDF. Vui lòng thử lại.");
        return;
      }
      setOrders((prev) => prev.map((item) => (item.id === order.id ? data.order! : item)));
      setLastUpdatedAt(new Date());
      if (data.sheetSync && !data.sheetSync.synced && !data.sheetSync.skipped) {
        alert(
          `Đã xóa file logo PDF nhưng chưa đồng bộ được Google Sheet: ${
            data.sheetSync.error || "Lỗi không xác định"
          }. Bấm "Thử lại" ở cột Sheet Sync để đồng bộ lại.`
        );
      }
    } catch (err) {
      console.error(err);
      alert("Lỗi kết nối khi xóa file logo PDF. Vui lòng thử lại.");
    } finally {
      setLogoBusyId(null);
    }
  }

  // Create form state
  const [formData, setFormData] = useState({
    customerType: "RETAIL" as CustomerType,
    source: "FACEBOOK" as OrderSource,
    salesRep: "",
    deliveryDate: new Date().toISOString().slice(0, 10),
    deliveryNote: "",
    paymentStatus: "COD" as PaymentStatus,
    orderStatus: "NEW" as OrderStatus,
    totalAmount: "",
    depositAmount: "",
    customerName: "",
    phone: "",
    address: "",
    itemsSummary: "",
    companyName: "",
    taxCode: "",
    contractNumber: "",
    notes: "",
  });
  const [creating, setCreating] = useState(false);
  // File logo PDF chọn kèm khi tạo đơn mới (tùy chọn) — sẽ được tải lên ngay sau khi tạo đơn
  const [createLogoFile, setCreateLogoFile] = useState<File | null>(null);
  const createLogoInputRef = useRef<HTMLInputElement>(null);

  // Đơn hàng đang tải lên / xóa file logo PDF
  const [logoBusyId, setLogoBusyId] = useState<string | null>(null);

  const stats = useMemo(() => {
    // Đơn ảo bị loại khỏi toàn bộ thống kê doanh thu / công nợ / lịch giao hàng
    const activeOrders = orders.filter((o) => !o.isFake && o.orderStatus !== "CANCELLED");
    let dueToday = 0;
    let dueTomorrow = 0;
    let overdue = 0;
    let totalRevenue = 0;
    let totalRemaining = 0;
    let retailCount = 0;
    let corporateCount = 0;

    for (const o of activeOrders) {
      if (o.customerType === "RETAIL") retailCount++;
      else corporateCount++;

      totalRevenue += o.totalAmount;
      totalRemaining += o.remainingAmount;

      const urgency = getDeliveryUrgency(o.deliveryDate, o.orderStatus);
      if (urgency === "TODAY") dueToday++;
      if (urgency === "TOMORROW") dueTomorrow++;
      if (urgency === "OVERDUE") overdue++;
    }

    return {
      total: activeOrders.length,
      retailCount,
      corporateCount,
      dueToday,
      dueTomorrow,
      overdue,
      totalRevenue,
      totalRemaining,
    };
  }, [orders]);

  // Đơn hàng đang mở popup chi tiết (luôn lấy bản mới nhất từ danh sách realtime)
  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  // Số lượng đơn chờ kiểm tra (3 tab đầu), đã kiểm tra và đơn ảo (tab riêng)
  const tabCounts = useMemo(() => {
    let pending = 0;
    let retail = 0;
    let corporate = 0;
    let checked = 0;
    let fake = 0;
    for (const o of orders) {
      if (o.isFake) {
        fake++;
        continue;
      }
      if (o.checkedAt) {
        checked++;
      } else {
        pending++;
        if (o.customerType === "RETAIL") retail++;
        else corporate++;
      }
    }
    return { all: pending, retail, corporate, checked, fake };
  }, [orders]);

  // Danh sách đơn đưa vào báo cáo doanh thu: loại bỏ hoàn toàn đơn ảo
  const revenueOrders = useMemo(() => orders.filter((o) => !o.isFake), [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const isCheckedTab = activeTab === "CHECKED";
    const isFakeTab = activeTab === "FAKE";
    return orders.filter((o) => {
      // Đơn ảo chỉ nằm ở tab "Danh sách đơn ảo", biến mất khỏi mọi tab thường.
      if (isFakeTab) {
        if (!o.isFake) return false;
      } else {
        if (o.isFake) return false;
        // Đơn đã kiểm tra chỉ nằm ở tab "Đã kiểm tra đơn hàng" và biến mất khỏi
        // 3 tab chờ kiểm tra (tránh kiểm trùng / lộn đơn).
        if (isCheckedTab) {
          if (!o.checkedAt) return false;
        } else {
          if (o.checkedAt) return false;
          if (activeTab !== "ALL" && o.customerType !== activeTab) return false;
        }
      }
      if (sourceFilter !== "ALL" && o.source !== sourceFilter) return false;
      if (paymentFilter !== "ALL" && o.paymentStatus !== paymentFilter) return false;
      if (statusFilter !== "ALL" && o.orderStatus !== statusFilter) return false;

      if (dateFilter !== "ALL") {
        const urgency = getDeliveryUrgency(o.deliveryDate, o.orderStatus);
        if (urgency !== dateFilter) return false;
      }

      if (q) {
        const hay = [
          o.orderCode,
          o.customerName,
          o.phone,
          o.companyName || "",
          o.itemsSummary,
          o.salesRep || "",
          o.notes || "",
          o.deliveryNote || "",
          o.logoFileName || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    }).sort(
      (a, b) =>
        compareOrderCodesDesc(a.orderCode, b.orderCode) || a.id.localeCompare(b.id)
    );
  }, [orders, activeTab, sourceFilter, paymentFilter, statusFilter, dateFilter, search]);

  // Phân trang phía client: mỗi trang tối đa ORDERS_PER_PAGE đơn
  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const pageStartIndex = (currentPage - 1) * ORDERS_PER_PAGE;
  const paginatedOrders = filteredOrders.slice(pageStartIndex, pageStartIndex + ORDERS_PER_PAGE);
  const firstVisible = filteredOrders.length === 0 ? 0 : pageStartIndex + 1;
  const lastVisible = Math.min(pageStartIndex + ORDERS_PER_PAGE, filteredOrders.length);
  const pageItems = buildPageItems(currentPage, totalPages);

  // Tích chọn đơn hàng để chuyển vào / khôi phục khỏi tab "Danh sách đơn ảo"
  const pageIds = paginatedOrders.map((o) => o.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const somePageSelected = pageIds.some((id) => selectedIds.has(id));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = somePageSelected && !allPageSelected;
    }
  }, [somePageSelected, allPageSelected]);

  // Danh sách realtime thay đổi (đơn bị xóa / chuyển tab...) → bỏ chọn các đơn không còn tồn tại
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(orders.map((o) => o.id));
      const next = new Set<string>();
      let changed = false;
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [orders]);

  function toggleSelectOrder(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  // Đổi bộ lọc / tab / từ khóa tìm kiếm → quay về trang 1, bỏ tích chọn và cuộn khung về đầu danh sách
  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
    if (tableWrapRef.current) tableWrapRef.current.scrollTop = 0;
  }, [activeTab, search, sourceFilter, paymentFilter, statusFilter, dateFilter]);

  // Nếu dữ liệu realtime thay đổi làm số trang giảm (xóa đơn, đồng bộ mới…) → kẹp trang hiện tại
  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
      if (tableWrapRef.current) tableWrapRef.current.scrollTop = 0;
    }
  }, [page, totalPages]);

  function goToPage(next: number) {
    const target = Math.min(Math.max(1, next), totalPages);
    if (target === currentPage) return;
    setPage(target);
    const el = tableWrapRef.current;
    if (el) {
      // Sang trang mới: cuộn bên trong khung về đầu (đầu danh sách + cột đầu tiên trên mobile)
      el.scrollTop = 0;
      el.scrollLeft = 0;
      // Đưa cả khung bảng lên ngay dưới thanh tiêu đề (trên desktop header được sticky ~146px)
      // để hàng tiêu đề cột và thanh phân trang luôn nhìn thấy đầy đủ.
      const headerEl = document.querySelector("header");
      const stickyHeader = window.matchMedia?.("(min-width: 1024px)").matches;
      const offset = (stickyHeader && headerEl ? headerEl.getBoundingClientRect().height : 0) + 12;
      const top = el.getBoundingClientRect().top + window.scrollY - offset;
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? "auto" : "smooth" });
    }
  }

  async function quickUpdate(id: string, patch: Record<string, unknown>): Promise<boolean> {
    setUpdatingId(id);
    try {
      const res = await fetch(`/api/orders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error("Cập nhật thất bại");
      const { order } = await res.json();
      setOrders((prev) => prev.map((item) => (item.id === id ? order : item)));
      setLastUpdatedAt(new Date());
      return true;
    } catch (e) {
      alert("Không thể cập nhật đơn hàng. Vui lòng thử lại.");
      console.error(e);
      return false;
    } finally {
      setUpdatingId(null);
    }
  }

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /** Xác nhận kiểm tra / hoàn tác kiểm tra đơn hàng (chuyển đơn sang tab "Đã kiểm tra đơn hàng") */
  async function updateOrderChecked(order: SerializedOrder, checked: boolean): Promise<boolean> {
    if (
      !checked &&
      !window.confirm(
        `Hoàn tác kiểm tra đơn ${order.orderCode}?\nĐơn hàng sẽ quay lại danh sách chờ kiểm tra.`
      )
    ) {
      return false;
    }
    setCheckBusy(true);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checked }),
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as {
        order?: SerializedOrder;
        error?: string;
      };
      if (!res.ok || !data.order) {
        throw new Error(data.error || "Không thể cập nhật trạng thái kiểm tra đơn hàng.");
      }
      const updated = data.order;
      setOrders((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setLastUpdatedAt(new Date());
      setSelectedOrderId(null);
      setToast(
        checked
          ? `Đã xác nhận kiểm tra đơn ${order.orderCode} → chuyển sang tab “Đã kiểm tra đơn hàng”.`
          : `Đã hoàn tác kiểm tra đơn ${order.orderCode} → đơn quay lại danh sách chờ kiểm tra.`
      );
      return true;
    } catch (err) {
      alert(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật trạng thái kiểm tra đơn hàng. Vui lòng thử lại."
      );
      console.error(err);
      return false;
    } finally {
      setCheckBusy(false);
    }
  }

  /**
   * Chuyển các đơn đã tích chọn sang tab "Danh sách đơn ảo" (fake = true)
   * hoặc khôi phục lại danh sách thường (fake = false).
   */
  async function updateOrdersFake(ids: string[], fake: boolean): Promise<boolean> {
    if (ids.length === 0) return false;
    const message = fake
      ? `Chuyển ${ids.length} đơn đã chọn sang tab “Danh sách đơn ảo”?\n\nCác đơn này sẽ bị ẩn khỏi các tab thường, bị xóa khỏi Google Sheet và KHÔNG được tính vào doanh thu, báo cáo trên hệ thống.`
      : `Khôi phục ${ids.length} đơn đã chọn khỏi “Danh sách đơn ảo”?\n\nCác đơn này sẽ trở lại danh sách thường và được tính vào doanh thu như bình thường.`;
    if (!window.confirm(message)) return false;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/orders/bulk", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, fake }),
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as {
        orders?: SerializedOrder[];
        updatedIds?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Không thể cập nhật danh sách đơn ảo.");
      }
      if (data.orders?.length) {
        const updatedMap = new Map(data.orders.map((order) => [order.id, order]));
        setOrders((prev) => prev.map((item) => updatedMap.get(item.id) ?? item));
      }
      const changedCount = data.updatedIds?.length ?? ids.length;
      setLastUpdatedAt(new Date());
      setSelectedIds(new Set());
      setToast(
        fake
          ? `Đã chuyển ${changedCount} đơn sang tab “Danh sách đơn ảo” — không tính vào doanh thu.`
          : `Đã khôi phục ${changedCount} đơn khỏi “Danh sách đơn ảo”.`
      );
      void refreshOrders();
      return true;
    } catch (err) {
      alert(
        err instanceof Error ? err.message : "Không thể cập nhật danh sách đơn ảo. Vui lòng thử lại."
      );
      console.error(err);
      return false;
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          totalAmount: Number(formData.totalAmount) || 0,
          depositAmount: Number(formData.depositAmount) || 0,
        }),
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        order?: SerializedOrder;
        error?: string;
      };
      if (!res.ok || !data.order) {
        throw new Error(data.error || "Không thể tạo đơn hàng mới.");
      }
      const order = data.order;

      // Nếu người dùng có chọn file logo PDF kèm theo → tải lên ngay sau khi tạo đơn
      let finalOrder: SerializedOrder = order;
      if (createLogoFile) {
        const uploaded = await uploadLogo(order.id, createLogoFile);
        if (uploaded) {
          finalOrder = uploaded;
        } else {
          alert(
            "Đơn hàng đã được tạo nhưng chưa tải lên được file logo PDF. Hãy thử tải lên lại trên bảng đơn hàng."
          );
        }
      }

      setOrders((prev) => [finalOrder, ...prev]);
      setPage(1); // Đơn mới được thêm lên đầu danh sách → về trang 1 để thấy ngay
      if (tableWrapRef.current) tableWrapRef.current.scrollTop = 0;
      setLastUpdatedAt(new Date());
      closeCreateModal();
      setFormData({
        customerType: "RETAIL",
        source: "FACEBOOK",
        salesRep: "",
        deliveryDate: new Date().toISOString().slice(0, 10),
        deliveryNote: "",
        paymentStatus: "COD",
        orderStatus: "NEW",
        totalAmount: "",
        depositAmount: "",
        customerName: "",
        phone: "",
        address: "",
        itemsSummary: "",
        companyName: "",
        taxCode: "",
        contractNumber: "",
        notes: "",
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Lỗi khi tạo đơn hàng mới.");
      console.error(err);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Header */}
      <header className="relative z-20 border-b border-slate-200 bg-white/95 backdrop-blur lg:sticky lg:top-0">
        <div className="flex w-full flex-wrap items-center justify-between gap-4 px-3 py-3.5 sm:px-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-800 via-rose-600 to-amber-500 text-white shadow-sm">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold tracking-tight text-rose-800">
                  {BRAND_NAME}
                </h1>
                <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  Order Hub
                </span>
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                  {SEASON_LABEL}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
                <span className="font-bold uppercase tracking-wide text-slate-800">
                  {COMPANY_NAME}
                </span>
                <span className="mx-1.5 text-slate-300">•</span>
                <span>Trụ sở: {COMPANY_ADDRESS}</span>
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Tổng hợp Web boisaffron.vn · Sale Haravan · Facebook · Hợp đồng Zalo → Đồng bộ realtime 2 Google Sheets
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <>
                <button
                  onClick={() => requestConfigAccess("website")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 cursor-pointer"
                >
                  <Globe className="h-4 w-4" />
                  <span>Liên kết Website</span>
                </button>
                <button
                  onClick={() => requestConfigAccess("haravan")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-100 cursor-pointer"
                >
                  <Link2 className="h-4 w-4" />
                  <span>Liên kết Haravan</span>
                </button>
                <button
                  onClick={() => requestConfigAccess("sheets")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Cài đặt Google Sheet</span>
                  <Settings className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowUsersModal(true)}
                title="Quản lý tài khoản nhân viên & cấp quyền tạo đơn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 cursor-pointer"
              >
                <Users className="h-4 w-4" />
                <span>Quản lý tài khoản</span>
              </button>
            )}
            {canCreateOrders && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Tạo đơn mới
              </button>
            )}

            {/* Tài khoản đang đăng nhập */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
              <span
                title={`Đang đăng nhập: ${user.username}`}
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold uppercase text-amber-300"
              >
                {user.username.slice(0, 1)}
              </span>
              <span className="hidden max-w-[110px] truncate px-1 text-xs font-semibold text-slate-700 sm:inline">
                {user.displayName || user.username}
              </span>
              <button
                type="button"
                onClick={openChangePassword}
                title="Đổi mật khẩu"
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-white hover:text-rose-700"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Đổi mật khẩu</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                title="Đăng xuất"
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-white hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loggingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                <span className="hidden md:inline">Đăng xuất</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="w-full space-y-6 px-3 py-5 sm:px-5">
        {/* Chuyển chế độ xem: Đơn hàng | Báo cáo doanh thu kế toán */}
        <nav
          aria-label="Chế độ xem"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-xs"
        >
          <div className="flex items-center gap-1.5 rounded-xl bg-slate-100/80 p-1">
            <button
              type="button"
              onClick={() => switchView("ORDERS")}
              aria-current={view === "ORDERS" ? "page" : undefined}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition ${
                view === "ORDERS"
                  ? "bg-white text-rose-800 shadow-sm ring-1 ring-slate-200/70"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <ClipboardList className="h-4 w-4" />
              Quản lý đơn hàng
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  view === "ORDERS" ? "bg-rose-50 text-rose-700" : "bg-white/70 text-slate-500"
                }`}
              >
                {orders.length - tabCounts.fake}
              </span>
            </button>
            <button
              type="button"
              onClick={() => switchView("REPORT")}
              aria-current={view === "REPORT" ? "page" : undefined}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition ${
                view === "REPORT"
                  ? "bg-gradient-to-r from-rose-800 to-rose-600 text-white shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <BarChart3 className="h-4 w-4" />
              Báo cáo doanh thu
              <span
                className={`hidden rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wide sm:inline ${
                  view === "REPORT" ? "bg-white/20 text-amber-100" : "bg-amber-100 text-amber-800"
                }`}
              >
                Kế toán
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 text-[11px] text-slate-500">
            {isAdmin ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                <ShieldCheck className="h-3 w-3" />
                Quản trị viên · Toàn bộ đơn hàng
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                <Users className="h-3 w-3" />
                Nhân viên · Đơn của tôi
                {!canCreateOrders && (
                  <span className="ml-0.5 rounded bg-slate-200/80 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">
                    Chưa được tạo đơn
                  </span>
                )}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              Realtime
            </span>
            <span className="text-slate-300">•</span>
            <span>
              Tự đồng bộ mỗi 10 giây
              {lastUpdatedAt ? (
                <>
                  {" "}
                  · Cập nhật lúc{" "}
                  <strong className="font-semibold tabular-nums text-slate-700">
                    {lastUpdatedAt.toLocaleTimeString("vi-VN", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </strong>
                </>
              ) : null}
            </span>
          </div>
        </nav>

        {view === "REPORT" ? (
          <RevenueReport
            orders={revenueOrders}
            excludedFakeCount={tabCounts.fake}
            lastUpdatedAt={lastUpdatedAt}
            refreshing={refreshing}
            onRefresh={() => void refreshOrders({ manual: true })}
          />
        ) : (
          <>
        {/* 4 KPI Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Lịch giao hàng
              </span>
              <Calendar className="h-4 w-4 text-rose-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900">{stats.dueToday}</span>
              <span className="text-xs text-slate-500">đơn giao hôm nay</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Ngày mai: <strong className="text-slate-700">{stats.dueTomorrow} đơn</strong>
            </p>
          </div>

          <div
            onClick={() => setDateFilter(dateFilter === "OVERDUE" ? "ALL" : "OVERDUE")}
            className={`cursor-pointer rounded-2xl border p-4 shadow-xs transition ${
              stats.overdue > 0
                ? "border-rose-200 bg-rose-50/60 hover:bg-rose-50"
                : "border-slate-200 bg-white"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-rose-700">
                Cần xử lý gấp
              </span>
              <AlertTriangle className="h-4 w-4 text-rose-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-rose-700">{stats.overdue}</span>
              <span className="text-xs text-rose-600">đơn quá hạn giao</span>
            </div>
            <p className="mt-1 text-xs text-rose-600/80">
              Bấm để lọc nhanh các đơn trễ lịch
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Tổng doanh thu
              </span>
              <Wallet className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {formatVND(stats.totalRevenue)}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {stats.retailCount} Khách lẻ · {stats.corporateCount} Doanh nghiệp
              {tabCounts.fake > 0 ? ` · Đã loại trừ ${tabCounts.fake} đơn ảo` : ""}
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                Còn phải thu (COD + Công nợ)
              </span>
              <Clock className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-900">
              {formatVND(stats.totalRemaining)}
            </div>
            <p className="mt-1 text-xs text-amber-800/80">
              Đã thu/cọc: {formatVND(stats.totalRevenue - stats.totalRemaining)}
            </p>
          </div>
        </section>

        {/* Sheet Tabs + Filters */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 pt-3">
            <div className="flex flex-wrap items-center gap-1">
              <button
                onClick={() => setActiveTab("ALL")}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition cursor-pointer ${
                  activeTab === "ALL"
                    ? "border-rose-600 text-rose-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Sparkles className="h-4 w-4" />
                Tất cả ({tabCounts.all})
              </button>
              <button
                onClick={() => setActiveTab("RETAIL")}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition cursor-pointer ${
                  activeTab === "RETAIL"
                    ? "border-rose-600 text-rose-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Users className="h-4 w-4" />
                Sheet Khách lẻ ({tabCounts.retail})
              </button>
              <button
                onClick={() => setActiveTab("CORPORATE")}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition cursor-pointer ${
                  activeTab === "CORPORATE"
                    ? "border-rose-600 text-rose-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Building2 className="h-4 w-4" />
                Sheet Doanh nghiệp ({tabCounts.corporate})
              </button>
              <button
                onClick={() => setActiveTab("CHECKED")}
                title="Các đơn hàng đã được xác nhận kiểm tra"
                className={`inline-flex items-center gap-2 rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition cursor-pointer ${
                  activeTab === "CHECKED"
                    ? "border-emerald-600 bg-emerald-50/70 text-emerald-700"
                    : "border-transparent text-slate-500 hover:text-emerald-700"
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                Đã kiểm tra đơn hàng ({tabCounts.checked})
              </button>
              <button
                onClick={() => setActiveTab("FAKE")}
                title="Các đơn hàng được đánh dấu là đơn ảo — không tính vào doanh thu, báo cáo"
                className={`inline-flex items-center gap-2 rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition cursor-pointer ${
                  activeTab === "FAKE"
                    ? "border-slate-700 bg-slate-100 text-slate-800"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Ghost className="h-4 w-4" />
                Danh sách đơn ảo ({tabCounts.fake})
              </button>
            </div>

            <div className="pb-2 text-xs text-slate-500">
              Mẹo: Tích chọn các đơn rồi bấm <strong>Chuyển sang tab Danh sách đơn ảo</strong> để
              loại khỏi danh sách thường và không tính vào doanh thu.
            </div>
          </div>

          {/* Filter Bar */}
          <div className="grid grid-cols-1 gap-3 border-b border-slate-100 bg-slate-50/70 p-4 md:grid-cols-12">
            <div className="relative md:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã đơn, tên khách, SĐT, công ty, sản phẩm..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
              />
            </div>

            <div className="flex items-center gap-2 md:col-span-2">
              <Filter className="h-4 w-4 shrink-0 text-slate-400" />
              <select
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value as typeof dateFilter)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm outline-none focus:border-rose-500"
              >
                <option value="ALL">Mọi ngày giao</option>
                <option value="OVERDUE">Quá hạn giao</option>
                <option value="TODAY">Giao hôm nay</option>
                <option value="TOMORROW">Giao ngày mai</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm outline-none focus:border-rose-500"
              >
                <option value="ALL">Tất cả nguồn đơn</option>
                {Object.entries(SOURCE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm outline-none focus:border-rose-500"
              >
                <option value="ALL">Mọi TT thanh toán</option>
                {Object.entries(PAYMENT_STATUS_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm outline-none focus:border-rose-500"
              >
                <option value="ALL">Mọi TT đơn hàng</option>
                {Object.entries(ORDER_STATUS_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {activeTab === "FAKE" && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
              <Ghost className="h-3.5 w-3.5 text-slate-500" />
              <span>
                Các đơn trong <strong>Danh sách đơn ảo</strong> bị ẩn khỏi các tab thường, không
                đồng bộ Google Sheet và <strong>không được tính vào doanh thu</strong> trên hệ thống.
              </span>
            </div>
          )}

          {/* Thanh thao tác hàng loạt cho các đơn đang tích chọn */}
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs">
              <span className="font-semibold text-slate-700">
                Đã tích chọn{" "}
                <strong className="tabular-nums text-rose-700">{selectedIds.size}</strong> đơn
                {activeTab === "FAKE" ? " trong Danh sách đơn ảo" : ""}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {activeTab === "FAKE" ? (
                  <button
                    type="button"
                    onClick={() => void updateOrdersFake(Array.from(selectedIds), false)}
                    disabled={bulkBusy}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {bulkBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                    Khôi phục về danh sách thường
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void updateOrdersFake(Array.from(selectedIds), true)}
                    disabled={bulkBusy}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {bulkBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Ghost className="h-3.5 w-3.5" />
                    )}
                    Chuyển sang tab Danh sách đơn ảo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  disabled={bulkBusy}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Bỏ chọn
                </button>
              </div>
            </div>
          )}

          {/* Orders Table: khung cố định theo màn hình (70vh, tối đa 700px), cuộn dọc bên trong để xem đủ 50 đơn */}
          <div
            ref={tableWrapRef}
            role="region"
            aria-label="Danh sách đơn hàng"
            tabIndex={0}
            className="orders-scroll h-[clamp(420px,76vh,900px)] overflow-auto overscroll-x-contain focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-300"
          >
            <table className="w-full min-w-[1600px] border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0]">
                <tr className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="w-10 px-3 py-3 text-center">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allPageSelected}
                      onChange={toggleSelectAllPage}
                      disabled={paginatedOrders.length === 0}
                      aria-label="Chọn tất cả đơn trên trang"
                      title="Chọn tất cả đơn trên trang"
                      className="h-4 w-4 cursor-pointer accent-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                    />
                  </th>
                  <th className="px-4 py-3">Mã đơn &amp; Nguồn</th>
                  <th className="px-4 py-3">Khách hàng / Công ty</th>
                  <th className="px-4 py-3 text-rose-700">1. Ngày giao hàng</th>
                  <th className="px-4 py-3 text-rose-700">2. Thanh toán</th>
                  <th className="px-4 py-3 text-rose-700">3. Trạng thái đơn</th>
                  <th className="px-4 py-3">Ghi chú</th>
                  <th className="px-4 py-3">Thông tin xuất hóa đơn</th>
                  <th className="px-4 py-3">Logo PDF</th>
                  <th className="px-4 py-3 text-right">Tổng / Còn thu</th>
                  <th className="px-4 py-3 text-center">Sheet Sync</th>
                </tr>
              </thead>
              <tbody className="[&>tr+tr>td]:border-t-2 [&>tr+tr>td]:border-slate-200">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-12 text-center text-slate-400">
                      {activeTab === "FAKE"
                        ? "Danh sách đơn ảo đang trống. Hãy tích chọn đơn ở các tab khác rồi bấm “Chuyển sang tab Danh sách đơn ảo”."
                        : activeTab === "CHECKED"
                        ? "Chưa có đơn hàng nào được xác nhận kiểm tra. Hãy mở chi tiết một đơn hàng và bấm “Xác nhận kiểm tra”."
                        : "Không có đơn hàng nào khớp bộ lọc hiện tại."}
                    </td>
                  </tr>
                ) : (
                  paginatedOrders.map((order, rowIndex) => {
                    const urgency = getDeliveryUrgency(order.deliveryDate, order.orderStatus);
                    const sourceMeta = SOURCE_LABELS[order.source] || SOURCE_LABELS.OTHER;
                    const paymentMeta = PAYMENT_STATUS_META[order.paymentStatus];
                    const statusMeta = ORDER_STATUS_META[order.orderStatus];
                    const dateInputValue = order.deliveryDate
                      ? new Date(order.deliveryDate).toISOString().slice(0, 10)
                      : "";

                    return (
                      <tr
                        key={order.id}
                        onClick={(e) => {
                          // Bỏ qua khi bấm vào ô nhập liệu / nút / link trong bảng
                          const target = e.target as HTMLElement;
                          if (target.closest("input, select, textarea, button, a, label")) return;
                          setSelectedOrderId(order.id);
                        }}
                        className={`cursor-pointer transition-colors hover:bg-rose-50/50 ${
                          selectedIds.has(order.id)
                            ? "bg-amber-50/80"
                            : order.isFake
                            ? "bg-slate-100/80"
                            : rowIndex % 2 === 1
                            ? "bg-slate-100/70"
                            : "bg-white"
                        } ${updatingId === order.id ? "opacity-60" : ""}`}
                      >
                        <td className="w-10 px-3 py-3.5 align-top">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(order.id)}
                            onChange={() => toggleSelectOrder(order.id)}
                            aria-label={`Tích chọn đơn ${order.orderCode}`}
                            title={`Tích chọn đơn ${order.orderCode}`}
                            className="h-4 w-4 cursor-pointer accent-rose-600"
                          />
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedOrderId(order.id);
                              }}
                              title="Xem chi tiết đơn hàng"
                              className="group inline-flex cursor-pointer items-center gap-1 font-bold text-slate-900 transition hover:text-rose-700"
                            >
                              {order.orderCode}
                              <ChevronRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-rose-600" />
                            </button>
                            {order.customerType === "CORPORATE" && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                B2B
                              </span>
                            )}
                          </div>
                          {order.checkedAt && (
                            <div
                              className="mt-1 inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700"
                              title={`Đã kiểm tra lúc ${new Date(order.checkedAt).toLocaleString("vi-VN")}${
                                order.checkedByName ? ` bởi ${order.checkedByName}` : ""
                              }`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Đã kiểm tra
                              {order.checkedByName ? ` · ${order.checkedByName}` : ""}
                            </div>
                          )}
                          {order.isFake && (
                            <div
                              className="mt-1 inline-flex items-center gap-1 rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200"
                              title={`Đơn ảo — không tính doanh thu${
                                order.fakeMarkedAt
                                  ? ` · chuyển lúc ${new Date(order.fakeMarkedAt).toLocaleString("vi-VN")}`
                                  : ""
                              }${order.fakeMarkedByName ? ` bởi ${order.fakeMarkedByName}` : ""}`}
                            >
                              <Ghost className="h-3 w-3" />
                              Đơn ảo
                              {order.fakeMarkedByName ? ` · ${order.fakeMarkedByName}` : ""}
                            </div>
                          )}
                          <span
                            className={`mt-1 inline-block rounded-md border px-2 py-0.5 text-[11px] font-medium ${sourceMeta.badgeClass}`}
                          >
                            {sourceMeta.label}
                          </span>
                          {order.salesRep && (
                            <div className="mt-1 text-xs text-slate-500">Sale: {order.salesRep}</div>
                          )}
                          {(order.createdByName || order.createdByUsername) && (
                            <div
                              className="mt-0.5 text-[11px] text-slate-400"
                              title={
                                order.createdByUsername
                                  ? `Tài khoản tạo đơn: ${order.createdByUsername}`
                                  : undefined
                              }
                            >
                              Tạo bởi:{" "}
                              <span className="font-medium text-slate-500">
                                {order.createdByName || order.createdByUsername}
                              </span>
                            </div>
                          )}
                        </td>

                        <td className="max-w-xs px-4 py-3.5 align-top">
                          {order.companyName && (
                            <div className="font-semibold text-amber-900">{order.companyName}</div>
                          )}
                          <div className="font-medium text-slate-900">
                            {order.customerName} · <span className="text-slate-600">{order.phone}</span>
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                            {order.itemsSummary}
                          </div>
                          {order.contractNumber && (
                            <div className="mt-1 text-[11px] text-indigo-600">
                              HĐ: {order.contractNumber} {order.vatIssued ? "· Đã xuất VAT" : "· Chưa VAT"}
                            </div>
                          )}
                        </td>

                        {/* 1. Ngày giao hàng */}
                        <td className="px-4 py-3.5 align-top">
                          <input
                            type="date"
                            value={dateInputValue}
                            onChange={(e) => quickUpdate(order.id, { deliveryDate: e.target.value })}
                            className={`rounded-lg border px-2 py-1 text-xs font-semibold outline-none ${
                              urgency === "OVERDUE"
                                ? "border-rose-300 bg-rose-50 text-rose-700"
                                : urgency === "TODAY"
                                ? "border-amber-300 bg-amber-50 text-amber-800"
                                : "border-slate-200 bg-white text-slate-700"
                            }`}
                          />
                          <div className="mt-1 flex items-center gap-1 text-[11px]">
                            {urgency === "OVERDUE" && (
                              <span className="font-semibold text-rose-600">Quá hạn giao!</span>
                            )}
                            {urgency === "TODAY" && (
                              <span className="font-semibold text-amber-700">Giao hôm nay</span>
                            )}
                            {urgency === "TOMORROW" && (
                              <span className="font-medium text-sky-700">Giao ngày mai</span>
                            )}
                            {urgency === "DONE" && (
                              <span className="text-emerald-600">Hoàn tất</span>
                            )}
                            {urgency === "UPCOMING" && (
                              <span className="text-slate-500">{formatDateVN(order.deliveryDate)}</span>
                            )}
                          </div>
                          {order.deliveryNote && (
                            <div className="mt-0.5 max-w-[170px] truncate text-[11px] text-slate-400" title={order.deliveryNote}>
                              {order.deliveryNote}
                            </div>
                          )}
                        </td>

                        {/* 2. Trạng thái thanh toán */}
                        <td className="px-4 py-3.5 align-top">
                          <select
                            value={order.paymentStatus}
                            onChange={(e) =>
                              quickUpdate(order.id, { paymentStatus: e.target.value })
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold outline-none cursor-pointer ${paymentMeta.badgeClass}`}
                          >
                            {Object.entries(PAYMENT_STATUS_META).map(([k, v]) => (
                              <option key={k} value={k} className="bg-white text-slate-800">
                                {v.label}
                              </option>
                            ))}
                          </select>
                          {order.depositAmount > 0 && order.remainingAmount > 0 && (
                            <div className="mt-1 text-[11px] text-slate-500">
                              Đã cọc: {formatVND(order.depositAmount)}
                            </div>
                          )}
                        </td>

                        {/* 3. Trạng thái đơn hàng */}
                        <td className="px-4 py-3.5 align-top">
                          <select
                            value={order.orderStatus}
                            onChange={(e) =>
                              quickUpdate(order.id, { orderStatus: e.target.value })
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold outline-none cursor-pointer ${statusMeta.badgeClass}`}
                          >
                            {Object.entries(ORDER_STATUS_META).map(([k, v]) => (
                              <option key={k} value={k} className="bg-white text-slate-800">
                                {v.label}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* Ghi chú đơn hàng — bấm để sửa trực tiếp */}
                        <td className="px-4 py-3 align-top">
                          <NoteCell
                            value={order.notes}
                            saving={updatingId === order.id}
                            onSave={(next) => quickUpdate(order.id, { notes: next })}
                          />
                        </td>

                        {/* Thông tin xuất hóa đơn — nhân viên tự nhập tay cho từng đơn, tự đồng bộ sang Sheet */}
                        <td className="px-4 py-3 align-top">
                          <NoteCell
                            value={order.invoiceInfo}
                            saving={updatingId === order.id}
                            onSave={(next) => quickUpdate(order.id, { invoiceInfo: next })}
                            placeholder="VD: Công ty ABC, MST 0312345678, email nhận HĐ..."
                            ariaLabel="Thông tin xuất hóa đơn"
                            emptyLabel="Nhập thông tin xuất hóa đơn..."
                            emptyTitle="Bấm để nhập thông tin xuất hóa đơn cho đơn hàng"
                            fieldLabel="thông tin xuất hóa đơn"
                            displayWidthClass="w-[204px]"
                            editWidthClass="w-[228px]"
                            icon={<FileText className="h-3.5 w-3.5 shrink-0" />}
                          />
                        </td>

                        {/* File logo PDF theo từng đơn hàng — tải lên/thay thế/xóa, tự đồng bộ link sang Sheet */}
                        <td className="px-4 py-3 align-top">
                          <LogoCell
                            order={order}
                            busy={logoBusyId === order.id}
                            onUpload={(file) => void uploadLogo(order.id, file)}
                            onDelete={() => void deleteLogo(order)}
                          />
                        </td>

                        <td className="px-4 py-3.5 text-right align-top">
                          <div className="font-bold text-slate-900">
                            {formatVND(order.totalAmount)}
                          </div>
                          {order.remainingAmount > 0 ? (
                            <div className="mt-0.5 text-xs font-semibold text-rose-600">
                              Còn: {formatVND(order.remainingAmount)}
                            </div>
                          ) : (
                            <div className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Đủ tiền
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3.5 text-center align-top">
                          {order.isFake ? (
                            <>
                              <div className="whitespace-nowrap text-[11px] font-semibold text-slate-400">
                                Không đồng bộ
                              </div>
                              <div className="mt-1 text-[10px] text-slate-400">
                                Đơn ảo bị loại khỏi Sheet
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="whitespace-nowrap text-[11px] font-semibold text-slate-700">
                                {order.sheetName}
                              </div>
                              <button
                                type="button"
                                onClick={() => syncSingleOrder(order.id)}
                                disabled={syncingOneId === order.id}
                                title="Bấm để đồng bộ ngay dòng này sang Google Sheet"
                                className={`mt-1 inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                                  order.syncStatus === "SYNCED"
                                    ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                    : order.syncStatus === "FAILED"
                                    ? "bg-rose-50 text-rose-700 hover:bg-rose-100"
                                    : "bg-amber-50 text-amber-700 hover:bg-amber-100"
                                }`}
                              >
                                <RefreshCw
                                  className={`h-2.5 w-2.5 ${
                                    syncingOneId === order.id ? "animate-spin" : ""
                                  }`}
                                />
                                {order.syncStatus === "SYNCED"
                                  ? "Đã đồng bộ"
                                  : order.syncStatus === "FAILED"
                                  ? "Thử lại"
                                  : "Đồng bộ"}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Phân trang: mỗi trang tối đa 50 đơn */}
          <div className="flex flex-col gap-2.5 border-t border-slate-200 bg-slate-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              {filteredOrders.length === 0 ? (
                <span>Không có đơn hàng nào khớp bộ lọc hiện tại.</span>
              ) : (
                <>
                  <span>
                    Hiển thị{" "}
                    <strong className="font-semibold tabular-nums text-slate-800">
                      {firstVisible}–{lastVisible}
                    </strong>{" "}
                    /{" "}
                    <strong className="font-semibold tabular-nums text-slate-800">
                      {filteredOrders.length}
                    </strong>{" "}
                    đơn
                    {filteredOrders.length !== orders.length - tabCounts.fake && (
                      <span className="text-slate-400">
                        {" "}
                        (lọc từ tổng {orders.length - tabCounts.fake} đơn)
                      </span>
                    )}
                  </span>
                  <span className="text-slate-300">•</span>
                  <span className="text-slate-400">{ORDERS_PER_PAGE} đơn / trang</span>
                </>
              )}
            </div>

            {filteredOrders.length > 0 && (
              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <span className="text-xs text-slate-500 sm:hidden">
                  Trang <strong className="font-semibold text-slate-800">{currentPage}</strong> /{" "}
                  {totalPages}
                </span>
                <nav aria-label="Phân trang đơn hàng" className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => goToPage(1)}
                    disabled={currentPage <= 1}
                    title="Trang đầu"
                    aria-label="Trang đầu"
                    className={`hidden sm:inline-flex ${PAGE_ARROW_CLASS}`}
                  >
                    <ChevronsLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPage(currentPage - 1)}
                    disabled={currentPage <= 1}
                    title="Trang trước"
                    aria-label="Trang trước"
                    className={`inline-flex ${PAGE_ARROW_CLASS}`}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>

                  <div className="hidden items-center gap-1 sm:flex">
                    {pageItems.map((item) =>
                      item === "start-ellipsis" || item === "end-ellipsis" ? (
                        <span
                          key={item}
                          aria-hidden="true"
                          className="inline-flex h-8 w-6 items-center justify-center text-xs text-slate-400"
                        >
                          …
                        </span>
                      ) : (
                        <button
                          key={item}
                          type="button"
                          onClick={() => goToPage(item)}
                          aria-label={`Trang ${item}`}
                          aria-current={item === currentPage ? "page" : undefined}
                          className={`inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-lg border px-2 text-xs font-bold tabular-nums transition ${
                            item === currentPage
                              ? "border-rose-600 bg-rose-600 text-white shadow-sm"
                              : "border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                          }`}
                        >
                          {item}
                        </button>
                      )
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => goToPage(currentPage + 1)}
                    disabled={currentPage >= totalPages}
                    title="Trang sau"
                    aria-label="Trang sau"
                    className={`inline-flex ${PAGE_ARROW_CLASS}`}
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPage(totalPages)}
                    disabled={currentPage >= totalPages}
                    title="Trang cuối"
                    aria-label="Trang cuối"
                    className={`hidden sm:inline-flex ${PAGE_ARROW_CLASS}`}
                  >
                    <ChevronsRight className="h-3.5 w-3.5" />
                  </button>
                </nav>
              </div>
            )}
          </div>
        </section>

        {/* Phase Roadmap Banner */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <Truck className="h-4 w-4 text-rose-600" />
              Tiến độ tích hợp tự động hóa:
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">
                ✓ Phase 1–2: DB + Dashboard + 2 luồng Khách lẻ/Doanh nghiệp
              </span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">
                ✓ Phase 3: Google Sheets Auto-Sync (2 Tab)
              </span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">
                ✓ Haravan API &amp; Webhook Real-time
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                Còn lại: Email boisaffron.vn + AI Parse Facebook/Zalo B2B
              </span>
            </div>
          </div>
        </section>
          </>
        )}
      </main>

      {/* Footer thương hiệu & công ty */}
      <footer className="mt-8 border-t border-slate-200 bg-white">
        <div className="flex w-full flex-col gap-1.5 px-3 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <p className="font-semibold text-slate-800">
              {BRAND_NAME}
              <span className="mx-1.5 font-normal text-slate-300">|</span>
              {COMPANY_NAME}
            </p>
            <p className="mt-0.5">Trụ sở: {COMPANY_ADDRESS}</p>
          </div>
          <p className="text-[11px] text-slate-400">
            © {new Date().getFullYear()} {BRAND_NAME} — Hệ thống quản lý đơn hàng Tết &amp; đồng bộ Google Sheets realtime
          </p>
        </div>
      </footer>

      {/* Modal đổi mật khẩu (bắt buộc ở lần đăng nhập đầu với mật khẩu tự sinh) */}
      <ChangePasswordModal
        open={showChangePassword}
        forced={changePasswordForced}
        username={user.username}
        onClose={() => {
          if (!user.mustChangePassword) setShowChangePassword(false);
        }}
        onChanged={(updatedUser) => setUser(updatedUser)}
      />

      {isAdmin && (
        <>
          {/* Hộp thoại nhập mật khẩu bảo vệ 3 chức năng cấu hình */}
          <ConfigGateModal
            open={configGateFeature !== null}
            feature={configGateFeature}
            onClose={() => setConfigGateFeature(null)}
            onUnlocked={handleConfigUnlocked}
          />

          {/* Website boisaffron.vn Connect Modal */}
          <WebsiteConnectModal
            open={showWebsiteModal}
            onClose={() => closeConfigModal("website")}
            onOrdersUpdated={refreshOrders}
          />

          {/* Haravan Connect Modal */}
          <HaravanConnectModal
            open={showHaravanModal}
            onClose={() => closeConfigModal("haravan")}
            onOrdersUpdated={refreshOrders}
          />

          {/* Google Sheets Settings Modal */}
          <SheetSettingsModal
            open={showSettingsModal}
            onClose={() => closeConfigModal("sheets")}
            onSynced={refreshOrders}
          />

          {/* Quản lý tài khoản nhân viên & cấp quyền tạo đơn hàng */}
          <UserManagementModal
            open={showUsersModal}
            currentUser={user}
            onClose={() => setShowUsersModal(false)}
          />
        </>
      )}

      {/* Create Order Modal */}
      {showCreateModal && canCreateOrders && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Tạo đơn hàng mới</h2>
              <button
                onClick={closeCreateModal}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateOrder} className="mt-4 space-y-4 text-sm">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Phân loại Sheet *</label>
                  <select
                    value={formData.customerType}
                    onChange={(e) =>
                      setFormData({ ...formData, customerType: e.target.value as CustomerType })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <option value="RETAIL">Khách lẻ (Sheet Khach_Le)</option>
                    <option value="CORPORATE">Doanh nghiệp (Sheet Doanh_Nghiep)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">Nguồn đơn *</label>
                  <select
                    value={formData.source}
                    onChange={(e) =>
                      setFormData({ ...formData, source: e.target.value as OrderSource })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  >
                    {Object.entries(SOURCE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {formData.customerType === "CORPORATE" && (
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-amber-900">
                      Tên Công ty *
                    </label>
                    <input
                      required
                      value={formData.companyName}
                      onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                      placeholder="VD: Công ty TNHH ABC"
                      className="w-full rounded-lg border border-amber-200 bg-white px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-amber-900">
                      Mã số thuế / Số HĐ
                    </label>
                    <input
                      value={formData.contractNumber}
                      onChange={(e) => setFormData({ ...formData, contractNumber: e.target.value })}
                      placeholder="HĐKT-2026/..."
                      className="w-full rounded-lg border border-amber-200 bg-white px-3 py-1.5"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-rose-700">1. Ngày giao hàng *</label>
                  <input
                    type="date"
                    required
                    value={formData.deliveryDate}
                    onChange={(e) => setFormData({ ...formData, deliveryDate: e.target.value })}
                    className="w-full rounded-lg border border-rose-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-rose-700">2. TT Thanh toán *</label>
                  <select
                    value={formData.paymentStatus}
                    onChange={(e) =>
                      setFormData({ ...formData, paymentStatus: e.target.value as PaymentStatus })
                    }
                    className="w-full rounded-lg border border-rose-200 px-3 py-2"
                  >
                    {Object.entries(PAYMENT_STATUS_META).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-rose-700">3. TT Đơn hàng *</label>
                  <select
                    value={formData.orderStatus}
                    onChange={(e) =>
                      setFormData({ ...formData, orderStatus: e.target.value as OrderStatus })
                    }
                    className="w-full rounded-lg border border-rose-200 px-3 py-2"
                  >
                    {Object.entries(ORDER_STATUS_META).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Tên người nhận *</label>
                  <input
                    required
                    value={formData.customerName}
                    onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Số điện thoại *</label>
                  <input
                    required
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Sale phụ trách</label>
                  <input
                    value={formData.salesRep}
                    onChange={(e) => setFormData({ ...formData, salesRep: e.target.value })}
                    placeholder="VD: Trang Sale"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Tổng tiền (VNĐ) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={formData.totalAmount}
                    onChange={(e) => setFormData({ ...formData, totalAmount: e.target.value })}
                    placeholder="1500000"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Đã cọc / Đã thu (VNĐ)</label>
                  <input
                    type="number"
                    min={0}
                    value={formData.depositAmount}
                    onChange={(e) => setFormData({ ...formData, depositAmount: e.target.value })}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">Sản phẩm &amp; Số lượng *</label>
                <textarea
                  required
                  rows={2}
                  value={formData.itemsSummary}
                  onChange={(e) => setFormData({ ...formData, itemsSummary: e.target.value })}
                  placeholder="VD: 2x Hộp Quà Tết Saffron Thượng Hạng"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">Địa chỉ nhận hàng</label>
                <input
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Số nhà, đường, quận/huyện, tỉnh/thành..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">Ghi chú đơn hàng</label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="VD: Khách gọi trước khi giao, xuất hóa đơn công ty, ghi chú nội bộ..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  File logo PDF (tùy chọn)
                </label>
                <input
                  ref={createLogoInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    if (file) {
                      const invalid = validateLogoFile(file);
                      if (invalid) {
                        alert(invalid);
                        e.target.value = "";
                        setCreateLogoFile(null);
                        return;
                      }
                    }
                    setCreateLogoFile(file);
                  }}
                  className="block w-full cursor-pointer rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-3 py-2 text-xs text-slate-600 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-rose-50 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-rose-700 hover:border-rose-300"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Chỉ nhận file <strong>.pdf</strong>, tối đa {MAX_LOGO_PDF_MB} MB. File được lưu
                  riêng theo đơn hàng và tự động đồng bộ link vào cột{" "}
                  <strong>File Logo (PDF)</strong> trên Google Sheet.
                </p>
                {createLogoFile && (
                  <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-rose-100 bg-rose-50/70 px-2.5 py-1.5 text-[11px] text-rose-800">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate font-semibold">{createLogoFile.name}</span>
                      <span className="shrink-0 text-rose-600/80">
                        ({formatFileSize(createLogoFile.size)})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCreateLogoFile(null);
                        if (createLogoInputRef.current) createLogoInputRef.current.value = "";
                      }}
                      title="Bỏ chọn file"
                      className="shrink-0 cursor-pointer rounded p-0.5 text-rose-500 hover:bg-white hover:text-rose-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={closeCreateModal}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-rose-600 px-5 py-2 font-semibold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                >
                  {creating ? "Đang lưu..." : "Lưu đơn hàng"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Popup chi tiết đơn hàng (ảnh sản phẩm, giá tiền, thông tin đầy đủ + Xác nhận kiểm tra) */}
      <OrderDetailModal
        order={selectedOrder}
        busy={checkBusy}
        onClose={() => {
          if (!checkBusy) setSelectedOrderId(null);
        }}
        onConfirmCheck={() =>
          selectedOrder ? updateOrderChecked(selectedOrder, true) : Promise.resolve(false)
        }
        onUndoCheck={() =>
          selectedOrder ? updateOrderChecked(selectedOrder, false) : Promise.resolve(false)
        }
        onOrderPatched={(updated) => {
          setOrders((prev) =>
            prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
          );
          setLastUpdatedAt(new Date());
        }}
      />

      {/* Thông báo nhanh sau khi xác nhận / hoàn tác kiểm tra */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[70] flex max-w-sm items-start gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs font-semibold text-emerald-800 shadow-xl"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span className="leading-relaxed">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Đóng thông báo"
            className="ml-1 shrink-0 cursor-pointer rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 *  Ô GHI CHÚ ĐƠN HÀNG — hiển thị gọn, bấm để sửa trực tiếp (lưu qua PATCH /api/orders/[id])
 * ========================================================================== */
function NoteCell({
  value,
  saving,
  onSave,
  placeholder = "Nhập ghi chú cho đơn hàng...",
  ariaLabel = "Ghi chú đơn hàng",
  emptyLabel = "Thêm ghi chú...",
  emptyTitle = "Bấm để thêm ghi chú cho đơn hàng",
  fieldLabel = "ghi chú",
  displayWidthClass = "w-[164px]",
  editWidthClass = "w-[188px]",
  icon,
}: {
  value: string | null;
  saving: boolean;
  onSave: (next: string) => Promise<boolean>;
  placeholder?: string;
  ariaLabel?: string;
  emptyLabel?: string;
  emptyTitle?: string;
  fieldLabel?: string;
  displayWidthClass?: string;
  editWidthClass?: string;
  icon?: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || "");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Đồng bộ lại nháp khi dữ liệu đơn thay đổi từ bên ngoài (realtime poll / đồng bộ Haravan)
  useEffect(() => {
    if (!editing) setDraft(value || "");
  }, [value, editing]);

  // Focus và đưa con trỏ về cuối khi bắt đầu sửa
  useEffect(() => {
    if (!editing) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, [editing]);

  function startEdit() {
    setDraft(value || "");
    setEditing(true);
  }

  function cancelEdit() {
    setDraft(value || "");
    setEditing(false);
  }

  async function handleSave() {
    if (saving) return;
    const next = draft.trim();
    if (next === (value || "").trim()) {
      cancelEdit();
      return;
    }
    const ok = await onSave(next);
    if (ok) setEditing(false);
  }

  if (editing) {
    return (
      <div className={editWidthClass}>
        <textarea
          ref={textareaRef}
          value={draft}
          rows={3}
          readOnly={saving}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (saving) return;
            if (e.key === "Escape") {
              e.preventDefault();
              cancelEdit();
            } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void handleSave();
            }
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className="w-full resize-y rounded-lg border border-rose-300 bg-white px-2 py-1.5 text-xs leading-relaxed text-slate-700 shadow-sm outline-none ring-2 ring-rose-100/80 focus:border-rose-500 read-only:bg-slate-50"
        />
        <div className="mt-1 flex h-6 items-center justify-between gap-1">
          {saving ? (
            <span
              role="status"
              className="flex items-center gap-1.5 text-[10px] font-medium leading-none text-rose-600"
            >
              <Loader2 className="h-3 w-3 animate-spin" />
              Đang lưu &amp; đồng bộ Google Sheet…
            </span>
          ) : (
            <>
              <span className="text-[10px] leading-none text-slate-400">Ctrl+Enter · Esc</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={cancelEdit}
                  title="Hủy (Esc)"
                  aria-label={`Hủy sửa ${fieldLabel}`}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  title={`Lưu ${fieldLabel} (Ctrl+Enter)`}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md bg-rose-600 px-2 text-[11px] font-semibold text-white transition hover:bg-rose-700"
                >
                  <Check className="h-3.5 w-3.5" />
                  Lưu
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const hasNote = !!(value && value.trim());

  return (
    <button
      type="button"
      onClick={startEdit}
      title={hasNote ? `${value}\n\nBấm để sửa ${fieldLabel}` : emptyTitle}
      className={`group block ${displayWidthClass} cursor-pointer rounded-lg border px-2 py-1.5 text-left text-xs leading-relaxed transition ${
        hasNote
          ? "border-transparent text-slate-600 hover:border-slate-200 hover:bg-white"
          : "border-dashed border-slate-200 text-slate-400 hover:border-rose-200 hover:bg-rose-50/40 hover:text-rose-600"
      }`}
    >
      {hasNote ? (
        <span className="flex items-start gap-1.5">
          <span className="line-clamp-3 min-w-0 flex-1 whitespace-pre-line break-words">{value}</span>
          <Pencil className="mt-0.5 h-3 w-3 shrink-0 text-slate-300 transition group-hover:text-rose-500" />
        </span>
      ) : (
        <span className="flex items-center gap-1.5">
          {icon ?? <StickyNote className="h-3.5 w-3.5 shrink-0" />}
          <span className="truncate">{emptyLabel}</span>
        </span>
      )}
    </button>
  );
}

/* ============================================================================
 *  Ô FILE LOGO PDF — tải lên / xem / thay thế / xóa file logo PDF của đơn hàng
 *  (lưu qua POST/DELETE /api/orders/[id]/logo, tự đồng bộ link sang Google Sheet)
 * ========================================================================== */
function LogoCell({
  order,
  busy,
  onUpload,
  onDelete,
}: {
  order: SerializedOrder;
  busy: boolean;
  onUpload: (file: File) => void;
  onDelete: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hasLogo = Boolean(order.logoFileName);
  const version = order.logoUploadedAt ? new Date(order.logoUploadedAt).getTime() : 0;
  const viewUrl = `/api/orders/${order.id}/logo?v=${version}`;

  return (
    <div className="flex w-[186px] flex-col items-start gap-1">
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // cho phép chọn lại đúng file vừa chọn ở lần sau
          if (file) onUpload(file);
        }}
      />

      {hasLogo ? (
        <>
          <a
            href={viewUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={`Mở file logo PDF: ${order.logoFileName}`}
            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 transition hover:border-rose-300 hover:bg-rose-100"
          >
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-[138px] truncate">{order.logoFileName}</span>
          </a>
          <div className="flex items-center gap-1.5 text-[10px]">
            {order.logoFileSize ? (
              <span className="text-slate-500">{formatFileSize(order.logoFileSize)}</span>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              title="Thay thế file logo PDF"
              className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Upload className="h-3 w-3" />
              )}
              {busy ? "Đang lưu..." : "Thay file"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onDelete}
              title="Xóa file logo PDF khỏi đơn hàng"
              className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 font-semibold text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="h-3 w-3" />
              Xóa
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          title={`Tải lên file logo PDF (.pdf, tối đa ${MAX_LOGO_PDF_MB} MB)`}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          {busy ? "Đang tải lên..." : "Tải PDF lên"}
        </button>
      )}
    </div>
  );
}
