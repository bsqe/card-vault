# 项目进度记录（PROGRESS.md）

> 项目定位：面向个人使用的轻量级“网站卡片收藏 + 预览图 + 加密账密管理”自适应 Web 工具（目标宿主机：2 核 2G Linux 服务器，单进程运行，零重型中间件）。
>
> **当前总状态：第一期 MVP 全部完成**（阶段一 / 二 / 三均验收通过并完成 Git 存档）

---

## 一、阶段里程碑

| 阶段 | 内容范围 | 状态 | 说明 |
| :--- | :--- | :--- | :--- |
| **第一期 · 阶段一** | 后端核心、SQLite 加密存储与 Cookie 鉴权 | **已完成** | 提交 `64a14da`，已通过 401 拦截、Fernet 加密落库、URL 规范化与防 XSS、WebP 压缩清理、退出吊销与防爆破限流实测 |
| **第一期 · 阶段二** | 前端页面、剪贴板截图、移动端适配、PWA 与单进程联调 | **已完成** | 提交 `5e369b3`，React + TS + Tailwind v4 构建产出约 91 KB（gzip），单进程 FastAPI 静态托管及本地体验验收通过 |
| **第一期 · 阶段三** | Docker 2G 轻量部署脚本、访问方案与运维文档 | **已完成** | **第一期 MVP 全部完成**：提供预构建 `frontend/dist` 零前端编译镜像（+ 可选 `Dockerfile.full`）、`docker-compose.yml` 内存限制、Tailscale / Caddy HTTPS 双方案与保姆级 `README.md` |
| **第二期（预留）** | 截图智能提取网站链接与名称 | **待规划** | 后端预留 `services/extractor.py` + `routers/extract.py`，前端在 `CardModal.tsx` 扩展触发入口 |

---

## 二、核心文件结构

```text
card-vault/
├── agent.md                          # 技术栈、安全红线与开发规范
├── PROGRESS.md                       # 本进度记录文档
├── README.md                         # 保姆级 2G Linux 上线、Tailscale/Caddy 访问与备份运维指南
├── .gitignore                        # 严格排除 .env、data/、.venv/、node_modules/、dist/
├── .env.example                      # 环境变量模板（主密码/哈希、ENCRYPTION_KEY、Cookie/监听配置）
├── .dockerignore                     # 严格排除 .env、data/、.venv/、node_modules/，放行 frontend/dist
├── Dockerfile                        # 默认 2G 轻量方案：复用本地 frontend/dist，仅构建轻量 Python 镜像
├── Dockerfile.full                   # 可选多阶段构建方案（限制 Node 堆内存 768M，适合 CI/大内存机器）
├── docker-compose.yml                # 单容器编排（./data 挂载、512M 内存封顶、健康检查、日志轮转）
├── Caddyfile.example                 # 自有域名 + Caddy 自动 HTTPS 极简反代模板
├── backend/
│   ├── requirements.txt              # 6 个核心运行时依赖
│   └── app/
│       ├── main.py                   # FastAPI 入口、路由挂载、单进程静态托管 frontend/dist
│       ├── config.py                 # .env 读取与启动期密钥强制校验（兼容明文/哈希与带引号/BOM）
│       ├── db.py                     # 原生 sqlite3（WAL 模式）与 cards / sessions 建表
│       ├── security.py               # scrypt 哈希校验、Fernet 加解密、会话吊销、防爆破限流、密钥 CLI
│       ├── services/image.py         # ≤10MB 限制、去 EXIF、≤900px 转 WebP、安全删图
│       └── routers/
│           ├── auth.py               # /api/auth/me, /login, /logout
│           ├── cards.py              # /api/cards CRUD, /reveal 按需解密, /api/tags
│           └── media.py              # /api/media/{filename} 受登录态保护的图片读取
└── frontend/
    ├── package.json & vite.config.ts # Vite 6 + React 19 + TS + Tailwind CSS v4
    ├── index.html                    # 移动端 viewport + PWA manifest 声明
    ├── public/                       # manifest.webmanifest、favicon.svg、icons/ (192/512/180 PNG)
    └── src/
        ├── api/client.ts             # 同源 Cookie 请求封装与 401 自动锁定
        ├── utils/clipboard.ts        # Clipboard API + 非 HTTPS 局域网 textarea 降级复制
        ├── types/card.ts             # 卡片与表单类型定义
        ├── pages/
        │   ├── LoginPage.tsx         # 主密码解锁锁屏页
        │   └── GalleryPage.tsx       # 搜索、多标签筛选、桌面多列/手机单列画廊
        └── components/
            ├── CardCover.tsx         # WebP 封面 / 渐变默认占位封面
            ├── CardItem.tsx          # 密码默认隐藏、显隐切换、一键复制账密
            ├── CardModal.tsx         # 新建/编辑弹窗（本地选图 + 拖拽 + Ctrl+V 粘贴截图）
            ├── TagFilterBar.tsx      # 分类标签筛选条
            └── Toast.tsx             # 轻量操作反馈提示
```

---

## 三、已落地的安全与轻量约束

- **零外部中间件**：仅依赖 SQLite（`data/app.db`）与本地磁盘图片目录（`data/uploads/`）。
- **密码绝不明文落库、列表绝不吐明文**：仅 `password_enc` 落库（Fernet 对称加密），仅在显隐/复制时调用 `POST /api/cards/{id}/reveal`（`Cache-Control: no-store`）。
- **私有截图防公网裸奔**：所有图片走 `/api/media/{filename}` Cookie 鉴权读取，删卡/换图同步清理旧文件。
- **隐私与密钥隔离**：`.env` 与 `data/` 均同时在 `.gitignore` 与 `.dockerignore` 中排除，绝不入库、绝不打进镜像。
- **默认端口防裸奔**：`docker-compose.yml` 默认绑定 `127.0.0.1:8000`，仅通过 Tailscale 或 Caddy HTTPS 暴露。
