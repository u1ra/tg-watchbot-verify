# tg-watchbot Siteverify Worker

这是 tg-watchbot 正式验证必须使用的第二个 Cloudflare Worker。

它负责保存 Turnstile secret，并向 Cloudflare 检查用户提交的 token。它不能代替验证页面 Worker，两个 Worker 都要部署。

## 一键部署（必须）

[![部署 Siteverify Worker](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify/tree/main/siteverify-worker)

部署时填写：

| 名称 | 填写内容 |
| --- | --- |
| `TURNSTILE_SECRET_KEY` | Turnstile Widget 的 secret，不是 sitekey |
| `TURNSTILE_EXPECTED_HOSTNAME` | 验证页面 Worker 的 hostname，不带 `https://` 和路径 |
| `TURNSTILE_EXPECTED_ACTION` | `turnstile-spin-v1` |

例如验证页面地址是：

```text
https://tg-watchbot-verify.example.workers.dev
```

那么 `TURNSTILE_EXPECTED_HOSTNAME` 填：

```text
tg-watchbot-verify.example.workers.dev
```

部署完成后，把得到的完整 HTTPS 地址填入 tg-watchbot WebUI 的“Spin Siteverify Worker 地址”：

```text
https://tg-watchbot-siteverify.example.workers.dev
```

不要在地址后面添加 `/health`。

## 检查是否成功

打开：

```text
https://你的-siteverify-地址/health
```

正常会返回：

```json
{"ok":true,"service":"tg-watchbot-siteverify","version":"1.0.0"}
```

直接打开 Worker 根地址时返回 `405` 是正常的。根地址只接收 tg-watchbot 发出的 POST 请求。

## 注意

- secret 只能保存在这个 Worker 的加密 Secret 中。
- 不要把 secret 写进代码、README、Git 或 tg-watchbot 配置。
- 这个 Worker 不需要设置 `TG_WATCHBOT_ORIGIN`。
- 最后仍需从 Telegram 完成一次真实验证，才能确认 hostname 和 action 完全正确。
