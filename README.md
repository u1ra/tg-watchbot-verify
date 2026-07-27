# tg-watchbot-verify

这是 [tg-watchbot](https://github.com/u1ra/tg-watchbot) 的新用户验证页面。

本项目只使用 **Cloudflare Workers** 部署。需要部署两个 Worker：

1. **验证页面 Worker**
2. **Siteverify Worker**

**两个都必须部署，少一个都无法完成正式验证。**

## 开始前需要准备

- 一个 Cloudflare 账号。
- 一个正在运行的 tg-watchbot。
- 一个 Cloudflare Tunnel 公网地址，用来连接 tg-watchbot。
- 准备给验证页面使用的 hostname。

下面统一使用这些示例地址：

```text
验证页面：https://verify.example.com
Tunnel：https://bot-api.example.com
Siteverify：https://siteverify.example.workers.dev
```

请换成你自己的地址。不要把真实 secret、API Token、Tunnel 令牌或 Bot Token 写进 Git。

## 创建 Cloudflare Turnstile Widget（必须）

Cloudflare Turnstile 是一个有免费方案的人机验证服务，可以帮助拦截脚本和机器人提交。大多数用户只需等待自动检查，Cloudflare 认为有需要时才会要求用户进行操作。

Turnstile 能减少自动化滥用，但没有任何人机验证可以保证百分之百无法绕过，所以本项目还会在服务端检查 token、hostname 和 action。

创建方法：

1. 打开 [Cloudflare Dashboard](https://dash.cloudflare.com/)。
2. 进入 **Turnstile**。
3. 点击 **Add widget**。
4. Widget 名称可以填写 `tg-watchbot-verify`。
5. Hostname 填验证页面 Worker 最终使用的 hostname，例如：

   ```text
   tg-watchbot-verify.example.workers.dev
   ```

   不要填写 `https://`，也不要填写 Tunnel 或 Siteverify Worker 的 hostname。

6. Widget Mode 选择 **Managed**。
7. Pre-clearance 保持关闭。
8. 点击 **Create**，保存好页面显示的 Site Key 和 Secret Key。

两个 Key 的用途不同：

| Key | 是否可以公开 | 填写位置 |
| --- | --- | --- |
| Site Key（sitekey） | 可以公开 | 验证页面 Worker 和 tg-watchbot WebUI |
| Secret Key（secret） | 不可以公开 | 只放在 Siteverify Worker 的 `TURNSTILE_SECRET_KEY` |

一键部署时，Cloudflare 会让你填写下面步骤中的变量。如果部署后需要修改，可以进入：

```text
Cloudflare Dashboard
→ Workers 和 Pages
→ 选择对应的 Worker
→ Settings
→ Variables and Secrets
```

Secret Key 必须添加为加密的 **Secret**，不要使用普通明文变量，也不要把它写进代码或 README。

## 第一步：部署验证页面 Worker（必须）

[![部署验证页面 Worker](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify)

这个 Worker 用来显示验证页面，并把验证请求发送给 tg-watchbot。

部署时填写：

| 名称 | 填写内容 |
| --- | --- |
| `TG_WATCHBOT_ORIGIN` | Cloudflare Tunnel 的 HTTPS 地址，例如 `https://bot-api.example.com` |
| `TURNSTILE_SITE_KEY` | Turnstile Widget 的 sitekey |
| `TURNSTILE_EXPECTED_ACTION` | 保持默认值 `turnstile-spin-v1` |

部署完成后会得到一个地址，例如：

```text
https://tg-watchbot-verify.example.workers.dev
```

把这个地址记为“验证页面地址”。

## 第二步：部署 Siteverify Worker（必须）

[![部署 Siteverify Worker](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify/tree/main/siteverify-worker)

这个 Worker 用来保存 Turnstile secret，并向 Cloudflare 检查验证结果。

部署时填写：

| 名称 | 填写内容 |
| --- | --- |
| `TURNSTILE_SECRET_KEY` | Turnstile Widget 的 secret，不是 sitekey |
| `TURNSTILE_EXPECTED_HOSTNAME` | 验证页面地址的 hostname，不带 `https://` 和路径 |
| `TURNSTILE_EXPECTED_ACTION` | `turnstile-spin-v1` |

示例：

```text
验证页面地址：https://tg-watchbot-verify.example.workers.dev
应该填写的 hostname：tg-watchbot-verify.example.workers.dev
```

部署完成后会得到另一个地址，例如：

```text
https://tg-watchbot-siteverify.example.workers.dev
```

把这个地址记为“Siteverify 地址”。它和验证页面地址不是同一个 Worker。

## 第三步：填写 tg-watchbot WebUI

打开 tg-watchbot WebUI 的新用户验证设置，按下面填写：

| WebUI 项目 | 填写内容 |
| --- | --- |
| 启用新用户验证 | 勾选 |
| 本地测试模式 | 正式使用时不要勾选 |
| Mini App 公网根地址 | 第一步得到的验证页面地址 |
| Turnstile Site Key | 与第一步相同的 sitekey |
| Spin Siteverify Worker 地址 | 第二步得到的 Siteverify 地址 |
| 预期 Hostname | 验证页面地址的 hostname，不带 `https://` |
| 预期 Action | `turnstile-spin-v1` |

注意：

- Mini App 地址不要附加 `/verify/telegram`。
- Siteverify 地址不要附加 `/health`。
- 预期 Hostname 填验证页面的 hostname，不是 Tunnel hostname。
- sitekey 可以公开；secret 只能放在 Siteverify Worker 中。

## Cloudflare Tunnel 怎么填

tg-watchbot 只监听 `127.0.0.1:8765` 时，不要把 VPS IP 或 `127.0.0.1` 填进验证页面 Worker。

正确方式是：

```text
https://bot-api.example.com
  → Cloudflare Tunnel
  → http://127.0.0.1:8765
```

然后在验证页面 Worker 中填写：

```text
TG_WATCHBOT_ORIGIN=https://bot-api.example.com
```

这样不需要向公网开放 `8765` 端口，通常也不需要额外安装 Nginx 或 Caddy。

如果 cloudflared 运行在 Docker 中，需要注意：容器里的 `127.0.0.1` 指向容器自己，不是 VPS 宿主机。可以使用 host 网络、`host.docker.internal`，或者让 cloudflared 和 tg-watchbot 加入同一个 Docker 网络。

## 完整验证流程

```text
Telegram
  → 验证页面 Worker
  → Cloudflare Tunnel
  → tg-watchbot
  → Siteverify Worker
  → Cloudflare Turnstile
  → tg-watchbot 发送算数题
```

## 如何检查是否部署成功

### 检查 Siteverify Worker

浏览器打开：

```text
https://你的-siteverify-地址/health
```

正常会返回：

```json
{"ok":true,"service":"tg-watchbot-siteverify","version":"1.0.0"}
```

直接打开 Siteverify 根地址时返回 `405` 是正常的，因为根地址只接收 tg-watchbot 发出的 POST 请求。

### 检查完整流程

最后必须从 Telegram 发起一次真实验证，确认：

1. Turnstile 能正常显示。
2. 页面没有提示网络错误。
3. tg-watchbot 能发送算数题。
4. 回答算数题后能通过验证。

如果验证页面返回 `502`，通常是验证页面 Worker 无法通过 Tunnel 连接 tg-watchbot。优先检查 Tunnel 地址、端口和 Docker 网络。

## 常见填错

- 把验证页面地址和 Siteverify 地址填成同一个地址。
- 把 VPS IP 或 `127.0.0.1` 填入 `TG_WATCHBOT_ORIGIN`。
- 把 Tunnel 地址填入“预期 Hostname”。
- 把 sitekey 当成 secret。
- 在正式环境勾选“本地测试模式”。
- 在地址后面多加 `/verify/telegram` 或 `/health`。

## 本地开发与测试

本地开发不会代替上面的两个正式 Worker。

```bash
npm install
npm test
```

验证页面本地配置：

```bash
cp .dev.vars.example .dev.vars
npm run dev
```

Siteverify Worker 的代码和测试位于 [`siteverify-worker/`](./siteverify-worker/)。

## 项目结构

```text
public/                    验证页面文件
src/                       验证页面 Worker 代码
test/                      验证页面测试
siteverify-worker/         Siteverify Worker（必须单独部署）
wrangler.jsonc             验证页面 Worker 配置
```

## 安全提醒

- 不要公开 Turnstile secret。
- 不要公开 Cloudflare API Token、Tunnel 令牌和 Telegram Bot Token。
- 不要在日志中记录 Telegram `initData`、nonce 或 Turnstile token。
- Tunnel 只用于连接 tg-watchbot，不要关闭 tg-watchbot WebUI 自己的登录保护。

相关文档：

- [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/)
- [创建和管理 Turnstile Widget](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/)
- [Turnstile 服务端验证](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
