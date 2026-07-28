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
  <meta name="theme-color" content="#ffe9f4">
  <title>身份验证 · tg-watchbot</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/verify.css?v=20260727">
  <script src="https://telegram.org/js/telegram-web-app.js" defer></script>
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" defer></script>
  <script src="/assets/verify.js?v=20260728" defer></script>
</head>
<body>
  <div class="sky" aria-hidden="true">
    <div class="cloud cloud-one"></div>
    <div class="cloud cloud-two"></div>
    <span class="star"></span>
    <span class="star"></span>
    <span class="star"></span>
    <span class="star"></span>
    <span class="star"></span>
    <span class="star"></span>
    <span class="petal"></span>
    <span class="petal"></span>
    <span class="petal"></span>
    <span class="petal"></span>
    <span class="petal"></span>
    <span class="petal"></span>
    <span class="petal"></span>
    <span class="petal"></span>
  </div>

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
        <svg viewBox="0 0 96 96" role="img">
          <path class="mascot-ear" d="M27 40 20 14l22 12Z"/>
          <path class="mascot-ear-inner" d="M28 32l-3-12 11 6Z"/>
          <path class="mascot-ear" d="M69 40 76 14 54 26Z"/>
          <path class="mascot-ear-inner" d="M68 32l3-12-11 6Z"/>
          <circle class="mascot-face" cx="48" cy="54" r="27"/>
          <ellipse class="mascot-blush" cx="33" cy="61" rx="5" ry="3.2"/>
          <ellipse class="mascot-blush" cx="63" cy="61" rx="5" ry="3.2"/>
          <path class="mascot-eye" d="M35 52a4 4 0 0 1 8 0"/>
          <path class="mascot-eye" d="M53 52a4 4 0 0 1 8 0"/>
          <path class="mascot-mouth" d="M44 60q4 4.5 8 0"/>
          <path class="mascot-spark" d="m48 22 1.6 3.6 3.6 1.6-3.6 1.6L48 32.4l-1.6-3.6-3.6-1.6 3.6-1.6Z"/>
          <circle class="badge" cx="71" cy="72" r="13"/>
          <path class="badge-check" d="m65 72 4 4 8-8.5"/>
        </svg>
        <span class="hero-spark spark-one"></span>
        <span class="hero-spark spark-two"></span>
      </div>

      <div class="heading">
        <p class="eyebrow">第 1 / 2 步</p>
        <h1 id="page-title">确认你是人类小伙伴</h1>
        <p class="intro" id="intro-copy">
          完成下方验证后，我们就会回到 Telegram 继续最后一步啦 ♪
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
  <meta name="theme-color" content="#ffe9f4">
  <title>验证入口不可用 · tg-watchbot</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/verify.css?v=20260727">
</head>
<body class="simple-page">
  <div class="sky" aria-hidden="true">
    <div class="cloud cloud-one"></div>
    <div class="cloud cloud-two"></div>
    <span class="star"></span>
    <span class="star"></span>
    <span class="star"></span>
    <span class="petal"></span>
    <span class="petal"></span>
    <span class="petal"></span>
    <span class="petal"></span>
  </div>
  <main class="simple-card">
    <span class="error-symbol" aria-hidden="true">
      <svg viewBox="0 0 48 48" role="img">
        <path class="sad-face" d="M24 5a19 19 0 1 0 0 38 19 19 0 0 0 0-38Z"/>
        <path class="sad-eye" d="M14 21a3 3 0 0 1 6 0"/>
        <path class="sad-eye" d="M28 21a3 3 0 0 1 6 0"/>
        <path class="sad-mouth" d="M17 33q7-6 14 0"/>
      </svg>
    </span>
    <p class="eyebrow">链接不可用</p>
    <h1>验证入口已失效</h1>
    <p>请返回 Telegram，与机器人重新对话并使用最新的“开始人机验证”按钮。</p>
  </main>
</body>
</html>`;
}
