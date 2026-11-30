# 启动与部署

后端是 Go（`backend/`，net/http + pgx），数据存 PostgreSQL；小程序是原生微信小程序（`miniprogram/`）；`agent/` 是给 AI agent 用的 CLI / MCP。没有云开发、没有云托管。

```text
miniprogram/   原生微信小程序
backend/       Go API（启动时自动跑 migrations/）
agent/         CLI + MCP，复用小程序 services 层操作共享数据
skills/        xiguifei-kitchen skill（pi / Claude 等按需加载）
deploy/        release.sh 发布脚本，ensure-proxy-egress.sh 服务器 iptables
docker-compose.yml   postgres + api + 对外 proxy（服务器用）
```

## 1. 本地启动后端（不用 Docker）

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

### Docker 方式

```bash
docker compose up --build      # postgres(127.0.0.1:5433) + api(172.25.0.1:8787) + 对外 proxy(8787)
```

## 2. 让小程序连后端

`miniprogram/config/env.js`：

```js
backendMode: 'local'  // 不连后端，数据只在开发者工具缓存；先看交互用这个
backendMode: 'rust'   // 走 HTTP 后端（名字是历史遗留，与语言无关）
apiBaseUrl: 'http://127.0.0.1:8787'   // 本地联调：开发者工具里关闭「校验合法域名」
apiBaseUrl: 'https://glup.top'        // 线上：需在公众平台加入 request/downloadFile 合法域名
```

连接后端后，菜品 / 计划 / 愿望 / 冰箱会在成员间同步（见 [api.md](api.md)「共享数据同步」）。第一次连接时「我的」页会让用户选择「合并并上传本机数据」或「使用服务器数据」，旧数据保留在本机 `kitchen-legacy:*` 备份里。

## 3. 测试

```bash
npm install
npm run test:unit        # 小程序 services / 工具函数（jest，70 个）
npm run test:backend     # 启动 Go 二进制，在本地 PostgreSQL 临时库里验证同步/冲突/图片（8 项；需 go build 与 psql/createdb）
npm run test:e2e         # 驱动微信开发者工具（需已登录、开服务端口；用独立临时游客项目，不碰真实数据）
go test ./backend        # Go 单测：快照校验、图片校验、迁移布局、令牌范围
```

## 4. 发布后端到服务器（glup.top）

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

## 5. 签发 agent 令牌

```bash
# 在服务器上（容器里已有 JWT_SECRET）：
docker exec xiguifei-kitchen-api-1 xiguifei-kitchen-api token -user <userId> -days 365
```

默认 `-scope kitchen-data`：只能读写共享数据和图片，不能改账号 / 厨房设置。`-scope ""` 则是和手机登录等价的完整令牌。详见 [agent.md](agent.md)。

## 6. 常见问题

- **登录返回「服务暂时不可用」**：后端调不通 `api.weixin.qq.com`。服务器曾用 mihomo 透明代理，节点失效时会出现，现已删除并直连；若复现，`curl https://api.weixin.qq.com/sns/jscode2session?...` 看是否 200。
- **重置 AppSecret**：公众平台重置后更新服务器 `/opt/xiguifei-kitchen/backend/.env` 和本地 `backend/.env`，然后 `docker compose up -d api`。
- **修改 JWT_SECRET** 会让所有手机登录和 agent 令牌失效（手机会提示「登录已过期」，重新登录即可）。
