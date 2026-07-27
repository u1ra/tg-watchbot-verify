# tg-watchbot-verify

配合 [u1ra/tg-watchbot](https://github.com/u1ra/tg-watchbot) 使用的 Telegram Mini App 验证页面，可直接部署到 Cloudflare Pages。

<p align="center">
  <a href="https://dash.cloudflare.com/?to=/:account/pages/new/provider/github&url=https%3A%2F%2Fgithub.com%2Fu1ra%2Ftg-watchbot-verify">
    <img src="https://img.shields.io/badge/一键部署-Cloudflare%20Pages-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="一键部署到 Cloudflare Pages">
  </a>
</p>

> **推荐使用 Cloudflare Pages 部署。** 本项目的静态资源、Pages Functions、路由和安全响应头均针对 Cloudflare Pages 配置；通过 [GitHub 集成](https://developers.cloudflare.com/pages/configuration/git-integration/)部署后，推送代码即可自动发布，并可获得分支预览地址。点击上方按钮会直接进入 Pages 的 GitHub 导入流程。

验证链路：

```text
Telegram 验证按钮
  → Cloudflare Pages /verify/telegram
  → Turnstile 获取一次性 token
  → Pages Function /api/verify/turnstile
  → tg-watchbot /api/verify/turnstile
  → Spin Siteverify Worker
  → Telegram 算数题
```

Pages 只托管界面并将验证请求转发给 tg-watchbot。Telegram `initData` 验签、nonce 防重放、Turnstile 服务端校验和算数题状态仍由 tg-watchbot 负责。

## 本地运行

需要 Node.js 20 或更高版本。

```bash
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

打开：

```text
http://127.0.0.1:8788/verify/telegram?nonce=test_nonce
```

直接用浏览器打开时，页面会提示必须从 Telegram 进入，这是预期行为。Telegram Mini App 的真实 `initData` 只能由 Telegram 客户端提供。

运行测试：

```bash
npm test
```

## 部署到 Cloudflare Pages（推荐）

### 方式一：一键进入 Pages 部署

[![一键部署到 Cloudflare Pages](https://img.shields.io/badge/一键部署-Cloudflare%20Pages-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)](https://dash.cloudflare.com/?to=/:account/pages/new/provider/github&url=https%3A%2F%2Fgithub.com%2Fu1ra%2Ftg-watchbot-verify)

点击按钮并登录 Cloudflare 后，选择或授权 GitHub 仓库 `u1ra/tg-watchbot-verify`，然后使用以下构建配置：

- Framework preset：`None`
- Build command：留空
- Build output directory：`public`
- Root directory：`/`

部署完成后，在 Pages 项目的 Settings → Variables and Secrets 中添加：

| 变量 | 示例 | 说明 |
| --- | --- | --- |
| `TG_WATCHBOT_ORIGIN` | `https://bot-api.example.com` | 可公网访问的 tg-watchbot HTTPS 根地址，不含末尾斜杠 |
| `TURNSTILE_SITE_KEY` | `0x4AAAA...` | Turnstile 前端 sitekey，不是 secret |
| `TURNSTILE_EXPECTED_ACTION` | `turnstile-spin-v1` | 必须与 tg-watchbot 配置一致；不填时使用此默认值 |

这些变量必须同时配置到 Production 和需要联调的 Preview 环境。

> Cloudflare 官方自动化的 [“Deploy to Cloudflare” 模板按钮](https://developers.cloudflare.com/workers/platform/deploy-buttons/)目前只支持 Workers 应用，不支持 Pages 应用。因此本按钮会直接打开 Pages 的 GitHub 导入页面；首次部署仍需确认仓库、构建目录和运行时变量。

### 方式二：Wrangler 直接上传

```bash
npm install
npx wrangler login
npm run deploy
```

首次上传后，在 Cloudflare Dashboard 为 Pages 项目配置上面的三个变量，然后重新部署一次。

## tg-watchbot 配置

假设：

- Pages 正式域名：`https://verify.example.com`
- tg-watchbot 公网地址：`https://bot-api.example.com`
- Spin Worker：`https://turnstile-siteverify-example.workers.dev`

tg-watchbot 的 `.env` 应配置为：

```dotenv
BOT_VERIFICATION_ENABLED=true
BOT_VERIFICATION_PUBLIC_BASE_URL=https://verify.example.com

TURNSTILE_SITE_KEY=<与 Pages 相同的正式 sitekey>
TURNSTILE_VERIFY_ENDPOINT=https://turnstile-siteverify-example.workers.dev
TURNSTILE_EXPECTED_HOSTNAME=verify.example.com
TURNSTILE_EXPECTED_ACTION=turnstile-spin-v1
TURNSTILE_TEST_MODE=false
```

注意：

- Turnstile widget 的允许 hostname 必须包含 `verify.example.com`。
- `TURNSTILE_EXPECTED_HOSTNAME` 应填写 Pages 的正式 hostname，而不是 tg-watchbot API 的 hostname。
- tg-watchbot 的 `/api/verify/turnstile` 必须能被 Pages Function 访问。建议通过反向代理或 Cloudflare Tunnel 只放行 `/api/verify/turnstile` 和必要的健康检查，不要把未加固的管理面板直接暴露到公网。
- Turnstile secret 只保存在 Spin Siteverify Worker 中，不能写进本仓库、Pages 变量、前端 HTML 或 tg-watchbot `.env`。
- 启用真实用户验证前，应确认正式域名、sitekey、Spin Worker URL、hostname 和 action 全部一致，并保持 `TURNSTILE_TEST_MODE=false`。

## 项目结构

```text
functions/
  api/verify/turnstile.js  # 固定目标的安全转发代理
  verify/telegram.js       # 动态注入 sitekey、action 和 nonce
public/
  assets/                  # Mini App 与首页样式、交互
  _headers                 # 静态资源安全头
  _routes.json             # 只让两个动态路由调用 Functions
src/
  verification-page.js     # HTML 模板、输入校验和动态响应安全头
test/
  verification.test.js     # Node 内置测试
```

## 安全设计

- 页面必须携带 tg-watchbot 生成的一次性 nonce。
- Pages Function 仅转发固定的 tg-watchbot 验证路径，不是开放代理。
- 请求体有类型、字段、长度和 nonce 格式校验。
- 上游响应会被字段白名单过滤，异常时失败关闭。
- 动态页面使用严格 CSP、`no-store`、`no-referrer` 等响应头。
- Turnstile token 仍由 tg-watchbot 通过服务端 Siteverify 校验；浏览器显示成功不会直接放行用户。
