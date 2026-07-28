(() => {
  "use strict";

  const app = document.getElementById("verification-app");
  if (!app) return;

  const elements = {
    actions: document.getElementById("actions"),
    intro: document.getElementById("intro-copy"),
    loading: document.getElementById("widget-loading"),
    primary: document.getElementById("primary-action"),
    retry: document.getElementById("retry-action"),
    stage: document.getElementById("widget-stage"),
    status: document.getElementById("status"),
    statusDetail: document.getElementById("status-detail"),
    statusTitle: document.getElementById("status-title"),
    stepMath: document.querySelector('[data-step="math"]'),
    stepTurnstile: document.querySelector('[data-step="turnstile"]'),
  };

  const state = {
    submitting: false,
    widgetId: null,
  };

  const tg = window.Telegram && window.Telegram.WebApp;
  const nonce = app.dataset.nonce || "";
  const siteKey = app.dataset.sitekey || "";
  const action = app.dataset.action || "turnstile-spin-v1";

  function setStatus(kind, title, detail) {
    elements.status.className = `status status-${kind}`;
    elements.statusTitle.textContent = title;
    elements.statusDetail.textContent = detail;
    elements.status.querySelector(".status-icon").innerHTML =
      kind === "loading"
        ? '<span class="spinner"></span>'
        : kind === "success"
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.5 12.5 3.5 3.5 7.5-8"/></svg>'
          : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v6m0 4h.01"/></svg>';
  }

  function showActions({ retry = false } = {}) {
    elements.actions.hidden = false;
    elements.retry.hidden = !retry;
  }

  function closeMiniApp() {
    if (tg && typeof tg.close === "function") {
      tg.close();
      return;
    }
    if (window.history.length > 1) window.history.back();
  }

  function resetWidget() {
    state.submitting = false;
    if (window.turnstile && state.widgetId !== null) {
      window.turnstile.reset(state.widgetId);
      setStatus(
        "ready",
        "请完成下方验证",
        "验证通常只需几秒钟",
      );
    } else {
      window.location.reload();
    }
  }

  function errorMessage(code) {
    const messages = {
      "challenge-already-used": [
        "这个验证入口已使用",
        "请返回 Telegram 获取新的验证按钮",
      ],
      "invalid-or-expired-challenge": [
        "验证入口已过期",
        "请返回 Telegram 重新获取验证入口",
      ],
      "invalid-telegram-session": [
        "Telegram 会话已过期",
        "请从机器人发送的按钮重新打开",
      ],
      "invalid-user": [
        "无法确认当前用户",
        "请返回 Telegram 后重新发起验证",
      ],
      "rate-limited": [
        "操作太频繁",
        "请稍候片刻再重新尝试",
      ],
      "turnstile-failed": [
        "Cloudflare 验证未通过",
        "请检查网络后重新尝试",
      ],
      "turnstile-action-mismatch": [
        "验证配置不匹配",
        "请联系机器人管理员检查 action 配置",
      ],
      "turnstile-hostname-mismatch": [
        "验证域名不匹配",
        "请联系机器人管理员检查域名配置",
      ],
      "verification-request-failed": [
        "暂时无法连接验证服务",
        "请检查网络，稍后重新尝试",
      ],
      "verification-unavailable": [
        "验证服务暂不可用",
        "请稍后重试或联系机器人管理员",
      ],
    };
    return (
      messages[code] || [
        "验证没有完成",
        "请返回 Telegram 重新获取验证入口",
      ]
    );
  }

  function finishWithoutWidget({
    kind,
    title,
    detail,
    intro,
    progress,
    closeAfter = 0,
  }) {
    elements.loading.hidden = true;
    elements.stage.hidden = true;
    elements.intro.textContent = intro;
    if (progress === "pending_math" || progress === "verified") {
      elements.stepTurnstile.classList.remove("is-active");
      elements.stepTurnstile.classList.add("is-complete");
      elements.stepMath.classList.add(
        progress === "verified" ? "is-complete" : "is-active",
      );
    }
    setStatus(kind, title, detail);
    showActions();
    elements.retry.hidden = true;
    if (kind === "success" && tg && tg.HapticFeedback) {
      tg.HapticFeedback.notificationOccurred("success");
    }
    if (closeAfter > 0) window.setTimeout(closeMiniApp, closeAfter);
  }

  async function preflight() {
    setStatus("loading", "正在确认认证状态", "请稍候，不要关闭此页面");
    const body = new URLSearchParams({
      init_data: tg.initData,
      nonce,
    });
    try {
      const response = await fetch("/api/verify/status", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: body.toString(),
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true) {
        const error = new Error("verification-preflight-failed");
        error.code = result.error || "verification-request-failed";
        throw error;
      }
      if (result.status === "verified") {
        finishWithoutWidget({
          kind: "success",
          title: "你已经完成认证",
          detail: "无需再次验证，即将返回 Telegram",
          intro: "这个历史验证入口已经完成使命啦，无需重复操作。",
          progress: "verified",
          closeAfter: 1400,
        });
        return;
      }
      if (result.status === "pending_math") {
        finishWithoutWidget({
          kind: "success",
          title: "第一阶段已经通过",
          detail: "请返回 Telegram 回答机器人发送的算数题",
          intro: "Cloudflare 验证已经完成，接下来只需在 Telegram 完成最后一步。",
          progress: "pending_math",
          closeAfter: 2400,
        });
        return;
      }
      if (result.status === "cooldown") {
        finishWithoutWidget({
          kind: "error",
          title: "验证正在冷却",
          detail: `请约 ${result.retry_after || 1} 秒后重新获取验证入口`,
          intro: "连续验证失败次数较多，请稍后再试。",
        });
        return;
      }
      if (result.status !== "pending_turnstile") {
        const error = new Error("verification-preflight-failed");
        error.code = "verification-request-failed";
        throw error;
      }
      renderWidget();
    } catch (error) {
      const [title, detail] = errorMessage(
        error.code || "verification-request-failed",
      );
      finishWithoutWidget({
        kind: "error",
        title,
        detail,
        intro: "当前入口无法继续验证，请返回 Telegram 后重试。",
      });
      if (tg && tg.HapticFeedback) {
        tg.HapticFeedback.notificationOccurred("error");
      }
    }
  }

  async function submitToken(token) {
    if (state.submitting) return;
    if (!tg || !tg.initData) {
      setStatus(
        "error",
        "请从 Telegram 打开",
        "只能使用机器人消息中的验证按钮进入",
      );
      showActions();
      return;
    }

    state.submitting = true;
    setStatus("loading", "正在核验", "请保持页面打开，不要重复操作");
    elements.stage.classList.add("is-submitting");

    const body = new URLSearchParams({
      init_data: tg.initData,
      nonce,
      "cf-turnstile-response": token,
    });

    try {
      const response = await fetch("/api/verify/turnstile", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: body.toString(),
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true) {
        const error = new Error("verification-failed");
        error.code = result.error || "verification-failed";
        throw error;
      }

      elements.stage.hidden = true;
      elements.stepTurnstile.classList.remove("is-active");
      elements.stepTurnstile.classList.add("is-complete");
      elements.stepMath.classList.add("is-active");
      elements.intro.textContent = result.question_sent
        ? "第一阶段已完成。机器人已发送算数题，请返回 Telegram 直接回复数字答案。"
        : "第一阶段已完成。请返回 Telegram；若未看到算数题，请重新发送一条消息。";
      setStatus(
        "success",
        "第一阶段验证通过",
        result.question_sent
          ? "接下来请在 Telegram 完成算数题"
          : "请返回 Telegram 继续操作",
      );
      showActions();
      elements.retry.hidden = true;

      if (tg && tg.HapticFeedback) {
        tg.HapticFeedback.notificationOccurred("success");
      }
      window.setTimeout(closeMiniApp, 2600);
    } catch (error) {
      state.submitting = false;
      elements.stage.classList.remove("is-submitting");
      const [title, detail] = errorMessage(error.code);
      setStatus("error", title, detail);
      showActions({ retry: true });
      if (window.turnstile && state.widgetId !== null) {
        window.turnstile.reset(state.widgetId);
      }
      if (tg && tg.HapticFeedback) {
        tg.HapticFeedback.notificationOccurred("error");
      }
    }
  }

  function renderWidget(attempt = 0) {
    if (!window.turnstile) {
      if (attempt < 40) {
        window.setTimeout(() => renderWidget(attempt + 1), 250);
        return;
      }
      elements.loading.hidden = true;
      setStatus(
        "error",
        "验证组件加载失败",
        "请检查网络连接后重新尝试",
      );
      showActions({ retry: true });
      return;
    }

    try {
      state.widgetId = window.turnstile.render("#turnstile-widget", {
        sitekey: siteKey,
        action,
        theme: "auto",
        language: "zh-cn",
        size: "flexible",
        callback: submitToken,
        "expired-callback": () => {
          state.submitting = false;
          setStatus("error", "验证已过期", "请重新完成下方验证");
        },
        "error-callback": () => {
          state.submitting = false;
          setStatus(
            "error",
            "验证组件暂时不可用",
            "请检查网络后重新尝试",
          );
        },
      });
      elements.loading.hidden = true;
      setStatus("ready", "请完成下方验证", "验证通常只需几秒钟");
    } catch {
      elements.loading.hidden = true;
      setStatus(
        "error",
        "验证组件无法启动",
        "请返回 Telegram 后重新打开验证入口",
      );
      showActions({ retry: true });
    }
  }

  elements.primary.addEventListener("click", closeMiniApp);
  elements.retry.addEventListener("click", resetWidget);

  if (tg) {
    tg.ready();
    tg.expand();
    if (tg.BackButton) {
      tg.BackButton.show();
      tg.BackButton.onClick(closeMiniApp);
    }
  }

  if (!tg || !tg.initData) {
    elements.loading.hidden = true;
    elements.stage.classList.add("is-disabled");
    setStatus(
      "error",
      "请从 Telegram 打开",
      "使用机器人消息中的“开始人机验证”按钮",
    );
    showActions();
    return;
  }

  preflight();
})();
