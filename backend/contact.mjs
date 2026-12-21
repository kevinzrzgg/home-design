// Contact messages: kept in the D1 table the owner's Studio inbox reads.
// Row shape per the inbox contract (owner-accounts.md): id "msg_" + 16
// lowercase hex, path the page it was sent from, payload a JSON object with
// name, email, message and any other field the form has, created_at an ISO
// time. Rows in another shape never reach the inbox.

const randomHex = (bytes) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function rateLimited(env, ip) {
  if (!env.DB || !ip || ip === "unknown") return false;
  try {
    const cutoff = new Date(Date.now() - 3600_000).toISOString();
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE json_extract(payload, '$.ip') = ? AND created_at > ?"
    ).bind(ip, cutoff).first();
    return (row?.n ?? 0) >= 5;
  } catch { return false; }
}

export async function storeContact(db, { email, message, name, path, ip }) {
  const payload = JSON.stringify(ip && ip !== "unknown" ? { name, email, message, ip } : { name, email, message });
  await db.prepare(
    "INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?, ?, ?, ?)"
  ).bind("msg_" + randomHex(8), path, payload, new Date().toISOString()).run();
}
