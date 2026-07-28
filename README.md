# tg-watchbot-verify

[tg-watchbot](https://github.com/u1ra/tg-watchbot) 的新用户验证页面，部署在 Cloudflare Workers 上，免费额度足够用。

一共要部署 **2 个 Worker，缺一不可**：

| Worker | 作用 |
| --- | --- |
| 验证页面 Worker | 用户在 Telegram 里打开的验证网页 |
| Siteverify Worker | 保管 Secret Key，向 Cloudflare 核对验证结果 |

部署顺序：**先准备 → 建 Turnstile → 部署两个 Worker → 填 tg-watchbot → 真机检查**。照做即可。

## 第 0 步：准备好这些东西

- 一个 Cloudflare 账号
- 一个正在运行的 tg-watchbot
- 一个指向 tg-watchbot 的 Tunnel 域名，例如 `https://bot-api.example.com`（还没有？先看 tg-watchbot 文档的 Tunnel 章节）

全文用这两个示例地址，**请换成你自己的**：

```text
验证页面地址  https://tg-watchbot-verify.example.workers.dev   （第 2 步得到）
Tunnel 地址   https://bot-api.example.com                       （你已经有的）
```

## 第 1 步：创建 Turnstile 验证组件

1. 打开 [Cloudflare 控制台](https://dash.cloudflare.com/) → 左侧 **Turnstile** → **Add widget**。
2. 名称随便填，例如 `tg-watchbot-verify`。
3. **Hostname 填验证页面的域名**，例如 `tg-watchbot-verify.example.workers.dev`。
   注意：不带 `https://`，不要填 Tunnel 的域名。域名还没确定就先填 `example.workers.dev`，之后可以回来改。
4. Widget Mode 选 **Managed**，Pre-clearance 保持关闭，点 **Create**。
5. 页面会显示两个 Key，都记下来：

| Key | 保密要求 | 待会儿填在哪 |
| --- | --- | --- |
| Site Key（以 `0x` 开头的短串） | 可公开 | 第 2 步、第 4 步 |
| Secret Key | **绝不公开** | 只填在第 3 步 |

6. 再生成一个随机 Token（tg-watchbot 和 Siteverify Worker 之间的接头暗号）：

```bash
openssl rand -hex 32
```

把结果存好，第 3、4 步要填**同一个值**。它和上面的 Secret Key 是两回事，别混。

## 第 2 步：部署验证页面 Worker

[![部署验证页面 Worker](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify)

点上面的按钮，按提示授权后，填 3 个变量：

| 变量 | 填什么 |
| --- | --- |
| `TG_WATCHBOT_ORIGIN` | 你的 Tunnel 地址，例如 `https://bot-api.example.com` |
| `TURNSTILE_SITE_KEY` | 第 1 步的 Site Key |
| `TURNSTILE_EXPECTED_ACTION` | 别动，保持 `turnstile-spin-v1` |

部署完成后会分到一个地址，例如 `https://tg-watchbot-verify.example.workers.dev`。
**记下来，这就是「验证页面地址」**，第 3、4 步都要用。

> 想换自己的域名：Worker → Settings → Domains & Routes 里绑定，然后把新域名同步改到第 1 步的 Turnstile Hostname 和第 4 步的 WebUI。

## 第 3 步：部署 Siteverify Worker

[![部署 Siteverify Worker](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify/tree/main/siteverify-worker)

点按钮，填 4 个变量：

| 变量 | 填什么 |
| --- | --- |
| `TURNSTILE_SECRET_KEY` | 第 1 步的 **Secret Key**（不是 Site Key） |
| `SITEVERIFY_AUTH_TOKEN` | 第 1 步生成的随机 Token |
| `TURNSTILE_EXPECTED_HOSTNAME` | 第 2 步的验证页面域名，不带 `https://`，例如 `tg-watchbot-verify.example.workers.dev` |
| `TURNSTILE_EXPECTED_ACTION` | 别动，保持 `turnstile-spin-v1` |

部署完成又会得到一个地址，例如 `https://tg-watchbot-siteverify.example.workers.dev`。
**记下来，这是「Siteverify 地址」**。它和验证页面地址是两个不同的 Worker，别填串了。

## 第 4 步：填写 tg-watchbot WebUI

打开 tg-watchbot 的 WebUI → 新用户验证设置，照表填：

| WebUI 项目 | 填什么 |
| --- | --- |
| 启用新用户验证 | ✅ 勾选 |
| 本地测试模式 | ❌ 不要勾（只用于开发调试） |
| Mini App 公网根地址 | 第 2 步的验证页面地址 |
| Turnstile Site Key | 第 1 步的 Site Key |
| Spin Siteverify Worker 地址 | 第 3 步的 Siteverify 地址 |
| Siteverify 鉴权 Token | 第 1 步生成的随机 Token（和第 3 步完全相同） |
| 预期 Hostname | 验证页面的域名，不带 `https://` |
| 预期 Action | `turnstile-spin-v1` |

三个「别画蛇添足」：

- Mini App 地址后面**不要**加 `/verify/telegram`
- Siteverify 地址后面**不要**加 `/health`
- 预期 Hostname 填**验证页面**的域名，不是 Tunnel 的域名

## 第 5 步：检查是否成功

1. 浏览器打开 `https://你的-siteverify-地址/health`，应返回：

   ```json
   {"ok":true,"service":"tg-watchbot-siteverify","version":"1.0.0"}
   ```

   （直接打开 Siteverify 根地址返回 `405` 是正常的，它只接受 tg-watchbot 的 POST 请求。）

2. 从 Telegram 真机走一遍完整流程：

   ```text
   打开验证页 → Turnstile 正常显示 → 通过后机器人发来算数题 → 答对即完成
   ```

   已认证用户误点历史验证按钮时，页面应显示“你已经完成认证”，不再加载 Turnstile，并自动返回 Telegram。

   如果验证页返回 `502`：报错是 `verification-request-failed` → Tunnel 路径漏了 `/api/verify/status`，按「Tunnel 的路径放行规则」改；其他 `502` 多半是验证页面 Worker 连不上 tg-watchbot，检查 Tunnel 地址、端口和 Docker 网络（见下）。

## Tunnel 注意事项

tg-watchbot 只监听 `127.0.0.1:8765` 时，**不要**把 VPS IP 或 `127.0.0.1` 填进 `TG_WATCHBOT_ORIGIN`。正确链路是：

```text
https://bot-api.example.com → Cloudflare Tunnel → http://127.0.0.1:8765
```

这样 8765 端口不用对公网开放，也不用装 Nginx/Caddy。

如果 cloudflared 跑在 Docker 里：容器内的 `127.0.0.1` 是容器自己，不是宿主机。三选一解决：用 host 网络、填 `host.docker.internal`、或让 cloudflared 和 tg-watchbot 进同一个 Docker 网络。

### Tunnel 的路径放行规则

如果你在 Tunnel 的 Public Hostname 里配了**路径匹配**（不是放行整个域名），路径必须同时覆盖这两个，缺一不可：

```text
/api/verify/turnstile
/api/verify/status
```

直接把路径正则改成：

```text
^/api/verify/(turnstile|status)$
```

指向的本地服务不变（`http://127.0.0.1:8765`）。

只放行 `turnstile`、漏了 `status` 的话，验证页会报 `502 verification-request-failed`——status 请求被 Tunnel 的默认规则 404 掉，Worker 再转成 502。这**不是** tg-watchbot 后端、Docker 或 WebUI 登录保护的问题，别去折腾它们。

改这个配置**不在 VPS 上**：VPS 里只有 cloudflared 的 connector token，改不了远程 ingress。去 Cloudflare 控制台改：**Zero Trust → Networks → Tunnels → 你的 Tunnel → Public Hostname → 编辑路径**。

两个「别顺手」：

- 不要关 WebUI 登录保护
- 不要把 8765 对公网开放

改完在任意一台能上网的机器上验证：

```bash
curl -i https://bot-api.example.com/api/verify/status
```

返回 `HTTP 401` + `invalid-telegram-session` 就是通了——这是缺参数的正常拒绝，不是报错。

## 常见填错清单

部署完不通，先对照这张表自查：

- Tunnel 的 Public Hostname 路径只放行了 `/api/verify/turnstile`，漏了 `/api/verify/status`（症状：验证页报 `502 verification-request-failed`）
- 验证页面地址和 Siteverify 地址填成了同一个
- `TG_WATCHBOT_ORIGIN` 填了 VPS IP 或 `127.0.0.1`
- 「预期 Hostname」填了 Tunnel 的域名
- 把 Site Key 当成 Secret Key 用
- 两端的鉴权 Token 不一致（`SITEVERIFY_AUTH_TOKEN` ≠ `TURNSTILE_VERIFY_AUTH_TOKEN`）
- 正式环境勾了「本地测试模式」
- 地址后面多写了 `/verify/telegram` 或 `/health`

## 修改部署后的配置

进 Cloudflare 控制台 → Workers 和 Pages → 选对应 Worker → **Settings → Variables and Secrets**。

Secret Key 和鉴权 Token 要加成加密的 **Secret**，别用明文变量，也别写进代码或文档。

## 本地开发

```bash
npm install
npm test

cp .dev.vars.example .dev.vars   # 按需修改
npm run dev                      # 本地预览验证页面
```

Siteverify Worker 的代码和测试在 [`siteverify-worker/`](./siteverify-worker/)。

## 项目结构

```text
public/                    验证页面静态文件
src/                       验证页面 Worker 代码
test/                      验证页面测试
siteverify-worker/         Siteverify Worker（单独部署）
wrangler.jsonc             验证页面 Worker 配置
```

## 安全提醒

- 绝不公开：Turnstile Secret Key、鉴权 Token、Cloudflare API Token、Tunnel 令牌、Bot Token
- 不在日志里记录 Telegram `initData`、nonce、Turnstile token
- Tunnel 只用来连 tg-watchbot，别顺手关掉 WebUI 自己的登录保护
- Turnstile 能挡大部分机器人，但不是百分之百，所以服务端还会二次核对 token、hostname 和 action

## 更新日志

**2026-07-28**

- 验证页面新增服务端状态预检：只有有效的待验证会话才渲染 Turnstile。
- 已认证用户或已进入算数题阶段的用户误点历史按钮时，页面直接提示当前状态并自动返回 Telegram。
- 新增 `/api/verify/status` 安全代理，只转发 Telegram `initData` 和 nonce，并过滤上游响应字段。
- 部署注意：Tunnel 的 Public Hostname 若配置了路径匹配，需同时放行 `/api/verify/turnstile` 和 `/api/verify/status`（如 `^/api/verify/(turnstile|status)$`），否则验证页报 `502 verification-request-failed`。

**2026-07-27**

- 验证页面与首页改版为统一的新 UI
- Siteverify Worker 新增可选的 Bearer 鉴权：配置 `SITEVERIFY_AUTH_TOKEN` 后，只接受携带相同 Token 的请求；tg-watchbot 侧对应变量为 `TURNSTILE_VERIFY_AUTH_TOKEN`
- 鉴权失败返回 `401`，`/health` 保持公开；未配置 Token 时行为与旧版一致，可平滑升级
- tg-watchbot 用户管理页可查看验证状态，支持对指定用户「重置验证（测试）」

相关文档：[Cloudflare Workers](https://developers.cloudflare.com/workers/) · [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) · [Turnstile 入门](https://developers.cloudflare.com/turnstile/get-started/) · [Turnstile 服务端验证](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
