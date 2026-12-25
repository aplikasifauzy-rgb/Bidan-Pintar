import { jsonResponse, requireRoles } from "../../_lib/auth.js";

function normalizeUrl(raw) {
  const s = String(raw || "").trim();
  if (!/^https?:\/\//i.test(s)) return null;
  return s;
}

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "kader_posyandu"]);
  if (err) return err;

  const url = new URL(request.url);
  const kategori = (url.searchParams.get("kategori") || "siklus_hidup").trim();

  if (data.session.role === "super_admin") {
    const res = await env.DB.prepare(
      "SELECT * FROM app_links WHERE kategori = ? ORDER BY urutan ASC, id ASC"
    ).bind(kategori).all();
    return jsonResponse({ data: res.results || [] });
  }

  const res = await env.DB.prepare(
    "SELECT id, kategori, judul, deskripsi, url, urutan, updated_at FROM app_links WHERE kategori = ? AND aktif = 1 ORDER BY urutan ASC, id ASC"
  ).bind(kategori).all();
  return jsonResponse({ data: res.results || [] });
}

export async function onRequestPost({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const judul = String(body?.judul || "").trim();
  const deskripsi = String(body?.deskripsi || "").trim() || null;
  const linkUrl = normalizeUrl(body?.url);
  const kategori = String(body?.kategori || "siklus_hidup").trim();
  const urutan = Number(body?.urutan || 1) || 1;
  const aktif = body?.aktif === false || body?.aktif === 0 ? 0 : 1;

  if (!judul || !linkUrl) {
    return jsonResponse({ error: "Judul dan URL valid (diawali http:// atau https://) wajib diisi." }, 400);
  }

  const res = await env.DB.prepare(`
    INSERT INTO app_links (kategori, judul, deskripsi, url, urutan, aktif, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(kategori, judul, deskripsi, linkUrl, urutan, aktif, data.session.id).run();

  return jsonResponse({
    ok: true,
    id: res.meta.last_row_id,
    message: `Link "${judul}" berhasil ditambahkan.`,
  }, 201);
}

export async function onRequestPut({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  if (!id) return jsonResponse({ error: "ID link wajib diisi." }, 400);

  const existing = await env.DB.prepare("SELECT * FROM app_links WHERE id = ?").bind(id).first();
  if (!existing) return jsonResponse({ error: "Link tidak ditemukan." }, 404);

  const judul = body.judul !== undefined ? String(body.judul).trim() : existing.judul;
  const deskripsi = body.deskripsi !== undefined ? (String(body.deskripsi).trim() || null) : existing.deskripsi;
  const linkUrl = body.url !== undefined ? normalizeUrl(body.url) : existing.url;
  const urutan = body.urutan !== undefined ? (Number(body.urutan) || 1) : existing.urutan;
  const aktif = body.aktif !== undefined ? (body.aktif ? 1 : 0) : existing.aktif;

  if (!judul || !linkUrl) {
    return jsonResponse({ error: "Judul dan URL valid (diawali http:// atau https://) wajib diisi." }, 400);
  }

  await env.DB.prepare(`
    UPDATE app_links
    SET judul = ?, deskripsi = ?, url = ?, urutan = ?, aktif = ?, updated_by = ?, updated_at = datetime('now')
    WHERE id = ?
  `).bind(judul, deskripsi, linkUrl, urutan, aktif, data.session.id, id).run();

  return jsonResponse({ ok: true, message: `Link "${judul}" berhasil diperbarui.` });
}

export async function onRequestDelete({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin"]);
  if (err) return err;

  const url = new URL(request.url);
  const id = Number(url.searchParams.get("id"));
  if (!id) return jsonResponse({ error: "Parameter id link wajib diisi." }, 400);

  const existing = await env.DB.prepare("SELECT id, judul FROM app_links WHERE id = ?").bind(id).first();
  if (!existing) return jsonResponse({ error: "Link tidak ditemukan." }, 404);

  await env.DB.prepare("DELETE FROM app_links WHERE id = ?").bind(id).run();
  return jsonResponse({ ok: true, message: `Link "${existing.judul}" berhasil dihapus.` });
}
