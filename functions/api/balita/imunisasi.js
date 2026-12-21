import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { todayISO } from "../../_lib/clinical.js";

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa", "kader_posyandu", "warga"]);
  if (err) return err;

  const url = new URL(request.url);
  const anakId = Number(url.searchParams.get("anak_id"));
  if (!anakId) return jsonResponse({ error: "anak_id wajib diisi." }, 400);

  const res = await env.DB.prepare(
    "SELECT * FROM imunisasi WHERE anak_id = ? ORDER BY tgl_jadwal ASC, id ASC"
  ).bind(anakId).all();

  return jsonResponse({ data: res.results || [] });
}

export async function onRequestPut({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_desa", "kader_posyandu"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  if (!id) return jsonResponse({ error: "ID imunisasi wajib diisi." }, 400);

  const status = body.status === "sudah" ? "sudah" : "belum";
  const tglPemberian = status === "sudah" ? (body.tgl_pemberian || todayISO()) : null;

  await env.DB.prepare(`
    UPDATE imunisasi
    SET status = ?, tgl_pemberian = ?, catatan = COALESCE(?, catatan), petugas_id = ?
    WHERE id = ?
  `).bind(status, tglPemberian, body.catatan || null, data.session.id, id).run();

  return jsonResponse({ ok: true, message: "Status imunisasi diperbarui." });
}
