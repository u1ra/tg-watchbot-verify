# tg-watchbot-verify

这是 [tg-watchbot](https://github.com/u1ra/tg-watchbot) 的新用户验证页面。

本项目只使用 **Cloudflare Workers（Cloudflare 云端程序）** 部署。需要部署两个 Worker（云端程序）：

1. **验证页面 Worker（验证页面云端程序）**
2. **Siteverify Worker（服务端验证云端程序）**

**两个都必须部署，少一个都无法完成正式验证。**

## 本轮安全与测试更新（2026-07-27）

- Siteverify Worker 新增可选 Bearer 鉴权，配置 `SITEVERIFY_AUTH_TOKEN` 后只接受携带相同 Token 的 tg-watchbot 请求。
- tg-watchbot 使用另一个变量名 `TURNSTILE_VERIFY_AUTH_TOKEN` 保存并发送同一个值；它与 Turnstile 的 `TURNSTILE_SECRET_KEY` 是两种不同密钥，不能混用。
- Token 比较使用固定长度摘要和常量时间比较；鉴权失败返回 `401 Unauthorized`，`/health` 与 `/healthz` 仍保持公开。
- 未配置共享鉴权 Token 时保持旧部署行为，便于平滑升级；正式环境强烈建议在两端同时配置。
- tg-watchbot 用户管理页现在可以显示验证状态，并通过“重置验证（测试）”让指定非管理员用户重新完成真实 Turnstile + 算数题流程，无需删除用户或历史消息。

## 常用英文对照

| 英文 | 中文说明 |
| --- | --- |
| Cloudflare Workers | Cloudflare 云端程序 |
| Worker | 云端程序 |
| Siteverify | 服务端验证 |
| Widget | 验证组件 |
| Tunnel | 安全隧道 |
| Turnstile | 人机验证 |
| hostname | 主机名，不包含 `https://` 和路径 |
| sitekey / Site Key | 站点公钥，可以公开 |
| secret / Secret Key | 私密密钥，不可以公开 |
| token | 验证令牌 |
| action | 动作标识 |
| Managed | 托管模式 |
| Pre-clearance | 预清除 |
| Dashboard | 控制台 |
| Settings | 设置 |
| Variables and Secrets | 变量和密钥 |
| WebUI | 网页管理界面 |
| Mini App | 小程序 |
| Spin | 自动配置流程 |
| Deploy to Cloudflare | 部署到 Cloudflare |
| HTTPS | 加密访问 |
| VPS | 云服务器 |
| Docker | 容器 |
| POST | 提交请求 |
| API Token | 接口令牌 |
| Bot Token | 机器人令牌 |
| Git | 代码仓库 |
| README | 说明文档 |

## 开始前需要准备

- 一个 Cloudflare 账号。
- 一个正在运行的 tg-watchbot。
- 一个 Cloudflare Tunnel（安全隧道）公网地址，用来连接 tg-watchbot。
- 准备给验证页面使用的 hostname（主机名）。

下面统一使用这些示例地址：

```text
验证页面：https://verify.example.com
Tunnel（安全隧道）：https://bot-api.example.com
Siteverify（服务端验证）：https://siteverify.example.workers.dev
```

请换成你自己的地址。不要把真实 secret（私密密钥）、API Token（接口令牌）、Tunnel 令牌（安全隧道令牌）或 Bot Token（机器人令牌）提交到 Git（代码仓库）。

## 创建 Cloudflare Turnstile Widget（Turnstile 验证组件，必须）

Cloudflare Turnstile 是一个有免费方案的人机验证服务，可以帮助拦截脚本和机器人提交。大多数用户只需等待自动检查，Cloudflare 认为有需要时才会要求用户进行操作。

Turnstile 能减少自动化滥用，但没有任何人机验证可以保证百分之百无法绕过，所以本项目还会在服务端检查 token（验证令牌）、hostname（主机名）和 action（动作标识）。

创建方法：

1. 打开 [Cloudflare Dashboard（Cloudflare 控制台）](https://dash.cloudflare.com/)。
2. 进入 **Turnstile**。
3. 点击 **Add widget（添加验证组件）**。
4. Widget（验证组件）名称可以填写 `tg-watchbot-verify`。
5. Hostname（主机名）填验证页面 Worker（云端程序）最终使用的 hostname，例如：

   ```text
   tg-watchbot-verify.example.workers.dev
   ```

   不要填写 `https://`，也不要填写 Tunnel（安全隧道）或 Siteverify Worker（服务端验证云端程序）的 hostname。

6. Widget Mode（验证组件模式）选择 **Managed（托管模式）**。
7. Pre-clearance（预清除）保持关闭。
8. 点击 **Create（创建）**，保存好页面显示的 Site Key（站点公钥）和 Secret Key（私密密钥）。

两个 Key（密钥）的用途不同：

| Key | 是否可以公开 | 填写位置 |
| --- | --- | --- |
| Site Key（站点公钥，sitekey） | 可以公开 | 验证页面 Worker（云端程序）和 tg-watchbot WebUI（网页管理界面） |
| Secret Key（私密密钥，secret） | 不可以公开 | 只放在 Siteverify Worker（服务端验证云端程序）的 `TURNSTILE_SECRET_KEY` |

一键部署时，Cloudflare 会让你填写下面步骤中的变量。如果部署后需要修改，可以进入：

```text
Cloudflare Dashboard（控制台）
→ Workers 和 Pages（云端程序和网页）
→ 选择对应的 Worker（云端程序）
→ Settings（设置）
→ Variables and Secrets（变量和密钥）
```

Secret Key（私密密钥）必须添加为加密的 **Secret（加密密钥）**，不要使用普通明文变量，也不要把它写进代码或 README（说明文档）。

另外生成一个只供 tg-watchbot 调用 Siteverify Worker 使用的随机鉴权 Token（鉴权令牌）：

```bash
openssl rand -hex 32
```

把生成结果暂时保存在密码管理器中，后面要将同一个值分别填写为 Siteverify Worker 的 `SITEVERIFY_AUTH_TOKEN` 和 tg-watchbot 的 `TURNSTILE_VERIFY_AUTH_TOKEN`。它不是 Cloudflare 提供的 Turnstile secret，两者不要混用。

## 第一步：部署验证页面 Worker（验证页面云端程序，必须）

[![部署验证页面 Worker](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify)

按钮上的 “Deploy to Cloudflare” 中文意思是“部署到 Cloudflare”。

这个 Worker（云端程序）用来显示验证页面，并把验证请求发送给 tg-watchbot。

部署时填写：

| 名称 | 填写内容 |
| --- | --- |
| `TG_WATCHBOT_ORIGIN` | Cloudflare Tunnel（安全隧道）的 HTTPS（加密访问）地址，例如 `https://bot-api.example.com` |
| `TURNSTILE_SITE_KEY` | Turnstile Widget（验证组件）的 sitekey（站点公钥） |
| `TURNSTILE_EXPECTED_ACTION` | 保持默认值 `turnstile-spin-v1` |

部署完成后会得到一个地址，例如：

```text
https://tg-watchbot-verify.example.workers.dev
```

把这个地址记为“验证页面地址”。

## 第二步：部署 Siteverify Worker（服务端验证云端程序，必须）

[![部署 Siteverify Worker](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify/tree/main/siteverify-worker)

按钮上的 “Deploy to Cloudflare” 中文意思是“部署到 Cloudflare”。

这个 Worker（云端程序）用来保存 Turnstile secret（私密密钥），并向 Cloudflare 检查验证结果。

部署时填写：

| 名称 | 填写内容 |
| --- | --- |
| `TURNSTILE_SECRET_KEY` | Turnstile Widget（验证组件）的 secret（私密密钥），不是 sitekey（站点公钥） |
| `SITEVERIFY_AUTH_TOKEN` | 前面生成的随机鉴权 Token；建议配置为加密 Secret，必须与 tg-watchbot 中的 `TURNSTILE_VERIFY_AUTH_TOKEN` 完全相同 |
| `TURNSTILE_EXPECTED_HOSTNAME` | 验证页面地址的 hostname（主机名），不带 `https://` 和路径 |
| `TURNSTILE_EXPECTED_ACTION` | `turnstile-spin-v1` |

示例：

```text
验证页面地址：https://tg-watchbot-verify.example.workers.dev
应该填写的 hostname（主机名）：tg-watchbot-verify.example.workers.dev
```

部署完成后会得到另一个地址，例如：

```text
https://tg-watchbot-siteverify.example.workers.dev
```

把这个地址记为“Siteverify（服务端验证）地址”。它和验证页面地址不是同一个 Worker（云端程序）。

## 第三步：填写 tg-watchbot WebUI（网页管理界面）

打开 tg-watchbot WebUI（网页管理界面）的新用户验证设置，按下面填写：

| WebUI（网页管理界面）项目 | 填写内容 |
| --- | --- |
| 启用新用户验证 | 勾选 |
| 本地测试模式 | 正式使用时不要勾选 |
| Mini App（小程序）公网根地址 | 第一步得到的验证页面地址 |
| Turnstile Site Key（Turnstile 站点公钥） | 与第一步相同的 sitekey（站点公钥） |
| Spin Siteverify Worker 地址（自动配置流程的服务端验证地址） | 第二步得到的 Siteverify（服务端验证）地址 |
| Siteverify 鉴权 Token | 与第二步 `SITEVERIFY_AUTH_TOKEN` 完全相同的随机值 |
| 预期 Hostname（主机名） | 验证页面地址的 hostname，不带 `https://` |
| 预期 Action（动作标识） | `turnstile-spin-v1` |

注意：

- Mini App（小程序）地址不要附加 `/verify/telegram`。
- Siteverify（服务端验证）地址不要附加 `/health`。
- Siteverify Worker 配置了 `SITEVERIFY_AUTH_TOKEN` 后，tg-watchbot 必须同时配置相同的 `TURNSTILE_VERIFY_AUTH_TOKEN`，否则验证会失败。
- 预期 Hostname（主机名）填验证页面的 hostname，不是 Tunnel（安全隧道）的 hostname。
- sitekey（站点公钥）可以公开；Turnstile secret 和 Siteverify 鉴权 Token 都不能公开。
- “本地测试模式”只用于 loopback 和 Cloudflare 官方测试密钥，不会让老用户自动重新验证。需要用现有账号验收正式链路时，请在 tg-watchbot WebUI 的“用户管理”中点击该非管理员账号的“重置验证（测试）”。

## Cloudflare Tunnel（安全隧道）怎么填

tg-watchbot 只监听 `127.0.0.1:8765` 时，不要把 VPS（云服务器）IP（网络地址）或 `127.0.0.1` 填进验证页面 Worker（云端程序）。

正确方式是：

```text
https://bot-api.example.com
  → Cloudflare Tunnel（安全隧道）
  → http://127.0.0.1:8765
```

然后在验证页面 Worker（云端程序）中填写：

```text
TG_WATCHBOT_ORIGIN=https://bot-api.example.com
```

这样不需要向公网开放 `8765` 端口，通常也不需要额外安装 Nginx 或 Caddy。

如果 cloudflared（安全隧道客户端）运行在 Docker（容器）中，需要注意：容器里的 `127.0.0.1` 指向容器自己，不是 VPS（云服务器）宿主机。可以使用 host network（主机网络）、`host.docker.internal`，或者让 cloudflared 和 tg-watchbot 加入同一个 Docker 网络。

## 完整验证流程

```text
Telegram
  → 验证页面 Worker（云端程序）
  → Cloudflare Tunnel（安全隧道）
  → tg-watchbot
  → Siteverify Worker（服务端验证云端程序）
  → Cloudflare Turnstile
  → tg-watchbot 发送算数题
```

## 如何检查是否部署成功

### 检查 Siteverify Worker（服务端验证云端程序）

浏览器打开：

```text
https://你的-siteverify-地址/health
```

正常会返回：

```json
{"ok":true,"service":"tg-watchbot-siteverify","version":"1.0.0"}
```

直接打开 Siteverify（服务端验证）根地址时返回 `405` 是正常的，因为根地址只接收 tg-watchbot 发出的 POST（提交）请求。

### 检查完整流程

最后必须从 Telegram 发起一次真实验证，确认：

1. Turnstile（人机验证）能正常显示。
2. 页面没有提示网络错误。
3. tg-watchbot 能发送算数题。
4. 回答算数题后能通过验证。

如果验证页面返回 `502`，通常是验证页面 Worker（云端程序）无法通过 Tunnel（安全隧道）连接 tg-watchbot。优先检查 Tunnel 地址、端口和 Docker（容器）网络。

## 常见填错

- 把验证页面地址和 Siteverify（服务端验证）地址填成同一个地址。
- 把 VPS（云服务器）IP（网络地址）或 `127.0.0.1` 填入 `TG_WATCHBOT_ORIGIN`。
- 把 Tunnel（安全隧道）地址填入“预期 Hostname（主机名）”。
- 把 sitekey（站点公钥）当成 secret（私密密钥）。
- `SITEVERIFY_AUTH_TOKEN` 与 tg-watchbot 的 `TURNSTILE_VERIFY_AUTH_TOKEN` 不一致。
- 在正式环境勾选“本地测试模式”。
- 在地址后面多加 `/verify/telegram` 或 `/health`。

## 本地开发与测试

本地开发不会代替上面的两个正式 Worker（云端程序）。

```bash
npm install
npm test
```

验证页面本地配置：

```bash
cp .dev.vars.example .dev.vars
npm run dev
```

Siteverify Worker（服务端验证云端程序）的代码和测试位于 [`siteverify-worker/`](./siteverify-worker/)。

## 项目结构

```text
public/                    验证页面文件
src/                       验证页面 Worker（云端程序）代码
test/                      验证页面测试
siteverify-worker/         Siteverify Worker（服务端验证云端程序，必须单独部署）
wrangler.jsonc             验证页面 Worker（云端程序）配置
```

## 安全提醒

- 不要公开 Turnstile secret（私密密钥）。
- 不要公开 `SITEVERIFY_AUTH_TOKEN` 或 `TURNSTILE_VERIFY_AUTH_TOKEN`。
- 不要公开 Cloudflare API Token（接口令牌）、Tunnel 令牌（安全隧道令牌）和 Telegram Bot Token（机器人令牌）。
- 不要在日志中记录 Telegram `initData`（初始化数据）、nonce（一次性随机值）或 Turnstile token（验证令牌）。
- Tunnel（安全隧道）只用于连接 tg-watchbot，不要关闭 tg-watchbot WebUI（网页管理界面）自己的登录保护。

相关文档：

- [Cloudflare Workers（云端程序）](https://developers.cloudflare.com/workers/)
- [Cloudflare Tunnel（安全隧道）](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/)
- [创建和管理 Turnstile Widget（验证组件）](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/)
- [Turnstile 服务端验证](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
