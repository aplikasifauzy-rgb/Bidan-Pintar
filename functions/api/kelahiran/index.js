import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { buildJadwalImunisasiForAnak, generateJadwalKF, todayISO } from "../../_lib/clinical.js";
import { resolveTenantDesaId } from "../../_lib/db.js";

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa", "kader_posyandu", "warga"]);
  if (err) return err;

  const url = new URL(request.url);
  if (data.session.role === "warga") {
    const res = await env.DB.prepare(`
      SELECT * FROM laporan_kelahiran_warga
      WHERE ibu_id = ?
      ORDER BY created_at DESC LIMIT 20
    `).bind(Number(data.session.ibu_id)).all();
    return jsonResponse({ data: res.results || [] });
  }

  const desaId = resolveTenantDesaId(data.session, url.searchParams.get("desa_id"));
  const posyanduId = data.session.role === "kader_posyandu"
    ? Number(data.session.posyandu_id || 0)
    : Number(url.searchParams.get("posyandu_id") || 0);
  const status = (url.searchParams.get("status") || "").trim();

  const where = [];
  const params = [];
  if (desaId) { where.push("lkw.desa_id = ?"); params.push(desaId); }
  if (posyanduId) { where.push("lkw.posyandu_id = ?"); params.push(posyanduId); }
  if (status) { where.push("lkw.status = ?"); params.push(status); }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const res = await env.DB.prepare(`
    SELECT lkw.*, i.nama_lengkap AS nama_ibu, i.kode_qr, i.nik AS nik_ibu, i.dusun,
           d.nama_desa, p.nama_posyandu
    FROM laporan_kelahiran_warga lkw
    JOIN ibu i ON i.id = lkw.ibu_id
    JOIN desa d ON d.id = lkw.desa_id
    LEFT JOIN posyandu p ON p.id = lkw.posyandu_id
    ${whereSql}
    ORDER BY CASE lkw.status WHEN 'menunggu_konfirmasi' THEN 1 ELSE 2 END, lkw.created_at DESC
    LIMIT 100
  `).bind(...params).all();

  return jsonResponse({ data: res.results || [] });
}

export async function onRequestPost({ request, data, env }) {
  const err = requireRoles(data.session, ["warga", "kader_posyandu"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const isWarga = data.session.role === "warga";
  const ibuId = isWarga ? Number(data.session.ibu_id) : Number(body?.ibu_id);
  const tglPersalinan = String(body?.tgl_persalinan || "").trim();
  if (!ibuId) return jsonResponse({ error: "ID Ibu wajib diisi." }, 400);
  if (!tglPersalinan || !/^\d{4}-\d{2}-\d{2}$/.test(tglPersalinan)) {
    return jsonResponse({ error: "Tanggal persalinan / lahir wajib diisi (YYYY-MM-DD)." }, 400);
  }

  const ibu = await env.DB.prepare("SELECT id, desa_id, posyandu_id, nama_lengkap FROM ibu WHERE id = ?").bind(ibuId).first();
  if (!ibu) return jsonResponse({ error: "Profil ibu tidak ditemukan." }, 404);
  if (!isWarga && Number(ibu.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Akses ditolak untuk ibu di luar desa Anda." }, 403);
  }

  const pending = await env.DB.prepare(
    "SELECT id FROM laporan_kelahiran_warga WHERE ibu_id = ? AND status = 'menunggu_konfirmasi' LIMIT 1"
  ).bind(ibuId).first();
  if (pending) {
    return jsonResponse({ error: "Laporan kelahiran Anda sudah dikirim dan sedang menunggu konfirmasi Bidan Desa." }, 409);
  }

  const kehamilanAktif = await env.DB.prepare(
    "SELECT id FROM kehamilan WHERE ibu_id = ? AND status_aktif = 1 ORDER BY id DESC LIMIT 1"
  ).bind(ibuId).first();

  const namaAnak = String(body?.nama_anak || "").trim() || `Bayi Ibu ${ibu.nama_lengkap}`;
  const jk = body?.jenis_kelamin === "P" ? "P" : "L";
  const nikAnak = body?.nik_anak ? String(body.nik_anak).replace(/\D/g, "") : null;

  const res = await env.DB.prepare(`
    INSERT INTO laporan_kelahiran_warga (
      ibu_id, kehamilan_id, desa_id, posyandu_id, tgl_persalinan, jam_persalinan,
      cara_persalinan, penolong, tempat_persalinan, keadaan_ibu, komplikasi,
      umur_kehamilan_lahir_mg, tempat_shk, nama_anak, jenis_kelamin, nik_anak,
      bb_lahir_kg, pb_lahir_cm, lk_lahir_cm, imd, hb0_diberikan, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'menunggu_konfirmasi')
  `).bind(
    ibuId,
    kehamilanAktif?.id || null,
    ibu.desa_id,
    ibu.posyandu_id || null,
    tglPersalinan,
    body?.jam_persalinan || null,
    body?.cara_persalinan || "Normal",
    body?.penolong || "Bidan",
    body?.tempat_persalinan || "PMB / Puskesmas",
    body?.keadaan_ibu || "Sehat",
    body?.komplikasi || null,
    body?.umur_kehamilan_lahir_mg ? Number(body.umur_kehamilan_lahir_mg) : null,
    body?.tempat_shk || null,
    namaAnak,
    jk,
    nikAnak || null,
    body?.bb_lahir_kg ? Number(body.bb_lahir_kg) : null,
    body?.pb_lahir_cm ? Number(body.pb_lahir_cm) : null,
    body?.lk_lahir_cm ? Number(body.lk_lahir_cm) : null,
    body?.imd ? 1 : 0,
    body?.hb0_diberikan ? 1 : 0
  ).run();

  return jsonResponse({
    ok: true,
    id: res.meta.last_row_id,
    message: "Data kelahiran berhasil dikirim! Menunggu konfirmasi Bidan Desa untuk mengaktifkan Nifas (KF1–KF4) & profil bayi.",
  }, 201);
}

export async function onRequestPut({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_desa"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  const action = String(body?.action || "").trim();
  if (!id || !["konfirmasi", "tolak"].includes(action)) {
    return jsonResponse({ error: "ID dan aksi (konfirmasi/tolak) wajib valid." }, 400);
  }

  const lap = await env.DB.prepare("SELECT * FROM laporan_kelahiran_warga WHERE id = ?").bind(id).first();
  if (!lap) return jsonResponse({ error: "Laporan kelahiran tidak ditemukan." }, 404);
  if (data.session.role === "bidan_desa" && Number(lap.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Akses ditolak untuk desa lain." }, 403);
  }
  if (lap.status !== "menunggu_konfirmasi") {
    return jsonResponse({ error: "Laporan kelahiran ini sudah diproses sebelumnya." }, 409);
  }

  if (action === "tolak") {
    await env.DB.prepare(`
      UPDATE laporan_kelahiran_warga
      SET status = 'ditolak', catatan_bidan = ?, dikonfirmasi_oleh = ?, dikonfirmasi_at = datetime('now')
      WHERE id = ?
    `).bind(body?.catatan_bidan || "Ditolak oleh Bidan Desa", data.session.id, id).run();
    return jsonResponse({ ok: true, message: "Laporan kelahiran warga ditolak." });
  }

  const ibu = await env.DB.prepare("SELECT id, desa_id, posyandu_id, nama_lengkap FROM ibu WHERE id = ?").bind(lap.ibu_id).first();
  if (!ibu) return jsonResponse({ error: "Data ibu tidak ditemukan." }, 404);

  const tglPersalinan = body?.tgl_persalinan || lap.tgl_persalinan || todayISO();
  const namaAnak = String(body?.nama_anak || lap.nama_anak || "").trim() || `Bayi Ibu ${ibu.nama_lengkap}`;
  const jk = (body?.jenis_kelamin || lap.jenis_kelamin) === "P" ? "P" : "L";

  let kehamilanId = lap.kehamilan_id;
  if (!kehamilanId) {
    const activeK = await env.DB.prepare("SELECT id FROM kehamilan WHERE ibu_id = ? AND status_aktif = 1 ORDER BY id DESC LIMIT 1").bind(ibu.id).first();
    kehamilanId = activeK?.id || null;
  }
  if (!kehamilanId) {
    const hphtEst = new Date(`${tglPersalinan}T00:00:00Z`);
    hphtEst.setUTCDate(hphtEst.getUTCDate() - 278);
    const resK = await env.DB.prepare(
      "INSERT INTO kehamilan (ibu_id, desa_id, kehamilan_ke, hpht, hpl, status_aktif) VALUES (?, ?, 1, ?, ?, 0)"
    ).bind(ibu.id, ibu.desa_id, hphtEst.toISOString().slice(0, 10), tglPersalinan).run();
    kehamilanId = resK.meta.last_row_id;
  }

  const resPers = await env.DB.prepare(`
    INSERT INTO persalinan (
      kehamilan_id, ibu_id, desa_id, tgl_persalinan, jam_persalinan, cara_persalinan,
      penolong, tempat_persalinan, keadaan_ibu, komplikasi, umur_kehamilan_lahir_mg, tempat_shk, petugas_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    kehamilanId, ibu.id, ibu.desa_id, tglPersalinan,
    lap.jam_persalinan || null, body?.cara_persalinan || lap.cara_persalinan || "Normal",
    lap.penolong || "Bidan", lap.tempat_persalinan || "PMB / Puskesmas",
    lap.keadaan_ibu || "Sehat", lap.komplikasi || null,
    lap.umur_kehamilan_lahir_mg || null, lap.tempat_shk || null, data.session.id
  ).run();
  const persalinanId = resPers.meta.last_row_id;

  const resAnak = await env.DB.prepare(`
    INSERT INTO anak (
      ibu_id, kehamilan_id, persalinan_id, desa_id, posyandu_id, nik_anak,
      nama_anak, jenis_kelamin, tgl_lahir, bb_lahir_kg, pb_lahir_cm, lk_lahir_cm, imd, status_aktif
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).bind(
    ibu.id, kehamilanId, persalinanId, ibu.desa_id, ibu.posyandu_id || null,
    lap.nik_anak || null, namaAnak, jk, tglPersalinan,
    lap.bb_lahir_kg ?? null, lap.pb_lahir_cm ?? null, lap.lk_lahir_cm ?? null, lap.imd ? 1 : 0
  ).run();
  const anakId = resAnak.meta.last_row_id;

  const batchStmts = [
    env.DB.prepare("UPDATE kehamilan SET status_aktif = 0, updated_at = datetime('now') WHERE ibu_id = ? AND status_aktif = 1").bind(ibu.id),
    env.DB.prepare("UPDATE ibu SET status_kia = 'nifas', updated_at = datetime('now') WHERE id = ?").bind(ibu.id),
    env.DB.prepare(`
      UPDATE laporan_kelahiran_warga
      SET status = 'dikonfirmasi', catatan_bidan = ?, dikonfirmasi_oleh = ?, dikonfirmasi_at = datetime('now')
      WHERE id = ?
    `).bind(body?.catatan_bidan || "Dikonfirmasi oleh Bidan Desa", data.session.id, id),
  ];

  for (const kf of generateJadwalKF(tglPersalinan)) {
    batchStmts.push(
      env.DB.prepare("INSERT INTO nifas (persalinan_id, ibu_id, desa_id, jenis_kf, tgl_jadwal, status_kunjungan) VALUES (?, ?, ?, ?, ?, 'terjadwal')")
        .bind(persalinanId, ibu.id, ibu.desa_id, kf.jenis_kf, kf.tgl_jadwal)
    );
  }

  const jadwalImun = await buildJadwalImunisasiForAnak(env.DB, ibu.desa_id, tglPersalinan);
  for (const im of jadwalImun) {
    const isHb0Done = im.jenis_vaksin.toUpperCase() === "HB0" && lap.hb0_diberikan;
    batchStmts.push(
      env.DB.prepare("INSERT INTO imunisasi (anak_id, desa_id, jenis_vaksin, fungsi, usia_bulan, tgl_jadwal, tgl_pemberian, status, petugas_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(anakId, ibu.desa_id, im.jenis_vaksin, im.fungsi, im.usia_bulan, im.tgl_jadwal, isHb0Done ? tglPersalinan : null, isHb0Done ? "sudah" : "belum", isHb0Done ? data.session.id : null)
    );
  }

  await env.DB.batch(batchStmts);

  return jsonResponse({
    ok: true,
    persalinan_id: persalinanId,
    anak_id: anakId,
    message: `Kelahiran dikonfirmasi! Ibu ${ibu.nama_lengkap} beralih ke Nifas (KF1–KF4) & profil bayi ${namaAnak} + ${jadwalImun.length} jadwal imunisasi aktif.`,
  });
}
