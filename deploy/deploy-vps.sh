#!/usr/bin/env bash
# Cập nhật & build lại Boi Saffron Order Hub trên VPS (chạy bằng root).
#   bash /opt/boi-saffron/deploy/deploy-vps.sh
# Không đụng tới .env và prisma/dev.db (dữ liệu thật) vì đã nằm trong .gitignore.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/boi-saffron}"
SERVICE_NAME="${SERVICE_NAME:-boi-saffron}"
BRANCH="${BRANCH:-vps}"

cd "$APP_DIR"

echo "[1/6] Kiểm tra cấu hình & dữ liệu thật..."
if [ ! -f .env ]; then
  echo "LỖI: thiếu $APP_DIR/.env (chứa DATABASE_URL, CONFIG_GATE_PASSWORD...)." >&2
  exit 1
fi
if [ ! -f prisma/dev.db ]; then
  echo "LỖI: thiếu $APP_DIR/prisma/dev.db (dữ liệu thật)." >&2
  exit 1
fi

echo "[2/6] Cập nhật mã nguồn từ nhánh $BRANCH..."
git fetch --prune origin "$BRANCH"
git checkout "$BRANCH"
git reset --hard "origin/$BRANCH"

echo "[3/6] Cài dependencies (npm ci)..."
npm ci --no-audit --no-fund

echo "[4/6] Generate Prisma Client..."
npx prisma generate

echo "[5/6] Build Next.js..."
systemctl stop "$SERVICE_NAME" 2>/dev/null || true
# Bước lint + kiểm tra kiểu của Next.js cần hơn 2 GB heap trên VPS 3.8 GB RAM;
# dùng 4096 MB (máy có sẵn 6 GB swap) để tránh lỗi "JavaScript heap out of memory".
NODE_OPTIONS="--max-old-space-size=4096" npm run build

echo "[6/6] Khởi động lại dịch vụ..."
systemctl start "$SERVICE_NAME"
sleep 3
systemctl --no-pager --full status "$SERVICE_NAME" | head -15 || true

echo "Xong! Kiểm tra nhanh: curl -sI http://127.0.0.1:3100/login | head -1"
