import {
  isValidChallengeNonce,
  renderUnavailablePage,
  renderVerificationPage,
  verificationSecurityHeaders,
} from "./verification-page.js";

const UPSTREAM_STATUS_PATH = "/api/verify/status";
const UPSTREAM_TURNSTILE_PATH = "/api/verify/turnstile";
const DEFAULT_ACTION = "turnstile-spin-v1";
const MAX_REQUEST_BODY_BYTES = 40_000;
const MAX_UPSTREAM_BODY_BYTES = 8_000;
const UPSTREAM_TIMEOUT_MS = 10_000;
const VERIFICATION_STATUSES = new Set([
  "cooldown",
  "pending_math",
  "pending_turnstile",
  "verified",
]);

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return Response.json(body, {
    status,
    headers: {
      ...verificationSecurityHeaders("application/json; charset=utf-8"),
      ...extraHeaders,
    },
  });
}

function methodNotAllowed(allowedMethods) {
  return jsonResponse(
    { ok: false, error: "method-not-allowed" },
    405,
    { Allow: allowedMethods.join(", ") },
  );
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

async function readLimitedText(message, maxBytes) {
  const declaredLength = Number(message.headers.get("Content-Length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new RangeError("body-too-large");
  }
  if (!message.body) return "";

  const reader = message.body.getReader();
  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > maxBytes) {
        await reader.cancel("body-too-large");
        throw new RangeError("body-too-large");
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function readAndValidateForm(bodyText, requireToken = true) {
  const form = new URLSearchParams(bodyText);
  const initData = form.get("init_data") || "";
  const nonce = form.get("nonce") || "";
  const token = form.get("cf-turnstile-response") || "";

  if (
    !initData ||
    initData.length > 8192 ||
    !isValidChallengeNonce(nonce) ||
    (requireToken && !token) ||
    token.length > 2048
  ) {
    return null;
  }

  const canonical = new URLSearchParams({
    init_data: initData,
    nonce,
  });
  if (requireToken) canonical.set("cf-turnstile-response", token);
  return canonical;
}

export function handleVerificationPage(request, env) {
  const url = new URL(request.url);
  const nonce = url.searchParams.get("nonce") || "";
  const siteKey = String(env.TURNSTILE_SITE_KEY || "").trim();
  const upstreamOrigin = normalizeUpstreamOrigin(env.TG_WATCHBOT_ORIGIN);
  const action =
    String(env.TURNSTILE_EXPECTED_ACTION || "").trim() || DEFAULT_ACTION;

  const available =
    isValidChallengeNonce(nonce) &&
    siteKey.length > 0 &&
    siteKey.length <= 256 &&
    upstreamOrigin;
  const body = available
    ? renderVerificationPage({ nonce, siteKey, action })
    : renderUnavailablePage();

  return new Response(request.method === "HEAD" ? null : body, {
    status: available ? 200 : 503,
    headers: verificationSecurityHeaders(),
  });
}

async function forwardVerificationRequest(
  request,
  env,
  upstreamPath,
  requireToken,
  fetchImpl,
) {
  const upstreamOrigin = normalizeUpstreamOrigin(env.TG_WATCHBOT_ORIGIN);
  if (!upstreamOrigin) {
    return jsonResponse(
      { ok: false, error: "verification-unavailable" },
      503,
    );
  }

  const contentType = request.headers.get("Content-Type") || "";
  if (
    !contentType
      .toLowerCase()
      .startsWith("application/x-www-form-urlencoded")
  ) {
    return jsonResponse({ ok: false, error: "invalid-request" }, 400);
  }

  let bodyText;
  try {
    bodyText = await readLimitedText(request, MAX_REQUEST_BODY_BYTES);
  } catch {
    return jsonResponse({ ok: false, error: "invalid-request" }, 400);
  }

  const upstreamForm = readAndValidateForm(bodyText, requireToken);
  if (!upstreamForm) {
    return jsonResponse({ ok: false, error: "invalid-request" }, 400);
  }

  try {
    const upstream = await fetchImpl(`${upstreamOrigin}${upstreamPath}`, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": "tg-watchbot-verify-worker/1.0",
      },
      body: upstreamForm.toString(),
    });

    const upstreamContentType =
      upstream.headers.get("Content-Type")?.toLowerCase() || "";
    if (!upstreamContentType.startsWith("application/json")) {
      throw new TypeError("invalid-upstream-content-type");
    }

    const responseText = await readLimitedText(
      upstream,
      MAX_UPSTREAM_BODY_BYTES,
    );
    const result = JSON.parse(responseText);
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new TypeError("invalid-upstream-response");
    }

    const sanitized = { ok: result.ok === true };
    if (
      typeof result.error === "string" &&
      result.error.length > 0 &&
      result.error.length <= 128 &&
      /^[a-z0-9-]+$/.test(result.error)
    ) {
      sanitized.error = result.error;
    }
    if (typeof result.question_sent === "boolean") {
      sanitized.question_sent = result.question_sent;
    }
    if (
      typeof result.status === "string" &&
      VERIFICATION_STATUSES.has(result.status)
    ) {
      sanitized.status = result.status;
    }
    if (
      Number.isSafeInteger(result.retry_after) &&
      result.retry_after >= 0
    ) {
      sanitized.retry_after = result.retry_after;
    }

    const status =
      upstream.status >= 200 && upstream.status <= 599 ? upstream.status : 502;
    return jsonResponse(sanitized, status);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "verification_upstream_failed",
        error: error instanceof Error ? error.name : "UnknownError",
      }),
    );
    return jsonResponse(
      { ok: false, error: "verification-request-failed" },
      502,
    );
  }
}

export async function forwardVerification(request, env, fetchImpl = fetch) {
  return forwardVerificationRequest(
    request,
    env,
    UPSTREAM_TURNSTILE_PATH,
    true,
    fetchImpl,
  );
}

export async function forwardVerificationStatus(
  request,
  env,
  fetchImpl = fetch,
) {
  return forwardVerificationRequest(
    request,
    env,
    UPSTREAM_STATUS_PATH,
    false,
    fetchImpl,
  );
}

export async function handleRequest(request, env) {
  const { pathname } = new URL(request.url);

  if (pathname === "/verify/telegram") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return methodNotAllowed(["GET", "HEAD"]);
    }
    return handleVerificationPage(request, env);
  }

  if (pathname === "/api/verify/turnstile") {
    if (request.method !== "POST") {
      return methodNotAllowed(["POST"]);
    }
    return forwardVerification(request, env);
  }

  if (pathname === "/api/verify/status") {
    if (request.method !== "POST") {
      return methodNotAllowed(["POST"]);
    }
    return forwardVerificationStatus(request, env);
  }

  if (!env.ASSETS || typeof env.ASSETS.fetch !== "function") {
    return jsonResponse({ ok: false, error: "assets-unavailable" }, 503);
  }
  return env.ASSETS.fetch(request);
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
