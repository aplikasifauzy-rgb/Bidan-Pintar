import { jsonResponse, requireRoles, hashPassword } from "../../_lib/auth.js";

export async function onRequestGet({ data, env }) {
  const err = requireRoles(data.session, ["super_admin"]);
  if (err) return err;

  const res = await env.DB.prepare(`
    SELECT u.id, u.username, u.no_hp, u.nama_lengkap, u.role, u.desa_id, d.nama_desa,
           u.posyandu_id, p.nama_posyandu, u.status_aktif, u.created_at
    FROM users u
    LEFT JOIN desa d ON d.id = u.desa_id
    LEFT JOIN posyandu p ON p.id = u.posyandu_id
    ORDER BY u.role ASC, u.nama_lengkap ASC
  `).all();

  return jsonResponse({ data: res.results || [] });
}

export async function onRequestPost({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const username = String(body?.username || "").trim().toLowerCase();
  const password = String(body?.password || "");
  const nama_lengkap = String(body?.nama_lengkap || "").trim();
  const role = body?.role;

  if (!username || !password || !nama_lengkap || !["super_admin", "bidan_koordinator", "bidan_desa", "kader_posyandu"].includes(role)) {
    return jsonResponse({ error: "Username, password, nama lengkap, dan peran valid wajib diisi." }, 400);
  }

  const dup = await env.DB.prepare("SELECT id FROM users WHERE LOWER(username) = ?").bind(username).first();
  if (dup) return jsonResponse({ error: "Username sudah digunakan." }, 409);

  const passwordHash = await hashPassword(password);
  const res = await env.DB.prepare(`
    INSERT INTO users (username, no_hp, nama_lengkap, password_hash, role, desa_id, posyandu_id, status_aktif)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `).bind(
    username,
    body.no_hp || null,
    nama_lengkap,
    passwordHash,
    role,
    body.desa_id ? Number(body.desa_id) : null,
    body.posyandu_id ? Number(body.posyandu_id) : null
  ).run();

  return jsonResponse({ ok: true, id: res.meta.last_row_id, message: "Akun petugas berhasil dibuat." }, 201);
}

export async function onRequestPut({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  if (!id) return jsonResponse({ error: "ID user wajib diisi." }, 400);

  if (body.password) {
    const newHash = await hashPassword(String(body.password));
    await env.DB.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(newHash, id).run();
  }

  await env.DB.prepare(`
    UPDATE users
    SET nama_lengkap = COALESCE(?, nama_lengkap),
        no_hp = COALESCE(?, no_hp),
        role = COALESCE(?, role),
        desa_id = ?,
        posyandu_id = ?,
        status_aktif = COALESCE(?, status_aktif),
        updated_at = datetime('now')
    WHERE id = ?
  `).bind(
    body.nama_lengkap ?? null,
    body.no_hp ?? null,
    body.role ?? null,
    body.desa_id ? Number(body.desa_id) : null,
    body.posyandu_id ? Number(body.posyandu_id) : null,
    body.status_aktif !== undefined ? (body.status_aktif ? 1 : 0) : null,
    id
  ).run();

  return jsonResponse({ ok: true, message: "Akun petugas berhasil diperbarui." });
}
