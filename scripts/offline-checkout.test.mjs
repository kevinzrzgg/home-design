// Offline checkout harness (free-first launch, sales paused).
// Reads the owner's approved pricing contract from .shipsite/plan/offline-checkout.json
// (owner-local, git-ignored) and proves, with no network at all, that the Worker
// never starts a hosted checkout and never grants an entitlement from a return URL.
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
  const body = await res.json();
  check("POST checkout (missing price context) answers sales_paused", res.status === 503 && body.error === "sales_paused", `${res.status}`);
}
{
  const res = await handleApi(req("/api/pay/return?order=x&status=success"), env, {});
  const body = await res.json();
  check("return URL never grants", body.granted === false && body.status === "pending", JSON.stringify(body));
}
{
  const res = await handleApi(req("/api/pay/webhook", { method: "POST", body: JSON.stringify({ type: "checkout_completed" }), headers: { "content-type": "application/json" } }), env, {});
  check("unverified webhook is rejected", res.status === 400, `${res.status}`);
}

// 2. Plan visibility: a cookie-free visitor sees only the free plan and public limits.
{
  const res = await handleApi(req("/api/pay/plan"), env, {});
  const body = await res.json();
  check("cookie-free /api/pay/plan is the free plan with public limits only",
    res.status === 200 && body.plan === "free" && body.limits && body.tiers === undefined && body.account === undefined,
    JSON.stringify(body));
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
