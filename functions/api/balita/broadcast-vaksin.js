import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { calcUsiaBulan, todayISO } from "../../_lib/clinical.js";
import { resolveTenantDesaId } from "../../_lib/db.js";

export async function onRequestGet({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin", "bidan_koordinator", "bidan_desa", "kader_posyandu"]);
  if (err) return err;

  const url = new URL(request.url);
  const tglVaksin = String(url.searchParams.get("tgl_vaksin") || todayISO()).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tglVaksin)) {
    return jsonResponse({ error: "Format tanggal vaksin tidak valid (YYYY-MM-DD)." }, 400);
  }

  const desaId = resolveTenantDesaId(data.session, url.searchParams.get("desa_id"));
  const posyanduId = data.session.role === "kader_posyandu"
    ? Number(data.session.posyandu_id || 0)
    : Number(url.searchParams.get("posyandu_id") || 0);

  const where = ["a.status_aktif = 1", "a.status_meninggal = 0", "im.status = 'belum'", "a.tgl_lahir <= ?"];
  const params = [tglVaksin];
  if (desaId) { where.push("a.desa_id = ?"); params.push(desaId); }
  if (posyanduId) { where.push("a.posyandu_id = ?"); params.push(posyanduId); }

  const res = await env.DB.prepare(`
    SELECT im.id AS imunisasi_id, im.jenis_vaksin, im.fungsi, im.usia_bulan AS target_usia_bulan, im.tgl_jadwal,
           a.id AS anak_id, a.nama_anak, a.jenis_kelamin, a.tgl_lahir, a.posyandu_id,
           i.id AS ibu_id, i.nama_lengkap AS nama_ibu, i.kode_qr, i.dusun, i.tipe_kontak, i.no_wa, i.nama_pemilik_wa,
           d.nama_desa, d.nama_bidan_pj, p.nama_posyandu, p.nama_kader_pj, p.no_wa_kader
    FROM imunisasi im
    JOIN anak a ON a.id = im.anak_id
    JOIN ibu i ON i.id = a.ibu_id
    JOIN desa d ON d.id = a.desa_id
    LEFT JOIN posyandu p ON p.id = a.posyandu_id
    WHERE ${where.join(" AND ")}
    ORDER BY LOWER(a.nama_anak) ASC, COALESCE(im.usia_bulan, 0) ASC, im.tgl_jadwal ASC
  `).bind(...params).all();

  const byAnak = new Map();
  for (const r of res.results || []) {
    const usiaPadaTgl = calcUsiaBulan(r.tgl_lahir, tglVaksin);
    const targetUsia = Number(r.target_usia_bulan || 0);
    const isDue = usiaPadaTgl >= targetUsia || (r.tgl_jadwal && r.tgl_jadwal <= tglVaksin);
    if (!isDue) continue;

    if (!byAnak.has(r.anak_id)) {
      byAnak.set(r.anak_id, {
        anak_id: r.anak_id,
        nama_anak: r.nama_anak,
        jenis_kelamin: r.jenis_kelamin,
        tgl_lahir: r.tgl_lahir,
        usia_bulan: usiaPadaTgl,
        ibu_id: r.ibu_id,
        nama_ibu: r.nama_ibu,
        kode_qr: r.kode_qr,
        nama_desa: r.nama_desa,
        nama_bidan_pj: r.nama_bidan_pj || "",
        nama_posyandu: r.nama_posyandu || r.dusun || "-",
        dusun: r.dusun || "-",
        tipe_kontak: r.tipe_kontak || "pribadi",
        no_wa: r.no_wa || "",
        nama_pemilik_wa: r.nama_pemilik_wa || "",
        nama_kader_pj: r.nama_kader_pj || "",
        no_wa_kader: r.no_wa_kader || "",
        vaksin_list: [],
      });
    }
    byAnak.get(r.anak_id).vaksin_list.push({
      id: r.imunisasi_id,
      jenis_vaksin: r.jenis_vaksin,
      fungsi: r.fungsi || "",
      usia_bulan: targetUsia,
    });
  }

  const items = Array.from(byAnak.values());
  return jsonResponse({
    tgl_vaksin: tglVaksin,
    total_balita: items.length,
    data: items,
  });
}
