# TRAE on Campus @南通大学 · AI Coding Hackathon

2026 年 11 月 28 日，南通大学创新创业教育学院（DeepLearner Club × TRAE）现场黑客松全流程平台源码与活动完整归档备份。

## 活动数据归档（`backup/data/`）

已从线上生产服务器（Release `20261129-000239`）完整备份全部活动数据，并对公开仓库做脱敏处理：

- `backup/data/hackathon.db`：完整 SQLite 数据库快照（47 位签到选手、34 支队伍、34 组抽题记录、32 个作品提交、4 位评委 384 条评分与 96 条评语、209 条同声传译字幕记录）。
- `backup/data/uploads/`：全部 32 支队伍上传的作品封面原图。
- `backup/data/gallery/`：36 张活动现场双水印高清照片（WebP 缩略图 + 2400×1800 高清 JPG）。
- **脱敏说明**：备份数据库已清空 `admin_sessions`、`interpret_config.apiKey`，并将 `participants.token` 与 `judges.token` 替换为归档占位符（`p_archived_*` / `j_archived_*`），执行 `VACUUM` 清理残余页，不含任何管理员密码、API Key 或线上有效令牌。

## 本地还原并预览完整活动现场网站

```bash
# 1. 恢复备份的活动数据到 server/data/
mkdir -p server/data
cp -R backup/data/* server/data/

# 2. 启动后端（默认管理台密码 admin，可自行设置 ADMIN_PASSWORD）
cd server && npm install && ADMIN_PASSWORD=admin npm start

# 3. 另开终端启动前端开发服务器（或构建静态产物）
cd web && npm install && npm run dev
```

打开浏览器即可浏览完整归档页面：
- `/showcase` — 32 个黑客松参赛作品展廊
- `/gallery` — 36 张活动现场高清画廊
- `/screen/universe` — 投影大屏（3D ASCII 地球 / 倒计时 / Cover Flow 作品轮播）
- `/universe` — 3D 选手宇宙与组队大厅
- `/interpret` — 同声传译历史字幕回顾
- `/admin` — 管理后台（查看完整榜单、评委打分明细、导出 CSV）

## 目录结构

- `web/` — React + Vite + TypeScript 前端（3D WebGL ASCII 地球、Cover Flow、画廊灯箱、评委工作台、管理后台）
- `server/` — Fastify + SQLite (`better-sqlite3`) 后端与 SSE 实时推送、DashScope 实时同声传译代理
- `deploy/` — Nginx / systemd / 阿里云 ECS 一键发布脚本
- `backup/` — 线上生产环境完整脱敏数据快照
