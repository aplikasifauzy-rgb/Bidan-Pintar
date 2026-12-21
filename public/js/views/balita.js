import { apiFetch, loadPosyanduCache, savePosyanduCache } from "../api.js";
import { exportSingleSheetExcel } from "../excel.js";
import { openQrScannerModal } from "../qr.js";
import { closeModal, debounce, esc, fmtDate, openModal, refreshIcons, showToast, todayISO } from "../utils.js";
import { openDaftarKilatModal } from "./bidan.js";

export async function renderBalitaView(container, user, { initialPosyanduId = "" } = {}) {
  let cachedList = [];
  let posyanduList = [];
  let q = "";
  let filterPosId = initialPosyanduId ? String(initialPosyanduId) : "";
  const cacheKey = `balita_desa_${user.desa_id || "all"}_pos_${user.posyandu_id || "all"}`;
  const canManageAnak = ["super_admin", "bidan_desa"].includes(user.role);
  const canRegister = ["super_admin", "bidan_desa", "kader_posyandu"].includes(user.role);

  if (user.role !== "kader_posyandu") {
    try {
      const pRes = await apiFetch(`/api/master/posyandu?desa_id=${user.desa_id || ""}`);
      posyanduList = pRes.data || [];
    } catch {}
  }

  container.innerHTML = `
    <div class="toolbar">
      <div>
        <h2 style="margin:0; color:var(--navy);">Data Bayi &amp; Balita (Arsip &amp; Status)</h2>
        <small style="color:var(--text-muted);" id="balita-cache-status">Memuat data anak...</small>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="btn-balita-scan" class="btn btn-accent btn-sm"><i data-lucide="qr-code"></i> Scan QR Ibu</button>
        <button id="btn-balita-sync" class="btn btn-outline btn-sm"><i data-lucide="refresh-cw"></i> Segarkan</button>
        ${canRegister ? `<button id="btn-balita-zero-hp" class="btn btn-primary btn-sm"><i data-lucide="user-plus"></i> Daftar Kilat</button>` : ""}
        <button id="btn-balita-excel" class="btn btn-excel btn-sm"><i data-lucide="file-spreadsheet"></i> Unduh Excel</button>
      </div>
    </div>

    <div class="card">
      <div class="toolbar" style="margin-bottom:10px;">
        <input id="balita-search" class="form-control" style="max-width:300px;" placeholder="Cari Nama Anak / Ibu / Kode QR..." />
        ${posyanduList.length > 0 ? `
          <select id="balita-filter-pos" class="form-control" style="max-width:220px;">
            <option value="">Semua Posyandu</option>
            ${posyanduList.map((p) => `<option value="${p.id}" ${String(p.id) === filterPosId ? "selected" : ""}>${esc(p.nama_posyandu)}</option>`).join("")}
          </select>
        ` : ""}
      </div>
      <div id="balita-list-box">Memuat data anak...</div>
    </div>
  `;
  refreshIcons();

  const renderList = () => {
    const filtered = cachedList.filter((b) => {
      if (filterPosId && String(b.posyandu_id || "") !== filterPosId) return false;
      if (!q) return true;
      const hay = `${b.nama_anak} ${b.nama_ibu} ${b.kode_qr} ${b.dusun || ""} ${b.nama_posyandu || ""}`.toLowerCase();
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
          return `
            <div class="record-card ${isDead ? "risti" : ""}">
              <div class="record-card-top">
                <div>
                  <strong>${esc(b.nama_anak)}</strong> (${b.jenis_kelamin}) • Usia <strong>${b.usia_bulan} bln</strong>
                  <div style="font-size:0.84rem; color:var(--text-muted);">Ibu ${esc(b.nama_ibu)} (${esc(b.kode_qr)}) • ${esc(b.nama_posyandu || b.dusun || "-")}</div>
                </div>
                ${isDead
                  ? `<span class="badge badge-red">Meninggal (${fmtDate(b.tgl_meninggal)})</span>`
                  : (is5Plus ? `<span class="badge badge-gold">&ge; 5 Tahun</span>` : `<span class="badge badge-green">Terpantau</span>`)}
              </div>
              <div class="record-card-actions">
                ${canManageAnak && !isDead ? `<button class="btn btn-outline btn-sm btn-anak-meninggal" data-id="${b.id}" data-nama="${esc(b.nama_anak)}">Catat Meninggal</button>` : ""}
                ${canManageAnak && is5Plus ? `<button class="btn btn-danger btn-sm btn-anak-hapus" data-id="${b.id}" data-nama="${esc(b.nama_anak)}" data-usia="${b.usia_bulan}">Hapus Data (&ge;5 Thn)</button>` : ""}
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
    refreshIcons();

    box.querySelectorAll(".btn-anak-meninggal").forEach((btn) => {
      btn.onclick = () => {
        openModal(`Catat Kematian Anak — ${btn.dataset.nama}`, `
          <div class="alert alert-red">Data anak akan tetap disimpan sebagai arsip kematian (tidak dihapus).</div>
          <form id="form-anak-meninggal" class="form-grid">
            <div class="form-group"><label>Tanggal Meninggal</label><input name="tgl_meninggal" type="date" class="form-control" value="${todayISO()}" required /></div>
            <div class="form-group"><label>Keterangan</label><input name="alasan_meninggal" class="form-control" placeholder="Catatan kematian anak" /></div>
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
        openModal(`Hapus Data Anak (&ge; 5 Tahun)`, `
          <div class="alert alert-gold">Anak <strong>${esc(btn.dataset.nama)}</strong> berusia <strong>${btn.dataset.usia} bulan</strong> (&ge; 5 tahun). Hapus data ini?</div>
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
    const cached = loadPosyanduCache(cacheKey);
    if (cached && !forceOnline) {
      cachedList = cached.data || [];
      statusEl.textContent = `Cache lokal aktif (${cachedList.length} anak).`;
      renderList();
    }
    if (navigator.onLine) {
      try {
        const res = await apiFetch("/api/balita?cache_mode=1");
        cachedList = res.data || [];
        savePosyanduCache(cacheKey, cachedList);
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
  document.getElementById("btn-balita-sync").onclick = () => fetchAndCache(true);
  const btnZeroHp = document.getElementById("btn-balita-zero-hp");
  if (btnZeroHp) btnZeroHp.onclick = () => openDaftarKilatModal(user, () => fetchAndCache(true));
  document.getElementById("btn-balita-scan").onclick = () => {
    openQrScannerModal((kode) => {
      document.getElementById("balita-search").value = kode;
      q = kode;
      renderList();
    });
  };
  document.getElementById("btn-balita-excel").onclick = () => {
    exportSingleSheetExcel("Data_Bayi_Balita", user.nama_desa || "Semua_Desa", cachedList, todayISO().slice(0, 7));
  };

  fetchAndCache(false);
}
