// The site's /api routes. Free-first launch: no sign-in control and no checkout
// start until the owner connects Google and the payment platform.
import { rateLimited, storeContact } from "./contact.mjs";
import { handleEvents } from "./events.mjs";
import { handlePay } from "./pay.mjs";
import { startGoogleAuth, handleGoogleCallback, getSessionUser, endSession, signOutHeaders, googleConfigured } from "./auth.mjs";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

const TIERS = [
  { id: "free", name: "Free", cloud_renders_per_month: 0 },
  { id: "pro", name: "Pro", cloud_renders_per_month: 50 },
  { id: "studio", name: "Studio", cloud_renders_per_month: 200 },
  { id: "credits-20", name: "20 Credits", cloud_renders_per_month: 20, expires: false },
];

const hasKeys = (env) => Boolean(env.SHIPSITE_SECRET_PAYMENT_MERCHANT_ID && env.SHIPSITE_SECRET_PAYMENT_PRIVATE_KEY);
const live = (env) => env.SHIPSITE_ENVIRONMENT === "production" && hasKeys(env);

export async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (!path.startsWith("/api/")) return null;
  const method = request.method;
  const route = `${method} ${path}`;

  // Sign-in: wired, turns on by itself once the Google client is on the Worker.
  if (route === "GET /api/auth/config") return json({ sign_in_ready: googleConfigured(env) });
  if (route === "GET /api/auth/google/start") return startGoogleAuth(request, env);
  if (route === "GET /api/auth/google/callback") return handleGoogleCallback(request, env);
  if (route === "GET /api/auth/me") {
    const user = await getSessionUser(env, request);
    if (!user) return json({ user: null, plan: "free", cloud_renders_left: 0 });
    // The buyer's current paid state, as granted by the webhook or the return route.
    let plan = "free";
    let periodEnd = "";
    try {
      const row = await env.DB.prepare("SELECT tier, status, current_period_end FROM pay_entitlements WHERE user_id = ?1")
        .bind(user.id).first();
      if (row && row.status === "active" && row.tier) {
        plan = String(row.tier);
        periodEnd = String(row.current_period_end ?? "");
      }
    } catch {}
    const perTier = { pro: 50, "pro-annual": 50, studio: 200, "studio-annual": 200, "credits-20": 20 };
    return json({
      user,
      plan,
      subscription: periodEnd ? { tier: plan, current_period_end: periodEnd } : null,
      cloud_renders_left: perTier[plan] ?? 0,
    });
  }
  if (route === "POST /api/auth/logout" || route === "GET /api/auth/logout") {
    await endSession(env, request);
    return json({ ok: true }, 200, signOutHeaders());
  }

  // Payments: status, plan, checkout, return, portal, webhook — the site's own
  // Waffo path in pay.mjs. Test store on preview, live keys only on production.
  if (path.startsWith("/api/pay/")) return handlePay(request, env, ctx);

  // Metered cloud render: needs an account; none exists on the free-first launch.
  if (route === "POST /api/render") return json({ error: "sign_in_required" }, 401);
  if (method === "GET" && /^\/api\/render\/[^/]+$/.test(path)) return json({ error: "sign_in_required" }, 401);

  // Site events: the kit's POST only, through the one helper in events.mjs.
  if (route === "POST /api/_site/events") return handleEvents(request, env);
  if (path === "/api/_site/events" && method !== "POST") return json({ error: "method_not_allowed" }, 405, { allow: "POST" });

  // Contact form: rate limited, stored in D1 for the owner's Studio inbox.
  if (route === "POST /api/_site/contact") {
    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (await rateLimited(env, ip)) return json({ error: "rate_limited" }, 429);
    let body;
    try { body = await request.json(); } catch { return json({ error: "bad_request" }, 400); }
    const email = String(body?.email ?? "").trim(), message = String(body?.message ?? "").trim(), name = String(body?.name ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 5 || message.length > 5000) return json({ error: "invalid" }, 400);
    if (!env.DB) return json({ error: "store_unavailable" }, 503);
    await storeContact(env.DB, { email, message, name, path: String(body?.path ?? ""), ip });
    return json({ ok: true, stored: true });
  }
  if (path === "/api/_site/contact" && method !== "POST") return json({ error: "method_not_allowed" }, 405, { allow: "POST" });

  return json({ error: "not_found" }, 404);
}
