# 熹贵妃的小厨房

两个人一起点菜、安排菜单、管理冰箱存货的微信小程序 MVP。

## 当前范围

- 首页：查看当天菜单、下一项计划和最近动态。
- 厨房：今日 / 菜单 / 冰箱；菜品可新增、编辑、删除和安排日期，全部日期可回看已完成菜单。
- 计划：可从空计划开始，维护标题、类型、日期、备注，以及行程、待办、物资、预订、预算、问卷和问题；支持删除计划。
- 愿望：可新增、编辑、删除、标记归属并转为计划，全部视图保留无人标记的愿望。
- 计划不内置任何示例行程：名称之外全部可选，内容由可自由增删、改名、排序的板块组成（笔记 / 清单 / 行程 / 预订 / 预算 / 问卷，同一种可有多个）。
- 冰箱：记录存货数量、到期时间，并优先提示快到期食材。
- 我的：设置两个人的身份、菜品大类、新建厨房、分享或输入 6 位邀请码。
- 后端：Go API 负责微信登录、共享厨房和成员关系，并把菜品、计划等共享数据同步到 PostgreSQL。

## 技术结构

```text
miniprogram/   原生微信小程序
backend/       Go API（net/http + pgx），启动时自动跑 migrations/
agent/         CLI + MCP：让 AI agent 按业务语义读写共享数据（复用小程序 services 层）
skills/        xiguifei-kitchen skill（pi / Claude 等按需加载）
deploy/        release.sh 一键发布后端到服务器
docker-compose.yml
```

没有使用微信云开发或云托管。正式环境由你的服务器提供 API 和 PostgreSQL。

更多文档：[启动与部署](docs/setup.md) · [API](docs/api.md) · [让 agent 操作数据（CLI / MCP / Skill）](docs/agent.md)

## 开发与测试
```bash
npm install          # 安装 jest 与 miniprogram-automator
npm run test:unit    # 单元测试：工具函数 / services / 编辑及迁移回归
npm run test:e2e     # E2E：驱动微信开发者工具验证页面和增删改流程
go test ./backend          # 后端单元测试：快照校验 / 图片校验 / 迁移布局
npm run test:backend       # 后端集成测试：启动 Go 服务，在本地 PostgreSQL 验证同步、冲突与图片
psql -d postgres -f tests/backend/notifications-migration.sql # 仅本地测试库，事务结束回滚
```
E2E 依赖本机微信开发者工具已登录并开启服务端口（CLI 可用）。测试会在系统临时目录创建独立游客项目，使用本地模式与测试数据，不写入正式 AppID 的缓存；截图目录会打印在测试输出中。
## 先看小程序 UI

1. 安装微信开发者工具。
2. 导入当前目录，确认 `project.config.json` 中的小程序 AppID。
3. `miniprogram/config/env.js` 保持 `backendMode: 'local'`。
4. 编译即可。此模式的数据只保存在开发者工具本地缓存中，方便先确认交互和视觉。

## 启动 Go 后端

完整步骤（Docker、服务器发布与回滚、常见问题）见 [docs/setup.md](docs/setup.md)。

先创建配置：

```bash
cp backend/.env.example backend/.env
```

在 `backend/.env` 中填写小程序 AppID、AppSecret 和随机的 JWT_SECRET。AppSecret 只放在服务器，不要写进小程序代码。

有 Docker 时：

```bash
docker compose up --build
```

没有 Docker 时，先准备 PostgreSQL 并修改 `DATABASE_URL`，然后：

```bash
cd backend
go run .
```

检查服务：

```bash
curl http://127.0.0.1:8787/healthz
```

## 让小程序连接后端

修改 `miniprogram/config/env.js`：

```js
module.exports = {
  backendMode: 'rust',
  apiBaseUrl: 'https://你的接口域名'
};
```

本地联调可以暂时使用局域网 HTTP 地址，并在微信开发者工具中关闭“校验合法域名”。真机和正式版本需要：

- 为 API 配置 HTTPS；
- 在微信公众平台将域名加入 `request` 合法域名；
- 服务器环境变量中使用正式的小程序 AppID 和 AppSecret。

## API

完整说明见 [docs/api.md](docs/api.md)。要点：
- `GET /healthz`
- `POST /v1/auth/wechat`：用 `wx.login()` 的 code 换取应用 JWT。
- `POST /v1/kitchens`：创建厨房并生成邀请码。
- `POST /v1/kitchens/join`：通过邀请码加入厨房。

菜品（含图片路径）、菜单、冰箱、菜篮子、计划、愿望和动态默认保存在当前设备的 `wx` 本地缓存中；连接后端后通过 `GET/PUT /v1/kitchens/{id}/state` 在成员之间同步，首次连接时由用户选择「导入本机数据」或「使用服务器数据」。

## 让 AI agent 操作数据

```bash
node agent/cli.js list                                  # 46 个操作：建计划 / 加行程 / 排菜 / 记做饭 / 补冰箱……
node agent/cli.js overview
node agent/cli.js plan_create --title "周末看海" --type travel --startDate 2026-12-05 --endDate 2026-12-06
node agent/mcp.js                                       # MCP stdio，给 Claude Code / Cursor 等
```

配置、令牌签发与 skill 说明见 [docs/agent.md](docs/agent.md)。

## 发布注意

Git 推送不等于微信小程序发布或后端部署。数据库迁移由服务启动时自动执行（沿用 SQLx 的 `_sqlx_migrations` 表记录版本），发布前应备份数据库，并验证成员间提醒、微信订阅推送与共享数据同步。

本轮功能检查、验证边界与剩余事项见 [docs/release-review.md](docs/release-review.md)。
