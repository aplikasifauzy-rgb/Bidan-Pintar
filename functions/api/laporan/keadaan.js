import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { calcUsiaBulan, calcUsiaKehamilanMinggu, getKategoriK, parseKMonitor, todayISO } from "../../_lib/clinical.js";
import { resolveTenantDesaId } from "../../_lib/db.js";

function lastDayOfMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa"]);
  if (err) return err;

  const today = todayISO();
  const currentYear = parseInt(today.slice(0, 4), 10);
  const allowedYears = [currentYear, currentYear - 1];

  const url = new URL(request.url);
  const tahun = parseInt(url.searchParams.get("tahun") || String(currentYear), 10);
  const bulan = parseInt(url.searchParams.get("bulan") || today.slice(5, 7), 10);

  if (!allowedYears.includes(tahun)) {
    return jsonResponse({
      error: `Tahun yang didukung hanya tahun berjalan (${currentYear}) dan 1 tahun ke belakang (${currentYear - 1}).`,
    }, 400);
  }
  if (!bulan || bulan < 1 || bulan > 12) {
    return jsonResponse({ error: "Bulan harus antara 1 sampai 12." }, 400);
  }

  const desaId = resolveTenantDesaId(data.session, url.searchParams.get("desa_id"));
  const posyanduId = Number(url.searchParams.get("posyandu_id") || 0);

  const mm = String(bulan).padStart(2, "0");
  const ym = `${tahun}-${mm}`;
  const startDate = `${ym}-01`;
  const endDate = `${ym}-${String(lastDayOfMonth(tahun, bulan)).padStart(2, "0")}`;

  const desaInfo = desaId
    ? await env.DB.prepare("SELECT id, nama_desa FROM desa WHERE id = ?").bind(desaId).first()
    : { id: null, nama_desa: "Semua_Desa" };

  // 1. Potret Kehamilan & K1-K6 pada akhir bulan terpilih (endDate)
  const kWhere = ["i.status_aktif = 1", "k.hpht <= ?"];
  const kParams = [endDate];
  if (desaId) { kWhere.push("i.desa_id = ?"); kParams.push(desaId); }
  if (posyanduId) { kWhere.push("i.posyandu_id = ?"); kParams.push(posyanduId); }

  const bumilRes = await env.DB.prepare(`
    SELECT k.id AS kehamilan_id, k.kehamilan_ke, k.hpht, k.hpl, k.is_risti, k.faktor_risti, k.k_monitor_json, k.status_aktif,
           i.id AS ibu_id, i.kode_qr, i.nik, i.nama_lengkap, i.dusun, i.status_meninggal, i.tgl_meninggal,
           d.nama_desa, p.nama_posyandu,
           (SELECT ps.tgl_persalinan FROM persalinan ps WHERE ps.kehamilan_id = k.id ORDER BY ps.tgl_persalinan ASC LIMIT 1) AS tgl_persalinan
    FROM kehamilan k
    JOIN ibu i ON i.id = k.ibu_id
    JOIN desa d ON d.id = i.desa_id
    LEFT JOIN posyandu p ON p.id = i.posyandu_id
    WHERE ${kWhere.join(" AND ")}
    ORDER BY LOWER(i.nama_lengkap) ASC
  `).bind(...kParams).all();

  const kCounts = { K1: 0, K2: 0, K3: 0, K4: 0, K5: 0, K6: 0 };
  let totalBumil = 0;
  let bumilResti = 0;
  let k1Total = 0, k1Lengkap = 0, k5Total = 0, k5Lengkap = 0;
  const daftarBumil = [];

  for (const r of bumilRes.results || []) {
    // Jika sudah bersalin pada/sebelum endDate, tidak lagi masuk bumil akhir bulan tsb
    if (r.tgl_persalinan && r.tgl_persalinan <= endDate) continue;
    // Jika ibu meninggal pada/sebelum endDate, keluarkan dari bumil akhir bulan tsb
    if (Number(r.status_meninggal) === 1 && r.tgl_meninggal && r.tgl_meninggal <= endDate) continue;
    // Jika kehamilan non-aktif tanpa catatan persalinan dan HPL sudah lewat sebelum bulan terpilih, lewati
    if (Number(r.status_aktif) === 0 && !r.tgl_persalinan && r.hpl && r.hpl < startDate) continue;

    const uk = calcUsiaKehamilanMinggu(r.hpht, endDate);
    if (uk > 44) continue;
    const katK = getKategoriK(uk);
    const km = parseKMonitor(r.k_monitor_json);

    totalBumil++;
    if (kCounts[katK] !== undefined) kCounts[katK]++;
    if (Number(r.is_risti) === 1) bumilResti++;
    if (katK === "K1") {
      k1Total++;
      if (km.K1.puskes && km.K1.lab && km.K1.usg) k1Lengkap++;
    }
    if (katK === "K5") {
      k5Total++;
      if (km.K5.puskes && km.K5.lab && km.K5.usg) k5Lengkap++;
    }

    daftarBumil.push({
      kode_qr: r.kode_qr,
      nik: r.nik || "",
      nama_lengkap: r.nama_lengkap,
      nama_desa: r.nama_desa,
      nama_posyandu: r.nama_posyandu || r.dusun || "-",
      hpht: r.hpht,
      hpl: r.hpl,
      usia_kehamilan_mg: uk,
      kategori_k: katK,
      status_resti: Number(r.is_risti) === 1 ? "RESTI" : "Aman",
      faktor_risti: r.faktor_risti || "",
    });
  }

  // 2. Potret Balita pada akhir bulan terpilih (endDate)
  const bWhere = ["a.status_aktif = 1", "a.tgl_lahir <= ?"];
  const bParams = [endDate];
  if (desaId) { bWhere.push("a.desa_id = ?"); bParams.push(desaId); }
  if (posyanduId) { bWhere.push("a.posyandu_id = ?"); bParams.push(posyanduId); }

  const balitaRes = await env.DB.prepare(`
    SELECT a.id, a.nama_anak, a.jenis_kelamin, a.tgl_lahir, a.nik_anak, a.status_gizi_terakhir,
           a.is_stunting_alert, a.status_meninggal, a.tgl_meninggal,
           i.kode_qr, i.nik AS nik_ibu, i.nama_lengkap AS nama_ibu, i.dusun,
           d.nama_desa, p.nama_posyandu
    FROM anak a
    JOIN ibu i ON i.id = a.ibu_id
    JOIN desa d ON d.id = a.desa_id
    LEFT JOIN posyandu p ON p.id = a.posyandu_id
    WHERE ${bWhere.join(" AND ")}
    ORDER BY LOWER(a.nama_anak) ASC
  `).bind(...bParams).all();

  const umurCounts = { u0_5: 0, u6_11: 0, u12_23: 0, u24_59: 0, u60_plus: 0 };
  const jkCounts = { L: 0, P: 0 };
  const giziCounts = { normal: 0, pantauan: 0 };
  let lahirBulanIni = 0;
  const daftarBalita = [];

  for (const b of balitaRes.results || []) {
    if (Number(b.status_meninggal) === 1 && b.tgl_meninggal && b.tgl_meninggal <= endDate) continue;
    const u = calcUsiaBulan(b.tgl_lahir, endDate);
    if (u <= 5) umurCounts.u0_5++;
    else if (u <= 11) umurCounts.u6_11++;
    else if (u <= 23) umurCounts.u12_23++;
    else if (u <= 59) umurCounts.u24_59++;
    else umurCounts.u60_plus++;

    if (b.jenis_kelamin === "P") jkCounts.P++; else jkCounts.L++;
    if (Number(b.is_stunting_alert) === 1) giziCounts.pantauan++; else giziCounts.normal++;
    if (String(b.tgl_lahir || "").slice(0, 7) === ym) lahirBulanIni++;

    daftarBalita.push({
      kode_qr: b.kode_qr,
      nik_ibu: b.nik_ibu || "",
      nama_ibu: b.nama_ibu,
      nik_anak: b.nik_anak || "",
      nama_anak: b.nama_anak,
      jenis_kelamin: b.jenis_kelamin,
      tgl_lahir: b.tgl_lahir,
      usia_bulan_saat_periode: u,
      nama_desa: b.nama_desa,
      nama_posyandu: b.nama_posyandu || b.dusun || "-",
      status_gizi: b.status_gizi_terakhir || "Normal",
    });
  }

  const ringkasan = [
    { Indikator: "Wilayah", Nilai: desaInfo?.nama_desa || "Semua Desa" },
    { Indikator: "Periode Keadaan", Nilai: `${ym} (per ${endDate})` },
    { Indikator: "Total Ibu Hamil", Nilai: totalBumil },
    { Indikator: "Ibu Hamil RESTI", Nilai: bumilResti },
    { Indikator: "Kategori K1 (0-12 mg)", Nilai: kCounts.K1 },
    { Indikator: "Kategori K2 (13-24 mg)", Nilai: kCounts.K2 },
    { Indikator: "Kategori K3 (25-28 mg)", Nilai: kCounts.K3 },
    { Indikator: "Kategori K4 (29-32 mg)", Nilai: kCounts.K4 },
    { Indikator: "Kategori K5 (33-36 mg)", Nilai: kCounts.K5 },
    { Indikator: "Kategori K6 (37-40 mg)", Nilai: kCounts.K6 },
    { Indikator: "K1 Lengkap (Puskes+Lab+USG)", Nilai: `${k1Lengkap}/${k1Total}` },
    { Indikator: "K5 Lengkap (Puskes+Lab+USG)", Nilai: `${k5Lengkap}/${k5Total}` },
    { Indikator: "Total Bayi & Balita", Nilai: daftarBalita.length },
    { Indikator: "Bayi Lahir pada Bulan Ini", Nilai: lahirBulanIni },
    { Indikator: "Balita Usia 0-5 bln", Nilai: umurCounts.u0_5 },
    { Indikator: "Balita Usia 6-11 bln", Nilai: umurCounts.u6_11 },
    { Indikator: "Balita Usia 12-23 bln", Nilai: umurCounts.u12_23 },
    { Indikator: "Balita Usia 24-59 bln", Nilai: umurCounts.u24_59 },
    { Indikator: "Anak Usia >= 60 bln", Nilai: umurCounts.u60_plus },
    { Indikator: "Balita Laki-laki / Perempuan", Nilai: `${jkCounts.L} L / ${jkCounts.P} P` },
    { Indikator: "Gizi Normal / Perlu Pantauan", Nilai: `${giziCounts.normal} Normal / ${giziCounts.pantauan} Pantauan` },
  ];

  return jsonResponse({
    wilayah: (desaInfo?.nama_desa || "Semua_Desa").replace(/\s+/g, "_"),
    periode: ym,
    ref_date: endDate,
    allowed_years: allowedYears,
    ringkasan,
    k1_k6: {
      counts: kCounts,
      total_bumil: totalBumil,
      bumil_resti: bumilResti,
      k1_total: k1Total,
      k1_lengkap: k1Lengkap,
      k5_total: k5Total,
      k5_lengkap: k5Lengkap,
    },
    balita: {
      total: daftarBalita.length,
      lahir_bulan_ini: lahirBulanIni,
      kelompok_umur: umurCounts,
      jk: jkCounts,
      gizi: giziCounts,
    },
    daftar_bumil: daftarBumil,
    daftar_balita: daftarBalita,
  });
}
