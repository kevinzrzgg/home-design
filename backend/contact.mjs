// Contact messages: kept in the D1 table the owner's Studio inbox reads.
export async function rateLimited(env, ip) {
  if (!env.DB) return false;
  try {
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE ip = ? AND created_at > datetime('now','-1 hour')").bind(ip).first();
    return (row?.n ?? 0) >= 5;
  } catch { return false; }
}

export async function storeContact(db, { email, message, name, page, ip }) {
  await db.prepare(
    "INSERT INTO shipsite_contact_messages (id, email, name, message, page, ip, created_at, status) VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, datetime('now'), 'new')"
  ).bind(email, name, message, page, ip).run();
}
