# tg-watchbot-verify

配合 [u1ra/tg-watchbot](https://github.com/u1ra/tg-watchbot) 使用的 Telegram Mini App 验证页面，基于 **Cloudflare Workers + Static Assets**。

<p align="center">
  <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify">
    <img src="https://deploy.workers.cloudflare.com/button" alt="部署验证页面">
  </a>
</p>

> **推荐使用 Cloudflare Workers 部署。** 本项目既有静态页面，也有动态配置注入和验证请求代理；Workers Static Assets 可以在同一个 Worker 中托管资源及处理 API 路由。仓库同时提供独立 Siteverify Worker，无需另开仓库。

验证链路：

```text
Telegram 验证按钮
  → Cloudflare Worker /verify/telegram
  → Turnstile 获取一次性 token
  → Cloudflare Worker /api/verify/turnstile
  → tg-watchbot /api/verify/turnstile
  → Siteverify Worker
  → Telegram 算数题
```

本 Worker 只托管界面并将验证请求转发到固定的 tg-watchbot 地址。Telegram `initData` 验签、nonce 防重放、Turnstile 服务端校验和算数题状态仍由 tg-watchbot 负责。

## 部署实践总结（脱敏）

下面是一次完整部署沟通整理，所有域名均为示例，未包含真实 IP、域名、账号、Tunnel 令牌、sitekey 或 secret。

### 最终架构

```text
Telegram Mini App
  → https://verify.example.com
      验证页面 Worker：展示 Turnstile，并代理固定验证接口
  → https://bot-api.example.com
      Cloudflare Tunnel 公网 hostname
  → http://127.0.0.1:8765
      VPS 上的 tg-watchbot
  → https://siteverify.example.workers.dev
      独立 Siteverify Worker：安全保存 Turnstile secret
  → Cloudflare Turnstile Siteverify
  → tg-watchbot 发送 Telegram 算数题
```

这里选择 **Workers + Static Assets**，而不是纯 Pages，是因为验证页不仅包含静态资源，还需要运行时变量注入、动态路由和到 tg-watchbot 的请求代理。两个 Worker 可以放在同一个仓库中独立部署，不需要维护两套源码仓库。

### 三个地址不要混用

| 地址 | 脱敏示例 | 用途 |
| --- | --- | --- |
| 验证页面 Worker | `https://verify.example.com` | Telegram Mini App 公网地址，也是 Turnstile token 的 hostname |
| tg-watchbot Tunnel | `https://bot-api.example.com` | 填入验证页面 Worker 的 `TG_WATCHBOT_ORIGIN` |
| Siteverify Worker | `https://siteverify.example.workers.dev` | 填入 tg-watchbot 的“Spin Siteverify Worker 地址” |

生产部署的 `TG_WATCHBOT_ORIGIN` 不能填写 `127.0.0.1`、VPS 原始 IP 或 Siteverify Worker 地址。它应填写 Cloudflare Tunnel 分配或绑定的 HTTPS hostname；Tunnel 再把请求转发到 VPS 上的 `127.0.0.1:8765`。采用 Tunnel 后，通常不需要为了此链路额外安装 Nginx/Caddy，也不需要向公网开放 `8765` 端口。

如果 `cloudflared` 运行在 Docker 容器中，容器内的 `127.0.0.1` 指向 **cloudflared 容器自身**，并不指向 VPS 宿主机。此时应根据部署方式使用 Linux host 网络、`host.docker.internal`/host-gateway，或把 cloudflared 与 tg-watchbot 放入同一个 Docker 网络并使用服务名访问。

### 配置对照

| 配置位置 | 字段 | 脱敏示例/说明 |
| --- | --- | --- |
| 验证页面 Worker | `TG_WATCHBOT_ORIGIN` | `https://bot-api.example.com` |
| 验证页面 Worker | `TURNSTILE_SITE_KEY` | Turnstile Widget 的公开 sitekey |
| 验证页面 Worker | `TURNSTILE_EXPECTED_ACTION` | `turnstile-spin-v1` |
| Siteverify Worker | `TURNSTILE_SECRET_KEY` | 同一个 Widget 的 secret，只能保存为加密 Secret |
| Siteverify Worker | `TURNSTILE_EXPECTED_HOSTNAME` | `verify.example.com`，不含协议和路径 |
| Siteverify Worker | `TURNSTILE_EXPECTED_ACTION` | `turnstile-spin-v1` |
| tg-watchbot | Mini App 公网根地址 | `https://verify.example.com`，不要附加 `/verify/telegram` |
| tg-watchbot | Spin Siteverify Worker 地址 | `https://siteverify.example.workers.dev`，不要附加 `/health` |
| tg-watchbot | 预期 Hostname | `verify.example.com`，必须与 Siteverify 返回值一致 |
| tg-watchbot | 预期 Action | `turnstile-spin-v1` |

生产环境中 Siteverify Worker 地址不能留空。验证页面 Worker 和 Siteverify Worker 是两个不同服务：前者可以持有公开 sitekey，后者才可以持有 secret。tg-watchbot 不需要保存 Turnstile secret。

### 部署验收

完成配置后依次检查：

1. Siteverify Worker 的 `GET /health` 返回 HTTP `200` 和 `"ok": true`。
2. Siteverify Worker 根路径的普通 `GET` 返回 HTTP `405`，表示仅允许验证用的 `POST`，这是预期行为。
3. 向根路径提交无效测试 token 时返回 HTTP `200` 和 `invalid-input-response`；如果返回 `siteverify-not-configured`、`invalid-input-secret` 或 HTTP `5xx`，需要检查变量、secret 或上游连通性。
4. 验证页面 Worker 能通过 Tunnel 请求 tg-watchbot 的 `/api/verify/turnstile`，不出现 `502`。
5. 最后从 Telegram 发起一次真实验证，确认 Siteverify 响应中的 hostname/action、一次性 nonce 和后续算数题完整通过。

启用生产验证前保持 `TURNSTILE_TEST_MODE=false`。不要把 Turnstile secret、Cloudflare API Token、Tunnel 令牌、Telegram Bot Token 或真实用户 `initData` 写入 README、Git、截图和日志。

## 一键部署到 Cloudflare Workers（推荐）

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify)

点击按钮并登录 Cloudflare，按页面提示完成部署。部署流程会要求填写：

| 变量 | 示例 | 说明 |
| --- | --- | --- |
| `TG_WATCHBOT_ORIGIN` | `https://bot-api.example.com` | 可公网访问的 tg-watchbot HTTPS 根地址，不含末尾斜杠 |
| `TURNSTILE_SITE_KEY` | `0x4AAAA...` | Turnstile 前端 sitekey，需要允许 Worker 的正式域名 |

`TURNSTILE_EXPECTED_ACTION` 已在 [`wrangler.jsonc`](./wrangler.jsonc) 中设为 `turnstile-spin-v1`。如 tg-watchbot 使用其他 action，请同时修改两边的配置后重新部署。

部署完成后会获得类似下面的地址：

```text
https://tg-watchbot-verify.<你的 Workers 子域>.workers.dev
```

也可以在 Cloudflare Dashboard 的 Worker 设置中绑定自定义域名。

## 一键部署 Siteverify Worker

[![Deploy Siteverify Worker to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify/tree/main/siteverify-worker)

这是第二个独立 Worker，只负责保存 Turnstile secret 并调用 Cloudflare Siteverify。点击按钮后填写：

| 变量/Secret | 示例 | 说明 |
| --- | --- | --- |
| `TURNSTILE_SECRET_KEY` | `0x4AAAA...` | Turnstile Widget 的 secret key，不是公开 sitekey |
| `TURNSTILE_EXPECTED_HOSTNAME` | `tg-watchbot-verify.example.workers.dev` | 上一节部署的验证页面 hostname，不含协议和路径 |
| `TURNSTILE_EXPECTED_ACTION` | `turnstile-spin-v1` | 与验证页面、tg-watchbot 保持一致 |

部署后将它的 HTTPS 根地址填入 tg-watchbot WebUI 的 **Spin Siteverify Worker 地址**，例如：

```text
https://tg-watchbot-siteverify.<你的 Workers 子域>.workers.dev
```

不要填验证页面 Worker 的地址，也不要附加 `/health`。详细说明见 [`siteverify-worker/README.md`](./siteverify-worker/README.md)。

## 使用 Wrangler 手动部署

需要 Node.js 22 或更高版本。

```bash
npm install
npx wrangler login
npx wrangler secret put TG_WATCHBOT_ORIGIN
npx wrangler secret put TURNSTILE_SITE_KEY
npm run deploy
```

这里将 sitekey 作为加密绑定保存，避免环境配置意外进入源码；sitekey 本身仍是可以公开给浏览器的值。`keep_vars` 已启用，后续运行 `npm run deploy` 时不会删除在 Dashboard 中维护的变量。

如需接入 GitHub 自动部署，可在 Cloudflare 的 Workers Builds 中导入本仓库，使用：

- Build command：留空
- Deploy command：`npx wrangler deploy`
- Non-production branch deploy command：`npx wrangler versions upload`

## 本地运行

```bash
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

打开：

```text
http://127.0.0.1:8787/verify/telegram?nonce=test_nonce
```

Wrangler 的默认本地端口是 `8787`。直接用普通浏览器打开时，页面会提示必须从 Telegram 进入，这是预期行为；真实 `initData` 只能由 Telegram 客户端提供。

运行测试和生成 Worker 绑定类型：

```bash
npm test
npm run types
```

## tg-watchbot 配置

假设：

- Worker 正式域名：`https://verify.example.com`
- tg-watchbot 公网地址：`https://bot-api.example.com`
- Siteverify Worker：`https://tg-watchbot-siteverify-example.workers.dev`

tg-watchbot 的 `.env` 应配置为：

```dotenv
BOT_VERIFICATION_ENABLED=true
BOT_VERIFICATION_PUBLIC_BASE_URL=https://verify.example.com

TURNSTILE_SITE_KEY=<与本 Worker 相同的正式 sitekey>
TURNSTILE_VERIFY_ENDPOINT=https://tg-watchbot-siteverify-example.workers.dev
TURNSTILE_EXPECTED_HOSTNAME=verify.example.com
TURNSTILE_EXPECTED_ACTION=turnstile-spin-v1
TURNSTILE_TEST_MODE=false
```

注意：

- `BOT_VERIFICATION_PUBLIC_BASE_URL` 填写 Worker 根地址，不要附加 `/verify/telegram`。
- Turnstile widget 的允许 hostname 必须包含 Worker 的 `workers.dev` hostname 或正式自定义域名。
- `TURNSTILE_EXPECTED_HOSTNAME` 应填写验证 Worker 的正式 hostname，而不是 tg-watchbot API 的 hostname。
- tg-watchbot 的 `/api/verify/turnstile` 必须能被 Worker 访问。建议通过反向代理或 Cloudflare Tunnel 只公开此接口和必要的健康检查，不要暴露未加固的管理面板。
- Turnstile secret 只保存在 Siteverify Worker 的加密 Secret 中，不能写进验证页面 Worker、前端 HTML 或 tg-watchbot `.env`。
- 启用真实用户验证前，应确认正式域名、sitekey、Siteverify Worker URL、hostname 和 action 全部一致，并保持 `TURNSTILE_TEST_MODE=false`。

## 项目结构

```text
public/
  assets/                  # Mini App 与首页样式、交互
  _headers                 # 静态资源安全头
src/
  index.js                 # Worker 入口、动态路由与安全转发代理
  verification-page.js     # HTML 模板、输入校验和动态响应安全头
test/
  verification.test.js     # Node 内置测试
siteverify-worker/          # 可独立一键部署的 Turnstile Siteverify Worker
wrangler.jsonc             # Worker、Static Assets、变量与可观测性配置
```

## 安全设计

- 页面必须携带 tg-watchbot 生成的一次性 nonce。
- Worker 仅转发固定的 tg-watchbot 验证路径，不是开放代理。
- 请求体和上游响应均有类型、字段及字节数限制。
- 上游响应会被字段白名单过滤，异常时失败关闭。
- 动态页面使用严格 CSP、`no-store`、`no-referrer` 等响应头。
- Turnstile token 仍由 tg-watchbot 通过服务端 Siteverify 校验；浏览器显示成功不会直接放行用户。
- Worker Logs 和抽样 Traces 已启用，但错误日志不会记录 `initData`、nonce 或 Turnstile token。

更多资料：

- [Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [Deploy to Cloudflare 按钮](https://developers.cloudflare.com/workers/platform/deploy-buttons/)
- [Turnstile 服务端验证](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
- [从 Pages 迁移到 Workers](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)
