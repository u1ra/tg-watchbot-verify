const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const SERVICE_NAME = "tg-watchbot-siteverify";
const SERVICE_VERSION = "1.0.0";
const MAX_REQUEST_BODY_BYTES = 8_192;
const MAX_TOKEN_LENGTH = 2_048;
const UPSTREAM_TIMEOUT_MS = 6_000;
const HOSTNAME_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ACTION_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

function siteverifyError(code, status = 400) {
  return jsonResponse(
    {
      success: false,
      "error-codes": [code],
    },
    status,
  );
}

function unauthorized() {
  return jsonResponse(
    {
      success: false,
      "error-codes": ["unauthorized"],
    },
    401,
    { "WWW-Authenticate": 'Bearer realm="siteverify"' },
  );
}

function methodNotAllowed() {
  return siteverifyError("method-not-allowed", 405);
}

async function hasValidAuthorization(request, env) {
  const expectedToken = String(env.SITEVERIFY_AUTH_TOKEN || "").trim();
  if (!expectedToken) return true;

  const authorization = request.headers.get("Authorization") || "";
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  const providedToken = match ? match[1] : "";
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(providedToken)),
    crypto.subtle.digest("SHA-256", encoder.encode(expectedToken)),
  ]);
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
}

function normalizeHostname(value) {
  const hostname = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  return HOSTNAME_PATTERN.test(hostname) ? hostname : "";
}

function readConfiguration(env) {
  const secret = String(env.TURNSTILE_SECRET_KEY || "").trim();
  const expectedHostname = normalizeHostname(
    env.TURNSTILE_EXPECTED_HOSTNAME,
  );
  const expectedAction = String(
    env.TURNSTILE_EXPECTED_ACTION || "",
  ).trim();

  if (
    !secret ||
    !expectedHostname ||
    !ACTION_PATTERN.test(expectedAction)
  ) {
    return null;
  }

  return { secret, expectedHostname, expectedAction };
}

async function readLimitedText(request) {
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_REQUEST_BODY_BYTES
  ) {
    throw new RangeError("body-too-large");
  }
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > MAX_REQUEST_BODY_BYTES) {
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

function boundedString(value, maxLength) {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength
    ? value
    : "";
}

async function parsePayload(request) {
  const contentType = (
    request.headers.get("Content-Type") || ""
  ).toLowerCase();
  const bodyText = await readLimitedText(request);

  let values;
  if (contentType.startsWith("application/x-www-form-urlencoded")) {
    const form = new URLSearchParams(bodyText);
    values = Object.fromEntries(form.entries());
  } else if (contentType.startsWith("application/json")) {
    const parsed = JSON.parse(bodyText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new TypeError("invalid-json-body");
    }
    values = parsed;
  } else {
    throw new TypeError("unsupported-content-type");
  }

  const token =
    boundedString(values.token, MAX_TOKEN_LENGTH) ||
    boundedString(values["cf-turnstile-response"], MAX_TOKEN_LENGTH) ||
    boundedString(values.response, MAX_TOKEN_LENGTH);
  const remoteip = boundedString(values.remoteip, 64);

  return { token, remoteip };
}

function sanitizeString(value, maxLength) {
  return typeof value === "string" && value.length <= maxLength
    ? value
    : undefined;
}

function sanitizeSiteverifyResponse(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const errorCodes = Array.isArray(value["error-codes"])
    ? value["error-codes"]
        .filter(
          (code) =>
            typeof code === "string" &&
            code.length > 0 &&
            code.length <= 64,
        )
        .slice(0, 16)
    : [];
  const result = {
    success: value.success === true,
    "error-codes": errorCodes,
  };

  for (const [field, maxLength] of [
    ["challenge_ts", 64],
    ["hostname", 253],
    ["action", 32],
    ["cdata", 255],
  ]) {
    const sanitized = sanitizeString(value[field], maxLength);
    if (sanitized !== undefined) result[field] = sanitized;
  }

  return result;
}

function rejectMismatch(result, code) {
  return {
    ...result,
    success: false,
    "error-codes": [code],
  };
}

async function verifyToken(request, env, fetchImpl) {
  const configuration = readConfiguration(env);
  if (!configuration) {
    return siteverifyError("siteverify-not-configured", 503);
  }

  let payload;
  try {
    payload = await parsePayload(request);
  } catch (error) {
    const code =
      error instanceof TypeError &&
      error.message === "unsupported-content-type"
        ? "invalid-content-type"
        : "bad-request";
    return siteverifyError(code, code === "invalid-content-type" ? 415 : 400);
  }

  if (!payload.token) {
    return siteverifyError("missing-input-response", 400);
  }

  const upstreamBody = new URLSearchParams({
    secret: configuration.secret,
    response: payload.token,
    idempotency_key: crypto.randomUUID(),
  });
  const remoteip =
    payload.remoteip ||
    boundedString(request.headers.get("CF-Connecting-IP"), 64);
  if (remoteip) upstreamBody.set("remoteip", remoteip);

  let upstream;
  try {
    upstream = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      body: upstreamBody.toString(),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "turnstile_siteverify_failed",
        error: error instanceof Error ? error.name : "UnknownError",
      }),
    );
    return siteverifyError("internal-error", 502);
  }

  if (!upstream.ok) {
    console.error(
      JSON.stringify({
        event: "turnstile_siteverify_http_error",
        upstream_status: upstream.status,
      }),
    );
    return siteverifyError("internal-error", 502);
  }

  let result;
  try {
    result = sanitizeSiteverifyResponse(await upstream.json());
  } catch {
    result = null;
  }
  if (!result) {
    return siteverifyError("internal-error", 502);
  }

  if (result.success) {
    if (
      normalizeHostname(result.hostname) !==
      configuration.expectedHostname
    ) {
      result = rejectMismatch(result, "hostname-mismatch");
    } else if (result.action !== configuration.expectedAction) {
      result = rejectMismatch(result, "action-mismatch");
    }
  }

  return jsonResponse(result);
}

export async function handleRequest(request, env, fetchImpl = fetch) {
  const { pathname } = new URL(request.url);

  if (pathname === "/health" || pathname === "/healthz") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return methodNotAllowed();
    }
    return jsonResponse({
      ok: true,
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
    });
  }

  if (pathname !== "/" && pathname !== "/siteverify") {
    return siteverifyError("not-found", 404);
  }
  if (request.method !== "POST") {
    return methodNotAllowed();
  }
  if (!(await hasValidAuthorization(request, env))) {
    return unauthorized();
  }

  return verifyToken(request, env, fetchImpl);
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
