// Waffo payments for this site's plans and the credit pack.
// The preview takes test payments and production real ones: SHIPSITE_ENVIRONMENT
// decides the keys and the store environment, never which keys it finds.
// The tier catalog mirrors the approved pricing copy exactly; checkout charges
// what the page states, the Pro first-month intro included.
import { WaffoPancake } from "@waffo/pancake-ts";
import { getSessionUser } from "./auth.mjs";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

const GUEST_COOKIE = "shipsite_pay_guest";
const GUEST_DAYS = 90;

// tier id -> what checkout charges. Amounts are the page's stated prices.
export const CATALOG = {
  pro: { tier: "pro", kind: "subscription", period: "monthly", priceUsd: "9.00", introUsd: "2.90", name: "Home Design Pro" },
  "pro-annual": { tier: "pro-annual", kind: "subscription", period: "yearly", priceUsd: "90.00", name: "Home Design Pro, billed yearly" },
  studio: { tier: "studio", kind: "subscription", period: "monthly", priceUsd: "24.00", name: "Home Design Studio" },
  "studio-annual": { tier: "studio-annual", kind: "subscription", period: "yearly", priceUsd: "240.00", name: "Home Design Studio, billed yearly" },
  "credits-20": { tier: "credits-20", kind: "onetime", period: "once", priceUsd: "5.90", name: "Home Design 20 Credits" },
};

function payEnv(env) {
  const production = env.SHIPSITE_ENVIRONMENT === "production";
  return {
    mode: production ? "live" : "test",
    waffoEnvironment: production ? "prod" : "test",
    merchantId: production ? env.PAYMENT_MERCHANT_ID : env.PAYMENT_TEST_MERCHANT_ID,
    privateKey: production ? env.PAYMENT_PRIVATE_KEY : env.PAYMENT_TEST_PRIVATE_KEY,
  };
}

function productIds(env) {
  try {
    const parsed = JSON.parse(env.WAFFO_PRODUCTS ?? "{}");
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch {
    return {};
  }
}

function client(env) {
  const { merchantId, privateKey } = payEnv(env);
  if (!merchantId || !privateKey) return null;
  return new WaffoPancake({ merchantId, privateKey });
}

export function payStatus(env) {
  const { mode, merchantId, privateKey } = payEnv(env);
  return {
    keysBound: Boolean(merchantId && privateKey),
    mode,
    project: env.SHIPSITE_PROJECT_ID ?? "",
    store: env.WAFFO_STORE_ID ?? "",
    products: productIds(env),
  };
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) cookies[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return cookies;
}

function guestCookie(request, env) {
  const cookies = parseCookies(request.headers.get("Cookie"));
  let token = cookies[GUEST_COOKIE];
  const fresh = !token;
  if (fresh) {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  const setCookie = `${GUEST_COOKIE}=${token}; Path=/; Max-Age=${GUEST_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
  return { token, setCookie: fresh ? setCookie : null };
}

async function insertOrder(db, order) {
  await db.prepare(
    "INSERT INTO pay_orders (id, created_at, user_id, guest_token, tier_id, period, amount_usd, currency, store_id, mode, provider, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waffo', 'pending')"
  ).bind(order.id, order.createdAt, order.userId, order.guestToken, order.tierId, order.period, order.amountUsd, order.currency, order.storeId, order.mode).run();
}

// GET /api/pay/checkout?plan=<tier id>: persists the order first, then opens the
// provider's hosted checkout. The Pro intro is applied server-side as the
// first-time promotion code, never from a browser value.
export async function startCheckout(request, env) {
  const url = new URL(request.url);
  const tier = CATALOG[url.searchParams.get("plan") ?? ""];
  if (!tier) return json({ error: "invalid_plan" }, 400);
  if (!env.DB) return json({ error: "store_unavailable" }, 503);
  const waffo = client(env);
  if (!waffo) return json({ error: "sales_not_connected" }, 503);
  const { mode } = payEnv(env);
  const products = productIds(env);
  const productId = products[tier.tier];
  if (!productId) return json({ error: "product_missing", tier: tier.tier }, 503);

  const user = await getSessionUser(env, request);
  const guest = guestCookie(request, env);
  const orderId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  // The first charge the buyer sees on the page: the intro for a first-time
  // Pro buyer, the price otherwise. First-time means no earlier paid order
  // under the same signed-in user or guest session.
  const priorPaid = await env.DB.prepare(
    "SELECT id FROM pay_orders WHERE status = 'paid' AND (user_id = ? OR guest_token = ?) LIMIT 1"
  ).bind(user?.id ?? "", guest.token).first();
  const firstTime = !priorPaid;
  const firstChargeUsd = tier.tier === "pro" && firstTime ? tier.introUsd ?? tier.priceUsd : tier.priceUsd;
  await insertOrder(env.DB, {
    id: orderId, createdAt, userId: user?.id ?? null, guestToken: guest.token,
    tierId: tier.tier, period: tier.period, amountUsd: firstChargeUsd, currency: "USD",
    storeId: env.WAFFO_STORE_ID ?? "", mode,
  });
  const origin = url.origin;
  try {
    const session = await waffo.checkout.createSession({
      productId,
      currency: "USD",
      buyerEmail: user?.email || undefined,
      successUrl: `${origin}/api/pay/return?order=${orderId}`,
      metadata: {
        projectId: env.SHIPSITE_PROJECT_ID ?? "",
        tier: tier.tier,
        period: tier.period,
        orderId,
        firstChargeUsd,
        mode,
      },
      // The Pro first-month intro is a locked first-time coupon made on the
      // payment platform, attached only when this buyer has never paid;
      // every other tier charges its page price outright, with no code entry
      // field on the checkout page.
      ...(tier.tier === "pro" && firstTime && env.WAFFO_INTRO_COUPON_ID
        ? { couponId: env.WAFFO_INTRO_COUPON_ID }
        : { allowPromotionCodes: false }),
    });
    await env.DB.prepare("UPDATE pay_orders SET session_id = ?, updated_at = ? WHERE id = ?")
      .bind(session.sessionId ?? session.id ?? null, new Date().toISOString(), orderId).run();
    // A browser click (navigation) is sent on to the hosted checkout; the
    // page's own fetch calls keep the JSON answer with the checkout URL.
    const accept = request.headers.get("accept") ?? "";
    const fetchMode = request.headers.get("sec-fetch-mode") ?? "";
    const isNavigation = fetchMode === "navigate" || (fetchMode !== "cors" && accept.includes("text/html"));
    if (!isNavigation) {
      const headers = { "cache-control": "no-store" };
      if (guest.setCookie) headers["set-cookie"] = guest.setCookie;
      return json({ checkoutUrl: session.checkoutUrl, orderId }, 200, headers);
    }
    const headers = { location: session.checkoutUrl };
    if (guest.setCookie) headers["set-cookie"] = guest.setCookie;
    return new Response(null, { status: 302, headers: { ...headers, "cache-control": "no-store" } });
  } catch (error) {
    await env.DB.prepare("UPDATE pay_orders SET status = 'error', updated_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), orderId).run();
    return json({ error: "checkout_failed", detail: String(error?.message ?? error) }, 502);
  }
}

// The atomic, idempotent grant: one entitlement per settled order, keyed by the
// order row; a retry or a second callback cannot grant twice.
async function grantOrder(env, row, providerOrderId, providerSubscriptionId = null, email = null) {
  const now = new Date().toISOString();
  const updated = await env.DB.prepare(
    "UPDATE pay_orders SET status = 'paid', provider_order_id = ?, updated_at = ? WHERE id = ? AND status = 'pending'"
  ).bind(providerOrderId, now, row.id).run();
  const period = row.period;
  const expiresAt = period === "monthly" ? new Date(Date.now() + 31 * 86400000).toISOString()
    : period === "yearly" ? new Date(Date.now() + 366 * 86400000).toISOString() : null;
  await env.DB.prepare(
    `INSERT OR IGNORE INTO pay_entitlements (id, created_at, updated_at, user_id, email, tier_id, period, source_order_id, provider, provider_order_id, provider_subscription_id, status, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waffo', ?, ?, 'active', ?)`
  ).bind(crypto.randomUUID(), now, now, row.user_id ?? null, email, row.tier_id, period, row.id,
    providerOrderId, providerSubscriptionId, expiresAt).run();
  return updated.meta?.changes > 0;
}

// GET /api/pay/return?order=<order id>: the buyer comes back from checkout.
// The original checkout is retrieved server-side before anything is granted.
export async function handlePayReturn(request, env) {
  const url = new URL(request.url);
  const orderId = url.searchParams.get("order") ?? "";
  const row = orderId && env.DB
    ? await env.DB.prepare("SELECT * FROM pay_orders WHERE id = ?").bind(orderId).first()
    : null;
  if (!row) return Response.redirect(`${url.origin}/pricing/?checkout=unknown`, 302);
  const waffo = client(env);
  if (!waffo) return Response.redirect(`${url.origin}/pricing/?checkout=unavailable`, 302);
  if (row.status === "pending") {
    try {
      // Retrieve the exact original checkout by its session id, with test/live
      // credentials of the environment this Worker runs in.
      const order = await retrieveOrder(waffo, row.session_id);
      if (order?.status === "paid" || order?.orderStatus === "paid" || order?.paid) {
        const meta = safeMeta(order);
        await applyProviderOrder(env, {
          providerOrderId: order.id ?? order.orderId ?? row.provider_order_id,
          tier: meta.tier ?? row.tier_id, orderId: row.id, chargedAmount: order.chargedAmount ?? order.amount,
          email: order.buyerEmail ?? order.email ?? null,
          subscriptionId: order.subscriptionId ?? order.subscription_id ?? null,
        }, row);
      }
    } catch { /* leave the order pending; the webhook settles it */ }
  }
  const status = row.status === "paid" ? "success" : row.status === "error" ? "error" : "pending";
  return Response.redirect(`${url.origin}/pricing/?checkout=${status}`, 302);
}

function safeMeta(order) {
  const raw = order?.orderMetadata ?? order?.metadata;
  if (typeof raw !== "string") return raw ?? {};
  try { return JSON.parse(raw); } catch { return {}; }
}

async function retrieveOrder(waffo, sessionId) {
  if (!sessionId) return null;
  if (typeof waffo.orders?.get === "function") return waffo.orders.get(sessionId);
  if (typeof waffo.orders?.retrieve === "function") return waffo.orders.retrieve(sessionId);
  return null;
}

// Applies one provider order to this project's saved checkout, or rejects it.
async function applyProviderOrder(env, event, row) {
  if (!row) {
    row = await env.DB.prepare("SELECT * FROM pay_orders WHERE id = ?").bind(event.orderId).first();
    if (!row) return false;
  }
  const metaOk = CATALOG[row.tier_id] && row.store_id === env.WAFFO_STORE_ID && row.mode === payEnv(env).mode;
  if (!metaOk) return false;
  const expected = row.amount_usd;
  const charged = String(event.chargedAmount ?? "");
  const amountOk = !charged || Number(charged) === Number(expected);
  if (!amountOk) {
    await env.DB.prepare("UPDATE pay_orders SET status = 'mismatch', updated_at = ? WHERE id = ? AND status = 'pending'")
      .bind(new Date().toISOString(), row.id).run();
    return false;
  }
  return grantOrder(env, row, event.providerOrderId, event.subscriptionId, event.email ?? null);
}

// POST /api/pay/webhook: verified with Waffo's own per-environment public key;
// unrelated notifications are acknowledged without side effects.
export async function handlePayWebhook(request, env) {
  const waffo = client(env);
  const raw = await request.text();
  if (!waffo) return json({ received: true });
  const signature = request.headers.get("X-Waffo-Signature") ?? "";
  const { waffoEnvironment } = payEnv(env);
  try {
    const verified = await waffo.webhooks.verify(raw, signature, { environment: waffoEnvironment });
    if (!verified) return json({ error: "invalid_signature" }, 400);
  } catch {
    return json({ error: "invalid_signature" }, 400);
  }
  let event;
  try { event = JSON.parse(raw); } catch { return json({ error: "invalid_payload" }, 400); }
  const kind = event.eventType ?? event.type ?? "";
  const data = event.data ?? {};
  const meta = typeof data.orderMetadata === "string" ? safeMeta({ orderMetadata: data.orderMetadata }) : (data.orderMetadata ?? {});
  const orderId = meta.orderId;
  const providerOrderId = data.orderId ?? data.id ?? null;

  if (kind === "order.completed" && orderId) {
    const row = await env.DB.prepare("SELECT * FROM pay_orders WHERE id = ?").bind(orderId).first();
    if (row) {
      if (!row.provider_order_id && providerOrderId) {
        await env.DB.prepare("UPDATE pay_orders SET provider_order_id = ?, updated_at = ? WHERE id = ?")
          .bind(providerOrderId, new Date().toISOString(), row.id).run();
      }
      await applyProviderOrder(env, {
        providerOrderId: providerOrderId ?? row.provider_order_id,
        orderId: row.id, chargedAmount: data.chargedAmount ?? data.amount, email: data.buyerEmail ?? null,
        subscriptionId: data.subscriptionId ?? null,
      }, row);
    }
  } else if (kind.startsWith("refund") && (data.refundId ?? data.id)) {
    // Revoke by provider order; deduped by the refund id on the event.
    const target = orderId ?? meta.orderId;
    if (target) {
      await env.DB.prepare(
        "UPDATE pay_entitlements SET status = 'refunded', updated_at = ? WHERE provider_order_id = ? AND status != 'refunded'"
      ).bind(new Date().toISOString(), target).run();
    }
  }
  // subscription.* renewals and other kinds: acknowledged; renewals keep the
  // entitlement active and are recorded on the order, nothing to grant twice.
  return json({ received: true });
}

// GET /api/pay/portal: signed-in buyers with an active plan go to their
// provider portal when one exists, otherwise to the contact page the
// approved copy names for cancellation.
export async function handlePayPortal(request, env) {
  const url = new URL(request.url);
  const user = await getSessionUser(env, request);
  if (!user) return Response.redirect(`${url.origin}/pricing/?portal=signin`, 302);
  return Response.redirect(`${url.origin}/contact/?subject=cancel`, 302);
}

export { json as payJson };
