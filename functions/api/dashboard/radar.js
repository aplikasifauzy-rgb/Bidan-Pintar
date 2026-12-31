import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { addDays, calcUsiaBulan, calcUsiaKehamilanMinggu, getKategoriK, parseKMonitor, todayISO } from "../../_lib/clinical.js";
import { resolveTenantDesaId } from "../../_lib/db.js";

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa", "kader_posyandu"]);
  if (err) return err;

  const url = new URL(request.url);
  const desaId = resolveTenantDesaId(data.session, url.searchParams.get("desa_id"));
  const posyanduId = data.session.role === "kader_posyandu"
    ? Number(data.session.posyandu_id || 0)
    : Number(url.searchParams.get("posyandu_id") || 0);
  const bulanParam = (url.searchParams.get("bulan") || "all").trim();
  const tahunParam = (url.searchParams.get("tahun") || "all").trim();

  const today = todayISO();
  const currentYM = today.slice(0, 7);
  const plus7 = addDays(today, 7);
  const plus14 = addDays(today, 14);

  const hasBulan = bulanParam !== "" && bulanParam !== "all";
  const hasTahun = tahunParam !== "" && tahunParam !== "all";
  const ymFilter = hasBulan && hasTahun
    ? `${tahunParam}-${String(bulanParam).padStart(2, "0")}`
    : null;

  const filters = ["i.status_meninggal = 0"];
  const scopeParams = [];
  if (desaId) { filters.push("i.desa_id = ?"); scopeParams.push(desaId); }
  if (posyanduId) { filters.push("i.posyandu_id = ?"); scopeParams.push(posyanduId); }
  const scopeSql = `AND ${filters.join(" AND ")}`;

  const balitaFilters = [];
  const balitaParams = [];
  if (desaId) { balitaFilters.push("a.desa_id = ?"); balitaParams.push(desaId); }
  if (posyanduId) { balitaFilters.push("a.posyandu_id = ?"); balitaParams.push(posyanduId); }
  const balitaScopeSql = balitaFilters.length ? `AND ${balitaFilters.join(" AND ")}` : "";

  const allBumilRes = await env.DB.prepare(`
    SELECT i.id AS ibu_id, i.kode_qr, i.nama_lengkap, i.dusun, i.rt, i.posyandu_id, i.status_verifikasi, i.riwayat_penyakit, i.riwayat_alergi,
           i.tipe_kontak, i.no_wa, i.nama_pemilik_wa,
           d.nama_bidan_pj, p.nama_posyandu, p.nama_kader_pj, p.no_wa_kader,
           k.id AS kehamilan_id, k.hpht, k.hpl, k.is_risti, k.faktor_risti, k.k_monitor_json, k.jadwal_kontrol_berikutnya
    FROM kehamilan k
    JOIN ibu i ON i.id = k.ibu_id
    LEFT JOIN desa d ON d.id = i.desa_id
    LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE k.status_aktif = 1 AND i.status_aktif = 1 ${scopeSql}
    ORDER BY k.hpl ASC
  `).bind(...scopeParams).all();

  const allBumil = (allBumilRes.results || []).map((r) => {
    const uk = calcUsiaKehamilanMinggu(r.hpht, today);
    const katK = getKategoriK(uk);
    const km = parseKMonitor(r.k_monitor_json);
    const isResti = Number(r.is_risti) === 1 || (r.hpl && r.hpl <= plus14);
    return { ...r, usia_kehamilan_minggu: uk, kategori_k: katK, k_monitor: km, is_resti_efektif: isResti ? 1 : 0 };
  });

  let bumilForK = allBumil;
  let kMode = "kohort_aktif";
  if (ymFilter) {
    const ancIdsRes = await env.DB.prepare(
      "SELECT DISTINCT kehamilan_id FROM anc WHERE substr(tgl_periksa, 1, 7) = ?"
    ).bind(ymFilter).all();
    const idSet = new Set((ancIdsRes.results || []).map((x) => Number(x.kehamilan_id)));
    const matched = allBumil.filter((b) => idSet.has(Number(b.kehamilan_id)));
    bumilForK = matched;
    kMode = matched.length > 0 ? "anc_bulan" : "anc_bulan_kosong";
  } else if (hasTahun) {
    const ancIdsRes = await env.DB.prepare(
      "SELECT DISTINCT kehamilan_id FROM anc WHERE substr(tgl_periksa, 1, 4) = ?"
    ).bind(tahunParam).all();
    const idSet = new Set((ancIdsRes.results || []).map((x) => Number(x.kehamilan_id)));
    bumilForK = allBumil.filter((b) => idSet.has(Number(b.kehamilan_id)));
    kMode = "anc_tahun";
  }

  const chart_k = { K1: 0, K2: 0, K3: 0, K4: 0, K5: 0, K6: 0 };
  const k_lists = { K1: [], K2: [], K3: [], K4: [], K5: [], K6: [] };
  const kondisi_lists = { aman: [], resti: [] };
  let restiCount = 0, amanCount = 0;
  let k1Total = 0, k1Lengkap = 0, k5Total = 0, k5Lengkap = 0;

  const toBumilCard = (b) => ({
    ibu_id: b.ibu_id,
    kode_qr: b.kode_qr,
    nama_lengkap: b.nama_lengkap,
    nama_posyandu: b.nama_posyandu || b.dusun || "-",
    usia_kehamilan_minggu: b.usia_kehamilan_minggu,
    kategori_k: b.kategori_k,
    hpl: b.hpl,
    is_risti: b.is_resti_efektif,
    faktor_risti: b.faktor_risti || (b.is_resti_efektif ? "HPL <= 14 hari" : ""),
    riwayat_penyakit: b.riwayat_penyakit || "",
    riwayat_alergi: b.riwayat_alergi || "",
    tipe_kontak: b.tipe_kontak,
    no_wa: b.no_wa,
    no_wa_kader: b.no_wa_kader,
    nama_kader_pj: b.nama_kader_pj,
    nama_bidan_pj: b.nama_bidan_pj || "",
    k1_lengkap: Boolean(b.k_monitor?.K1?.puskes && b.k_monitor?.K1?.lab && b.k_monitor?.K1?.usg),
    k5_lengkap: Boolean(b.k_monitor?.K5?.puskes && b.k_monitor?.K5?.lab && b.k_monitor?.K5?.usg),
  });

  for (const b of allBumil) {
    const card = toBumilCard(b);
    if (b.is_resti_efektif) {
      restiCount++;
      if (kondisi_lists.resti.length < 50) kondisi_lists.resti.push(card);
    } else {
      amanCount++;
      if (kondisi_lists.aman.length < 50) kondisi_lists.aman.push(card);
    }
    if (b.kategori_k === "K1") { k1Total++; if (card.k1_lengkap) k1Lengkap++; }
    if (b.kategori_k === "K5") { k5Total++; if (card.k5_lengkap) k5Lengkap++; }
  }

  for (const b of bumilForK) {
    if (chart_k[b.kategori_k] !== undefined) {
      chart_k[b.kategori_k]++;
      k_lists[b.kategori_k].push(toBumilCard(b));
    }
  }

  const verifRes = await env.DB.prepare(`
    SELECT i.id AS ibu_id, i.kode_qr, i.nama_lengkap, i.dusun, i.nik, p.nama_posyandu, i.created_at
    FROM ibu i LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE i.status_aktif = 1 AND i.status_verifikasi = 'menunggu' ${scopeSql}
    ORDER BY i.created_at DESC LIMIT 30
  `).bind(...scopeParams).all();
  const verifList = verifRes.results || [];

  const kpiBalita = await env.DB.prepare(`SELECT COUNT(*) AS c, SUM(CASE WHEN a.status_meninggal = 1 THEN 1 ELSE 0 END) AS meninggal FROM anak a WHERE a.status_aktif = 1 ${balitaScopeSql}`).bind(...balitaParams).first();
  const kpiNifas = await env.DB.prepare(`SELECT COUNT(DISTINCT n.ibu_id) AS c FROM nifas n JOIN ibu i ON i.id = n.ibu_id WHERE n.status_kunjungan = 'terjadwal' AND i.status_aktif = 1 ${scopeSql}`).bind(...scopeParams).first();

  const lahirWhere = ["a.status_aktif = 1"];
  const lahirParams = [];
  if (desaId) { lahirWhere.push("a.desa_id = ?"); lahirParams.push(desaId); }
  if (posyanduId) { lahirWhere.push("a.posyandu_id = ?"); lahirParams.push(posyanduId); }
  if (ymFilter) {
    lahirWhere.push("substr(a.tgl_lahir, 1, 7) = ?");
    lahirParams.push(ymFilter);
  } else if (hasTahun) {
    lahirWhere.push("substr(a.tgl_lahir, 1, 4) = ?");
    lahirParams.push(tahunParam);
  } else {
    lahirWhere.push("substr(a.tgl_lahir, 1, 7) = ?");
    lahirParams.push(currentYM);
  }
  const lahirRes = await env.DB.prepare(`
    SELECT a.id, a.nama_anak, a.jenis_kelamin, a.tgl_lahir, a.bb_lahir_kg, a.pb_lahir_cm,
           i.nama_lengkap AS nama_ibu, i.kode_qr, p.nama_posyandu
    FROM anak a
    JOIN ibu i ON i.id = a.ibu_id
    LEFT JOIN posyandu p ON p.id = a.posyandu_id
    WHERE ${lahirWhere.join(" AND ")}
    ORDER BY a.tgl_lahir DESC LIMIT 50
  `).bind(...lahirParams).all();
  const bayiLahirPeriode = (lahirRes.results || []).map((a) => ({
    ...a,
    usia_bulan: calcUsiaBulan(a.tgl_lahir, today),
  }));

  const konfRes = await env.DB.prepare(`
    SELECT lkw.*, i.nama_lengkap AS nama_ibu, i.kode_qr, i.nik AS nik_ibu, i.dusun, p.nama_posyandu
    FROM laporan_kelahiran_warga lkw
    JOIN ibu i ON i.id = lkw.ibu_id
    LEFT JOIN posyandu p ON p.id = lkw.posyandu_id
    WHERE lkw.status = 'menunggu_konfirmasi' ${scopeSql}
    ORDER BY lkw.created_at DESC LIMIT 30
  `).bind(...scopeParams).all();
  const konfirmasiKelahiran = konfRes.results || [];

  const konfHamilRes = await env.DB.prepare(`
    SELECT lkb.*, i.nama_lengkap AS nama_ibu, i.kode_qr, i.nik AS nik_ibu, i.dusun, i.tipe_kontak, p.nama_posyandu
    FROM laporan_kehamilan_baru lkb
    JOIN ibu i ON i.id = lkb.ibu_id
    LEFT JOIN posyandu p ON p.id = lkb.posyandu_id
    WHERE lkb.status = 'menunggu_konfirmasi' ${scopeSql}
    ORDER BY lkb.created_at DESC LIMIT 30
  `).bind(...scopeParams).all();
  const konfirmasiKehamilan = konfHamilRes.results || [];

  const balitaChartRes = await env.DB.prepare(`
    SELECT a.id, a.nama_anak, a.tgl_lahir, a.jenis_kelamin, a.status_gizi_terakhir, a.is_stunting_alert,
           i.nama_lengkap AS nama_ibu, i.kode_qr, p.nama_posyandu
    FROM anak a
    JOIN ibu i ON i.id = a.ibu_id
    LEFT JOIN posyandu p ON p.id = a.posyandu_id
    WHERE a.status_aktif = 1 AND a.status_meninggal = 0 ${balitaScopeSql}
    ORDER BY LOWER(a.nama_anak) ASC
  `).bind(...balitaParams).all();

  const chartBalitaUmur = { u0_5: 0, u6_11: 0, u12_23: 0, u24_59: 0, u60_plus: 0 };
  const balitaLists = { u0_5: [], u6_11: [], u12_23: [], u24_59: [], u60_plus: [] };
  const chartBalitaJk = { L: 0, P: 0 };
  const chartBalitaGizi = { normal: 0, pantauan: 0 };

  for (const b of balitaChartRes.results || []) {
    const u = calcUsiaBulan(b.tgl_lahir, today);
    const bucket = u <= 5 ? "u0_5" : (u <= 11 ? "u6_11" : (u <= 23 ? "u12_23" : (u <= 59 ? "u24_59" : "u60_plus")));
    chartBalitaUmur[bucket]++;
    if (balitaLists[bucket].length < 40) {
      balitaLists[bucket].push({
        id: b.id,
        nama_anak: b.nama_anak,
        jenis_kelamin: b.jenis_kelamin,
        usia_bulan: u,
        nama_ibu: b.nama_ibu,
        kode_qr: b.kode_qr,
        nama_posyandu: b.nama_posyandu || "-",
        status_gizi_terakhir: b.status_gizi_terakhir || "Normal",
        is_stunting_alert: Number(b.is_stunting_alert || 0),
      });
    }
    if (b.jenis_kelamin === "P") chartBalitaJk.P++; else chartBalitaJk.L++;
    if (Number(b.is_stunting_alert) === 1) chartBalitaGizi.pantauan++; else chartBalitaGizi.normal++;
  }

  const keluhanRows = await env.DB.prepare(`
    SELECT kw.*, i.nama_lengkap, i.kode_qr, i.dusun, i.tipe_kontak, i.no_wa, i.nama_pemilik_wa, d.nama_bidan_pj, p.nama_kader_pj, p.no_wa_kader
    FROM keluhan_warga kw JOIN ibu i ON i.id = kw.ibu_id LEFT JOIN desa d ON d.id = i.desa_id LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE kw.status != 'selesai' ${scopeSql}
    ORDER BY CASE kw.tingkat WHEN 'bahaya' THEN 1 WHEN 'sedang' THEN 2 ELSE 3 END, kw.created_at DESC LIMIT 30
  `).bind(...scopeParams).all();

  const nifasRows = await env.DB.prepare(`
    SELECT i.id AS ibu_id, i.kode_qr, i.nama_lengkap, i.dusun, i.posyandu_id, i.tipe_kontak, i.no_wa, i.nama_pemilik_wa,
           d.nama_bidan_pj, p.nama_posyandu, p.nama_kader_pj, p.no_wa_kader,
           n.id AS nifas_id, n.tgl_jadwal AS tgl_jatuh_tempo, ('Nifas ' || n.jenis_kf) AS jenis_jadwal
    FROM nifas n JOIN ibu i ON i.id = n.ibu_id LEFT JOIN desa d ON d.id = i.desa_id LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE n.status_kunjungan = 'terjadwal' AND n.tgl_jadwal <= ? ${scopeSql}
    ORDER BY n.tgl_jadwal ASC LIMIT 50
  `).bind(plus7, ...scopeParams).all();

  const imunRows = await env.DB.prepare(`
    SELECT im.id AS imunisasi_id, im.jenis_vaksin, im.fungsi, im.usia_bulan, im.tgl_jadwal AS tgl_jatuh_tempo,
           a.id AS anak_id, a.nama_anak,
           i.id AS ibu_id, i.kode_qr, i.nama_lengkap, i.dusun, i.posyandu_id, i.tipe_kontak, i.no_wa, i.nama_pemilik_wa,
           d.nama_bidan_pj, p.nama_posyandu, p.nama_kader_pj, p.no_wa_kader
    FROM imunisasi im JOIN anak a ON a.id = im.anak_id JOIN ibu i ON i.id = a.ibu_id LEFT JOIN desa d ON d.id = i.desa_id LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE im.status = 'belum' AND a.status_aktif = 1 AND a.status_meninggal = 0 AND im.tgl_jadwal <= ? ${scopeSql}
    ORDER BY im.tgl_jadwal ASC LIMIT 30
  `).bind(plus7, ...scopeParams).all();

  const kontrolRows = allBumil
    .filter((b) => b.jadwal_kontrol_berikutnya && b.jadwal_kontrol_berikutnya <= plus7)
    .map((b) => ({
      ibu_id: b.ibu_id, kode_qr: b.kode_qr, nama_lengkap: b.nama_lengkap, dusun: b.dusun,
      posyandu_id: b.posyandu_id, tipe_kontak: b.tipe_kontak, no_wa: b.no_wa, nama_pemilik_wa: b.nama_pemilik_wa,
      nama_posyandu: b.nama_posyandu, nama_bidan_pj: b.nama_bidan_pj || "", nama_kader_pj: b.nama_kader_pj, no_wa_kader: b.no_wa_kader,
      tgl_jatuh_tempo: b.jadwal_kontrol_berikutnya, jenis_jadwal: `Kontrol ANC (${b.kategori_k})`,
    }));

  const zonaKuning = [...kontrolRows, ...(nifasRows.results || [])].sort((a, b) => (a.tgl_jatuh_tempo || "").localeCompare(b.tgl_jatuh_tempo || ""));

  const titipMap = new Map();
  for (const item of zonaKuning) {
    if (item.tipe_kontak === "kader") {
      const key = item.posyandu_id || `dusun:${item.dusun || "Umum"}`;
      if (!titipMap.has(key)) {
        titipMap.set(key, {
          posyandu_id: item.posyandu_id, nama_posyandu: item.nama_posyandu || item.dusun || "Wilayah Umum",
          dusun: item.dusun || "-", nama_bidan_pj: item.nama_bidan_pj || "", nama_kader_pj: item.nama_kader_pj || "Kader Posyandu", no_wa_kader: item.no_wa_kader || "",
          daftar_warga: [],
        });
      }
      titipMap.get(key).daftar_warga.push({ nama_lengkap: item.nama_lengkap, kode_qr: item.kode_qr, jenis_jadwal: item.jenis_jadwal, tgl_jatuh_tempo: item.tgl_jatuh_tempo });
    }
  }

  return jsonResponse({
    today,
    periode: { bulan: bulanParam, tahun: tahunParam, ym: ymFilter, k_mode: kMode },
    kpi: {
      ibu_hamil_aktif: allBumil.length,
      ibu_resti: restiCount,
      ibu_risti: restiCount,
      menunggu_verifikasi: verifList.length,
      nifas_aktif: Number(kpiNifas?.c || 0),
      balita_aktif: Number(kpiBalita?.c || 0),
      balita_meninggal: Number(kpiBalita?.meninggal || 0),
      lahir_bulan_ini: bayiLahirPeriode.length,
      konfirmasi_lahir: konfirmasiKelahiran.length,
      konfirmasi_hamil: konfirmasiKehamilan.length,
      bulan_ini: currentYM,
    },
    charts: {
      kategori_k: chart_k,
      k_lists,
      kondisi: { aman: amanCount, resti: restiCount },
      kondisi_lists,
      k1_k5: { k1_total: k1Total, k1_lengkap: k1Lengkap, k5_total: k5Total, k5_lengkap: k5Lengkap },
      balita: {
        kelompok_umur: chartBalitaUmur,
        lists: balitaLists,
        jk: chartBalitaJk,
        gizi: chartBalitaGizi,
        total: (balitaChartRes.results || []).length,
      },
    },
    bayi_lahir_periode: bayiLahirPeriode,
    menunggu_verifikasi_list: verifList,
    konfirmasi_kelahiran: konfirmasiKelahiran,
    konfirmasi_kehamilan: konfirmasiKehamilan,
    zona_merah: { risti_hpl: allBumil.filter((b) => b.is_resti_efektif === 1).slice(0, 50), keluhan: keluhanRows.results || [] },
    zona_kuning: zonaKuning,
    imunisasi_jatuh_tempo: imunRows.results || [],
    titip_pesan_kader: Array.from(titipMap.values()),
  });
}
