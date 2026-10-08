# 熹贵妃的小厨房

两个人一起点菜、安排菜单、管理冰箱存货的微信小程序 MVP。

## 当前范围

- 首页：查看当天菜单、下一项计划和最近动态。
- 厨房：今日 / 菜单 / 冰箱；菜品可新增、编辑、删除和安排日期，全部日期可回看已完成菜单。
- 计划：可从空计划开始，维护标题、类型、日期、备注，以及行程、待办、物资、预订、预算、问卷和问题；支持删除计划。
- 愿望：可新增、编辑、删除、标记归属并转为计划，全部视图保留无人标记的愿望。
- 新疆行程是新建时显式选择的可编辑副本，不自动覆盖已有计划；普通生活计划不再自动植入搬家任务。
- 冰箱：记录存货数量、到期时间，并优先提示快到期食材。
- 我的：设置两个人的身份、菜品大类、新建厨房、分享或输入 6 位邀请码。
- 后端：Rust API 负责微信登录、共享厨房和成员关系；数据存 PostgreSQL。

## 技术结构

```text
miniprogram/   原生微信小程序
backend/       Rust + Axum + SQLx API
docker-compose.yml
```

没有使用微信云开发或云托管。正式环境由你的服务器提供 API 和 PostgreSQL。

## 开发与测试
```bash
npm install          # 安装 jest 与 miniprogram-automator
npm run test:unit    # 单元测试：工具函数 / services / 编辑及迁移回归
npm run test:e2e     # E2E：驱动微信开发者工具验证页面和增删改流程
cargo test --manifest-path backend/Cargo.toml
psql -d postgres -f tests/backend/notifications-migration.sql # 仅本地测试库，事务结束回滚
```
E2E 依赖本机微信开发者工具已登录并开启服务端口（CLI 可用）。测试会在系统临时目录创建独立游客项目，使用本地模式与测试数据，不写入正式 AppID 的缓存；截图目录会打印在测试输出中。
## 先看小程序 UI

1. 安装微信开发者工具。
2. 导入当前目录，确认 `project.config.json` 中的小程序 AppID。
3. `miniprogram/config/env.js` 保持 `backendMode: 'local'`。
4. 编译即可。此模式的数据只保存在开发者工具本地缓存中，方便先确认交互和视觉。

## 启动 Rust 后端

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
cargo run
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

- `GET /healthz`
- `POST /v1/auth/wechat`：用 `wx.login()` 的 code 换取应用 JWT。
- `POST /v1/kitchens`：创建厨房并生成邀请码。
- `POST /v1/kitchens/join`：通过邀请码加入厨房。

菜品（含图片路径）、菜单、冰箱、菜篮子、计划、愿望和动态均保存在当前设备的 `wx` 本地缓存中，尚未同步到共享数据库。绑定同一厨房不会自动同步这些数据；服务器目前没有菜品查询或配图写入接口，不能通过修改数据库为手机端菜品直接补图。

## 发布注意

Git 推送不等于微信小程序发布或后端部署。计划提醒依赖后端部署并运行 `0006_plan_reminders.sql` 迁移，放宽 `kitchen_notifications.kind` 的合法值；服务启动时 SQLx 自动执行迁移。发布前应备份数据库，并验证成员间提醒与微信订阅推送。

本轮功能检查、验证边界与剩余事项见 [docs/release-review.md](docs/release-review.md)。
