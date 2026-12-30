import { jsonResponse } from "../../_lib/auth.js";
import { calcHPL, generateNextKodeQR } from "../../_lib/clinical.js";
import { verifyTurnstile } from "../../_lib/db.js";

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => null);
  if (!body) return jsonResponse({ error: "Payload tidak valid." }, 400);

  const ip = request.headers.get("CF-Connecting-IP");
  const ts = await verifyTurnstile(body.turnstile_token, env, ip);
  if (!ts.success) return jsonResponse({ error: ts.error }, 400);

  if (body.tipe_daftar === "balita") {
    return jsonResponse({
      error: "Pendaftaran mandiri khusus Ibu Hamil / KIA. Jika bayi sudah lahir, silakan login menggunakan akun Ibu lalu kirim Laporan Kelahiran untuk dikonfirmasi Bidan Desa.",
    }, 400);
  }

  const nik = String(body.nik || "").replace(/\D/g, "");
  const nama_lengkap = String(body.nama_lengkap || "").trim();
  const tgl_lahir = String(body.tgl_lahir || "").trim();
  const desa_id = Number(body.desa_id);

  if (nik.length !== 16) return jsonResponse({ error: "NIK Ibu harus terdiri dari 16 digit angka." }, 400);
  if (!nama_lengkap || !tgl_lahir || !desa_id) return jsonResponse({ error: "Nama lengkap ibu, tanggal lahir ibu, dan desa wajib diisi." }, 400);

  const desa = await env.DB.prepare("SELECT id, nama_desa, aktif FROM desa WHERE id = ? AND aktif = 1").bind(desa_id).first();
  if (!desa) return jsonResponse({ error: "Desa yang dipilih belum aktif pada sistem." }, 400);

  const existing = await env.DB.prepare("SELECT id FROM ibu WHERE nik = ? AND status_aktif = 1").bind(nik).first();
  if (existing) return jsonResponse({ error: "NIK Ibu sudah terdaftar. Silakan langsung masuk menggunakan Tab Warga / Ibu." }, 409);

  const kode_qr = await generateNextKodeQR(env.DB);
  const tipe_kontak = ["pribadi", "keluarga", "kader"].includes(body.tipe_kontak) ? body.tipe_kontak : "pribadi";
  const posyandu_id = body.posyandu_id ? Number(body.posyandu_id) : null;
  const status_kia = body.hpht ? "hamil" : "pasca_nifas";

  const resIbu = await env.DB.prepare(`
    INSERT INTO ibu (
      kode_qr, nik, nama_lengkap, tgl_lahir, nama_suami, desa_id, posyandu_id,
      dusun, rt, rw, gol_darah, riwayat_alergi, riwayat_penyakit,
      tipe_kontak, no_wa, nama_pemilik_wa, status_verifikasi, status_kia, status_aktif
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'menunggu', ?, 1)
  `).bind(
    kode_qr, nik, nama_lengkap, tgl_lahir, body.nama_suami || null, desa_id, posyandu_id,
    body.dusun || null, body.rt || null, body.rw || null, body.gol_darah || "Belum Tahu",
    body.riwayat_alergi || null, body.riwayat_penyakit || null, tipe_kontak,
    body.no_wa ? String(body.no_wa).trim() : null, body.nama_pemilik_wa || null, status_kia
  ).run();

  const ibuId = resIbu.meta.last_row_id;

  if (body.hpht) {
    const hpl = calcHPL(body.hpht);
    await env.DB.prepare("INSERT INTO kehamilan (ibu_id, desa_id, kehamilan_ke, hpht, hpl, status_aktif) VALUES (?, ?, ?, ?, ?, 1)")
      .bind(ibuId, desa_id, Number(body.kehamilan_ke || 1), body.hpht, hpl).run();
  }

  return jsonResponse({
    ok: true,
    message: "Pendaftaran Ibu berhasil! Data masuk antrean persetujuan Bidan Desa. Anda sudah bisa login sekarang menggunakan NIK dan Tanggal Lahir.",
    kode_qr,
    ibu_id: ibuId,
  }, 201);
}
