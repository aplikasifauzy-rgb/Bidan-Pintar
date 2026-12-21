import { jsonResponse, requireRoles } from "../../_lib/auth.js";
import { generateDummyForDesa } from "../../_lib/dummy_generator.js";
import { todayISO } from "../../_lib/clinical.js";

export async function onRequestGet({ request, data, env }) {
  const url = new URL(request.url);
  const onlyActive = url.searchParams.get("aktif") === "1";
  const session = data.session;

  if (onlyActive || !session || !["super_admin", "bidan_koordinator"].includes(session.role)) {
    const res = await env.DB.prepare(
      "SELECT id, kode_desa, nama_desa, aktif, nama_bidan_pj, no_wa_bidan FROM desa WHERE aktif = 1 ORDER BY nama_desa ASC"
    ).all();
    return jsonResponse({ data: res.results || [] });
  }

  const res = await env.DB.prepare(
    "SELECT id, kode_desa, nama_desa, aktif, nama_bidan_pj, no_wa_bidan, updated_at FROM desa ORDER BY aktif DESC, nama_desa ASC"
  ).all();
  return jsonResponse({ data: res.results || [] });
}

export async function onRequestPost({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const nama_desa = String(body?.nama_desa || "").trim();
  const kode_desa = String(body?.kode_desa || "").trim() || `DS-${Date.now().toString().slice(-6)}`;
  const aktif = body?.aktif ? 1 : 0;

  if (!nama_desa) {
    return jsonResponse({ error: "Nama desa wajib diisi." }, 400);
  }

  const dup = await env.DB.prepare(
    "SELECT id FROM desa WHERE LOWER(nama_desa) = LOWER(?) OR kode_desa = ?"
  ).bind(nama_desa, kode_desa).first();
  if (dup) {
    return jsonResponse({ error: "Nama desa atau kode desa sudah terdaftar." }, 409);
  }

  const res = await env.DB.prepare(`
    INSERT INTO desa (kode_desa, nama_desa, aktif, nama_bidan_pj, no_wa_bidan)
    VALUES (?, ?, ?, ?, ?)
  `).bind(
    kode_desa,
    nama_desa,
    aktif,
    body?.nama_bidan_pj ? String(body.nama_bidan_pj).trim() : null,
    body?.no_wa_bidan ? String(body.no_wa_bidan).trim() : null
  ).run();

  const newDesaId = res.meta.last_row_id;
  let generated = 0;
  if (aktif === 1 && body?.generate_dummy) {
    generated = await generateDummyForDesa(env.DB, newDesaId, todayISO(), data.session.id);
  }

  return jsonResponse({
    ok: true,
    id: newDesaId,
    generated_dummy: generated,
    message: generated > 0
      ? `Desa ${nama_desa} berhasil ditambahkan & ${generated} data dummy latihan digenerate.`
      : `Desa ${nama_desa} berhasil ditambahkan.`,
  }, 201);
}

export async function onRequestPut({ request, data, env }) {
  const err = requireRoles(data.session, ["super_admin"]);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  if (!id) return jsonResponse({ error: "ID desa wajib diisi." }, 400);

  const aktif = body.aktif ? 1 : 0;
  await env.DB.prepare(`
    UPDATE desa
    SET aktif = ?,
        nama_bidan_pj = COALESCE(?, nama_bidan_pj),
        no_wa_bidan = COALESCE(?, no_wa_bidan),
        updated_at = datetime('now')
    WHERE id = ?
  `).bind(aktif, body.nama_bidan_pj ?? null, body.no_wa_bidan ?? null, id).run();

  let generated = 0;
  if (aktif === 1 && body.generate_dummy !== false) {
    const existingDummy = await env.DB.prepare(
      "SELECT COUNT(*) AS c FROM ibu WHERE desa_id = ? AND is_dummy = 1"
    ).bind(id).first();
    if (Number(existingDummy?.c || 0) === 0) {
      generated = await generateDummyForDesa(env.DB, id, todayISO(), data.session.id);
    }
  }

  return jsonResponse({
    ok: true,
    generated_dummy: generated,
    message: generated > 0
      ? `Desa diaktifkan & ${generated} data dummy latihan (termasuk 80 ibu hamil berbagai kondisi) berhasil digenerate!`
      : "Status desa berhasil diperbarui.",
  });
}
