import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { addDays, calcUsiaKehamilanMinggu, todayISO } from "../../_lib/clinical.js";
import { resolveTenantDesaId } from "../../_lib/db.js";

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa", "kader_posyandu"]);
  if (err) return err;

  const url = new URL(request.url);
  const desaId = resolveTenantDesaId(data.session, url.searchParams.get("desa_id"));
  const posyanduId = data.session.role === "kader_posyandu" ? Number(data.session.posyandu_id || 0) : 0;
  const today = todayISO();
  const plus7 = addDays(today, 7);
  const plus14 = addDays(today, 14);

  const filters = ["i.status_meninggal = 0"];
  const scopeParams = [];
  if (desaId) {
    filters.push("i.desa_id = ?");
    scopeParams.push(desaId);
  }
  if (posyanduId) {
    filters.push("i.posyandu_id = ?");
    scopeParams.push(posyanduId);
  }
  const scopeSql = `AND ${filters.join(" AND ")}`;

  const balitaFilters = [];
  const balitaParams = [];
  if (desaId) { balitaFilters.push("a.desa_id = ?"); balitaParams.push(desaId); }
  if (posyanduId) { balitaFilters.push("a.posyandu_id = ?"); balitaParams.push(posyanduId); }
  const balitaScopeSql = balitaFilters.length ? `AND ${balitaFilters.join(" AND ")}` : "";

  const kpiIbuHamil = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM kehamilan k JOIN ibu i ON i.id = k.ibu_id WHERE k.status_aktif = 1 AND i.status_aktif = 1 ${scopeSql}`
  ).bind(...scopeParams).first();

  const kpiRisti = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM kehamilan k JOIN ibu i ON i.id = k.ibu_id WHERE k.status_aktif = 1 AND i.status_aktif = 1 AND (k.is_risti = 1 OR k.hpl <= ?) ${scopeSql}`
  ).bind(plus14, ...scopeParams).first();

  const kpiVerif = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM ibu i WHERE i.status_aktif = 1 AND i.status_verifikasi = 'menunggu' ${scopeSql}`
  ).bind(...scopeParams).first();

  const kpiBalita = await env.DB.prepare(
    `SELECT COUNT(*) AS c, SUM(CASE WHEN a.status_meninggal = 1 THEN 1 ELSE 0 END) AS meninggal FROM anak a WHERE a.status_aktif = 1 ${balitaScopeSql}`
  ).bind(...balitaParams).first();

  const ristiRows = await env.DB.prepare(`
    SELECT i.id AS ibu_id, i.kode_qr, i.nama_lengkap, i.dusun, i.rt, i.tipe_kontak, i.no_wa, i.nama_pemilik_wa,
           p.nama_posyandu, p.nama_kader_pj, p.no_wa_kader,
           k.id AS kehamilan_id, k.hpht, k.hpl, k.is_risti, k.faktor_risti
    FROM kehamilan k
    JOIN ibu i ON i.id = k.ibu_id
    LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE k.status_aktif = 1 AND i.status_aktif = 1 AND (k.is_risti = 1 OR k.hpl <= ?) ${scopeSql}
    ORDER BY k.hpl ASC
    LIMIT 50
  `).bind(plus14, ...scopeParams).all();

  const keluhanRows = await env.DB.prepare(`
    SELECT kw.*, i.nama_lengkap, i.kode_qr, i.dusun, i.tipe_kontak, i.no_wa, i.nama_pemilik_wa,
           p.nama_kader_pj, p.no_wa_kader
    FROM keluhan_warga kw
    JOIN ibu i ON i.id = kw.ibu_id
    LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE kw.status != 'selesai' ${scopeSql}
    ORDER BY CASE kw.tingkat WHEN 'bahaya' THEN 1 WHEN 'sedang' THEN 2 ELSE 3 END, kw.created_at DESC
    LIMIT 30
  `).bind(...scopeParams).all();

  const kontrolRows = await env.DB.prepare(`
    SELECT i.id AS ibu_id, i.kode_qr, i.nama_lengkap, i.dusun, i.posyandu_id, i.tipe_kontak, i.no_wa, i.nama_pemilik_wa,
           p.nama_posyandu, p.nama_kader_pj, p.no_wa_kader,
           k.jadwal_kontrol_berikutnya AS tgl_jatuh_tempo, 'Kontrol ANC' AS jenis_jadwal
    FROM kehamilan k
    JOIN ibu i ON i.id = k.ibu_id
    LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE k.status_aktif = 1 AND i.status_aktif = 1
      AND k.jadwal_kontrol_berikutnya IS NOT NULL AND k.jadwal_kontrol_berikutnya <= ? ${scopeSql}
    ORDER BY k.jadwal_kontrol_berikutnya ASC
    LIMIT 50
  `).bind(plus7, ...scopeParams).all();

  const nifasRows = await env.DB.prepare(`
    SELECT i.id AS ibu_id, i.kode_qr, i.nama_lengkap, i.dusun, i.posyandu_id, i.tipe_kontak, i.no_wa, i.nama_pemilik_wa,
           p.nama_posyandu, p.nama_kader_pj, p.no_wa_kader,
           n.id AS nifas_id, n.tgl_jadwal AS tgl_jatuh_tempo, ('Nifas ' || n.jenis_kf) AS jenis_jadwal
    FROM nifas n
    JOIN ibu i ON i.id = n.ibu_id
    LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE n.status_kunjungan = 'terjadwal' AND n.tgl_jadwal <= ? ${scopeSql}
    ORDER BY n.tgl_jadwal ASC
    LIMIT 50
  `).bind(plus7, ...scopeParams).all();

  const zonaKuning = [
    ...(kontrolRows.results || []),
    ...(nifasRows.results || []),
  ].sort((a, b) => (a.tgl_jatuh_tempo || "").localeCompare(b.tgl_jatuh_tempo || ""));

  const titipMap = new Map();
  for (const item of zonaKuning) {
    if (item.tipe_kontak === "kader") {
      const key = item.posyandu_id || `dusun:${item.dusun || "Umum"}`;
      if (!titipMap.has(key)) {
        titipMap.set(key, {
          posyandu_id: item.posyandu_id,
          nama_posyandu: item.nama_posyandu || item.dusun || "Wilayah Umum",
          dusun: item.dusun || "-",
          nama_kader_pj: item.nama_kader_pj || "Kader Posyandu",
          no_wa_kader: item.no_wa_kader || "",
          daftar_warga: [],
        });
      }
      titipMap.get(key).daftar_warga.push({
        nama_lengkap: item.nama_lengkap,
        kode_qr: item.kode_qr,
        jenis_jadwal: item.jenis_jadwal,
        tgl_jatuh_tempo: item.tgl_jatuh_tempo,
      });
    }
  }

  return jsonResponse({
    today,
    kpi: {
      ibu_hamil_aktif: Number(kpiIbuHamil?.c || 0),
      ibu_risti: Number(kpiRisti?.c || 0),
      menunggu_verifikasi: Number(kpiVerif?.c || 0),
      balita_aktif: Number(kpiBalita?.c || 0),
      balita_meninggal: Number(kpiBalita?.meninggal || 0),
    },
    zona_merah: {
      risti_hpl: (ristiRows.results || []).map((r) => ({
        ...r,
        usia_kehamilan_minggu: calcUsiaKehamilanMinggu(r.hpht, today),
      })),
      keluhan: keluhanRows.results || [],
    },
    zona_kuning: zonaKuning,
    titip_pesan_kader: Array.from(titipMap.values()),
  });
}
