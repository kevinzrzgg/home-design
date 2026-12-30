// The site's payments on Waffo, the owner's merchant of record.
// Tier numbers come from the pricing contract (.shipsite/plan/pricing.md):
// free $0 with 0 cloud images; pro $9/mo with 40/mo (first month $3.99 for
// first-time buyers); pro-annual $90/yr with 40/mo; studio $29/mo and
// studio-annual $290/yr with 150/mo at 1536px, priority lane, watermark-free
// commercial use and render history; pack $3.99 once for 10 cloud images that
// never expire. Sales are live: every paid tier has a working checkout link.
import { WaffoPancake, verifyWebhook } from "@waffo/pancake-ts";
import { getSessionUser } from "./auth.mjs";
import { recordServerEvent } from "./events.mjs";

export const TIERS = {
  free: { id: "free", name: "Free", priceUsd: 0, period: null, cloudImagesPerMonth: 0, checkout: false },
  pro: { id: "pro", name: "Pro", priceUsd: 9, period: "monthly", cloudImagesPerMonth: 40, introPriceUsd: 3.99, introDays: 30, checkout: true },
  "pro-annual": { id: "pro-annual", name: "Pro yearly", priceUsd: 90, period: "yearly", cloudImagesPerMonth: 40, checkout: true },
  studio: { id: "studio", name: "Studio", priceUsd: 29, period: "monthly", cloudImagesPerMonth: 150, renderWidth: 1536, priorityLane: true, watermarkFree: true, renderHistory: true, checkout: true },
  "studio-annual": { id: "studio-annual", name: "Studio yearly", priceUsd: 290, period: "yearly", cloudImagesPerMonth: 150, renderWidth: 1536, priorityLane: true, watermarkFree: true, renderHistory: true, checkout: true },
  pack: { id: "pack", name: "Credit pack", priceUsd: 3.99, period: "once", cloudImagesPerMonth: 0, images: 10, checkout: true },
};
export const PAID_TIERS = ["pro", "pro-annual", "studio", "studio-annual", "pack"];

// Every tier's limits as the Worker enforces them, so GET /api/pay/plan states
// what each plan delivers and QA can measure the site's promises against it.
const PLANS = Object.fromEntries(
  Object.values(TIERS).map((t) => [
    t.id,
    {
      name: t.name,
      price_usd: t.priceUsd,
      period: t.period,
      ...(t.introPriceUsd ? { intro_price_usd: t.introPriceUsd } : {}),
      limits: {
        cloud_images_per_month: t.cloudImagesPerMonth,
        metered_units_per_month: t.cloudImagesPerMonth || t.images || 0,
        ...(t.images ? { pack_images: t.images } : {}),
        ...(t.renderWidth ? { render_width: t.renderWidth } : {}),
        ...(t.priorityLane ? { priority_lane: true } : {}),
        ...(t.watermarkFree ? { watermark_free: true } : {}),
        ...(t.renderHistory ? { render_history: true } : {}),
      },
    },
  ]),
);
const DAY = 86400;
const nowSec = () => Math.floor(Date.now() / 1000);
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const pem = (raw) => String(raw ?? "").replace(/\\n/g, "\n").trim();

// The Worker picks its keys and store by the environment it runs in, never by
// which keys it finds: preview charges with the test merchant, production with live.
function paymentKeys(env) {
  const production = env.SHIPSITE_ENVIRONMENT === "production";
  const merchantId = production ? env.PAYMENT_MERCHANT_ID : env.PAYMENT_TEST_MERCHANT_ID;
  const privateKey = production ? env.PAYMENT_PRIVATE_KEY : env.PAYMENT_TEST_PRIVATE_KEY;
  if (!merchantId || !privateKey) return null;
  return { merchantId, privateKey, mode: production ? "live" : "test" };
}

function payConfig(env) {
  if (String(env.PAYMENT_PROVIDER ?? "") !== "waffo") return null;
  const storeId = String(env.WAFFO_STORE_ID ?? "").trim();
  if (!/^STO_\w+$/.test(storeId)) return null;
  const keys = paymentKeys(env);
  if (!keys) return null;
  return {
    client: new WaffoPancake({
      merchantId: keys.merchantId,
      privateKey: pem(keys.privateKey),
      // No `environment` here: the gateway derives the environment from the key
      // itself, and `environment` on the constructor is only for customer
      // session tokens. Passing "test" forced the hosted checkout onto
      // checkout-sandbox.waffo.ai instead of this store's own integration
      // checkout (owner-accounts.md's approved waffoClient sample omits it).
    }),
    storeId,
    mode: keys.mode,
    project: env.SHIPSITE_PROJECT_ID ?? "",
  };
}

const productCache = new Map(); // storeId+mode -> { at, products }
const gqlData = async (client, query, variables) => {
  const res = await client.graphql.query({ query, variables });
  if (res?.errors?.length) throw new Error("graphql: " + JSON.stringify(res.errors).slice(0, 300));
  return res?.data ?? {};
};
const priceAmount = (p, currency = "USD") => {
  const prices = p?.prices;
  const entry = Array.isArray(prices) ? prices.find((e) => e?.currency === currency) : prices?.[currency];
  return Number(entry?.priceInfo?.amount ?? entry?.amount ?? NaN);
};
const sameMoney = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 0.011;

// Resolve this site's products in its own store: match by the shipsite_tier_id
// metadata the Worker tags on creation, else by period and amount from the contract.
export async function resolveProducts(cfg) {
  const key = `${cfg.mode}:${cfg.storeId}`;
  const hit = productCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.products;
  const vars = { s: cfg.storeId };
  const withMeta = `query ($s: String!) {
    onetimeProducts(storeId: $s, limit: 50) { id name status metadata prices { currency priceInfo { amount } } }
    subscriptionProducts(storeId: $s, limit: 50) { id name status billingPeriod metadata prices { currency priceInfo { amount trialAmount } } }
  }`;
  let data;
  try {
    data = await gqlData(cfg.client, withMeta, vars);
  } catch {
    data = await gqlData(
      cfg.client,
      `query ($s: String!) {
        onetimeProducts(storeId: $s, limit: 50) { id name status prices { currency priceInfo { amount } } }
        subscriptionProducts(storeId: $s, limit: 50) { id name status billingPeriod prices { currency priceInfo { amount trialAmount } } }
      }`,
      vars,
    );
  }
  const one = Array.isArray(data.onetimeProducts) ? data.onetimeProducts : [];
  const subs = Array.isArray(data.subscriptionProducts) ? data.subscriptionProducts : [];
  const tierTag = (p) => p?.metadata?.shipsite_tier_id ?? p?.metadata?.shipsite_tier_id;
  // The store list can come back without metadata, so the intro product is also
  // recognised by its trial price (priceInfo.trialAmount) or its name; the plain
  // pro product must never resolve to it.
  const trialAmountOf = (p) => {
    const prices = p?.prices;
    const entry = Array.isArray(prices) ? prices.find((e) => e?.currency === "USD") : prices?.USD;
    return Number(entry?.priceInfo?.trialAmount ?? NaN);
  };
  const isIntro = (p) =>
    tierTag(p) === "pro-intro" || Number.isFinite(trialAmountOf(p)) || /first month/i.test(String(p?.name ?? ""));
  const pick = (list, wantTag, matches) => {
    const tagged = list.filter((p) => tierTag(p) === wantTag);
    const good = (tagged.length ? tagged : list).filter(matches);
    return good[0]?.id ?? null;
  };
  const monthly = (p) => String(p.billingPeriod ?? "").toLowerCase() === "monthly";
  const yearly = (p) => ["yearly", "annual"].includes(String(p.billingPeriod ?? "").toLowerCase());
  const products = {
    pro: pick(subs, "pro", (p) => monthly(p) && sameMoney(priceAmount(p), 9) && !isIntro(p)),
    "pro-intro": pick(subs, "pro-intro", (p) => monthly(p) && sameMoney(priceAmount(p), 9) && isIntro(p)),
    "pro-annual": pick(subs, "pro-annual", (p) => yearly(p) && sameMoney(priceAmount(p), 90)),
    studio: pick(subs, "studio", (p) => monthly(p) && sameMoney(priceAmount(p), 29)),
    "studio-annual": pick(subs, "studio-annual", (p) => yearly(p) && sameMoney(priceAmount(p), 290)),
    pack: pick(one, "pack", (p) => sameMoney(priceAmount(p), 3.99)),
  };
  productCache.set(key, { at: Date.now(), products });
  return products;
}

export async function payStatus(env) {
  const keys = paymentKeys(env);
  const cfg = payConfig(env);
  const out = {
    provider: "waffo",
    keysBound: Boolean(keys),
    mode: keys ? keys.mode : "setup",
    ready: false,
    store: cfg?.storeId ?? null,
    project: env.SHIPSITE_PROJECT_ID ?? "",
    products: [],
  };
  // Machine-readable evidence of the Waffo binding for QA and the operator
  // (P30): names only, never values. mode matches the key the checkout
  // actually charges with; storeId is the one store this site resolves
  // products and orders in (out.store). The production/preview split is the
  // same one paymentKeys() uses, so binding always names the keys checkout
  // would pick — an unbound environment reports setup with the names it
  // would need, still no values.
  out.binding = {
    mode: out.mode,
    storeId: out.store,
    paymentProvider: env.PAYMENT_PROVIDER ?? null,
    keyNames: env.SHIPSITE_ENVIRONMENT === "production"
      ? ["PAYMENT_MERCHANT_ID", "PAYMENT_PRIVATE_KEY"]
      : ["PAYMENT_TEST_MERCHANT_ID", "PAYMENT_TEST_PRIVATE_KEY"],
  };
  if (cfg) {
    try {
      const products = await resolveProducts(cfg);
      // The intro product id is a distinct id checkout charges with for
      // first-time buyers, so it is listed beside the tier ids it serves.
      out.products = [...PAID_TIERS.filter((t) => products[t]), ...(products["pro-intro"] ? ["pro-intro"] : [])];
      out.ready = PAID_TIERS.every((t) => products[t]);
    } catch (e) {
      console.error("pay/status products", String(e?.message ?? e).slice(0, 200));
    }
  }
  // The recovery step's read: counts only, no per-order rows or buyer PII on
  // the public status surface. Never fails the status answer.
  try {
    const recovery = await listAbandonedCheckouts(env);
    out.recovery = {
      expiry_hours: recovery.expiry_hours,
      expired_unpaid: recovery.expired_unpaid,
      with_consent: recovery.with_consent,
      reminded: recovery.reminded,
      not_contacted_unverifiable: recovery.not_contacted_unverifiable,
    };
  } catch (e) {
    console.error("pay/status recovery", String(e?.message ?? e).slice(0, 200));
  }
  return out;
}

// Entitlement read for both /api/pay/plan and the render allowance.
export async function entitlementFor(env, email) {
  const now = nowSec();
  const period = new Date().toISOString().slice(0, 7);
  const rows = await env.DB.prepare("SELECT tier, status, current_period_end, images_remaining FROM plans WHERE buyer_email = ?1").bind(email).all();
  const active = (r) => ["active", "canceling"].includes(String(r.status)) && (!r.current_period_end || r.current_period_end > now);
  const list = rows?.results ?? [];
  const plan =
    list
      .filter((r) => ["pro", "pro-annual", "studio", "studio-annual"].includes(r.tier) && active(r))
      .sort((a, b) => (TIERS[b.tier]?.cloudImagesPerMonth ?? 0) - (TIERS[a.tier]?.cloudImagesPerMonth ?? 0))[0] ?? null;
  const pack = list.find((r) => r.tier === "pack");
  const usedRow = await env.DB.prepare("SELECT cloud_images FROM usage_counters WHERE account_id = ?1 AND period = ?2").bind(email, period).first();
  const used = usedRow?.cloud_images ?? 0;
  const t = plan ? TIERS[plan.tier] : null;
  const monthlyAllowance = t?.cloudImagesPerMonth ?? 0;
  const packRemaining = pack && active(pack) ? Math.max(0, pack.images_remaining ?? 0) : 0;
  return {
    tier: plan ? plan.tier : "free",
    monthlyAllowance,
    used,
    packRemaining,
    available: Math.max(0, monthlyAllowance - used) + packRemaining,
    renderWidth: t?.renderWidth ?? 1024,
    priorityLane: Boolean(t?.priorityLane),
    watermarkFree: Boolean(t?.watermarkFree),
    renderHistory: Boolean(t?.renderHistory),
    period,
  };
}

export async function planForUser(env, request) {
  const tiers = Object.values(TIERS).map((t) => ({
    id: t.id,
    name: t.name,
    price_usd: t.priceUsd,
    period: t.period,
    cloud_images_per_month: t.cloudImagesPerMonth,
    ...(t.id === "pack" ? { pack_images: t.images } : {}),
    checkout: t.checkout,
  }));
  const user = await getSessionUser(env, request);
  if (!user?.email) return { tier: "free", cloud_images_per_month: 0, pack_images_remaining: null, tiers, plans: PLANS };
  if (!env.DB) return { tier: "free", cloud_images_per_month: 0, pack_images_remaining: null, tiers, plans: PLANS, account: { email: user.email } };
  const ent = await entitlementFor(env, user.email.toLowerCase());
  return {
    tier: ent.tier,
    cloud_images_per_month: ent.monthlyAllowance,
    pack_images_remaining: ent.packRemaining,
    usage: { period: ent.period, used: ent.used },
    account: { email: user.email },
    tiers,
    plans: PLANS,
  };
}
import { getSessionUser as getSessionUserCompat } from "./auth.mjs";

// The one idempotent grant, keyed by store + mode + order: the pending flip happens
// exactly once, and the pack credit add is guarded by the granted_at it set.
function grantStatements(env, { orderId, providerOrderId, buyerEmail, tier, mode, storeId, now }) {
  const t = TIERS[tier];
  if (!t) return null;
  const flip = env.DB
    .prepare("UPDATE orders SET status='paid', provider_order_id=?1, buyer_email=?2, granted_at=?3, updated_at=?3 WHERE id=?4 AND status='pending' AND mode=?5 AND store_id=?6")
    .bind(providerOrderId, buyerEmail, now, orderId, mode, storeId);
  const plan =
    t.period === "once"
      ? env.DB
          .prepare(`INSERT INTO plans (buyer_email, tier, status, images_remaining, provider_order_id, created_at, updated_at)
            SELECT ?1, 'pack', 'active', ?2, ?3, ?4, ?4
            WHERE NOT EXISTS (SELECT 1 FROM orders WHERE id=?5 AND granted_at IS NOT NULL AND granted_at <> ?4)
            ON CONFLICT(buyer_email, tier) DO UPDATE SET
              images_remaining = plans.images_remaining + excluded.images_remaining,
              provider_order_id = excluded.provider_order_id,
              updated_at = excluded.updated_at
            WHERE EXISTS (SELECT 1 FROM orders WHERE id=?5 AND granted_at = ?4)`)
          .bind(buyerEmail, t.images, providerOrderId, now, orderId)
      : env.DB
          .prepare(`INSERT INTO plans (buyer_email, tier, status, current_period_end, provider_order_id, created_at, updated_at)
            VALUES (?1, ?2, 'active', ?3, ?4, ?5, ?5)
            ON CONFLICT(buyer_email, tier) DO UPDATE SET
              status = 'active',
              current_period_end = MAX(COALESCE(plans.current_period_end, 0), excluded.current_period_end),
              provider_order_id = excluded.provider_order_id,
              updated_at = excluded.updated_at`)
          .bind(buyerEmail, tier, now + (t.period === "monthly" ? 30 * DAY : 365 * DAY), providerOrderId, now);
  return [flip, plan];
}

export async function grantPaid(env, args) {
  if (!env.DB) return false;
  const stmts = grantStatements(env, args);
  if (!stmts) return false;
  const results = await env.DB.batch(stmts);
  return Boolean(results?.[0]?.meta?.changes);
}

async function markRefunded(env, cfg, { providerOrderId, orderId, buyerEmail, tier }) {
  if (!env.DB) return;
  const now = nowSec();
  const t = TIERS[tier];
  const flip = env.DB
    .prepare("UPDATE orders SET status='refunded', updated_at=?1 WHERE (id=?2 OR provider_order_id=?3) AND mode=?4 AND store_id=?5 AND status='paid'")
    .bind(now, orderId ?? "", providerOrderId ?? "", cfg.mode, cfg.storeId);
  const stmts = [flip];
  if (t?.period === "once") {
    stmts.push(
      env.DB.prepare("UPDATE plans SET images_remaining = MAX(0, images_remaining - ?2), updated_at = ?3 WHERE buyer_email = ?1 AND tier = 'pack'").bind(buyerEmail ?? "", t.images, now),
    );
  } else {
    stmts.push(env.DB.prepare("UPDATE plans SET status='canceled', updated_at = ?3 WHERE buyer_email = ?1 AND tier = ?2").bind(buyerEmail ?? "", tier, now));
  }
  await env.DB.batch(stmts);
}

async function findOrder(env, cfg, ourId, providerOrderId) {
  if (!env.DB) return null;
  if (ourId) {
    const row = await env.DB.prepare("SELECT * FROM orders WHERE id = ?1 AND mode = ?2 AND store_id = ?3").bind(ourId, cfg.mode, cfg.storeId).first();
    if (row) return row;
  }
  if (providerOrderId) {
    return await env.DB.prepare("SELECT * FROM orders WHERE provider_order_id = ?1 AND mode = ?2 AND store_id = ?3").bind(providerOrderId, cfg.mode, cfg.storeId).first();
  }
  return null;
}

// Verify a pending order against the provider itself (the return path must not
// rely on a webhook): find the provider order this checkout session created,
// match the store, the amount and the currency, and only then grant.
async function verifyOrderWithProvider(cfg, order) {
  const matchesExternal = (o) => o && String(o.merchantExternalId ?? o.orderMerchantExternalId ?? "") === order.id;
  const looksPaid = (s) => /paid|complet|succe|settle|activ/i.test(String(s ?? ""));
  const looksRefund = (s) => /refund/i.test(String(s ?? ""));
  const query = (withExternal) => `query ($s: String!) {
    onetimeOrders(storeId: $s, limit: 25) { id buyerEmail status merchantExternalId priceSnapshot { currency subtotal total } }
    subscriptionOrders(storeId: $s, limit: 25) { id buyerEmail status billingPeriod merchantExternalId priceSnapshot { regularPhase { subtotal total } } }
  }`.replace(withExternal ? /\s*merchantExternalId/g : /\s*merchantExternalId/, withExternal ? " merchantExternalId" : "");
  const minimal = `query ($s: String!) {
    onetimeOrders(storeId: $s, limit: 25) { id buyerEmail status priceSnapshot { currency subtotal total } }
    subscriptionOrders(storeId: $s, limit: 25) { id buyerEmail status billingPeriod priceSnapshot { regularPhase { subtotal total } } }
  }`;
  let data;
  try {
    data = await gqlData(cfg.client, query(true), { s: cfg.storeId });
  } catch {
    data = await gqlData(cfg.client, minimal, { s: cfg.storeId }).catch(() => null);
  }
  if (!data) return null;
  // A tier with an intro price legitimately bills either its intro price (the
  // first period) or its regular price; anything else is a mismatch and the
  // order stays ungranted.
  const tierT = TIERS[order.tier];
  const accepted = [order.amount_usd, tierT?.priceUsd, tierT?.introPriceUsd].filter(Number.isFinite);
  const amountKnown = (o) => {
    const sub = Number(o?.priceSnapshot?.subtotal ?? o?.priceSnapshot?.regularPhase?.subtotal ?? NaN);
    return Number.isFinite(sub) && accepted.some((a) => sameMoney(sub, a));
  };
  const candidates = [...(data.onetimeOrders ?? []), ...(data.subscriptionOrders ?? [])];
  let match = candidates.find(matchesExternal) ?? null;
  if (!match && order.buyer_email) {
    match =
      candidates.find(
        (o) =>
          String(o.buyerEmail ?? "").toLowerCase() === order.buyer_email &&
          amountKnown(o) &&
          String(o.priceSnapshot?.currency ?? "USD") === order.currency,
      ) ?? null;
  }
  if (!match) return null;
  const amountOk = amountKnown(match);
  if (looksRefund(match.status)) return { refunded: true, providerOrderId: match.id };
  if (looksPaid(match.status)) {
    if (!amountOk) {
      console.error("pay/return amount mismatch", order.id, match.priceSnapshot?.subtotal, order.amount_usd);
      return null;
    }
    return { paid: true, providerOrderId: match.id, buyerEmail: String(match.buyerEmail ?? "").toLowerCase() };
  }
  return null;
}

// Has this buyer ever completed a purchase here? The intro price is for
// first-time customers only; anyone with a paid order or a plan row before
// buys at the regular price.
async function hasPriorPurchase(env, email) {
  if (!env.DB || !email) return false;
  try {
    const paid = await env.DB.prepare("SELECT 1 FROM orders WHERE buyer_email = ?1 AND status = 'paid' LIMIT 1").bind(email).first();
    if (paid) return true;
    const plan = await env.DB.prepare("SELECT 1 FROM plans WHERE buyer_email = ?1 AND tier <> 'free' LIMIT 1").bind(email).first();
    return Boolean(plan);
  } catch {
    return false;
  }
}

// GET /api/pay/checkout — start a Waffo checkout for one tier. A browser GET either
// lands on the provider's hosted checkout or goes back to the pricing page with a
// friendly notice; POST keeps the machine-readable answer for fetch callers.
export async function handleCheckout(request, env, url, isPost) {
  const tierId = String(url.searchParams.get("plan") ?? "");
  const tier = TIERS[tierId];
  if (!tier || !tier.checkout) {
    const target = new URL("/pricing/", url.origin);
    target.searchParams.set("checkout", "error");
    if (TIERS[tierId]) target.searchParams.set("plan", tierId);
    return isPost ? json({ error: "invalid_request" }, 400) : new Response(null, { status: 302, headers: { location: target.toString() } });
  }
  const unavailable = async () => {
    // Measured, never silent: every unreachable checkout (keys unbound, product
    // unresolved, provider error, sales paused) is one payment_failed event.
    // Awaited: an unawaited D1 write is dropped when the response returns.
    await recordServerEvent(env.DB, "payment_failed", { tier: tierId, reason: "checkout_unavailable" });
    if (isPost) return json({ error: "sales_paused" }, 503);
    const target = new URL("/pricing/", url.origin);
    target.searchParams.set("checkout", "unavailable");
    target.searchParams.set("plan", tierId);
    return new Response(null, { status: 302, headers: { location: target.toString() } });
  };
  const cfg = payConfig(env);
  if (!cfg) return await unavailable();
  const user = await getSessionUserCompat(env, request).catch(() => null);
  try {
    const products = await resolveProducts(cfg);
    let productId = products[tierId];
    if (!productId) return await unavailable();
    // The intro price is the first month for first-time buyers; the plain
    // product keeps the regular price for anyone who has bought before.
    let amountUsd = tier.priceUsd;
    if (tierId === "pro" && products["pro-intro"]) {
      const firstTime = user?.email ? !(await hasPriorPurchase(env, String(user.email).toLowerCase())) : true;
      if (firstTime) {
        productId = products["pro-intro"];
        amountUsd = tier.introPriceUsd ?? amountUsd;
      }
    }
    const orderId = crypto.randomUUID();
    const origin = new URL(request.url).origin;
    const successUrl = `${origin}/checkout/?order=${encodeURIComponent(orderId)}`;
    const base = {
      // The store binding: without it the SDK creates the session on its
      // sandbox store, and the buyer never reaches this site's own Waffo store.
      storeId: cfg.storeId,
      productId,
      currency: "USD",
      successUrl,
      metadata: { shipsite_project_id: cfg.project, shipsite_tier_id: tierId },
      orderMerchantExternalId: orderId,
      ...(user?.email ? { buyerEmail: user.email, lockBuyerEmail: false } : {}),
    };
    const session = user?.email
      ? await cfg.client.checkout.authenticated.create({ ...base, buyerIdentity: user.email })
      : await cfg.client.checkout.anonymous.create(base);
    const checkoutUrl = session?.checkoutUrl ?? session?.url ?? null;
    if (!checkoutUrl) return await unavailable();
    const now = nowSec();
    if (env.DB) {
      await env.DB
        .prepare(
          "INSERT INTO orders (id, mode, store_id, project_id, tier, amount_usd, currency, buyer_email, status, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,'USD',?7,'pending',?8,?8)",
        )
        .bind(orderId, cfg.mode, cfg.storeId, cfg.project, tierId, amountUsd, user?.email ? String(user.email).toLowerCase() : null, now)
        .run();
    }
    // The checkout session exists, so this is the one "checkout opened" fact:
    // the order id joins it to the later completed / failed events.
    await recordServerEvent(env.DB, "checkout_started", {
      tier: tierId,
      offer: url.searchParams.get("offer") ?? "",
      amount_usd: amountUsd,
      mode: cfg.mode,
    });
    if (isPost) return json({ checkoutUrl, orderId });
    const cookie = `hd_order=${orderId}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`;
    return new Response(null, { status: 302, headers: { location: checkoutUrl, "set-cookie": cookie } });
  } catch (e) {
    console.error("pay/checkout", String(e?.message ?? e).slice(0, 300));
    return unavailable();
  }
}

// GET /api/pay/return?order=<id> — settle on the way back: verify with the
// provider server-side, grant atomically, answer with the order status.
// GET /api/pay/return — Waffo's success_url lands the buyer's browser here.
// The visit is settled server-side: the order is re-verified with the provider
// and granted if paid, then the browser is 302'd on to /checkout/?order=…&settled=…,
// so a visitor never meets raw JSON at this address. The checkout page's own
// status fetch calls the same route with ?format=json and gets the JSON answer.
export async function handleReturn(request, env, url) {
  let id = url.searchParams.get("order");
  if (!id) {
    const m = (request.headers.get("cookie") ?? "").match(/(?:^|;\s*)hd_order=([\w-]+)/);
    id = m?.[1] ?? null;
  }
  const wantsJson = url.searchParams.get("format") === "json";
  const settle = (status, tier, error, code) => {
    if (wantsJson) {
      if (error) return json({ error }, code);
      return json({ status, tier });
    }
    const target = new URL("/checkout/", url.origin);
    if (error === "store_unavailable") target.searchParams.set("checkout", "unavailable");
    else if (error) target.searchParams.set("checkout", "error");
    else if (status && status !== "pending") target.searchParams.set("settled", status);
    if (id) target.searchParams.set("order", id);
    return new Response(null, { status: 302, headers: { location: target.toString() } });
  };
  if (!id || !env.DB) return settle(null, null, id ? "store_unavailable" : "invalid_request", id ? 503 : 400);
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?1").bind(id).first();
  if (!order) return settle("unknown", null, "not_found", 404);
  if (order.status !== "pending") return settle(order.status, order.tier);
  const cfg = payConfig(env);
  if (!cfg || order.mode !== cfg.mode) return settle(order.status, order.tier);
  const verdict = await verifyOrderWithProvider(cfg, order).catch((e) => {
    console.error("pay/return verify", String(e?.message ?? e).slice(0, 200));
    return null;
  });
  if (verdict?.refunded) {
    await markRefunded(env, cfg, { providerOrderId: verdict.providerOrderId, orderId: order.id, buyerEmail: order.buyer_email, tier: order.tier });
    return settle("refunded", order.tier);
  }
  if (verdict?.paid) {
    await grantPaid(env, {
      orderId: order.id,
      providerOrderId: verdict.providerOrderId,
      buyerEmail: verdict.buyerEmail || order.buyer_email || "",
      tier: order.tier,
      mode: cfg.mode,
      storeId: cfg.storeId,
      now: nowSec(),
    });
    return settle("paid", order.tier);
  }
  return settle(order.status, order.tier);
}

// POST /api/pay/webhook — Waffo events, verified with Waffo's own key.
// A bad signature is a 400. Unrelated notifications are acknowledged without side effects.
export async function handleWebhook(request, env) {
  const raw = await request.text();
  const sig = request.headers.get("x-waffo-signature") ?? "";
  let event;
  try {
    event = verifyWebhook(raw, sig);
  } catch {
    return json({ error: "unverified" }, 400);
  }
  const type = String(event?.eventType ?? "");
  const data = event?.data ?? {};
  const cfg = payConfig(env);
  if (!cfg || (data.storeId && data.storeId !== cfg.storeId)) return json({ received: true });
  const eventId = String(event?.eventId ?? event?.id ?? "");
  if (eventId && env.DB) {
    const seen = await env.DB.prepare("INSERT INTO webhook_events (id, seen_at) VALUES (?1, ?2) ON CONFLICT(id) DO NOTHING RETURNING id").bind(`${cfg.mode}:${eventId}`, nowSec()).first();
    if (!seen) return json({ received: true, duplicate: true });
  }
  const providerOrderId = String(data.orderId ?? "");
  const ourId = String(data.orderMerchantExternalId ?? "");
  const buyerEmail = String(data.buyerEmail ?? "").toLowerCase();
  const taggedTier = String(data.orderMetadata?.shipsite_tier_id ?? data.metadata?.shipsite_tier_id ?? "");
  const handleSubscription = async (extend) => {
    const order = await findOrder(env, cfg, ourId, providerOrderId);
    const tier = ["pro", "pro-annual", "studio", "studio-annual"].includes(taggedTier) ? taggedTier : (order?.tier && order.tier !== "pack" ? order.tier : null);
    if (!tier) return;
    if (extend) {
      if (order) {
        await grantPaid(env, { orderId: order.id, providerOrderId: providerOrderId || order.provider_order_id || order.id, buyerEmail: buyerEmail || order.buyer_email || "", tier, mode: cfg.mode, storeId: cfg.storeId, now: nowSec() });
      } else if (buyerEmail && env.DB) {
        const t = TIERS[tier];
        const end = nowSec() + (t.period === "monthly" ? 30 * DAY : 365 * DAY);
        await env.DB.prepare("UPDATE plans SET status='active', current_period_end = MAX(COALESCE(current_period_end, 0), ?3), updated_at = ?3 WHERE buyer_email = ?1 AND tier = ?2").bind(buyerEmail, tier, end).run();
      }
    } else if (env.DB) {
      await env.DB.prepare("UPDATE plans SET status='canceled', updated_at = ?3 WHERE (buyer_email = ?1 OR ?1 = '') AND tier = ?2 AND (current_period_end IS NULL OR current_period_end > ?3)").bind(buyerEmail, tier, nowSec()).run();
    }
  };
  try {
    if (type === "order.completed") {
      const order = await findOrder(env, cfg, ourId, providerOrderId);
      const tier = ["pro", "pro-annual", "studio", "studio-annual", "pack"].includes(taggedTier) ? taggedTier : (order?.tier ?? "pack");
      if (order) {
        await grantPaid(env, {
          orderId: order.id,
          providerOrderId: providerOrderId || order.id,
          buyerEmail: buyerEmail || order.buyer_email || "",
          tier,
          mode: cfg.mode,
          storeId: cfg.storeId,
          now: nowSec(),
        });
      } else if (buyerEmail && env.DB && taggedTier) {
        // An order this site did not start (bought in the Waffo dashboard): still grant it.
        await grantPaid(env, { orderId: ourId || providerOrderId, providerOrderId, buyerEmail, tier: taggedTier, mode: cfg.mode, storeId: cfg.storeId, now: nowSec() });
      }
    } else if (type === "refund.succeeded" || type === "refund.failed") {
      const order = await findOrder(env, cfg, ourId, providerOrderId);
      if (type === "refund.succeeded") {
        await markRefunded(env, cfg, {
          providerOrderId,
          orderId: order?.id ?? ourId,
          buyerEmail: buyerEmail || order?.buyer_email || "",
          tier: ["pro", "pro-annual", "studio", "studio-annual", "pack"].includes(taggedTier) ? taggedTier : (order?.tier ?? "pack"),
        });
      }
    } else if (type === "subscription.activated" || type === "subscription.renewed" || type === "subscription.payment_succeeded" || type === "subscription.plan_changed") {
      await handleSubscription(true);
    } else if (type === "subscription.canceled" || type === "subscription.payment_failed") {
      await handleSubscription(false);
    }
  } catch (e) {
    console.error("pay/webhook", type, String(e?.message ?? e).slice(0, 300));
  }
  return json({ received: true });
}

// GET /api/pay/portal — the signed-in buyer's Waffo customer portal.
export async function handlePortal(request, env, url) {
  const back = (reason) => {
    const target = new URL("/pricing/", url.origin);
    target.searchParams.set("portal", reason);
    return new Response(null, { status: 302, headers: { location: target.toString() } });
  };
  const cfg = payConfig(env);
  if (!cfg) return back("unavailable");
  const user = await getSessionUserCompat(env, request).catch(() => null);
  if (!user?.email) {
    await recordServerEvent(env.DB, "checkout_signin_required", { where: "portal" });
    return back("signin");
  }
  try {
    const link = await cfg.client.auth.createCustomerPortalLink({ storeId: cfg.storeId, buyerIdentity: user.email });
    const target = link?.url ?? link?.portalUrl ?? null;
    if (!target) return back("unavailable");
    return new Response(null, { status: 302, headers: { location: target } });
  } catch (e) {
    console.error("pay/portal", String(e?.message ?? e).slice(0, 300));
    return back("unavailable");
  }
}

// ---- Abandoned-checkout recovery review -----------------------------------
// Read-only by default: the review lists expired unpaid checkouts and counts
// their consent state, and it never contacts anyone by itself. A reminder
// exists only through sendRecoveryReminderOnce, at most once per order and
// only when the buyer explicitly agreed (recovery_consent_at).

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const maskOrderId = (id) => `${String(id).slice(0, 8)}…`;
const RECOVERY_EXPIRY_HOURS = 48;

export async function listAbandonedCheckouts(env, opts = {}) {
  const expiryHours = Number.isFinite(opts.expiryHours) && opts.expiryHours > 0 ? opts.expiryHours : RECOVERY_EXPIRY_HOURS;
  const out = {
    expiry_hours: expiryHours,
    expired_unpaid: 0,
    with_consent: 0,
    reminded: 0,
    not_contacted_unverifiable: 0,
    orders: [],
  };
  if (!env.DB) return out;
  const cutoff = nowSec() - expiryHours * 3600;
  const cfg = payConfig(env);
  const bind = [cutoff];
  let sql =
    "SELECT id, tier, amount_usd, mode, buyer_email, recovery_consent_at, expired_at, reminded_at, created_at FROM orders WHERE status = 'pending' AND created_at < ?1";
  if (cfg) {
    sql += " AND mode = ?2 AND store_id = ?3";
    bind.push(cfg.mode, cfg.storeId);
  }
  sql += " ORDER BY created_at LIMIT 500";
  const rows = (await env.DB.prepare(sql).bind(...bind).all())?.results ?? [];
  for (const row of rows) {
    // Exactly once per order: the event's deterministic id dedupes on the
    // events table's primary key, and expired_at stops later passes from
    // re-attempting. If the event insert fails, expired_at stays null and the
    // next review retries it.
    if (!row.expired_at) {
      const recorded = await recordServerEvent(
        env.DB,
        "checkout_expired",
        { tier: row.tier, mode: row.mode, order_id: maskOrderId(row.id) },
        { id: `evt_exp_${row.id}` },
      );
      if (recorded?.ok) {
        await env.DB.prepare("UPDATE orders SET expired_at = ?1, updated_at = ?1 WHERE id = ?2 AND expired_at IS NULL").bind(nowSec(), row.id).run();
        row.expired_at = nowSec();
      }
    }
    const emailOk = typeof row.buyer_email === "string" && EMAIL_RE.test(row.buyer_email);
    const consent = Boolean(row.recovery_consent_at && row.recovery_consent_at > 0) && emailOk;
    const reminded = Boolean(row.reminded_at && row.reminded_at > 0);
    out.expired_unpaid += 1;
    if (consent) out.with_consent += 1;
    if (reminded) out.reminded += 1;
    else if (!consent) out.not_contacted_unverifiable += 1;
    out.orders.push({
      order: maskOrderId(row.id),
      tier: row.tier,
      amount_usd: row.amount_usd,
      mode: row.mode,
      created_at: row.created_at,
      buyer_email_present: Boolean(row.buyer_email),
      recovery_consent: consent,
      contacted: reminded ? "reminded once" : consent ? "consent verified, not yet reminded" : "not contacted — unverifiable",
    });
  }
  return out;
}

// The only send path: at most one reminder per order, and only when the buyer
// consented (recovery_consent_at set) and the buyer email verifies. `send`
// receives the masked order id, tier and verified email — never raw PII beyond
// that. The reminder flag is claimed atomically before send, so retries and
// concurrent passes cannot send twice. Nothing calls this automatically.
export async function sendRecoveryReminderOnce(env, orderId, send) {
  if (!env.DB || !orderId || typeof send !== "function") return { sent: false, reason: "invalid_request" };
  const row = await env.DB
    .prepare("SELECT id, tier, mode, buyer_email, recovery_consent_at, reminded_at FROM orders WHERE id = ?1 AND status = 'pending'")
    .bind(orderId)
    .first();
  if (!row) return { sent: false, reason: "not_pending" };
  if (!(row.recovery_consent_at && row.recovery_consent_at > 0)) return { sent: false, reason: "no_consent" };
  if (typeof row.buyer_email !== "string" || !EMAIL_RE.test(row.buyer_email)) return { sent: false, reason: "unverifiable" };
  if (row.reminded_at && row.reminded_at > 0) return { sent: false, reason: "already_reminded" };
  const claimed = await env.DB
    .prepare("UPDATE orders SET reminded_at = ?1, updated_at = ?1 WHERE id = ?2 AND status = 'pending' AND reminded_at IS NULL")
    .bind(nowSec(), orderId)
    .run();
  if (!claimed?.meta?.changes) return { sent: false, reason: "already_reminded" };
  try {
    await send({ order: maskOrderId(orderId), tier: row.tier, mode: row.mode, email: row.buyer_email });
    return { sent: true };
  } catch (e) {
    // The send failed after the claim: leave reminded_at set (still max one
    // attempt) and report the failure to the caller.
    console.error("pay/recovery reminder", String(e?.message ?? e).slice(0, 200));
    return { sent: false, reason: "send_failed" };
  }
}
