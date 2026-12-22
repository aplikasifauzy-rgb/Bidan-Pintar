import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { calcUsiaKehamilanMinggu, detectRestiANC, todayISO } from "../../_lib/clinical.js";
import { resolveTenantDesaId } from "../../_lib/db.js";

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa", "kader_posyandu"]);
  if (err) return err;

  const url = new URL(request.url);
  const ibuId = url.searchParams.get("ibu_id");
  const desaId = resolveTenantDesaId(data.session, url.searchParams.get("desa_id"));

  let sql = `
    SELECT a.*, i.nama_lengkap, i.kode_qr, i.dusun
    FROM anc a
    JOIN ibu i ON i.id = a.ibu_id
    WHERE 1=1
  `;
  const params = [];
  if (ibuId) { sql += " AND a.ibu_id = ?"; params.push(Number(ibuId)); }
  if (desaId) { sql += " AND a.desa_id = ?"; params.push(desaId); }
  sql += " ORDER BY a.tgl_periksa DESC, a.id DESC LIMIT 100";

  const res = await env.DB.prepare(sql).bind(...params).all();
  return jsonResponse({ data: res.results || [] });
}

export async function onRequestPost({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_desa"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const kehamilanId = Number(body?.kehamilan_id);
  if (!kehamilanId) return jsonResponse({ error: "kehamilan_id wajib diisi." }, 400);

  const kehamilan = await env.DB.prepare("SELECT * FROM kehamilan WHERE id = ? AND status_aktif = 1")
    .bind(kehamilanId).first();
  if (!kehamilan) return jsonResponse({ error: "Data kehamilan aktif tidak ditemukan." }, 404);

  if (data.session.role === "bidan_desa" && Number(kehamilan.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Pasien berada di luar desa Anda." }, 403);
  }

  const tglPeriksa = body.tgl_periksa || todayISO();
  const ukMinggu = calcUsiaKehamilanMinggu(kehamilan.hpht, tglPeriksa);
  const risti = detectRestiANC({
    tensi_sistolik: body.tensi_sistolik,
    tensi_diastolik: body.tensi_diastolik,
    lila_cm: body.lila_cm,
    hb_gdl: body.hb_gdl,
    hpl: kehamilan.hpl,
    refDate: tglPeriksa,
  });

  const res = await env.DB.prepare(`
    INSERT INTO anc (
      kehamilan_id, ibu_id, desa_id, tgl_periksa, usia_kehamilan_minggu,
      tensi_sistolik, tensi_diastolik, bb_kg, lila_cm, tfu_cm, djj_bpm, hb_gdl,
      tablet_fe, keluhan_anc, tindakan, is_risti, alasan_risti, jadwal_kontrol_berikutnya, petugas_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    kehamilanId,
    kehamilan.ibu_id,
    kehamilan.desa_id,
    tglPeriksa,
    ukMinggu,
    body.tensi_sistolik ? Number(body.tensi_sistolik) : null,
    body.tensi_diastolik ? Number(body.tensi_diastolik) : null,
    body.bb_kg ? Number(body.bb_kg) : null,
    body.lila_cm ? Number(body.lila_cm) : null,
    body.tfu_cm ? Number(body.tfu_cm) : null,
    body.djj_bpm ? Number(body.djj_bpm) : null,
    body.hb_gdl ? Number(body.hb_gdl) : null,
    body.tablet_fe ? Number(body.tablet_fe) : 0,
    body.keluhan_anc || null,
    body.tindakan || null,
    risti.is_risti,
    risti.alasan_risti || null,
    body.jadwal_kontrol_berikutnya || null,
    data.session.id
  ).run();

  // Sinkronkan status Resti & jadwal kontrol pada tabel kehamilan
  await env.DB.prepare(`
    UPDATE kehamilan
    SET is_risti = ?,
        faktor_risti = CASE WHEN ? = 1 THEN ? ELSE faktor_risti END,
        jadwal_kontrol_berikutnya = COALESCE(?, jadwal_kontrol_berikutnya),
        updated_at = datetime('now')
    WHERE id = ?
  `).bind(risti.is_risti, risti.is_risti, risti.alasan_risti || null, body.jadwal_kontrol_berikutnya || null, kehamilanId).run();

  return jsonResponse({
    ok: true,
    id: res.meta.last_row_id,
    is_risti: risti.is_risti,
    alasan_risti: risti.alasan_risti,
    message: risti.is_risti
      ? `ANC tersimpan. PERINGATAN RISIKO TINGGI: ${risti.alasan_risti}`
      : "Pemeriksaan ANC berhasil disimpan (Kondisi Normal).",
  }, 201);
}
