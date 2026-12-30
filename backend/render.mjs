// Metered cloud render: the paid lane on Replicate, the provider the pricing
// contract pins. One POST /api/render/cloud call = one billed cloud image:
// black-forest-labs/flux-kontext-pro restyles the room from the visitor's
// photo (Prefer: wait, then poll to a deadline); the Studio tiers chain
// nightmareai/real-esrgan at scale 1.5 on top, which is what carries the
// 1536px entitlement (1MP output × 1.5 ⇒ long edge ≥ 1536 for every aspect).
// Every success is counted in usage_counters before the response. Until the
// owner's REPLICATE_API_TOKEN is on the Worker the lane answers 503
// replicate_not_connected and the tool shows its not-connected state.
import { getSessionUser } from "./auth.mjs";
import { entitlementFor } from "./waffo.mjs";
import { recordTrialTask } from "./trial-task.mjs";

// Production measurement: one server-written trial_task per logical cloud job,
// settled at final task settlement from facts this handler verified itself
// (the entitlement reserved, the delivered image, the provider's ids). Never
// from a browser post (events.mjs refuses the name), never on preview, never
// for QA visits, samples or the owner's own account. Device-side renders have
// no server settlement and write nothing.
export const TRIAL_TASK_COVERED_FROM = "2026-12-30T00:00:00.000Z"; // start of continuous, complete accounting under this policy
const TRIAL_TASK_PROJECT = "prj_2b570730-be8";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isOwnUse = (env, request, email) =>
  request.headers.get("x-shipsite-qa-visit") !== null ||
  request.headers.get("x-shipsite-qa") !== null ||
  (typeof env.OWNER_ACCOUNT_EMAIL === "string" && env.OWNER_ACCOUNT_EMAIL.toLowerCase() === email) ||
  /@shipsite\.(ai|dev)$/i.test(email) || /preview-tester@|qa@|example\.com$/i.test(email);
const settled = () => new Date().toISOString();
// access is read from the entitlement this request reserved, never the page or price.
const accessOf = (ent) =>
  ent.packRemaining > 0 || (ent.monthlyAllowance > 0 && ent.available > ent.packRemaining)
    ? "paid" : "free";
// Consent and opt-out: the site asks no consent (requiresConsent false), so a
// visitor's own opt-out signal (Global Privacy Control, DNT, opt-out cookie)
// is what keeps a job out of the measurement.
const optedOut = (request) =>
  request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1" ||
  /(?:^|;\s*)analytics_opt_out=1/.test(request.headers.get("cookie") ?? "");
const trialTaskProps = (env, request, email, ent, job) => ({
  projectId: TRIAL_TASK_PROJECT,
  jobId: job.id,
  completedAt: settled(),
  outcome: job.outcome,
  access: job.access ?? accessOf(ent),
  costMicros: null, // Replicate reports no per-prediction charge: unknown, never a price estimate
  allowance: 0,     // the free tier's cloud limit per 30 days (Free is on-device only)
  hit: false,       // the free cloud limit is 0: no account reaches it on this lane
  coveredFrom: TRIAL_TASK_COVERED_FROM,
  production: env.SHIPSITE_ENVIRONMENT === "production",
  realVisitor: !isOwnUse(env, request, email),
  probe: request.headers.get("x-shipsite-qa-visit") !== null || request.headers.get("x-shipsite-qa") !== null,
  test: env.SHIPSITE_ENVIRONMENT !== "production",
  sample: false,
  analyticsAllowed: !optedOut(request),
});

// One row per logical job; no provider id means no job to account for.
const settle = async (env, request, email, ent, jobId, outcome) =>
  jobId ? recordTrialTask(env.DB, trialTaskProps(env, request, email, ent, { id: jobId, outcome })).catch(() => false) : false;

const nowSec = () => Math.floor(Date.now() / 1000);
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const EDIT_MODEL = "black-forest-labs/flux-kontext-pro";
const UPSCALE_MODEL = "nightmareai/real-esrgan";
const EDIT_DEADLINE_MS = 150_000;
const UPSCALE_DEADLINE_MS = 90_000;

const STYLE_PROMPTS = {
  "warm-modern": "a warm modern interior: oak floors, cream bouclé seating, brass accents, soft daylight",
  minimalist: "a quiet minimalist interior: plaster walls, one low sofa, clear surfaces, natural light",
  scandinavian: "a Scandinavian interior: pale wood, white walls, wool textiles, one green plant",
  japandi: "a Japandi interior: low oak furniture, rice-paper tones, wabi-sabi ceramics",
  industrial: "an industrial loft: blackened steel, exposed brick, concrete floor, pendant lights",
  bohemian: "a bohemian interior: layered rugs, rattan, woven textiles, terracotta pots",
  coastal: "a coastal interior: white panelling, linen slipcovers, sea-glass blues, rattan",
  classic: "a classic interior: panelled walls, crown moulding, deep colours, brass and velvet",
};
const normalizeStyle = (s) => {
  const key = String(s ?? "").trim().toLowerCase().replace(/\s+/g, "-");
  if (STYLE_PROMPTS[key]) return key;
  const aliases = { modern: "warm-modern", "warm modern": "warm-modern" };
  return aliases[key] ?? null;
};

const promptFor = (style) =>
  `Redesign the room in this photo as ${STYLE_PROMPTS[style]}. Keep the room's geometry, camera angle and window positions; replace furniture, materials, colours and decor with the new style. Photorealistic interior photograph, natural light, no people, no text.`;

// One prediction: POST with Prefer: wait, then poll to the deadline.
async function runPrediction(env, model, input, deadlineMs) {
  const started = Date.now();
  let res;
  try {
    res = await fetch(`https://api.replicate.com/v1/models/${model}/predictions`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.REPLICATE_API_TOKEN}`, "content-type": "application/json", prefer: "wait=55" },
      body: JSON.stringify({ input }),
      signal: AbortSignal.timeout(65_000),
    });
  } catch (e) {
    console.error("render/network", model, String(e?.message ?? e).slice(0, 200));
    throw Object.assign(new Error("replicate unreachable"), { code: "provider_unreachable" });
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    console.error("render/replicate", model, res.status, detail);
    throw Object.assign(new Error(`replicate ${res.status}`), { code: res.status === 429 ? "provider_rate_limited" : "provider_error" });
  }
  let pred = await res.json().catch(() => null);
  if (!pred?.id) throw Object.assign(new Error("replicate no prediction id"), { code: "provider_error" });
  while (pred.status !== "succeeded" && pred.status !== "failed" && pred.status !== "canceled" && Date.now() - started < deadlineMs) {
    await new Promise((r) => setTimeout(r, 1500));
    let poll;
    try {
      poll = await fetch(`https://api.replicate.com/v1/predictions/${pred.id}`, {
        headers: { authorization: `Bearer ${env.REPLICATE_API_TOKEN}` },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      continue; // transient poll failure: keep polling to the deadline
    }
    if (!poll.ok) throw Object.assign(new Error(`replicate poll ${poll.status}`), { code: "provider_error" });
    pred = await poll.json().catch(() => pred);
  }
  if (pred.status === "succeeded" && pred.output) {
    // The logical job is the provider's first prediction of this render.
    const url = Array.isArray(pred.output) ? pred.output[0] : pred.output;
    return { url: String(url), jobId: "render:" + pred.id };
  }
  {
    console.error("render/replicate", model, pred.status, String(pred.error ?? "").slice(0, 200));
    const err = Object.assign(new Error(String(pred.error ?? pred.status)), { code: "render_failed" });
    if (/flag|nsfw|censor|safety/i.test(String(pred.error ?? ""))) err.code = "content_flagged";
    else if (pred.status !== "succeeded") err.code = "render_timeout";
    err.predictionId = pred.id; // the logical job's id, for the settlement row
    throw err;
  }
  return Array.isArray(pred.output) ? pred.output[pred.output.length - 1] : pred.output;
}

// True pixel size from the file's own bytes: PNG IHDR, else the JPEG SOF marker.
function imageDims(b) {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { width: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, height: ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0 };
  }
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) { i += 2; continue; }
    i += 2 + len;
  }
  return { width: 0, height: 0 };
}

function toBase64(b) {
  let out = "";
  for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(out);
}

async function fetchOutputDataUri(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw Object.assign(new Error(`output fetch ${res.status}`), { code: "render_failed" });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const dims = imageDims(bytes);
  return { uri: `data:${isPng ? "image/png" : "image/jpeg"};base64,${toBase64(bytes)}`, width: dims.width, height: dims.height };
}

export async function handleCloudRender(request, env) {
  const user = await getSessionUser(env, request);
  if (!user?.email) return json({ error: "auth_required" }, 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const style = normalizeStyle(body?.style);
  const image = String(body?.photo ?? body?.image ?? "");
  if (!style || !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    return json({ error: "invalid_request" }, 400);
  }
  if (image.length > 11_000_000) return json({ error: "file_too_large" }, 413); // ~8 MB decoded
  if (!env.DB) return json({ error: "store_unavailable" }, 503);
  const email = user.email.toLowerCase();

  // The allowance is decided before anything is spent: plan images per month
  // plus unused pack credits. Free is 0, so a free account stops here without
  // a provider call.
  const ent = await entitlementFor(env, email);
  if (ent.available <= 0) return json({ error: "quota_exhausted", tier: ent.tier }, 403);
  const studio = ent.tier === "studio" || ent.tier === "studio-annual";
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM cloud_renders WHERE account_id = ?1 AND created_at > ?2").bind(email, nowSec() - 3600).first();
  if ((recent?.n ?? 0) >= (studio ? 60 : 30)) return json({ error: "rate_limited" }, 429);

  if (!env.REPLICATE_API_TOKEN) return json({ error: "replicate_not_connected" }, 503);

  let outputUrl;
  let jobId = null;
  try {
    ({ url: outputUrl, jobId } = await runPrediction(env, EDIT_MODEL, {
      prompt: promptFor(style),
      image_input: image,
      aspect_ratio: "match_input_image",
      output_format: "jpg",
      safety_tolerance: 2,
    }, EDIT_DEADLINE_MS));
    if (studio) {
      // The Studio tiers sell 1536px renders: upscale the edit chain's output.
      outputUrl = await runPrediction(env, UPSCALE_MODEL, { image: outputUrl, scale: 1.5, face_enhance: false }, UPSCALE_DEADLINE_MS);
    }
  } catch (e) {
    const code = String(e?.code ?? "render_failed");
    // Settlement of a failed job: error, access = the entitlement reserved
    // before the attempt. No provider id (never reached the provider) means
    // no logical job to account: nothing is written rather than a guess.
    jobId ??= e?.predictionId ? "render:" + e.predictionId : null;
    await settle(env, request, email, ent, jobId, "error");
    return json({ error: code }, code === "content_flagged" ? 422 : 502);
  }

  let out;
  try {
    out = await fetchOutputDataUri(outputUrl);
  } catch (e) {
    console.error("render/output", String(e?.message ?? e).slice(0, 200));
    // The provider succeeded but nothing usable was delivered: an error.
    await settle(env, request, email, ent, jobId, "error");
    return json({ error: "render_failed" }, 502);
  }

  const now = nowSec();
  const usesPack = ent.monthlyAllowance - ent.used <= 0; // monthly images spent → a pack credit goes
  const stmts = [
    env.DB.prepare("INSERT INTO cloud_renders (account_id, created_at, image_url, style, resolution) VALUES (?1, ?2, ?3, ?4, ?5)").bind(
      email, now, outputUrl, style, `${out.width}x${out.height}`,
    ),
    env.DB.prepare(
      "INSERT INTO usage_counters (account_id, period, cloud_images, updated_at) VALUES (?1, ?2, 1, ?3) ON CONFLICT(account_id, period) DO UPDATE SET cloud_images = cloud_images + 1, updated_at = excluded.updated_at",
    ).bind(email, ent.period, now),
  ];
  if (usesPack) {
    stmts.push(env.DB.prepare("UPDATE plans SET images_remaining = MAX(0, images_remaining - 1), updated_at = ?3 WHERE buyer_email = ?1 AND tier = 'pack'").bind(email, now, now));
  }
  await env.DB.batch(stmts);
  // Settlement of a usable delivery: ok, access = the entitlement consumed.
  await settle(env, request, email, ent, jobId, "ok");
  const remaining = ent.available - 1;
  return json({
    image: out.uri,
    image_url: outputUrl,
    style,
    resolution: `${out.width}x${out.height}`,
    credits_remaining: remaining,
    remaining,
    tier: ent.tier,
  });
}
