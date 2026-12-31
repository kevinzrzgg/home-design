// Shared Stripe fulfillment for an ALREADY VERIFIED event — no Stripe-Signature
// or OWNER_RELAY_SECRET check happens here. /api/pay/webhook passes its event
// after STRIPE_WEBHOOK_SECRET verification, and lib/shipsite-relay.mjs passes
// one after its own relay verification; worker.mjs wires both to this function.
//
// The checkout session (and, for subscriptions, subscription_data and
// payment_intent_data) carries metadata: shipsite_project_id, shipsite_tier_id
// and this site's opaque order_id. Fulfillment is deduped two ways — by Stripe
// event id in webhook_events (the same table the Waffo webhook uses) and by the
// orders flip itself, which only ever moves a pending order once. An unrelated
// notification is acknowledged with no side effect; {received:true}-equivalent
// (true) is returned only after the DB writes commit, and false (or a throw)
// leaves the order ungranted so the caller reports fulfillment unconfirmed.
import { grantPaid, markRefunded } from "./waffo.mjs";

const nowSec = () => Math.floor(Date.now() / 1000); // waffo's grant math is in epoch seconds (DAY = 86400)

const sessionTypes = new Set(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);
const refundTypes = new Set(["charge.refunded", "refund.updated"]);

const centsToUsd = (cents) => Number(cents) / 100;

export async function fulfillStripeEvent(event, env) {
  if (!env?.DB || !event?.id || !event?.type) return false;
  const mode = event.livemode === false ? "test" : "live";
  const eventId = `${mode}:${String(event.id)}`;
  let seen;
  try {
    seen = await env.DB.prepare("INSERT INTO webhook_events (id, seen_at) VALUES (?1, ?2) ON CONFLICT (id) DO NOTHING")
      .bind(eventId, nowSec()).run();
  } catch (error) {
    console.error("stripe fulfill dedupe failed", event.id, error?.message ?? error);
    return false;
  }
  if (!seen?.meta?.changes) return true; // this exact event id was already processed
  try {
    if (sessionTypes.has(String(event.type))) return await fulfillCheckoutSession(event.data?.object ?? {}, env);
    if (refundTypes.has(String(event.type))) return await fulfillRefund(event.data?.object ?? {}, env);
    return true; // acknowledged, no side effect
  } catch (error) {
    console.error("stripe fulfill failed", event.id, error?.message ?? error);
    return false;
  }
}

function projectOk(metadata, env) {
  const project = String(metadata?.shipsite_project_id ?? "");
  return !project || project === String(env.SHIPSITE_PROJECT_ID ?? "");
}

async function fulfillCheckoutSession(session, env) {
  // An unpaid session stays pending; nothing is granted on a promise.
  if (String(session.payment_status ?? "") !== "paid") return true;
  const metadata = session.metadata ?? {};
  if (!projectOk(metadata, env)) return true; // not this project's session: acknowledge, no side effect
  const orderId = String(metadata.order_id ?? "");
  if (!orderId) return false; // without our order reference nothing can be matched; let the caller retry
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?1 AND project_id = ?2")
    .bind(orderId, String(env.SHIPSITE_PROJECT_ID ?? "")).first();
  if (!order) return false;
  if (order.status !== "pending") return true; // already granted or refunded: the flip is idempotent
  // The settled amount and currency must match the order the checkout created;
  // a mismatched order stays ungranted and is acknowledged so it is not retried.
  const amountUsd = centsToUsd(session.amount_total);
  const currency = String(session.currency ?? order.currency ?? "usd").toUpperCase();
  const amountOk = Number.isFinite(amountUsd) && Math.abs(amountUsd - Number(order.amount_usd)) < 0.011;
  if (!amountOk || currency !== String(order.currency ?? "USD").toUpperCase()) {
    console.error("stripe fulfill amount mismatch", orderId, session.amount_total, session.currency);
    return true;
  }
  const buyerEmail = String(session.customer_details?.email ?? session.customer_email ?? order.buyer_email ?? "").trim().toLowerCase();
  const granted = await grantPaid(env, {
    orderId,
    providerOrderId: String(session.id),
    buyerEmail,
    tier: String(order.tier),
    mode: String(order.mode),
    storeId: String(order.store_id),
    now: nowSec(),
  });
  if (!granted) return false;
  return true;
}

async function fulfillRefund(object, env) {
  const metadata = object.metadata ?? {};
  if (!projectOk(metadata, env)) return true;
  const orderId = String(metadata.order_id ?? "");
  const providerOrderId = String(object.payment_intent ?? object.id ?? "");
  const order = orderId
    ? await env.DB.prepare("SELECT * FROM orders WHERE id = ?1 AND project_id = ?2").bind(orderId, String(env.SHIPSITE_PROJECT_ID ?? "")).first()
    : await env.DB.prepare("SELECT * FROM orders WHERE provider_order_id = ?1 AND project_id = ?2").bind(providerOrderId, String(env.SHIPSITE_PROJECT_ID ?? "")).first();
  if (!order) return true; // not this site's order: acknowledged, no side effect
  if (order.status !== "paid") return true;
  await markRefunded(env, { mode: String(order.mode), storeId: String(order.store_id) }, {
    providerOrderId: String(order.provider_order_id ?? providerOrderId),
    orderId: String(order.id),
    buyerEmail: order.buyer_email ? String(order.buyer_email) : "",
    tier: String(order.tier),
  });
  return true;
}
