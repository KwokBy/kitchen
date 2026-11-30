# 熹贵妃的小厨房 · 完整文档

> 本文件由 `docs/setup.md`、`docs/api.md`、`docs/agent.md` 合并生成（2026-11-30）；单独维护时改那三个文件。

## 目录

1. [启动与部署](#1-启动与部署)
2. [API](#2-api)
3. [让 agent 操作数据（CLI · MCP · Skill）](#3-让-agent-操作数据cli--mcp--skill)

---

<!-- source: docs/setup.md -->
## 1. 启动与部署

后端是 Go（`backend/`，net/http + pgx），数据存 PostgreSQL；小程序是原生微信小程序（`miniprogram/`）；`agent/` 是给 AI agent 用的 CLI / MCP。没有云开发、没有云托管。

```text
miniprogram/   原生微信小程序
backend/       Go API（启动时自动跑 migrations/）
agent/         CLI + MCP，复用小程序 services 层操作共享数据
skills/        xiguifei-kitchen skill（pi / Claude 等按需加载）
deploy/        release.sh 发布脚本，ensure-proxy-egress.sh 服务器 iptables
docker-compose.yml   postgres + api + 对外 proxy（服务器用）
```

### 1. 本地启动后端（不用 Docker）

前置：Go ≥ 1.23、PostgreSQL ≥ 14（本机 `psql` 能连）。

```bash
createdb xiguifei_kitchen                       # 一次性
cp backend/.env.example backend/.env           # 首次；把 DATABASE_URL 改成本地库，例如
#   DATABASE_URL=postgres://<你的系统用户>@127.0.0.1:5432/xiguifei_kitchen
#   WECHAT_APP_ID / WECHAT_APP_SECRET 用小程序的；JWT_SECRET 随机长字符串（本地与线上相同即可复用令牌）
cd backend && go run .                         # 或 go build -o bin/xiguifei-kitchen-api . && ./bin/xiguifei-kitchen-api
curl http://127.0.0.1:8787/healthz              # -> ok
```

首次启动会依次执行 `backend/migrations/*.sql` 并记录在 `_sqlx_migrations`（与旧 Rust 版同一张表，校验值一致）。本地库是空的，登录需要微信真实 `code`，所以用小程序连本地后端时先在开发者工具里走一遍登录、建厨房即可。

| 环境变量 | 必填 | 说明 |
|---|---|---|
| `DATABASE_URL` | 是 | `postgres://user:pass@host:5432/dbname` |
| `JWT_SECRET` | 是 | HS256 密钥；改它会让所有已登录设备与 agent 令牌失效 |
| `WECHAT_APP_ID` / `WECHAT_APP_SECRET` | 是 | 小程序凭据；登录换 openid、发订阅消息 |
| `WECHAT_SUBSCRIBE_TEMPLATE_ID` | 否 | 为空则不发订阅推送（`pushSent=false`） |
| `WECHAT_MINIPROGRAM_STATE` | 否 | 订阅消息跳转版本，默认 `trial` |
| `LISTEN_ADDR` | 否 | 监听地址，默认 `0.0.0.0:8787` |
| `LOG_LEVEL` | 否 | `error` 时只打错误；默认 info |

`.env` 从 `backend/` 目录启动时自动加载；Docker 方式由 compose 的 `env_file` 注入。

#### Docker 方式

```bash
docker compose up --build      # postgres(127.0.0.1:5433) + api(172.25.0.1:8787) + 对外 proxy(8787)
```

### 2. 让小程序连后端

`miniprogram/config/env.js`：

```js
backendMode: 'local'  // 不连后端，数据只在开发者工具缓存；先看交互用这个
backendMode: 'rust'   // 走 HTTP 后端（名字是历史遗留，与语言无关）
apiBaseUrl: 'http://127.0.0.1:8787'   // 本地联调：开发者工具里关闭「校验合法域名」
apiBaseUrl: 'https://glup.top'        // 线上：需在公众平台加入 request/downloadFile 合法域名
```

连接后端后，菜品 / 计划 / 愿望 / 冰箱会在成员间同步（见 [api.md](api.md)「共享数据同步」）。第一次连接时「我的」页会让用户选择「合并并上传本机数据」或「使用服务器数据」，旧数据保留在本机 `kitchen-legacy:*` 备份里。

### 3. 测试

```bash
npm install
npm run test:unit        # 小程序 services / 工具函数（jest，70 个）
npm run test:backend     # 启动 Go 二进制，在本地 PostgreSQL 临时库里验证同步/冲突/图片（8 项；需 go build 与 psql/createdb）
npm run test:e2e         # 驱动微信开发者工具（需已登录、开服务端口；用独立临时游客项目，不碰真实数据）
go test ./backend        # Go 单测：快照校验、图片校验、迁移布局、令牌范围
```

### 4. 发布后端到服务器（glup.top）

服务器：`root@glup.top`（本机默认密钥免密），项目目录 `/opt/xiguifei-kitchen`，容器 `xiguifei-kitchen-api-1 / -proxy-1 / -postgres-1`，Postgres 监听 127.0.0.1:5433。

```bash
git commit ...            # backend/ 必须干净，脚本会检查
deploy/release.sh         # 编译 linux/amd64 → 上传快照 → pg_dump 备份 → 旧镜像打 rollback tag → 构建镜像 → 改 override 切流量 → healthz
```

脚本做的事与手工流程一致，产物都在服务器上：

- `releases/<时间>-main<sha>/`：源码快照、`Dockerfile.production`、`REVISION`、`rollback.sh`、`cutover.log`
- `backups/<同名>/`：`xiguifei_kitchen.dump`（pg_dump -Fc）、切换前的 `docker-compose.before.yml`、`old-image-id.txt`
- 镜像 tag `xiguifei-kitchen-api:<sha>-<日期>`；旧镜像 tag `rollback-<release>`

**回滚**：`ssh root@glup.top /opt/xiguifei-kitchen/releases/<release>/rollback.sh`（只换镜像；`0007` 只新增表，老版本可直接跑）。数据库层面如需回退，用 `backups/<release>/xiguifei_kitchen.dump` 配合 `pg_restore`，注意不要用整库覆盖在线写入。

**同步服务器 checkout**（可选）：`cd /opt/xiguifei-kitchen && git pull --ff-only`。运行时用的是 `releases/` 里的快照，checkout 只为方便看代码。

### 5. 签发 agent 令牌

```bash
# 在服务器上（容器里已有 JWT_SECRET）：
docker exec xiguifei-kitchen-api-1 xiguifei-kitchen-api token -user <userId> -days 365
```

默认 `-scope kitchen-data`：只能读写共享数据和图片，不能改账号 / 厨房设置。`-scope ""` 则是和手机登录等价的完整令牌。详见 [agent.md](agent.md)。

### 6. 常见问题

- **登录返回「服务暂时不可用」**：后端调不通 `api.weixin.qq.com`。服务器曾用 mihomo 透明代理，节点失效时会出现，现已删除并直连；若复现，`curl https://api.weixin.qq.com/sns/jscode2session?...` 看是否 200。
- **重置 AppSecret**：公众平台重置后更新服务器 `/opt/xiguifei-kitchen/backend/.env` 和本地 `backend/.env`，然后 `docker compose up -d api`。
- **修改 JWT_SECRET** 会让所有手机登录和 agent 令牌失效（手机会提示「登录已过期」，重新登录即可）。

---

<!-- source: docs/api.md -->
## 2. API

- 线上：`https://glup.top`；本地：`http://127.0.0.1:8787`
- 全部 JSON；请求与响应字段都是 camelCase
- 错误统一返回 `{"message": "..."}`；状态码：400 参数错误 / 401 未登录或令牌无效 / 403 无权限 / 404 不存在 / 409 版本冲突或「只能有一个厨房」/ 413 请求体过大 / 500 「服务暂时不可用」
- 提取器层面的错误（JSON 格式不对、字段类型不对、路径参数不是 UUID）返回 text/plain，状态码 400 / 422

### 鉴权

除 `GET /healthz` 外都要 `Authorization: Bearer <JWT>`（HS256，claims：`sub` 用户 uuid、`iat`、`exp`、可选 `scope`）。

| 令牌 | 来源 | 可访问 |
|---|---|---|
| 账号令牌（30 天） | `POST /v1/auth/wechat` | 全部接口 |
| 数据令牌（`scope=kitchen-data`，默认 365 天） | `xiguifei-kitchen-api token -user <uuid>` | 仅 `GET /v1/kitchens`、`/v1/kitchens/{id}/state`、`/v1/kitchens/{id}/media`、`/v1/kitchen-media/{id}`；其他接口 403「该令牌只能访问厨房数据」 |

### 健康检查

`GET /healthz` → `200 ok`（text/plain）

### 登录

`POST /v1/auth/wechat`　`{"code": "<wx.login 的 code>"}`

→ `{"token": "...", "user": {"id": "<uuid>"}}`。服务端调微信 `jscode2session` 换 openid，按 openid 新建或复用用户。code 为空或超长 400；微信拒绝 400「微信登录失败，请重新尝试」。

### 厨房

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/v1/kitchens` | 当前用户所在厨房；没有则 `{"kitchen": null}`。数据令牌也可用 |
| POST | `/v1/kitchens` | 新建厨房（每人只能一个，否则 409）。body `{"name"}`，1–40 字 |
| PUT | `/v1/kitchens` | 改共享设置，仅创建者。body `{"name","ownerRoleName","memberRoleName"}`，称呼 1–20 字 |
| POST | `/v1/kitchens/join` | 用邀请码加入。body `{"inviteCode"}`，6 位，大小写不敏感 |

厨房对象：

```json
{ "id": "uuid", "name": "熹贵妃的小厨房", "inviteCode": "WPU9AJ",
  "ownerRoleName": "做饭主力", "memberRoleName": "点菜主力", "role": "owner", "memberCount": 2,
  "members": [ { "userId": "uuid", "role": "owner", "nickname": "Kwok", "avatarUrl": "/v1/users/<uuid>/avatar" } ] }
```

`role`：调用者在厨房里的角色，`owner`（创建者）或 `member`（邀请进来的那位）。POST / PUT / join 返回 `{"kitchen": {...}}`。

### 共享数据同步

两人共享的七类数据以一个 JSONB 快照存放在服务端，客户端整体读写，用版本号做乐观并发。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/v1/kitchens/{id}/state` | 读快照 → `{"kitchenId","revision","data"}`；从未写过时 `revision=0, data=null` |
| PUT | `/v1/kitchens/{id}/state` | 写快照。body `{"expectedRevision": <读到的 revision>, "data": {...}}` → 返回新的 `revision`；版本不匹配 409「厨房数据已更新，请合并后重试」 |
| POST | `/v1/kitchens/{id}/media` | 上传菜品照片。body `{"contentType":"image/png|jpeg|webp","data":"<base64>"}`，≤ 2MB，按文件头校验 → `{"path": "/v1/kitchen-media/<uuid>"}` |
| GET | `/v1/kitchen-media/{uuid}` | 下载照片（需是该厨房成员）|

非成员访问 403；PUT 的 body 不允许有 `expectedRevision` / `data` 以外的字段。

#### 快照结构

```json
{
  "categories": ["荤菜", "素菜"],
  "dishes":   [ { "id": "d1", "name": "番茄炒蛋", "category": "素菜", "wantedBy": ["owner","member"], "image": "/assets/dishes/dish-1.png", "plate": "pink", "note": "", "planDates": ["2026-12-01"], "doneDates": [], "ingredients": ["番茄 3个"] } ],
  "inventory": [ { "id": "s1", "name": "番茄", "quantity": "2个", "expiryDate": "2026-12-02" } ],
  "history":  [ { "id": "h-2026-12-01-d1", "dishId": "d1", "date": "2026-12-01", "at": "<ISO 时间>" } ],
  "plans":    [ { "id": "plan-...", "type": "travel", "typeLabel": "旅行", "title": "...", "note": "", "cover": "/assets/covers/xinjiang.png", "startDate": "2026-12-05", "endDate": "2026-12-06", "status": "active", "statusLabel": "进行中",
                  "blocks": [
                    { "id": "blk-...", "kind": "notes", "title": "想法", "body": "自由文本" },
                    { "id": "blk-...", "kind": "list", "title": "待办", "items": [ { "id": "item-...", "title": "订民宿", "owner": "owner", "dueDate": "2026-12-01", "note": "", "done": false } ] },
                    { "id": "blk-...", "kind": "itinerary", "title": "行程", "days": [ { "id": "day-...", "day": 1, "date": "2026-12-05", "city": "广州 → 珠海", "title": "出发", "traffic": "租车", "stay": "珠海", "scenes": ["海滩"] } ] },
                    { "id": "blk-...", "kind": "bookings", "title": "预订", "items": [ { "id": "booking-...", "typeLabel": "住宿", "title": "海边民宿", "subtitle": "", "date": "2026-12-05", "endDate": "2026-12-06", "status": "confirmed", "statusLabel": "已确认", "amount": 480, "note": "" } ] },
                    { "id": "blk-...", "kind": "budget", "title": "预算", "entries": [ { "id": "entry-...", "name": "油费", "amount": 300, "paid": false } ] },
                    { "id": "blk-...", "kind": "form", "title": "出行偏好", "owner": "owner", "updatedAt": "2026-12-01", "questions": [ { "id": "q-...", "label": "想吃什么", "type": "choice", "options": ["海鲜","烧烤"], "answer": "" } ] }
                  ] } ],
  "wishes":    [ { "id": "w-...", "title": "看日出", "category": "生活", "cover": "/assets/wishes/sunrise.png", "note": "", "wantedBy": ["owner","member"], "date": "", "done": false, "convertedPlanId": "", "createdAt": "2026-11-30" } ],
  "activities": [ { "id": "act-...", "actor": "owner", "kind": "plan", "text": "「看日出」完成啦", "at": "<ISO 时间>" } ]
}
```

计划是**板块化**的：基本信息（名称必填，类型 / 日期 / 备注可选）+ 任意多个可增删、改名、排序的板块，同一种类型可以有多个（比如两个清单）。旧版写死的待办 / 物资 / 预订 / 行程 / 问卷 / 预算由客户端在首次加载时迁移成同名板块。

**角色字段**（`owner`、`actor`、`wantedBy` 元素）在服务端永远是 `owner` / `member`；客户端按自己的角色映射成 `me` / `partner`，上传时再映射回去。

#### 服务端校验（PUT 时）

- 七个键必须齐全且只能是这七个（不能夹带账号字段）；每个都是数组，单类 ≤ 10000 条，`id` 非空字符串 ≤ 256 且同类唯一（`categories` 是字符串数组）
- 菜品：`name` 非空；`category` 非空；`image` 必须以 `/assets/`、`/v1/kitchen-media/` 或 `https://` 开头（设备本地路径会被拒）；`ingredients` / `planDates` / `wantedBy` / `doneDates` 必须是字符串数组
- 计划：`title` `type` `status` 非空；`blocks` 若存在必须是数组且每个板块 `kind` ∈ notes / list / itinerary / bookings / budget / form。板块内部结构由客户端定义，服务端只靠下面的通用规则兜底
- 愿望 `title` 非空、`wantedBy` 字符串数组；冰箱 `name` / `quantity` 非空
- 全树：`owner` / `actor` 只能是 `owner` / `member`；`wantedBy` 元素同理；嵌套数组内 `id` 唯一且非空；键名不得为 `__proto__` / `prototype` / `constructor`；嵌套 ≤ 20 层；单个字符串 ≤ 100KB
- 菜品引用的 `/v1/kitchen-media/<uuid>` 必须属于本厨房

#### 同步协议（小程序 `services/sync.js` 与 `agent/` 都遵循）

1. `GET state` 拿到 `revision` 和 `data`
2. 以本地记录的「上次同步快照」为 base，对 base / 本地 / 服务器做三方合并：双方都没改取服务器、只有一方改取改的那方、同一字段双方都改记为冲突（由用户选择）
3. 合并结果与服务器相同则完成；不同则 `PUT expectedRevision=<第 1 步的 revision>`；409 则回到第 1 步重试（最多 3 次）
4. 成功后把 PUT 返回的 `data` 记为新的 base

比较快照时忽略对象键序（服务端 JSONB 会重排键）。

### 通知

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/v1/notifications` | 收到的通知（最近 30 条）→ `{"notifications":[...],"unreadCount"}` |
| POST | `/v1/notifications` | 发通知给搭档。body `{"kind":"menu_ready","date":"YYYY-MM-DD","dishNames":["..."]}` 或 `{"kind":"pick_reminder"}` 或 `{"kind":"plan_reminder","dishNames":["提醒文案"]}` |
| PUT | `/v1/notifications/read` | 全部标为已读 → 204 |

规则：`menu_ready` 只能由 `member`（点菜主力）发给 `owner`；`pick_reminder` 只能由 `owner` 发；`plan_reminder` 双向。`menu_ready` 需要日期和 1–20 道菜；`plan_reminder` 一条 ≤ 60 字。创建成功后若配置了订阅模板会尝试发微信订阅消息，结果在返回的 `pushSent`。

通知对象：`{ "id","kind","date","dishNames","senderNickname","isRead","pushSent","createdAt" }`。

### 个人资料

| 方法 | 路径 | 说明 |
|---|---|---|
| PUT | `/v1/users/me/profile` | `{"nickname","avatarData":"<base64, 可选>","avatarContentType":"image/jpeg默认"}`，昵称 1–40 字，头像 ≤ 2MB → 204 |
| GET | `/v1/users/{id}/avatar` | 头像图片；没有则 404。`Cache-Control: public, max-age=300` |

### curl 示例

```bash
# 令牌：手机登录得到，或 docker exec xiguifei-kitchen-api-1 xiguifei-kitchen-api token -user <uuid>
H="authorization: Bearer $TOKEN"
curl -s -H "$H" https://glup.top/v1/kitchens
curl -s -H "$H" https://glup.top/v1/kitchens/<kitchenId>/state
# 写入：expectedRevision 必须等于刚才读到的 revision
curl -s -X PUT -H "$H" -H 'content-type: application/json' \
  -d "{\"expectedRevision\":$REV,\"data\":$(jq '.data' state.json)}" https://glup.top/v1/kitchens/<kitchenId>/state
```

不想手写快照的话，用 [agent.md](agent.md) 里的 CLI / MCP，它们按业务语义操作（建计划、加行程、排菜……）并自动处理版本与合并。

---

<!-- source: docs/agent.md -->
## 3. 让 agent 操作数据（CLI · MCP · Skill）

`agent/` 把「读写共享数据」封装成 46 个业务操作（`agent/ops.js`），**CLI** 和 **MCP** 共用同一份定义；两者都直接复用小程序的 `services/*`（校验、id 生成、动态记录与手机端完全一致），并通过同一个同步客户端做三方合并 + 版本 CAS 写入服务器。每次写操作：拉最新 → 修改 → 推送，几秒后同步到两位成员的手机。

```
agent/config.js   读环境变量 / ~/.config/xiguifei-kitchen/agent.json
agent/kitchen.js  用内存 wx 垫片跑小程序 services + sync（不保留本地副本）
agent/ops.js      所有操作：名称、说明、zod 参数、执行函数
agent/cli.js      命令行（pi 用）
agent/mcp.js      MCP stdio 服务（Claude Code / Cursor 等用）
skills/xiguifei-kitchen/SKILL.md   给 agent 看的用法指南
```

### 1. 签发令牌并配置

```bash
# 数据令牌只能读写共享数据，不能改账号 / 厨房设置（服务器容器里已有 JWT_SECRET）
ssh root@glup.top docker exec xiguifei-kitchen-api-1 xiguifei-kitchen-api token -user 48a5015e-deff-4298-a601-8710eba337e3 -days 365
node agent/cli.js config --token <令牌> --kitchenId 535b3b83-16d1-46e7-92f4-ba00553fb75c --userId 48a5015e-deff-4298-a601-8710eba337e3
node agent/cli.js overview        # 验证
```

- `userId` 是 agent 以谁的身份写入（这里是做饭主力 Kwok，`me`=他，`partner`=另一位）；`kitchenId` 见 `GET /v1/kitchens`
- 本地后端：加 `--apiUrl http://127.0.0.1:8787`
- 也可以不用配置文件，设置环境变量 `KITCHEN_API_URL` `KITCHEN_API_TOKEN` `KITCHEN_ID` `KITCHEN_USER_ID`
- 配置文件权限 600；令牌等同该用户的数据读写权，不要提交进仓库或贴到聊天里

### 2. CLI

```bash
node agent/cli.js list                     # 全部操作，带 * 的是写入
node agent/cli.js <操作> --参数 值 ...       # 数组写 a,b 或 '["a","b"]'；布尔 --done true / --done
node agent/cli.js <操作> --json '{"planId":"...","title":"..."}'
```

输出 JSON；写入成功时 stderr 打印服务器 revision。

### 3. MCP

```bash
node agent/mcp.js      # stdio
```

Claude Code：`claude mcp add xiguifei-kitchen -- node /Users/bytedance/code/personal/xiguifei-kitchen-miniprogram/agent/mcp.js`
Cursor `.cursor/mcp.json`：

```json
{ "mcpServers": { "xiguifei-kitchen": { "command": "node", "args": ["/Users/bytedance/code/personal/xiguifei-kitchen-miniprogram/agent/mcp.js"] } } }
```

工具名 = CLI 操作名，参数相同，返回 JSON 文本；`readOnlyHint` 标注只读工具。pi 本身不内置 MCP，用 CLI + skill 即可。

### 4. Skill

`skills/xiguifei-kitchen/SKILL.md` 已软链到 `~/.agents/skills/xiguifei-kitchen`，pi 会自动发现；在仓库里工作时 `.agents/skills` 也会被识别。内容：配置、CLI 用法、操作速查、数据约定、典型流程（补录出行 / 规划旅行 / 排菜单 / 补冰箱）、注意事项。

### 5. 操作清单

| 领域 | 只读 | 写入 |
|---|---|---|
| 总览 | `overview` `state_get` | — |
| 计划 | `plans_list` `plan_get` | `plan_create` `plan_update` `plan_set_status` `plan_delete` `plan_add_block` `plan_update_block` `plan_move_block` `plan_remove_block` `plan_add_item` `plan_toggle_item` `plan_add_day` `plan_add_booking` `plan_toggle_booking` `plan_add_budget` `plan_toggle_budget` `plan_add_form` `plan_add_question` `plan_answer` `plan_update_entry` `plan_remove_entry` |
| 愿望 | `wishes_list` | `wish_add` `wish_update` `wish_like` `wish_schedule` `wish_convert` `wish_delete` |
| 菜品 | `categories_list` `dishes_list` `history_list` | `categories_add` `dish_add` `dish_update` `dish_delete` `dish_schedule` `meal_complete` `meal_undo` |
| 冰箱 | `inventory_list` | `inventory_add` `inventory_update` `inventory_delete` |
| 动态 | `activities_list` | — |

参数细节以 `node agent/cli.js list` 或各工具的 inputSchema 为准。快照字段含义见 [api.md](api.md#共享数据同步)。

---

