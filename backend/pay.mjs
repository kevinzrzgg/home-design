// Selling on the owner's Waffo store: status, checkout, return, plan, webhook.
// The preview takes test payments (PAYMENT_TEST_*), production real ones
// (PAYMENT_*); the mode comes from the environment, never from which keys exist.
import { makeWaffoClient, waffoQuery, verifyWebhook, waffoKeysFor } from "./waffo.mjs";
import { getSessionUser } from "./auth.mjs";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

const GUEST_COOKIE = "shipsite_guest";
const GUEST_MAX_AGE = 60 * 60 * 24 * 90;

// The pricing page is the truth for every amount; checkout charges exactly it.
export const TIERS = {
  pro: { name: "Pro", kind: "subscription", period: "month", amountUsd: "9.00", credits: 50, intro: { couponName: "pro-first-month", amountOffUsd: "6.10" } },
  "pro-annual": { name: "Pro yearly", kind: "subscription", period: "year", amountUsd: "90.00", credits: 50 },
  studio: { name: "Studio", kind: "subscription", period: "month", amountUsd: "24.00", credits: 200 },
  "studio-annual": { name: "Studio yearly", kind: "subscription", period: "year", amountUsd: "240.00", credits: 200 },
  "credits-20": { name: "20 Credits", kind: "onetime", period: "once", amountUsd: "5.90", credits: 20 },
};

const PRODUCTS_QUERY = `query Products($storeId: String!) {
  onetimeProducts(storeId: $storeId) { id name status metadata }
  subscriptionProducts(storeId: $storeId) { id name status metadata }
}`;

const num = (v) => Number(v ?? Number.NaN);
const sameAmount = (a, b) => Number.isFinite(num(a)) && Number.isFinite(num(b)) && Math.abs(num(a) - num(b)) < 0.011;
const nowIso = () => new Date().toISOString();
const newId = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;

function parseCookies(request) {
  const out = {};
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function insertRef(db, env, mode, kind, key, value) {
  await db.prepare(
    "INSERT INTO pay_refs (store_id, mode, kind, key, value, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (store_id, mode, kind, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  ).bind(env.WAFFO_STORE_ID, mode, kind, key, value, nowIso()).run();
}

// Resolve this project's product ids once, cache them in D1, reuse afterwards.
// Products carry metadata shipsite_project_id + shipsite_tier_id; the name
// contains the tier id as a fallback.
async function resolveProducts(env, client, mode) {
  const db = env.DB;
  const map = {};
  if (db) {
    const { results } = await db.prepare(
      "SELECT key, value FROM pay_refs WHERE store_id = ?1 AND mode = ?2 AND kind = 'product'"
    ).bind(env.WAFFO_STORE_ID, mode).all();
    for (const r of results ?? []) map[r.key] = r.value;
  }
  const missing = Object.keys(TIERS).filter((t) => !map[t]);
  if (missing.length && client) {
    try {
      const data = await waffoQuery(client, PRODUCTS_QUERY, { storeId: env.WAFFO_STORE_ID });
      const found = {};
      for (const list of [data?.onetimeProducts, data?.subscriptionProducts]) {
        for (const p of list ?? []) {
          const tier = p?.metadata?.shipsite_tier_id;
          if (!TIERS[tier] || found[tier]) continue;
          if (p?.metadata?.shipsite_project_id !== env.SHIPSITE_PROJECT_ID && !String(p?.name ?? "").includes(tier)) continue;
          found[tier] = p.id;
        }
      }
      for (const [tier, id] of Object.entries(found)) {
        map[tier] = id;
        if (db) await insertRef(db, env, mode, "product", tier, id).catch(() => {});
      }
    } catch (err) {
      console.error("pay: product resolution failed", String(err));
    }
  }
  return map;
}

async function resolveCoupon(env, client, mode, couponName) {
  const db = env.DB;
  if (db) {
    const { results } = await db.prepare(
      "SELECT value FROM pay_refs WHERE store_id = ?1 AND mode = ?2 AND kind = 'coupon' AND key = ?3"
    ).bind(env.WAFFO_STORE_ID, mode, couponName).all();
    if (results?.[0]?.value) return results[0].value;
  }
  if (!client) return null;
  try {
    const data = await waffoQuery(client, `query Coupons($storeId: String!) { coupons(storeId: $storeId) { id name status } }`, { storeId: env.WAFFO_STORE_ID });
    const hit = (data?.coupons ?? []).find((c) => c?.name === couponName && c?.status === "active");
    if (hit && db) await insertRef(db, env, mode, "coupon", couponName, hit.id).catch(() => {});
    return hit?.id ?? null;
  } catch (err) {
    console.error("pay: coupon resolution failed", String(err));
    return null;
  }
}

async function firstTimeBuyer(db, buyer) {
  const { userId, guestId, email } = buyer;
  const conditions = [];
  const binds = [];
  if (userId) { conditions.push("user_id = ?"); binds.push(userId); }
  if (guestId) { conditions.push("guest_id = ?"); binds.push(guestId); }
  if (email) { conditions.push("buyer_email = ?"); binds.push(email.toLowerCase()); }
  if (!conditions.length) return true;
  const row = await db.prepare(
    `SELECT COUNT(*) AS n FROM pay_orders WHERE status = 'granted' AND (${conditions.join(" OR ")})`
  ).bind(...binds).first();
  return !row?.n;
}

export async function handlePay(request, env, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (!path.startsWith("/api/pay/")) return null;
  const method = request.method;
  const route = `${method} ${path}`;
  const keys = waffoKeysFor(env);
  const mode = keys.mode;
  const db = env.DB;
  const client = keys.bound ? makeWaffoClient(env, mode) : null;

  if (route === "GET /api/pay/status") {
    const products = await resolveProducts(env, client, mode);
    return json({
      ready: keys.bound,
      keysBound: keys.bound,
      mode,
      project: env.SHIPSITE_PROJECT_ID ?? "",
      store: env.WAFFO_STORE_ID ?? "",
      products: Object.entries(TIERS).map(([tier]) => products[tier]).filter(Boolean),
    });
  }

  if (route === "GET /api/pay/plan") {
    const user = await getSessionUser(env, request);
    const guestId = parseCookies(request)[GUEST_COOKIE];
    let plan = { plan: "free", name: "Free", credits: 0 };
    if (db && (user?.id || guestId)) {
      const row = await db.prepare(
        `SELECT tier FROM pay_orders WHERE status = 'granted' AND (user_id = ?1 OR (?2 IS NOT NULL AND guest_id = ?2)) ORDER BY granted_at DESC LIMIT 1`
      ).bind(user?.id ?? null, guestId ?? null).first();
      const tier = TIERS[row?.tier] ? row.tier : null;
      if (tier) plan = { plan: tier, name: TIERS[tier].name, credits: TIERS[tier].credits };
    }
    return json({ ...plan, signedIn: Boolean(user?.id) });
  }

  if (route === "GET /api/pay/checkout" || route === "POST /api/pay/checkout") {
    if (!keys.bound || !db) return json({ error: "sales_paused" }, 503);
    const tierId = url.searchParams.get("plan");
    const tier = TIERS[tierId];
    if (!tier) return json({ error: "unknown_plan" }, 400);
    const products = await resolveProducts(env, client, mode);
    const productId = products[tierId];
    if (!productId) return json({ error: "product_unavailable" }, 503);

    const user = await getSessionUser(env, request);
    let guestId = parseCookies(request)[GUEST_COOKIE];
    let freshGuest = false;
    if (!guestId) { guestId = newId("guest"); freshGuest = true; }
    const buyerEmail = user?.email ?? null;
    const orderId = newId("ord");

    await db.prepare(
      `INSERT INTO pay_orders (merchant_external_id, store_id, mode, tier, period, amount_usd, currency, user_id, guest_id, buyer_email, status, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'USD', ?7, ?8, ?9, 'pending', ?10, ?10)`
    ).bind(orderId, env.WAFFO_STORE_ID, mode, tierId, tier.period, tier.amountUsd, user?.id ?? null, guestId, buyerEmail, nowIso()).run();

    const params = {
      storeId: env.WAFFO_STORE_ID,
      productId,
      currency: "USD",
      withTrial: false,
      successUrl: `${url.origin}/api/pay/return?order=${encodeURIComponent(orderId)}`,
      cancelUrl: `${url.origin}/pricing?checkout=cancelled`,
      metadata: {
        shipsite_project_id: env.SHIPSITE_PROJECT_ID ?? "",
        shipsite_tier_id: tierId,
        order_id: orderId,
      },
      orderMerchantExternalId: orderId,
    };
    if (buyerEmail) params.buyerEmail = buyerEmail;
    if (tier.intro) {
      const first = await firstTimeBuyer(db, { userId: user?.id, guestId, email: buyerEmail });
      if (first) {
        const couponId = await resolveCoupon(env, client, mode, tier.intro.couponName);
        if (couponId) params.couponId = couponId;
      }
    }

    const session = await client.checkoutCreateSession(params);
    if (!session?.checkoutUrl) {
      console.error("pay: no checkout url", JSON.stringify(session));
      return json({ error: "checkout_unavailable" }, 503);
    }
    await db.prepare("UPDATE pay_orders SET provider_session_id = ?1, updated_at = ?2 WHERE merchant_external_id = ?3")
      .bind(session.sessionId ?? session.checkoutSessionId ?? null, nowIso(), orderId).run();

    const headers = { location: session.checkoutUrl };
    if (freshGuest) headers["set-cookie"] = `${GUEST_COOKIE}=${encodeURIComponent(guestId)}; Path=/; Max-Age=${GUEST_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
    return new Response(null, { status: 302, headers: { ...headers, "cache-control": "no-store" } });
  }

  if (route === "GET /api/pay/return" || route === "POST /api/pay/return") {
    if (!keys.bound || !db || !client) return Response.redirect(`${url.origin}/pricing?checkout=error`, 302);
    const orderId = url.searchParams.get("order");
    const back = (state) => Response.redirect(`${url.origin}/pricing?checkout=${state}`, 302);
    if (!orderId) return back("error");
    const order = await db.prepare(
      "SELECT * FROM pay_orders WHERE merchant_external_id = ?1 AND store_id = ?2 AND mode = ?3"
    ).bind(orderId, env.WAFFO_STORE_ID, mode).first();
    if (!order) return back("error");
    if (order.status === "granted") return back("success");

    // Retrieve the original checkout server-side; grant only a settled,
    // matching order. Amount must equal the page's price after any discount.
    const state = await retrieveCheckoutState(client, env, order);
    if (!state || !state.settled) return back("pending");
    if (state.projectMismatch) return back("error");
    if (!sameAmount(state.total, order.amount_usd)) {
      await db.prepare("UPDATE pay_orders SET status = 'mismatch', provider_order_id = ?1, updated_at = ?2 WHERE merchant_external_id = ?3")
        .bind(state.orderId ?? null, nowIso(), orderId).run();
      return back("error");
    }
    await grantOrder(db, env, mode, orderId, state.orderId ?? null);
    return back("success");
  }

  if (route === "POST /api/pay/webhook") return handleWebhook(request, env);

  return json({ error: "not_found" }, 404);
}

async function retrieveCheckoutState(client, env, order) {
  // Try the checkout session first, then recent orders by our external id.
  const want = env.SHIPSITE_PROJECT_ID ?? "";
  const okProject = (meta) => !meta || !meta.shipsite_project_id || meta.shipsite_project_id === want;
  try {
    if (order.provider_session_id) {
      const data = await waffoQuery(client,
        `query Session($id: String!) { checkoutSession(id: $id) { status orderMerchantExternalId metadata amountBreakdown { total discountAmount } order { id merchantExternalId status metadata amountBreakdown { total discountAmount } } } }`,
        { id: order.provider_session_id });
      const s = data?.checkoutSession;
      if (s) {
        const o = s.order;
        const settled = String(o?.status ?? "").toLowerCase() === "paid" || (String(s.status ?? "").toLowerCase() === "completed" && Boolean(o?.id));
        return {
          settled,
          projectMismatch: !okProject(o?.metadata ?? s.metadata),
          total: o?.amountBreakdown?.total ?? s.amountBreakdown?.total,
          orderId: o?.id ?? null,
        };
      }
    }
  } catch (err) {
    console.error("pay: session retrieve failed", String(err));
  }
  try {
    const listName = order.kind === "onetime" ? "onetimeOrders" : "subscriptionOrders";
    const data = await waffoQuery(client,
      `query Orders($storeId: String!) { ${listName}(storeId: $storeId) { id merchantExternalId status metadata amountBreakdown { total discountAmount } } }`,
      { storeId: env.WAFFO_STORE_ID });
    const hit = (data?.[listName] ?? []).find((o) => o.merchantExternalId === order.merchant_external_id || o.metadata?.order_id === order.merchant_external_id);
    if (!hit) return { settled: false };
    return {
      settled: String(hit.status ?? "").toLowerCase() === "paid",
      projectMismatch: !okProject(hit.metadata),
      total: hit.amountBreakdown?.total,
      orderId: hit.id,
    };
  } catch (err) {
    console.error("pay: orders retrieve failed", String(err));
    return null;
  }
}

// One atomic, idempotent grant keyed by store, mode and order: the webhook and
// the return route share this path, so a duplicate callback never grants twice.
async function grantOrder(db, env, mode, orderId, providerOrderId) {
  const order = await db.prepare(
    "SELECT tier, status FROM pay_orders WHERE merchant_external_id = ?1 AND store_id = ?2 AND mode = ?3"
  ).bind(orderId, env.WAFFO_STORE_ID, mode).first();
  if (!order || order.status === "refunded") return false;
  const res = await db.prepare(
    `UPDATE pay_orders SET status = 'granted', provider_order_id = COALESCE(?1, provider_order_id), granted_at = ?2, updated_at = ?2
     WHERE merchant_external_id = ?3 AND store_id = ?4 AND mode = ?5 AND status IN ('pending', 'paid', 'mismatch')`
  ).bind(providerOrderId, nowIso(), orderId, env.WAFFO_STORE_ID, mode).run();
  return Boolean(res?.meta?.changes);
}

async function handleWebhook(request, env) {
  const raw = await request.text();
  const signature = request.headers.get("x-waffo-signature") ?? request.headers.get("waffo-signature") ?? "";
  const keys = waffoKeysFor(env);
  let event = null;
  try {
    event = verifyWebhook(raw, signature, { environment: keys.mode });
  } catch (err) {
    console.error("pay: webhook verify failed", String(err));
    return json({ error: "unverified" }, 400);
  }
  if (!event) return json({ error: "unverified" }, 400);
  const db = env.DB;
  const type = String(event.eventType ?? event.type ?? "").toLowerCase();
  const orderId = event.orderMerchantExternalId ?? event.orderId ?? event.order?.merchantExternalId ?? null;
  const meta = event.orderMetadata ?? event.order?.metadata ?? {};
  // Another project's notifications are acknowledged without side effects.
  if (meta?.shipsite_project_id && env.SHIPSITE_PROJECT_ID && meta.shipsite_project_id !== env.SHIPSITE_PROJECT_ID) {
    return json({ received: true, ignored: true });
  }
  const eventId = String(event.eventId ?? event.id ?? `${type}:${orderId ?? ""}:${event.createdAt ?? ""}`);
  if (db) {
    try {
      await db.prepare(
        "INSERT INTO pay_webhook_events (event_id, store_id, mode, order_ref, event_type, received_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
      ).bind(eventId, env.WAFFO_STORE_ID ?? "", keys.mode, orderId, type, nowIso()).run();
    } catch {
      return json({ received: true, duplicate: true }); // retry of a processed event
    }
  }
  const kind = type.includes("refund") ? "refund" : type.includes("payment") || type.includes("order") || type.includes("subscription") ? "purchase" : "other";
  if (db && orderId && kind === "purchase") await grantOrder(db, env, keys.mode, orderId, event.orderId ?? null);
  if (db && orderId && kind === "refund") {
    await db.prepare("UPDATE pay_orders SET status = 'refunded', updated_at = ?1 WHERE merchant_external_id = ?2 AND store_id = ?3 AND mode = ?4 AND status != 'refunded'")
      .bind(nowIso(), orderId, env.WAFFO_STORE_ID ?? "", keys.mode).run();
  }
  return json({ received: true });
}
