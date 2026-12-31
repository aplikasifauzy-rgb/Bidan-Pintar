import { apiFetch, loadPosyanduCache, savePosyanduCache } from "../api.js";
import { exportSingleSheetExcel } from "../excel.js";
import { openQrScannerModal } from "../qr.js";
import { buildWaLink, closeModal, debounce, esc, fmtDate, fmtDayDate, getBidanSignature, openModal, refreshIcons, showToast, todayISO } from "../utils.js";
import { openMasterImunisasiModal } from "./master_imunisasi.js";

const VAKSIN_SCHEDULE_KEY = "sb_jadwal_vaksin_last";

function loadSavedVaksinSchedule() {
  try {
    const raw = localStorage.getItem(VAKSIN_SCHEDULE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveVaksinSchedule(obj) {
  try { localStorage.setItem(VAKSIN_SCHEDULE_KEY, JSON.stringify(obj)); } catch {}
}

function buildImunisasiWaLink(anakInfo, imItem, overrideSchedule = null, user = null) {
  const namaIbu = anakInfo.nama_ibu || "Ibu";
  const namaAnak = anakInfo.nama_anak || "Bayi/Balita";
  const saved = overrideSchedule || loadSavedVaksinSchedule();
  const useSaved = saved && saved.tgl_vaksin && saved.tgl_vaksin >= todayISO();
  const tglTampil = useSaved ? fmtDayDate(saved.tgl_vaksin) : fmtDayDate(imItem.tgl_jadwal);
  const jamTampil = useSaved && saved.jam_vaksin ? saved.jam_vaksin : "08.00 - 11.00 WIB";
  const lokTampil = useSaved && saved.lokasi_vaksin
    ? saved.lokasi_vaksin
    : (anakInfo.nama_posyandu ? `Posyandu ${anakInfo.nama_posyandu}` : "Posyandu / Bidan Desa");
  const sig = getBidanSignature(anakInfo.nama_bidan_pj, user);

  if (anakInfo.tipe_kontak === "kader") {
    const msgKader = [
      `Assalamu'alaikum Wr. Wb. Ibu Kader ${anakInfo.nama_kader_pj || ""},`,
      `Semoga Ibu selalu sehat.`,
      ``,
      `Mohon bantuan titip sampaikan jadwal imunisasi berikut kepada *Ibu ${namaIbu}* (${anakInfo.kode_qr || "-"}):`,
      `• Nama Anak : *${namaAnak}*`,
      `• Vaksin : *${imItem.jenis_vaksin}* (usia ${imItem.usia_bulan ?? 0} bln)`,
      `• Hari/Tanggal : *${tglTampil}*`,
      `• Waktu : ${jamTampil}`,
      `• Tempat : *${lokTampil}*`,
      ``,
      `Mohon diingatkan membawa *Buku KIA (Pink)* ya Bu. Terima kasih banyak atas bantuannya.`,
      ``,
      `Salam hangat,`,
      `*${sig}*`,
    ].join("\n");
    return buildWaLink(anakInfo.no_wa_kader, msgKader);
  }

  const msg = [
    `Assalamu'alaikum Wr. Wb. Bunda *${namaIbu}* yang berbahagia,`,
    `Semoga Bunda dan ananda *${namaAnak}* selalu dalam keadaan sehat dan ceria.`,
    ``,
    `Kami ingin mengingatkan jadwal imunisasi untuk melindungi tumbuh kembang si kecil:`,
    `• Nama Anak : *${namaAnak}*`,
    `• Jenis Vaksin : *${imItem.jenis_vaksin}* (usia ${imItem.usia_bulan ?? 0} bulan)`,
    ...(imItem.fungsi ? [`• Manfaat : ${imItem.fungsi}`] : []),
    `• Hari/Tanggal : *${tglTampil}*`,
    `• Waktu : ${jamTampil}`,
    `• Tempat : *${lokTampil}*`,
    ``,
    `Mohon hadir tepat waktu dan jangan lupa membawa *Buku KIA (Pink)* ya Bunda. Sampai jumpa di lokasi!`,
    ``,
    `Salam hangat,`,
    `*${sig}*`,
  ].join("\n");
  return buildWaLink(anakInfo.no_wa, msg);
}

export async function openImunisasiAnakModal(anakId, user, onUpdated) {
  openModal("Pantauan & Klaim Imunisasi Anak", `<p>Memuat jadwal imunisasi...</p>`);

  const draw = async () => {
    try {
      const res = await apiFetch(`/api/balita/imunisasi?anak_id=${anakId}`);
      const anak = res.anak;
      const list = res.data || [];
      const belum = list.filter((x) => x.status !== "sudah");
      const sudah = list.filter((x) => x.status === "sudah");
      const canClaim = ["super_admin", "bidan_desa", "kader_posyandu"].includes(user.role);

      openModal(`Imunisasi — ${anak.nama_anak} (${anak.usia_bulan} bln)`, `
        <div class="record-card" style="background:var(--bg); margin-bottom:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <strong>Ibu ${esc(anak.nama_ibu)}</strong> <span class="badge badge-navy">${esc(anak.kode_qr)}</span><br>
              <small>Lahir: ${fmtDate(anak.tgl_lahir)} • Usia: <strong>${anak.usia_bulan} bulan</strong></small>
            </div>
            <div>
              <span class="badge badge-green">Sudah: ${sudah.length}</span>
              <span class="badge badge-gold">Belum: ${belum.length}</span>
            </div>
          </div>
          ${canClaim ? `
            <div style="margin-top:6px;">
              <button id="btn-sync-master-imun" class="btn btn-outline btn-sm"><i data-lucide="refresh-cw"></i> Sinkronkan dari Master Imunisasi Desa</button>
            </div>
          ` : ""}
        </div>

        <h4 style="margin:8px 0; color:var(--navy);">Belum Imunisasi (${belum.length})</h4>
        ${belum.length === 0 ? `<div class="alert alert-green">Semua jadwal imunisasi ananda sudah lengkap!</div>` : `
          <div class="mobile-card-list" style="margin-bottom:14px;">
            ${belum.map((im) => {
              const wa = buildImunisasiWaLink(anak, im, null, user);
              const isDue = Number(im.usia_bulan || 0) <= Number(anak.usia_bulan || 0);
              return `
                <div class="record-card ${isDue ? "kuning" : ""}">
                  <div class="record-card-top">
                    <div>
                      <strong>${esc(im.jenis_vaksin)}</strong>
                      <span class="badge ${isDue ? "badge-red" : "badge-navy"}">Usia ${Number(im.usia_bulan || 0)} bln</span>
                      <div style="font-size:0.83rem; color:var(--text-muted); margin-top:2px;">${esc(im.fungsi || "Imunisasi dasar/lanjutan anak")}</div>
                      <small style="color:var(--navy);">Jadwal: <strong>${fmtDate(im.tgl_jadwal)}</strong></small>
                    </div>
                  </div>
                  <div class="record-card-actions">
                    ${canClaim ? `<button class="btn btn-excel btn-sm btn-klaim-imun" data-id="${im.id}" data-next="sudah"><i data-lucide="check-circle-2"></i> Klaim Sudah Imunisasi</button>` : ""}
                    ${wa ? `<a href="${wa}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="send"></i> Ingatkan via WA</a>` : `<span class="badge badge-gold">No WA belum diisi</span>`}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `}

        ${sudah.length > 0 ? `
          <h4 style="margin:8px 0; color:var(--green);">Sudah Imunisasi (${sudah.length})</h4>
          <div class="mobile-card-list">
            ${sudah.map((im) => `
              <div class="record-card" style="background:#F0FDF4; border-color:#BBF7D0;">
                <div class="record-card-top">
                  <div>
                    <strong>${esc(im.jenis_vaksin)}</strong> <span class="badge badge-green">Sudah ✓</span>
                    <div style="font-size:0.82rem; color:var(--text-muted);">${esc(im.fungsi || "")}</div>
                    <small>Diberikan: <strong>${fmtDate(im.tgl_pemberian)}</strong> (Usia ${Number(im.usia_bulan || 0)} bln)</small>
                  </div>
                  ${canClaim ? `<button class="btn btn-outline btn-sm btn-klaim-imun" data-id="${im.id}" data-next="belum">Batal</button>` : ""}
                </div>
              </div>
            `).join("")}
          </div>
        ` : ""}
      `);

      const btnSync = document.getElementById("btn-sync-master-imun");
      if (btnSync) {
        btnSync.onclick = async () => {
          try {
            const r = await apiFetch("/api/balita/imunisasi", { method: "POST", body: { anak_id: anakId } });
            showToast(r.message, "success");
            draw();
          } catch (err) { showToast(err.message, "error"); }
        };
      }

      document.querySelectorAll(".btn-klaim-imun").forEach((b) => {
        b.onclick = async () => {
          try {
            const r = await apiFetch("/api/balita/imunisasi", { method: "PUT", body: { id: Number(b.dataset.id), status: b.dataset.next } });
            showToast(r.message, "success");
            if (onUpdated) onUpdated();
            draw();
          } catch (err) { showToast(err.message, "error"); }
        };
      });
    } catch (err) {
      openModal("Gagal Memuat Imunisasi", `<div class="alert alert-red">${esc(err.message)}</div>`);
    }
  };
  draw();
}

export async function renderBalitaView(container, user, { initialPosyanduId = "" } = {}) {
  const canFilterDesa = ["super_admin", "bidan_koordinator"].includes(user.role);
  let cachedList = [];
  let desaList = [];
  let allPosyanduList = [];
  let posyanduList = [];
  let q = "";
  let filterDesaId = user.desa_id ? String(user.desa_id) : "";
  let filterPosId = initialPosyanduId ? String(initialPosyanduId) : "";
  const getCacheKey = () => `balita_desa_${filterDesaId || "all"}_pos_${user.posyandu_id || "all"}`;
  const canManageMaster = ["super_admin", "bidan_desa"].includes(user.role);

  if (canFilterDesa) {
    try {
      const dRes = await apiFetch("/api/master/desa");
      desaList = dRes.data || [];
    } catch {}
  }
  if (user.role !== "kader_posyandu") {
    try {
      const pRes = await apiFetch(`/api/master/posyandu?desa_id=${filterDesaId || ""}`);
      allPosyanduList = pRes.data || [];
      posyanduList = allPosyanduList;
    } catch {}
  }

  container.innerHTML = `
    <div class="toolbar">
      <div>
        <h2 style="margin:0; color:var(--navy);">Balita &amp; Imunisasi</h2>
        <small style="color:var(--text-muted);" id="balita-cache-status">Memuat data anak...</small>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="btn-broadcast-vaksin" class="btn btn-wa btn-sm"><i data-lucide="megaphone"></i> Jadwal Vaksin &amp; WA Broadcast</button>
        ${canManageMaster ? `<button id="btn-master-imun" class="btn btn-accent btn-sm"><i data-lucide="syringe"></i> Atur Master Imunisasi</button>` : ""}
        <button id="btn-balita-scan" class="btn btn-outline btn-sm"><i data-lucide="qr-code"></i> Scan QR</button>
        <button id="btn-balita-excel" class="btn btn-excel btn-sm"><i data-lucide="file-spreadsheet"></i> Excel</button>
      </div>
    </div>

    <div class="card">
      <div class="kohort-filters" style="margin-bottom:12px;">
        <div class="form-group">
          <label>Cari Nama Anak / Ibu / Kode QR</label>
          <input id="balita-search" class="form-control" placeholder="Ketik nama anak, nama ibu, atau kode QR..." />
        </div>
        ${canFilterDesa && desaList.length > 0 ? `
          <div class="form-group">
            <label>Filter Desa</label>
            <select id="balita-filter-desa" class="form-control">
              <option value="">Semua Desa</option>
              ${desaList.map((d) => `<option value="${d.id}" ${String(d.id) === filterDesaId ? "selected" : ""}>${esc(d.nama_desa)}</option>`).join("")}
            </select>
          </div>
        ` : ""}
        ${user.role !== "kader_posyandu" ? `
          <div class="form-group">
            <label>Filter Posyandu</label>
            <select id="balita-filter-pos" class="form-control">
              <option value="">Semua Posyandu</option>
              ${posyanduList.map((p) => `<option value="${p.id}" ${String(p.id) === filterPosId ? "selected" : ""}>${esc(p.nama_posyandu)}${canFilterDesa && !filterDesaId && p.nama_desa ? ` (${esc(p.nama_desa)})` : ""}</option>`).join("")}
            </select>
          </div>
        ` : ""}
      </div>
      <div id="balita-list-box">Memuat data anak...</div>
    </div>
  `;
  refreshIcons();

  const renderList = () => {
    const filtered = cachedList.filter((b) => {
      if (filterDesaId && String(b.desa_id || "") !== filterDesaId) return false;
      if (filterPosId && String(b.posyandu_id || "") !== filterPosId) return false;
      if (!q) return true;
      const hay = `${b.nama_anak} ${b.nama_ibu} ${b.nik_ibu || ""} ${b.nik_anak || ""} ${b.kode_qr} ${b.dusun || ""} ${b.nama_posyandu || ""}`.toLowerCase();
      return hay.includes(q.toLowerCase());
    });

    const box = document.getElementById("balita-list-box");
    if (filtered.length === 0) {
      box.innerHTML = `<p style="color:var(--text-muted); text-align:center;">Tidak ada data anak yang cocok.</p>`;
      return;
    }

    box.innerHTML = `
      <div class="mobile-card-list">
        ${filtered.map((b) => {
          const is5Plus = Number(b.usia_bulan || 0) >= 60;
          const isDead = Number(b.status_meninggal || 0) === 1;
          const doneIm = Number(b.imunisasi_selesai || 0);
          const totIm = Number(b.imunisasi_total || 0);
          return `
            <div class="record-card ${isDead ? "risti" : ""}">
              <div class="record-card-top">
                <div>
                  <strong>${esc(b.nama_anak)}</strong> (${b.jenis_kelamin}) • Usia <strong>${b.usia_bulan} bln</strong>
                  <div style="font-size:0.84rem; color:var(--text-muted);">Ibu ${esc(b.nama_ibu)} (${esc(b.kode_qr)}) • Tgl Lahir Ibu: <strong>${b.tgl_lahir_ibu ? fmtDate(b.tgl_lahir_ibu) : "-"}</strong> • ${esc(b.nama_posyandu || b.dusun || "-")}</div>
                  <div style="font-size:0.82rem; color:var(--text-muted); margin-top:2px;">
                    NIK Ibu: ${b.nik_ibu ? `<strong>${esc(b.nik_ibu)}</strong>` : `<span style="color:var(--red); font-weight:600;">Belum ada</span>`}
                    • NIK Anak: ${b.nik_anak ? `<strong>${esc(b.nik_anak)}</strong>` : `<span style="color:var(--red); font-weight:600;">Belum ada</span>`}
                  </div>
                  <div style="margin-top:4px; display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                    <span class="badge badge-navy">Imunisasi: ${doneIm}/${totIm}</span>
                    ${isDead
                      ? `<span class="badge badge-red">Meninggal (${fmtDate(b.tgl_meninggal)})</span>`
                      : (is5Plus ? `<span class="badge badge-gold">&ge; 5 Tahun</span>` : "")}
                  </div>
                </div>
              </div>
              <div class="record-card-actions">
                ${!isDead ? `<button class="btn btn-primary btn-sm btn-anak-imun" data-id="${b.id}"><i data-lucide="syringe"></i> Imunisasi (Klaim / WA)</button>` : ""}
                ${(canManageMaster || user.role === "kader_posyandu") ? `<button class="btn btn-outline btn-sm btn-anak-edit" data-id="${b.id}"><i data-lucide="pencil"></i> Edit Profil Balita</button>` : ""}
                ${!isDead && canManageMaster ? `<button class="btn btn-outline btn-sm btn-anak-meninggal" data-id="${b.id}" data-nama="${esc(b.nama_anak)}">Catat Meninggal</button>` : ""}
                ${canManageMaster ? `<button class="btn btn-danger btn-sm btn-anak-hapus" data-id="${b.id}" data-nama="${esc(b.nama_anak)}" data-usia="${b.usia_bulan}"><i data-lucide="trash-2"></i> Hapus</button>` : ""}
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
    refreshIcons();

    box.querySelectorAll(".btn-anak-imun").forEach((btn) => {
      btn.onclick = () => openImunisasiAnakModal(Number(btn.dataset.id), user, () => fetchAndCache(true));
    });
    box.querySelectorAll(".btn-anak-edit").forEach((btn) => {
      btn.onclick = () => {
        const child = cachedList.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (!child) return;
        const posOpts = allPosyanduList.filter((p) => !child.desa_id || Number(p.desa_id) === Number(child.desa_id));
        openModal(`Edit Profil Balita — ${child.nama_anak}`, `
          <form id="form-bidan-edit-anak" class="form-grid cols-2">
            <div class="form-group" style="grid-column:1 / -1;"><label>Nama Lengkap Bayi / Balita *</label><input name="nama_anak" class="form-control" required value="${esc(child.nama_anak)}" /></div>
            <div class="form-group"><label>Jenis Kelamin *</label><select name="jenis_kelamin" class="form-control"><option value="L" ${child.jenis_kelamin === "L" ? "selected" : ""}>Laki-laki</option><option value="P" ${child.jenis_kelamin === "P" ? "selected" : ""}>Perempuan</option></select></div>
            <div class="form-group"><label>Tanggal Lahir *</label><input name="tgl_lahir" type="date" class="form-control" required value="${esc((child.tgl_lahir || "").slice(0, 10))}" /></div>
            <div class="form-group"><label>NIK Anak (opsional)</label><input name="nik_anak" class="form-control" inputmode="numeric" maxlength="16" value="${esc(child.nik_anak || "")}" placeholder="16 digit" /></div>
            <div class="form-group">
              <label>Posyandu Wilayah</label>
              <select name="posyandu_id" class="form-control">
                <option value="">-- Pilih Posyandu --</option>
                ${posOpts.map((p) => `<option value="${p.id}" ${Number(child.posyandu_id) === Number(p.id) ? "selected" : ""}>${esc(p.nama_posyandu)} (${esc(p.dusun)})</option>`).join("")}
              </select>
            </div>
            <div class="form-group"><label>BB Lahir (kg)</label><input name="bb_lahir_kg" type="number" step="0.05" class="form-control" value="${child.bb_lahir_kg ?? ""}" /></div>
            <div class="form-group"><label>PB Lahir (cm)</label><input name="pb_lahir_cm" type="number" step="0.1" class="form-control" value="${child.pb_lahir_cm ?? ""}" /></div>
            <div class="form-group" style="grid-column:1 / -1;"><label>LK Lahir (cm)</label><input name="lk_lahir_cm" type="number" step="0.1" class="form-control" value="${child.lk_lahir_cm ?? ""}" /></div>
            <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary btn-block"><i data-lucide="save"></i> Simpan Profil Balita</button></div>
          </form>
        `);
        document.getElementById("form-bidan-edit-anak").onsubmit = async (e) => {
          e.preventDefault();
          const body = { action: "update_profil", ...Object.fromEntries(new FormData(e.target).entries()) };
          try {
            const res = await apiFetch(`/api/balita/${child.id}`, { method: "PUT", body });
            showToast(res.message, "success");
            closeModal();
            fetchAndCache(true);
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    });
    box.querySelectorAll(".btn-anak-meninggal").forEach((btn) => {
      btn.onclick = () => {
        openModal(`Catat Kematian Anak — ${btn.dataset.nama}`, `
          <div class="alert alert-red">Data anak akan tetap disimpan sebagai arsip kematian (tidak dihapus).</div>
          <form id="form-anak-meninggal" class="form-grid">
            <div class="form-group"><label>Tanggal Meninggal</label><input name="tgl_meninggal" type="date" class="form-control" value="${todayISO()}" required /></div>
            <div class="form-group"><label>Tempat Meninggal (opsional)</label><input name="tempat_meninggal" class="form-control" placeholder="Contoh: Rumah / RS / Puskesmas" /></div>
            <div class="form-group"><label>Keterangan / Penyebab</label><input name="alasan_meninggal" class="form-control" placeholder="Catatan kematian anak" /></div>
            <button type="submit" class="btn btn-danger btn-block">Simpan Data Kematian Anak</button>
          </form>
        `);
        document.getElementById("form-anak-meninggal").onsubmit = async (e) => {
          e.preventDefault();
          try {
            const res = await apiFetch(`/api/balita/${btn.dataset.id}`, {
              method: "PUT",
              body: { action: "catat_meninggal", ...Object.fromEntries(new FormData(e.target).entries()) },
            });
            showToast(res.message, "success");
            closeModal();
            fetchAndCache(true);
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    });
    box.querySelectorAll(".btn-anak-hapus").forEach((btn) => {
      btn.onclick = () => {
        openModal(`Hapus Data Balita — ${btn.dataset.nama}`, `
          <div class="alert alert-red">Hapus permanen data balita <strong>${esc(btn.dataset.nama)}</strong> (usia ${btn.dataset.usia} bulan) beserta riwayat penimbangan dan imunisasinya?</div>
          <div style="display:flex; gap:8px; justify-content:flex-end;">
            <button id="btn-batal-hapus-anak" class="btn btn-outline">Batal</button>
            <button id="btn-ok-hapus-anak" class="btn btn-danger">Ya, Hapus</button>
          </div>
        `);
        document.getElementById("btn-batal-hapus-anak").onclick = closeModal;
        document.getElementById("btn-ok-hapus-anak").onclick = async () => {
          try {
            const res = await apiFetch(`/api/balita/${btn.dataset.id}`, { method: "DELETE" });
            showToast(res.message, "success");
            closeModal();
            fetchAndCache(true);
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    });
  };

  const fetchAndCache = async (forceOnline = false) => {
    const statusEl = document.getElementById("balita-cache-status");
    const ck = getCacheKey();
    const cached = loadPosyanduCache(ck);
    if (cached && !forceOnline) {
      cachedList = cached.data || [];
      statusEl.textContent = `Cache lokal aktif (${cachedList.length} anak).`;
      renderList();
    }
    if (navigator.onLine) {
      try {
        const qs = new URLSearchParams({ cache_mode: "1", ...(filterDesaId ? { desa_id: filterDesaId } : {}) });
        const res = await apiFetch(`/api/balita?${qs}`);
        cachedList = res.data || [];
        savePosyanduCache(ck, cachedList);
        statusEl.textContent = `Tersinkronisasi (${cachedList.length} anak tersimpan di database).`;
        renderList();
      } catch (err) {
        if (!cached) statusEl.textContent = `Gagal memuat: ${err.message}`;
      }
    }
  };

  document.getElementById("balita-search").addEventListener("input", debounce((e) => { q = e.target.value.trim(); renderList(); }, 250));
  const posSel = document.getElementById("balita-filter-pos");
  if (posSel) posSel.onchange = (e) => { filterPosId = e.target.value; renderList(); };
  const desaSel = document.getElementById("balita-filter-desa");
  if (desaSel) {
    desaSel.onchange = (e) => {
      filterDesaId = e.target.value;
      filterPosId = "";
      posyanduList = filterDesaId
        ? allPosyanduList.filter((p) => String(p.desa_id) === filterDesaId)
        : allPosyanduList;
      if (posSel) {
        posSel.innerHTML = `<option value="">Semua Posyandu</option>` +
          posyanduList.map((p) => `<option value="${p.id}">${esc(p.nama_posyandu)}${!filterDesaId && p.nama_desa ? ` (${esc(p.nama_desa)})` : ""}</option>`).join("");
      }
      fetchAndCache(true);
    };
  }
  const btnBroadcast = document.getElementById("btn-broadcast-vaksin");
  if (btnBroadcast) {
    btnBroadcast.onclick = () => openBroadcastVaksinModal(user, { desaId: filterDesaId, posyanduList: allPosyanduList, initialPosId: filterPosId });
  }
  const btnMaster = document.getElementById("btn-master-imun");
  if (btnMaster) btnMaster.onclick = () => openMasterImunisasiModal(user, () => fetchAndCache(true));
  document.getElementById("btn-balita-scan").onclick = () => {
    openQrScannerModal((kode) => {
      document.getElementById("balita-search").value = kode;
      q = kode;
      renderList();
    });
  };
  document.getElementById("btn-balita-excel").onclick = () => {
    exportSingleSheetExcel("Data_Bayi_Balita", user.nama_desa || "Desa", cachedList, todayISO().slice(0, 7));
  };

  fetchAndCache(false);
}


function openBroadcastVaksinModal(user, { desaId = "", posyanduList = [], initialPosId = "" } = {}) {
  const saved = loadSavedVaksinSchedule() || {};
  const defaultTgl = saved.tgl_vaksin && saved.tgl_vaksin >= todayISO() ? saved.tgl_vaksin : todayISO();
  const defaultJam = saved.jam_vaksin || "08.00 - 11.00 WIB";
  const isKader = user.role === "kader_posyandu";
  const defaultPosId = isKader ? String(user.posyandu_id || "") : String(initialPosId || "");
  const defaultLokasi = saved.lokasi_vaksin || (isKader ? (user.nama_posyandu || "Posyandu") : "Posyandu / Balai Desa");

  openModal("Jadwal Vaksin Serentak & Pengingat WA Broadcast", `
    <div class="alert alert-gold">
      <i data-lucide="megaphone"></i>
      <div>Masukkan <strong>1 tanggal pelaksanaan vaksin</strong> dari Puskesmas/Posyandu. Sistem otomatis mencari semua balita yang sudah masuk usia vaksin, lalu menyiapkan <strong>Teks Broadcast 1-Klik Salin</strong> (untuk Grup WA / Daftar Siaran) serta <strong>tombol WA per Ibu</strong>.</div>
    </div>

    <div class="form-grid cols-2 card" style="background:var(--bg); margin-bottom:12px;">
      <div class="form-group">
        <label for="bv-tgl">Tanggal Pelaksanaan Vaksin *</label>
        <input id="bv-tgl" type="date" class="form-control" value="${esc(defaultTgl)}" required />
      </div>
      <div class="form-group">
        <label for="bv-jam">Jam Pelaksanaan</label>
        <input id="bv-jam" class="form-control" value="${esc(defaultJam)}" placeholder="08.00 - 11.00 WIB" />
      </div>
      ${!isKader && posyanduList.length > 0 ? `
        <div class="form-group">
          <label for="bv-pos">Posyandu</label>
          <select id="bv-pos" class="form-control">
            <option value="">Semua Posyandu</option>
            ${posyanduList.map((p) => `<option value="${p.id}" data-nama="${esc(p.nama_posyandu)}" ${String(p.id) === defaultPosId ? "selected" : ""}>${esc(p.nama_posyandu)} (${esc(p.dusun)})</option>`).join("")}
          </select>
        </div>
      ` : ""}
      <div class="form-group">
        <label for="bv-lokasi">Lokasi Pelaksanaan</label>
        <input id="bv-lokasi" class="form-control" value="${esc(defaultLokasi)}" placeholder="Contoh: Posyandu Anggrek" />
      </div>
      <div style="grid-column:1 / -1;">
        <button id="btn-bv-load" type="button" class="btn btn-primary btn-block"><i data-lucide="refresh-cw"></i> Simpan Tanggal &amp; Muat Sasaran Vaksin</button>
      </div>
    </div>

    <div id="bv-result-slot"><p style="color:var(--text-muted);">Memuat daftar sasaran vaksin...</p></div>
  `);

  const posSel = document.getElementById("bv-pos");
  const lokInput = document.getElementById("bv-lokasi");
  if (posSel) {
    posSel.onchange = () => {
      const opt = posSel.options[posSel.selectedIndex];
      const namaPos = opt?.dataset?.nama;
      if (namaPos) lokInput.value = `Posyandu ${namaPos}`;
      loadTargets();
    };
  }

  const loadTargets = async () => {
    const tgl = document.getElementById("bv-tgl").value || todayISO();
    const jam = document.getElementById("bv-jam").value.trim();
    const lokasi = document.getElementById("bv-lokasi").value.trim() || "Posyandu";
    const posId = isKader ? String(user.posyandu_id || "") : (posSel?.value || "");

    const sched = { tgl_vaksin: tgl, jam_vaksin: jam, lokasi_vaksin: lokasi };
    saveVaksinSchedule(sched);

    const slot = document.getElementById("bv-result-slot");
    slot.innerHTML = `<p style="color:var(--text-muted);">Menghitung sasaran vaksin untuk tanggal ${fmtDate(tgl)}...</p>`;

    try {
      const qs = new URLSearchParams({
        tgl_vaksin: tgl,
        ...(desaId ? { desa_id: desaId } : {}),
        ...(posId ? { posyandu_id: posId } : {}),
      });
      const res = await apiFetch(`/api/balita/broadcast-vaksin?${qs}`);
      const list = res.data || [];

      if (list.length === 0) {
        slot.innerHTML = `<div class="alert alert-green">Tidak ada balita yang belum vaksin / jatuh tempo pada tanggal <strong>${fmtDate(tgl)}</strong>.</div>`;
        return;
      }

      const namaBidanRef = list.find((x) => x.nama_bidan_pj)?.nama_bidan_pj || "";
      const sigBroadcast = getBidanSignature(namaBidanRef, user);
      const tglLengkap = fmtDayDate(tgl);

      const broadcastLines = [
        `Assalamu'alaikum Wr. Wb. Ayah & Bunda yang berbahagia,`,
        `Semoga kita semua beserta buah hati tercinta selalu dalam keadaan sehat wal'afiat.`,
        ``,
        `Dengan hangat kami menginformasikan jadwal *IMUNISASI / VAKSINASI BALITA* pada:`,
        ``,
        `📅 *Hari / Tanggal* : ${tglLengkap}`,
        ...(jam ? [`⏰ *Waktu* : ${jam}`] : []),
        `📍 *Tempat* : ${lokasi}`,
        ``,
        `*Daftar Ananda yang Dijadwalkan Vaksin (${list.length} Anak):*`,
        ...list.map((a, idx) => {
          const vNames = a.vaksin_list.map((v) => v.jenis_vaksin).join(", ");
          return `${idx + 1}. *${a.nama_anak}* (${a.usia_bulan} bln) — Bunda ${a.nama_ibu}\n    ↳ Vaksin: _${vNames}_`;
        }),
        ``,
        `Mohon kehadirannya dan jangan lupa membawa *Buku KIA (Pink)* ya Bunda. Apabila ananda sedang kurang sehat atau ada kendala hadir, silakan kabari kami terlebih dahulu.`,
        ``,
        `Terima kasih atas perhatian dan kerja samanya.`,
        `Salam hangat,`,
        `*${sigBroadcast}*`,
      ];
      const broadcastText = broadcastLines.join("\n");
      const waGroupShareUrl = `https://wa.me/?text=${encodeURIComponent(broadcastText)}`;

      slot.innerHTML = `
        <div class="card" style="background:var(--gold-soft); border-color:var(--gold-border); margin-bottom:12px;">
          <div style="font-weight:700; color:var(--navy); margin-bottom:6px;">
            Pengumuman Broadcast Siap Kirim (${list.length} Balita Sasaran)
          </div>
          <textarea id="bv-broadcast-text" class="form-control" rows="6" readonly style="font-size:0.84rem; background:#fff;">${esc(broadcastText)}</textarea>
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
            <button id="btn-bv-copy" type="button" class="btn btn-primary btn-sm"><i data-lucide="copy"></i> Salin Teks Broadcast (1-Klik)</button>
            <a href="${waGroupShareUrl}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="send"></i> Buka di WhatsApp (Grup / Siaran)</a>
          </div>
        </div>

        <h4 style="margin:8px 0; color:var(--navy);">Kirim Pengingat WA per Ibu (${list.length} Balita)</h4>
        <div class="mobile-card-list">
          ${list.map((a) => {
            const vNames = a.vaksin_list.map((v) => v.jenis_vaksin).join(", ");
            const sigIbu = getBidanSignature(a.nama_bidan_pj, user);
            const msgIbu = [
              `Assalamu'alaikum Wr. Wb. Bunda *${a.nama_ibu}* yang berbahagia,`,
              `Semoga Bunda dan ananda *${a.nama_anak}* selalu sehat dan ceria.`,
              ``,
              `Kami ingin mengingatkan jadwal imunisasi untuk ananda:`,
              `• *Nama Anak* : ${a.nama_anak} (${a.usia_bulan} bln)`,
              `• *Jenis Vaksin* : ${vNames}`,
              `• *Hari / Tanggal* : ${tglLengkap}`,
              ...(jam ? [`• *Waktu* : ${jam}`] : []),
              `• *Tempat* : ${lokasi}`,
              ``,
              `Jangan lupa membawa *Buku KIA (Pink)* ya Bunda. Sampai jumpa di lokasi!`,
              ``,
              `Salam hangat,`,
              `*${sigIbu}*`,
            ].join("\n");
            const msgTitip = [
              `Assalamu'alaikum Wr. Wb. Ibu Kader ${a.nama_kader_pj || ""},`,
              `Semoga Ibu selalu sehat.`,
              ``,
              `Mohon bantuan titip sampaikan jadwal imunisasi kepada *Ibu ${a.nama_ibu}* (${a.kode_qr}):`,
              `• *Nama Anak* : ${a.nama_anak} (${a.usia_bulan} bln)`,
              `• *Jenis Vaksin* : ${vNames}`,
              `• *Hari / Tanggal* : ${tglLengkap}`,
              ...(jam ? [`• *Waktu* : ${jam}`] : []),
              `• *Tempat* : ${lokasi}`,
              ``,
              `Mohon diingatkan membawa *Buku KIA (Pink)* ya Bu. Terima kasih banyak atas bantuannya.`,
              ``,
              `Salam hangat,`,
              `*${sigIbu}*`,
            ].join("\n");
            const waLink = a.tipe_kontak === "kader"
              ? buildWaLink(a.no_wa_kader, msgTitip)
              : buildWaLink(a.no_wa, msgIbu);
            return `
              <div class="record-card kuning">
                <div class="record-card-top">
                  <div>
                    <strong>${esc(a.nama_anak)}</strong> (${a.usia_bulan} bln) • Ibu ${esc(a.nama_ibu)}
                    <div style="font-size:0.82rem; color:var(--navy); margin-top:2px;">Vaksin: <strong>${esc(vNames)}</strong></div>
                    <small style="color:var(--text-muted);">${esc(a.nama_posyandu)} • Kontak: ${esc(a.tipe_kontak)}</small>
                  </div>
                  ${waLink
                    ? `<a href="${waLink}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="send"></i> ${a.tipe_kontak === "kader" ? "Titip Kader" : "WA Ibu"}</a>`
                    : `<span class="badge badge-red">No WA Kosong</span>`}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `;
      refreshIcons();

      document.getElementById("btn-bv-copy").onclick = async () => {
        try {
          await navigator.clipboard.writeText(broadcastText);
          showToast("Teks broadcast tersalin! Silakan Paste ke Grup WA atau Daftar Siaran.", "success");
        } catch {
          const ta = document.getElementById("bv-broadcast-text");
          if (ta) { ta.select(); document.execCommand("copy"); }
          showToast("Teks broadcast tersalin!", "success");
        }
      };
    } catch (err) {
      slot.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
    }
  };

  document.getElementById("btn-bv-load").onclick = loadTargets;
  document.getElementById("bv-tgl").onchange = loadTargets;
  loadTargets();
}
