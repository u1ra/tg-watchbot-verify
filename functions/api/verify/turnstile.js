import {
  isValidChallengeNonce,
  verificationSecurityHeaders,
} from "../../../src/verification-page.js";

const UPSTREAM_PATH = "/api/verify/turnstile";
const MAX_BODY_BYTES = 40_000;
const UPSTREAM_TIMEOUT_MS = 10_000;

function jsonResponse(body, status = 200) {
  return Response.json(body, {
    status,
    headers: verificationSecurityHeaders("application/json; charset=utf-8"),
  });
}

export function normalizeUpstreamOrigin(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;

  try {
    const url = new URL(raw);
    const isLoopback = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(
      url.hostname,
    );
    if (url.protocol !== "https:" && !(isLoopback && url.protocol === "http:")) {
      return null;
    }
    if (url.username || url.password || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function readAndValidateForm(bodyText) {
  const form = new URLSearchParams(bodyText);
  const initData = form.get("init_data") || "";
  const nonce = form.get("nonce") || "";
  const token = form.get("cf-turnstile-response") || "";

  if (
    !initData ||
    initData.length > 8192 ||
    !isValidChallengeNonce(nonce) ||
    !token ||
    token.length > 2048
  ) {
    return null;
  }

  return new URLSearchParams({
    init_data: initData,
    nonce,
    "cf-turnstile-response": token,
  });
}

export async function forwardVerification(request, env, fetchImpl = fetch) {
  const upstreamOrigin = normalizeUpstreamOrigin(env.TG_WATCHBOT_ORIGIN);
  if (!upstreamOrigin) {
    return jsonResponse(
      { ok: false, error: "verification-unavailable" },
      503,
    );
  }

  const contentType = request.headers.get("Content-Type") || "";
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (
    !contentType
      .toLowerCase()
      .startsWith("application/x-www-form-urlencoded") ||
    (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES)
  ) {
    return jsonResponse({ ok: false, error: "invalid-request" }, 400);
  }

  let bodyText;
  try {
    bodyText = await request.text();
  } catch {
    return jsonResponse({ ok: false, error: "invalid-request" }, 400);
  }
  if (new TextEncoder().encode(bodyText).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: "invalid-request" }, 400);
  }

  const upstreamForm = readAndValidateForm(bodyText);
  if (!upstreamForm) {
    return jsonResponse({ ok: false, error: "invalid-request" }, 400);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstream = await fetchImpl(`${upstreamOrigin}${UPSTREAM_PATH}`, {
      method: "POST",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": "tg-watchbot-verify-pages/1.0",
      },
      body: upstreamForm.toString(),
    });

    const responseText = await upstream.text();
    let result;
    try {
      result = JSON.parse(responseText);
    } catch {
      throw new Error("invalid-upstream-response");
    }

    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("invalid-upstream-response");
    }

    const sanitized = {
      ok: result.ok === true,
    };
    if (typeof result.error === "string") sanitized.error = result.error;
    if (typeof result.question_sent === "boolean") {
      sanitized.question_sent = result.question_sent;
    }

    const status =
      upstream.status >= 200 && upstream.status <= 599 ? upstream.status : 502;
    return jsonResponse(sanitized, status);
  } catch {
    return jsonResponse(
      { ok: false, error: "verification-request-failed" },
      502,
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function onRequestPost({ request, env }) {
  return forwardVerification(request, env);
}

export async function onRequestOptions() {
  return jsonResponse({ ok: false, error: "method-not-allowed" }, 405);
}
