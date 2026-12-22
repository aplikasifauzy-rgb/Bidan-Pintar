import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { calcHPL, calcUsiaKehamilanMinggu, calcUsiaBulan, getKategoriK, parseKMonitor } from "../../_lib/clinical.js";

export async function onRequestGet({ params, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa", "kader_posyandu", "warga"]);
  if (err) return err;

  const ibuId = Number(params.id);
  if (!ibuId) return jsonResponse({ error: "ID ibu tidak valid." }, 400);

  if (data.session.role === "warga" && Number(data.session.ibu_id) !== ibuId) {
    return jsonResponse({ error: "Akses ditolak." }, 403);
  }

  const ibu = await env.DB.prepare(`
    SELECT i.*, d.nama_desa, d.nama_bidan_pj, d.no_wa_bidan,
           p.nama_posyandu, p.nama_kader_pj, p.no_wa_kader
    FROM ibu i
    JOIN desa d ON d.id = i.desa_id
    LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE i.id = ?
  `).bind(ibuId).first();

  if (!ibu) return jsonResponse({ error: "Data ibu tidak ditemukan." }, 404);

  if ((data.session.role === "bidan_desa" || data.session.role === "kader_posyandu") && Number(ibu.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Data ibu berada di luar wilayah desa Anda." }, 403);
  }

  const kehamilanRes = await env.DB.prepare(
    "SELECT * FROM kehamilan WHERE ibu_id = ? ORDER BY status_aktif DESC, id DESC"
  ).bind(ibuId).all();
  const kehamilan = (kehamilanRes.results || []).map((k) => {
    const uk = calcUsiaKehamilanMinggu(k.hpht);
    return { ...k, usia_kehamilan_minggu: uk, kategori_k: getKategoriK(uk), k_monitor: parseKMonitor(k.k_monitor_json) };
  });

  const ancRes = await env.DB.prepare(
    "SELECT * FROM anc WHERE ibu_id = ? ORDER BY tgl_periksa DESC, id DESC LIMIT 30"
  ).bind(ibuId).all();

  const persalinanRes = await env.DB.prepare(
    "SELECT * FROM persalinan WHERE ibu_id = ? ORDER BY tgl_persalinan DESC"
  ).bind(ibuId).all();

  const nifasRes = await env.DB.prepare(
    "SELECT * FROM nifas WHERE ibu_id = ? ORDER BY tgl_jadwal ASC"
  ).bind(ibuId).all();

  const anakRes = await env.DB.prepare(
    "SELECT * FROM anak WHERE ibu_id = ? AND status_aktif = 1 ORDER BY tgl_lahir DESC"
  ).bind(ibuId).all();
  const anak = (anakRes.results || []).map((a) => ({
    ...a,
    usia_bulan: calcUsiaBulan(a.tgl_lahir),
  }));

  const keluhanRes = await env.DB.prepare(
    "SELECT * FROM keluhan_warga WHERE ibu_id = ? ORDER BY created_at DESC LIMIT 20"
  ).bind(ibuId).all();

  return jsonResponse({
    ibu,
    kehamilan,
    anc: ancRes.results || [],
    persalinan: persalinanRes.results || [],
    nifas: nifasRes.results || [],
    anak,
    keluhan: keluhanRes.results || [],
  });
}

export async function onRequestPut({ params, request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_desa", "kader_posyandu"]);
  if (err) return err;

  const ibuId = Number(params.id);
  const body = await request.json().catch(() => null);
  if (!ibuId || !body) return jsonResponse({ error: "Data tidak valid." }, 400);

  const existing = await env.DB.prepare("SELECT * FROM ibu WHERE id = ?").bind(ibuId).first();
  if (!existing) return jsonResponse({ error: "Data ibu tidak ditemukan." }, 404);

  if ((data.session.role === "bidan_desa" || data.session.role === "kader_posyandu") && Number(existing.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Akses ditolak untuk desa lain." }, 403);
  }

  // Fitur khusus: Pindah Domisili Antar Desa tanpa kehilangan riwayat kehamilan & anak
  if (body.action === "pindah_desa") {
    if (data.session.role === "kader_posyandu") {
      return jsonResponse({ error: "Hanya Bidan atau Admin yang dapat memindahkan domisili antar desa." }, 403);
    }
    const desaTujuanId = Number(body.desa_tujuan_id);
    const posyanduTujuanId = body.posyandu_tujuan_id ? Number(body.posyandu_tujuan_id) : null;
    if (!desaTujuanId) return jsonResponse({ error: "Desa tujuan wajib dipilih." }, 400);

    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO riwayat_pindah_desa (ibu_id, desa_asal_id, desa_tujuan_id, posyandu_tujuan_id, alasan, dipindah_oleh)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(ibuId, existing.desa_id, desaTujuanId, posyanduTujuanId, body.alasan || "Pindah Domisili", data.session.id),
      env.DB.prepare("UPDATE ibu SET desa_id = ?, posyandu_id = ?, dusun = COALESCE(?, dusun), updated_at = datetime('now') WHERE id = ?")
        .bind(desaTujuanId, posyanduTujuanId, body.dusun || null, ibuId),
      env.DB.prepare("UPDATE kehamilan SET desa_id = ?, updated_at = datetime('now') WHERE ibu_id = ? AND status_aktif = 1")
        .bind(desaTujuanId, ibuId),
      env.DB.prepare("UPDATE anak SET desa_id = ?, posyandu_id = ?, updated_at = datetime('now') WHERE ibu_id = ? AND status_aktif = 1")
        .bind(desaTujuanId, posyanduTujuanId, ibuId),
      env.DB.prepare("UPDATE nifas SET desa_id = ? WHERE ibu_id = ? AND status_kunjungan = 'terjadwal'")
        .bind(desaTujuanId, ibuId),
      env.DB.prepare("UPDATE imunisasi SET desa_id = ? WHERE anak_id IN (SELECT id FROM anak WHERE ibu_id = ?) AND status = 'belum'")
        .bind(desaTujuanId, ibuId),
    ]);

    return jsonResponse({ ok: true, message: "Domisili ibu beserta seluruh riwayat kehamilan dan anak berhasil dipindahkan." });
  }

  // Catat Ibu Meninggal (biarkan sebagai data arsip kematian)
  if (body.action === "catat_meninggal") {
    await env.DB.batch([
      env.DB.prepare(`
        UPDATE ibu
        SET status_meninggal = 1,
            status_kia = 'meninggal',
            tgl_meninggal = ?,
            alasan_meninggal = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).bind(body.tgl_meninggal || new Date().toISOString().slice(0, 10), body.alasan_meninggal || "Tercatat meninggal", ibuId),
      env.DB.prepare("UPDATE kehamilan SET status_aktif = 0, updated_at = datetime('now') WHERE ibu_id = ? AND status_aktif = 1").bind(ibuId),
    ]);
    return jsonResponse({ ok: true, message: "Status kematian ibu telah dicatat dan disimpan sebagai data." });
  }

  // Reset Tanggal Lahir Ibu (Kader Posyandu di posyandunya, Bidan Desa, atau Super Admin)
  if (body.action === "reset_tgl_lahir") {
    if (data.session.role === "kader_posyandu" && Number(existing.posyandu_id) !== Number(data.session.posyandu_id)) {
      return jsonResponse({ error: "Kader hanya dapat mereset tanggal lahir ibu di Posyandunya sendiri." }, 403);
    }
    const newTgl = String(body.tgl_lahir || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newTgl)) {
      return jsonResponse({ error: "Format tanggal lahir tidak valid (YYYY-MM-DD)." }, 400);
    }
    await env.DB.prepare("UPDATE ibu SET tgl_lahir = ?, updated_at = datetime('now') WHERE id = ?").bind(newTgl, ibuId).run();
    return jsonResponse({ ok: true, message: `Tanggal lahir Ibu ${existing.nama_lengkap} berhasil diperbarui menjadi ${newTgl}.` });
  }

  // Fitur verifikasi warga mandiri (HANYA Bidan Desa atau Super Admin; Kader hanya preview)
  if (body.action === "verifikasi") {
    if (data.session.role === "kader_posyandu") {
      return jsonResponse({ error: "Persetujuan pengajuan ibu hamil hanya dapat dilakukan oleh Bidan Desa." }, 403);
    }
    const status = body.status_verifikasi === "ditolak" ? "ditolak" : "terverifikasi";
    await env.DB.prepare("UPDATE ibu SET status_verifikasi = ?, catatan_bidan = COALESCE(?, catatan_bidan), updated_at = datetime('now') WHERE id = ?")
      .bind(status, body.catatan_bidan || null, ibuId).run();
    return jsonResponse({ ok: true, message: `Status pengajuan ibu diperbarui menjadi ${status}.` });
  }

  // Update profil standar (termasuk melengkapi NIK dari Daftar Kilat)
  const nik = body.nik !== undefined ? (String(body.nik).replace(/\D/g, "") || null) : existing.nik;
  if (nik && nik !== existing.nik) {
    const dup = await env.DB.prepare("SELECT id FROM ibu WHERE nik = ? AND id != ? AND status_aktif = 1").bind(nik, ibuId).first();
    if (dup) return jsonResponse({ error: "NIK tersebut sudah dipakai warga lain." }, 409);
  }

  await env.DB.prepare(`
    UPDATE ibu
    SET nik = ?,
        nama_lengkap = COALESCE(?, nama_lengkap),
        tgl_lahir = COALESCE(?, tgl_lahir),
        nama_suami = COALESCE(?, nama_suami),
        posyandu_id = COALESCE(?, posyandu_id),
        dusun = COALESCE(?, dusun),
        rt = COALESCE(?, rt),
        rw = COALESCE(?, rw),
        gol_darah = COALESCE(?, gol_darah),
        tipe_kontak = COALESCE(?, tipe_kontak),
        no_wa = ?,
        nama_pemilik_wa = ?,
        catatan_bidan = COALESCE(?, catatan_bidan),
        updated_at = datetime('now')
    WHERE id = ?
  `).bind(
    nik,
    body.nama_lengkap ?? null,
    body.tgl_lahir ?? null,
    body.nama_suami ?? null,
    body.posyandu_id ? Number(body.posyandu_id) : null,
    body.dusun ?? null,
    body.rt ?? null,
    body.rw ?? null,
    body.gol_darah ?? null,
    body.tipe_kontak ?? null,
    body.no_wa !== undefined ? (body.no_wa || null) : existing.no_wa,
    body.nama_pemilik_wa !== undefined ? (body.nama_pemilik_wa || null) : existing.nama_pemilik_wa,
    body.catatan_bidan ?? null,
    ibuId
  ).run();

  if (body.hpht) {
    const activeK = await env.DB.prepare("SELECT id FROM kehamilan WHERE ibu_id = ? AND status_aktif = 1").bind(ibuId).first();
    const hpl = calcHPL(body.hpht);
    if (activeK) {
      await env.DB.prepare("UPDATE kehamilan SET hpht = ?, hpl = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(body.hpht, hpl, activeK.id).run();
    } else {
      await env.DB.prepare("INSERT INTO kehamilan (ibu_id, desa_id, kehamilan_ke, hpht, hpl, status_aktif) VALUES (?, ?, ?, ?, ?, 1)")
        .bind(ibuId, existing.desa_id, Number(body.kehamilan_ke || 1), body.hpht, hpl).run();
      await env.DB.prepare("UPDATE ibu SET status_kia = 'hamil' WHERE id = ?").bind(ibuId).run();
    }
  }

  return jsonResponse({ ok: true, message: "Profil ibu berhasil diperbarui." });
}


export async function onRequestDelete({ params, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_desa"]);
  if (err) return err;

  const ibuId = Number(params.id);
  if (!ibuId) return jsonResponse({ error: "ID ibu tidak valid." }, 400);

  const existing = await env.DB.prepare("SELECT id, nama_lengkap, desa_id FROM ibu WHERE id = ?").bind(ibuId).first();
  if (!existing) return jsonResponse({ error: "Data ibu tidak ditemukan." }, 404);

  if (data.session.role === "bidan_desa" && Number(existing.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Akses ditolak untuk desa lain." }, 403);
  }

  await env.DB.batch([
    env.DB.prepare("DELETE FROM keluhan_warga WHERE ibu_id = ?").bind(ibuId),
    env.DB.prepare("DELETE FROM imunisasi WHERE anak_id IN (SELECT id FROM anak WHERE ibu_id = ?)").bind(ibuId),
    env.DB.prepare("DELETE FROM penimbangan WHERE anak_id IN (SELECT id FROM anak WHERE ibu_id = ?)").bind(ibuId),
    env.DB.prepare("DELETE FROM anak WHERE ibu_id = ?").bind(ibuId),
    env.DB.prepare("DELETE FROM nifas WHERE ibu_id = ?").bind(ibuId),
    env.DB.prepare("DELETE FROM persalinan WHERE ibu_id = ?").bind(ibuId),
    env.DB.prepare("DELETE FROM anc WHERE ibu_id = ?").bind(ibuId),
    env.DB.prepare("DELETE FROM kehamilan WHERE ibu_id = ?").bind(ibuId),
    env.DB.prepare("DELETE FROM riwayat_pindah_desa WHERE ibu_id = ?").bind(ibuId),
    env.DB.prepare("DELETE FROM ibu WHERE id = ?").bind(ibuId),
  ]);

  return jsonResponse({
    ok: true,
    message: `Data Ibu ${existing.nama_lengkap} beserta seluruh riwayat terkait berhasil dihapus.`,
  });
}
