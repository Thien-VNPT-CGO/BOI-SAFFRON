/**
 * Next.js instrumentation: khởi động bộ hẹn giờ đồng bộ website boisaffron.vn
 * và tự kiểm tra Google Sheet khi server chạy (chỉ trên Node.js runtime, không chạy ở Edge).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startWebsiteAutoSyncTimer } = await import("@/lib/website-orders");
    startWebsiteAutoSyncTimer();
    const { startHaravanAutoSyncTimer } = await import("@/lib/haravan-auto-sync");
    startHaravanAutoSyncTimer();
    const { startGoogleSheetGuardTimer } = await import("@/lib/google-sheets");
    startGoogleSheetGuardTimer();
  }
}
