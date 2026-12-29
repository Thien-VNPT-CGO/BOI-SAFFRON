#!/usr/bin/env bash
# Cập nhật & build lại Boi Saffron Order Hub trên VPS (chạy bằng root).
#   bash /opt/boi-saffron/deploy/deploy-vps.sh
# Không đụng tới .env và prisma/dev.db (dữ liệu thật) vì đã nằm trong .gitignore.
# Có khóa chống 2 tiến trình deploy chạy chồng; nếu build/khởi động lỗi sẽ khôi phục bản build trước.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/boi-saffron}"
SERVICE_NAME="${SERVICE_NAME:-boi-saffron}"
BRANCH="${BRANCH:-vps}"
STATE_DIR="${STATE_DIR:-/var/lib/boi-saffron-autodeploy}"
STATE_FILE="$STATE_DIR/state"
BACKUP_DIR="${BACKUP_DIR:-/var/cache/boi-saffron/next-prev}"
DEPLOY_LOCK_FILE="${DEPLOY_LOCK_FILE:-/run/${SERVICE_NAME}-deploy.lock}"

# Khóa chống 2 tiến trình deploy chạy chồng (tự động + chạy tay).
if [ "${BOI_DEPLOY_LOCKED:-0}" != "1" ]; then
  export BOI_DEPLOY_LOCKED=1
  SELF="$(readlink -f "$0")"
  set +e
  # Gọi qua /bin/bash để chạy được cả khi script nằm trên vùng nhớ noexec.
  flock -n -E 99 "$DEPLOY_LOCK_FILE" /bin/bash "$SELF" "$@"
  rc=$?
  set -e
  if [ "$rc" -eq 99 ]; then
    echo "[deploy] Đang có tiến trình deploy $SERVICE_NAME khác chạy — bỏ qua lần này." >&2
  fi
  exit "$rc"
fi

write_state() {
  # Chỉ ghi khi hệ thống auto-deploy đã được cài (có thư mục STATE_DIR).
  if [ -d "$STATE_DIR" ]; then
    printf 'LAST_SHA=%s\nLAST_STATUS=%s\n' "$1" "$2" > "$STATE_FILE.tmp" 2>/dev/null \
      && mv -f "$STATE_FILE.tmp" "$STATE_FILE" 2>/dev/null || true
  fi
}

cd "$APP_DIR"

echo "[1/7] Kiểm tra cấu hình & dữ liệu thật..."
if [ ! -f .env ]; then
  echo "LỖI: thiếu $APP_DIR/.env (chứa DATABASE_URL, CONFIG_GATE_PASSWORD...)." >&2
  exit 1
fi
if [ ! -f prisma/dev.db ]; then
  echo "LỖI: thiếu $APP_DIR/prisma/dev.db (dữ liệu thật)." >&2
  exit 1
fi

echo "[2/7] Cập nhật mã nguồn từ nhánh $BRANCH..."
git fetch --prune origin "$BRANCH"
git checkout "$BRANCH"
git reset --hard "origin/$BRANCH"
echo "Commit: $(git log --oneline -1)"

echo "[3/7] Cài dependencies (npm ci)..."
npm ci --no-audit --no-fund

echo "[4/7] Generate Prisma Client..."
npx prisma generate

# Bổ sung cột mới (VD: logoFileName, logoFileSize, logoUploadedAt) vào SQLite thật.
# prisma db push chỉ đồng bộ schema và giữ nguyên dữ liệu hiện có; nếu gặp thay đổi
# có thể gây mất dữ liệu thì Prisma sẽ dừng và báo lỗi thay vì tự xóa.
echo "[5/7] Cập nhật cấu trúc CSDL (prisma db push)..."
npx prisma db push --skip-generate

# Sao lưu bản build hiện tại để khôi phục nếu bước sau lỗi.
rm -rf "$BACKUP_DIR"
mkdir -p "$(dirname "$BACKUP_DIR")"
HAS_BACKUP=0
if [ -d .next ] && [ -f .next/BUILD_ID ]; then
  cp -a .next "$BACKUP_DIR"
  HAS_BACKUP=1
fi

restore_previous_build() {
  if [ "$HAS_BACKUP" = "1" ]; then
    rm -rf .next
    cp -a "$BACKUP_DIR" .next
  fi
}

echo "[6/7] Build Next.js..."
systemctl stop "$SERVICE_NAME" 2>/dev/null || true
# Bước lint + kiểm tra kiểu của Next.js cần hơn 2 GB heap trên VPS 3.8 GB RAM;
# dùng 4096 MB (máy có sẵn 6 GB swap) để tránh lỗi "JavaScript heap out of memory".
if ! NODE_OPTIONS="--max-old-space-size=4096" npm run build; then
  echo "LỖI: build Next.js thất bại — khôi phục bản build trước." >&2
  restore_previous_build
  systemctl start "$SERVICE_NAME" 2>/dev/null || true
  write_state "$(git rev-parse HEAD)" "failed"
  exit 1
fi

echo "[7/7] Khởi động lại dịch vụ..."
systemctl start "$SERVICE_NAME"
sleep 3
if ! systemctl is-active --quiet "$SERVICE_NAME"; then
  echo "LỖI: dịch vụ $SERVICE_NAME không chạy sau khi build — khôi phục bản build trước." >&2
  systemctl stop "$SERVICE_NAME" 2>/dev/null || true
  restore_previous_build
  systemctl start "$SERVICE_NAME" 2>/dev/null || true
  write_state "$(git rev-parse HEAD)" "failed"
  exit 1
fi
rm -rf "$BACKUP_DIR"

write_state "$(git rev-parse HEAD)" "success"
echo "Deploy xong! Commit $(git rev-parse --short HEAD) đang chạy."
systemctl --no-pager --full status "$SERVICE_NAME" | head -12 || true
echo "Kiểm tra nhanh: curl -sI http://127.0.0.1:3100/login | head -1"
