# tg-watchbot Siteverify Worker

供 [tg-watchbot](https://github.com/u1ra/tg-watchbot) 调用的独立 Cloudflare Turnstile Siteverify Worker。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/u1ra/tg-watchbot-verify/tree/main/siteverify-worker)

## 一键部署

点击上方按钮后填写：

| 绑定 | 示例 | 说明 |
| --- | --- | --- |
| `TURNSTILE_SECRET_KEY` | `0x4AAAA...` | 对应 Turnstile Widget 的 **secret key**，不是公开 sitekey |
| `TURNSTILE_EXPECTED_HOSTNAME` | `tg-watchbot-verify.example.workers.dev` | 验证页面正式 hostname，不含协议和路径 |
| `TURNSTILE_EXPECTED_ACTION` | `turnstile-spin-v1` | 与验证页面、tg-watchbot 保持一致 |

部署完成后会获得类似：

```text
https://tg-watchbot-siteverify.<你的 Workers 子域>.workers.dev
```

将完整的 HTTPS 根地址填入 tg-watchbot WebUI 的 **Spin Siteverify Worker 地址**。不要附加 `/health`；根路径和 `/siteverify` 都可以接收验证请求。

健康检查：

```bash
curl https://tg-watchbot-siteverify.<你的 Workers 子域>.workers.dev/health
```

## 手动部署

```bash
npm install
cp .dev.vars.example .dev.vars
# 编辑 .dev.vars，填入真实 TURNSTILE_SECRET_KEY
# 编辑 wrangler.jsonc，填入正式 TURNSTILE_EXPECTED_HOSTNAME
npm test
npm run deploy
```

也可以先部署代码，再通过 Dashboard 设置 `TURNSTILE_EXPECTED_HOSTNAME`、`TURNSTILE_EXPECTED_ACTION`，并将 `TURNSTILE_SECRET_KEY` 添加为加密 Secret。

## 接口

- `POST /`：兼容 tg-watchbot 当前的 URL 编码请求。
- `POST /siteverify`：与根路径相同的别名。
- `GET /health`：不暴露配置或 secret 的健康检查。

Worker 接受 `token`、`cf-turnstile-response` 或 `response` 字段，调用 Cloudflare 官方 Siteverify，并在返回成功前再次核验 hostname 与 action。它不设置 CORS，设计用途是 tg-watchbot 服务端调用，不应由浏览器直接调用。
