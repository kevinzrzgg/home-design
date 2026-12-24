// Offline checkout rejection harness (sales live in test mode on the preview;
// with an empty environment — no keys, no DB — everything must reject safely).
// Reads the owner's approved pricing contract from .shipsite/plan/offline-checkout.json
// (owner-local, git-ignored). With no network at all, it proves the Worker
// never starts a hosted checkout from an unbound environment and never grants
// an entitlement from a return URL, a success parameter or an unverified webhook.
// With no contract file (or an empty plan list) only the rejection tests run.
// Run: node scripts/offline-checkout.test.mjs
import { readFileSync } from "node:fs";

const networkCalls = [];
globalThis.fetch = async (...args) => {
  networkCalls.push(String(args[0]));
  throw new Error("offline harness: a provider request was attempted");
};

const { handleApi } = await import("../backend/api.mjs");

const env = {}; // no keys, no DB, no project: sales stay closed
const req = (path, init = {}) => new Request(`https://site.test${path}`, init);
const redirectTarget = (res) => res.headers.get("location") ?? "";

let passed = 0, failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) passed++; else { failed++; console.error(`FAIL ${name} ${detail}`); }
};

// 1. Rejections: no plan, unknown plan, wrong period — never a provider URL, never a grant.
{
  const res = await handleApi(req("/api/pay/checkout?plan=pro"), env, {});
  check("GET checkout (valid plan, sales paused) does not reach a provider",
    res.status === 302 && redirectTarget(res).startsWith("https://site.test/pricing"),
    `${res.status} ${redirectTarget(res)}`);
  check("GET checkout carries no entitlement", !redirectTarget(res).includes("granted"), redirectTarget(res));
}
{
  const res = await handleApi(req("/api/pay/checkout?plan=no-such-plan"), env, {});
  const target = redirectTarget(res);
  check("GET checkout (unknown plan) is rejected", res.status === 302 && target.startsWith("https://site.test/pricing") && !target.includes("plan=no-such-plan"), `${res.status} ${target}`);
}
{
  const res = await handleApi(req("/api/pay/checkout?plan=pro&interval=year"), env, {});
  check("GET checkout (wrong period) does not start checkout", res.status === 302 && !redirectTarget(res).includes("checkout.stripe") && !redirectTarget(res).includes("waffo"), redirectTarget(res));
}
{
  const res = await handleApi(req("/api/pay/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "month" }), headers: { "content-type": "application/json" } }), env, {});
  const body = await res.json().catch(() => ({}));
  // No keys bound: the request must be rejected outright — never a provider URL, never a network call.
  check("POST checkout without bound keys is rejected (no provider)", res.status >= 400 && res.status < 500 && !body.provider_url, `${res.status} ${JSON.stringify(body)}`);
}
{
  const res = await handleApi(req("/api/pay/return?order=x&status=success"), env, {});
  // A success URL alone proves nothing: the return must bounce back ungranted, with no grant cookie.
  const loc = redirectTarget(res);
  const grantCookie = (res.headers.get("set-cookie") ?? "").toLowerCase();
  check("return URL never grants", res.status === 302 && loc.startsWith("https://site.test/checkout") && loc.includes("checkout=unavailable") && !grantCookie.includes("grant"), `${res.status} ${loc} ${grantCookie}`);
}
{
  const res = await handleApi(req("/api/pay/webhook", { method: "POST", body: JSON.stringify({ type: "checkout_completed" }), headers: { "content-type": "application/json" } }), env, {});
  check("unverified webhook is rejected", res.status === 400, `${res.status}`);
}

// 2. Plan visibility: a cookie-free visitor sees the public plans and limits only —
//    no credential material, no entitlements, and the free tier carries no checkout.
{
  const res = await handleApi(req("/api/pay/plan"), env, {});
  const body = await res.json();
  const text = JSON.stringify(body);
  const plans = Array.isArray(body.tiers) ? body.tiers : Array.isArray(body.plans) ? body.plans : [];
  const byId = Object.fromEntries(plans.map((p) => [p.id, p]));
  check("cookie-free /api/pay/plan shows the contract plans with public limits only",
    res.status === 200
    && byId.free?.checkout === false
    && Number(byId.pro?.price_usd) === 7 && Number(byId["pro-annual"]?.price_usd) === 70
    && Number(byId.studio?.price_usd) === 29 && Number(byId["studio-annual"]?.price_usd) === 290
    && Number(byId.pack?.price_usd) === 3.99
    && Object.values(byId).some((p) => p.cloud_images_per_month !== undefined || p.pack_images !== undefined)
    && !text.includes("sk_") && !text.includes("Bearer"),
    text.slice(0, 400));
}

// 3. Contract mapping (only with the owner's contract present).
const CONTRACT = "../.shipsite/plan/offline-checkout.json";
let contract = null;
try { contract = JSON.parse(readFileSync(new URL(CONTRACT, import.meta.url), "utf8")); } catch { /* owner-local file: rejection tests only */ }
if (contract?.plans?.length) {
  // The pricing page's structured data is what it states it sells; the contract
  // must map onto it exactly — same plan ids, same amounts, same periods.
  const pricing = JSON.parse(readFileSync(new URL("../content/pricing.json", import.meta.url), "utf8"));
  const products = (pricing.schema?.["@graph"] ?? []).filter((n) => n["@type"] === "Product");
  for (const plan of contract.plans) {
    const product = products.find((n) => String(n["@id"]).endsWith(`#${plan.planId}`));
    const amount = plan.amountUsd.toFixed(2);
    const price = product?.offers?.price;
    const priceOk = price !== undefined && price !== "" && Number(price).toFixed(2) === amount;
    const name = String(product?.name ?? "").toLowerCase();
    const periodOk = plan.interval === "year" ? name.includes("year")
      : plan.interval === "month" ? !name.includes("year")
      : plan.interval === "none";
    check(`contract plan ${plan.planId} ${amount}/${plan.interval || "one-off"} matches the pricing page's structured offer`,
      Boolean(product) && priceOk && periodOk,
      `id=${product ? plan.planId : "missing"} price=${price} name=${name}`);
  }
  const unknown = products.find((n) => !contract.plans.some((p) => String(n["@id"]).endsWith(`#${p.planId}`)));
  check("the pricing page sells no plan the contract does not list", !unknown, String(unknown?.["@id"] ?? ""));
  check("no hosted checkout request was attempted anywhere", networkCalls.length === 0, networkCalls.join(", "));
}

console.log(`offline-checkout harness: ${passed} passed, ${failed} failed${networkCalls.length ? `, ${networkCalls.length} network calls` : ", 0 network calls (offline)"}`);
process.exit(failed ? 1 : 0);
