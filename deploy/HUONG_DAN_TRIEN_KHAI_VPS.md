# Triển khai Boi Saffron Order Hub lên VPS (nhánh `vps`)

## 1. Thông tin triển khai hiện tại

| Hạng mục | Giá trị |
|---|---|
| Tên miền | `https://boi-saffron.duckdns.org` (DuckDNS → `103.167.89.125`) |
| VPS | Ubuntu 24.04, 2 vCPU / 3.8 GB RAM, SSH `ubm-vps` (root, khóa `~/.ssh/umbomilk_vps`) |
| Thư mục app | `/opt/boi-saffron` (git clone nhánh `vps`) |
| Cổng nội bộ | `127.0.0.1:3100` (Next.js `next start`, không mở ra ngoài) |
| Dịch vụ | systemd `boi-saffron.service` |
| Tự động deploy | systemd timer `boi-saffron-autodeploy.timer` (mỗi phút kiểm tra nhánh `vps`; có commit mới thì chạy `deploy/deploy-vps.sh`) |
| Reverse proxy | nginx site `/etc/nginx/sites-available/boi-saffron` + HTTPS Let's Encrypt (certbot) |
| Dữ liệu thật | `/opt/boi-saffron/prisma/dev.db` + `/opt/boi-saffron/.env` (copy qua SSH, **không** nằm trên GitHub) |

## 2. Cấu trúc file trong `deploy/`

| File | Mục đích |
|---|---|
| `deploy-vps.sh` | Cập nhật code từ nhánh `vps`, `npm ci`, `prisma generate`, `next build`, khởi động lại service. Không đụng `.env` và `prisma/dev.db`. Có khóa chống chạy chồng và tự khôi phục bản build cũ nếu build/khởi động lỗi. |
| `auto-deploy-vps.sh` | Kiểm tra `origin/vps` mỗi phút, có commit mới thì gọi `deploy-vps.sh`; ghi trạng thái vào `/var/lib/boi-saffron-autodeploy/state`, log build vào `/var/log/boi-saffron-autodeploy.log`. |
| `boi-saffron-autodeploy.service` + `.timer` | Unit systemd oneshot chạy `auto-deploy-vps.sh` mỗi phút (`OnCalendar=*:*:00`). |
| `boi-saffron.service` | Unit systemd chạy `next start` tại `127.0.0.1:3100`. |
| `nginx-boi-saffron.conf` | Cấu hình nginx reverse proxy cho `boi-saffron.duckdns.org` (certbot tự thêm HTTPS + chuyển hướng). |
| `env.example` | Mẫu `.env` (chỉ tên biến, không có khóa thật). |

## 3. Các bước cài đặt ban đầu (đã thực hiện trên VPS)

```bash
# 1) Lấy mã nguồn nhánh vps
git clone -b vps https://github.com/Thien-VNPT-CGO/BOI-SAFFRON.git /opt/boi-saffron

# 2) Copy dữ liệu thật từ máy local lên VPS (chạy trên máy local)
#    - .env: DATABASE_URL, CONFIG_GATE_PASSWORD, EMAIL_WEBHOOK_SECRET...
#    - prisma/dev.db: đơn hàng, tài khoản, cấu hình Google Sheets / Haravan / Website
scp .env ubm-vps:/opt/boi-saffron/.env
scp prisma/dev.db ubm-vps:/opt/boi-saffron/prisma/dev.db
ssh ubm-vps "chmod 600 /opt/boi-saffron/.env /opt/boi-saffron/prisma/dev.db"

# 3) Cài đặt & build trên VPS
cd /opt/boi-saffron
npm ci --no-audit --no-fund
npx prisma generate
NODE_OPTIONS="--max-old-space-size=4096" npm run build

# 4) systemd service
cp deploy/boi-saffron.service /etc/systemd/system/boi-saffron.service
systemctl daemon-reload
systemctl enable --now boi-saffron

# 5) nginx + HTTPS
cp deploy/nginx-boi-saffron.conf /etc/nginx/sites-available/boi-saffron
ln -sf /etc/nginx/sites-available/boi-saffron /etc/nginx/sites-enabled/boi-saffron
nginx -t && systemctl reload nginx
certbot --nginx -d boi-saffron.duckdns.org --redirect --non-interactive --agree-tos --keep-until-expiring
```

> Lưu ý: VPS còn chạy các site khác (`umbomilk-nhansu-diemdanh.duckdns.org`, `operations-center-umbomilk-boiboi.duckdns.org`, `zalo-hub-247.duckdns.org`). Site `boi-saffron` dùng `server_name` riêng, không sửa cấu hình các site khác.

## 4. Cập nhật phiên bản mới

### 4.1. Tự động deploy khi push nhánh `vps` (đã bật)

- Timer systemd `boi-saffron-autodeploy.timer` chạy mỗi phút, gọi `deploy/auto-deploy-vps.sh` (qua service `boi-saffron-autodeploy.service`).
- Mỗi lần chạy, script chỉ gọi `git ls-remote origin refs/heads/vps` (đọc, repo public, không cần token) để lấy commit mới nhất rồi so với trạng thái trong `/var/lib/boi-saffron-autodeploy/state`:
  - Trùng commit đã deploy thành công → không làm gì.
  - Có commit mới → gọi `deploy/deploy-vps.sh`: fetch + `reset --hard origin/vps` (không đụng `.env`, `prisma/dev.db`), `npm ci`, `prisma generate`, `next build`, khởi động lại `boi-saffron`.
- Trước khi build, bản `.next` hiện tại được sao lưu ra `/var/cache/boi-saffron/next-prev`; nếu build/khởi động lỗi, script tự khôi phục bản cũ và bật lại service.
- Có khóa `flock`: timer không chạy chồng; nếu đang chạy tay `deploy-vps.sh` thì auto-deploy tự bỏ qua lượt đó và thử lại phút sau.
- Nếu deploy lỗi, trạng thái ghi `failed` cho commit đó và **không tự thử lại mãi** (tránh lặp build lỗi mỗi phút) cho tới khi có commit mới hơn hoặc xoá file state.

Cài đặt (đã thực hiện trên VPS):

```bash
cp /opt/boi-saffron/deploy/boi-saffron-autodeploy.service /opt/boi-saffron/deploy/boi-saffron-autodeploy.timer /etc/systemd/system/
chmod +x /opt/boi-saffron/deploy/auto-deploy-vps.sh /opt/boi-saffron/deploy/deploy-vps.sh
systemctl daemon-reload
systemctl enable --now boi-saffron-autodeploy.timer
```

Quy trình từ máy local chỉ còn 1 bước:

```bash
git checkout vps && git merge main && git push origin vps
# Trong vòng ~1 phút VPS tự build và chạy bản mới (site tạm nghỉ ~2-4 phút trong lúc build).
```

Kiểm tra trên VPS:

```bash
systemctl list-timers --all | grep boi-saffron-autodeploy      # lịch chạy timer
journalctl -u boi-saffron-autodeploy.service -n 40 --no-pager  # log các lần kiểm tra/deploy
tail -n 80 /var/log/boi-saffron-autodeploy.log                 # chi tiết build lần gần nhất
cat /var/lib/boi-saffron-autodeploy/state                      # LAST_SHA / LAST_STATUS
```

Xử lý khi cần:

```bash
# Deploy lỗi -> xem log, sửa code rồi push commit mới; hoặc thử lại chính commit đó:
rm -f /var/lib/boi-saffron-autodeploy/state        # timer sẽ thử lại ở phút kế tiếp
bash /opt/boi-saffron/deploy/deploy-vps.sh         # hoặc chạy tay ngay

# Tạm tắt / bật lại tự động deploy:
systemctl disable --now boi-saffron-autodeploy.timer
systemctl enable --now boi-saffron-autodeploy.timer
```

### 4.2. Deploy thủ công

```bash
# Trên VPS
bash /opt/boi-saffron/deploy/deploy-vps.sh
```

Cả hai cách đều dùng chung `deploy-vps.sh`: dừng service, build lại và khởi động lại; `.env` + `prisma/dev.db` được giữ nguyên.

## 5. Vận hành & kiểm tra

```bash
systemctl status boi-saffron            # trạng thái service
journalctl -u boi-saffron -f            # log realtime (đăng nhập, webhook, đồng bộ website...)
journalctl -u boi-saffron -n 200 --no-pager
curl -sI http://127.0.0.1:3100/login | head -1
curl -sI https://boi-saffron.duckdns.org/login | head -1
systemctl list-timers --all | grep boi-saffron           # lịch tự động deploy
tail -n 30 /var/log/boi-saffron-autodeploy.log           # log lần tự động deploy gần nhất
```

## 6. Sao lưu & khôi phục CSDL SQLite

```bash
# Sao lưu an toàn (không cần dừng app)
mkdir -p /root/backups/boi-saffron
sqlite3 /opt/boi-saffron/prisma/dev.db ".backup '/root/backups/boi-saffron/dev-$(date +%F-%H%M).db'"

# Khôi phục
systemctl stop boi-saffron
cp /root/backups/boi-saffron/dev-YYYY-MM-DD-HHMM.db /opt/boi-saffron/prisma/dev.db
chmod 600 /opt/boi-saffron/prisma/dev.db
systemctl start boi-saffron
```

Nên đặt cron sao lưu hằng ngày, ví dụ `0 2 * * * sqlite3 /opt/boi-saffron/prisma/dev.db ".backup '/root/backups/boi-saffron/dev-$(date +\%F-\%H\%M).db'"`.

## 7. Cấu hình sau khi lên online

- **Mật khẩu bảo vệ cấu hình**: sửa `CONFIG_GATE_PASSWORD` trong `/opt/boi-saffron/.env` → `systemctl restart boi-saffron`. Nên đổi khỏi mặc định khi chạy thật.
- **Tài khoản đăng nhập app**: giữ nguyên tài khoản `admin` đã có trong `dev.db` (nếu quên: `cd /opt/boi-saffron && npm run auth:reset-admin`).
- **Google Sheets / Haravan / Website**: cấu hình nằm trong `dev.db` đã copy, không cần nhập lại; vẫn có thể vào các nút tương ứng trên header để kiểm tra.
- **Liên kết Website boisaffron.vn**: app đọc đơn qua trang quản trị `https://boisaffron.vn/@admin/?mod=order...`, nên tài khoản quản trị website phải được cấp quyền **Đơn hàng → Danh sách đơn hàng** (vào `/@admin` → **Admin → Groups** → nhóm `Admin`, ID #5 → **Phân quyền**, tích **Danh sách đơn hàng**; nên tích thêm **Trạng thái đơn hàng**, **Phương thức thanh toán**, **Phương thức vận chuyển**). Tại thời điểm triển khai (28/12/2026), nhóm `Admin` đang bật module **Đơn hàng** nhưng chưa tích ô **Danh sách đơn hàng**, nên mọi truy cập `?mod=order...` bị chuyển về trang tổng quan và app báo *"Tài khoản quản trị website không có quyền truy cập mục Quản lý đơn hàng"*, không đồng bộ được đơn website. Sau khi tích quyền, bấm **Kiểm tra kết nối** trong **Liên kết Website** (xem thêm `HUONG_DAN_LIEN_KET_WEBSITE.md` mục 7).
- **Haravan webhook**: trỏ URL mới `https://boi-saffron.duckdns.org/api/webhooks/haravan` (nếu đang dùng URL khác/tunnel cũ).
- **Chỉ chạy 1 bản live**: không bật đồng thời poller website trên máy local trỏ cùng dữ liệu để tránh 2 nơi cùng đẩy Google Sheets.
- **DuckDNS**: IP VPS là `103.167.89.125`. Nếu IP đổi, cập nhật DuckDNS và trỏ lại bản ghi A.
- **Chứng chỉ HTTPS**: certbot tự gia hạn qua systemd timer (`systemctl list-timers | grep certbot`), kiểm tra bằng `certbot certificates`.
- **Tường lửa**: UFW đang mở 22/80/443; cổng 3100 chỉ nghe nội bộ `127.0.0.1`.

## 8. Xử lý sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| 502 Bad Gateway | `systemctl status boi-saffron`, `journalctl -u boi-saffron -n 100`; kiểm tra `ss -tlnp | grep 3100`. |
| Trang lỗi 500 | Xem log `journalctl`; kiểm tra quyền/định dạng `prisma/dev.db`, `.env`; thử `cd /opt/boi-saffron && npx prisma generate`. |
| Đồng bộ website không chạy | Kiểm tra log service, mở **Liên kết Website** trên web để xem trạng thái/lịch sử đồng bộ; đảm bảo service chạy bằng `next start` (instrumentation timer hoạt động ở Node runtime). |
| Hết RAM khi build (`JavaScript heap out of memory`) | VPS có 3,8 GB RAM + 6 GB swap; script đặt `NODE_OPTIONS="--max-old-space-size=4096"` để bước lint/type-check đủ bộ nhớ. Không hạ về 2048 vì sẽ OOM ở bước "Linting and checking validity of types". |
| Push nhánh `vps` nhưng VPS chưa tự cập nhật | Đợi ~1 phút rồi kiểm tra `systemctl list-timers --all \| grep boi-saffron-autodeploy`, `cat /var/lib/boi-saffron-autodeploy/state`, `journalctl -u boi-saffron-autodeploy.service -n 40 --no-pager`. Nếu state là `failed` cho commit hiện tại: xem `/var/log/boi-saffron-autodeploy.log`, sửa lỗi rồi push commit mới hoặc `rm -f /var/lib/boi-saffron-autodeploy/state` để thử lại. |
| Chứng chỉ hết hạn | `certbot renew --dry-run` rồi `certbot renew`. |
