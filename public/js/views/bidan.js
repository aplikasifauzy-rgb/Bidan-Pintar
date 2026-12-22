import { apiFetch } from "../api.js";
import { exportSingleSheetExcel } from "../excel.js";
import { openQrScannerModal, printQrStickers } from "../qr.js";
import {
  buildReminderWaLink,
  buildTitipKaderWaLink,
  buildWaLink,
  calcHPLClient,
  closeModal,
  debounce,
  esc,
  fmtDate,
  openModal,
  refreshIcons,
  showToast,
  todayISO,
} from "../utils.js";

// A. DASHBOARD RADAR PRIORITAS HARI INI
export async function renderRadarView(container, user) {
  container.innerHTML = `<div class="card">Memuat Radar Prioritas Hari Ini...</div>`;
  try {
    const data = await apiFetch("/api/dashboard/radar");
    const { kpi, zona_merah, zona_kuning, titip_pesan_kader } = data;

    container.innerHTML = `
      <div class="toolbar">
        <div>
          <h2 style="margin:0; color:var(--navy);">Radar Prioritas Hari Ini</h2>
          <small style="color:var(--text-muted);">${esc(user.role === "kader_posyandu" ? (user.nama_posyandu || user.nama_desa || "Posyandu") : (user.nama_desa || "Semua Wilayah"))} • ${fmtDate(data.today)}</small>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button id="btn-radar-scan" class="btn btn-accent">
            <i data-lucide="qr-code"></i> Scan QR Buku KIA
          </button>
          ${user.role !== "bidan_koordinator" ? `
          <button id="btn-radar-kilat" class="btn btn-primary">
            <i data-lucide="zap"></i> Daftar Kilat
          </button>` : ""}
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="icon-badge navy"><i data-lucide="users"></i></div>
          <div><div class="kpi-value">${kpi.ibu_hamil_aktif}</div><div class="kpi-label">Ibu Hamil Aktif</div></div>
        </div>
        <div class="kpi-card">
          <div class="icon-badge red"><i data-lucide="alert-octagon"></i></div>
          <div><div class="kpi-value" style="color:var(--red);">${kpi.ibu_risti}</div><div class="kpi-label">Risti / HPL &le; 14h</div></div>
        </div>
        <div class="kpi-card">
          <div class="icon-badge gold"><i data-lucide="user-check"></i></div>
          <div><div class="kpi-value">${kpi.menunggu_verifikasi}</div><div class="kpi-label">Antrean Verifikasi</div></div>
        </div>
        <div class="kpi-card">
          <div class="icon-badge green"><i data-lucide="baby"></i></div>
          <div><div class="kpi-value">${kpi.balita_aktif}</div><div class="kpi-label">Bayi &amp; Balita</div></div>
        </div>
      </div>

      <!-- ZONA MERAH -->
      <div class="card" style="border-top:4px solid var(--red);">
        <div class="card-header">
          <h3 class="card-title" style="color:var(--red);">
            <span class="icon-badge red"><i data-lucide="siren"></i></span>
            ZONA MERAH — Risti, Keluhan Bahaya &amp; HPL &le; 14 Hari
          </h3>
        </div>

        ${zona_merah.keluhan.length > 0 ? `
          <h4 style="margin:0 0 8px; color:var(--red);">Keluhan Warga Belum Selesai (${zona_merah.keluhan.length})</h4>
          <div class="mobile-card-list" style="margin-bottom:14px;">
            ${zona_merah.keluhan.map((k) => {
              const wa = buildWaLink(k.no_wa || k.no_wa_kader, `Halo Ibu ${k.nama_lengkap}, saya Bidan menindaklanjuti keluhan Anda: "${k.isi_keluhan}".`);
              return `
                <div class="record-card risti">
                  <div class="record-card-top">
                    <div>
                      <strong>${esc(k.nama_lengkap)}</strong> <span class="badge badge-navy">${esc(k.kode_qr)}</span>
                      <div style="font-size:0.84rem; color:var(--text-muted);">${esc(k.dusun || "-")}</div>
                    </div>
                    <span class="badge badge-red">${esc(k.tingkat.toUpperCase())}</span>
                  </div>
                  <div>${esc(k.isi_keluhan)}</div>
                  <div class="record-card-actions">
                    ${["super_admin", "bidan_desa"].includes(user.role) ? `<button class="btn btn-primary btn-sm btn-jawab-keluhan" data-id="${k.id}" data-nama="${esc(k.nama_lengkap)}">Tindak Lanjuti</button>` : ""}
                    ${wa ? `<a href="${wa}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="message-circle"></i> WA</a>` : ""}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        ` : ""}

        <h4 style="margin:0 0 8px; color:var(--navy);">Ibu Hamil Risti &amp; HPL Dekat (${zona_merah.risti_hpl.length})</h4>
        ${zona_merah.risti_hpl.length === 0 ? `<p style="color:var(--text-muted); margin:0;">Tidak ada pasien di Zona Merah saat ini.</p>` : `
          <div class="mobile-card-list">
            ${zona_merah.risti_hpl.map((r) => {
              const wa = buildReminderWaLink({ ...r, jenis_jadwal: "pemantauan Risti / persiapan persalinan" });
              return `
                <div class="record-card risti">
                  <div class="record-card-top">
                    <div>
                      <strong>${esc(r.nama_lengkap)}</strong> <span class="badge badge-navy">${esc(r.kode_qr)}</span>
                      <div style="font-size:0.84rem; color:var(--text-muted);">${esc(r.dusun || "-")} • UK ${r.usia_kehamilan_minggu} mg • HPL ${fmtDate(r.hpl)}</div>
                    </div>
                    <span class="badge badge-red">RISTI</span>
                  </div>
                  <div style="font-size:0.86rem; color:var(--red); font-weight:600;">${esc(r.faktor_risti || "HPL <= 14 hari")}</div>
                  <div class="record-card-actions">
                    <button class="btn btn-primary btn-sm btn-open-detail" data-id="${r.ibu_id}">Buka Rekam KIA</button>
                    ${wa ? `<a href="${wa}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="message-circle"></i> Hubungi WA</a>` : ""}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `}
      </div>

      <!-- ZONA KUNING -->
      <div class="card" style="border-top:4px solid var(--gold);">
        <div class="card-header">
          <h3 class="card-title">
            <span class="icon-badge gold"><i data-lucide="calendar-clock"></i></span>
            ZONA KUNING — Jadwal Jatuh Tempo Minggu Ini (${zona_kuning.length})
          </h3>
        </div>
        ${zona_kuning.length === 0 ? `<p style="color:var(--text-muted); margin:0;">Semua jadwal minggu ini aman terkendali.</p>` : `
          <div class="mobile-card-list">
            ${zona_kuning.map((z) => {
              const wa = buildReminderWaLink(z);
              return `
                <div class="record-card kuning">
                  <div class="record-card-top">
                    <div>
                      <strong>${esc(z.nama_lengkap)}</strong> <span class="badge badge-navy">${esc(z.kode_qr)}</span>
                      <div style="font-size:0.85rem; color:var(--text-muted);">${esc(z.jenis_jadwal)} • Jatuh tempo: <strong>${fmtDate(z.tgl_jatuh_tempo)}</strong></div>
                    </div>
                    <span class="badge badge-gold">${esc(z.tipe_kontak)}</span>
                  </div>
                  <div class="record-card-actions">
                    <button class="btn btn-outline btn-sm btn-open-detail" data-id="${z.ibu_id}">Detail</button>
                    ${wa ? `<a href="${wa}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="send"></i> Kirim Pengingat WA</a>` : `<span class="badge badge-gold">Titip Kader</span>`}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `}
      </div>

      <!-- REKAP TITIP PESAN PER KADER (SOLUSI ZERO-HP) -->
      ${titip_pesan_kader.length > 0 ? `
        <div class="card" style="background:var(--gold-soft); border-color:var(--gold-border);">
          <div class="card-header">
            <h3 class="card-title">
              <span class="icon-badge navy"><i data-lucide="megaphone"></i></span>
              Rekap Titip Pesan WA per Kader (Warga Tanpa HP)
            </h3>
          </div>
          <div class="mobile-card-list">
            ${titip_pesan_kader.map((g) => {
              const waKader = buildTitipKaderWaLink(g);
              return `
                <div class="record-card">
                  <div class="record-card-top">
                    <div>
                      <strong>${esc(g.nama_posyandu)} (${esc(g.dusun)})</strong>
                      <div style="font-size:0.84rem; color:var(--text-muted);">Kader: ${esc(g.nama_kader_pj)} • ${g.daftar_warga.length} warga tanpa HP jatuh tempo</div>
                    </div>
                    ${waKader ? `<a href="${waKader}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="send"></i> Kirim Rekap ke Kader</a>` : `<span class="badge badge-red">No WA Kader Kosong</span>`}
                  </div>
                  <ul style="margin:4px 0 0 18px; padding:0; font-size:0.85rem;">
                    ${g.daftar_warga.map((w) => `<li>Ibu ${esc(w.nama_lengkap)} (${esc(w.kode_qr)}) — ${esc(w.jenis_jadwal)} (${fmtDate(w.tgl_jatuh_tempo)})</li>`).join("")}
                  </ul>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      ` : ""}
    `;

    refreshIcons();

    document.getElementById("btn-radar-scan").onclick = () => {
      openQrScannerModal(async (kode) => {
        try {
          const res = await apiFetch(`/api/ibu/qr?kode=${encodeURIComponent(kode)}`);
          openIbuDetailModal(res.ibu.id, user, () => renderRadarView(container, user));
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    };

    const btnRadarKilat = document.getElementById("btn-radar-kilat");
    if (btnRadarKilat) btnRadarKilat.onclick = () => {
      openDaftarKilatModal(user, () => renderRadarView(container, user));
    };

    container.querySelectorAll(".btn-open-detail").forEach((b) => {
      b.onclick = () => openIbuDetailModal(Number(b.dataset.id), user, () => renderRadarView(container, user));
    });

    container.querySelectorAll(".btn-jawab-keluhan").forEach((b) => {
      b.onclick = () => {
        openModal(`Tindak Lanjut Keluhan — Ibu ${b.dataset.nama}`, `
          <form id="form-tindak-keluhan" class="form-grid">
            <div class="form-group">
              <label>Status</label>
              <select name="status" class="form-control">
                <option value="ditindaklanjuti">Sedang Ditindaklanjuti</option>
                <option value="selesai">Selesai</option>
              </select>
            </div>
            <div class="form-group">
              <label>Balasan / Instruksi Bidan (terlihat di HP Warga)</label>
              <textarea name="balasan_bidan" class="form-control" required placeholder="Contoh: Segera datang ke PMB pagi ini untuk cek tensi..."></textarea>
            </div>
            <button type="submit" class="btn btn-primary btn-block">Simpan Tindak Lanjut</button>
          </form>
        `);
        document.getElementById("form-tindak-keluhan").onsubmit = async (e) => {
          e.preventDefault();
          const body = { id: Number(b.dataset.id), ...Object.fromEntries(new FormData(e.target).entries()) };
          try {
            await apiFetch("/api/keluhan", { method: "PUT", body });
            showToast("Tindak lanjut tersimpan.", "success");
            closeModal();
            renderRadarView(container, user);
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    });
  } catch (err) {
    container.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
  }
}

// B. MENU IBU HAMIL & KOHORT + VERIFIKASI + CETAK STIKER QR
export async function renderIbuHamilView(container, user, { initialPosyanduId = "" } = {}) {
  let state = { page: 1, q: "", status_verifikasi: "", risti: "", posyandu_id: initialPosyanduId ? String(initialPosyanduId) : "" };
  let posList = [];
  try {
    const pRes = await apiFetch(`/api/master/posyandu?desa_id=${user.desa_id || ""}`);
    posList = pRes.data || [];
  } catch {}
  let lastRows = [];

  container.innerHTML = `
    <div class="toolbar">
      <div>
        <h2 style="margin:0; color:var(--navy);">${user.role === "kader_posyandu" ? `Pantau Ibu Hamil — ${esc(user.nama_posyandu || "Posyandu Anda")}` : "Kohort Ibu &amp; Kehamilan"}</h2>
        <small style="color:var(--text-muted);">${user.role === "kader_posyandu" ? "Bantu Bidan mendaftarkan &amp; memantau kondisi ibu hamil di Posyandu Anda" : "Kelola verifikasi warga, pemeriksaan ANC, QR Buku KIA &amp; pindah domisili"}</small>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="btn-ibu-scan" class="btn btn-accent btn-sm"><i data-lucide="qr-code"></i> Scan QR</button>
        <button id="btn-ibu-print-qr" class="btn btn-outline btn-sm"><i data-lucide="printer"></i> Cetak Stiker QR (A4)</button>
        ${user.role !== "bidan_koordinator" ? `<button id="btn-ibu-kilat" class="btn btn-primary btn-sm"><i data-lucide="zap"></i> Daftar Kilat</button>` : ""}
        <button id="btn-ibu-excel" class="btn btn-excel btn-sm"><i data-lucide="file-spreadsheet"></i> Unduh Excel</button>
      </div>
    </div>

    <div class="card">
      <div class="toolbar" style="margin-bottom:10px;">
        <input id="ibu-search" class="form-control" style="max-width:300px;" placeholder="Cari Nama / NIK / Kode QR / Dusun..." />
        <div class="toolbar-group" style="justify-content:flex-end;">
          <select id="ibu-filter-pos" class="form-control ${user.role === 'kader_posyandu' ? 'hidden' : ''}" style="max-width:190px;">
            <option value="">Semua Posyandu</option>
            ${posList.map((p) => `<option value="${p.id}" ${String(p.id) === state.posyandu_id ? "selected" : ""}>${esc(p.nama_posyandu)}</option>`).join("")}
          </select>
          <select id="ibu-filter-verif" class="form-control" style="max-width:190px;">
            <option value="">Semua Verifikasi</option>
            <option value="menunggu">Menunggu Verifikasi</option>
            <option value="terverifikasi">Terverifikasi</option>
          </select>
          <select id="ibu-filter-risti" class="form-control" style="max-width:170px;">
            <option value="">Semua Status</option>
            <option value="1">Hanya Risti</option>
          </select>
        </div>
      </div>
      <div id="ibu-list-container">Memuat data...</div>
      <div id="ibu-pagination" style="display:flex; justify-content:space-between; align-items:center; margin-top:12px;"></div>
    </div>
  `;
  refreshIcons();

  const loadList = async () => {
    const qs = new URLSearchParams({
      page: String(state.page),
      limit: "30",
      ...(state.q ? { q: state.q } : {}),
      ...(state.status_verifikasi ? { status_verifikasi: state.status_verifikasi } : {}),
      ...(state.risti ? { risti: state.risti } : {}),
      ...(state.posyandu_id ? { posyandu_id: state.posyandu_id } : {}),
    });
    const listBox = document.getElementById("ibu-list-container");
    listBox.innerHTML = "Memuat data...";
    try {
      const res = await apiFetch(`/api/ibu?${qs}`);
      lastRows = res.data || [];
      const pag = res.pagination;

      if (lastRows.length === 0) {
        listBox.innerHTML = `<p style="color:var(--text-muted); text-align:center;">Tidak ada data ibu yang cocok.</p>`;
      } else {
        listBox.innerHTML = `
          <!-- Desktop Table -->
          <div class="table-wrap desktop-only">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Kode QR &amp; Nama</th>
                  <th>NIK &amp; Alamat</th>
                  <th>Status KIA / UK</th>
                  <th>Kontak</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${lastRows.map((r) => `
                  <tr>
                    <td><strong>${esc(r.nama_lengkap)}</strong><br><span class="badge badge-navy">${esc(r.kode_qr)}</span></td>
                    <td>${esc(r.nik || "(Belum diisi)")}<br><small>Lahir: <strong>${fmtDate(r.tgl_lahir)}</strong> • ${esc(r.dusun || "-")}</small></td>
                    <td>${r.hpht ? `UK ${r.usia_kehamilan_minggu} mg<br><small>HPL ${fmtDate(r.hpl)}</small>` : esc(r.status_kia)}</td>
                    <td><span class="badge badge-gold">${esc(r.tipe_kontak)}</span><br><small>${esc(r.no_wa || r.no_wa_kader || "-")}</small></td>
                    <td>
                      ${r.status_verifikasi === "menunggu" ? `<span class="badge badge-gold">Menunggu Verif</span>` : ""}
                      ${Number(r.status_meninggal) === 1 ? `<span class="badge badge-red">Meninggal</span>` : (r.is_risti ? `<span class="badge badge-red">RISTI</span>` : `<span class="badge badge-green">Aman</span>`)}
                    </td>
                    <td>
                      <button class="btn btn-primary btn-sm btn-open-detail" data-id="${r.id}">Detail / ANC</button>
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>

          <!-- Mobile Card List -->
          <div class="mobile-card-list mobile-only">
            ${lastRows.map((r) => `
              <div class="record-card ${r.is_risti ? "risti" : ""}">
                <div class="record-card-top">
                  <div>
                    <strong>${esc(r.nama_lengkap)}</strong> <span class="badge badge-navy">${esc(r.kode_qr)}</span>
                    <div style="font-size:0.82rem; color:var(--text-muted);">NIK: <strong>${esc(r.nik || "-")}</strong> • Lahir: <strong>${fmtDate(r.tgl_lahir)}</strong></div>
                    <div style="font-size:0.84rem; color:var(--text-muted);">${esc(r.dusun || "-")} • ${r.hpht ? `UK ${r.usia_kehamilan_minggu} mg (HPL ${fmtDate(r.hpl)})` : esc(r.status_kia)}</div>
                  </div>
                  ${Number(r.status_meninggal) === 1 ? `<span class="badge badge-red">Meninggal</span>` : (r.is_risti ? `<span class="badge badge-red">RISTI</span>` : `<span class="badge badge-green">Aman</span>`)}
                </div>
                <div class="record-card-actions">
                  ${r.status_verifikasi === "menunggu" ? `<span class="badge badge-gold">${user.role === "kader_posyandu" ? "Menunggu Bidan (Preview)" : "Menunggu Persetujuan"}</span>` : ""}
                  <button class="btn btn-primary btn-sm btn-open-detail" data-id="${r.id}">Buka Rekam KIA</button>
                </div>
              </div>
            `).join("")}
          </div>
        `;
      }

      document.getElementById("ibu-pagination").innerHTML = `
        <small style="color:var(--text-muted);">Halaman ${pag.page} dari ${pag.total_pages} (Total ${pag.total} ibu)</small>
        <div style="display:flex; gap:6px;">
          <button id="pag-prev" class="btn btn-outline btn-sm" ${pag.page <= 1 ? "disabled" : ""}>Sebelumnya</button>
          <button id="pag-next" class="btn btn-outline btn-sm" ${pag.page >= pag.total_pages ? "disabled" : ""}>Berikutnya</button>
        </div>
      `;
      document.getElementById("pag-prev").onclick = () => { if (state.page > 1) { state.page--; loadList(); } };
      document.getElementById("pag-next").onclick = () => { if (state.page < pag.total_pages) { state.page++; loadList(); } };

      listBox.querySelectorAll(".btn-open-detail").forEach((b) => {
        b.onclick = () => openIbuDetailModal(Number(b.dataset.id), user, loadList);
      });
    } catch (err) {
      listBox.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
    }
  };

  document.getElementById("ibu-search").addEventListener("input", debounce((e) => {
    state.q = e.target.value.trim();
    state.page = 1;
    loadList();
  }, 500));
  document.getElementById("ibu-filter-pos").onchange = (e) => { state.posyandu_id = e.target.value; state.page = 1; loadList(); };
  document.getElementById("ibu-filter-verif").onchange = (e) => { state.status_verifikasi = e.target.value; state.page = 1; loadList(); };
  document.getElementById("ibu-filter-risti").onchange = (e) => { state.risti = e.target.value; state.page = 1; loadList(); };

  const btnIbuKilat = document.getElementById("btn-ibu-kilat");
  if (btnIbuKilat) btnIbuKilat.onclick = () => openDaftarKilatModal(user, loadList);
  document.getElementById("btn-ibu-scan").onclick = () => {
    openQrScannerModal(async (kode) => {
      try {
        const res = await apiFetch(`/api/ibu/qr?kode=${encodeURIComponent(kode)}`);
        openIbuDetailModal(res.ibu.id, user, loadList);
      } catch (err) { showToast(err.message, "error"); }
    });
  };
  document.getElementById("btn-ibu-print-qr").onclick = () => printQrStickers(lastRows, "");
  document.getElementById("btn-ibu-excel").onclick = () => {
    const mapped = lastRows.map((r) => ({
      kode_qr: r.kode_qr,
      nik: r.nik || "",
      nama_lengkap: r.nama_lengkap,
      tgl_lahir: r.tgl_lahir,
      dusun: r.dusun || "",
      rt: r.rt || "",
      rw: r.rw || "",
      tipe_kontak: r.tipe_kontak,
      no_wa: r.no_wa || "",
      hpht: r.hpht || "",
      hpl: r.hpl || "",
      usia_kehamilan_minggu: r.usia_kehamilan_minggu ?? "",
      status_risti: r.is_risti ? "RISTI" : "Normal",
      faktor_risti: r.faktor_risti || "",
    }));
    exportSingleSheetExcel("Kohort_Ibu_Hamil", user.nama_desa || "Beber", mapped, todayISO().slice(0, 7));
  };

  loadList();
}

// C. MENU PERSALINAN & NIFAS KF1-KF4
export async function renderPersalinanNifasView(container, user) {
  container.innerHTML = `<div class="card">Memuat data Persalinan &amp; Nifas...</div>`;
  try {
    const [persRes, nifasRes] = await Promise.all([
      apiFetch("/api/persalinan"),
      apiFetch("/api/nifas"),
    ]);
    const persList = persRes.data || [];
    const nifasList = nifasRes.data || [];

    container.innerHTML = `
      <div class="toolbar">
        <div>
          <h2 style="margin:0; color:var(--navy);">Persalinan &amp; Pemantauan Nifas (KF1–KF4)</h2>
          <small style="color:var(--text-muted);">Transisi 1-klik persalinan otomatis menjadwalkan KF1–KF4 selama 42 hari</small>
        </div>
        <button id="btn-nifas-excel" class="btn btn-excel btn-sm"><i data-lucide="file-spreadsheet"></i> Unduh Excel</button>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px;"><span class="icon-badge gold"><i data-lucide="heart-pulse"></i></span> Jadwal Kunjungan Nifas (${nifasList.length})</h3>
        ${nifasList.length === 0 ? `<p style="color:var(--text-muted);">Belum ada jadwal nifas.</p>` : `
          <div class="mobile-card-list">
            ${nifasList.map((n) => `
              <div class="record-card ${n.is_risti ? "risti" : (n.status_kunjungan === "terjadwal" ? "kuning" : "")}">
                <div class="record-card-top">
                  <div>
                    <strong>Ibu ${esc(n.nama_lengkap)}</strong> <span class="badge badge-navy">${esc(n.jenis_kf)}</span>
                    <div style="font-size:0.84rem; color:var(--text-muted);">Jadwal: ${fmtDate(n.tgl_jadwal)} • Bersalin: ${fmtDate(n.tgl_persalinan)}</div>
                  </div>
                  <span class="badge ${n.status_kunjungan === "selesai" ? "badge-green" : "badge-gold"}">${esc(n.status_kunjungan)}</span>
                </div>
                ${n.status_kunjungan === "terjadwal" ? `
                  <div class="record-card-actions">
                    <button class="btn btn-primary btn-sm btn-catat-kf" data-id="${n.id}" data-kf="${esc(n.jenis_kf)}" data-nama="${esc(n.nama_lengkap)}">Catat Kunjungan ${esc(n.jenis_kf)}</button>
                  </div>
                ` : `<small>Diperiksa ${fmtDate(n.tgl_kunjungan)} • Tensi ${n.tensi_sistolik || "-"}/${n.tensi_diastolik || "-"} • Suhu ${n.suhu_c || "-"}°C</small>`}
              </div>
            `).join("")}
          </div>
        `}
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px;"><span class="icon-badge navy"><i data-lucide="clipboard-check"></i></span> Riwayat Persalinan (${persList.length})</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Tanggal</th><th>Ibu</th><th>Cara &amp; Penolong</th><th>Keadaan Ibu</th><th>KF Selesai</th></tr></thead>
            <tbody>
              ${persList.map((p) => `
                <tr>
                  <td>${fmtDate(p.tgl_persalinan)}</td>
                  <td><strong>${esc(p.nama_lengkap)}</strong> (${esc(p.kode_qr)})</td>
                  <td>${esc(p.cara_persalinan)} • ${esc(p.penolong)}</td>
                  <td>${esc(p.keadaan_ibu)}</td>
                  <td><span class="badge badge-green">${p.kf_selesai}/4 KF</span></td>
                </tr>
              `).join("") || `<tr><td colspan="5" style="text-align:center;">Belum ada persalinan tercatat.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
    refreshIcons();

    document.getElementById("btn-nifas-excel").onclick = () => {
      exportSingleSheetExcel("Rekap_Persalinan_Nifas", user.nama_desa || "Beber", nifasList, todayISO().slice(0, 7));
    };

    container.querySelectorAll(".btn-catat-kf").forEach((b) => {
      b.onclick = () => {
        openModal(`Catat Kunjungan ${b.dataset.kf} — Ibu ${b.dataset.nama}`, `
          <form id="form-kf" class="form-grid cols-2">
            <div class="form-group"><label>Tanggal Kunjungan</label><input name="tgl_kunjungan" type="date" class="form-control" value="${todayISO()}" required /></div>
            <div class="form-group"><label>Suhu (°C)</label><input name="suhu_c" type="number" step="0.1" class="form-control" value="36.6" /></div>
            <div class="form-group"><label>Tensi Sistolik</label><input name="tensi_sistolik" type="number" class="form-control" placeholder="120" /></div>
            <div class="form-group"><label>Tensi Diastolik</label><input name="tensi_diastolik" type="number" class="form-control" placeholder="80" /></div>
            <div class="form-group">
              <label>Perdarahan</label>
              <select name="pendarahan" class="form-control"><option>Normal</option><option>Sedikit</option><option>Banyak</option></select>
            </div>
            <div class="form-group">
              <label>ASI Eksklusif &amp; Vit A</label>
              <div style="display:flex; gap:12px; padding-top:8px;">
                <label><input type="checkbox" name="asi_eksklusif" checked /> ASI Eksklusif</label>
                <label><input type="checkbox" name="vit_a_nifas" /> Vit A Nifas</label>
              </div>
            </div>
            <div class="form-group" style="grid-column:1 / -1;"><label>Catatan Bidan</label><input name="catatan" class="form-control" /></div>
            <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary btn-block">Simpan Kunjungan Nifas</button></div>
          </form>
        `);
        document.getElementById("form-kf").onsubmit = async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const body = {
            id: Number(b.dataset.id),
            ...Object.fromEntries(fd.entries()),
            asi_eksklusif: fd.get("asi_eksklusif") ? 1 : 0,
            vit_a_nifas: fd.get("vit_a_nifas") ? 1 : 0,
          };
          try {
            const res = await apiFetch("/api/nifas", { method: "PUT", body });
            showToast(res.message, "success");
            closeModal();
            renderPersalinanNifasView(container, user);
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    });
  } catch (err) {
    container.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
  }
}

// D. MODAL DAFTAR KILAT BIDAN (Hanya 4 isian wajib agar antrean tidak macet)
export async function openDaftarKilatModal(user, onSaved) {
  let desaList = [];
  let posyanduList = [];
  let defaultDesaId = user.desa_id || "";
  try {
    if (user.role === "super_admin") {
      const dRes = await apiFetch("/api/master/desa?aktif=1");
      desaList = dRes.data || [];
      if (!defaultDesaId && desaList.length > 0) defaultDesaId = desaList[0].id;
    }
    if (defaultDesaId) {
      const pRes = await apiFetch(`/api/master/posyandu?desa_id=${defaultDesaId}`);
      posyanduList = pRes.data || [];
    }
  } catch {}

  openModal(user.role === "kader_posyandu" ? "Bantu Pendaftaran Ibu Hamil (Kader)" : "Mode Daftar Kilat Bidan (4 Isian Wajib)", `
    <div class="alert alert-gold">
      <i data-lucide="zap"></i>
      <div>Cukup isi <strong>Nama, Dusun/RT, Tanggal Lahir, dan HPHT</strong> agar antrean praktik lancar. NIK &amp; detail lain bisa dilengkapi menyusul.</div>
    </div>
    <form id="form-daftar-kilat" class="form-grid cols-2">
      <div class="form-group">
        <label>1. Nama Lengkap Ibu *</label>
        <input name="nama_lengkap" class="form-control" required placeholder="Nama Ibu" />
      </div>
      <div class="form-group">
        <label>2. Tanggal Lahir Ibu *</label>
        <input name="tgl_lahir" type="date" class="form-control" required />
      </div>
      <div class="form-group">
        <label>3. Dusun / RT *</label>
        <input name="dusun" class="form-control" required placeholder="Contoh: Dusun Manis RT 02" />
      </div>
      <div class="form-group">
        <label>4. HPHT (jika sedang hamil)</label>
        <input name="hpht" id="kilat-hpht" type="date" class="form-control" />
        <small id="kilat-hpl" style="color:var(--navy); font-weight:600;"></small>
      </div>
      ${user.role === "super_admin" ? `
      <div class="form-group">
        <label>Desa *</label>
        <select name="desa_id" id="kilat-desa-id" class="form-control" required>
          ${desaList.map((d) => `<option value="${d.id}">${esc(d.nama_desa)}</option>`).join("")}
        </select>
      </div>` : ""}
      <div class="form-group">
        <label>Posyandu Wilayah (terhubung hingga Balita) *</label>
        <select name="posyandu_id" id="kilat-posyandu-id" class="form-control" required>
          <option value="">-- Pilih Posyandu --</option>
          ${posyanduList.map((p) => `<option value="${p.id}" ${Number(user.posyandu_id) === Number(p.id) ? "selected" : ""}>${esc(p.nama_posyandu)} (${esc(p.dusun)})</option>`).join("")}
        </select>
      </div>
      <div class="form-group">
        <label>Tipe Kontak (Zero-HP Ready)</label>
        <select name="tipe_kontak" class="form-control">
          <option value="pribadi">HP Pribadi</option>
          <option value="keluarga">HP Keluarga/Suami</option>
          <option value="kader">Tanpa HP (Titip Kader)</option>
        </select>
      </div>
      <div class="form-group">
        <label>No. WA (opsional)</label>
        <input name="no_wa" class="form-control" inputmode="tel" placeholder="08xxxxxxxxxx" />
      </div>
      <div class="form-group">
        <label>NIK (opsional, bisa menyusul)</label>
        <input name="nik" class="form-control" inputmode="numeric" maxlength="16" placeholder="16 digit" />
      </div>
      <div style="grid-column:1 / -1;">
        <button type="submit" class="btn btn-primary btn-block">Simpan Cepat &amp; Buat Kode QR</button>
      </div>
    </form>
  `);

  const kilatDesaEl = document.getElementById("kilat-desa-id");
  if (kilatDesaEl) {
    kilatDesaEl.onchange = async () => {
      const pRes = await apiFetch(`/api/master/posyandu?desa_id=${kilatDesaEl.value}`);
      const pSel = document.getElementById("kilat-posyandu-id");
      pSel.innerHTML = `<option value="">-- Pilih Posyandu --</option>` +
        (pRes.data || []).map((p) => `<option value="${p.id}">${esc(p.nama_posyandu)} (${esc(p.dusun)})</option>`).join("");
    };
  }
  const hphtEl = document.getElementById("kilat-hpht");
  hphtEl.onchange = () => {
    const hpl = calcHPLClient(hphtEl.value);
    document.getElementById("kilat-hpl").textContent = hpl ? `HPL otomatis: ${hpl}` : "";
  };

  document.getElementById("form-daftar-kilat").onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      const res = await apiFetch("/api/ibu", { method: "POST", body, allowOfflineQueue: true, queueLabel: `Daftar Kilat ${body.nama_lengkap}` });
      showToast(res.message || "Tersimpan!", "success");
      closeModal();
      if (onSaved) onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  };
}

// E. MODAL DETAIL IBU + INPUT ANC + CATAT PERSALINAN 1-KLIK + VERIFIKASI + PINDAH DOMISILI
export async function openIbuDetailModal(ibuId, user, onUpdated) {
  openModal("Memuat Rekam KIA...", `<p>Mengambil data klinis ibu...</p>`);
  try {
    const data = await apiFetch(`/api/ibu/${ibuId}`);
    const { ibu, kehamilan, anc, anak } = data;
    const hamilAktif = kehamilan.find((k) => Number(k.status_aktif) === 1);

    openModal(`Rekam KIA — Ibu ${ibu.nama_lengkap} (${ibu.kode_qr})`, `
      <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
        <div>
          <span class="badge badge-navy">${esc(ibu.kode_qr)}</span>
          <span class="badge badge-gold">Desa ${esc(ibu.nama_desa)}</span>
          <span class="badge ${ibu.status_verifikasi === "terverifikasi" ? "badge-green" : "badge-red"}">${esc(ibu.status_verifikasi)}</span>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${["super_admin", "bidan_desa"].includes(user.role) && ibu.status_verifikasi === "menunggu" ? `<button id="btn-verif-ok" class="btn btn-excel btn-sm">Setujui Pengajuan</button>` : ""}
          ${user.role === "kader_posyandu" && ibu.status_verifikasi === "menunggu" ? `<span class="badge badge-gold">Preview • Menunggu Persetujuan Bidan</span>` : ""}
          ${["super_admin", "bidan_desa", "kader_posyandu"].includes(user.role) ? `<button id="btn-reset-tgllahir" class="btn btn-outline btn-sm"><i data-lucide="calendar"></i> Reset Tgl Lahir</button>` : ""}
          ${["super_admin", "bidan_desa"].includes(user.role) ? `<button id="btn-pindah-desa" class="btn btn-outline btn-sm"><i data-lucide="truck"></i> Pindah Desa</button>` : ""}
          ${Number(ibu.status_meninggal) === 1 ? `<span class="badge badge-red">Meninggal (${fmtDate(ibu.tgl_meninggal)})</span>` : (["super_admin", "bidan_desa"].includes(user.role) ? `<button id="btn-ibu-meninggal" class="btn btn-danger btn-sm">Catat Meninggal</button>` : "")}
        </div>
      </div>

      <div class="record-card" style="margin-bottom:12px; background:var(--bg);">
        <div><strong>NIK:</strong> ${esc(ibu.nik || "(Belum dilengkapi)")} • <strong>Tgl Lahir:</strong> ${fmtDate(ibu.tgl_lahir)}</div>
        <div><strong>Alamat:</strong> ${esc(ibu.dusun || "-")} RT ${esc(ibu.rt || "-")}/${esc(ibu.rw || "-")} • <strong>Posyandu:</strong> ${esc(ibu.nama_posyandu || "-")}</div>
        <div><strong>Kontak:</strong> ${esc(ibu.tipe_kontak)} (${esc(ibu.no_wa || ibu.no_wa_kader || "-")}) ${ibu.nama_pemilik_wa ? `— ${esc(ibu.nama_pemilik_wa)}` : ""}</div>
      </div>

      ${hamilAktif ? `
        <div class="alert ${hamilAktif.is_risti ? "alert-red" : "alert-green"}">
          <i data-lucide="baby"></i>
          <div>
            <strong>Kehamilan ke-${hamilAktif.kehamilan_ke}</strong> • UK <strong>${hamilAktif.usia_kehamilan_minggu} minggu</strong> • HPL <strong>${fmtDate(hamilAktif.hpl)}</strong><br>
            ${hamilAktif.is_risti ? `<strong>Faktor Risti:</strong> ${esc(hamilAktif.faktor_risti)}` : "Kondisi terpantau normal."}
          </div>
        </div>

        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:14px;">
          ${user.role === "kader_posyandu" ? `
            <button id="btn-kader-lapor" class="btn btn-accent btn-sm"><i data-lucide="message-square-warning"></i> Laporkan Kondisi Ibu ke Bidan</button>
          ` : (["super_admin", "bidan_desa"].includes(user.role) ? `
            <button id="btn-toggle-anc" class="btn btn-primary btn-sm"><i data-lucide="stethoscope"></i> + Catat ANC</button>
            <button id="btn-toggle-persalinan" class="btn btn-accent btn-sm"><i data-lucide="sparkles"></i> Catat Persalinan (1-Klik)</button>
          ` : "")}
        </div>

        <form id="form-anc" class="form-grid cols-2 card hidden" style="background:var(--bg);">
          <div style="grid-column:1 / -1;"><strong style="color:var(--navy);">Input Pemeriksaan ANC (Auto-Deteksi Risti)</strong></div>
          <div class="form-group"><label>Tanggal Periksa</label><input name="tgl_periksa" type="date" class="form-control" value="${todayISO()}" required /></div>
          <div class="form-group"><label>Berat Badan (kg)</label><input name="bb_kg" type="number" step="0.1" class="form-control" placeholder="58.5" /></div>
          <div class="form-group"><label>Tensi Sistolik (mmHg)</label><input name="tensi_sistolik" type="number" class="form-control" placeholder="120 (>=140 Risti)" /></div>
          <div class="form-group"><label>Tensi Diastolik (mmHg)</label><input name="tensi_diastolik" type="number" class="form-control" placeholder="80 (>=90 Risti)" /></div>
          <div class="form-group"><label>LILA (cm)</label><input name="lila_cm" type="number" step="0.1" class="form-control" placeholder="24.5 (<23.5 KEK)" /></div>
          <div class="form-group"><label>Hb (g/dL)</label><input name="hb_gdl" type="number" step="0.1" class="form-control" placeholder="11.5 (<11 Anemia)" /></div>
          <div class="form-group"><label>TFU (cm)</label><input name="tfu_cm" type="number" step="0.1" class="form-control" /></div>
          <div class="form-group"><label>DJJ (bpm)</label><input name="djj_bpm" type="number" class="form-control" placeholder="140" /></div>
          <div class="form-group"><label>Tablet Fe (butir)</label><input name="tablet_fe" type="number" class="form-control" value="30" /></div>
          <div class="form-group"><label>Jadwal Kontrol Berikutnya</label><input name="jadwal_kontrol_berikutnya" type="date" class="form-control" /></div>
          <div class="form-group" style="grid-column:1 / -1;"><label>Tindakan / Catatan</label><input name="tindakan" class="form-control" /></div>
          <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary btn-block">Simpan ANC</button></div>
        </form>

        <form id="form-persalinan" class="form-grid cols-2 card hidden" style="background:var(--gold-soft); border-color:var(--gold-border);">
          <div style="grid-column:1 / -1;"><strong style="color:var(--navy);">Transisi 1-Klik: Catat Persalinan &rarr; Nifas KF1–KF4 + Profil Bayi &amp; Imunisasi</strong></div>
          <div class="form-group"><label>Tgl Persalinan *</label><input name="tgl_persalinan" type="date" class="form-control" value="${todayISO()}" required /></div>
          <div class="form-group"><label>Cara Persalinan</label><select name="cara_persalinan" class="form-control"><option>Normal</option><option>SC (Caesar)</option><option>Vakum</option></select></div>
          <div class="form-group"><label>Nama Bayi *</label><input name="nama_anak" class="form-control" required placeholder="Nama bayi baru lahir" /></div>
          <div class="form-group"><label>Jenis Kelamin *</label><select name="jenis_kelamin" class="form-control"><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></div>
          <div class="form-group"><label>BB Lahir (kg)</label><input name="bb_lahir_kg" type="number" step="0.05" class="form-control" placeholder="3.1" /></div>
          <div class="form-group"><label>PB Lahir (cm)</label><input name="pb_lahir_cm" type="number" step="0.1" class="form-control" placeholder="49.0" /></div>
          <div class="form-group"><label>LK Lahir (cm)</label><input name="lk_lahir_cm" type="number" step="0.1" class="form-control" placeholder="34.0" /></div>
          <div class="form-group" style="justify-content:center;"><label><input type="checkbox" name="hb0_diberikan" checked /> Imunisasi HB0 sudah diberikan</label></div>
          <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary btn-block">Simpan Persalinan &amp; Aktifkan Nifas + Bayi</button></div>
        </form>
      ` : ""}

      <h4 style="margin:12px 0 6px; color:var(--navy);">Riwayat ANC (${anc.length})</h4>
      ${anc.length === 0 ? `<small style="color:var(--text-muted);">Belum ada riwayat ANC.</small>` : `
        <div class="mobile-card-list">
          ${anc.slice(0, 5).map((a) => `
            <div class="record-card ${a.is_risti ? "risti" : ""}">
              <strong>${fmtDate(a.tgl_periksa)} (UK ${a.usia_kehamilan_minggu || "-"} mg)</strong>
              <small>Tensi ${a.tensi_sistolik || "-"}/${a.tensi_diastolik || "-"} • BB ${a.bb_kg || "-"} kg • LILA ${a.lila_cm || "-"} cm • Hb ${a.hb_gdl || "-"}</small>
              ${a.alasan_risti ? `<small style="color:var(--red); font-weight:700;">${esc(a.alasan_risti)}</small>` : ""}
            </div>
          `).join("")}
        </div>
      `}

      ${anak.length > 0 ? `
        <h4 style="margin:12px 0 6px; color:var(--navy);">Anak Terdaftar (${anak.length})</h4>
        <div class="mobile-card-list">
          ${anak.map((a) => `<div class="record-card"><strong>${esc(a.nama_anak)}</strong> (${a.jenis_kelamin}) • Usia ${a.usia_bulan} bln • Status: ${esc(a.status_gizi_terakhir)}</div>`).join("")}
        </div>
      ` : ""}
    `);

    const btnResetTgl = document.getElementById("btn-reset-tgllahir");
    if (btnResetTgl) {
      btnResetTgl.onclick = () => {
        openModal(`Reset Tanggal Lahir — Ibu ${ibu.nama_lengkap}`, `
          <div class="alert alert-gold">Gunakan fitur ini jika ibu salah memasukkan tanggal lahir saat mendaftar agar bisa login kembali dengan NIK <strong>${esc(ibu.nik || "-")}</strong>.</div>
          <form id="form-reset-tgllahir" class="form-grid">
            <div class="form-group">
              <label>Tanggal Lahir Baru *</label>
              <input name="tgl_lahir" type="date" class="form-control" value="${esc(ibu.tgl_lahir || "")}" required />
            </div>
            <button type="submit" class="btn btn-primary btn-block">Simpan Tanggal Lahir Baru</button>
          </form>
        `);
        document.getElementById("form-reset-tgllahir").onsubmit = async (e) => {
          e.preventDefault();
          const tgl_lahir = new FormData(e.target).get("tgl_lahir");
          try {
            const res = await apiFetch(`/api/ibu/${ibuId}`, { method: "PUT", body: { action: "reset_tgl_lahir", tgl_lahir } });
            showToast(res.message, "success");
            openIbuDetailModal(ibuId, user, onUpdated);
            if (onUpdated) onUpdated();
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    }

    const btnVerif = document.getElementById("btn-verif-ok");
    if (btnVerif) {
      btnVerif.onclick = async () => {
        try {
          await apiFetch(`/api/ibu/${ibuId}`, { method: "PUT", body: { action: "verifikasi", status_verifikasi: "terverifikasi" } });
          showToast("Warga berhasil diverifikasi.", "success");
          openIbuDetailModal(ibuId, user, onUpdated);
          if (onUpdated) onUpdated();
        } catch (err) { showToast(err.message, "error"); }
      };
    }

    const btnMeninggal = document.getElementById("btn-ibu-meninggal");
    if (btnMeninggal) {
      btnMeninggal.onclick = () => {
        openModal(`Catat Kematian Ibu — ${ibu.nama_lengkap}`, `
          <div class="alert alert-red">Data ibu tetap disimpan sebagai arsip kematian (tidak dihapus).</div>
          <form id="form-ibu-meninggal" class="form-grid">
            <div class="form-group"><label>Tanggal Meninggal</label><input name="tgl_meninggal" type="date" class="form-control" value="${todayISO()}" required /></div>
            <div class="form-group"><label>Keterangan / Penyebab</label><input name="alasan_meninggal" class="form-control" placeholder="Contoh: Komplikasi persalinan" /></div>
            <button type="submit" class="btn btn-danger btn-block">Simpan Data Kematian Ibu</button>
          </form>
        `);
        document.getElementById("form-ibu-meninggal").onsubmit = async (e) => {
          e.preventDefault();
          try {
            const res = await apiFetch(`/api/ibu/${ibuId}`, { method: "PUT", body: { action: "catat_meninggal", ...Object.fromEntries(new FormData(e.target).entries()) } });
            showToast(res.message, "success");
            closeModal();
            if (onUpdated) onUpdated();
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    }

    const btnPindah = document.getElementById("btn-pindah-desa");
    if (btnPindah) btnPindah.onclick = async () => {
      const dRes = await apiFetch("/api/master/desa");
      const desaOpts = (dRes.data || []).map((d) => `<option value="${d.id}">${esc(d.nama_desa)}</option>`).join("");
      openModal(`Pindah Domisili — Ibu ${ibu.nama_lengkap}`, `
        <div class="alert alert-gold">Seluruh riwayat kehamilan, ANC, nifas, dan balita akan ikut berpindah ke desa tujuan tanpa hilang.</div>
        <form id="form-pindah-desa" class="form-grid">
          <div class="form-group"><label>Desa Tujuan *</label><select name="desa_tujuan_id" class="form-control" required>${desaOpts}</select></div>
          <div class="form-group"><label>Dusun Baru</label><input name="dusun" class="form-control" placeholder="Nama dusun baru" /></div>
          <div class="form-group"><label>Alasan Pindah</label><input name="alasan" class="form-control" value="Pindah Domisili" /></div>
          <button type="submit" class="btn btn-primary btn-block">Pindahkan Domisili Sekarang</button>
        </form>
      `);
      document.getElementById("form-pindah-desa").onsubmit = async (e) => {
        e.preventDefault();
        const body = { action: "pindah_desa", ...Object.fromEntries(new FormData(e.target).entries()) };
        try {
          const res = await apiFetch(`/api/ibu/${ibuId}`, { method: "PUT", body });
          showToast(res.message, "success");
          closeModal();
          if (onUpdated) onUpdated();
        } catch (err) { showToast(err.message, "error"); }
      };
    };

    if (hamilAktif) {
      const btnKaderLapor = document.getElementById("btn-kader-lapor");
      if (btnKaderLapor) {
        btnKaderLapor.onclick = () => {
          openModal(`Laporkan Kondisi Ibu ${ibu.nama_lengkap} ke Bidan`, `
            <form id="form-kader-lapor" class="form-grid">
              <div class="form-group">
                <label>Tingkat Prioritas</label>
                <select name="tingkat" class="form-control">
                  <option value="ringan">Info Rutin Posyandu</option>
                  <option value="sedang">Perlu Kunjungan Bidan</option>
                  <option value="bahaya">BAHAYA / RISTI (Masuk Radar Merah Bidan)</option>
                </select>
              </div>
              <div class="form-group">
                <label>Catatan Pemantauan Kader *</label>
                <textarea name="isi_keluhan" class="form-control" required placeholder="Contoh: Ibu mengeluh pusing/bengkak, belum periksa bulan ini..."></textarea>
              </div>
              <button type="submit" class="btn btn-primary btn-block">Kirim Laporan ke Bidan Desa</button>
            </form>
          `);
          document.getElementById("form-kader-lapor").onsubmit = async (e) => {
            e.preventDefault();
            const body = { ibu_id: ibu.id, kategori: "Kehamilan", ...Object.fromEntries(new FormData(e.target).entries()) };
            try {
              const res = await apiFetch("/api/keluhan", { method: "POST", body });
              showToast(res.message, "success");
              closeModal();
              if (onUpdated) onUpdated();
            } catch (err) { showToast(err.message, "error"); }
          };
        };
      }
      const btnToggleAnc = document.getElementById("btn-toggle-anc");
      if (btnToggleAnc) btnToggleAnc.onclick = () => {
        document.getElementById("form-anc").classList.toggle("hidden");
        document.getElementById("form-persalinan").classList.add("hidden");
      };
      const btnTogglePers = document.getElementById("btn-toggle-persalinan");
      if (btnTogglePers) btnTogglePers.onclick = () => {
        document.getElementById("form-persalinan").classList.toggle("hidden");
        document.getElementById("form-anc").classList.add("hidden");
      };

      document.getElementById("form-anc").onsubmit = async (e) => {
        e.preventDefault();
        const body = { kehamilan_id: hamilAktif.id, ...Object.fromEntries(new FormData(e.target).entries()) };
        try {
          const res = await apiFetch("/api/anc", { method: "POST", body });
          showToast(res.message, res.is_risti ? "error" : "success");
          openIbuDetailModal(ibuId, user, onUpdated);
          if (onUpdated) onUpdated();
        } catch (err) { showToast(err.message, "error"); }
      };

      document.getElementById("form-persalinan").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const body = {
          kehamilan_id: hamilAktif.id,
          ...Object.fromEntries(fd.entries()),
          hb0_diberikan: fd.get("hb0_diberikan") ? 1 : 0,
        };
        try {
          const res = await apiFetch("/api/persalinan", { method: "POST", body });
          showToast(res.message, "success");
          closeModal();
          if (onUpdated) onUpdated();
        } catch (err) { showToast(err.message, "error"); }
      };
    }
  } catch (err) {
    openModal("Gagal Memuat", `<div class="alert alert-red">${esc(err.message)}</div>`);
  }
}
