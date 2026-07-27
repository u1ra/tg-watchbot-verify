const DEFAULT_ACTION = "turnstile-spin-v1";

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function isValidChallengeNonce(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

export function verificationSecurityHeaders(contentType = "text/html; charset=utf-8") {
  return {
    "Cache-Control": "no-store, max-age=0",
    "Content-Type": contentType,
    "Content-Security-Policy": [
      "default-src 'none'",
      "script-src 'self' https://telegram.org https://challenges.cloudflare.com",
      "style-src 'self'",
      "frame-src https://challenges.cloudflare.com",
      "connect-src 'self' https://challenges.cloudflare.com",
      "img-src 'self' data:",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors https://web.telegram.org https://*.telegram.org",
    ].join("; "),
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    Pragma: "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
  };
}

export function renderVerificationPage({
  nonce,
  siteKey,
  action = DEFAULT_ACTION,
}) {
  const safeNonce = escapeHtml(nonce);
  const safeSiteKey = escapeHtml(siteKey);
  const safeAction = escapeHtml(action || DEFAULT_ACTION);

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#0b1220">
  <title>身份验证 · tg-watchbot</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/verify.css">
  <script src="https://telegram.org/js/telegram-web-app.js" defer></script>
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" defer></script>
  <script src="/assets/verify.js" defer></script>
</head>
<body>
  <div class="ambient ambient-one" aria-hidden="true"></div>
  <div class="ambient ambient-two" aria-hidden="true"></div>

  <main
    class="verify-shell"
    id="verification-app"
    data-nonce="${safeNonce}"
    data-sitekey="${safeSiteKey}"
    data-action="${safeAction}"
  >
    <header class="brand-row">
      <a class="brand" href="/" aria-label="tg-watchbot 首页">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" role="img">
            <path d="M7.4 15.1 24.8 8c.8-.3 1.5.4 1.3 1.2l-3 14.2c-.2.9-1.2 1.2-1.9.7l-5-3.7-2.5 2.4c-.3.3-.8.1-.8-.3l.1-4.5 8.3-7.3c.3-.3-.1-.7-.5-.5L10.6 16.6l-3.2-1.1c-.2-.1-.2-.3 0-.4Z"/>
          </svg>
        </span>
        <span>tg-watchbot</span>
      </a>
      <span class="secure-chip">
        <span class="secure-dot" aria-hidden="true"></span>
        安全连接
      </span>
    </header>

    <section class="verify-card" aria-labelledby="page-title">
      <div class="stepper" aria-label="验证进度">
        <div class="step is-active" data-step="turnstile">
          <span class="step-index">1</span>
          <span class="step-copy">
            <strong>人机验证</strong>
            <small>Cloudflare</small>
          </span>
        </div>
        <span class="step-line" aria-hidden="true"></span>
        <div class="step" data-step="math">
          <span class="step-index">2</span>
          <span class="step-copy">
            <strong>算数题</strong>
            <small>Telegram</small>
          </span>
        </div>
      </div>

      <div class="hero-icon" aria-hidden="true">
        <svg viewBox="0 0 64 64" role="img">
          <path class="shield-fill" d="M32 5 53 13v16c0 14-8.9 24-21 30C19.9 53 11 43 11 29V13L32 5Z"/>
          <path class="shield-line" d="m22.5 31 6.2 6.2 13.8-14"/>
        </svg>
      </div>

      <div class="heading">
        <p class="eyebrow">第 1 / 2 步</p>
        <h1 id="page-title">确认你是真人</h1>
        <p class="intro" id="intro-copy">
          完成 Cloudflare 验证后，我们会回到 Telegram 继续最后一步。
        </p>
      </div>

      <div class="widget-stage" id="widget-stage">
        <div class="widget-loading" id="widget-loading" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
        <div id="turnstile-widget" aria-label="Cloudflare Turnstile 验证组件"></div>
      </div>

      <div class="status status-loading" id="status" role="status" aria-live="polite">
        <span class="status-icon" aria-hidden="true">
          <span class="spinner"></span>
        </span>
        <span class="status-copy">
          <strong id="status-title">正在建立安全连接</strong>
          <small id="status-detail">请稍候，不要关闭此页面</small>
        </span>
      </div>

      <div class="actions" id="actions" hidden>
        <button class="primary-button" id="primary-action" type="button">
          返回 Telegram
        </button>
        <button class="text-button" id="retry-action" type="button" hidden>
          重新验证
        </button>
      </div>

      <p class="privacy-note">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M6.5 8V6.5a3.5 3.5 0 1 1 7 0V8M5 8h10v8H5V8Z"/>
        </svg>
        验证结果由 Cloudflare 安全处理；本站不会保存你此前发送的消息。
      </p>
    </section>

    <footer>
      <span>Protected by Cloudflare Turnstile</span>
      <span aria-hidden="true">·</span>
      <span>tg-watchbot secure gate</span>
    </footer>
  </main>

  <noscript>
    <div class="noscript-message">请启用 JavaScript 后重新打开验证页面。</div>
  </noscript>
</body>
</html>`;
}

export function renderUnavailablePage() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <title>验证入口不可用 · tg-watchbot</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/verify.css">
</head>
<body class="simple-page">
  <main class="simple-card">
    <span class="error-symbol" aria-hidden="true">!</span>
    <p class="eyebrow">链接不可用</p>
    <h1>验证入口已失效</h1>
    <p>请返回 Telegram，与机器人重新对话并使用最新的“开始人机验证”按钮。</p>
  </main>
</body>
</html>`;
}
