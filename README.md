# TRAE on Campus @南通大学 · AI Coding Hackathon

2026 年 11 月 28 日，南通大学创新创业教育学院（DeepLearner Club × TRAE）现场黑客松全流程平台源码。

**在线体验：<https://demowall.ruofu.site>**（纯静态演示版，数据全部虚构，访客的操作只保存在自己浏览器里）

## 关于数据

为保护参赛同学的隐私，本仓库不包含任何真实活动数据（选手信息、作品、评分、现场照片）。项目默认使用一套虚构的示例活动：44 位选手、22 支队伍、18 件作品和 4 位评委的打分，定义在 `mock/` 中，本地后端和静态演示版共用这一套数据。画廊默认显示抽象占位图。

## 本地运行（虚构示例数据）

```bash
# 1. 写入示例活动（只会写入空的数据目录）
cd server && npm install && npm run seed:mock

# 2. 启动后端（默认管理台密码 admin，可自行设置 ADMIN_PASSWORD）
ADMIN_PASSWORD=admin npm start

# 3. 另开终端启动前端
cd web && npm install && npm run dev
```

## 纯静态演示版

不需要后端：原后端的 `store.js` 通过 sql.js（WebAssembly 版 SQLite）直接在浏览器里运行，所有写操作保存在访客自己的 localStorage。

```bash
cd web
npm run dev:demo     # 本地预览，http://localhost:5174
npm run build:demo   # 产物在 web/dist-demo/，任意静态服务器加 SPA 回退即可部署
```

演示版管理后台密码 `demo`，评委链接 `/judge/j_demo_judge_token_000000001`，左下角「演示版 · 导览」可一键重置。

页面入口：
- `/showcase` — 作品展廊
- `/gallery` — 活动画廊（占位图）
- `/screen/universe`、`/screen/showcase` — 投影大屏（3D ASCII 地球 / 倒计时 / Cover Flow 作品轮播）
- `/universe` — 3D 选手宇宙与组队大厅
- `/interpret` — 同声传译字幕回顾
- `/admin` — 管理后台（榜单、评委打分明细、导出 CSV）

## 目录结构

- `web/` — React + Vite + TypeScript 前端（3D WebGL ASCII 地球、Cover Flow、画廊灯箱、评委工作台、管理后台）
- `server/` — Fastify + SQLite (`better-sqlite3`) 后端与 SSE 实时推送、DashScope 实时同声传译代理
- `deploy/` — Nginx / systemd / 阿里云 ECS 一键发布脚本
- `mock/` — 虚构示例活动数据（后端 `npm run seed:mock` 与静态演示版共用）
- `web/src/demo/` — 静态演示版的浏览器内后端
