import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { calcUsiaBulan, todayISO } from "../../_lib/clinical.js";

export async function onRequestPut({ params, request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_desa"]);
  if (err) return err;

  const anakId = Number(params.id);
  const body = await request.json().catch(() => null);
  if (!anakId || !body) return jsonResponse({ error: "Data tidak valid." }, 400);

  const anak = await env.DB.prepare("SELECT * FROM anak WHERE id = ?").bind(anakId).first();
  if (!anak) return jsonResponse({ error: "Data anak tidak ditemukan." }, 404);
  if (data.session.role === "bidan_desa" && Number(anak.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Akses ditolak untuk desa lain." }, 403);
  }

  if (body.action === "catat_meninggal") {
    await env.DB.prepare(`
      UPDATE anak
      SET status_meninggal = 1,
          tgl_meninggal = ?,
          alasan_meninggal = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).bind(body.tgl_meninggal || todayISO(), body.alasan_meninggal || "Tercatat meninggal", anakId).run();
    return jsonResponse({ ok: true, message: "Status kematian anak telah dicatat dan tetap disimpan sebagai data." });
  }

  return jsonResponse({ error: "Aksi tidak dikenali." }, 400);
}

export async function onRequestDelete({ params, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_desa"]);
  if (err) return err;

  const anakId = Number(params.id);
  const anak = await env.DB.prepare("SELECT * FROM anak WHERE id = ?").bind(anakId).first();
  if (!anak) return jsonResponse({ error: "Data anak tidak ditemukan." }, 404);
  if (data.session.role === "bidan_desa" && Number(anak.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Akses ditolak untuk desa lain." }, 403);
  }

  const usiaBulan = calcUsiaBulan(anak.tgl_lahir);
  if (usiaBulan < 60 && data.session.role !== "super_admin") {
    return jsonResponse({ error: `Usia anak baru ${usiaBulan} bulan. Penghapusan reguler hanya untuk anak usia >= 5 tahun (60 bulan).` }, 400);
  }

  await env.DB.batch([
    env.DB.prepare("DELETE FROM penimbangan WHERE anak_id = ?").bind(anakId),
    env.DB.prepare("DELETE FROM imunisasi WHERE anak_id = ?").bind(anakId),
    env.DB.prepare("DELETE FROM anak WHERE id = ?").bind(anakId),
  ]);

  return jsonResponse({ ok: true, message: `Data anak ${anak.nama_anak} (usia ${usiaBulan} bln) berhasil dihapus.` });
}
