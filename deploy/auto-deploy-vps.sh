#!/usr/bin/env bash
# Tự động deploy Boi Saffron Order Hub khi nhánh vps trên GitHub có commit mới.
# Được gọi bởi systemd timer boi-saffron-autodeploy.timer (mỗi 1 phút) hoặc cron.
# Nguyên tắc: chỉ kiểm tra Git (đọc) rồi gọi deploy-vps.sh; không đụng .env / prisma/dev.db.
set -euo pipefail
export GIT_TERMINAL_PROMPT=0

APP_DIR="${APP_DIR:-/opt/boi-saffron}"
BRANCH="${BRANCH:-vps}"
REMOTE="${REMOTE:-origin}"
STATE_DIR="${STATE_DIR:-/var/lib/boi-saffron-autodeploy}"
STATE_FILE="$STATE_DIR/state"
DEPLOY_LOG="${DEPLOY_LOG:-/var/log/boi-saffron-autodeploy.log}"
DEPLOY_SCRIPT="$APP_DIR/deploy/deploy-vps.sh"

log() { echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] $*"; }

mkdir -p "$STATE_DIR" "$(dirname "$DEPLOY_LOG")"

# Chống chạy chồng chính script này.
exec 9>"$STATE_DIR/auto-deploy.lock"
if ! flock -n 9; then
  exit 0
fi

cd "$APP_DIR"

# Đọc commit mới nhất của nhánh vps trên GitHub (repo public, chỉ đọc, không cần token).
if ! REMOTE_SHA="$(timeout 30 git ls-remote "$REMOTE" "refs/heads/$BRANCH" 2>/dev/null | awk 'NR==1{print $1}')"; then
  log "Không gọi được git ls-remote tới $REMOTE — sẽ thử lại ở phút sau."
  exit 0
fi
if [ -z "${REMOTE_SHA:-}" ]; then
  log "Không đọc được commit nhánh $BRANCH từ $REMOTE — sẽ thử lại ở phút sau."
  exit 0
fi

LAST_SHA=""
LAST_STATUS=""
if [ -f "$STATE_FILE" ]; then
  # shellcheck disable=SC1090
  . "$STATE_FILE" || true
fi

if [ "$REMOTE_SHA" = "${LAST_SHA:-}" ]; then
  case "${LAST_STATUS:-}" in
    success)
      exit 0
      ;;
    failed)
      # Đã thử commit này và thất bại: không lặp lại mỗi phút (tránh build lỗi liên tục).
      # Muốn thử lại: xoá $STATE_FILE hoặc chạy tay deploy-vps.sh.
      exit 0
      ;;
    running)
      log "Lần deploy trước của ${REMOTE_SHA:0:10} bị gián đoạn — thử lại."
      ;;
    *)
      ;;
  esac
fi

log "Phát hiện commit mới trên $BRANCH: ${REMOTE_SHA:0:10} (lần trước: ${LAST_SHA:0:10} / ${LAST_STATUS:-none}) — bắt đầu deploy."
PREV_SHA="$LAST_SHA"
PREV_STATUS="$LAST_STATUS"

# Xoay vòng log nếu quá lớn (> 5 MB).
if [ -f "$DEPLOY_LOG" ] && [ "$(stat -c%s "$DEPLOY_LOG" 2>/dev/null || echo 0)" -gt 5242880 ]; then
  mv -f "$DEPLOY_LOG" "$DEPLOY_LOG.1"
fi

printf 'LAST_SHA=%s\nLAST_STATUS=%s\n' "$REMOTE_SHA" "running" > "$STATE_FILE"

# Chạy trên bản sao tạm: trong lúc deploy, `git reset --hard` sẽ thay file trong repo
# (kể cả chính script này), nên bản đang chạy phải nằm ngoài repo để không bị ảnh hưởng.
# Đặt trong STATE_DIR (không dùng /run vì /run bị mount noexec) và gọi qua /bin/bash.
TMP_DEPLOY="$(mktemp "$STATE_DIR/deploy.XXXXXX.sh")"
trap 'rm -f "$TMP_DEPLOY"' EXIT
cp "$DEPLOY_SCRIPT" "$TMP_DEPLOY"

set +e
/bin/bash "$TMP_DEPLOY" >> "$DEPLOY_LOG" 2>&1
rc=$?
set -e

if [ "$rc" -eq 0 ]; then
  printf 'LAST_SHA=%s\nLAST_STATUS=%s\n' "$REMOTE_SHA" "success" > "$STATE_FILE"
  log "Deploy thành công commit ${REMOTE_SHA:0:10}."
  exit 0
fi

if [ "$rc" -eq 99 ]; then
  # Một tiến trình deploy khác đang chạy: trả lại trạng thái cũ để phút sau thử lại.
  printf 'LAST_SHA=%s\nLAST_STATUS=%s\n' "$PREV_SHA" "$PREV_STATUS" > "$STATE_FILE"
  log "Một tiến trình deploy khác đang chạy — sẽ thử lại ở phút sau."
  exit 0
fi

printf 'LAST_SHA=%s\nLAST_STATUS=%s\n' "$REMOTE_SHA" "failed" > "$STATE_FILE"
log "Deploy commit ${REMOTE_SHA:0:10} THẤT BẠI (mã $rc). Xem log: $DEPLOY_LOG . Sẽ không tự thử lại commit này cho tới khi có commit mới hoặc xoá $STATE_FILE."
exit 1
