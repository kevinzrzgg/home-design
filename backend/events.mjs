// ShipSite events: one helper every report goes through. The browser route
// writes task_start, task_complete, export, cta_click and page_view as each
// happens; purchase and the checkout_* / refund / paid_task names are
// server-only, written by the Worker's own code (checkout webhook, render
// grants) through this same helper when each happens, never from a request
// body. Server-written events may pass their own id and occurred_at.

const NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const SERVER_ONLY = new Set([
  "checkout_started", "checkout_completed", "purchase",
  "refund", "paid_task", "checkout_expired", "payment_failed",
  "checkout_signin_required",
  "trial_task",
]);
const MAX_EVENTS_PER_POST = 20;

const eventId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return "evt_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
};

// props stay a small JSON object of short first-party values.
function propsJson(raw) {
  if (raw === null || raw === undefined) return "{}";
  if (typeof raw !== "object" || Array.isArray(raw)) return "{}";
  const clean = {};
  let size = 2;
  for (const [key, value] of Object.entries(raw)) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,39}$/.test(key)) continue;
    let kept;
    if (typeof value === "string") kept = value.slice(0, 200);
    else if (typeof value === "number" && Number.isFinite(value)) kept = value;
    else if (typeof value === "boolean") kept = value;
    else continue;
    const piece = JSON.stringify(kept);
    if (size + key.length + piece.length > 1024) break;
    clean[key] = kept;
    size += key.length + piece.length + 2;
  }
  return JSON.stringify(clean);
}

function parseEvent(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = typeof raw.name === "string" ? raw.name : "";
  const path = typeof raw.path === "string" && raw.path.startsWith("/") ? raw.path.slice(0, 300) : "/";
  const sid = typeof raw.sid === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.sid) ? raw.sid : "";
  if (!NAME_RE.test(name)) return null;
  return { name, path, props: propsJson(raw.props), sid };
}

// One insert for every accepted event; never a deletion or a side effect.
export async function recordEvent(db, event) {
  if (!db) return { status: 503, error: "store_unavailable" };
  const row = {
    ...event,
    id: typeof event.id === "string" ? event.id : eventId(),
    occurred_at: typeof event.occurred_at === "string" ? event.occurred_at : new Date().toISOString(),
  };
  try {
    await db.prepare(
      "INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(row.id, row.name, row.path, row.props, row.occurred_at, row.sid).run();
    return { status: 200, ok: true };
  } catch (e) {
    console.error("recordEvent insert failed:", e?.message ?? e);
    return { status: 503, error: "store_unavailable" };
  }
}

// One server-written event with object props: how the Worker's own code reports
// checkout_started, payment_failed, checkout_expired and friends, through the
// same insert as every other event. Never throws; a failed store answers
// { status: 503 } with no ok, so callers can retry without breaking the flow.
export function recordServerEvent(db, name, props = {}, { id, path = "/api/pay" } = {}) {
  return recordEvent(db, { name, path, props: propsJson(props), sid: "server", ...(id ? { id } : {}) });
}

// Burst guard per visitor: the QA visit header when present, else the event
// session, else the caller IP. In-memory is enough to stop a runaway page.
const seen = new Map();
function visitorLimited(request, sid) {
  const key = request.headers.get("x-shipsite-qa-visit")
    || sid
    || request.headers.get("cf-connecting-ip")
    || "";
  const now = Date.now();
  const window = 60_000;
  const stamps = (seen.get(key) ?? []).filter((t) => now - t < window);
  if (stamps.length >= 60) {
    seen.set(key, stamps);
    return true;
  }
  stamps.push(now);
  seen.set(key, stamps);
  if (seen.size > 5000) for (const [k, v] of seen) if (!v.some((t) => now - t < window)) seen.delete(k);
  return false;
}

export async function handleEvents(request, env) {
  const method = request.method;
  if (method !== "POST") return jsonError("method_not_allowed", 405, "POST");
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("bad_request", 400);
  }
  const list = Array.isArray(body) ? body
    : Array.isArray(body?.events) ? body.events
    : [body];
  if (!list.length || list.length > MAX_EVENTS_PER_POST) return jsonError("bad_request", 400);
  const parsed = [];
  for (const raw of list) {
    const event = parseEvent(raw);
    // Server-only names never come from a visitor: refuse the whole post.
    if (event && SERVER_ONLY.has(event.name)) return jsonError("invalid_name", 400);
    if (event) parsed.push(event);
  }
  if (!parsed.length) return jsonError("invalid_name", 400);
  if (visitorLimited(request, parsed[0].sid)) return jsonError("rate_limited", 429);
  let stored = 0;
  for (const event of parsed) {
    const result = await recordEvent(env.DB, event);
    if (result.status !== 200) return jsonError(result.error, result.status);
    stored += 1;
  }
  return new Response(JSON.stringify({ ok: true, stored }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function jsonError(error, status, allow) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (allow) headers.allow = allow;
  return new Response(JSON.stringify({ error }), { status, headers });
}
