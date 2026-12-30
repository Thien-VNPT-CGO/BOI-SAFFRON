import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isAdminUser } from "@/lib/auth";
import OrdersDashboard, { SerializedOrder } from "@/components/OrdersDashboard";
import { CustomerType, OrderSource, OrderStatus, PaymentStatus } from "@/lib/constants";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  // Bắt buộc đăng nhập: chưa có phiên hợp lệ → chuyển về trang /login
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Nhân viên chỉ nhận danh sách đơn do chính mình tạo; ADMIN nhận toàn bộ đơn hàng.
  const rows = await prisma.order.findMany({
    where: isAdminUser(user) ? undefined : { createdById: user.id },
    // Đơn mới nhất lên đầu, đơn cũ dần về sau (ưu tiên thời điểm tạo đơn;
    // cùng thời điểm thì xếp theo ngày giao gần nhất rồi mã đơn giảm dần).
    orderBy: [{ createdAt: "desc" }, { deliveryDate: "desc" }, { orderCode: "desc" }],
  });

  const initialOrders: SerializedOrder[] = rows.map((o) => ({
    id: o.id,
    orderCode: o.orderCode,
    customerType: o.customerType as CustomerType,
    source: o.source as OrderSource,
    salesRep: o.salesRep,
    createdById: o.createdById,
    createdByUsername: o.createdByUsername,
    createdByName: o.createdByName,
    deliveryDate: o.deliveryDate ? o.deliveryDate.toISOString() : null,
    deliveryNote: o.deliveryNote,
    paymentDueDate: o.paymentDueDate ? o.paymentDueDate.toISOString() : null,
    paymentStatus: o.paymentStatus as PaymentStatus,
    orderStatus: o.orderStatus as OrderStatus,
    totalAmount: o.totalAmount,
    depositAmount: o.depositAmount,
    remainingAmount: o.remainingAmount,
    customerName: o.customerName,
    phone: o.phone,
    address: o.address,
    customerEmail: o.customerEmail,
    itemsSummary: o.itemsSummary,
    itemsJson: o.itemsJson,
    notes: o.notes,
    companyName: o.companyName,
    taxCode: o.taxCode,
    contractNumber: o.contractNumber,
    contractUrl: o.contractUrl,
    logoFileName: o.logoFileName,
    logoFileSize: o.logoFileSize,
    logoUploadedAt: o.logoUploadedAt ? o.logoUploadedAt.toISOString() : null,
    vatIssued: o.vatIssued,
    invoiceNumber: o.invoiceNumber,
    invoiceIssuedAt: o.invoiceIssuedAt ? o.invoiceIssuedAt.toISOString() : null,
    invoiceBuyerType: o.invoiceBuyerType,
    invoiceBuyerName: o.invoiceBuyerName,
    invoiceTaxCode: o.invoiceTaxCode,
    invoicePhone: o.invoicePhone,
    invoiceAddress: o.invoiceAddress,
    invoiceEmail: o.invoiceEmail,
    invoiceContractNumber: o.invoiceContractNumber,
    invoiceInfo: o.invoiceInfo,
    sheetName: o.sheetName,
    syncStatus: o.syncStatus,
    createdAt: o.createdAt.toISOString(),
    checkedAt: o.checkedAt ? o.checkedAt.toISOString() : null,
    checkedById: o.checkedById,
    checkedByName: o.checkedByName,
    isFake: o.isFake,
    fakeMarkedAt: o.fakeMarkedAt ? o.fakeMarkedAt.toISOString() : null,
    fakeMarkedById: o.fakeMarkedById,
    fakeMarkedByName: o.fakeMarkedByName,
  }));

  return <OrdersDashboard initialOrders={initialOrders} initialUser={user} />;
}
