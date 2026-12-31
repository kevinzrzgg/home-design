// Google sign-in with the site's own client (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).
// Scope openid email profile; state and nonce are signed with the client secret; the
// id_token's audience, issuer, expiry and nonce are checked. Accounts and sessions
// live in this site's D1. When the client is not on the Worker, the routes answer
// google_auth_not_configured and the site stays free-first: no sign-in control.

const SESSION_COOKIE = "shipsite_session";
const STATE_COOKIE = "shipsite_oauth";
const SESSION_DAYS = 30;
const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

const redirect = (location, headers = {}) => {
  const out = new Headers({ Location: location, "cache-control": "no-store" });
  for (const [name, value] of Object.entries(headers)) for (const item of Array.isArray(value) ? value : [value]) out.append(name, item);
  return new Response(null, { status: 302, headers: out });
};

function bytesToB64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlToBytes(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.replace(/-/g, "+").replace(/_/g, "/").length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const b64urlDecodeJson = (text) => { try { return JSON.parse(new TextDecoder().decode(b64urlToBytes(text))); } catch { return null; } };

function randomToken(length = 32) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytesToB64url(bytes);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// HMAC over Web Crypto: verification is done by crypto.subtle.verify, so the
// signature comparison never leaks through an early return.
async function hmacSign(payload, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
}

async function hmacVerify(payload, signatureBytes, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, signatureBytes, new TextEncoder().encode(payload));
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) cookies[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return cookies;
}

// A returnTo is a same-origin path only: it must start with a single slash and
// never carry a scheme, authority or backslash (no //evil.com, no javascript:).
function safeReturn(raw) {
  const value = String(raw ?? "/");
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.length > 512) return "/";
  return value;
}

// The session cookie is HttpOnly; this readable hint cookie is what the header's
// account area uses to decide to ask /api/auth/me at all (AccountArea.tsx), so it
// must ride along with every session the site's own flow creates.
const HINT_COOKIE = "shipsite_session_hint";
const hintCookie = (maxAgeDays) => `${HINT_COOKIE}=1; Path=/; Max-Age=${maxAgeDays * 86400}; Secure; SameSite=Lax`;

const sessionCookie = (token) => `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;

export const signOutHeaders = () => ({
  "set-cookie": [
    `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
    `${HINT_COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=Lax`,
  ],
});

export function googleConfigured(env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

// Without any configured provider (no site Google client, no bound platform
// bridge) sign-in is unavailable on this site — never a dead link: a browser
// navigation is redirected back to where it started with auth_error, a fetch
// gets the 409 JSON.
export function signInUnavailable(request, returnTo = "/") {
  const wantsJson = request.headers.get("x-requested-with") === "fetch" || !(request.headers.get("accept") ?? "").includes("text/html");
  if (wantsJson) {
    return new Response(JSON.stringify({ error: "sign_in_unavailable" }), {
      status: 409,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  }
  const safe = safeReturn(returnTo);
  const joiner = safe.includes("?") ? "&" : "?";
  return redirect(`${safe}${joiner}auth_error=sign_in_unavailable`);
}

// GET /api/auth/google/start: sends the visitor to accounts.google.com with this
// site's own client and its own /api/auth/google/callback, nothing else.
export async function startGoogleAuth(request, env) {
  if (!googleConfigured(env)) return signInUnavailable(request, new URL(request.url).searchParams.get("returnTo"));
  const url = new URL(request.url);
  const nonce = randomToken(16);
  const payload = bytesToB64url(new TextEncoder().encode(JSON.stringify({ n: nonce, r: safeReturn(url.searchParams.get("returnTo")), t: Date.now() })));
  const state = `${payload}.${bytesToB64url(await hmacSign(payload, env.GOOGLE_CLIENT_SECRET))}`;
  const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorize.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", `${url.origin}/api/auth/google/callback`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", "openid email profile");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("nonce", nonce);
  authorize.searchParams.set("prompt", "select_account");
  return redirect(authorize.href, { "set-cookie": `${STATE_COOKIE}=${state}; Path=/api/auth/google; Max-Age=600; HttpOnly; Secure; SameSite=Lax` });
}

// GET /api/auth/google/callback: checks state against the cookie it was sent with,
// exchanges the code at Google's token endpoint, validates the id_token claims,
// then creates the account row and the D1 session and returns to where the
// visitor started.
export async function handleGoogleCallback(request, env) {
  if (!googleConfigured(env)) return signInUnavailable(request);
  const url = new URL(request.url);
  const oauthError = url.searchParams.get("error");
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const cookies = parseCookies(request.headers.get("Cookie"));

  // State: the query value must equal the cookie value and carry our signature,
  // fresh within the TTL; from it we take the nonce and the safe returnTo.
  let claims = null;
  const dot = String(state ?? "").lastIndexOf(".");
  if (dot > 0 && state === cookies[STATE_COOKIE]) {
    const payload = state.slice(0, dot), signature = state.slice(dot + 1);
    const inner = b64urlDecodeJson(payload);
    if (inner && inner.n && inner.r && typeof inner.t === "number" && Date.now() - inner.t <= STATE_TTL_MS &&
        await hmacVerify(payload, b64urlToBytes(signature), env.GOOGLE_CLIENT_SECRET)) claims = inner;
  }
  if (!claims) return json({ error: "invalid_state" }, 400);
  if (oauthError) return redirect(claims.r + (claims.r.includes("?") ? "&" : "?") + "auth_error=" + encodeURIComponent(oauthError));
  if (!code) return redirect(claims.r + (claims.r.includes("?") ? "&" : "?") + "auth_error=missing_code");

  let tokenBody;
  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${url.origin}/api/auth/google/callback`, grant_type: "authorization_code",
      }),
    });
    if (!tokenResponse.ok) return json({ error: "token_exchange_failed" }, 502);
    tokenBody = await tokenResponse.json();
  } catch { return json({ error: "token_exchange_failed" }, 502); }
  const idToken = typeof tokenBody?.id_token === "string" ? tokenBody.id_token : "";
  const parts = idToken.split(".");
  const idClaims = parts.length === 3 ? b64urlDecodeJson(parts[1]) : null;
  const validIssuer = ["accounts.google.com", "https://accounts.google.com"].includes(String(idClaims?.iss ?? ""));
  const audienceOk = Array.isArray(idClaims?.aud) ? idClaims.aud.includes(env.GOOGLE_CLIENT_ID) : idClaims?.aud === env.GOOGLE_CLIENT_ID;
  if (!idClaims || !validIssuer || !audienceOk || !(idClaims.exp > Date.now() / 1000) || idClaims.nonce !== claims.n || !idClaims.sub) {
    return json({ error: "invalid_id_token" }, 502);
  }

  if (!env.DB) return json({ error: "store_unavailable" }, 503);
  const sessionToken = await createSession(env.DB, idClaims);
  const clearState = `${STATE_COOKIE}=; Path=/api/auth/google; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
  return redirect(claims.r, { "set-cookie": [sessionCookie(sessionToken), hintCookie(SESSION_DAYS), clearState] });
}

async function createSession(db, idClaims) {
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const subject = String(idClaims.sub), email = String(idClaims.email ?? ""), name = String(idClaims.name ?? ""), picture = String(idClaims.picture ?? "");
  const existing = await db.prepare("SELECT id FROM auth_users WHERE provider = 'google' AND subject = ?").bind(subject).first();
  let userId;
  if (existing?.id) {
    userId = String(existing.id);
    await db.prepare("UPDATE auth_users SET email = ?, name = ?, picture = ?, last_seen_at = ? WHERE id = ?").bind(email, name, picture, now, userId).run();
  } else {
    userId = crypto.randomUUID();
    await db.prepare("INSERT INTO auth_users (id, provider, subject, email, name, picture, created_at, last_seen_at) VALUES (?, 'google', ?, ?, ?, ?, ?, ?)")
      .bind(userId, subject, email, name, picture, now, now).run();
  }
  const token = randomToken(32);
  await db.prepare("INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(token), userId, now, expiresAt).run();
  await db.prepare("DELETE FROM auth_sessions WHERE expires_at < ?").bind(now).run();
  return token;
}

// GET /api/auth/me: the session cookie names a D1 row; the visitor's account
// rides on it, never in the cookie itself.
export async function getSessionUser(env, request) {
  const token = parseCookies(request.headers.get("Cookie"))[SESSION_COOKIE];
  if (!token || !env.DB) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare(
    "SELECT u.id, u.email, u.name, u.picture, s.expires_at FROM auth_sessions s JOIN auth_users u ON u.id = s.user_id WHERE s.token_hash = ?"
  ).bind(hash).first();
  if (!row) {
    // The platform bridge's sessions (lib/shipsite-auth.mjs writes
    // shipsite_sessions with the same SHA-256 hex token_hash of this cookie).
    // Both tables keep their sessions valid; neither shadows the other.
    let bridge = null;
    try {
      bridge = await env.DB.prepare("SELECT user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash = ?").bind(hash).first();
    } catch { bridge = null; }
    if (!bridge) return null;
    if (String(bridge.expires_at) <= new Date().toISOString()) return null;
    const email = String(bridge.user_email ?? "");
    return { id: String(bridge.user_sub ?? email), email, name: "", picture: "" };
  }
  if (String(row.expires_at) <= new Date().toISOString()) {
    await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
    return null;
  }
  return { id: String(row.id), email: String(row.email ?? ""), name: String(row.name ?? ""), picture: String(row.picture ?? "") };
}

export async function endSession(env, request) {
  const token = parseCookies(request.headers.get("Cookie"))[SESSION_COOKIE];
  if (token && env.DB) {
    const hash = await sha256Hex(token);
    try { await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").bind(hash).run(); } catch { /* the cookie is cleared regardless */ }
    try { await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash = ?").bind(hash).run(); } catch { /* the bridge table may not exist yet */ }
  }
}
