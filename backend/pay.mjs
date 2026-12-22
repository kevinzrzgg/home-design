// Waffo payment backend for Home Design.
// Preview (test mode) charges with PAYMENT_TEST_* keys; production with PAYMENT_*.
// Product ids are this project's verified store products (tier, price, interval match
// the pricing contract); they are pinned in wrangler.toml [vars] as WAFFO_PRODUCT_*.
import { WaffoPancake, verifyWebhook } from "@waffo/pancake-ts";
import { createHash } from "node:crypto";

export const TIERS = {
  "pro": { label: "Pro", amount: "9.00", period: "monthly", renders: "50 cloud renders a month" },
  "pro-annual": { label: "Pro yearly", amount: "90.00", period: "yearly", renders: "50 cloud renders a month, billed yearly" },
  "studio": { label: "Studio", amount: "24.00", period: "monthly", renders: "200 cloud renders a month" },
  "studio-annual": { label: "Studio yearly", amount: "240.00", period: "yearly", renders: "200 cloud renders a month, billed yearly" },
  "credits-20": { label: "20 Credits", amount: "5.90", period: "onetime", renders: "20 cloud renders, never expire" },
};

const VERIFIED_PRODUCTS = {
  "pro": "PROD_5qWHLVgAQEaXutjmwhtrer",
  "pro-annual": "PROD_1zR2ROqTH5rtMClI4dGmNg",
  "studio": "PROD_5QV5dCJ82U3TWDDhx9pcHN",
  "studio-annual": "PROD_4k99fjdJebBlyzanDV9xPx",
  "credits-20": "PROD_4yOaPU9RO47p2vapqFbvuK",
};

export function payEnv(env) {
  const isProd = env.SHIPSITE_ENVIRONMENT === "production";
  const merchantId = isProd ? env.PAYMENT_MERCHANT_ID : env.PAYMENT_TEST_MERCHANT_ID;
  const privateKey = isProd ? env.PAYMENT_PRIVATE_KEY : env.PAYMENT_TEST_PRIVATE_KEY;
  return {
    isProd,
    merchantId,
    privateKey,
    bound: Boolean(merchantId && privateKey),
    mode: isProd ? "live" : "test",
    environment: isProd ? "production" : "test",
  };
}

function productId(env, tier) {
  const overrides = {
    "pro": env.WAFFO_PRODUCT_PRO,
    "pro-annual": env.WAFFO_PRODUCT_PRO_ANNUAL,
    "studio": env.WAFFO_PRODUCT_STUDIO,
    "studio-annual": env.WAFFO_PRODUCT_STUDIO_ANNUAL,
    "credits-20": env.WAFFO_PRODUCT_CREDITS_20,
  };
  return overrides[tier] || VERIFIED_PRODUCTS[tier] || null;
}

export function products(env) {
  const out = {};
  for (const tier of Object.keys(TIERS)) {
    const id = productId(env, tier);
    if (id) out[tier] = id;
  }
  return out;
}

function client(e) {
  return new WaffoPancake({
    merchantId: e.merchantId,
    privateKey: e.privateKey,
    environment: e.environment,
  });
}

export function isBrowserNav(req) {
  const mode = req.headers.get("sec-fetch-mode") || "";
  const accept = req.headers.get("accept") || "";
  return mode === "navigate" || accept.includes("text/html");
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function ensurePaySchema(db) {
  if (!db) return;
  await db.exec(
    `CREATE TABLE IF NOT EXISTS pay_orders (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL DEFAULT 'waffo',
      provider_order_id TEXT,
      provider_session_id TEXT,
      project TEXT NOT NULL,
      store_id TEXT NOT NULL,
      tier TEXT NOT NULL,
      billing_period TEXT NOT NULL,
      amount_usd REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      mode TEXT NOT NULL,
      user_id TEXT,
      buyer_email TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      granted_at TEXT,
      refund_id TEXT,
      refunded_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  );
}

function orderKey() {
  return "ord_" + createHash("sha256").update(String(Math.random()) + String(Date.now())).digest("hex").slice(0, 24);
}

async function findBuyer(req, db) {
  try {
    const cookies = req.headers.get("cookie") || "";
    const m = cookies.match(/(?:^|;\s*)shipsite_session=([^;]+)/);
    if (!m || !db) return null;
    const tokenHash = createHash("sha256").update(decodeURIComponent(m[1])).digest("hex");
    const row = await db.prepare("SELECT user_id FROM auth_sessions WHERE token_hash = ?").bind(tokenHash).first();
    return row && row.user_id ? String(row.user_id) : null;
  } catch {
    return null;
  }
}

export async function payStatus(req, env) {
  const e = payEnv(env);
  return json({
    keysBound: e.bound,
    mode: e.bound ? e.mode : null,
    project: env.SHIPSITE_PROJECT_ID || null,
    store: env.WAFFO_STORE_ID || null,
    provider: "waffo",
    products: e.bound ? products(env) : {},
  });
}

export async function payPlan(req, env) {
  const e = payEnv(env);
  const plans = Object.keys(TIERS).map((tier) => {
    const t = TIERS[tier];
    const base = {
      id: tier,
      label: t.label,
      price_usd: Number(t.amount),
      period: t.period,
      renders: t.renders,
    };
    if (tier === "pro" || tier === "pro-annual") {
      return { ...base, usage_per_month: 50, metered_units_per_month: 50, max_upload_mb: 30, styles: 20, resolution: "1024px", speed: "priority", watermark: false, download: "high-resolution before-and-after, no watermark" };
    }
    if (tier === "studio" || tier === "studio-annual") {
      return { ...base, usage_per_month: 200, metered_units_per_month: 200, max_upload_mb: 30, styles: 20, resolution: "1024px", speed: "priority", everything_in: "pro" };
    }
    return { ...base, credits: 20, expiry: "never", speed: "priority", watermark: false };
  });
  return json({ project: env.SHIPSITE_PROJECT_ID || null, mode: e.bound ? e.mode : null, keysBound: e.bound, plans });
}

export async function payCheckout(req, env, url) {
  const tier = url.searchParams.get("plan");
  let plan = tier;
  if (!plan && req.method === "POST") {
    try { const body = await req.json(); plan = body && body.plan; } catch { /* no body */ }
  }
  plan = String(plan || "");
  const e = payEnv(env);
  const nav = isBrowserNav(req);
  const back = new URL("/pricing/", url.origin);

  if (!TIERS[plan]) {
    if (nav) return Response.redirect(back.toString(), 302);
    return json({ error: "unknown_plan" }, 400);
  }
  if (!e.bound || !env.WAFFO_STORE_ID) {
    // Sales cannot complete yet: never hand a browser a raw JSON error.
    if (nav) return Response.redirect(new URL("/pricing/?checkout=unavailable", url.origin).toString(), 302);
    return json({ error: "sales_paused", comingSoon: true, message: "Checkout is not connected yet; the plan buttons show coming soon until it is." }, 503);
  }

  const pid = productId(env, plan);
  if (!pid) {
    if (nav) return Response.redirect(new URL("/pricing/?checkout=unavailable", url.origin).toString(), 302);
    return json({ error: "plan_not_ready", comingSoon: true }, 503);
  }

  const orderId = orderKey();
  const site = env.NEXT_PUBLIC_SITE_URL || url.origin;
  try {
    const session = await client(e).checkout.anonymous.createSession({
      productId: pid,
      currency: "USD",
      successUrl: `${site}/api/pay/return?order_id=${orderId}`,
      cancelUrl: `${site}/pricing/?checkout=cancelled`,
      metadata: {
        shipsite_project_id: env.SHIPSITE_PROJECT_ID,
        shipsite_tier_id: plan,
        order_id: orderId,
      },
    });
    const checkoutUrl = session && (session.checkoutUrl || session.url || (session.data && session.data.checkoutUrl));
    if (!checkoutUrl) throw new Error("no checkout url in provider answer");
    const buyer = await findBuyer(req, env.DB);
    const now = new Date().toISOString();
    await ensurePaySchema(env.DB);
    await env.DB.prepare(
      "INSERT INTO pay_orders (id, provider, provider_order_id, provider_session_id, project, store_id, tier, billing_period, amount_usd, currency, mode, user_id, buyer_email, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING"
    ).bind(orderId, "waffo", session.orderId || session.id || null, session.sessionId || null, env.SHIPSITE_PROJECT_ID || "", env.WAFFO_STORE_ID || "", plan, TIERS[plan].period, Number(TIERS[plan].amount), "USD", e.mode, buyer || null, null, "pending", now, now).run();
    if (nav) return Response.redirect(checkoutUrl, 302);
    return json({ url: checkoutUrl, orderId });
  } catch (err) {
    console.error("payCheckout failed", plan, err && err.message);
    if (nav) return Response.redirect(new URL("/pricing/?checkout=unavailable", url.origin).toString(), 302);
    return json({ error: "checkout_failed", comingSoon: true }, 502);
  }
}

async function grantOnce(db, orderId, tier, providerOrder, buyer) {
  if (!db) return false;
  await ensurePaySchema(db);
  const now = new Date().toISOString();
  const res = await db.prepare(
    "UPDATE pay_orders SET status = 'granted', granted_at = ?, updated_at = ?, provider_order_id = COALESCE(provider_order_id, ?) WHERE id = ? AND status = 'pending'"
  ).bind(now, now, providerOrder || null, orderId).run();
  const granted = Boolean(res && res.meta && res.meta.changes > 0);
  if (granted && buyer) {
    const o = await db.prepare("SELECT tier, billing_period FROM pay_orders WHERE id = ?").bind(orderId).first();
    const credits = o && o.tier === "credits-20" ? 20 : 0;
    await db.prepare(
      "INSERT INTO pay_entitlements (user_id, tier, billing_period, source_order_id, period_end, credits, updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id, tier) DO UPDATE SET credits = credits + excluded.credits, updated_at = excluded.updated_at"
    ).bind(buyer, tier, o ? o.billing_period : null, orderId, null, credits, now).run();
  }
  return granted;
}

export async function payReturn(req, env, url) {
  const orderId = url.searchParams.get("order_id") || url.searchParams.get("session") || url.searchParams.get("checkout");
  const e = payEnv(env);
  const back = new URL("/pricing/", url.origin);
  if (!orderId) return Response.redirect(back.toString(), 302);
  let order = null;
  try {
    order = await env.DB.prepare("SELECT * FROM pay_orders WHERE id = ?").bind(orderId).first();
  } catch { /* db unavailable */ }
  if (!order || order.status === "granted") {
    return Response.redirect(new URL("/pricing/?checkout=success", url.origin).toString(), 302);
  }
  // Verify the exact original checkout server-side before granting.
  let verified = false;
  try {
    const oid = order.provider_order_id;
    const c = client(e);
    const got = oid ? await c.orders.retrieve ? await c.orders.retrieve(oid) : null : null;
    const status = got && (got.status || (got.data && got.data.status) || "");
    verified = Boolean(oid && status && /paid|completed|active|succeeded/i.test(String(status)));
  } catch (err) {
    console.error("payReturn verify failed", err && err.message);
  }
  if (verified) {
    await grantOnce(env.DB, orderId, order.tier, order.provider_order_id, order.user_id);
    return Response.redirect(new URL("/pricing/?checkout=success", url.origin).toString(), 302);
  }
  // Webhook delivery stays the source of truth; never grant an unverifiable order.
  return Response.redirect(new URL("/pricing/?checkout=review", url.origin).toString(), 302);
}

export async function payPortal(req, env, url) {
  const nav = isBrowserNav(req);
  const e = payEnv(env);
  if (!e.bound) {
    if (nav) return Response.redirect(new URL("/pricing/?billing=unavailable", url.origin).toString(), 302);
    return json({ error: "billing_portal_unavailable", comingSoon: true }, 503);
  }
  if (nav) return Response.redirect(new URL("/pricing/", url.origin).toString(), 302);
  return json({ error: "billing_portal_unavailable" }, 501);
}

export async function payWebhook(req, env) {
  const e = payEnv(env);
  const raw = await req.text();
  const sig = req.headers.get("x-waffo-signature");
  let event = null;
  try {
    event = verifyWebhook(raw, sig, { environment: e.environment });
  } catch (err) {
    console.error("webhook signature rejected");
    return json({ error: "invalid_signature" }, 400);
  }
  try {
    const data = (event && (event.data || event)) || {};
    const meta = data.metadata || data.orderMetadata || {};
    const metaStr = typeof meta === "string" ? meta : JSON.stringify(meta);
    const projectId = env.SHIPSITE_PROJECT_ID;
    if (metaStr.includes(projectId) && /completed|paid|succeeded|active/i.test(String(event.type || event.event || ""))) {
      const orderId = (meta && meta.order_id) || data.orderId || data.id;
      const providerOrder = data.orderId || data.id || null;
      if (orderId) await grantOnce(env.DB, String(orderId), (meta && meta.shipsite_tier_id) || "", String(providerOrder), null);
    }
  } catch (err) {
    console.error("webhook grant failed", err && err.message);
  }
  return json({ received: true });
}
