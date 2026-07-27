# tg-watchbot Siteverify Worker（服务端验证云端程序）

这是 tg-watchbot 正式验证必须使用的第二个 Cloudflare Worker（云端程序）。

它负责保存 Turnstile secret（私密密钥），并向 Cloudflare 检查用户提交的 token（验证令牌）。它不能代替验证页面 Worker（验证页面云端程序），两个 Worker 都要部署。

2026-07-27 安全更新：本 Worker 支持可选的 `SITEVERIFY_AUTH_TOKEN` Bearer 鉴权。正式环境建议启用，并在 tg-watchbot 中以 `TURNSTILE_VERIFY_AUTH_TOKEN` 配置相同值；健康检查端点继续公开。

## 一键部署 Siteverify Worker（服务端验证云端程序，必须）

[![部署 Siteverify Worker](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify/tree/main/siteverify-worker)

按钮上的 “Deploy to Cloudflare” 中文意思是“部署到 Cloudflare”。

部署时填写：

| 名称 | 填写内容 |
| --- | --- |
| `TURNSTILE_SECRET_KEY` | Turnstile Widget（验证组件）的 secret（私密密钥），不是 sitekey（站点公钥） |
| `SITEVERIFY_AUTH_TOKEN` | 可选但强烈建议；只允许 tg-watchbot 调用本 Worker 的随机鉴权 Token，必须与 tg-watchbot 的 `TURNSTILE_VERIFY_AUTH_TOKEN` 完全相同 |
| `TURNSTILE_EXPECTED_HOSTNAME` | 验证页面 Worker（云端程序）的 hostname（主机名），不带 `https://` 和路径 |
| `TURNSTILE_EXPECTED_ACTION` | `turnstile-spin-v1` |

可以用下面的命令生成鉴权 Token：

```bash
openssl rand -hex 32
```

不要使用 Turnstile secret 充当鉴权 Token。部署时将生成值保存为本 Worker 的加密 `SITEVERIFY_AUTH_TOKEN` Secret，并将同一个值填写到 tg-watchbot WebUI 的“Siteverify 鉴权 Token”字段。

例如验证页面 Worker（云端程序）地址是：

```text
https://tg-watchbot-verify.example.workers.dev
```

那么 `TURNSTILE_EXPECTED_HOSTNAME`（预期主机名）填：

```text
tg-watchbot-verify.example.workers.dev
```

部署完成后，把得到的完整 HTTPS（加密访问）地址填入 tg-watchbot WebUI（网页管理界面）的“Spin Siteverify Worker 地址（服务端验证地址）”：

```text
https://tg-watchbot-siteverify.example.workers.dev
```

不要在地址后面添加 `/health`。

代码兼容未配置鉴权 Token 的旧部署；新部署强烈建议同时配置两端。只在 Worker 一端设置 `SITEVERIFY_AUTH_TOKEN`、但没有给 tg-watchbot 设置相同值时，正式验证会返回 `401 Unauthorized` 并失败。

## 检查是否成功

打开：

```text
https://你的-siteverify-地址/health
```

正常会返回：

```json
{"ok":true,"service":"tg-watchbot-siteverify","version":"1.0.0"}
```

健康检查始终保持公开，不需要 Bearer Token。

直接打开 Worker（云端程序）根地址时返回 `405` 是正常的。根地址只接收 tg-watchbot 发出的 POST（提交）请求。

## 注意

- secret（私密密钥）只能保存在这个 Worker（云端程序）的加密 Secret（加密密钥）中。
- `SITEVERIFY_AUTH_TOKEN` 也必须保存为加密 Secret；它可以作为 `TURNSTILE_VERIFY_AUTH_TOKEN` 保存在 tg-watchbot 服务端 `.env`，但不能进入浏览器、日志或 Git。
- 不要把 Turnstile secret 写进代码、README（说明文档）、Git（代码仓库）或 tg-watchbot 配置。
- 这个 Worker 不需要设置 `TG_WATCHBOT_ORIGIN`。
- 最后仍需从 Telegram 完成一次真实验证，才能确认 hostname（主机名）和 action（动作标识）完全正确。
