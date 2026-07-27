import assert from "node:assert/strict";
import test from "node:test";

import { handleRequest } from "../src/index.js";

if (typeof crypto.subtle.timingSafeEqual !== "function") {
  Object.defineProperty(crypto.subtle, "timingSafeEqual", {
    configurable: true,
    value(left, right) {
      const leftBytes = new Uint8Array(left);
      const rightBytes = new Uint8Array(right);
      if (leftBytes.byteLength !== rightBytes.byteLength) return false;
      let difference = 0;
      for (let index = 0; index < leftBytes.byteLength; index += 1) {
        difference |= leftBytes[index] ^ rightBytes[index];
      }
      return difference === 0;
    },
  });
}

const env = {
  TURNSTILE_SECRET_KEY: "test-secret",
  TURNSTILE_EXPECTED_HOSTNAME: "verify.example.com",
  TURNSTILE_EXPECTED_ACTION: "turnstile-spin-v1",
};

function verificationRequest(body, options = {}) {
  return new Request(options.url || "https://siteverify.example.com/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      ...(options.headers || {}),
    },
    body: new URLSearchParams(body),
  });
}

test("health endpoint reports service status without configuration data", async () => {
  const response = await handleRequest(
    new Request("https://siteverify.example.com/health"),
    {},
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    service: "tg-watchbot-siteverify",
    version: "1.0.0",
  });
  assert.equal(response.headers.get("Cache-Control"), "no-store, max-age=0");
});

test("optional bearer authentication protects verification routes", async () => {
  const protectedEnv = {
    ...env,
    SITEVERIFY_AUTH_TOKEN: "shared-siteverify-token",
  };
  let upstreamCalls = 0;
  const fetchMock = async () => {
    upstreamCalls += 1;
    return Response.json({
      success: true,
      hostname: "verify.example.com",
      action: "turnstile-spin-v1",
      "error-codes": [],
    });
  };

  for (const authorization of [
    undefined,
    "Basic shared-siteverify-token",
    "Bearer wrong-token",
  ]) {
    const headers = authorization
      ? { Authorization: authorization }
      : undefined;
    const response = await handleRequest(
      verificationRequest(
        { token: "test-token" },
        { headers },
      ),
      protectedEnv,
      fetchMock,
    );
    assert.equal(response.status, 401);
    assert.equal(
      response.headers.get("WWW-Authenticate"),
      'Bearer realm="siteverify"',
    );
    assert.deepEqual(await response.json(), {
      success: false,
      "error-codes": ["unauthorized"],
    });
  }
  assert.equal(upstreamCalls, 0);

  const authorized = await handleRequest(
    verificationRequest(
      { token: "test-token" },
      { headers: { Authorization: "Bearer shared-siteverify-token" } },
    ),
    protectedEnv,
    fetchMock,
  );
  assert.equal(authorized.status, 200);
  assert.equal((await authorized.json()).success, true);
  assert.equal(upstreamCalls, 1);
});

test("health endpoint stays public when bearer authentication is enabled", async () => {
  const response = await handleRequest(
    new Request("https://siteverify.example.com/health"),
    { ...env, SITEVERIFY_AUTH_TOKEN: "shared-siteverify-token" },
  );

  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
});

test("fails closed when the secret, hostname, or action is missing", async () => {
  const response = await handleRequest(
    verificationRequest({ token: "test-token" }),
    {
      TURNSTILE_SECRET_KEY: "",
      TURNSTILE_EXPECTED_HOSTNAME: "",
      TURNSTILE_EXPECTED_ACTION: "",
    },
  );

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    success: false,
    "error-codes": ["siteverify-not-configured"],
  });
});

test("accepts tg-watchbot form aliases and calls canonical Siteverify", async () => {
  let upstreamRequest;
  const response = await handleRequest(
    verificationRequest({
      token: "turnstile-token",
      "cf-turnstile-response": "turnstile-token",
      remoteip: "203.0.113.8",
    }),
    env,
    async (url, init) => {
      upstreamRequest = { url, init };
      return Response.json({
        success: true,
        hostname: "verify.example.com",
        action: "turnstile-spin-v1",
        challenge_ts: "2026-07-27T00:00:00.000Z",
        "error-codes": [],
      });
    },
  );

  assert.equal(response.status, 200);
  assert.equal((await response.json()).success, true);
  assert.equal(
    upstreamRequest.url,
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
  );
  const upstreamForm = new URLSearchParams(upstreamRequest.init.body);
  assert.equal(upstreamForm.get("secret"), "test-secret");
  assert.equal(upstreamForm.get("response"), "turnstile-token");
  assert.equal(upstreamForm.get("remoteip"), "203.0.113.8");
  assert.match(
    upstreamForm.get("idempotency_key"),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
});

test("uses CF-Connecting-IP when tg-watchbot omits remoteip", async () => {
  let upstreamForm;
  const request = verificationRequest(
    { "cf-turnstile-response": "turnstile-token" },
    { headers: { "CF-Connecting-IP": "198.51.100.5" } },
  );

  const response = await handleRequest(request, env, async (_url, init) => {
    upstreamForm = new URLSearchParams(init.body);
    return Response.json({
      success: false,
      "error-codes": ["invalid-input-response"],
    });
  });

  assert.equal(response.status, 200);
  assert.equal(upstreamForm.get("remoteip"), "198.51.100.5");
});

test("rejects successful tokens with the wrong hostname or action", async () => {
  const wrongHostname = await handleRequest(
    verificationRequest({ token: "token-1" }),
    env,
    async () =>
      Response.json({
        success: true,
        hostname: "attacker.example.com",
        action: "turnstile-spin-v1",
        "error-codes": [],
      }),
  );
  assert.deepEqual(await wrongHostname.json(), {
    success: false,
    hostname: "attacker.example.com",
    action: "turnstile-spin-v1",
    "error-codes": ["hostname-mismatch"],
  });

  const wrongAction = await handleRequest(
    verificationRequest({ token: "token-2" }),
    env,
    async () =>
      Response.json({
        success: true,
        hostname: "verify.example.com",
        action: "unexpected-action",
        "error-codes": [],
      }),
  );
  assert.deepEqual(await wrongAction.json(), {
    success: false,
    hostname: "verify.example.com",
    action: "unexpected-action",
    "error-codes": ["action-mismatch"],
  });
});

test("passes Cloudflare validation failures through with HTTP 200", async () => {
  const response = await handleRequest(
    verificationRequest({ token: "invalid-token" }),
    env,
    async () =>
      Response.json({
        success: false,
        hostname: "verify.example.com",
        "error-codes": ["invalid-input-response"],
      }),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    success: false,
    hostname: "verify.example.com",
    "error-codes": ["invalid-input-response"],
  });
});

test("rejects unsupported content types, oversized bodies, and routes", async () => {
  const unsupported = await handleRequest(
    new Request("https://siteverify.example.com/", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "token=test",
    }),
    env,
  );
  assert.equal(unsupported.status, 415);

  const oversized = await handleRequest(
    new Request("https://siteverify.example.com/", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Content-Length": "8193",
      },
      body: "token=test",
    }),
    env,
  );
  assert.equal(oversized.status, 400);

  const notFound = await handleRequest(
    new Request("https://siteverify.example.com/anything"),
    env,
  );
  assert.equal(notFound.status, 404);
});

test("fails closed when Cloudflare Siteverify is unavailable", async () => {
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    const response = await handleRequest(
      verificationRequest({ token: "test-token" }),
      env,
      async () => {
        throw new TypeError("network unavailable");
      },
    );

    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      success: false,
      "error-codes": ["internal-error"],
    });
  } finally {
    console.error = originalConsoleError;
  }
});
