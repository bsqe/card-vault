# 项目进度记录（PROGRESS.md）

> 项目定位：面向个人使用的轻量级三栏目私密效率中枢（**网站收藏画廊 + 独立加密账密库 + 计划目标与微信提醒**），目标宿主机为 2 核 2G Linux 服务器，单进程运行，零重型中间件。
>
> **当前总状态：第一期 MVP + v2 三栏目升级均已全部完成并推送至公开仓库**

---

## 一、阶段里程碑

| 阶段 | 内容范围 | 状态 | 说明 |
| :--- | :--- | :--- | :--- |
| **第一期 · 阶段一** | 后端核心、SQLite 加密存储与 Cookie 鉴权 | **已完成** | 提交 `64a14da`，已通过 401 拦截、Fernet 加密落库、URL 规范化与防 XSS、WebP 压缩清理、退出吊销与防爆破限流实测 |
| **第一期 · 阶段二** | 前端页面、剪贴板截图、移动端适配、PWA 与单进程联调 | **已完成** | 提交 `5e369b3`，React + TS + Tailwind v4，单进程 FastAPI 静态托管及本地体验验收通过 |
| **第一期 · 阶段三** | Docker 2G 轻量部署脚本、访问方案与运维文档 | **已完成** | 提交 `57486d5`，完成预构建 `frontend/dist` 零前端编译镜像与 2G 服务器生产上线 |
| **v2 · 三栏目升级** | 独立加密账密管理栏目 + 计划体系（N 天后提醒 / 任意天循环 / 站内+微信双层推送） | **已完成** | 后端无损自动建表（`credentials` / `plans`）、独立 Fernet 加密与轻量 `asyncio` 微信推送引擎、前端三栏导航/强密码生成器/计划看板全部自检通过 |
| **二期扩展（预留）** | 截图智能提取网站链接与名称 | **待规划** | 后端预留 `services/extractor.py` + `routers/extract.py`，前端在 `CardModal.tsx` 扩展触发入口 |

---

## 二、核心文件结构

```text
card-vault/
├── agent.md                          # 技术栈、安全红线与开发规范
├── PROGRESS.md                       # 本进度记录文档
├── README.md                         # 保姆级 2G Linux 上线、微信推送、高端口 TLS 与备份运维指南
├── .gitignore                        # 严格排除 .env、data/、deploy.tar.gz、.venv/、node_modules/、dist/
├── .env.example                      # 环境变量模板（主密码/哈希、ENCRYPTION_KEY、Cookie、微信推送配置）
├── .dockerignore                     # 严格排除 .env、data/、.venv/、node_modules/，放行 frontend/dist
├── Dockerfile                        # 默认 2G 轻量方案：复用本地 frontend/dist，仅构建轻量 Python 镜像
├── Dockerfile.full                   # 可选多阶段构建方案（限制 Node 堆内存 768M，适合 CI/大内存机器）
├── docker-compose.yml                # 单容器编排（./data 挂载、512M 内存封顶、健康检查、日志轮转）
├── Caddyfile.example                 # 自有域名 + Caddy 自动 HTTPS 极简反代模板
├── backend/
│   ├── requirements.txt              # 6 个核心运行时依赖（零重型中间件）
│   └── app/
│       ├── main.py                   # FastAPI 入口、路由挂载、后台提醒协程、单进程托管 frontend/dist
│       ├── config.py                 # .env 读取与启动期密钥强制校验（含微信提醒配置项）
│       ├── db.py                     # 原生 sqlite3（WAL 模式）与 cards/sessions/credentials/plans 建表
│       ├── security.py               # scrypt 哈希校验、Fernet 加解密、会话吊销、防爆破限流、密钥 CLI
│       ├── validators.py             # 公共 URL 规范化/防 XSS、多标签解析与 LIKE 转义
│       ├── services/
│       │   ├── image.py              # ≤10MB 限制、去 EXIF、≤900px 转 WebP、安全删图
│       │   └── notifier.py           # 轻量 asyncio 定时巡检 + 微信推送（PushPlus/Server酱/企业微信/Webhook）
│       └── routers/
│           ├── auth.py               # /api/auth/me, /login, /logout
│           ├── cards.py              # /api/cards CRUD, /reveal 按需解密, /api/tags
│           ├── credentials.py        # /api/credentials 独立加密账密 CRUD, /meta, /reveal
│           ├── plans.py              # /api/plans CRUD, /summary, /complete(任意天循环), /snooze, /test-notify
│           └── media.py              # /api/media/{filename} 受登录态保护的图片读取
└── frontend/
    ├── package.json & vite.config.ts # Vite 6 + React 19 + TS + Tailwind CSS v4
    ├── index.html                    # 移动端 viewport + PWA manifest 声明
    ├── public/                       # manifest.webmanifest、favicon.svg、icons/ (192/512/180 PNG)
    └── src/
        ├── api/client.ts             # 同源 Cookie 请求封装（网站/账密/计划全接口）与 401 自动锁定
        ├── utils/
        │   ├── clipboard.ts          # Clipboard API + 非 HTTPS 局域网 textarea 降级复制
        │   └── passwordGen.ts        # 本地 CSPRNG 随机强密码生成器
        ├── types/                    # card.ts, credential.ts, plan.ts
        ├── pages/
        │   ├── LoginPage.tsx         # 主密码解锁锁屏页
        │   ├── WorkspacePage.tsx     # 三栏导航外壳（桌面顶栏 / 手机底栏）+ 到期红点与横幅
        │   ├── GalleryPage.tsx       # 栏目 1：网站视觉画廊
        │   ├── CredentialsView.tsx   # 栏目 2：独立加密账密库
        │   └── PlansView.tsx         # 栏目 3：计划体系与微信提醒状态
        └── components/               # Card*/Credential*/Plan* 卡片与弹窗、TagFilterBar、Toast
```

---

## 三、已落地的安全与轻量约束

- **零外部中间件**：仅依赖 SQLite（`data/app.db`）与本地磁盘图片目录（`data/uploads/`），定时提醒使用进程内轻量 `asyncio` 协程。
- **所有敏感字段均加密落库、列表绝不吐明文**：网站密码、独立账密密码与加密恢复码均使用 Fernet 对称加密，仅在主动查看/复制时调用单条 `/reveal`（`Cache-Control: no-store`）。
- **私有截图防公网裸奔**：所有图片走 `/api/media/{filename}` Cookie 鉴权读取，删卡/换图同步清理旧文件。
- **公开仓库严格隔离**：`.env`、`data/`、`deploy.tar.gz` 均在 `.gitignore` 与 `.dockerignore` 中排除，绝不入库、绝不打进镜像。
