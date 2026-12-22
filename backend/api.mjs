// The site's /api routes. Free-first launch: no sign-in control and no checkout
// start until the owner connects Google and the payment platform.
import { rateLimited, storeContact } from "./contact.mjs";
import { handleEvents } from "./events.mjs";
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
    return json({ user, plan: "free", cloud_renders_left: 0 });
  }
  if (route === "POST /api/auth/logout" || route === "GET /api/auth/logout") {
    await endSession(env, request);
    return json({ ok: true }, 200, signOutHeaders());
  }

  // Payments: sales are paused (publicSalesAllowed false), so nothing starts a checkout.
  if (route === "GET /api/pay/status") {
    const mode = live(env) ? "live" : hasKeys(env) ? "test" : "setup";
    return json({ ready: false, keysBound: hasKeys(env), mode, project: env.SHIPSITE_PROJECT_ID ?? "", products: [], publicSalesAllowed: false });
  }
  if (route === "GET /api/pay/plan") return json({ plan: "free", tiers: TIERS, cloud_renders_left: 0 });
  // The pricing page's manage/cancel entry points here for signed-in visitors.
  // With no session it says so; with one, the portal itself waits for the
  // payment platform to be connected (free-first launch).
  if (route === "GET /api/pay/portal") {
    const user = await getSessionUser(env, request);
    if (!user) return json({ error: "sign_in_required" }, 401);
    return json({ error: "billing_portal_unavailable" }, 503);
  }
  // Checkout cannot start while sales are paused (or keys, db or the product are missing):
  // a browser GET lands on the pricing page with a friendly notice instead of a raw JSON error;
  // POST keeps the machine-readable answer for fetch callers.
  const checkoutFailed = (requestUrl) => {
    const target = new URL("/pricing", requestUrl.origin);
    target.searchParams.set("checkout", "error");
    const plan = requestUrl.searchParams.get("plan");
    if (plan && TIERS.some((t) => t.id === plan)) target.searchParams.set("plan", plan);
    return Response.redirect(target.toString(), 302);
  };
  if (route === "GET /api/pay/checkout") return checkoutFailed(url);
  if (route === "POST /api/pay/checkout") return json({ error: "sales_paused" }, 503);
  if (route === "GET /api/pay/return" || route === "POST /api/pay/return") return json({ status: "pending", granted: false });
  if (route === "POST /api/pay/webhook") return json({ error: "unverified" }, 400);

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
