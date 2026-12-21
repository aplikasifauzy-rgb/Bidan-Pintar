import { apiFetch } from "../api.js";
import { buildWaLink, closeModal, esc, openModal, refreshIcons, showToast } from "../utils.js";

export async function renderPosyanduView(container, user, { onNavigateFiltered }) {
  container.innerHTML = `<div class="card">Memuat daftar Posyandu Desa ${esc(user.nama_desa || "")}...</div>`;
  try {
    const res = await apiFetch(`/api/master/posyandu?desa_id=${user.desa_id || ""}`);
    const list = res.data || [];

    const totBumil = list.reduce((s, p) => s + Number(p.jml_ibu_hamil || 0), 0);
    const totNifas = list.reduce((s, p) => s + Number(p.jml_ibu_nifas || 0), 0);
    const totBalita = list.reduce((s, p) => s + Number(p.jml_balita || 0), 0);

    container.innerHTML = `
      <div class="toolbar">
        <div>
          <h2 style="margin:0; color:var(--navy);">Kelola Posyandu — Desa ${esc(user.nama_desa || "Wilayah Anda")}</h2>
          <small style="color:var(--text-muted);">Setiap Ibu Hamil didaftarkan ke Posyandu dan otomatis terpantau hingga menjadi Balita (0–5 Thn)</small>
        </div>
        <button id="btn-new-posyandu" class="btn btn-primary">
          <i data-lucide="plus-circle"></i> Buat Posyandu Baru
        </button>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card"><div class="icon-badge navy"><i data-lucide="map-pin"></i></div><div><div class="kpi-value">${list.length}</div><div class="kpi-label">Total Posyandu</div></div></div>
        <div class="kpi-card"><div class="icon-badge gold"><i data-lucide="heart-handshake"></i></div><div><div class="kpi-value">${totBumil}</div><div class="kpi-label">Ibu Hamil Terdaftar</div></div></div>
        <div class="kpi-card"><div class="icon-badge red"><i data-lucide="heart-pulse"></i></div><div><div class="kpi-value">${totNifas}</div><div class="kpi-label">Ibu Nifas</div></div></div>
        <div class="kpi-card"><div class="icon-badge green"><i data-lucide="baby"></i></div><div><div class="kpi-value">${totBalita}</div><div class="kpi-label">Balita Terpantau</div></div></div>
      </div>

      ${list.length === 0 ? `
        <div class="alert alert-gold">Belum ada Posyandu di desa ini. Klik <strong>Buat Posyandu Baru</strong> di atas untuk memulai.</div>
      ` : `
        <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap:14px;">
          ${list.map((p) => {
            const waKader = buildWaLink(p.no_wa_kader, `Halo Ibu Kader ${p.nama_kader_pj || ""} (${p.nama_posyandu}), mohon koordinasi jadwal Posyandu.`);
            return `
              <div class="card" style="margin-bottom:0; display:flex; flex-direction:column; gap:10px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                  <div>
                    <h3 style="margin:0; color:var(--navy);">${esc(p.nama_posyandu)}</h3>
                    <small style="color:var(--text-muted);">${esc(p.dusun)} • ${esc(p.jadwal_rutin || "Jadwal belum diatur")}</small>
                  </div>
                  <button class="icon-btn btn-edit-pos" data-id="${p.id}" title="Edit Posyandu"><i data-lucide="pencil"></i></button>
                </div>

                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  <span class="badge badge-gold">${p.jml_ibu_hamil || 0} Ibu Hamil</span>
                  <span class="badge badge-navy">${p.jml_ibu_nifas || 0} Nifas</span>
                  <span class="badge badge-green">${p.jml_balita || 0} Balita</span>
                </div>

                <div style="font-size:0.86rem; color:var(--text-muted);">
                  Kader PJ: <strong>${esc(p.nama_kader_pj || "-")}</strong> (${esc(p.no_wa_kader || "-")})
                </div>

                <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:auto; padding-top:6px; border-top:1px solid var(--border);">
                  <button class="btn btn-primary btn-sm btn-go-ibu" data-id="${p.id}">Lihat Ibu Hamil</button>
                  <button class="btn btn-outline btn-sm btn-go-balita" data-id="${p.id}">Lihat Balita</button>
                  ${waKader ? `<a href="${waKader}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="message-circle"></i> WA Kader</a>` : ""}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `}
    `;

    refreshIcons();

    document.getElementById("btn-new-posyandu").onclick = () => openPosyanduFormModal(null, user, () => renderPosyanduView(container, user, { onNavigateFiltered }));
    container.querySelectorAll(".btn-edit-pos").forEach((b) => {
      b.onclick = () => {
        const item = list.find((x) => x.id === Number(b.dataset.id));
        if (item) openPosyanduFormModal(item, user, () => renderPosyanduView(container, user, { onNavigateFiltered }));
      };
    });
    container.querySelectorAll(".btn-go-ibu").forEach((b) => {
      b.onclick = () => onNavigateFiltered("ibu", Number(b.dataset.id));
    });
    container.querySelectorAll(".btn-go-balita").forEach((b) => {
      b.onclick = () => onNavigateFiltered("balita", Number(b.dataset.id));
    });
  } catch (err) {
    container.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
  }
}

function openPosyanduFormModal(existing, user, onSaved) {
  const isEdit = Boolean(existing);
  openModal(isEdit ? `Edit ${existing.nama_posyandu}` : "Buat Posyandu Baru", `
    <form id="form-bidan-posyandu" class="form-grid">
      <div class="form-group">
        <label>Nama Posyandu *</label>
        <input name="nama_posyandu" class="form-control" required value="${esc(existing?.nama_posyandu || "")}" placeholder="Contoh: Posyandu Melati 5" />
      </div>
      <div class="form-group">
        <label>Nama Dusun / Wilayah *</label>
        <input name="dusun" class="form-control" required value="${esc(existing?.dusun || "")}" placeholder="Contoh: Dusun Kliwon" />
      </div>
      <div class="form-group">
        <label>Jadwal Rutin Bulanan</label>
        <input name="jadwal_rutin" class="form-control" value="${esc(existing?.jadwal_rutin || "")}" placeholder="Contoh: Tanggal 12 setiap bulan" />
      </div>
      <div class="form-group">
        <label>Nama Kader Penanggung Jawab</label>
        <input name="nama_kader_pj" class="form-control" value="${esc(existing?.nama_kader_pj || "")}" placeholder="Contoh: Ibu Kartini" />
      </div>
      <div class="form-group">
        <label>No. WA Kader PJ (untuk Rekap Titip Pesan Zero-HP)</label>
        <input name="no_wa_kader" class="form-control" inputmode="tel" value="${esc(existing?.no_wa_kader || "")}" placeholder="08xxxxxxxxxx" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">${isEdit ? "Simpan Perubahan" : "Buat Posyandu"}</button>
    </form>
  `);

  document.getElementById("form-bidan-posyandu").onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      if (isEdit) {
        await apiFetch("/api/master/posyandu", { method: "PUT", body: { id: existing.id, ...body } });
        showToast("Posyandu berhasil diperbarui.", "success");
      } else {
        await apiFetch("/api/master/posyandu", { method: "POST", body: { desa_id: user.desa_id, ...body } });
        showToast("Posyandu baru berhasil dibuat!", "success");
      }
      closeModal();
      if (onSaved) onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  };
}
