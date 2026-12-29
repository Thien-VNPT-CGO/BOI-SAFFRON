import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Cho phép deploy build vào thư mục tạm (ví dụ .next-build) trong lúc bản cũ vẫn chạy,
  // sau đó đổi tên thành .next để giảm thời gian gián đoạn dịch vụ khi cập nhật.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
