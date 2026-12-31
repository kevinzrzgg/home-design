// The site's /api routes: Google sign-in, payments on Waffo, the metered cloud
// render, site events and the contact form. Tier numbers follow the pricing
// contract (.shipsite/plan/pricing.md): free 0/mo, pro $9 · 40/mo, pro-annual
// $90/yr · 40/mo, pack $3.99 · 10 images that never expire.
import { rateLimited, storeContact } from "./contact.mjs";
import { handleEvents } from "./events.mjs";
import { startGoogleAuth, handleGoogleCallback, getSessionUser, endSession, signOutHeaders, googleConfigured } from "./auth.mjs";
import { payStatus, planForUser, handleCheckout, handleReturn, handleWebhook, handlePortal } from "./waffo.mjs";
import { handleCloudRender } from "./render.mjs";

const json = (body, status = 200, headers = {}) => {
  const out = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  for (const [name, value] of Object.entries(headers)) for (const item of Array.isArray(value) ? value : [value]) out.append(name, item);
  return new Response(JSON.stringify(body), { status, headers: out });
};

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
    if (!user) return json({ signedIn: false, user: null, plan: "free", tier: "free", cloud_images_per_month: 0, pack_images_remaining: null }, 401);
    const plan = await planForUser(env, request);
    const tier = plan?.tier ?? "free";
    return json({
      signedIn: true,
      user: { email: user.email, name: user.name ?? "", picture: user.picture ?? "" },
      plan: tier,
      subscription: tier === "pro" || tier === "pro-annual",
      tier,
      cloud_images_per_month: plan?.cloud_images_per_month ?? 0,
      pack_images_remaining: plan?.pack_images_remaining ?? null,
    });
  }
  if (route === "POST /api/auth/logout" || route === "GET /api/auth/logout") {
    await endSession(env, request);
    const wantsJson = request.headers.get("x-requested-with") === "fetch" || !(request.headers.get("accept") ?? "").includes("text/html");
    if (wantsJson) return json({ ok: true }, 200, signOutHeaders());
    return new Response(null, { status: 303, headers: { location: "/", "cache-control": "no-store", ...signOutHeaders() } });
  }

  // Payments on Waffo, the owner's merchant of record. Only these five paths;
  // only the Worker creates a checkout, records a purchase and grants a plan.
  if (route === "GET /api/pay/status") return json(await payStatus(env));
  if (route === "GET /api/pay/plan") return json(await planForUser(env, request));
  if (route === "GET /api/pay/checkout") return handleCheckout(request, env, url, false);
  if (route === "POST /api/pay/checkout") return handleCheckout(request, env, url, true);
  if (route === "GET /api/pay/return") return handleReturn(request, env, url);
  if (route === "POST /api/pay/webhook") return handleWebhook(request, env);
  if (route === "GET /api/pay/portal") return handlePortal(request, env, url);

  // Metered cloud render: needs a signed-in account, an allowance, the owner's key.
  if (route === "POST /api/render/cloud") return handleCloudRender(request, env);

  // Site events: the kit's POST only, through the one helper in events.mjs.
  if (route === "POST /api/_site/events") return handleEvents(request, env);
  if (path === "/api/_site/events" && method !== "POST") return json({ error: "method_not_allowed" }, 405, { allow: "POST" });

  // Contact form: rate limited, stored in D1 for the owner's Studio inbox.
  if (route === "POST /api/_site/contact") {
    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (await rateLimited(env, ip)) return json({ error: "rate_limited" }, 429);
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "bad_request" }, 400);
    }
    const email = String(body?.email ?? "").trim(),
      message = String(body?.message ?? "").trim(),
      name = String(body?.name ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 5 || message.length > 5000) return json({ error: "invalid" }, 400);
    if (!env.DB) return json({ error: "store_unavailable" }, 503);
    await storeContact(env.DB, { email, message, name, path: String(body?.path ?? ""), ip });
    return json({ ok: true, stored: true });
  }
  if (path === "/api/_site/contact" && method !== "POST") return json({ error: "method_not_allowed" }, 405, { allow: "POST" });

  return json({ error: "not_found" }, 404);
}
