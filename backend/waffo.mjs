// This site's signed Waffo API client, for the pay routes in pay.mjs.
// Same signature scheme the store setup used: RSA-SHA256 over
// "POST\n<path>\n<timestamp>\n<sha256(body)>", base64, in x-signature.
import { createHash, createPrivateKey, createSign } from "node:crypto";

const API = "https://api.waffo.ai";

function privateKey(pem) {
  pem = String(pem ?? "").replace(/\\n/g, "\n").trim();
  if (pem.includes("-----")) return createPrivateKey(pem);
  const der = Buffer.from(pem.replace(/\s+/g, ""), "base64");
  try { return createPrivateKey({ key: der, format: "der", type: "pkcs8" }); }
  catch { return createPrivateKey({ key: der, format: "der", type: "pkcs1" }); }
}

// The keys are per environment: preview charges the owner's Waffo test key,
// production the live one, picked by the environment the Worker runs in —
// never by which key it happens to find.
export function payKeys(env) {
  const test = env.SHIPSITE_ENVIRONMENT === "preview";
  const merchant = test ? env.SHIPSITE_SECRET_PAYMENT_TEST_MERCHANT_ID : env.SHIPSITE_SECRET_PAYMENT_MERCHANT_ID;
  const pem = test ? env.SHIPSITE_SECRET_PAYMENT_TEST_PRIVATE_KEY : env.SHIPSITE_SECRET_PAYMENT_PRIVATE_KEY;
  return { merchant: String(merchant ?? ""), pem: String(pem ?? ""), test };
}

export function keysBound(env) {
  const k = payKeys(env);
  return Boolean(k.merchant && k.pem);
}

export function mode(env) {
  return keysBound(env) ? (payKeys(env).test ? "test" : "live") : "setup";
}

function signerFor(env) {
  const k = payKeys(env);
  if (!k.merchant || !k.pem) return null;
  return { merchant: k.merchant, signer: privateKey(k.pem) };
}

export async function waffo(env, path, payload, idempotencyKey) {
  const who = signerFor(env);
  if (!who) throw new Error("waffo_not_configured");
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHash("sha256").update(body).digest("base64");
  const headers = { "content-type": "application/json", "x-merchant-id": who.merchant, "x-timestamp": timestamp };
  headers["x-signature"] = createSign("RSA-SHA256").update("POST\n" + path + "\n" + timestamp + "\n" + digest).sign(who.signer, "base64");
  if (idempotencyKey) headers["x-idempotency-key"] = idempotencyKey;
  const response = await fetch(API + path, { method: "POST", headers, body });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok || (Array.isArray(answer.errors) && answer.errors.length)) {
    throw new Error("Waffo " + response.status + " on " + path + ": " + JSON.stringify(answer.errors || answer.error || answer).slice(0, 500));
  }
  return answer.data ?? {};
}

export async function gql(env, query, variables = {}) {
  return waffo(env, "/v1/graphql", { query, variables });
}

export const storeId = (env) => String(env.WAFFO_STORE_ID ?? "");

// Tier -> Waffo product id, per environment from wrangler.toml. Production's
// live product ids go in when the live catalog is made at go-live; a missing
// id simply leaves that tier not ready (checkout refuses, page shows coming soon).
export function productForTier(env, tier) {
  const map = {
    pro: env.WAFFO_PRODUCT_PRO,
    "pro-annual": env.WAFFO_PRODUCT_PRO_ANNUAL,
    studio: env.WAFFO_PRODUCT_STUDIO,
    "studio-annual": env.WAFFO_PRODUCT_STUDIO_ANNUAL,
    "credits-20": env.WAFFO_PRODUCT_CREDITS_20,
  };
  const id = map[tier];
  return typeof id === "string" && id.startsWith("PROD_") ? id : "";
}

export function productsStatus(env) {
  const out = {};
  for (const tier of ["pro", "pro-annual", "studio", "studio-annual", "credits-20"]) {
    const id = productForTier(env, tier);
    if (id) out[tier] = id;
  }
  return out;
}
