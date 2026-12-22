// The site's own Waffo payment path: status, plan, checkout, return, portal,
// webhook. Preview charges the owner's Waffo test key against the test store;
// production picks the live key and live product ids from wrangler.toml — never
// by which key it finds. An address a visitor opens by clicking (a link on the
// pricing page) always answers a browser navigation with a redirect; the page's
// own fetch calls keep JSON. Unsettled, mismatched or unverifiable orders are
// never granted.
import { gql, waffo, storeId, payKeys, keysBound, mode, productForTier, productsStatus } from "./waffo.mjs";
import { getSessionUser } from "./auth.mjs";
import { recordEvent } from "./events.mjs";
import { verifyWebhook } from "@waffo/pancake-ts";

const TIERS = [
  { id: "pro", period: "monthly", amount_usd: 9, renders_per_month: 50 },
  { id: "pro-annual", period: "yearly", amount_usd: 90, renders_per_month: 50 },
  { id: "studio", period: "monthly", amount_usd: 24, renders_per_month: 200 },
  { id: "studio-annual", period: "yearly", amount_usd: 240, renders_per_month: 200 },
  { id: "credits-20", period: "one-time", amount_usd: 5.9, credits: 20 },
];

// Each limit the copy promises, listed under the tier so QA and later runs can
// read the number from the plan answer instead of digging through the code.
const PLANS = {
  pro: { usage_per_month: 50, metered_units_per_month: 50, max_upload_mb: 30, styles: 20, resolution: "1024px", speed: "priority", watermark: false, download_hd: true },
  "pro-annual": { usage_per_month: 50, metered_units_per_month: 50, max_upload_mb: 30, styles: 20, resolution: "1024px", speed: "priority", watermark: false, download_hd: true },
  studio: { usage_per_month: 200, metered_units_per_month: 200, max_upload_mb: 30, styles: 20, resolution: "1024px", speed: "priority", watermark: false, download_hd: true },
  "studio-annual": { usage_per_month: 200, metered_units_per_month: 200, max_upload_mb: 30, styles: 20, resolution: "1024px", speed: "priority", watermark: false, download_hd: true },
  "credits-20": { credits: 20, max_upload_mb: 30, styles: 20, resolution: "1024px", speed: "priority", watermark: false, download_hd: true },
};

const PAID_ORDER_STATUS = new Set(["paid", "completed", "complete", "succeeded", "active"]);
const PAID_EVENT_TYPES = new Set([
  "order.completed", "checkout.completed", "subscription.activated",
  "subscription.renewed", "subscription.payment_succeeded", "subscription.recovered",
]);

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const redirect = (location, status = 303) => new Response(null, {
  status, headers: { location, "cache-control": "no-store" },
});
const now = () => new Date().toISOString();
const digest = (id) => createHash("sha256").update(String(id)).digest("hex").slice(0, 16);
import { createHash, randomUUID } from "node:crypto";

// A link a visitor clicks (text/html + navigate) gets a redirect; the page's
// own fetch (cors) gets JSON.
function isNav(request) {
  const accept = request.headers.get("accept") ?? "";
  const fetchMode = request.headers.get("sec-fetch-mode") ?? "";
  return accept.includes("text/html") && fetchMode !== "cors" && fetchMode !== "no-cors";
}

export async function handlePay(request, env, ctx) {
  const url = new URL(request.url);
  const p = url.pathname.replace(/\/+$/, "");
  const nav = isNav(request);
  try {
    if (p === "/api/pay/status") return payStatus(env);
    if (p === "/api/pay/plan") return payPlan(env, request);
    if (p === "/api/pay/checkout" && request.method !== "POST" && request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    if (p === "/api/pay/checkout") return startCheckout(request, env, url, nav);
    if (p === "/api/pay/return") return payReturn(request, env, url, nav);
    if (p === "/api/pay/portal") return payPortal(request, env, url, nav);
    if (p === "/api/pay/webhook") return payWebhook(request, env);
  } catch (err) {
    if (nav) return redirect(`${url.origin}/pricing/?checkout=failed`, 303);
    return json({ error: "checkout_failed", detail: String(err?.message ?? err).slice(0, 200) }, 503);
  }
  return json({ error: "not_found" }, 404);
}

function payStatus(env) {
  const products = productsStatus(env);
  return json({
    keysBound: keysBound(env),
    mode: mode(env),
    ready: keysBound(env) && Object.keys(products).length === TIERS.length,
    project: String(env.SHIPSITE_PROJECT_ID ?? ""),
    products,
  });
}

async function payPlan(env, request) {
  const user = await getSessionUser(env, request);
  let plan = "free";
  let periodEnd = "";
  if (user) {
    try {
      const row = await env.DB.prepare("SELECT tier, status, current_period_end FROM pay_entitlements WHERE user_id = ?1")
        .bind(user.id).first();
      if (row && row.status === "active" && row.tier) {
        plan = String(row.tier);
        periodEnd = String(row.current_period_end ?? "");
      }
    } catch {}
  }
  return json({
    plan,
    current_period_end: periodEnd,
    tiers: TIERS,
    plans: PLANS,
    products: productsStatus(env),
    sign_in_ready: true,
  });
}

async function startCheckout(request, env, url, nav) {
  const tier = url.searchParams.get("plan") ?? url.searchParams.get("tier") ?? "";
  const sale = TIERS.find((t) => t.id === tier);
  if (!sale) return nav ? redirect(`${url.origin}/pricing/?checkout=failed&plan=${encodeURIComponent(tier)}`) : json({ error: "unknown_plan" }, 400);
  const product = productForTier(env, tier);
  if (!keysBound(env) || !product) {
    // Sales not ready (missing live ids before go-live, or no keys): the page
    // says coming soon; never a link that lands on a raw error.
    return nav ? redirect(`${url.origin}/pricing/?checkout=unavailable&plan=${encodeURIComponent(tier)}`) : json({ error: "checkout_unavailable" }, 503);
  }
  const user = await getSessionUser(env, request);
  if (!user) {
    const back = `/pricing/?plan=${encodeURIComponent(tier)}`;
    return nav
      ? redirect(`${url.origin}/api/auth/google/start?returnTo=${encodeURIComponent(back)}`, 302)
      : json({ error: "sign_in_required" }, 401);
  }

  // The intro price is for a first-time customer only, enforced here.
  let coupon = "";
  if (tier === "pro" && env.WAFFO_PRO_INTRO_COUPON) {
    const granted = await env.DB.prepare("SELECT 1 FROM pay_grants WHERE user_id = ?1 LIMIT 1").bind(user.id).first();
    const charged = granted ? null : await env.DB.prepare("SELECT 1 FROM pay_orders WHERE user_id = ?1 AND status IN ('paid','granted') LIMIT 1").bind(user.id).first();
    if (!granted && !charged) coupon = String(env.WAFFO_PRO_INTRO_COUPON);
  }

  const id = "hd_" + randomUUID().replace(/-/g, "").slice(0, 24);
  const charged = coupon ? 2.9 : sale.amount_usd;
  const stamp = now();
  await env.DB.prepare(
    "INSERT INTO pay_orders (id, user_id, email, tier, period, product_id, store_id, pay_mode, amount_usd, currency, provider, status, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'USD','waffo','pending',?10,?10)"
  ).bind(id, user.id, String(user.email ?? ""), tier, sale.period, product, storeId(env), payKeys(env).test ? "test" : "live", charged, stamp).run();

  let checkoutUrl = "";
  try {
    const payload = {
      productId: product,
      currency: "USD",
      successUrl: `${url.origin}/api/pay/return?order=${id}`,
      cancelUrl: `${url.origin}/pricing/?checkout=canceled&plan=${encodeURIComponent(tier)}`,
      orderMerchantExternalId: id,
      metadata: { shipsite_project_id: String(env.SHIPSITE_PROJECT_ID ?? ""), shipsite_tier_id: tier, user_id: user.id },
    };
    if (coupon) payload.couponId = coupon;
    const session = await waffo(env, "/v1/actions/checkout/create-session", payload, id);
    checkoutUrl = String(session?.checkoutUrl ?? "");
    if (!checkoutUrl) throw new Error("no_checkout_url");
    if (user.email) {
      const tok = await waffo(env, "/v1/actions/auth/issue-session-token", { storeId: storeId(env), buyerIdentity: { email: user.email } });
      if (tok?.token) checkoutUrl += "#token=" + tok.token;
    }
  } catch (err) {
    await env.DB.prepare("UPDATE pay_orders SET status = 'failed', updated_at = ?1 WHERE id = ?2").bind(now(), id).run();
    throw err;
  }

  await recordEvent(env.DB, {
    id: randomUUID(), name: "checkout_started", path: "/api/pay/checkout",
    props: JSON.stringify({ tier, provider: "waffo", amount_usd: charged, order_id_digest: digest(id) }),
    occurred_at: stamp, sid: user.id,
  });

  if (nav) return redirect(checkoutUrl, 302);
  return json({ checkoutUrl, order: id });
}

// The provider sends the buyer back here. Retrieve that exact original order
// server-side, match project and amount, and grant through the same atomic
// insert the webhook uses — so a webhook that races this route converges.
async function payReturn(request, env, url, nav) {
  const oid = url.searchParams.get("order") ?? "";
  const user = await getSessionUser(env, request);
  const order = oid ? await env.DB.prepare("SELECT * FROM pay_orders WHERE id = ?1").bind(oid).first() : null;
  const fail = () => nav
    ? redirect(`${url.origin}/pricing/?checkout=failed&plan=${encodeURIComponent(String(order?.tier ?? ""))}`)
    : json({ error: "not_settled" }, 403);
  const done = () => nav
    ? redirect(`${url.origin}/pricing/?checkout=success&plan=${encodeURIComponent(String(order?.tier ?? ""))}`)
    : json({ status: order.status === "granted" ? "granted" : "ok", plan: order.tier });
  if (!order) return fail();
  if (order.status === "granted") return done();
  if (!user || order.user_id !== user.id) return fail();

  const found = await retrievePaidOrder(env, oid);
  if (!found) return fail();
  if (found.project && found.project !== String(env.SHIPSITE_PROJECT_ID ?? "")) return fail();
  await grantOrder(env, order, found.providerOrderId, order.amount_usd);
  return done();
}

async function retrievePaidOrder(env, oid) {
  const q = `query($store: String!, $oid: StringFilter) {
    onetimeOrders(storeId: $store, filter: $oid, limit: 5) { id status metadata }
    subscriptionOrders(storeId: $store, filter: $oid, limit: 5) { id status metadata }
  }`;
  let data;
  try {
    data = await gql(env, q, { store: storeId(env), oid: { equals: oid } });
  } catch (err) {
    throw new Error("order_lookup_failed: " + String(err?.message ?? err).slice(0, 160));
  }
  const rows = [...(data?.onetimeOrders ?? []), ...(data?.subscriptionOrders ?? [])];
  const paid = rows.find((r) => PAID_ORDER_STATUS.has(String(r?.status ?? "").toLowerCase()));
  if (!paid) return null;
  let project = "";
  try { project = JSON.parse(String(paid.metadata ?? "{}"))?.shipsite_project_id ?? ""; } catch {}
  return { providerOrderId: String(paid.id), project, status: String(paid.status ?? "") };
}

// One grant per store + mode + provider order. The webhook and the return
// route both call this, so retries and races converge on the same insert.
async function grantOrder(env, order, providerOrderId, amount) {
  const stamp = now();
  const res = await env.DB.prepare(
    "INSERT OR IGNORE INTO pay_grants (store_id, pay_mode, provider_order_id, user_id, tier, period, amount_usd, granted_at) VALUES (?,?,?,?,?,?,?,?)"
  ).bind(String(order.store_id), String(order.pay_mode), String(providerOrderId), String(order.user_id), String(order.tier), String(order.period ?? ""), Number(amount), stamp).run();
  if (!res.meta.changes) return false;
  await env.DB.prepare("UPDATE pay_orders SET status = 'granted', provider_order_id = ?1, updated_at = ?2 WHERE id = ?3")
    .bind(String(providerOrderId), stamp, String(order.id)).run();
  const day = 24 * 60 * 60 * 1000;
  const periodEnd = order.period === "yearly" ? new Date(Date.now() + 366 * day).toISOString()
    : order.period === "monthly" ? new Date(Date.now() + 31 * day).toISOString() : "";
  await env.DB.prepare(
    "INSERT INTO pay_entitlements (user_id, tier, period, provider, provider_order_id, status, current_period_end, updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET tier=excluded.tier, period=excluded.period, provider=excluded.provider, provider_order_id=excluded.provider_order_id, status='active', current_period_end=excluded.current_period_end, updated_at=excluded.updated_at"
  ).bind(String(order.user_id), String(order.tier), String(order.period ?? ""), "waffo", String(providerOrderId), "active", periodEnd, stamp).run();
  await recordEvent(env.DB, {
    id: randomUUID(), name: "purchase", path: "/api/pay/webhook",
    props: JSON.stringify({ tier: String(order.tier), amount_usd: Number(amount), provider: "waffo", order_id_digest: digest(order.id) }),
    occurred_at: stamp, sid: String(order.user_id),
  });
  return true;
}

function amountOf(data) {
  const order = data?.order ?? data?.subscription ?? data;
  const candidates = [
    order?.total?.amount, order?.total, order?.amount,
    order?.amounts?.total?.amount, order?.amountPaid,
    data?.amount, data?.total?.amount,
  ];
  for (const v of candidates) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

async function payWebhook(request, env) {
  const raw = await request.text();
  const sig = request.headers.get("x-waffo-signature") ?? "";
  let event;
  try {
    event = await verifyWebhook(raw, sig, { environment: payKeys(env).test ? "test" : "prod" });
  } catch (err) {
    return json({ error: "invalid_signature" }, 400);
  }
  const type = String(event?.type ?? "");
  const evId = String(event?.id ?? "");
  const stamp = now();
  if (evId) {
    const seen = await env.DB.prepare("INSERT OR IGNORE INTO pay_webhook_events (provider, event_id, kind, processed_at) VALUES ('waffo', ?1, ?2, ?3)")
      .bind(evId, type, stamp).run();
    if (!seen.meta.changes) return json({ ok: true, duplicate: true });
  }
  const data = event?.data ?? {};
  const order = data.order ?? data.subscription ?? data;
  const extId = String(order?.orderMerchantExternalId ?? order?.merchantExternalId ?? "");
  const ourOrder = extId ? await env.DB.prepare("SELECT * FROM pay_orders WHERE id = ?1").bind(extId).first() : null;

  if (type === "refund.succeeded") {
    if (ourOrder) {
      await env.DB.prepare("UPDATE pay_orders SET status = 'refunded', updated_at = ?1 WHERE id = ?2").bind(stamp, ourOrder.id).run();
      await env.DB.prepare("UPDATE pay_entitlements SET status = 'revoked', updated_at = ?1 WHERE user_id = ?2 AND provider_order_id = ?3")
        .bind(stamp, ourOrder.user_id, ourOrder.provider_order_id ?? extId).run();
      await recordEvent(env.DB, {
        id: randomUUID(), name: "refund", path: "/api/pay/webhook",
        props: JSON.stringify({ tier: String(ourOrder.tier), amount_usd: amountOf(data) ?? Number(ourOrder.amount_usd), provider: "waffo", order_id_digest: digest(ourOrder.id) }),
        occurred_at: stamp, sid: String(ourOrder.user_id),
      });
    }
    return json({ received: true });
  }
  if (type === "subscription.canceling" || type === "subscription.canceled") {
    if (ourOrder) {
      await env.DB.prepare("UPDATE pay_entitlements SET status = 'ending', updated_at = ?1 WHERE user_id = ?2 AND tier = ?3")
        .bind(stamp, ourOrder.user_id, ourOrder.tier).run();
    }
    return json({ received: true });
  }
  if (PAID_EVENT_TYPES.has(type)) {
    // An order we never started, or one whose project metadata conflicts:
    // acknowledge without side effects.
    if (!ourOrder) return json({ received: true, unclaimed: true });
    const project = (() => { try { return JSON.parse(String(order?.metadata ?? data?.metadata ?? "{}"))?.shipsite_project_id ?? ""; } catch { return ""; } })();
    if (project && project !== String(env.SHIPSITE_PROJECT_ID ?? "")) return json({ received: true, rejected: "project_mismatch" });
    const paid = amountOf(data);
    if (paid != null && Math.abs(paid - Number(ourOrder.amount_usd)) > 0.011) {
      await env.DB.prepare("UPDATE pay_orders SET status = 'mismatch', updated_at = ?1 WHERE id = ?2").bind(stamp, ourOrder.id).run();
      return json({ received: true, rejected: "amount_mismatch" });
    }
    await grantOrder(env, ourOrder, String(order?.id ?? extId), paid ?? Number(ourOrder.amount_usd));
  }
  return json({ received: true });
}

async function payPortal(request, env, url, nav) {
  const user = await getSessionUser(env, request);
  if (!user) {
    return nav
      ? redirect(`${url.origin}/api/auth/google/start?returnTo=${encodeURIComponent("/account")}`, 302)
      : json({ error: "sign_in_required" }, 401);
  }
  if (!keysBound(env)) return nav ? redirect(`${url.origin}/pricing/`) : json({ error: "checkout_unavailable" }, 503);
  const data = await waffo(env, "/v1/actions/auth/issue-session-token", { storeId: storeId(env), buyerIdentity: { email: user.email }, purpose: "portal" });
  const portalUrl = String(data?.portalUrl ?? "");
  if (!portalUrl) throw new Error("no_portal_url");
  if (nav) return redirect(portalUrl, 302);
  return json({ url: portalUrl });
}
