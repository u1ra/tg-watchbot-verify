import {
  isValidChallengeNonce,
  renderUnavailablePage,
  renderVerificationPage,
  verificationSecurityHeaders,
} from "../../src/verification-page.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const nonce = url.searchParams.get("nonce") || "";
  const siteKey = String(env.TURNSTILE_SITE_KEY || "").trim();
  const upstreamOrigin = String(env.TG_WATCHBOT_ORIGIN || "").trim();
  const action =
    String(env.TURNSTILE_EXPECTED_ACTION || "").trim() ||
    "turnstile-spin-v1";

  if (!isValidChallengeNonce(nonce) || !siteKey || !upstreamOrigin) {
    return new Response(renderUnavailablePage(), {
      status: 503,
      headers: verificationSecurityHeaders(),
    });
  }

  return new Response(
    renderVerificationPage({
      nonce,
      siteKey,
      action,
    }),
    {
      status: 200,
      headers: verificationSecurityHeaders(),
    },
  );
}
