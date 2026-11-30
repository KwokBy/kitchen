---
name: xiguifei-kitchen
description: 操作「熹贵妃的小厨房」两人共享数据（计划/行程、愿望、菜品菜单、冰箱、吃饭记录）。当用户要记录或查询一起做的事、补录已完成的出行、规划旅行（行程/预订/待办/物资/预算/问卷）、管理愿望、排菜单、记做饭、查冰箱存货时使用。通过 CLI 或 MCP 直接读写服务器，改动会实时同步到两位成员的手机。
---

# 熹贵妃的小厨房 · 数据操作

仓库：`/Users/bytedance/code/personal/xiguifei-kitchen-miniprogram`（下文用 `$REPO` 表示）。
所有能力都在 `agent/ops.js` 里定义一次，同时暴露为 **CLI**（pi 用这个）和 **MCP**（Claude Code / Cursor 等）。

## 0. 前置：配置一次

```bash
# 1) 在服务器上签发只能读写厨房数据的 agent 令牌（不能改账号/厨房设置）
ssh root@glup.top docker exec xiguifei-kitchen-api-1 xiguifei-kitchen-api token -user 48a5015e-deff-4298-a601-8710eba337e3 -days 365
# 2) 写入本机配置（~/.config/xiguifei-kitchen/agent.json，权限 600）
node $REPO/agent/cli.js config --token <令牌> --kitchenId 535b3b83-16d1-46e7-92f4-ba00553fb75c --userId 48a5015e-deff-4298-a601-8710eba337e3
# 3) 验证
node $REPO/agent/cli.js overview
```

命令里的两个 id 就是线上厨房：`kitchenId` 是厨房，`userId` 是做饭主力 Kwok（agent 以他的身份写入，所以「我」= 他，「搭档」= 另一位）。
本地开发服务器把 `--apiUrl http://127.0.0.1:8787` 加上即可。

## 1. CLI 用法（pi）

```bash
node $REPO/agent/cli.js list                                   # 全部操作；带 * 的是写入
node $REPO/agent/cli.js <操作> --参数 值 ...                     # 标量直接写；数组写 '["a","b"]' 或 a,b；布尔写 --done true 或省略值
node $REPO/agent/cli.js <操作> --json '{"planId":"...","title":"..."}'   # 一次传全部参数
```

输出是 JSON；写入成功时 stderr 会打印服务器 revision。参数名、类型、是否必填以 `list` 为准（也可看 `$REPO/docs/api.md` 的「Agent 操作」一节）。

## 2. 操作速查

| 领域 | 只读 | 写入 |
|---|---|---|
| 总览 | `overview`（今日、成员、数量、最近计划、快过期食材）、`state_get`（原始快照） | — |
| 计划 | `plans_list --status active\|done\|all --type travel...`、`plan_get --planId` | `plan_create`、`plan_update`、`plan_set_status --done`、`plan_delete`、`plan_add_block`、`plan_update_block`、`plan_move_block --direction up\|down`、`plan_remove_block`、`plan_add_item`、`plan_toggle_item`、`plan_add_day`、`plan_add_booking`、`plan_toggle_booking`、`plan_add_budget`、`plan_toggle_budget`、`plan_add_form`、`plan_add_question`、`plan_answer`、`plan_update_entry`、`plan_remove_entry` |
| 愿望 | `wishes_list --filter all\|me\|partner\|both` | `wish_add`、`wish_update`、`wish_like`、`wish_schedule`、`wish_convert`、`wish_delete` |
| 菜品 | `categories_list`、`dishes_list [--date]`、`history_list` | `categories_add`、`dish_add`、`dish_update`、`dish_delete`、`dish_schedule`、`meal_complete`、`meal_undo` |
| 冰箱 | `inventory_list`（按到期排序，含 daysLeft） | `inventory_add`、`inventory_update`、`inventory_delete` |
| 动态 | `activities_list` | — |

## 3. 数据约定

- 日期一律 `YYYY-MM-DD`；时间范围用 `startDate` / `endDate`（同一天两者相同）。
- 计划类型 `travel` 旅行 / `life` 生活 / `anniversary` 纪念日 / `custom` 自定义（可选，默认 custom）；状态 `active` 进行中 / `done` 已完成；开始 / 结束日期都可选。
- **计划是板块化的**：`plan.blocks` 是一个有序数组，每个板块 `{id, kind, title}`，可随意增删、改名、排序，同一种可以有多个。`kind`：`notes` 笔记（`body` 自由文本）、`list` 清单（`items[]`：title/done/owner/dueDate/note，待办 / 物资 / 购物都用它）、`itinerary` 行程（`days[]`：date/city/title/traffic/stay/scenes，按日期自动排 day）、`bookings` 预订（`items[]`：title/typeLabel/subtitle/date/endDate/status/amount/note）、`budget` 预算（`entries[]`：name/amount/paid，总额自动算）、`form` 问卷（`questions[]`：label/type text|choice/options/answer）。
- `plan_add_item / add_day / add_booking / add_budget` 不传 `blockId` 时会用第一个对应类型的板块，没有就自动新建一个。
- 菜品 `category` 必须在 `categories_list` 里；`ingredients` 是「名称 数量」字符串数组，`meal_complete` 会据此扣冰箱。
- 每个写操作都是：拉最新 → 改 → 推送（服务端版本 CAS，冲突会报错而不是覆盖）。写入立刻同步到两人手机。

## 4. 典型流程

**补录一次已完成的出行**（用户口头描述 → 结构化）：
```bash
P=$(node $REPO/agent/cli.js plan_create --title "清远长隆一日游" --type travel --startDate 2026-11-21 --endDate 2026-11-21 --note "当天往返" | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
node $REPO/agent/cli.js plan_add_day --planId $P --date 2026-11-21 --city "广州 ⇄ 清远" --title "清远长隆玩一天" --scenes 清远长隆
node $REPO/agent/cli.js plan_add_booking --planId $P --title "门票" --typeLabel 门票 --date 2026-11-21   # 金额不确定就不写
node $REPO/agent/cli.js plan_add_block --planId $P --kind notes --title "记得的事" --body "人很多，下次早点出门"
node $REPO/agent/cli.js plan_set_status --planId $P --done true     # 自动记一条「完成啦」动态
```
**规划一次旅行 / 一件事**：`plan_create` → 行程 `plan_add_day`（自动建行程板块）→ 住宿 / 机票 / 租车 `plan_add_booking` → 要准备的 `plan_add_item`（清单）→ 想问对方的问题 `plan_add_form` + `plan_add_question` → 预算 `plan_add_budget`。用户的零散想法用 `plan_add_block --kind notes` 记成笔记；觉得默认板块名不顺手就 `plan_update_block --title` 改掉，顺序不对 `plan_move_block`。
**排菜单 / 记做饭**：`dishes_list` 看想吃什么 → `dish_schedule --dishId --date` → 做完 `meal_complete --date --dishIds`（自动写历史、扣冰箱）。
**补冰箱**：`inventory_list` 看快过期的 → `inventory_add` / `inventory_update` / `inventory_delete`。

## 5. MCP（给支持 MCP 的客户端）

```bash
node $REPO/agent/mcp.js     # stdio；工具名与 CLI 操作一一对应，参数相同，返回 JSON 文本
```
Claude Code：`claude mcp add xiguifei-kitchen -- node /Users/bytedance/code/personal/xiguifei-kitchen-miniprogram/agent/mcp.js`
Cursor（`.cursor/mcp.json`）：`{"mcpServers":{"xiguifei-kitchen":{"command":"node","args":["/Users/bytedance/code/personal/xiguifei-kitchen-miniprogram/agent/mcp.js"]}}}`
配置同样读 `~/.config/xiguifei-kitchen/agent.json` 或环境变量 `KITCHEN_API_URL / KITCHEN_API_TOKEN / KITCHEN_ID / KITCHEN_USER_ID`。

## 6. 注意

- 不要编造金额、订单号、时间；用户没说的就留空，宁可少写。
- `plan_delete` / `dish_delete` / `wish_delete` 不可恢复，删前确认。
- 出错信息会原样返回业务校验文案（如「结束日期不能早于开始日期」「菜品大类不存在」），按提示改参数重试即可。
- 后端接口细节、本地启动与部署见 `$REPO/docs/api.md`、`$REPO/docs/setup.md`。
