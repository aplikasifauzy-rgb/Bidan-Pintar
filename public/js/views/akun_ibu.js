import { apiFetch } from "../api.js";
import { openQrScannerModal, printQrStickers } from "../qr.js";
import { closeModal, debounce, esc, fmtDate, openModal, refreshIcons, showToast } from "../utils.js";
import { openDaftarKilatModal, openIbuDetailModal } from "./bidan.js";

function calcHPLLocal(hpht) {
  if (!hpht) return "";
  const d = new Date(`${hpht}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + 280);
  return d.toISOString().slice(0, 10);
}

const STATUS_BADGE = {
  hamil: { cls: "badge-gold", label: "Hamil Aktif" },
  nifas: { cls: "badge-navy", label: "Nifas (KF)" },
  pasca_nifas: { cls: "badge-green", label: "Pasca Nifas / Ibu Balita" },
  meninggal: { cls: "badge-red", label: "Meninggal" },
};

export function openLaporHamilBaruModal(ibu, user, onSaved) {
  const isBidanOrAdmin = ["super_admin", "bidan_desa"].includes(user.role);
  const title = isBidanOrAdmin
    ? `Mulai Kehamilan Baru — Ibu ${ibu.nama_lengkap}`
    : `Bantu Lapor Kehamilan Baru — Ibu ${ibu.nama_lengkap}`;

  openModal(title, `
    <div class="alert alert-gold">
      <i data-lucide="heart-handshake"></i>
      <div>${isBidanOrAdmin
        ? `Kehamilan baru akan langsung aktif untuk akun <strong>Ibu ${esc(ibu.nama_lengkap)}</strong> (${esc(ibu.kode_qr)}) tanpa membuat akun ganda, dan data balita sebelumnya tetap utuh.`
        : `Kader membantu melaporkan kehamilan baru untuk <strong>Ibu ${esc(ibu.nama_lengkap)}</strong> (${esc(ibu.kode_qr)}). Laporan akan masuk ke Radar Bidan Desa untuk dikonfirmasi.`}</div>
    </div>
    <form id="form-lapor-hamil-baru" class="form-grid cols-2">
      <div class="form-group">
        <label>HPHT (Hari Pertama Haid Terakhir) *</label>
        <input name="hpht" id="lhb-hpht" type="date" class="form-control" required />
        <small id="lhb-hpl" style="color:var(--navy); font-weight:600;"></small>
      </div>
      <div class="form-group" style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px;">
        <div><label>G (Hamil ke-)</label><input name="kehamilan_ke" type="number" min="1" class="form-control" value="${Number(ibu.total_anak || 0) + 1}" /></div>
        <div><label>P (Lahir)</label><input name="paritas" type="number" min="0" class="form-control" value="${Number(ibu.total_anak || 0)}" /></div>
        <div><label>A (Abortus)</label><input name="abortus" type="number" min="0" class="form-control" value="0" /></div>
      </div>
      <div class="form-group" style="grid-column:1 / -1;">
        <label>Catatan / Keluhan Awal (opsional)</label>
        <input name="keluhan_awal" class="form-control" placeholder="Contoh: Mual pagi, sudah tespek positif" />
      </div>
      <div style="grid-column:1 / -1;">
        <button type="submit" class="btn btn-primary btn-block">
          <i data-lucide="save"></i> ${isBidanOrAdmin ? "Aktifkan Kehamilan Baru" : "Kirim Laporan ke Bidan Desa"}
        </button>
      </div>
    </form>
  `);

  const hphtEl = document.getElementById("lhb-hpht");
  hphtEl.onchange = () => {
    const hpl = calcHPLLocal(hphtEl.value);
    document.getElementById("lhb-hpl").textContent = hpl ? `Estimasi HPL: ${fmtDate(hpl)}` : "";
  };

  document.getElementById("form-lapor-hamil-baru").onsubmit = async (e) => {
    e.preventDefault();
    const body = {
      ibu_id: ibu.id,
      ...Object.fromEntries(new FormData(e.target).entries()),
      ...(isBidanOrAdmin ? { langsung_aktif: true } : {}),
    };
    try {
      const res = await apiFetch("/api/kehamilan/lapor", { method: "POST", body });
      showToast(res.message, "success");
      closeModal();
      if (onSaved) onSaved();
    } catch (err) { showToast(err.message, "error"); }
  };
}

function openKaderLaporLahirModal(ibu, onSaved) {
  openModal(`Bantu Lapor Kelahiran — Ibu ${ibu.nama_lengkap}`, `
    <div class="alert alert-gold">
      <i data-lucide="baby"></i>
      <div>Kader membantu melaporkan kelahiran <strong>Ibu ${esc(ibu.nama_lengkap)}</strong> (khusus ibu tanpa HP / butuh bantuan). Bidan Desa akan mengonfirmasi untuk mengaktifkan Nifas (KF1–KF4) &amp; profil bayi.</div>
    </div>
    <form id="form-kader-lapor-lahir" class="form-grid cols-2">
      <div class="form-group"><label>Tanggal Lahir / Persalinan *</label><input name="tgl_persalinan" type="date" class="form-control" value="${esc(ibu.hpl || "")}" required /></div>
      <div class="form-group"><label>Jam Lahir (opsional)</label><input name="jam_persalinan" type="time" class="form-control" /></div>
      <div class="form-group"><label>Nama Bayi (opsional)</label><input name="nama_anak" class="form-control" placeholder="Kosongkan = Bayi Ibu ..." /></div>
      <div class="form-group"><label>Jenis Kelamin *</label><select name="jenis_kelamin" class="form-control"><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></div>
      <div class="form-group"><label>Cara Persalinan</label><select name="cara_persalinan" class="form-control"><option>Normal</option><option>SC (Caesar)</option><option>Vakum</option></select></div>
      <div class="form-group"><label>Tempat Persalinan</label><input name="tempat_persalinan" class="form-control" value="PMB / Puskesmas" /></div>
      <div class="form-group"><label>BB Lahir (kg)</label><input name="bb_lahir_kg" type="number" step="0.05" class="form-control" placeholder="3.1" /></div>
      <div class="form-group"><label>PB Lahir (cm)</label><input name="pb_lahir_cm" type="number" step="0.1" class="form-control" placeholder="49.0" /></div>
      <div class="form-group" style="grid-column:1 / -1;"><label><input type="checkbox" name="hb0_diberikan" /> Imunisasi HB0 sudah diberikan</label></div>
      <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-excel btn-block"><i data-lucide="send"></i> Kirim Laporan Kelahiran ke Bidan</button></div>
    </form>
  `);
  document.getElementById("form-kader-lapor-lahir").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = { ibu_id: ibu.id, ...Object.fromEntries(fd.entries()), hb0_diberikan: fd.get("hb0_diberikan") ? 1 : 0 };
    try {
      const res = await apiFetch("/api/kelahiran", { method: "POST", body });
      showToast(res.message, "success");
      closeModal();
      if (onSaved) onSaved();
    } catch (err) { showToast(err.message, "error"); }
  };
}

function openBantuKeluhanModal(ibu, onSaved) {
  openModal(`Catat Keluhan — Ibu ${ibu.nama_lengkap}`, `
    <form id="form-bantu-keluhan" class="form-grid">
      <div class="form-group">
        <label>Kategori</label>
        <select name="kategori" class="form-control"><option>Kehamilan</option><option>Nifas</option><option>Balita</option></select>
      </div>
      <div class="form-group">
        <label>Tingkat Kegawatan</label>
        <select name="tingkat" class="form-control">
          <option value="ringan">Ringan</option>
          <option value="sedang" selected>Sedang</option>
          <option value="bahaya">BAHAYA (Masuk Radar Merah)</option>
        </select>
      </div>
      <div class="form-group">
        <label>Isi Keluhan Ibu *</label>
        <textarea name="isi_keluhan" class="form-control" required placeholder="Tuliskan keluhan yang disampaikan ibu..."></textarea>
      </div>
      <button type="submit" class="btn btn-primary btn-block"><i data-lucide="send"></i> Kirim Keluhan ke Bidan Desa</button>
    </form>
  `);
  document.getElementById("form-bantu-keluhan").onsubmit = async (e) => {
    e.preventDefault();
    const body = { ibu_id: ibu.id, ...Object.fromEntries(new FormData(e.target).entries()) };
    try {
      const res = await apiFetch("/api/keluhan", { method: "POST", body });
      showToast(res.message, "success");
      closeModal();
      if (onSaved) onSaved();
    } catch (err) { showToast(err.message, "error"); }
  };
}

export async function renderAkunIbuView(container, user, { initialPosyanduId = "" } = {}) {
  const canFilterDesa = ["super_admin", "bidan_koordinator"].includes(user.role);
  const isKader = user.role === "kader_posyandu";
  const isBidanOrAdmin = ["super_admin", "bidan_desa"].includes(user.role);

  let state = {
    page: 1,
    q: "",
    status_kia: "all",
    tipe_kontak: "",
    desa_id: user.desa_id ? String(user.desa_id) : "",
    posyandu_id: initialPosyanduId ? String(initialPosyanduId) : "",
  };

  let desaList = [];
  let posList = [];
  try {
    if (canFilterDesa) {
      const dRes = await apiFetch("/api/master/desa");
      desaList = dRes.data || [];
    }
    const pRes = await apiFetch(`/api/master/posyandu?desa_id=${state.desa_id || ""}`);
    posList = pRes.data || [];
  } catch {}
  let lastRows = [];

  container.innerHTML = `
    <div class="toolbar">
      <div>
        <h2 style="margin:0; color:var(--navy);">Direktori Akun Ibu (Semua Status &amp; Tanpa HP)</h2>
        <small style="color:var(--text-muted);">Akun ibu tetap tersimpan untuk kehamilan berikutnya, pemantauan balita, serta pendampingan ibu tanpa HP oleh Kader</small>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="btn-akibu-scan" class="btn btn-accent btn-sm"><i data-lucide="qr-code"></i> Scan QR</button>
        <button id="btn-akibu-qr" class="btn btn-outline btn-sm"><i data-lucide="printer"></i> Stiker QR</button>
        ${user.role !== "bidan_koordinator" ? `<button id="btn-akibu-daftar" class="btn btn-primary btn-sm"><i data-lucide="user-plus"></i> Daftar Ibu Baru</button>` : ""}
      </div>
    </div>

    <!-- PINTASAN CEPAT IBU TANPA HP -->
    <div class="tabs" style="margin-bottom:12px;">
      <button type="button" id="tab-akibu-all" class="tab-btn active"><i data-lucide="users"></i> Semua Akun Ibu</button>
      <button type="button" id="tab-akibu-zero" class="tab-btn"><i data-lucide="smartphone-off"></i> Ibu Tanpa HP (Diatur Kader)</button>
    </div>

    <div class="card">
      <div class="kohort-filters" style="margin-bottom:14px;">
        <div class="form-group">
          <label for="akibu-search">Cari Nama / NIK / Kode QR / Dusun</label>
          <input id="akibu-search" class="form-control" placeholder="Ketik nama ibu, NIK, atau kode QR..." />
        </div>
        ${canFilterDesa && desaList.length > 0 ? `
          <div class="form-group">
            <label for="akibu-desa">Filter Desa</label>
            <select id="akibu-desa" class="form-control">
              <option value="">Semua Desa</option>
              ${desaList.map((d) => `<option value="${d.id}" ${String(d.id) === state.desa_id ? "selected" : ""}>${esc(d.nama_desa)}</option>`).join("")}
            </select>
          </div>
        ` : ""}
        ${!isKader ? `
          <div class="form-group">
            <label for="akibu-pos">Filter Posyandu</label>
            <select id="akibu-pos" class="form-control">
              <option value="">Semua Posyandu</option>
              ${posList.map((p) => `<option value="${p.id}" ${String(p.id) === state.posyandu_id ? "selected" : ""}>${esc(p.nama_posyandu)}</option>`).join("")}
            </select>
          </div>
        ` : ""}
        <div class="form-group">
          <label for="akibu-status">Status KIA</label>
          <select id="akibu-status" class="form-control">
            <option value="all" selected>Semua Status</option>
            <option value="hamil">Hamil Aktif</option>
            <option value="nifas">Nifas (KF1–KF4)</option>
            <option value="pasca_nifas">Pasca Nifas / Ibu Balita</option>
            <option value="meninggal">Arsip Meninggal</option>
          </select>
        </div>
      </div>

      <div id="akibu-list-box">Memuat daftar akun ibu...</div>
      <div id="akibu-pagination" style="display:flex; justify-content:space-between; align-items:center; margin-top:12px; flex-wrap:wrap; gap:8px;"></div>
    </div>
  `;
  refreshIcons();

  const loadList = async () => {
    const qs = new URLSearchParams({
      page: String(state.page),
      limit: "30",
      ...(state.q ? { q: state.q } : {}),
      ...(state.status_kia && state.status_kia !== "all" ? { status_kia: state.status_kia } : {}),
      ...(state.tipe_kontak ? { tipe_kontak: state.tipe_kontak } : {}),
      ...(state.desa_id ? { desa_id: state.desa_id } : {}),
      ...(state.posyandu_id ? { posyandu_id: state.posyandu_id } : {}),
    });
    const box = document.getElementById("akibu-list-box");
    box.innerHTML = `<p style="color:var(--text-muted);">Memuat data akun ibu...</p>`;
    try {
      const res = await apiFetch(`/api/ibu?${qs}`);
      lastRows = res.data || [];
      const pag = res.pagination;

      if (lastRows.length === 0) {
        box.innerHTML = `<p style="color:var(--text-muted); text-align:center;">Tidak ada akun ibu yang cocok dengan filter ini.</p>`;
      } else {
        box.innerHTML = `
          <div class="mobile-card-list">
            ${lastRows.map((r) => {
              const sb = STATUS_BADGE[r.status_kia] || { cls: "badge-navy", label: r.status_kia || "-" };
              const isDead = Number(r.status_meninggal) === 1;
              const hasActiveHamil = Boolean(r.kehamilan_id);
              const isZeroHp = r.tipe_kontak === "kader";
              return `
                <div class="record-card ${isZeroHp ? "kuning" : ""}">
                  <div class="record-card-top">
                    <div>
                      <strong style="font-size:1.02rem;">${esc(r.nama_lengkap)}</strong>
                      <div style="font-size:0.84rem; color:var(--text-muted); margin-top:2px;">
                        ${esc(r.kode_qr)} • ${esc(r.nama_posyandu || r.dusun || "-")} • Anak: <strong>${Number(r.total_anak || 0)}</strong>
                      </div>
                      <div style="font-size:0.82rem; color:var(--text-muted); margin-top:2px;">
                        NIK: <strong>${esc(r.nik || "Belum diisi")}</strong> • Lahir: <strong>${fmtDate(r.tgl_lahir)}</strong>
                      </div>
                      ${hasActiveHamil ? `<div style="font-size:0.82rem; color:var(--navy); margin-top:2px;">Hamil aktif: <strong>${esc(r.kategori_k || "K1")}</strong> (UK ${r.usia_kehamilan_minggu} mg • HPL ${fmtDate(r.hpl)})</div>` : ""}
                      ${r.riwayat_penyakit ? `<div style="font-size:0.82rem; color:var(--red); font-weight:600; margin-top:2px;">Penyakit: ${esc(r.riwayat_penyakit)}</div>` : ""}
                      ${(Number(r.pending_hamil_baru || 0) > 0 || Number(r.pending_lahir_baru || 0) > 0) ? `<div style="font-size:0.82rem; color:var(--navy); font-weight:600; margin-top:2px;">⏳ Menunggu konfirmasi Bidan (${Number(r.pending_hamil_baru || 0) > 0 ? "Hamil Baru" : "Kelahiran"})</div>` : ""}
                    </div>
                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
                      <span class="badge ${sb.cls}">${esc(sb.label)}</span>
                      ${isZeroHp ? `<span class="badge badge-red">Tanpa HP</span>` : ""}
                    </div>
                  </div>
                  <div class="record-card-actions">
                    <button class="btn btn-primary btn-sm btn-akibu-detail" data-id="${r.id}"><i data-lucide="folder-open"></i> Detail &amp; Edit</button>
                    ${!isDead && !hasActiveHamil && Number(r.pending_hamil_baru || 0) === 0 && (isKader || isBidanOrAdmin) ? `
                      <button class="btn btn-accent btn-sm btn-akibu-hamil" data-id="${r.id}">
                        <i data-lucide="heart-handshake"></i> ${isBidanOrAdmin ? "+ Mulai Hamil Baru" : "+ Lapor Hamil Baru"}
                      </button>
                    ` : ""}
                    ${!isDead && hasActiveHamil && Number(r.pending_lahir_baru || 0) === 0 && isKader ? `
                      <button class="btn btn-excel btn-sm btn-akibu-lahir" data-id="${r.id}">
                        <i data-lucide="baby"></i> Bantu Lapor Lahir
                      </button>
                    ` : ""}
                    ${!isDead && (isKader || isBidanOrAdmin) ? `
                      <button class="btn btn-outline btn-sm btn-akibu-keluhan" data-id="${r.id}">
                        <i data-lucide="message-square-warning"></i> Catat Keluhan
                      </button>
                    ` : ""}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `;
      }
      refreshIcons();

      document.getElementById("akibu-pagination").innerHTML = `
        <small style="color:var(--text-muted);">Halaman ${pag.page} dari ${pag.total_pages} (Total ${pag.total} akun ibu)</small>
        <div style="display:flex; gap:6px;">
          <button id="akibu-prev" class="btn btn-outline btn-sm" ${pag.page <= 1 ? "disabled" : ""}>Sebelumnya</button>
          <button id="akibu-next" class="btn btn-outline btn-sm" ${pag.page >= pag.total_pages ? "disabled" : ""}>Berikutnya</button>
        </div>
      `;
      document.getElementById("akibu-prev").onclick = () => { if (state.page > 1) { state.page--; loadList(); } };
      document.getElementById("akibu-next").onclick = () => { if (state.page < pag.total_pages) { state.page++; loadList(); } };

      box.querySelectorAll(".btn-akibu-detail").forEach((b) => {
        b.onclick = () => openIbuDetailModal(Number(b.dataset.id), user, loadList);
      });
      box.querySelectorAll(".btn-akibu-hamil").forEach((b) => {
        b.onclick = () => {
          const rec = lastRows.find((x) => Number(x.id) === Number(b.dataset.id));
          if (rec) openLaporHamilBaruModal(rec, user, loadList);
        };
      });
      box.querySelectorAll(".btn-akibu-lahir").forEach((b) => {
        b.onclick = () => {
          const rec = lastRows.find((x) => Number(x.id) === Number(b.dataset.id));
          if (rec) openKaderLaporLahirModal(rec, loadList);
        };
      });
      box.querySelectorAll(".btn-akibu-keluhan").forEach((b) => {
        b.onclick = () => {
          const rec = lastRows.find((x) => Number(x.id) === Number(b.dataset.id));
          if (rec) openBantuKeluhanModal(rec, loadList);
        };
      });
    } catch (err) {
      box.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
    }
  };

  document.getElementById("tab-akibu-all").onclick = () => {
    state.tipe_kontak = "";
    state.page = 1;
    document.getElementById("tab-akibu-all").classList.add("active");
    document.getElementById("tab-akibu-zero").classList.remove("active");
    loadList();
  };
  document.getElementById("tab-akibu-zero").onclick = () => {
    state.tipe_kontak = "kader";
    state.page = 1;
    document.getElementById("tab-akibu-zero").classList.add("active");
    document.getElementById("tab-akibu-all").classList.remove("active");
    loadList();
  };

  document.getElementById("akibu-search").addEventListener("input", debounce((e) => {
    state.q = e.target.value.trim();
    state.page = 1;
    loadList();
  }, 450));
  document.getElementById("akibu-status").onchange = (e) => { state.status_kia = e.target.value; state.page = 1; loadList(); };

  const posSel = document.getElementById("akibu-pos");
  if (posSel) posSel.onchange = (e) => { state.posyandu_id = e.target.value; state.page = 1; loadList(); };
  const desaSel = document.getElementById("akibu-desa");
  if (desaSel) {
    desaSel.onchange = async (e) => {
      state.desa_id = e.target.value;
      state.posyandu_id = "";
      state.page = 1;
      if (posSel) {
        try {
          const pRes = await apiFetch(`/api/master/posyandu?desa_id=${state.desa_id || ""}`);
          posList = pRes.data || [];
          posSel.innerHTML = `<option value="">Semua Posyandu</option>` +
            posList.map((p) => `<option value="${p.id}">${esc(p.nama_posyandu)}</option>`).join("");
        } catch {}
      }
      loadList();
    };
  }

  document.getElementById("btn-akibu-scan").onclick = () => {
    openQrScannerModal(async (kode) => {
      try {
        const res = await apiFetch(`/api/ibu/qr?kode=${encodeURIComponent(kode)}`);
        openIbuDetailModal(res.ibu.id, user, loadList);
      } catch (err) { showToast(err.message, "error"); }
    });
  };
  document.getElementById("btn-akibu-qr").onclick = () => printQrStickers(lastRows, "");
  const btnDaftar = document.getElementById("btn-akibu-daftar");
  if (btnDaftar) btnDaftar.onclick = () => openDaftarKilatModal(user, loadList, "hamil");

  loadList();
}
