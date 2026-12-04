# =====================================================================
# 默认 2G 轻量部署 Dockerfile（推荐）
# 策略：本地电脑先执行 `npm run build` 生成 frontend/dist，
#       服务器只构建极轻量的 Python 运行时镜像，彻底避免 2G 机器编译前端 OOM。
# =====================================================================
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app/backend

# 安装精简 Python 依赖（现代 Pillow / Cryptography 均提供预编译 wheel，无需 gcc）
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# 拷贝后端业务代码与本地预构建的前端静态产物
COPY backend/app ./app
COPY frontend/dist /app/frontend/dist

# 构建期防呆检查：确保已上传或打包 frontend/dist
RUN test -f /app/frontend/dist/index.html || (echo "ERROR: 缺少 frontend/dist/index.html，请先在本地运行 npm run build 并上传 frontend/dist！" >&2 && exit 1)

# 持久数据挂载点（运行时通过 docker-compose 挂载宿主机 ./data:/app/data）
RUN mkdir -p /app/data/uploads

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)"]

# 单进程运行（约占 50~80MB 内存），--proxy-headers 兼容本地 Caddy / Tailscale 反代
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--proxy-headers"]
