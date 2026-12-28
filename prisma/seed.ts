import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function addDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  d.setHours(9, 0, 0, 0);
  return d;
}

async function main() {
  const today = new Date();
  today.setHours(9, 0, 0, 0);

  const sampleOrders = [
    // === KHÁCH LẺ (RETAIL) ===
    {
      orderCode: "WEB-2612-001",
      customerType: "RETAIL",
      source: "WEBSITE",
      salesRep: "Web boisaffron.vn",
      deliveryDate: today,
      deliveryNote: "Giao giờ hành chính trước 16h",
      paymentStatus: "PAID_FULL",
      orderStatus: "SHIPPING",
      totalAmount: 1850000,
      depositAmount: 1850000,
      remainingAmount: 0,
      customerName: "Nguyễn Minh Anh",
      phone: "0903123456",
      address: "124 Nguyễn Huệ, Quận 1, TP.HCM",
      itemsSummary: "2x Hộp Quà Tết Saffron Thượng Hạng, 1x Mật Ong Saffron 250ml",
      notes: "Khách đã CK qua QR trên website",
      sheetName: "Khach_Le",
      syncStatus: "SYNCED",
      lastSyncedAt: new Date(),
    },
    {
      orderCode: "FB-2612-002",
      customerType: "RETAIL",
      source: "FACEBOOK",
      salesRep: "Trang Sale",
      deliveryDate: today,
      deliveryNote: "Gọi trước 30 phút",
      paymentStatus: "COD",
      orderStatus: "PACKING",
      totalAmount: 1200000,
      depositAmount: 0,
      remainingAmount: 1200000,
      customerName: "Trần Quốc Bảo",
      phone: "0918234567",
      address: "45 Lê Lợi, Quận Hải Châu, Đà Nẵng",
      itemsSummary: "1x Set Quà Xuân An Khang + Túi giấy đỏ",
      notes: "Chốt theo mẫu Facebook gửi nhóm Bill order",
      sheetName: "Khach_Le",
      syncStatus: "SYNCED",
      lastSyncedAt: new Date(),
    },
    {
      orderCode: "HRV-10482",
      customerType: "RETAIL",
      source: "HARAVAN_SALE",
      salesRep: "Lan Sale",
      deliveryDate: addDays(today, 1),
      deliveryNote: "Giao buổi sáng",
      paymentStatus: "DEPOSITED",
      orderStatus: "CONFIRMED",
      totalAmount: 3600000,
      depositAmount: 1500000,
      remainingAmount: 2100000,
      customerName: "Lê Thị Thu Hà",
      phone: "0988765432",
      address: "Chung cư Vinhomes Central Park, Bình Thạnh, TP.HCM",
      itemsSummary: "3x Hộp Quà Tết Hoàng Gia Saffron 1g",
      notes: "Sale tạo trực tiếp trên Haravan, cọc 1.5tr",
      sheetName: "Khach_Le",
      syncStatus: "SYNCED",
      lastSyncedAt: new Date(),
    },
    {
      orderCode: "FB-2612-004",
      customerType: "RETAIL",
      source: "FACEBOOK",
      salesRep: "Huy Sale",
      deliveryDate: addDays(today, -1),
      deliveryNote: "Khách hẹn lại hôm nay",
      paymentStatus: "UNPAID",
      orderStatus: "NEW",
      totalAmount: 950000,
      depositAmount: 0,
      remainingAmount: 950000,
      customerName: "Phạm Văn Đức",
      phone: "0977112233",
      address: "88 Cầu Giấy, Hà Nội",
      itemsSummary: "1x Saffron Bahraman 2g + Thiệp chúc Tết",
      notes: "Cần xác nhận lại giờ giao (quá hạn 1 ngày)",
      sheetName: "Khach_Le",
      syncStatus: "PENDING",
    },
    {
      orderCode: "WEB-2612-005",
      customerType: "RETAIL",
      source: "WEBSITE",
      salesRep: "Web boisaffron.vn",
      deliveryDate: addDays(today, -2),
      deliveryNote: "Đã giao thành công",
      paymentStatus: "PAID_FULL",
      orderStatus: "DELIVERED",
      totalAmount: 2450000,
      depositAmount: 2450000,
      remainingAmount: 0,
      customerName: "Võ Hoàng Yến",
      phone: "0932445566",
      address: "210 Phan Xích Long, Phú Nhuận, TP.HCM",
      itemsSummary: "2x Set Quà Phú Quý Saffron + Trà Hoa Cúc",
      notes: "Khách đánh giá 5 sao",
      sheetName: "Khach_Le",
      syncStatus: "SYNCED",
      lastSyncedAt: new Date(),
    },

    // === DOANH NGHIỆP (CORPORATE) ===
    {
      orderCode: "B2B-2026-001",
      customerType: "CORPORATE",
      source: "ZALO_B2B",
      salesRep: "Quỳnh B2B",
      deliveryDate: addDays(today, 2),
      deliveryNote: "Giao tại sảnh lễ tân tòa nhà Bitexco - 2 chuyến xe tải nhỏ",
      paymentStatus: "DEPOSITED",
      orderStatus: "PACKING",
      totalAmount: 85000000,
      depositAmount: 42500000,
      remainingAmount: 42500000,
      customerName: "Chị Phương (Phòng HCNS)",
      phone: "0909888999",
      address: "Tầng 18, Tòa nhà Bitexco, Quận 1, TP.HCM",
      itemsSummary: "50x Set Quà Tết Doanh Nghiệp Cao Cấp (In logo công ty + Thiệp riêng)",
      notes: "Đã duyệt mẫu hộp in logo ngày 25/12",
      companyName: "Công ty TNHH Công Nghệ Ánh Dương",
      taxCode: "0312456789",
      contractNumber: "HĐKT-2026/01-BSF",
      contractUrl: "https://drive.google.com/example-contract-001",
      vatIssued: false,
      paymentDueDate: addDays(today, 5),
      sheetName: "Doanh_Nghiep",
      syncStatus: "SYNCED",
      lastSyncedAt: new Date(),
    },
    {
      orderCode: "B2B-2026-002",
      customerType: "CORPORATE",
      source: "ZALO_B2B",
      salesRep: "Quỳnh B2B",
      deliveryDate: today,
      deliveryNote: "Giao trước 14h để công ty phát quà tiệc tất niên",
      paymentStatus: "PAID_FULL",
      orderStatus: "SHIPPING",
      totalAmount: 48000000,
      depositAmount: 48000000,
      remainingAmount: 0,
      customerName: "Anh Nam (Giám đốc vận hành)",
      phone: "0912333444",
      address: "KCN VSIP 1, Thuận An, Bình Dương",
      itemsSummary: "30x Hộp Quà Saffron Hoàng Gia + 30x Mật Ong Rừng",
      notes: "Đã thanh toán 100% và xuất hóa đơn VAT",
      companyName: "Công ty Cổ Phần Logistics Miền Nam",
      taxCode: "3700987654",
      contractNumber: "HĐKT-2026/02-BSF",
      contractUrl: "https://drive.google.com/example-contract-002",
      vatIssued: true,
      paymentDueDate: today,
      sheetName: "Doanh_Nghiep",
      syncStatus: "SYNCED",
      lastSyncedAt: new Date(),
    },
    {
      orderCode: "HRV-10490",
      customerType: "CORPORATE",
      source: "HARAVAN_SALE",
      salesRep: "Lan Sale",
      deliveryDate: addDays(today, 4),
      deliveryNote: "Giao 2 điểm: VP Quận 3 và Chi nhánh Thủ Đức",
      paymentStatus: "DEBT",
      orderStatus: "CONFIRMED",
      totalAmount: 24000000,
      depositAmount: 10000000,
      remainingAmount: 14000000,
      customerName: "Chị Thảo (Kế toán trưởng)",
      phone: "0945666777",
      address: "156 Nam Kỳ Khởi Nghĩa, Quận 3, TP.HCM",
      itemsSummary: "20x Set Quà Tết Thịnh Vượng Saffron",
      notes: "Đơn Sale tạo trên Haravan có tag B2B, công nợ 7 ngày sau giao",
      companyName: "Công ty TNHH Kiến Trúc Việt Mỹ",
      taxCode: "0315678901",
      contractNumber: "HĐKT-2026/03-BSF",
      vatIssued: false,
      paymentDueDate: addDays(today, 11),
      sheetName: "Doanh_Nghiep",
      syncStatus: "PENDING",
    },
  ];

  for (const data of sampleOrders) {
    await prisma.order.upsert({
      where: { orderCode: data.orderCode },
      update: {},
      create: {
        ...data,
        logs: {
          create: {
            action: "CREATED",
            detail: `Khởi tạo đơn hàng từ nguồn ${data.source}`,
            actor: data.salesRep || "Hệ thống",
          },
        },
      },
    });
  }

  await prisma.appSetting.upsert({
    where: { key: "B2B_THRESHOLD_VND" },
    update: {},
    create: { key: "B2B_THRESHOLD_VND", value: "10000000" },
  });

  await prisma.appSetting.upsert({
    where: { key: "RETAIL_SHEET_NAME" },
    update: {},
    create: { key: "RETAIL_SHEET_NAME", value: "Khach_Le" },
  });

  await prisma.appSetting.upsert({
    where: { key: "CORPORATE_SHEET_NAME" },
    update: {},
    create: { key: "CORPORATE_SHEET_NAME", value: "Doanh_Nghiep" },
  });

  console.log(`Đã seed thành công ${sampleOrders.length} đơn hàng mẫu (Khách lẻ & Doanh nghiệp).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
