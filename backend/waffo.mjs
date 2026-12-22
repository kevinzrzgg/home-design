// Waffo Pancake REST client for the site's Worker.
// Signing scheme and endpoint paths verified against @waffo/pancake-ts@0.30.0
// (dist/index.js HttpClient.post + resource methods; docs/webhook-guide.md).
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  createSign,
  verify as cryptoVerify,
} from "node:crypto";
import { WAFFO_TEST_PUBLIC_KEY, WAFFO_PROD_PUBLIC_KEY } from "./waffo-keys.mjs";

const BASE = "https://api.waffo.ai";

function privateKeyFromPem(pem) {
  const text = String(pem || "").replace(/\\n/g, "\n").trim();
  if (text.includes("-----")) return createPrivateKey(text);
  const der = Buffer.from(text.replace(/\s+/g, ""), "base64");
  try {
    return createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  } catch {
    return createPrivateKey({ key: der, format: "der", type: "pkcs1" });
  }
}

// The Worker picks its keys by the environment it runs in, never by which keys
// it finds, so the preview always charges with test keys and production with
// the live keys. mode reflects the key checkout charges with.
export function waffoKeysFor(env) {
  const production = env.SHIPSITE_ENVIRONMENT === "production";
  const merchant = production
    ? env.PAYMENT_MERCHANT_ID
    : env.PAYMENT_TEST_MERCHANT_ID || env.PAYMENT_MERCHANT_ID;
  const pem = production
    ? env.PAYMENT_PRIVATE_KEY
    : env.PAYMENT_TEST_PRIVATE_KEY || env.PAYMENT_PRIVATE_KEY;
  const keysBound = Boolean(merchant && pem);
  return { merchant, pem, keysBound, mode: production ? "live" : "test" };
}

export function makeWaffoClient(env) {
  const { merchant, pem, keysBound, mode } = waffoKeysFor(env);
  if (!keysBound) return { keysBound: false, mode, merchant: "", request: null };
  const signer = privateKeyFromPem(pem);
  async function request(path, payload, options = {}) {
    const body = JSON.stringify(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const digest = createHash("sha256").update(body).digest("base64");
    const headers = {
      "content-type": "application/json",
      "x-merchant-id": merchant,
      "x-timestamp": timestamp,
      "x-signature": createSign("RSA-SHA256")
        .update("POST\n" + path + "\n" + timestamp + "\n" + digest)
        .sign(signer, "base64"),
    };
    if (options.idempotencyKey) headers["x-idempotency-key"] = options.idempotencyKey;
    const response = await fetch(BASE + path, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(options.timeoutMs || 15000),
    });
    let answer;
    try {
      answer = await response.json();
    } catch {
      answer = {};
    }
    return {
      status: response.status,
      ok: response.ok && !(Array.isArray(answer.errors) && answer.errors.length),
      data: answer.data || {},
      errors: answer.errors || (answer.error ? [answer.error] : []),
    };
  }
  return { keysBound: true, mode, merchant, request };
}

// Signed GraphQL query (query-only API) — same POST signing as actions.
export async function waffoQuery(client, query, variables) {
  const r = await client.request("/v1/graphql", { query, variables: variables || {} });
  if (!r.ok) throw new Error("Waffo graphql failed: " + JSON.stringify(r.errors).slice(0, 300));
  return r.data;
}

// X-Waffo-Signature: t=<unix seconds>,v1=<base64 RSA-SHA256 over `${t}.${rawBody}`>
export function verifyWebhook(rawBody, header, { environment } = {}) {
  if (!header) return null;
  const parts = {};
  for (const piece of header.split(",")) {
    const at = piece.indexOf("=");
    if (at > 0) parts[piece.slice(0, at).trim()] = piece.slice(at + 1).trim();
  }
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return null;
  const ts = Number(t);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts * 1000) > 10 * 60 * 1000) return null;
  const pemList =
    environment === "test"
      ? [WAFFO_TEST_PUBLIC_KEY]
      : environment === "production"
        ? [WAFFO_PROD_PUBLIC_KEY]
        : [WAFFO_PROD_PUBLIC_KEY, WAFFO_TEST_PUBLIC_KEY];
  const input = Buffer.from(`${t}.${rawBody}`);
  const signature = Buffer.from(v1, "base64");
  for (const pem of pemList) {
    try {
      if (cryptoVerify("RSA-SHA256", input, createPublicKey(pem), signature)) {
        return JSON.parse(rawBody);
      }
    } catch {
      // try the next key
    }
  }
  return null;
}
