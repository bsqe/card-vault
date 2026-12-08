# 站卡密盒 · 个人网站卡片、加密账密与计划提醒管理工具

轻量级、手机与电脑数据互通的个人三栏目私密效率中枢（**网站收藏画廊 + 独立加密账密库 + 目标计划与微信提醒**），专为 **2 核 2G 轻量 Linux 服务器**设计。

- **极致轻量**：FastAPI 单进程托管前端静态资源 + 原生 SQLite（WAL）+ 本地 WebP 图片存储 + 进程内轻量 `asyncio` 提醒巡检，**零数据库/缓存/队列中间件**，容器常驻内存约 **40~80 MB**。
- **默认安全**：单人主密码 `scrypt` 哈希登录 + `HttpOnly` 会话 Cookie + 防爆破限流；所有密码/密钥及加密附加信息均用独立 `ENCRYPTION_KEY`（Fernet）加密落库，列表绝不吐明文，仅点击显隐/复制时按需单条解密；私有封面截图受登录态保护。
- **三栏全端顺手**：桌面顶部三栏 Tab / 手机底部单手 Tab；网站收藏支持 `Ctrl+V` 贴图压缩转 WebP；独立账密库内置本地强密码生成器与一键复制（含非 HTTPS 降级兜底）；计划体系支持「**N 天后提醒**」「**任意 N 天循环**」「一键顺延」及「**站内红点 + 微信推送双层提醒**」。

---

## 一、2 核 2G Linux 服务器保姆级上线步骤

> **核心防 OOM 策略**：不在 2G 服务器上跑 Node/Vite 编译前端。先在**本地电脑**打好 `frontend/dist`（不到 300 KB），上传到服务器后只构建极轻量的 Python 运行镜像，构建快且几乎不占内存。

### 准备工作（服务器）
确保服务器已安装 Docker 与 Docker Compose 插件（验证命令：`docker -v && docker compose version`）。

---

### 第 1 步：在本地电脑打包前端并生成部署包

在你的 Windows 电脑 PowerShell 中执行（先打包前端，再打一个干净的 `deploy.tar.gz`，**自动跳过本地 `.env`、`data/`、`.venv/`、`node_modules/`**）：

```powershell
cd <你的项目目录>

# 1. 构建前端静态产物（生成 frontend/dist）
npm --prefix frontend run build

# 2. 打包待上传的精简部署文件（总大小约 140 KB）
tar -czf deploy.tar.gz `
  --exclude="__pycache__" `
  --exclude="*.pyc" `
  Dockerfile Dockerfile.full .dockerignore docker-compose.yml .env.example Caddyfile.example `
  backend/requirements.txt backend/app frontend/dist

# 3. 上传到 Linux 服务器（把 root@你的服务器IP 换成真实地址）
ssh root@你的服务器IP "mkdir -p /opt/card-vault"
scp deploy.tar.gz root@你的服务器IP:/opt/card-vault/

# 4. 清理本地临时压缩包
Remove-Item deploy.tar.gz
```

---

### 第 2 步：在 Linux 服务器解压并构建轻量镜像

SSH 登录服务器执行：

```bash
cd /opt/card-vault
tar -xzf deploy.tar.gz && rm -f deploy.tar.gz

# 仅构建轻量 Python 运行镜像（零前端编译，通常 20~40 秒完成）
docker compose build
```

---

### 第 3 步：一键生成生产环境 `.env`（服务器无需安装 Python）

直接复用刚构建好的镜像生成强随机 `ENCRYPTION_KEY` 与主密码 `scrypt` 哈希（全程不回显密码、不留命令行历史）：

```bash
cd /opt/card-vault

# 1. 输入你的生产主密码（不会显示字符）并生成 scrypt 哈希
read -rsp "请输入生产主密码: " MASTER_PW && echo ""
read -rsp "请再次输入确认: " MASTER_PW2 && echo ""
[ -n "$MASTER_PW" ] && [ "$MASTER_PW" = "$MASTER_PW2" ] || { echo "错误：密码为空或两次不一致"; exit 1; }

PW_HASH=$(printf '%s' "$MASTER_PW" | docker run --rm -i card-vault:latest python -m app.security hash-password --stdin)
unset MASTER_PW MASTER_PW2

# 2. 生成独立的账密对称加密密钥
ENC_KEY=$(docker run --rm card-vault:latest python -m app.security gen-key)

# 3. 写入生产 .env（注意 MASTER_PASSWORD_HASH 带单引号，防止 Docker Compose 误解析 $）
cat > .env <<EOF
MASTER_PASSWORD_HASH='${PW_HASH}'
ENCRYPTION_KEY='${ENC_KEY}'
COOKIE_SECURE=false
SESSION_HOURS=24
REMEMBER_DAYS=30
BIND_HOST=127.0.0.1
APP_PORT=8000
EOF

# 4. 收紧权限（仅当前用户可读）
chmod 600 .env
```

> **极其重要**：请立刻执行 `grep ENCRYPTION_KEY .env`，将 `ENCRYPTION_KEY` 单独抄录或存到你的个人离线密码备份中！**一旦丢失此密钥，即使有 `data/app.db` 备份也无法解密已存密码。**

---

### 第 4 步：选择访问方式（二选一）

#### 方案 A：Tailscale 组网私密访问（零公网端口暴露，最省心）

前提：服务器和你的手机/电脑已登录同一 Tailscale 账号。

- **子方案 A1（推荐）：`tailscale serve` 自动内网 HTTPS**
  - 无需域名、不开放任何公网防火墙端口，同时享受原生 HTTPS（支持 PWA 安装、原声剪贴板与 `Secure` Cookie）：
  ```bash
  # 1. 开启 Secure Cookie（保持 BIND_HOST=127.0.0.1）
  sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=true/' /opt/card-vault/.env

  # 2. 先完成第 5 步启动容器后，执行下方命令开启 Tailscale 私有 HTTPS 转发
  tailscale serve --bg 8000
  # 查看专属私有 HTTPS 地址（如 https://my-vps.tailxxxx.ts.net）
  tailscale serve status
  ```
- **子方案 A2（极简 HTTP 直连）：通过服务器 Tailscale IP 直接访问**
  - 若暂不开启 Tailscale MagicDNS/HTTPS，可直接绑定服务器 Tailscale IP：
  ```bash
  TS_IP=$(tailscale ip -4 | head -n 1)
  sed -i "s/^BIND_HOST=.*/BIND_HOST=${TS_IP}/" /opt/card-vault/.env
  sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=false/' /opt/card-vault/.env
  echo "启动后可通过 http://${TS_IP}:8000 访问"
  ```
  > 本项目前端已内置非 HTTPS 环境剪贴板降级方案，在 `http://100.x.y.z:8000` 下也可一键复制账密。

---

#### 方案 B：自有域名 + Caddy 自动 HTTPS（随时随地直接访问）

1. 在域名 DNS 后台新增一条 `A` 记录（如 `vault.yourdomain.com` → 服务器公网 IP）。
2. 在云服务器安全组 / 防火墙**只放行 `80` 和 `443` 端口**，**不要放行 `8000` 端口**。
3. 在服务器安装 Caddy（Debian/Ubuntu 示例：`sudo apt update && sudo apt install -y caddy`）。
4. 参考项目内 `Caddyfile.example`，编辑 `/etc/caddy/Caddyfile`：
   ```caddyfile
   vault.yourdomain.com {
       encode zstd gzip
       reverse_proxy 127.0.0.1:8000
   }
   ```
5. 重载 Caddy 并开启 `.env` 中的 `COOKIE_SECURE=true`（保持 `BIND_HOST=127.0.0.1`）：
   ```bash
   sudo systemctl enable --now caddy
   sudo systemctl reload caddy
   sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=true/' /opt/card-vault/.env
   ```

---

### 第 5 步：启动容器与验收

```bash
cd /opt/card-vault

# 后台启动单进程服务（自动挂载 ./data:/app/data 并限制内存上限 512M）
docker compose up -d

# 1. 检查运行与健康状态（约 10 秒后应显示 healthy）
docker compose ps

# 2. 本地接口存活探测
curl -fsS http://127.0.0.1:8000/api/health && echo ""

# 3. 查看真实内存占用（正常仅约 50~80 MiB）
docker stats --no-stream card-vault
```

打开浏览器访问你在第 4 步配置的地址，输入主密码解锁即可使用！

### 手机添加到主屏幕（PWA）
- **iPhone（Safari）**：打开站点 → 点击底部「分享」图标 → 选择「添加到主屏幕」。
- **Android（Chrome / Edge）**：打开站点 → 点击右上角菜单 → 选择「安装应用」或「添加到主屏幕」。

---

## 二、日常运维、备份与升级

### 1. 备份 `data/` 数据目录

所有持久化数据全部集中在 `/opt/card-vault/data/`（包含 `app.db` 数据库与 `uploads/` WebP 封面图）。

**推荐一键安全备份脚本**（先用 SQLite 在线热备份 API 拍一份一致性快照，再连同图片一起打成压缩包，**不停服务、不损坏 WAL 日志**）：

```bash
cd /opt/card-vault
BACKUP_DIR="/opt/card-vault-backups"
STAMP=$(date +%Y%m%d_%H%M%S)
mkdir -p "${BACKUP_DIR}/tmp_${STAMP}"

# 1. 在容器内调用 SQLite 在线安全备份（保证 WAL 事务完整落盘）
docker exec card-vault python -c "
import sqlite3
src = sqlite3.connect('/app/data/app.db')
dst = sqlite3.connect('/app/data/app_backup.db')
src.backup(dst)
dst.close()
src.close()
"
mv data/app_backup.db "${BACKUP_DIR}/tmp_${STAMP}/app.db"

# 2. 复制封面图目录并打包归档
cp -a data/uploads "${BACKUP_DIR}/tmp_${STAMP}/uploads"
tar -czf "${BACKUP_DIR}/card-vault-data-${STAMP}.tar.gz" -C "${BACKUP_DIR}/tmp_${STAMP}" .
rm -rf "${BACKUP_DIR}/tmp_${STAMP}"

echo "备份完成：${BACKUP_DIR}/card-vault-data-${STAMP}.tar.gz"
```

> **恢复提醒**：迁移到新服务器时，只需把备份包解压到 `/opt/card-vault/data/`，并配置**原来的 `ENCRYPTION_KEY`** 到 `.env`，执行 `docker compose up -d` 即可完整还原所有卡片、封面与加密账密。

### 2. 日常代码更新升级

1. 在本地电脑重复「第 1 步」重新打包并上传 `deploy.tar.gz` 到 `/opt/card-vault/`；
2. 在服务器执行（不会动 `.env` 与 `data/` 目录）：
   ```bash
   cd /opt/card-vault
   tar -xzf deploy.tar.gz && rm -f deploy.tar.gz
   docker compose up -d --build
   ```

### 3. 修改主密码

> **注意**：只替换 `MASTER_PASSWORD_HASH`，**绝对不要修改 `ENCRYPTION_KEY`**！下面直接用容器内 Python 写入，避免 Bash 误转义哈希中的 `$`：

```bash
sudo docker run --rm -it -v /opt/card-vault/.env:/tmp/.env card-vault:latest python -c '
import getpass
from pathlib import Path
from app.security import hash_password

p1 = getpass.getpass("请输入新主密码: ")
p2 = getpass.getpass("请再次输入确认: ")
if not p1 or p1 != p2:
    raise SystemExit("错误：密码为空或两次不一致")
h = hash_password(p1)
f = Path("/tmp/.env")
lines = [l for l in f.read_text("utf-8").splitlines() if not l.startswith("MASTER_PASSWORD_HASH=")]
lines.insert(0, "MASTER_PASSWORD_HASH=\x27" + h + "\x27")
f.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("OK: 密码已更新，哈希长度 =", len(h))
'

# 重启容器生效（如使用了 docker-compose.tls.yml 请一并带上 -f docker-compose.tls.yml）
cd /opt/card-vault && sudo docker compose up -d --force-recreate
```

### 4. 配置「计划体系」微信主动提醒推送（选配）

不配置时默认仅开启**站内红点角标与到期顶部横幅**；若希望关闭浏览器后手机微信也能准时收到提醒，在服务器 `/opt/card-vault/.env` 末尾追加以下**任选一种**配置并重启容器，随后在「计划体系」页面点击「发送微信测试提醒」即可验证：

- **方式 A：PushPlus 推送加（个人微信直接收公众号提醒，推荐）**
  ```env
  NOTIFY_PROVIDER=pushplus
  NOTIFY_TOKEN='你的PushPlus_Token'
  ```
- **方式 B：Server酱（兼容 Turbo `SCT...` 与 Server酱3 `sctp...`）**
  ```env
  NOTIFY_PROVIDER=serverchan
  NOTIFY_TOKEN='你的SendKey'
  ```
- **方式 C：企业微信群机器人 Webhook**
  ```env
  NOTIFY_PROVIDER=wecom
  NOTIFY_WEBHOOK_URL='https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=你的key'
  ```

### 5. 可选：无备案域名时的高端口自签 TLS 直连（纯 TCP）

如果国内服务器没有已备案域名且不便使用 VPN/组网，可在服务器为公网 IP 生成自签 TLS 证书并用 `docker-compose.tls.yml` 覆盖 `uvicorn` 启动参数（绑定高位 TCP 端口如 `18443`、开启 `COOKIE_SECURE=true`），电脑和手机浏览器直接通过 `https://<服务器IP>:18443` 加密访问。

### 6. 可选：在充裕内存环境或 CI 中直接全量构建

如果后续改用 ≥ 4G 内存机器或 GitHub Actions 自动构建，可直接使用内置多阶段构建的 `Dockerfile.full`（已限制 Node 堆内存为 `768MB`）：

```bash
docker build -f Dockerfile.full -t card-vault:latest .
```

---

## 三、本地开发与调试

```powershell
# 1. 初始化根目录 .env（首次运行，将 123456 替换为你的本地测试密码）
cd backend
.\.venv\Scripts\python.exe -c "from pathlib import Path; from app.security import generate_encryption_key; Path('../.env').write_text(f'MASTER_PASSWORD=123456\nENCRYPTION_KEY={generate_encryption_key()}\nCOOKIE_SECURE=false\n', encoding='utf-8')"

# 2. 启动单进程后端（若前端已 build，则直接访问 http://127.0.0.1:8000）
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000

# 3. 若需热更新调试前端，另开终端在项目根目录运行（自动代理 /api 到 8000 端口）
cd frontend
npm run dev
```
