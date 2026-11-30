# API 文档

- 线上：`https://glup.top`；本地：`http://127.0.0.1:8787`
- 全部 JSON；请求与响应字段都是 camelCase
- 错误统一返回 `{"message": "..."}`；状态码：400 参数错误 / 401 未登录或令牌无效 / 403 无权限 / 404 不存在 / 409 版本冲突或「只能有一个厨房」/ 413 请求体过大 / 500 「服务暂时不可用」
- 提取器层面的错误（JSON 格式不对、字段类型不对、路径参数不是 UUID）返回 text/plain，状态码 400 / 422

## 鉴权

除 `GET /healthz` 外都要 `Authorization: Bearer <JWT>`（HS256，claims：`sub` 用户 uuid、`iat`、`exp`、可选 `scope`）。

| 令牌 | 来源 | 可访问 |
|---|---|---|
| 账号令牌（30 天） | `POST /v1/auth/wechat` | 全部接口 |
| 数据令牌（`scope=kitchen-data`，默认 365 天） | `xiguifei-kitchen-api token -user <uuid>` | 仅 `GET /v1/kitchens`、`/v1/kitchens/{id}/state`、`/v1/kitchens/{id}/media`、`/v1/kitchen-media/{id}`；其他接口 403「该令牌只能访问厨房数据」 |

## 健康检查

`GET /healthz` → `200 ok`（text/plain）

## 登录

`POST /v1/auth/wechat`　`{"code": "<wx.login 的 code>"}`

→ `{"token": "...", "user": {"id": "<uuid>"}}`。服务端调微信 `jscode2session` 换 openid，按 openid 新建或复用用户。code 为空或超长 400；微信拒绝 400「微信登录失败，请重新尝试」。

## 厨房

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

## 共享数据同步

两人共享的七类数据以一个 JSONB 快照存放在服务端，客户端整体读写，用版本号做乐观并发。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/v1/kitchens/{id}/state` | 读快照 → `{"kitchenId","revision","data"}`；从未写过时 `revision=0, data=null` |
| PUT | `/v1/kitchens/{id}/state` | 写快照。body `{"expectedRevision": <读到的 revision>, "data": {...}}` → 返回新的 `revision`；版本不匹配 409「厨房数据已更新，请合并后重试」 |
| POST | `/v1/kitchens/{id}/media` | 上传菜品照片。body `{"contentType":"image/png|jpeg|webp","data":"<base64>"}`，≤ 2MB，按文件头校验 → `{"path": "/v1/kitchen-media/<uuid>"}` |
| GET | `/v1/kitchen-media/{uuid}` | 下载照片（需是该厨房成员）|

非成员访问 403；PUT 的 body 不允许有 `expectedRevision` / `data` 以外的字段。

### 快照结构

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

### 服务端校验（PUT 时）

- 七个键必须齐全且只能是这七个（不能夹带账号字段）；每个都是数组，单类 ≤ 10000 条，`id` 非空字符串 ≤ 256 且同类唯一（`categories` 是字符串数组）
- 菜品：`name` 非空；`category` 非空；`image` 必须以 `/assets/`、`/v1/kitchen-media/` 或 `https://` 开头（设备本地路径会被拒）；`ingredients` / `planDates` / `wantedBy` / `doneDates` 必须是字符串数组
- 计划：`title` `type` `status` 非空；`blocks` 若存在必须是数组且每个板块 `kind` ∈ notes / list / itinerary / bookings / budget / form。板块内部结构由客户端定义，服务端只靠下面的通用规则兜底
- 愿望 `title` 非空、`wantedBy` 字符串数组；冰箱 `name` / `quantity` 非空
- 全树：`owner` / `actor` 只能是 `owner` / `member`；`wantedBy` 元素同理；嵌套数组内 `id` 唯一且非空；键名不得为 `__proto__` / `prototype` / `constructor`；嵌套 ≤ 20 层；单个字符串 ≤ 100KB
- 菜品引用的 `/v1/kitchen-media/<uuid>` 必须属于本厨房

### 同步协议（小程序 `services/sync.js` 与 `agent/` 都遵循）

1. `GET state` 拿到 `revision` 和 `data`
2. 以本地记录的「上次同步快照」为 base，对 base / 本地 / 服务器做三方合并：双方都没改取服务器、只有一方改取改的那方、同一字段双方都改记为冲突（由用户选择）
3. 合并结果与服务器相同则完成；不同则 `PUT expectedRevision=<第 1 步的 revision>`；409 则回到第 1 步重试（最多 3 次）
4. 成功后把 PUT 返回的 `data` 记为新的 base

比较快照时忽略对象键序（服务端 JSONB 会重排键）。

## 通知

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/v1/notifications` | 收到的通知（最近 30 条）→ `{"notifications":[...],"unreadCount"}` |
| POST | `/v1/notifications` | 发通知给搭档。body `{"kind":"menu_ready","date":"YYYY-MM-DD","dishNames":["..."]}` 或 `{"kind":"pick_reminder"}` 或 `{"kind":"plan_reminder","dishNames":["提醒文案"]}` |
| PUT | `/v1/notifications/read` | 全部标为已读 → 204 |

规则：`menu_ready` 只能由 `member`（点菜主力）发给 `owner`；`pick_reminder` 只能由 `owner` 发；`plan_reminder` 双向。`menu_ready` 需要日期和 1–20 道菜；`plan_reminder` 一条 ≤ 60 字。创建成功后若配置了订阅模板会尝试发微信订阅消息，结果在返回的 `pushSent`。

通知对象：`{ "id","kind","date","dishNames","senderNickname","isRead","pushSent","createdAt" }`。

## 个人资料

| 方法 | 路径 | 说明 |
|---|---|---|
| PUT | `/v1/users/me/profile` | `{"nickname","avatarData":"<base64, 可选>","avatarContentType":"image/jpeg默认"}`，昵称 1–40 字，头像 ≤ 2MB → 204 |
| GET | `/v1/users/{id}/avatar` | 头像图片；没有则 404。`Cache-Control: public, max-age=300` |

## curl 示例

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
