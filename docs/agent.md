# 让 agent 操作厨房数据（CLI · MCP · Skill）

`agent/` 把「读写共享数据」封装成 46 个业务操作（`agent/ops.js`），**CLI** 和 **MCP** 共用同一份定义；两者都直接复用小程序的 `services/*`（校验、id 生成、动态记录与手机端完全一致），并通过同一个同步客户端做三方合并 + 版本 CAS 写入服务器。每次写操作：拉最新 → 修改 → 推送，几秒后同步到两位成员的手机。

```
agent/config.js   读环境变量 / ~/.config/xiguifei-kitchen/agent.json
agent/kitchen.js  用内存 wx 垫片跑小程序 services + sync（不保留本地副本）
agent/ops.js      所有操作：名称、说明、zod 参数、执行函数
agent/cli.js      命令行（pi 用）
agent/mcp.js      MCP stdio 服务（Claude Code / Cursor 等用）
skills/xiguifei-kitchen/SKILL.md   给 agent 看的用法指南
```

## 1. 签发令牌并配置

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

## 2. CLI

```bash
node agent/cli.js list                     # 全部操作，带 * 的是写入
node agent/cli.js <操作> --参数 值 ...       # 数组写 a,b 或 '["a","b"]'；布尔 --done true / --done
node agent/cli.js <操作> --json '{"planId":"...","title":"..."}'
```

输出 JSON；写入成功时 stderr 打印服务器 revision。

## 3. MCP

```bash
node agent/mcp.js      # stdio
```

Claude Code：`claude mcp add xiguifei-kitchen -- node /Users/bytedance/code/personal/xiguifei-kitchen-miniprogram/agent/mcp.js`
Cursor `.cursor/mcp.json`：

```json
{ "mcpServers": { "xiguifei-kitchen": { "command": "node", "args": ["/Users/bytedance/code/personal/xiguifei-kitchen-miniprogram/agent/mcp.js"] } } }
```

工具名 = CLI 操作名，参数相同，返回 JSON 文本；`readOnlyHint` 标注只读工具。pi 本身不内置 MCP，用 CLI + skill 即可。

## 4. Skill

`skills/xiguifei-kitchen/SKILL.md` 已软链到 `~/.agents/skills/xiguifei-kitchen`，pi 会自动发现；在仓库里工作时 `.agents/skills` 也会被识别。内容：配置、CLI 用法、操作速查、数据约定、典型流程（补录出行 / 规划旅行 / 排菜单 / 补冰箱）、注意事项。

## 5. 操作清单

| 领域 | 只读 | 写入 |
|---|---|---|
| 总览 | `overview` `state_get` | — |
| 计划 | `plans_list` `plan_get` | `plan_create` `plan_update` `plan_set_status` `plan_delete` `plan_add_block` `plan_update_block` `plan_move_block` `plan_remove_block` `plan_add_item` `plan_toggle_item` `plan_add_day` `plan_add_booking` `plan_toggle_booking` `plan_add_budget` `plan_toggle_budget` `plan_add_form` `plan_add_question` `plan_answer` `plan_update_entry` `plan_remove_entry` |
| 愿望 | `wishes_list` | `wish_add` `wish_update` `wish_like` `wish_schedule` `wish_convert` `wish_delete` |
| 菜品 | `categories_list` `dishes_list` `history_list` | `categories_add` `dish_add` `dish_update` `dish_delete` `dish_schedule` `meal_complete` `meal_undo` |
| 冰箱 | `inventory_list` | `inventory_add` `inventory_update` `inventory_delete` |
| 动态 | `activities_list` | — |

参数细节以 `node agent/cli.js list` 或各工具的 inputSchema 为准。快照字段含义见 [api.md](api.md#共享数据同步)。
