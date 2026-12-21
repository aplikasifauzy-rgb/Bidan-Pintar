import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { generateJadwalImunisasi, generateJadwalKF, todayISO } from "../../_lib/clinical.js";
import { resolveTenantDesaId } from "../../_lib/db.js";

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa"]);
  if (err) return err;

  const url = new URL(request.url);
  const desaId = resolveTenantDesaId(data.session, url.searchParams.get("desa_id"));
  const where = [];
  const params = [];
  if (desaId) { where.push("p.desa_id = ?"); params.push(desaId); }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const res = await env.DB.prepare(`
    SELECT p.*, i.nama_lengkap, i.kode_qr, i.dusun, i.tipe_kontak, i.no_wa, i.nama_pemilik_wa,
           d.nama_desa,
           (SELECT COUNT(*) FROM nifas n WHERE n.persalinan_id = p.id AND n.status_kunjungan = 'selesai') AS kf_selesai
    FROM persalinan p
    JOIN ibu i ON i.id = p.ibu_id
    JOIN desa d ON d.id = p.desa_id
    ${whereSql}
    ORDER BY p.tgl_persalinan DESC
    LIMIT 100
  `).bind(...params).all();

  return jsonResponse({ data: res.results || [] });
}

export async function onRequestPost({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_desa"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const kehamilanId = Number(body?.kehamilan_id);
  if (!kehamilanId || !body?.nama_anak) {
    return jsonResponse({ error: "kehamilan_id dan nama bayi wajib diisi." }, 400);
  }

  const kehamilan = await env.DB.prepare(`
    SELECT k.*, i.posyandu_id
    FROM kehamilan k
    JOIN ibu i ON i.id = k.ibu_id
    WHERE k.id = ? AND k.status_aktif = 1
  `).bind(kehamilanId).first();
  if (!kehamilan) return jsonResponse({ error: "Data kehamilan aktif tidak ditemukan." }, 404);

  if (data.session.role === "bidan_desa" && Number(kehamilan.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Pasien berada di luar desa Anda." }, 403);
  }

  const tglPersalinan = body.tgl_persalinan || todayISO();

  // 1. Simpan persalinan
  const resPers = await env.DB.prepare(`
    INSERT INTO persalinan (kehamilan_id, ibu_id, desa_id, tgl_persalinan, jam_persalinan, cara_persalinan, penolong, tempat_persalinan, keadaan_ibu, komplikasi, petugas_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    kehamilanId,
    kehamilan.ibu_id,
    kehamilan.desa_id,
    tglPersalinan,
    body.jam_persalinan || null,
    body.cara_persalinan || "Normal",
    body.penolong || "Bidan",
    body.tempat_persalinan || "PMB / Puskesmas",
    body.keadaan_ibu || "Sehat",
    body.komplikasi || null,
    data.session.id
  ).run();
  const persalinanId = resPers.meta.last_row_id;

  // 2. Buat profil anak otomatis
  const resAnak = await env.DB.prepare(`
    INSERT INTO anak (
      ibu_id, kehamilan_id, persalinan_id, desa_id, posyandu_id,
      nama_anak, jenis_kelamin, tgl_lahir, bb_lahir_kg, pb_lahir_cm, lk_lahir_cm, imd, status_aktif
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).bind(
    kehamilan.ibu_id,
    kehamilanId,
    persalinanId,
    kehamilan.desa_id,
    kehamilan.posyandu_id || null,
    body.nama_anak.trim(),
    body.jenis_kelamin === "P" ? "P" : "L",
    tglPersalinan,
    body.bb_lahir_kg ? Number(body.bb_lahir_kg) : null,
    body.pb_lahir_cm ? Number(body.pb_lahir_cm) : null,
    body.lk_lahir_cm ? Number(body.lk_lahir_cm) : null,
    body.imd ? 1 : 0
  ).run();
  const anakId = resAnak.meta.last_row_id;

  // 3. Batch update status ibu -> nifas, tutup kehamilan, buat jadwal KF1-KF4 & jadwal imunisasi dasar
  const batchStmts = [
    env.DB.prepare("UPDATE kehamilan SET status_aktif = 0, updated_at = datetime('now') WHERE id = ?").bind(kehamilanId),
    env.DB.prepare("UPDATE ibu SET status_kia = 'nifas', updated_at = datetime('now') WHERE id = ?").bind(kehamilan.ibu_id),
  ];

  for (const kf of generateJadwalKF(tglPersalinan)) {
    batchStmts.push(
      env.DB.prepare(`
        INSERT INTO nifas (persalinan_id, ibu_id, desa_id, jenis_kf, tgl_jadwal, status_kunjungan)
        VALUES (?, ?, ?, ?, ?, 'terjadwal')
      `).bind(persalinanId, kehamilan.ibu_id, kehamilan.desa_id, kf.jenis_kf, kf.tgl_jadwal)
    );
  }

  for (const im of generateJadwalImunisasi(tglPersalinan)) {
    const isHb0Done = im.jenis_vaksin === "HB0" && body.hb0_diberikan;
    batchStmts.push(
      env.DB.prepare(`
        INSERT INTO imunisasi (anak_id, desa_id, jenis_vaksin, tgl_jadwal, tgl_pemberian, status, petugas_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        anakId,
        kehamilan.desa_id,
        im.jenis_vaksin,
        im.tgl_jadwal,
        isHb0Done ? tglPersalinan : null,
        isHb0Done ? "sudah" : "belum",
        isHb0Done ? data.session.id : null
      )
    );
  }

  await env.DB.batch(batchStmts);

  return jsonResponse({
    ok: true,
    persalinan_id: persalinanId,
    anak_id: anakId,
    message: `Persalinan tercatat! Status ibu otomatis beralih ke Nifas (KF1-KF4 terjadwal) & profil bayi ${body.nama_anak} beserta jadwal imunisasi telah dibuat.`,
  }, 201);
}
