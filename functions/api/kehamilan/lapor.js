import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { calcHPL } from "../../_lib/clinical.js";
import { resolveTenantDesaId } from "../../_lib/db.js";

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa", "kader_posyandu", "warga"]);
  if (err) return err;

  const url = new URL(request.url);
  if (data.session.role === "warga") {
    const res = await env.DB.prepare(`
      SELECT * FROM laporan_kehamilan_baru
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
  if (desaId) { where.push("lkb.desa_id = ?"); params.push(desaId); }
  if (posyanduId) { where.push("lkb.posyandu_id = ?"); params.push(posyanduId); }
  if (status) { where.push("lkb.status = ?"); params.push(status); }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const res = await env.DB.prepare(`
    SELECT lkb.*, i.nama_lengkap AS nama_ibu, i.kode_qr, i.nik AS nik_ibu, i.dusun, i.tipe_kontak,
           d.nama_desa, p.nama_posyandu
    FROM laporan_kehamilan_baru lkb
    JOIN ibu i ON i.id = lkb.ibu_id
    JOIN desa d ON d.id = lkb.desa_id
    LEFT JOIN posyandu p ON p.id = lkb.posyandu_id
    ${whereSql}
    ORDER BY CASE lkb.status WHEN 'menunggu_konfirmasi' THEN 1 ELSE 2 END, lkb.created_at DESC
    LIMIT 100
  `).bind(...params).all();

  return jsonResponse({ data: res.results || [] });
}

export async function onRequestPost({ request, data, env }) {
  const err = requireRoles(data.session, ["warga", "kader_posyandu", "bidan_desa", "super_admin"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const isWarga = data.session.role === "warga";
  const isKader = data.session.role === "kader_posyandu";
  const isBidanOrAdmin = ["bidan_desa", "super_admin"].includes(data.session.role);

  const ibuId = isWarga ? Number(data.session.ibu_id) : Number(body?.ibu_id);
  const hpht = String(body?.hpht || "").trim();
  if (!ibuId) return jsonResponse({ error: "ID Ibu wajib diisi." }, 400);
  if (!hpht || !/^\d{4}-\d{2}-\d{2}$/.test(hpht)) {
    return jsonResponse({ error: "Tanggal HPHT wajib diisi (YYYY-MM-DD)." }, 400);
  }

  const ibu = await env.DB.prepare(
    "SELECT id, desa_id, posyandu_id, nama_lengkap, status_meninggal FROM ibu WHERE id = ? AND status_aktif = 1"
  ).bind(ibuId).first();
  if (!ibu) return jsonResponse({ error: "Profil ibu tidak ditemukan." }, 404);
  if (Number(ibu.status_meninggal) === 1) {
    return jsonResponse({ error: "Profil ibu tercatat meninggal." }, 400);
  }
  if ((isKader || data.session.role === "bidan_desa") && Number(ibu.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Akses ditolak untuk ibu di luar desa Anda." }, 403);
  }

  const activeK = await env.DB.prepare(
    "SELECT id FROM kehamilan WHERE ibu_id = ? AND status_aktif = 1 LIMIT 1"
  ).bind(ibuId).first();
  if (activeK) {
    return jsonResponse({ error: "Ibu ini masih memiliki kehamilan aktif. Selesaikan/catat persalinan terlebih dahulu." }, 409);
  }

  const pending = await env.DB.prepare(
    "SELECT id FROM laporan_kehamilan_baru WHERE ibu_id = ? AND status = 'menunggu_konfirmasi' LIMIT 1"
  ).bind(ibuId).first();
  if (pending) {
    return jsonResponse({ error: "Laporan kehamilan baru untuk ibu ini sudah dikirim dan sedang menunggu konfirmasi Bidan." }, 409);
  }

  const prevCountRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM kehamilan WHERE ibu_id = ?").bind(ibuId).first();
  const prevAnakRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM anak WHERE ibu_id = ? AND status_aktif = 1").bind(ibuId).first();

  const hpl = calcHPL(hpht);
  const gVal = body?.kehamilan_ke ? Math.max(1, Number(body.kehamilan_ke)) : Number(prevCountRow?.c || 0) + 1;
  const pVal = body?.paritas !== undefined && body.paritas !== "" ? Math.max(0, Number(body.paritas)) : Number(prevAnakRow?.c || 0);
  const aVal = body?.abortus !== undefined && body.abortus !== "" ? Math.max(0, Number(body.abortus)) : 0;
  const keluhanAwal = body?.keluhan_awal ? String(body.keluhan_awal).trim() : null;

  if (isBidanOrAdmin && body?.langsung_aktif !== false) {
    const resK = await env.DB.prepare(`
      INSERT INTO kehamilan (ibu_id, desa_id, kehamilan_ke, paritas, abortus, hpht, hpl, status_aktif)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `).bind(ibuId, ibu.desa_id, gVal, pVal, aVal, hpht, hpl).run();
    await env.DB.prepare("UPDATE ibu SET status_kia = 'hamil', updated_at = datetime('now') WHERE id = ?").bind(ibuId).run();
    return jsonResponse({
      ok: true,
      kehamilan_id: resK.meta.last_row_id,
      hpl,
      message: `Kehamilan baru (G${gVal}P${pVal}A${aVal}, HPL ${hpl}) untuk Ibu ${ibu.nama_lengkap} langsung aktif!`,
    }, 201);
  }

  const dilaporkanOleh = isKader ? "kader" : (isBidanOrAdmin ? "bidan" : "warga");
  const res = await env.DB.prepare(`
    INSERT INTO laporan_kehamilan_baru (
      ibu_id, desa_id, posyandu_id, hpht, hpl, kehamilan_ke, paritas, abortus,
      keluhan_awal, dilaporkan_oleh, pelapor_user_id, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'menunggu_konfirmasi')
  `).bind(
    ibuId,
    ibu.desa_id,
    ibu.posyandu_id || null,
    hpht,
    hpl,
    gVal,
    pVal,
    aVal,
    keluhanAwal,
    dilaporkanOleh,
    isWarga ? null : data.session.id
  ).run();

  return jsonResponse({
    ok: true,
    id: res.meta.last_row_id,
    hpl,
    message: isKader
      ? `Laporan kehamilan baru untuk Ibu ${ibu.nama_lengkap} (HPL ${hpl}) berhasil dikirim ke Bidan Desa untuk dikonfirmasi.`
      : `Laporan kehamilan baru berhasil dikirim (Estimasi HPL ${hpl})! Menunggu konfirmasi Bidan Desa.`,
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

  const lap = await env.DB.prepare("SELECT * FROM laporan_kehamilan_baru WHERE id = ?").bind(id).first();
  if (!lap) return jsonResponse({ error: "Laporan kehamilan baru tidak ditemukan." }, 404);
  if (data.session.role === "bidan_desa" && Number(lap.desa_id) !== Number(data.session.desa_id)) {
    return jsonResponse({ error: "Akses ditolak untuk desa lain." }, 403);
  }
  if (lap.status !== "menunggu_konfirmasi") {
    return jsonResponse({ error: "Laporan kehamilan ini sudah diproses sebelumnya." }, 409);
  }

  if (action === "tolak") {
    await env.DB.prepare(`
      UPDATE laporan_kehamilan_baru
      SET status = 'ditolak', catatan_bidan = ?, dikonfirmasi_oleh = ?, dikonfirmasi_at = datetime('now')
      WHERE id = ?
    `).bind(body?.catatan_bidan || "Ditolak oleh Bidan Desa", data.session.id, id).run();
    return jsonResponse({ ok: true, message: "Laporan kehamilan baru ditolak." });
  }

  const ibu = await env.DB.prepare("SELECT id, desa_id, nama_lengkap FROM ibu WHERE id = ?").bind(lap.ibu_id).first();
  if (!ibu) return jsonResponse({ error: "Data ibu tidak ditemukan." }, 404);

  const existingActive = await env.DB.prepare("SELECT id FROM kehamilan WHERE ibu_id = ? AND status_aktif = 1 LIMIT 1").bind(ibu.id).first();
  if (existingActive) {
    return jsonResponse({ error: "Ibu sudah memiliki kehamilan aktif." }, 409);
  }

  const hpht = body?.hpht || lap.hpht;
  const hpl = calcHPL(hpht);

  const resK = await env.DB.prepare(`
    INSERT INTO kehamilan (ibu_id, desa_id, kehamilan_ke, paritas, abortus, hpht, hpl, status_aktif)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `).bind(ibu.id, ibu.desa_id, lap.kehamilan_ke || 1, lap.paritas ?? 0, lap.abortus ?? 0, hpht, hpl).run();

  await env.DB.batch([
    env.DB.prepare("UPDATE ibu SET status_kia = 'hamil', updated_at = datetime('now') WHERE id = ?").bind(ibu.id),
    env.DB.prepare(`
      UPDATE laporan_kehamilan_baru
      SET status = 'dikonfirmasi', catatan_bidan = ?, dikonfirmasi_oleh = ?, dikonfirmasi_at = datetime('now')
      WHERE id = ?
    `).bind(body?.catatan_bidan || "Dikonfirmasi oleh Bidan Desa", data.session.id, id),
  ]);

  return jsonResponse({
    ok: true,
    kehamilan_id: resK.meta.last_row_id,
    message: `Kehamilan baru Ibu ${ibu.nama_lengkap} dikonfirmasi & aktif di Kohort Ibu Hamil (HPL ${hpl}).`,
  });
}
