import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  forwardVerification,
  forwardVerificationStatus,
  handleRequest,
  handleVerificationPage,
} from "../src/index.js";
import {
  escapeHtml,
  isValidChallengeNonce,
} from "../src/verification-page.js";

const env = {
  TG_WATCHBOT_ORIGIN: "https://bot.example.com",
  TURNSTILE_EXPECTED_ACTION: "turnstile-spin-v1",
  TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
};

test("challenge nonce validation accepts only URL-safe bounded values", () => {
  assert.equal(isValidChallengeNonce("abc_DEF-123"), true);
  assert.equal(isValidChallengeNonce(""), false);
  assert.equal(isValidChallengeNonce("a+b"), false);
  assert.equal(isValidChallengeNonce("a".repeat(129)), false);
});

test("HTML escaping neutralizes data attribute injection", () => {
  assert.equal(
    escapeHtml('"><script>alert(1)</script>'),
    "&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;",
  );
});

test("verification page renders runtime configuration and security headers", async () => {
  const response = handleVerificationPage(
    new Request(
      "https://verify.example.com/verify/telegram?nonce=abc_DEF-123",
    ),
    env,
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /data-nonce="abc_DEF-123"/);
  assert.match(html, /data-action="turnstile-spin-v1"/);
  assert.match(html, /data-sitekey="1x00000000000000000000AA"/);
  assert.match(html, /verify\.js\?v=20260728/);
  assert.equal(response.headers.get("Cache-Control"), "no-store, max-age=0");
  assert.match(
    response.headers.get("Content-Security-Policy"),
    /frame-ancestors https:\/\/web\.telegram\.org/,
  );
});

test("verification page fails closed when configuration or nonce is invalid", async () => {
  const response = handleVerificationPage(
    new Request(
      "https://verify.example.com/verify/telegram?nonce=invalid%2Bnonce",
    ),
    env,
  );

  assert.equal(response.status, 503);
  assert.match(await response.text(), /验证入口已失效/);
});

test("Worker router handles dynamic methods and delegates static assets", async () => {
  let assetRequest;
  const workerEnv = {
    ...env,
    ASSETS: {
      async fetch(request) {
        assetRequest = request;
        return new Response("static-home");
      },
    },
  };

  const staticResponse = await handleRequest(
    new Request("https://verify.example.com/"),
    workerEnv,
  );
  assert.equal(await staticResponse.text(), "static-home");
  assert.equal(new URL(assetRequest.url).pathname, "/");

  const methodResponse = await handleRequest(
    new Request("https://verify.example.com/api/verify/turnstile"),
    workerEnv,
  );
  assert.equal(methodResponse.status, 405);
  assert.equal(methodResponse.headers.get("Allow"), "POST");
  assert.deepEqual(await methodResponse.json(), {
    ok: false,
    error: "method-not-allowed",
  });

  const statusMethodResponse = await handleRequest(
    new Request("https://verify.example.com/api/verify/status"),
    workerEnv,
  );
  assert.equal(statusMethodResponse.status, 405);
  assert.equal(statusMethodResponse.headers.get("Allow"), "POST");

  const headResponse = await handleRequest(
    new Request(
      "https://verify.example.com/verify/telegram?nonce=abc_DEF-123",
      { method: "HEAD" },
    ),
    workerEnv,
  );
  assert.equal(headResponse.status, 200);
  assert.equal(await headResponse.text(), "");
});

test("proxy validates form and forwards canonical fields to tg-watchbot", async () => {
  let upstreamRequest;
  const request = new Request(
    "https://verify.example.com/api/verify/turnstile",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      body: new URLSearchParams({
        init_data: "query_id=123&user=%7B%22id%22%3A1%7D",
        nonce: "abc_DEF-123",
        "cf-turnstile-response": "turnstile-token",
        ignored: "not-forwarded",
      }),
    },
  );
  const fetchMock = async (url, init) => {
    upstreamRequest = { url, init };
    return Response.json({ ok: true, question_sent: true });
  };

  const response = await forwardVerification(request, env, fetchMock);
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(result, { ok: true, question_sent: true });
  assert.equal(
    upstreamRequest.url,
    "https://bot.example.com/api/verify/turnstile",
  );
  assert.equal(upstreamRequest.init.redirect, "manual");
  const forwarded = new URLSearchParams(upstreamRequest.init.body);
  assert.equal(forwarded.get("nonce"), "abc_DEF-123");
  assert.equal(forwarded.get("cf-turnstile-response"), "turnstile-token");
  assert.equal(forwarded.has("ignored"), false);
});

test("status proxy forwards signed identity fields without requiring a Turnstile token", async () => {
  let upstreamRequest;
  const request = new Request(
    "https://verify.example.com/api/verify/status",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      body: new URLSearchParams({
        init_data: "query_id=123&user=%7B%22id%22%3A1%7D",
        nonce: "abc_DEF-123",
        ignored: "not-forwarded",
      }),
    },
  );
  const response = await forwardVerificationStatus(
    request,
    env,
    async (url, init) => {
      upstreamRequest = { url, init };
      return Response.json({
        ok: true,
        status: "verified",
        secret_debug_value: "must-not-leak",
      });
    },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    status: "verified",
  });
  assert.equal(
    upstreamRequest.url,
    "https://bot.example.com/api/verify/status",
  );
  const forwarded = new URLSearchParams(upstreamRequest.init.body);
  assert.equal(forwarded.get("init_data"), "query_id=123&user=%7B%22id%22%3A1%7D");
  assert.equal(forwarded.get("nonce"), "abc_DEF-123");
  assert.equal(forwarded.has("cf-turnstile-response"), false);
  assert.equal(forwarded.has("ignored"), false);
});

test("status proxy only returns allowlisted states and safe scalar fields", async () => {
  const makeRequest = () =>
    new Request("https://verify.example.com/api/verify/status", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        init_data: "valid",
        nonce: "valid_nonce",
      }),
    });

  const cooldown = await forwardVerificationStatus(
    makeRequest(),
    env,
    async () =>
      Response.json({
        ok: true,
        status: "cooldown",
        retry_after: 42,
      }),
  );
  assert.deepEqual(await cooldown.json(), {
    ok: true,
    status: "cooldown",
    retry_after: 42,
  });

  const unexpected = await forwardVerificationStatus(
    makeRequest(),
    env,
    async () =>
      Response.json({
        ok: true,
        status: "admin",
        retry_after: "42",
      }),
  );
  assert.deepEqual(await unexpected.json(), { ok: true });
});

test("proxy rejects malformed and oversized input before fetching", async () => {
  let called = false;
  const request = new Request(
    "https://verify.example.com/api/verify/turnstile",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        init_data: "valid",
        nonce: "invalid+nonce",
        "cf-turnstile-response": "token",
      }),
    },
  );

  const response = await forwardVerification(request, env, async () => {
    called = true;
    return Response.json({ ok: true });
  });

  assert.equal(response.status, 400);
  assert.equal(called, false);
  assert.deepEqual(await response.json(), {
    ok: false,
    error: "invalid-request",
  });

  const oversizedResponse = await forwardVerification(
    new Request("https://verify.example.com/api/verify/turnstile", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Content-Length": "40001",
      },
      body: "x=1",
    }),
    env,
    async () => {
      called = true;
      return Response.json({ ok: true });
    },
  );
  assert.equal(oversizedResponse.status, 400);
  assert.equal(called, false);
});

test("proxy fails closed for invalid upstream configuration", async () => {
  const request = new Request(
    "https://verify.example.com/api/verify/turnstile",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        init_data: "valid",
        nonce: "valid_nonce",
        "cf-turnstile-response": "token",
      }),
    },
  );
  const response = await forwardVerification(request, {
    ...env,
    TG_WATCHBOT_ORIGIN: "http://internal.example.com",
  });

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    ok: false,
    error: "verification-unavailable",
  });
});

test("proxy sanitizes tg-watchbot response fields", async () => {
  const request = new Request(
    "https://verify.example.com/api/verify/turnstile",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        init_data: "valid",
        nonce: "valid_nonce",
        "cf-turnstile-response": "token",
      }),
    },
  );
  const response = await forwardVerification(request, env, async () =>
    Response.json(
      {
        ok: false,
        error: "turnstile-failed",
        secret_debug_value: "must-not-leak",
      },
      { status: 400 },
    ),
  );

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    ok: false,
    error: "turnstile-failed",
  });
});

test("proxy rejects non-JSON and oversized upstream responses", async () => {
  const makeRequest = () =>
    new Request("https://verify.example.com/api/verify/turnstile", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        init_data: "valid",
        nonce: "valid_nonce",
        "cf-turnstile-response": "token",
      }),
    });

  const nonJsonResponse = await forwardVerification(
    makeRequest(),
    env,
    async () => new Response("not-json"),
  );
  assert.equal(nonJsonResponse.status, 502);

  const oversizedResponse = await forwardVerification(
    makeRequest(),
    env,
    async () =>
      new Response(JSON.stringify({ ok: false, padding: "x".repeat(8_000) }), {
        headers: { "Content-Type": "application/json" },
      }),
  );
  assert.equal(oversizedResponse.status, 502);
  assert.deepEqual(await oversizedResponse.json(), {
    ok: false,
    error: "verification-request-failed",
  });
});

test("verification frontend preflights status before rendering Turnstile", () => {
  const source = readFileSync(
    new URL("../public/assets/verify.js", import.meta.url),
    "utf8",
  );

  assert.match(source, /fetch\("\/api\/verify\/status"/);
  assert.match(source, /result\.status === "verified"/);
  assert.match(source, /result\.status === "pending_math"/);
  assert.match(source, /result\.status !== "pending_turnstile"/);
  assert.match(source, /\n  preflight\(\);\n\}\)\(\);/);
});
