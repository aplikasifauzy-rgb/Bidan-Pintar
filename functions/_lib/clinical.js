export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonths(dateStr, months) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function todayISO() {
  // WIB (UTC+7)
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

export function calcHPL(hpht) {
  if (!hpht) return null;
  return addDays(hpht, 280);
}

export function calcUsiaKehamilanMinggu(hpht, refDate = todayISO()) {
  if (!hpht) return 0;
  const start = new Date(`${hpht}T00:00:00Z`).getTime();
  const end = new Date(`${refDate}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.floor((end - start) / (7 * 86400 * 1000));
}

export function calcUsiaBulan(tglLahir, refDate = todayISO()) {
  if (!tglLahir) return 0;
  const d1 = new Date(`${tglLahir}T00:00:00Z`);
  const d2 = new Date(`${refDate}T00:00:00Z`);
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime()) || d2 < d1) return 0;
  let months = (d2.getUTCFullYear() - d1.getUTCFullYear()) * 12 + (d2.getUTCMonth() - d1.getUTCMonth());
  if (d2.getUTCDate() < d1.getUTCDate()) months -= 1;
  return Math.max(0, months);
}

export function detectRistiANC({ tensi_sistolik, tensi_diastolik, lila_cm, hb_gdl, hpl, refDate = todayISO() }) {
  const reasons = [];
  if ((Number(tensi_sistolik) >= 140) || (Number(tensi_diastolik) >= 90)) {
    reasons.push(`Hipertensi (${tensi_sistolik}/${tensi_diastolik})`);
  }
  if (lila_cm !== null && lila_cm !== undefined && lila_cm !== "" && Number(lila_cm) > 0 && Number(lila_cm) < 23.5) {
    reasons.push(`KEK (LILA ${lila_cm} cm < 23.5)`);
  }
  if (hb_gdl !== null && hb_gdl !== undefined && hb_gdl !== "" && Number(hb_gdl) > 0 && Number(hb_gdl) < 11) {
    reasons.push(`Anemia (Hb ${hb_gdl} g/dL < 11)`);
  }
  if (hpl && refDate > hpl) {
    reasons.push(`Lewat HPL (${hpl})`);
  }
  return {
    is_risti: reasons.length > 0 ? 1 : 0,
    alasan_risti: reasons.join("; "),
  };
}

export function generateJadwalKF(tglPersalinan) {
  return [
    { jenis_kf: "KF1", tgl_jadwal: addDays(tglPersalinan, 1) },
    { jenis_kf: "KF2", tgl_jadwal: addDays(tglPersalinan, 7) },
    { jenis_kf: "KF3", tgl_jadwal: addDays(tglPersalinan, 21) },
    { jenis_kf: "KF4", tgl_jadwal: addDays(tglPersalinan, 40) },
  ];
}

export function generateJadwalImunisasi(tglLahir) {
  return [
    { jenis_vaksin: "HB0",          tgl_jadwal: tglLahir },
    { jenis_vaksin: "BCG",          tgl_jadwal: addMonths(tglLahir, 1) },
    { jenis_vaksin: "Polio 1",      tgl_jadwal: addMonths(tglLahir, 1) },
    { jenis_vaksin: "DPT-HB-Hib 1", tgl_jadwal: addMonths(tglLahir, 2) },
    { jenis_vaksin: "Polio 2",      tgl_jadwal: addMonths(tglLahir, 2) },
    { jenis_vaksin: "DPT-HB-Hib 2", tgl_jadwal: addMonths(tglLahir, 3) },
    { jenis_vaksin: "Polio 3",      tgl_jadwal: addMonths(tglLahir, 3) },
    { jenis_vaksin: "DPT-HB-Hib 3", tgl_jadwal: addMonths(tglLahir, 4) },
    { jenis_vaksin: "Polio 4",      tgl_jadwal: addMonths(tglLahir, 4) },
    { jenis_vaksin: "Campak/MR",    tgl_jadwal: addMonths(tglLahir, 9) },
  ];
}

// Skrining dini gizi kurang & risiko stunting berdasarkan kurva referensi ringkas WHO (BB/U & TB/U)
export function evaluateGiziBalita({ usia_bulan, bb_kg, tb_cm, prev_bb_kg }) {
  let tren_bb = "Baru";
  if (prev_bb_kg !== null && prev_bb_kg !== undefined) {
    if (bb_kg > prev_bb_kg + 0.05) tren_bb = "Naik";
    else if (bb_kg < prev_bb_kg - 0.05) tren_bb = "Turun";
    else tren_bb = "Tetap";
  }

  // Ambang skrining praktis batas bawah (-2 SD aproksimasi) untuk peringatan dini di Posyandu
  const minBB = usia_bulan <= 12
    ? 2.5 + usia_bulan * 0.42
    : 7.5 + (usia_bulan - 12) * 0.14;
  const minTB = usia_bulan <= 12
    ? 46.0 + usia_bulan * 2.0
    : 70.0 + (usia_bulan - 12) * 0.62;

  let status_gizi = "Normal";
  let is_alert = 0;

  if (tb_cm < minTB && bb_kg < minBB) {
    status_gizi = "Gizi Kurang & Risiko Stunting";
    is_alert = 1;
  } else if (tb_cm < minTB) {
    status_gizi = "Risiko Stunting (Pendek)";
    is_alert = 1;
  } else if (bb_kg < minBB) {
    status_gizi = "Gizi Kurang (BB Kurang)";
    is_alert = 1;
  } else if (tren_bb === "Turun") {
    status_gizi = "Waspada (BB Turun)";
    is_alert = 1;
  }

  return { tren_bb, status_gizi, is_alert };
}

export async function generateNextKodeQR(db) {
  const row = await db.prepare("SELECT MAX(id) AS max_id FROM ibu").first();
  const nextNum = (Number(row?.max_id || 0) + 1);
  return `KIA-${String(nextNum).padStart(5, "0")}`;
}
