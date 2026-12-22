// Metered cloud render: the paid lane. Every image costs the owner's
// OPENAI_API_KEY on api.openai.com (gpt-image-1, 1024x1024), counted in
// usage_counters. Until the owner adds the key, the lane answers 503
// openai_not_connected and the tool shows its not-connected state.
import { getSessionUser } from "./auth.mjs";
import { entitlementFor } from "./waffo.mjs";

const nowSec = () => Math.floor(Date.now() / 1000);
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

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

export async function handleCloudRender(request, env) {
  const user = await getSessionUser(env, request);
  if (!user?.email) return json({ error: "signin_required" }, 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const style = normalizeStyle(body?.style);
  const image = String(body?.image ?? "");
  if (!style || !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 12_000_000) {
    return json({ error: "invalid_request" }, 400);
  }
  if (!env.DB) return json({ error: "store_unavailable" }, 503);
  const email = user.email.toLowerCase();

  // The allowance is decided before anything is spent: plan images per month plus
  // unused pack credits. Free is 0, so a free account stops here without a call.
  const ent = await entitlementFor(env, email);
  if (ent.available <= 0) return json({ error: "allowance_exhausted", tier: ent.tier }, 402);
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM cloud_renders WHERE account_id = ?1 AND created_at > ?2").bind(email, nowSec() - 3600).first();
  if ((recent?.n ?? 0) >= 30) return json({ error: "rate_limited" }, 429);

  const key = env.OPENAI_API_KEY;
  if (!key) return json({ error: "openai_not_connected" }, 503);

  let answer;
  try {
    answer = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "gpt-image-1", prompt: promptFor(style), size: "1024x1024", n: 1 }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (e) {
    console.error("render/network", String(e?.message ?? e).slice(0, 200));
    return json({ error: "provider_unreachable" }, 502);
  }
  if (!answer.ok) {
    const detail = await answer.text().catch(() => "");
    console.error("render/provider", answer.status, detail.slice(0, 300));
    return json({ error: answer.status === 429 ? "provider_rate_limited" : "provider_error" }, 502);
  }
  const data = await answer.json().catch(() => null);
  const b64 = data?.data?.[0]?.b64_json;
  if (!b64) return json({ error: "provider_error" }, 502);

  const now = nowSec();
  const usesPack = ent.monthlyAllowance - ent.used <= 0; // monthly images spent → a pack credit goes
  const stmts = [
    env.DB.prepare("INSERT INTO cloud_renders (account_id, created_at) VALUES (?1, ?2)").bind(email, now),
    env.DB.prepare(
      "INSERT INTO usage_counters (account_id, period, cloud_images, updated_at) VALUES (?1, ?2, 1, ?3) ON CONFLICT(account_id, period) DO UPDATE SET cloud_images = cloud_images + 1, updated_at = excluded.updated_at",
    ).bind(email, ent.period, now),
  ];
  if (usesPack) {
    stmts.push(env.DB.prepare("UPDATE plans SET images_remaining = MAX(0, images_remaining - 1), updated_at = ?3 WHERE buyer_email = ?1 AND tier = 'pack'").bind(email, now, now));
  }
  await env.DB.batch(stmts);
  return json({ image: `data:image/png;base64,${b64}`, style, remaining: ent.available - 1 });
}
