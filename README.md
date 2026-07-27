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
