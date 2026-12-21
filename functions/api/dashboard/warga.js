import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { calcUsiaBulan, calcUsiaKehamilanMinggu, todayISO } from "../../_lib/clinical.js";

export async function onRequestGet({ data, env }) {
  const err = requireRoles(data.session, ["warga"]);
  if (err) return err;

  const ibuId = Number(data.session.ibu_id);
  const today = todayISO();

  const ibu = await env.DB.prepare(`
    SELECT i.*, d.nama_desa, d.nama_bidan_pj, d.no_wa_bidan,
           p.nama_posyandu, p.jadwal_rutin, p.nama_kader_pj, p.no_wa_kader
    FROM ibu i
    JOIN desa d ON d.id = i.desa_id
    LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE i.id = ?
  `).bind(ibuId).first();

  if (!ibu) return jsonResponse({ error: "Profil warga tidak ditemukan." }, 404);

  const kehamilanAktif = await env.DB.prepare(
    "SELECT * FROM kehamilan WHERE ibu_id = ? AND status_aktif = 1 ORDER BY id DESC LIMIT 1"
  ).bind(ibuId).first();

  const ancTerakhir = await env.DB.prepare(
    "SELECT * FROM anc WHERE ibu_id = ? ORDER BY tgl_periksa DESC LIMIT 5"
  ).bind(ibuId).all();

  const nifas = await env.DB.prepare(
    "SELECT * FROM nifas WHERE ibu_id = ? ORDER BY tgl_jadwal ASC"
  ).bind(ibuId).all();

  const anakRes = await env.DB.prepare(
    "SELECT * FROM anak WHERE ibu_id = ? AND status_aktif = 1 ORDER BY tgl_lahir DESC"
  ).bind(ibuId).all();

  const anakList = [];
  for (const a of anakRes.results || []) {
    const im = await env.DB.prepare(
      "SELECT * FROM imunisasi WHERE anak_id = ? ORDER BY tgl_jadwal ASC"
    ).bind(a.id).all();
    const pb = await env.DB.prepare(
      "SELECT * FROM penimbangan WHERE anak_id = ? ORDER BY tgl_timbang DESC LIMIT 6"
    ).bind(a.id).all();
    anakList.push({
      ...a,
      usia_bulan: calcUsiaBulan(a.tgl_lahir, today),
      imunisasi: im.results || [],
      penimbangan: pb.results || [],
    });
  }

  const keluhan = await env.DB.prepare(
    "SELECT * FROM keluhan_warga WHERE ibu_id = ? ORDER BY created_at DESC LIMIT 10"
  ).bind(ibuId).all();

  return jsonResponse({
    today,
    ibu,
    kehamilan_aktif: kehamilanAktif
      ? { ...kehamilanAktif, usia_kehamilan_minggu: calcUsiaKehamilanMinggu(kehamilanAktif.hpht, today) }
      : null,
    anc: ancTerakhir.results || [],
    nifas: nifas.results || [],
    anak: anakList,
    keluhan: keluhan.results || [],
  });
}
