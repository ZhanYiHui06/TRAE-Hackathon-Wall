# TRAE on Campus @南通大学 · 黑客松活动系统 — 架构与接口契约

这是前端（`web/`）与后端（`server/`）之间的唯一约定。任何一方需要改动接口，先改这份文档。

## 1. 总体架构

```
trae-hackathon/
  server/   Node 24 + Fastify + better-sqlite3（单进程，SQLite 文件）
  web/      Vite + React 18 + TypeScript（纯静态构建产物 web/dist）
  deploy/   nginx 配置、systemd/pm2 配置、部署脚本、证书续期说明
  docs/     本文档
```

- 生产环境：nginx 直接托管 `web/dist`（SPA，`try_files $uri /index.html`），`/api/` 反代到 `127.0.0.1:4100`，`/uploads/` 由 nginx 直接读 `${DATA_DIR}/uploads/`（开发默认 `server/data/uploads/`；生产为 `/opt/trae-hackathon/shared/data/uploads/`，跨版本保留，见 `deploy/README.md`）。
- 开发环境：后端 `npm run dev` 监听 4100；Vite dev server 把 `/api` 与 `/uploads` 代理到 `http://127.0.0.1:4100`。
- **不得引用任何外部 CDN / Google Fonts / 第三方脚本**（校园网与国内网络环境）。字体用系统字体栈，图标内联 SVG。
- 实时：Server-Sent Events，`GET /api/events`。nginx 对该路径关闭 buffering。
- 服务器 2 核 2G、约 100 人同时在线：所有接口应轻量；公共列表接口可加 1–2 秒内存缓存。

## 2. 通用约定

- 所有请求/响应 JSON（上传除外），UTF-8。
- 错误：HTTP 4xx/5xx + `{ "error": "ERROR_CODE", "message": "人类可读的中文说明" }`。前端按 `error` code 做中英文映射，`message` 作为兜底。
- 鉴权：`Authorization: Bearer <token>`，token 前缀区分身份：
  - `p_...` 选手（签到时下发，前端存 localStorage `hk.token`）
  - `j_...` 评委（来自评委链接 `/judge/<token>`，前端从 URL 取出后作为 Bearer 发送）
  - `a_...` 管理员（`POST /api/admin/login` 换取，前端存 localStorage `hk.admin`）
- 时间：毫秒时间戳（number）。
- ID：字符串（短随机 id，如 nanoid 10 位）。
- 字符串输入后端统一 trim 并限制长度：姓名 ≤ 20、专业 ≤ 30、班级 ≤ 30、单个擅长点 ≤ 12、擅长点最多 5 个、队名 ≤ 20、作品名 ≤ 30、简介 ≤ 300、demo 链接 ≤ 300 且必须 http(s)。

### 关键词类别 key
| key | 中文 | English |
|---|---|---|
| `scene` | 场景与人群 | Scene & People |
| `action` | 核心动作与冲突 | Core Action & Conflict |
| `twist` | 限制与脑洞 | Constraint & Twist |

### 公共对象形状

```ts
type Keyword = { id: string; category: 'scene'|'action'|'twist'; zh: string; en: string; active: boolean };
type DrawResult = { scene: Keyword; action: Keyword; twist: Keyword; drawnAt: number };

type PublicParticipant = {
  id: string; name: string; major: string; className: string; skills: string[];
  teamId: string | null; teamName: string | null; createdAt: number;
};

type PublicTeam = {
  id: string; name: string; captainId: string;
  members: { id: string; name: string; isCaptain: boolean }[];
  keywords: DrawResult | null;      // 公开：抽完即可见
  hasSubmission: boolean; createdAt: number;
};

type Submission = {
  teamId: string; title: string; description: string; demoUrl: string;
  coverUrl: string;                 // 形如 /uploads/xxxx.webp
  updatedAt: number;
};

type Invite = {
  id: string; teamId: string; teamName: string;
  fromId: string; fromName: string; toId: string; toName: string;
  status: 'pending'|'accepted'|'declined'|'cancelled'; createdAt: number;
};

type Settings = {
  checkinOpen: boolean; teamingOpen: boolean; drawOpen: boolean;
  submissionOpen: boolean; showcaseOpen: boolean;
};

type Criterion = { id: string; nameZh: string; nameEn: string; descZh: string; descEn: string; weight: number }; // weight 为百分比整数，总和 = 100
```

## 3. 公共 / 选手接口

| 方法 路径 | 鉴权 | 说明 |
|---|---|---|
| `GET /api/state` | — | `{ settings: Settings, counts: { participants, teams, drawn, submitted } }` |
| `GET /api/keywords` | — | `{ scene: Keyword[], action: Keyword[], twist: Keyword[] }` 仅 active，用于抽题动画转盘 |
| `POST /api/checkin` | — | body `{ name, major, className, skills: string[] }` → `{ token, participant: PublicParticipant }`。同名同班已存在时返回 409 `ALREADY_CHECKED_IN`。`checkinOpen=false` → 403 `CHECKIN_CLOSED` |
| `POST /api/resume` | — | body `{ name, className }` → `{ token, participant }`（换设备/清缓存后找回身份，返回同一 token）。找不到 404 `NOT_FOUND` |
| `GET /api/participants` | — | `PublicParticipant[]`（选手宇宙，前端本地搜索） |
| `GET /api/teams` | — | `PublicTeam[]` |
| `GET /api/me` | p | `{ participant, team: (PublicTeam & { submission: Submission\|null }) \| null, invitesIn: Invite[], invitesOut: Invite[] }`，invites 只含 pending |
| `POST /api/teams` | p | body `{ name }` 创建队伍，自己是队长 → `PublicTeam`。已在队伍 409 `ALREADY_IN_TEAM` |
| `PATCH /api/teams/mine` | p 队长 | body `{ name }` 改队名（抽题前）→ `PublicTeam` |
| `POST /api/teams/mine/leave` | p | 退队。队长且有队员 → 队员成为队长；队长且独自 → 队伍解散（同时取消其发出的邀请）。已抽题 → 409 `TEAM_LOCKED`（需管理员处理） |
| `POST /api/invites` | p 队长 | body `{ toId }`。邀请一位未组队（或独自成队且未抽题）的选手。队伍已满 409 `TEAM_FULL`；对方已在 2 人队 409 `TARGET_IN_TEAM`；自己无队 409 `NEED_TEAM`（前端随即让用户起队名建队后重试）；重复邀请返回已有邀请 → `Invite` |
| `POST /api/invites/:id/accept` | p 被邀请人 | 加入队伍。若自己原本是独自一人的队长且未抽题，原队伍自动解散。队伍已满/已抽题 → 409。成功后对方的其他 pending 邀请全部作废 → `{ team: PublicTeam }` |
| `POST /api/invites/:id/decline` | p 被邀请人 | → `{ ok: true }` |
| `DELETE /api/invites/:id` | p 邀请人 | 取消 → `{ ok: true }` |
| `POST /api/teams/mine/draw` | p 队长 | 抽题，每队只能一次。`drawOpen=false` → 403 `DRAW_CLOSED`；已抽 → 409 `ALREADY_DRAWN`。后端每类随机 1 个 active 关键词，**优先选被抽次数最少的**，并尽量避免与已有队伍三元组完全相同 → `DrawResult` |
| `POST /api/teams/mine/submission` | p 队长 | `multipart/form-data`：`title, description, demoUrl, cover(file, 可选：已有封面时可不传)`。cover 限 jpg/png/webp，≤ 5MB（前端会先压缩到长边 1600、webp/jpeg）。后端存为 `uploads/<random>.<ext>`。必须已抽题（409 `NOT_DRAWN`），`submissionOpen=false` → 403 `SUBMISSION_CLOSED`。可重复提交覆盖 → `Submission` |
| `GET /api/showcase` | — | `showcaseOpen=false` 时返回 `[]`。否则 `{ teamId, teamName, members: string[], keywords: DrawResult, title, description, demoUrl, coverUrl }[]`，按提交时间排序。**不包含任何分数** |
| `GET /api/draws/recent` | — | 最近 20 条抽题记录 `{ teamId, teamName, members: string[], keywords: DrawResult }[]`（新→旧），大屏首屏/断线兜底 |
| `GET /api/events` | — | SSE，见第 6 节 |

## 4. 评委接口（Bearer `j_...`）

| 方法 路径 | 说明 |
|---|---|
| `GET /api/judge/me` | `{ judge: { id, name }, criteria: Criterion[], teams: { teamId, teamName, members: string[], keywords: DrawResult\|null, submission: Submission\|null, myScores: Record<criterionId, number>\|null, comment: string }[] }`。token 无效或已作废 → 401 `INVALID_JUDGE` |
| `PUT /api/judge/scores/:teamId` | body `{ scores: Record<criterionId, number>, comment?: string }`，每项 0–10，允许 0.5 步长；必须覆盖全部 criteria → `{ ok: true, total }`（total = Σ score/10 × weight，0–100，保留 1 位小数） |

评委只能看到并修改自己的分数，看不到汇总与排名。

## 5. 管理员接口（Bearer `a_...`）

密码来自环境变量 `ADMIN_PASSWORD`。

| 方法 路径 | 说明 |
|---|---|
| `POST /api/admin/login` | `{ password }` → `{ token }`（错误 401 `BAD_PASSWORD`，简单限速） |
| `GET /api/admin/overview` | `{ settings, counts, participants: PublicParticipant[], teams: (PublicTeam & { submission: Submission\|null })[], judges: { id, name, token, url, revoked, scoredCount, createdAt }[], criteria: Criterion[] }` |
| `PATCH /api/admin/settings` | 部分 `Settings` → `Settings` |
| `GET /api/admin/keywords` | 全部关键词（含 inactive）及每个的被抽次数：`(Keyword & { drawCount: number })[]` |
| `POST /api/admin/keywords` | `{ category, zh, en }` → `Keyword` |
| `POST /api/admin/keywords/bulk` | `{ category, lines: string }` 每行 `中文|English`，批量新增 → `Keyword[]` |
| `PATCH /api/admin/keywords/:id` | `{ zh?, en?, active? }` → `Keyword` |
| `DELETE /api/admin/keywords/:id` | 已被抽中的关键词不可删（409 `KEYWORD_IN_USE`，可改为 inactive） |
| `PUT /api/admin/criteria` | `Criterion[]`（id 可省略=新建；未出现的删除，同时删除其分数）。weight 总和必须 = 100（400 `BAD_WEIGHTS`）→ `Criterion[]` |
| `POST /api/admin/judges` | `{ name }` → `{ id, name, token, url }`，url = `${PUBLIC_BASE_URL}/judge/${token}` |
| `POST /api/admin/judges/:id/revoke` | 作废链接（其已打分数保留但不计入排名，可选 `{ dropScores: true }` 删除） |
| `GET /api/admin/results` | 排名：`{ criteria, judges: {id,name}[], rows: { rank, teamId, teamName, title, members: string[], judgeCount, avgTotal, perCriterion: Record<id, number>, perJudge: Record<judgeId, number\|null> }[] }`，按 avgTotal 降序；只计未作废评委 |
| `PATCH /api/admin/participants/:id` | 修改 `name/major/className/skills` |
| `DELETE /api/admin/participants/:id` | 删除选手（自动退队，规则同 leave 但忽略抽题锁） |
| `PATCH /api/admin/teams/:id` | `{ name?, captainId? }` |
| `POST /api/admin/teams/:id/remove-member` | `{ participantId }` 强制移出（忽略抽题锁；队长被移出则另一人接任；无人则解散） |
| `POST /api/admin/teams/:id/add-member` | `{ participantId }` 强制加入（目标须未组队，队伍须未满） |
| `POST /api/admin/teams/:id/redraw` | 清空该队关键词（并广播），队长可再次抽题 |
| `DELETE /api/admin/teams/:id` | 解散队伍（连同提交与分数） |
| `DELETE /api/admin/submissions/:teamId` | 删除提交 |
| `POST /api/admin/reset` | `{ confirm: "RESET", keepJudges?: boolean }` 清空选手、队伍、邀请、提交、分数、上传文件；保留关键词库与评分维度；`keepJudges=false` 时也清评委。设置恢复默认 |
| `GET /api/admin/export.csv?type=participants\|teams\|results` | CSV（带 BOM，Excel 可直接打开） |

## 6. SSE 事件（`GET /api/events`）

`event: <name>\ndata: <json>\n\n`，每 25 秒发送 `: ping` 注释保活。

| event | data | 用途 |
|---|---|---|
| `hello` | `{ serverTime }` | 连上即发 |
| `participants` | `{ }` | 有签到/资料变化 → 前端重新拉 `/api/participants`（节流 1s） |
| `teams` | `{ }` | 队伍/邀请变化 → 重新拉 `/api/teams`；登录用户同时拉 `/api/me` |
| `draw` | `{ teamId, teamName, members: string[], keywords: DrawResult }` | **大屏抽题同步**：大屏收到后按队列播放揭晓动画 |
| `redraw` | `{ teamId }` | 管理员重置该队抽题 |
| `submission` | `{ teamId }` | 大屏展示页重新拉 `/api/showcase` |
| `settings` | `Settings` | 阶段开关变化 |
| `reset` | `{}` | 全量重置，前端清本地 token 并回到签到 |

## 7. 前端路由

| 路由 | 设备 | 说明 |
|---|---|---|
| `/` | 手机/电脑 | 入口：未签到 → 签到；已签到 → 选手宇宙 |
| `/checkin` | 手机 | 签到表单（含"已签到过？找回身份"） |
| `/universe` | 手机/电脑 | 选手宇宙 + 搜索 + 组队面板（我的队伍、收到的邀请） |
| `/draw` | 手机 | 队长抽题仪式（队员看到结果） |
| `/submit` | 手机/电脑 | 队长提交作品 |
| `/screen/universe` | 大屏 | 宇宙全屏版，无交互面板，展示签到人数 |
| `/screen/draw` | 大屏 | 监听 SSE `draw`，排队播放揭晓仪式；空闲时显示最近抽题 |
| `/screen/showcase` | 大屏 | Cover Flow 作品展示，键盘 ←/→、PageUp/PageDown、空格、翻页笔 |
| `/judge/:token` | 手机/电脑 | 评委打分 |
| `/admin` | 电脑 | 后台 |

语言：`zh` / `en`，localStorage `hk.lang`，所有页面右上角切换按钮。

## 附：错误码一览（后端实际返回）

除上文各接口写明的错误码外，后端还会返回以下通用错误码（`message` 均为中文兜底）：

| error | HTTP | 场景 |
|---|---|---|
| `BAD_REQUEST` | 400 | 参数缺失/超长/格式错误、JSON 解析失败、demo 链接非 http(s) |
| `UNAUTHORIZED` | 401 | 缺少或无效的选手 `p_` token（如全量重置后）、或管理员 `a_` token 无效/过期（7 天）。前端收到后清除本地 token |
| `NOT_FOUND` | 404 | 资源不存在 / 接口不存在 |
| `NOT_CAPTAIN` | 403 | 需要队长权限（改队名、邀请、抽题、提交） |
| `NEED_TEAM` | 409 | 需要先有队伍（邀请、抽题、提交、退队时无队） |
| `TEAMING_CLOSED` | 403 | `teamingOpen=false` 时建队 / 邀请 / 接受邀请 / 退队 |
| `TEAM_LOCKED` | 409 | 队伍已抽题：退队、改队名、邀请、接受邀请均被拒 |
| `INVITE_INVALID` | 409 | 邀请已非 pending（已接受/拒绝/取消/因满员作废） |
| `NO_KEYWORDS` | 409 | 某类别没有 active 关键词，无法抽题 |
| `COVER_REQUIRED` | 400 | 首次提交未上传封面 |
| `BAD_IMAGE` | 400 | 封面不是 jpg/png/webp（按文件头判断） |
| `FILE_TOO_LARGE` | 413 | 封面超过 `UPLOAD_MAX_MB`（默认 5MB） |
| `BAD_SCORES` | 400 | 评分未覆盖全部维度 / 超出 0–10 / 非 0.5 步长 |
| `DUPLICATE` | 409 | 管理员新增的关键词在同类别已存在（bulk 接口则静默跳过重复项） |
| `RATE_LIMITED` | 429 | 管理员登录每 IP 每分钟超过 10 次 |
| `CONFIRM_REQUIRED` | 400 | reset 未带 `confirm: "RESET"` |
| `INTERNAL` | 500 | 未预期错误 |

补充约定：
- 队伍人数上限为 2。
- 管理员 `export.csv` 需要 `Authorization` 头，前端请用 `fetch` 取 blob 再触发下载（不支持 query token）。
- `POST /api/admin/reset` 的 `keepJudges` 缺省为 `true`。
- `POST /api/admin/teams/:id/remove-member` 返回更新后的 `PublicTeam`；若队伍因此解散则返回 `{ ok: true }`。
- 无 body 的 POST（如 `leave`、`draw`）可不带 body；带 `Content-Type: application/json` 的空 body 也被接受。
