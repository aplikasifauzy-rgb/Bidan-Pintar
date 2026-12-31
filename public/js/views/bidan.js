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
  fmtDayDate,
  getBidanSignature,
  openModal,
  refreshIcons,
  showToast,
  todayISO,
} from "../utils.js";
import { openImunisasiAnakModal } from "./balita.js";
import { openLaporHamilBaruModal } from "./akun_ibu.js";

const K_SPEC = [
  { key: "K1", range: "0–12 minggu", hasReq: true },
  { key: "K2", range: "13–24 minggu", hasReq: false },
  { key: "K3", range: "25–28 minggu", hasReq: false },
  { key: "K4", range: "29–32 minggu", hasReq: false },
  { key: "K5", range: "33–36 minggu", hasReq: true },
  { key: "K6", range: "37–40 minggu", hasReq: false },
];

let radarChartK = null;
let radarChartKondisi = null;
let radarChartBalita = null;

// ============================================================================
// A. DASHBOARD BIDAN INTERAKTIF (RAMAH BIDAN AWAM / SEPUH + FILTER + DIAGRAM)
// ============================================================================
export async function renderRadarView(container, user, { onNavigate } = {}) {
  let posyanduList = [];
  if (user.role !== "kader_posyandu") {
    try {
      const pRes = await apiFetch(`/api/master/posyandu?desa_id=${user.desa_id || ""}`);
      posyanduList = pRes.data || [];
    } catch {}
  }

  let filterState = {
    posyandu_id: user.role === "kader_posyandu" ? String(user.posyandu_id || "") : "",
    selectedK: "",
    selectedKondisi: "",
    selectedBalitaBucket: "",
  };

  const BALITA_BUCKET_LABELS = {
    u0_5: "0–5 bulan",
    u6_11: "6–11 bulan",
    u12_23: "12–23 bulan",
    u24_59: "24–59 bulan",
    u60_plus: ">= 60 bulan",
  };
  const BALITA_BUCKET_KEYS = ["u0_5", "u6_11", "u12_23", "u24_59", "u60_plus"];

  container.innerHTML = `
    <div class="toolbar">
      <div>
        <h2 style="margin:0; color:var(--navy); font-size:1.3rem;">Beranda Pemantauan Lapangan</h2>
        <small style="color:var(--text-muted); font-size:0.88rem;">
          ${esc(user.role === "kader_posyandu" ? (user.nama_posyandu || user.nama_desa || "Posyandu") : (user.nama_desa || "Semua Wilayah"))} • ${fmtDate(todayISO())}
        </small>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="btn-radar-scan" class="btn btn-accent">
          <i data-lucide="qr-code"></i> Scan QR
        </button>
        ${user.role !== "bidan_koordinator" ? `
          <button id="btn-radar-kilat" class="btn btn-primary">
            <i data-lucide="user-plus"></i> Daftar Ibu Hamil
          </button>
        ` : ""}
      </div>
    </div>

    <!-- PANEL FILTER RADAR: RINGKAS HANYA PILIH POSYANDU -->
    ${user.role !== "kader_posyandu" && posyanduList.length > 0 ? `
      <div class="card" style="background:var(--gold-soft); border-color:var(--gold-border);">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
          <div style="font-weight:800; color:var(--navy); font-size:0.98rem; display:flex; align-items:center; gap:8px;">
            <i data-lucide="sliders-horizontal"></i> Saring Data per Posyandu
          </div>
          <button id="btn-radar-reset" type="button" class="btn btn-outline btn-sm hidden">
            <i data-lucide="rotate-ccw"></i> Semua Posyandu
          </button>
        </div>
        <div class="form-group" style="max-width:420px; margin-bottom:0;">
          <select id="radar-filter-pos" class="form-control">
            <option value="">Semua Posyandu</option>
            ${posyanduList.map((p) => `<option value="${p.id}">${esc(p.nama_posyandu)} (${esc(p.dusun)})</option>`).join("")}
          </select>
        </div>
      </div>
    ` : ""}

    <div id="radar-dynamic-content">
      <div class="card">Memuat data &amp; diagram pemantauan...</div>
    </div>
  `;
  refreshIcons();

  document.getElementById("btn-radar-scan").onclick = () => {
    openQrScannerModal(async (kode) => {
      try {
        const res = await apiFetch(`/api/ibu/qr?kode=${encodeURIComponent(kode)}`);
        openIbuDetailModal(res.ibu.id, user, loadDashboard);
      } catch (err) { showToast(err.message, "error"); }
    });
  };
  const btnKilat = document.getElementById("btn-radar-kilat");
  if (btnKilat) btnKilat.onclick = () => openDaftarKilatModal(user, loadDashboard, "hamil");

  const syncResetBtn = () => {
    const btnReset = document.getElementById("btn-radar-reset");
    if (!btnReset) return;
    const isDefaultPos = user.role === "kader_posyandu" || !filterState.posyandu_id;
    const hasFilter = !isDefaultPos;
    btnReset.classList.toggle("hidden", !hasFilter);
  };

  const loadDashboard = async () => {
    syncResetBtn();
    const slot = document.getElementById("radar-dynamic-content");
    slot.innerHTML = `<div class="card">Menyegarkan data...</div>`;
    try {
      const qs = new URLSearchParams({
        ...(filterState.posyandu_id ? { posyandu_id: filterState.posyandu_id } : {}),
      });
      const data = await apiFetch(`/api/dashboard/radar?${qs}`);
      const {
        kpi,
        charts,
        periode,
        bayi_lahir_periode = [],
        menunggu_verifikasi_list = [],
        konfirmasi_kelahiran: konfirmasiKelahiran = [],
        konfirmasi_kehamilan: konfirmasiKehamilan = [],
        zona_merah,
        zona_kuning,
        imunisasi_jatuh_tempo = [],
        titip_pesan_kader = [],
      } = data;

      const kLists = charts?.k_lists || { K1: [], K2: [], K3: [], K4: [], K5: [], K6: [] };
      const ck = charts?.kategori_k || { K1: 0, K2: 0, K3: 0, K4: 0, K5: 0, K6: 0 };
      const cKond = charts?.kondisi || { aman: 0, resti: 0 };
      const cKondLists = charts?.kondisi_lists || { aman: [], resti: [] };
      const cK15 = charts?.k1_k5 || { k1_total: 0, k1_lengkap: 0, k5_total: 0, k5_lengkap: 0 };
      const cBal = charts?.balita || {
        kelompok_umur: { u0_5: 0, u6_11: 0, u12_23: 0, u24_59: 0, u60_plus: 0 },
        lists: { u0_5: [], u6_11: [], u12_23: [], u24_59: [], u60_plus: [] },
        jk: { L: 0, P: 0 },
        gizi: { normal: 0, pantauan: 0 },
        total: 0,
      };

      const needUrgent = konfirmasiKelahiran.length > 0 || konfirmasiKehamilan.length > 0 || (zona_merah?.keluhan?.length || 0) > 0 || (kpi.ibu_resti ?? 0) > 0;
      const periodeTxt = "Kondisi Hari Ini (Real-time)";

      slot.innerHTML = `
        <!-- RINGKASAN KONDISI LAPANGAN -->
        <div class="alert ${needUrgent ? "alert-red" : "alert-green"}" style="margin-bottom:14px;">
          <i data-lucide="${needUrgent ? "activity" : "check-circle-2"}"></i>
          <div style="flex:1;">
            <strong>Ringkasan Kondisi Lapangan (${esc(periodeTxt)}):</strong>
            ${needUrgent
              ? `Ada <strong>${kpi.ibu_resti ?? 0} ibu RESTI/HPL dekat</strong>, <strong>${zona_merah?.keluhan?.length || 0} keluhan aktif</strong>, <strong>${konfirmasiKelahiran.length} konfirmasi kelahiran</strong>, dan <strong>${konfirmasiKehamilan.length} laporan hamil baru</strong> yang perlu ditindaklanjuti.`
              : `Kondisi lapangan terpantau aman terkendali. Tidak ada keluhan darurat atau konfirmasi kelahiran tertunda.`}
            <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
              <span class="badge badge-navy">Kontrol/Nifas Minggu Ini: ${zona_kuning.length}</span>
              <span class="badge badge-gold">Imunisasi Jatuh Tempo: ${imunisasi_jatuh_tempo.length}</span>
              <span class="badge badge-green">K1 Lengkap: ${cK15.k1_lengkap}/${cK15.k1_total}</span>
              <span class="badge badge-green">K5 Lengkap: ${cK15.k5_lengkap}/${cK15.k5_total}</span>
            </div>
          </div>
        </div>

        <!-- KOTAK INFORMASI INTERAKTIF (BISA DIKLIK) -->
        <div class="kpi-grid">
          <div class="kpi-card" data-go="ibu" style="cursor:pointer;" title="Buka Kohort Ibu Hamil">
            <div class="icon-badge navy"><i data-lucide="users"></i></div>
            <div><div class="kpi-value">${kpi.ibu_hamil_aktif}</div><div class="kpi-label">Ibu Hamil Aktif →</div></div>
          </div>
          <div class="kpi-card" data-scroll-merah="1" style="cursor:pointer;" title="Lihat Daftar RESTI & Prioritas Merah">
            <div class="icon-badge red"><i data-lucide="alert-octagon"></i></div>
            <div><div class="kpi-value" style="color:var(--red);">${kpi.ibu_resti ?? kpi.ibu_risti ?? 0}</div><div class="kpi-label">Ibu RESTI / HPL &le; 14h ↓</div></div>
          </div>
          <div class="kpi-card" data-go="nifas" style="cursor:pointer;" title="Buka Persalinan & Nifas">
            <div class="icon-badge gold"><i data-lucide="heart-pulse"></i></div>
            <div><div class="kpi-value">${kpi.nifas_aktif ?? 0}</div><div class="kpi-label">Ibu Nifas (KF) →</div></div>
          </div>
          <div class="kpi-card" data-go="balita" style="cursor:pointer;" title="Buka Balita & Imunisasi">
            <div class="icon-badge green"><i data-lucide="baby"></i></div>
            <div><div class="kpi-value">${kpi.balita_aktif}</div><div class="kpi-label">Bayi &amp; Balita →</div></div>
          </div>
          <div class="kpi-card" data-open-lahir="1" style="cursor:pointer;" title="Lihat Daftar Bayi Lahir">
            <div class="icon-badge gold"><i data-lucide="sparkles"></i></div>
            <div><div class="kpi-value" style="color:var(--green);">${kpi.lahir_bulan_ini ?? 0}</div><div class="kpi-label">Lahir Bulan Ini ↗</div></div>
          </div>
          <div class="kpi-card" data-open-verif="1" style="cursor:pointer;" title="Lihat Daftar Menunggu Persetujuan">
            <div class="icon-badge ${kpi.menunggu_verifikasi > 0 ? "gold" : "navy"}"><i data-lucide="user-check"></i></div>
            <div><div class="kpi-value">${kpi.menunggu_verifikasi ?? 0}</div><div class="kpi-label">Menunggu Verifikasi ↗</div></div>
          </div>
          ${(kpi.konfirmasi_lahir ?? 0) > 0 ? `
            <div class="kpi-card" data-scroll-konf="1" style="cursor:pointer; border-color:var(--red); background:var(--red-bg);">
              <div class="icon-badge red"><i data-lucide="bell-ring"></i></div>
              <div><div class="kpi-value" style="color:var(--red);">${kpi.konfirmasi_lahir}</div><div class="kpi-label">Konfirmasi Lahir ↓</div></div>
            </div>
          ` : ""}
          ${(kpi.konfirmasi_hamil ?? 0) > 0 ? `
            <div class="kpi-card" data-scroll-konf-hamil="1" style="cursor:pointer; border-color:var(--gold-border); background:var(--gold-soft);">
              <div class="icon-badge gold"><i data-lucide="heart-handshake"></i></div>
              <div><div class="kpi-value" style="color:var(--navy);">${kpi.konfirmasi_hamil}</div><div class="kpi-label">Konfirmasi Hamil Baru ↓</div></div>
            </div>
          ` : ""}
        </div>

        <!-- KONFIRMASI KELAHIRAN DARI WARGA -->
        ${konfirmasiKelahiran.length > 0 ? `
          <div id="radar-konfirmasi-lahir" class="card" style="border-top:4px solid var(--red); margin-bottom:14px;">
            <div class="card-header">
              <h3 class="card-title" style="color:var(--red);"><span class="icon-badge red"><i data-lucide="baby"></i></span> Konfirmasi Kelahiran Warga (${konfirmasiKelahiran.length})</h3>
            </div>
            <div class="mobile-card-list">
              ${konfirmasiKelahiran.map((kl) => `
                <div class="record-card risti">
                  <div class="record-card-top">
                    <div>
                      <strong>Ibu ${esc(kl.nama_ibu)}</strong> <span class="badge badge-navy">${esc(kl.kode_qr)}</span> • ${esc(kl.nama_posyandu || kl.dusun || "-")}<br>
                      <small>Bayi: <strong>${esc(kl.nama_anak || "Bayi")}</strong> (${esc(kl.jenis_kelamin)}) • Lahir <strong>${fmtDate(kl.tgl_persalinan)}</strong> • ${esc(kl.cara_persalinan)} • BB ${kl.bb_lahir_kg ?? "-"} kg</small>
                    </div>
                  </div>
                  <div class="record-card-actions">
                    ${["super_admin", "bidan_desa"].includes(user.role) ? `
                      <button class="btn btn-excel btn-sm btn-konf-lahir" data-id="${kl.id}" data-nama="${esc(kl.nama_ibu)}"><i data-lucide="check"></i> Konfirmasi → Nifas &amp; Bayi</button>
                      <button class="btn btn-danger btn-sm btn-tolak-lahir" data-id="${kl.id}" data-nama="${esc(kl.nama_ibu)}">Tolak</button>
                    ` : `<span class="badge badge-gold">Menunggu Konfirmasi Bidan</span>`}
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        ` : ""}

        <!-- KONFIRMASI KEHAMILAN BARU (WARGA / KADER) -->
        ${konfirmasiKehamilan.length > 0 ? `
          <div id="radar-konfirmasi-hamil" class="card" style="border-top:4px solid var(--gold); margin-bottom:14px;">
            <div class="card-header">
              <h3 class="card-title" style="color:var(--navy);"><span class="icon-badge gold"><i data-lucide="heart-handshake"></i></span> Konfirmasi Kehamilan Baru (${konfirmasiKehamilan.length})</h3>
            </div>
            <div class="mobile-card-list">
              ${konfirmasiKehamilan.map((kh) => `
                <div class="record-card kuning">
                  <div class="record-card-top">
                    <div>
                      <strong>Ibu ${esc(kh.nama_ibu)}</strong> <span class="badge badge-navy">${esc(kh.kode_qr)}</span>
                      <span class="badge badge-gold">Pelapor: ${esc(kh.dilaporkan_oleh)}</span>
                      ${kh.tipe_kontak === "kader" ? `<span class="badge badge-red">Tanpa HP</span>` : ""}
                      <div style="font-size:0.83rem; color:var(--text-muted); margin-top:2px;">
                        ${esc(kh.nama_posyandu || kh.dusun || "-")} • G${kh.kehamilan_ke}P${kh.paritas}A${kh.abortus} • HPHT: <strong>${fmtDate(kh.hpht)}</strong> • HPL: <strong>${fmtDate(kh.hpl)}</strong>
                      </div>
                      ${kh.keluhan_awal ? `<small>Catatan: ${esc(kh.keluhan_awal)}</small>` : ""}
                    </div>
                  </div>
                  <div class="record-card-actions">
                    ${["super_admin", "bidan_desa"].includes(user.role) ? `
                      <button class="btn btn-excel btn-sm btn-konf-hamil" data-id="${kh.id}" data-nama="${esc(kh.nama_ibu)}"><i data-lucide="check"></i> Konfirmasi → Aktifkan Hamil</button>
                      <button class="btn btn-danger btn-sm btn-tolak-hamil" data-id="${kh.id}" data-nama="${esc(kh.nama_ibu)}">Tolak</button>
                    ` : `<span class="badge badge-gold">Menunggu Konfirmasi Bidan</span>`}
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        ` : ""}

        <!-- DIAGRAM VISUAL INTERAKTIF (KLIK BATANG / SEGMEN UNTUK MELIHAT DATA) -->
        <div class="dashboard-charts-grid">
          <div class="card" style="margin-bottom:0;">
            <h3 class="card-title" style="margin-bottom:4px;">
              <span class="icon-badge navy"><i data-lucide="bar-chart-3"></i></span>
              Grafik Ibu Hamil per Kategori K1–K6
            </h3>
            <small style="color:var(--text-muted); display:block; margin-bottom:8px;">Klik batang K1–K6 untuk melihat daftar ibu</small>
            <div style="height:220px; position:relative;">
              <canvas id="chart-radar-k"></canvas>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:10px;">
              ${["K1","K2","K3","K4","K5","K6"].map((kKey) => `
                <button type="button" class="btn btn-sm ${filterState.selectedK === kKey ? "btn-primary" : "btn-outline"} btn-radar-k-box" data-k="${kKey}" style="min-height:32px; padding:0 10px; font-size:0.8rem;">
                  ${kKey}: <strong>${ck[kKey] ?? 0}</strong>
                </button>
              `).join("")}
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; font-size:0.84rem;">
              <span class="badge badge-gold">K1 Lengkap (Puskes+Lab+USG): ${cK15.k1_lengkap}/${cK15.k1_total}</span>
              <span class="badge badge-navy">K5 Lengkap (Puskes+Lab+USG): ${cK15.k5_lengkap}/${cK15.k5_total}</span>
            </div>
            ${filterState.selectedK ? `
              <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border);">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                  <strong style="color:var(--navy);">Daftar Ibu Kategori ${esc(filterState.selectedK)} (${(kLists[filterState.selectedK] || []).length})</strong>
                  <button type="button" id="btn-close-k-list" class="btn btn-outline btn-sm">Tutup</button>
                </div>
                ${(kLists[filterState.selectedK] || []).length === 0 ? `<small style="color:var(--text-muted);">Tidak ada ibu pada kategori ini.</small>` : `
                  <div class="mobile-card-list">
                    ${(kLists[filterState.selectedK] || []).map((item) => {
                      const wa = buildReminderWaLink({ ...item, jenis_jadwal: `pemeriksaan ${filterState.selectedK}` }, user);
                      return `
                        <div class="record-card ${item.is_risti ? "risti" : ""}">
                          <div class="record-card-top">
                            <div>
                              <strong>${esc(item.nama_lengkap)}</strong>
                              <span class="badge badge-navy">${esc(item.kode_qr)}</span>
                              ${item.is_risti ? `<span class="badge badge-red">RESTI</span>` : `<span class="badge badge-green">Aman</span>`}
                              ${filterState.selectedK === "K1" ? `<span class="badge ${item.k1_lengkap ? "badge-green" : "badge-gold"}">${item.k1_lengkap ? "K1 Lengkap" : "K1 Belum Lengkap"}</span>` : ""}
                              ${filterState.selectedK === "K5" ? `<span class="badge ${item.k5_lengkap ? "badge-green" : "badge-gold"}">${item.k5_lengkap ? "K5 Lengkap" : "K5 Belum Lengkap"}</span>` : ""}
                              <div style="font-size:0.82rem; color:var(--text-muted); margin-top:2px;">${esc(item.nama_posyandu)} • UK ${item.usia_kehamilan_minggu} mg • HPL ${fmtDate(item.hpl)}</div>
                            </div>
                            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                              <button class="btn btn-primary btn-sm btn-open-detail" data-id="${item.ibu_id}">Detail</button>
                              ${wa ? `<a href="${wa}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="message-circle"></i> WA</a>` : ""}
                            </div>
                          </div>
                        </div>
                      `;
                    }).join("")}
                  </div>
                `}
              </div>
            ` : ""}
          </div>

          <div class="card" style="margin-bottom:0;">
            <h3 class="card-title" style="margin-bottom:4px;">
              <span class="icon-badge red"><i data-lucide="pie-chart"></i></span>
              Perbandingan Kondisi Ibu Hamil
            </h3>
            <small style="color:var(--text-muted); display:block; margin-bottom:8px;">Klik warna Hijau (Aman) atau Merah (RESTI) untuk lihat daftarnya</small>
            <div style="height:220px; position:relative;">
              <canvas id="chart-radar-kondisi"></canvas>
            </div>
            <div style="display:flex; justify-content:center; gap:10px; margin-top:10px; flex-wrap:wrap;">
              <button type="button" class="btn btn-sm ${filterState.selectedKondisi === "aman" ? "btn-excel" : "btn-outline"} btn-radar-kond" data-kond="aman">● Aman: ${cKond.aman} Ibu</button>
              <button type="button" class="btn btn-sm ${filterState.selectedKondisi === "resti" ? "btn-danger" : "btn-outline"} btn-radar-kond" data-kond="resti">● RESTI: ${cKond.resti} Ibu</button>
            </div>
            ${filterState.selectedKondisi ? `
              <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border);">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                  <strong style="color:var(--navy);">Daftar Ibu Kondisi ${filterState.selectedKondisi === "resti" ? "RESTI" : "Aman"} (${(cKondLists[filterState.selectedKondisi] || []).length})</strong>
                  <button type="button" id="btn-close-kond-list" class="btn btn-outline btn-sm">Tutup</button>
                </div>
                <div class="mobile-card-list">
                  ${(cKondLists[filterState.selectedKondisi] || []).slice(0, 15).map((item) => `
                    <div class="record-card ${item.is_risti ? "risti" : ""}">
                      <div class="record-card-top">
                        <div>
                          <strong>${esc(item.nama_lengkap)}</strong> <span class="badge badge-navy">${esc(item.kategori_k)}</span>
                          <div style="font-size:0.8rem; color:var(--text-muted);">${esc(item.nama_posyandu)} • UK ${item.usia_kehamilan_minggu} mg • HPL ${fmtDate(item.hpl)}</div>
                        </div>
                        <button class="btn btn-primary btn-sm btn-open-detail" data-id="${item.ibu_id}">Detail</button>
                      </div>
                    </div>
                  `).join("") || `<small style="color:var(--text-muted);">Tidak ada data.</small>`}
                </div>
              </div>
            ` : ""}
          </div>
        </div>

        <!-- GRAFIK BALITA INTERAKTIF -->
        <div class="card" style="margin-top:14px; margin-bottom:0;">
          <div class="card-header" style="margin-bottom:4px;">
            <div>
              <h3 class="card-title">
                <span class="icon-badge green"><i data-lucide="baby"></i></span>
                Grafik Balita per Kelompok Umur (${cBal.total} Balita Aktif)
              </h3>
              <small style="color:var(--text-muted);">Klik batang kelompok umur untuk melihat daftar balita di kelompok tersebut</small>
            </div>
          </div>
          <div style="height:220px; position:relative;">
            <canvas id="chart-radar-balita"></canvas>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px; font-size:0.84rem;">
            <span class="badge badge-navy">Laki-laki: ${cBal.jk.L}</span>
            <span class="badge badge-gold">Perempuan: ${cBal.jk.P}</span>
            <span class="badge badge-green">Gizi Normal: ${cBal.gizi.normal}</span>
            <span class="badge ${cBal.gizi.pantauan > 0 ? "badge-red" : "badge-green"}">Perlu Pantauan: ${cBal.gizi.pantauan}</span>
          </div>
          ${filterState.selectedBalitaBucket ? `
            <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border);">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <strong style="color:var(--navy);">Daftar Balita Usia ${esc(BALITA_BUCKET_LABELS[filterState.selectedBalitaBucket] || "")} (${(cBal.lists?.[filterState.selectedBalitaBucket] || []).length})</strong>
                <button type="button" id="btn-close-bal-list" class="btn btn-outline btn-sm">Tutup</button>
              </div>
              <div class="mobile-card-list">
                ${(cBal.lists?.[filterState.selectedBalitaBucket] || []).slice(0, 20).map((b) => `
                  <div class="record-card ${b.is_stunting_alert ? "risti" : ""}">
                    <div class="record-card-top">
                      <div>
                        <strong>${esc(b.nama_anak)}</strong> (${b.jenis_kelamin}) • Usia <strong>${b.usia_bulan} bln</strong>
                        <div style="font-size:0.82rem; color:var(--text-muted);">Ibu ${esc(b.nama_ibu)} (${esc(b.kode_qr)}) • ${esc(b.nama_posyandu)} • <span class="badge ${b.is_stunting_alert ? "badge-red" : "badge-green"}">${esc(b.status_gizi_terakhir)}</span></div>
                      </div>
                      <button class="btn btn-primary btn-sm btn-radar-anak-imun" data-id="${b.id}"><i data-lucide="syringe"></i> Imunisasi</button>
                    </div>
                  </div>
                `).join("") || `<small style="color:var(--text-muted);">Tidak ada balita pada kelompok umur ini.</small>`}
              </div>
            </div>
          ` : ""}
        </div>

        <!-- ZONA MERAH (PULL-DOWN) -->
        <details id="radar-zona-merah" class="bp-accordion accent-red" open style="margin-top:16px;">
          <summary><div class="acc-left"><span class="icon-badge red"><i data-lucide="siren"></i></span><span>PRIORITAS MERAH — Ibu RESTI, Keluhan &amp; HPL Dekat (${zona_merah.risti_hpl.length + zona_merah.keluhan.length})</span></div><i data-lucide="chevron-down" class="acc-chevron"></i></summary>
          <div class="acc-body">
          ${zona_merah.keluhan.length > 0 ? `
            <h4 style="margin:0 0 8px; color:var(--red);">Keluhan Warga Belum Selesai (${zona_merah.keluhan.length})</h4>
            <div class="mobile-card-list" style="margin-bottom:14px;">
              ${zona_merah.keluhan.map((k) => {
                const wa = buildWaLink(k.no_wa || k.no_wa_kader, `Assalamu'alaikum Wr. Wb. Ibu ${k.nama_lengkap},\nSemoga Ibu segera membaik. Saya ingin menindaklanjuti keluhan yang Ibu sampaikan:\n"${k.isi_keluhan}"\n\nBagaimana kondisi Ibu saat ini? Silakan kabari kami ya Bu.\n\nSalam hangat,\n*${getBidanSignature(k.nama_bidan_pj, user)}*`);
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

          <h4 style="margin:0 0 8px; color:var(--navy);">Ibu Hamil RESTI &amp; HPL &le; 14 Hari (${zona_merah.risti_hpl.length})</h4>
          ${zona_merah.risti_hpl.length === 0 ? `<p style="color:var(--text-muted); margin:0;">Tidak ada pasien RESTI pada filter ini.</p>` : `
            <div class="mobile-card-list">
              ${zona_merah.risti_hpl.map((r) => {
                const wa = buildReminderWaLink({ ...r, jenis_jadwal: "pemantauan RESTI / persiapan persalinan" }, user);
                return `
                  <div class="record-card risti">
                    <div class="record-card-top">
                      <div>
                        <strong>${esc(r.nama_lengkap)}</strong>
                        <span class="badge badge-navy">${esc(r.kategori_k || "K1")}</span>
                        <span class="badge badge-red">RESTI</span>
                        <div style="font-size:0.86rem; color:var(--text-muted);">${esc(r.nama_posyandu || r.dusun || "-")} • UK ${r.usia_kehamilan_minggu} mg • HPL ${fmtDate(r.hpl)}</div>
                      </div>
                    </div>
                    <div style="font-size:0.88rem; color:var(--red); font-weight:600;">${esc(r.faktor_risti || "HPL <= 14 hari")}</div>
                    ${r.riwayat_penyakit ? `<div style="font-size:0.82rem; color:var(--navy);"><strong>Riwayat Penyakit:</strong> ${esc(r.riwayat_penyakit)}</div>` : ""}
                    <div class="record-card-actions">
                      <button class="btn btn-primary btn-sm btn-open-detail" data-id="${r.ibu_id}">Buka &amp; Monitor K1–K6</button>
                      ${wa ? `<a href="${wa}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="message-circle"></i> Hubungi WA</a>` : ""}
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          `}
          </div>
        </details>

        <!-- PENGINGAT IMUNISASI BALITA JATUH TEMPO (PULL-DOWN) -->
        ${imunisasi_jatuh_tempo.length > 0 ? `
          <details class="bp-accordion accent-green">
            <summary><div class="acc-left"><span class="icon-badge green"><i data-lucide="syringe"></i></span><span>Jadwal Imunisasi Bayi/Balita Jatuh Tempo (${imunisasi_jatuh_tempo.length})</span></div><i data-lucide="chevron-down" class="acc-chevron"></i></summary>
            <div class="acc-body">
              <div class="mobile-card-list">
                ${imunisasi_jatuh_tempo.slice(0, 15).map((im) => {
                  const sigIm = getBidanSignature(im.nama_bidan_pj, user);
                  const tglIm = fmtDayDate(im.tgl_jatuh_tempo);
                  const lokIm = im.nama_posyandu ? `Posyandu ${im.nama_posyandu}` : "Posyandu / Bidan Desa";
                  const msg = [
                    `Assalamu'alaikum Wr. Wb. Bunda *${im.nama_lengkap}* yang berbahagia,`,
                    `Semoga Bunda dan ananda *${im.nama_anak}* selalu sehat dan ceria.`,
                    ``,
                    `Kami ingin mengingatkan jadwal imunisasi untuk si kecil:`,
                    `• *Nama Anak* : ${im.nama_anak}`,
                    `• *Jenis Vaksin* : ${im.jenis_vaksin} (usia ${im.usia_bulan ?? 0} bln)`,
                    ...(im.fungsi ? [`• *Manfaat* : ${im.fungsi}`] : []),
                    `• *Hari / Tanggal* : ${tglIm}`,
                    `• *Tempat* : ${lokIm}`,
                    ``,
                    `Jangan lupa membawa *Buku KIA (Pink)* ya Bunda. Sampai jumpa di lokasi!`,
                    ``,
                    `Salam hangat,`,
                    `*${sigIm}*`,
                  ].join("\n");
                  const msgKaderIm = [
                    `Assalamu'alaikum Wr. Wb. Ibu Kader ${im.nama_kader_pj || ""},`,
                    `Mohon bantuan titip sampaikan jadwal imunisasi kepada *Ibu ${im.nama_lengkap}* (${im.kode_qr}):`,
                    `• *Nama Anak* : ${im.nama_anak}`,
                    `• *Jenis Vaksin* : ${im.jenis_vaksin}`,
                    `• *Hari / Tanggal* : ${tglIm}`,
                    `• *Tempat* : ${lokIm}`,
                    ``,
                    `Terima kasih banyak atas bantuannya.`,
                    `Salam hangat,`,
                    `*${sigIm}*`,
                  ].join("\n");
                  const wa = im.tipe_kontak === "kader"
                    ? buildWaLink(im.no_wa_kader, msgKaderIm)
                    : buildWaLink(im.no_wa, msg);
                  return `
                    <div class="record-card kuning">
                      <div class="record-card-top">
                        <div>
                          <strong>${esc(im.nama_anak)}</strong> — <span class="badge badge-navy">${esc(im.jenis_vaksin)} (${Number(im.usia_bulan || 0)} bln)</span>
                          <div style="font-size:0.84rem; color:var(--text-muted);">Ibu ${esc(im.nama_lengkap)} (${esc(im.nama_posyandu || im.dusun || "-")}) • Jadwal: <strong>${fmtDate(im.tgl_jatuh_tempo)}</strong></div>
                        </div>
                      </div>
                      <div class="record-card-actions">
                        ${["super_admin", "bidan_desa", "kader_posyandu"].includes(user.role) ? `<button class="btn btn-excel btn-sm btn-quick-klaim" data-id="${im.imunisasi_id}"><i data-lucide="check"></i> Klaim Sudah</button>` : ""}
                        ${wa ? `<a href="${wa}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="send"></i> Ingatkan WA</a>` : ""}
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          </details>
        ` : ""}

        <!-- ZONA KUNING (PULL-DOWN) -->
        <details class="bp-accordion accent-gold">
          <summary><div class="acc-left"><span class="icon-badge gold"><i data-lucide="calendar-clock"></i></span><span>JADWAL MINGGU INI — Kontrol ANC &amp; Nifas (${zona_kuning.length})</span></div><i data-lucide="chevron-down" class="acc-chevron"></i></summary>
          <div class="acc-body">
          ${zona_kuning.length === 0 ? `<p style="color:var(--text-muted); margin:0;">Semua jadwal minggu ini aman terkendali.</p>` : `
            <div class="mobile-card-list">
              ${zona_kuning.map((z) => {
                const wa = buildReminderWaLink(z, user);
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
                      ${wa ? `<a href="${wa}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="send"></i> Kirim WA</a>` : `<span class="badge badge-gold">Titip Kader</span>`}
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          `}
          </div>
        </details>

        <!-- REKAP TITIP PESAN PER KADER -->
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
                const waKader = buildTitipKaderWaLink(g, user);
                return `
                  <div class="record-card">
                    <div class="record-card-top">
                      <div>
                        <strong>${esc(g.nama_posyandu)} (${esc(g.dusun)})</strong>
                        <div style="font-size:0.84rem; color:var(--text-muted);">Kader: ${esc(g.nama_kader_pj)} • ${g.daftar_warga.length} warga tanpa HP</div>
                      </div>
                      ${waKader ? `<a href="${waKader}" target="_blank" rel="noopener" class="btn btn-wa btn-sm"><i data-lucide="send"></i> Kirim ke Kader</a>` : `<span class="badge badge-red">No WA Kader Kosong</span>`}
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

      // Render Interactive Chart.js Diagrams (klik batang/segmen -> drill-down daftar!)
      if (window.Chart) {
        if (radarChartK) { try { radarChartK.destroy(); } catch {} }
        if (radarChartKondisi) { try { radarChartKondisi.destroy(); } catch {} }
        if (radarChartBalita) { try { radarChartBalita.destroy(); } catch {} }

        const kKeys = ["K1", "K2", "K3", "K4", "K5", "K6"];
        const ctxK = document.getElementById("chart-radar-k")?.getContext("2d");
        if (ctxK) {
          radarChartK = new window.Chart(ctxK, {
            type: "bar",
            data: {
              labels: ["K1 (0-12m)", "K2 (13-24m)", "K3 (25-28m)", "K4 (29-32m)", "K5 (33-36m)", "K6 (37-40m)"],
              datasets: [{
                label: "Jumlah Ibu Hamil",
                data: kKeys.map((k) => ck[k] || 0),
                backgroundColor: ["#F5B700", "#0F2540", "#1B3B6F", "#1B3B6F", "#F5B700", "#15803D"],
                borderRadius: 8,
              }],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              onClick: (_evt, els) => {
                if (els && els.length > 0) {
                  const chosen = kKeys[els[0].index];
                  filterState.selectedK = filterState.selectedK === chosen ? "" : chosen;
                  loadDashboard();
                }
              },
              plugins: { legend: { display: false } },
              scales: {
                y: { beginAtZero: true, ticks: { stepSize: 1, font: { size: 12, weight: "bold" } } },
                x: { ticks: { font: { size: 11, weight: "bold" } }, grid: { display: false } },
              },
            },
          });
        }

        const ctxKond = document.getElementById("chart-radar-kondisi")?.getContext("2d");
        if (ctxKond) {
          radarChartKondisi = new window.Chart(ctxKond, {
            type: "doughnut",
            data: {
              labels: ["Kondisi Aman", "RESTI (Risiko Tinggi)"],
              datasets: [{
                data: [cKond.aman, cKond.resti],
                backgroundColor: ["#15803D", "#DC2626"],
                borderWidth: 2,
                borderColor: "#FFFFFF",
              }],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              cutout: "58%",
              onClick: (_evt, els) => {
                if (els && els.length > 0) {
                  const chosen = els[0].index === 0 ? "aman" : "resti";
                  filterState.selectedKondisi = filterState.selectedKondisi === chosen ? "" : chosen;
                  loadDashboard();
                }
              },
              plugins: { legend: { display: false } },
            },
          });
        }

        const ctxBal = document.getElementById("chart-radar-balita")?.getContext("2d");
        if (ctxBal) {
          const ku = cBal.kelompok_umur || {};
          radarChartBalita = new window.Chart(ctxBal, {
            type: "bar",
            data: {
              labels: ["0–5 bln", "6–11 bln", "12–23 bln", "24–59 bln", ">= 60 bln"],
              datasets: [{
                label: "Jumlah Balita",
                data: BALITA_BUCKET_KEYS.map((bk) => ku[bk] || 0),
                backgroundColor: ["#F5B700", "#15803D", "#0F2540", "#1B3B6F", "#64748B"],
                borderRadius: 8,
              }],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              onClick: (_evt, els) => {
                if (els && els.length > 0) {
                  const chosen = BALITA_BUCKET_KEYS[els[0].index];
                  filterState.selectedBalitaBucket = filterState.selectedBalitaBucket === chosen ? "" : chosen;
                  loadDashboard();
                }
              },
              plugins: { legend: { display: false } },
              scales: {
                y: { beginAtZero: true, ticks: { stepSize: 1, font: { size: 12, weight: "bold" } } },
                x: { ticks: { font: { size: 11, weight: "bold" } }, grid: { display: false } },
              },
            },
          });
        }
      }

      // Event bindings KPI & drill-downs
      slot.querySelectorAll("[data-go]").forEach((card) => {
        card.onclick = () => { if (onNavigate) onNavigate(card.dataset.go); };
      });
      slot.querySelectorAll("[data-scroll-merah]").forEach((card) => {
        card.onclick = () => {
          const det = document.getElementById("radar-zona-merah");
          if (det) { det.open = true; det.scrollIntoView({ behavior: "smooth" }); }
        };
      });
      slot.querySelectorAll("[data-scroll-konf]").forEach((card) => {
        card.onclick = () => document.getElementById("radar-konfirmasi-lahir")?.scrollIntoView({ behavior: "smooth" });
      });
      slot.querySelectorAll("[data-scroll-konf-hamil]").forEach((card) => {
        card.onclick = () => document.getElementById("radar-konfirmasi-hamil")?.scrollIntoView({ behavior: "smooth" });
      });
      slot.querySelectorAll(".btn-konf-hamil").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const r = await apiFetch("/api/kehamilan/lapor", { method: "PUT", body: { id: Number(btn.dataset.id), action: "konfirmasi" } });
            showToast(r.message, "success");
            loadDashboard();
          } catch (err) { showToast(err.message, "error"); }
        };
      });
      slot.querySelectorAll(".btn-tolak-hamil").forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm(`Tolak laporan kehamilan baru dari Ibu ${btn.dataset.nama}?`)) return;
          try {
            const r = await apiFetch("/api/kehamilan/lapor", { method: "PUT", body: { id: Number(btn.dataset.id), action: "tolak" } });
            showToast(r.message, "info");
            loadDashboard();
          } catch (err) { showToast(err.message, "error"); }
        };
      });
      slot.querySelectorAll("[data-open-lahir]").forEach((card) => {
        card.onclick = () => {
          openModal(`Daftar Bayi Lahir (${periode?.ym || kpi.bulan_ini}) — ${bayi_lahir_periode.length} Bayi`, `
            ${bayi_lahir_periode.length === 0 ? `<div class="alert alert-gold">Belum ada bayi lahir tercatat pada periode ini.</div>` : `
              <div class="mobile-card-list">
                ${bayi_lahir_periode.map((a) => `
                  <div class="record-card">
                    <div class="record-card-top">
                      <div>
                        <strong>${esc(a.nama_anak)}</strong> (${a.jenis_kelamin}) • Lahir <strong>${fmtDate(a.tgl_lahir)}</strong>
                        <div style="font-size:0.82rem; color:var(--text-muted);">Ibu ${esc(a.nama_ibu)} (${esc(a.kode_qr)}) • ${esc(a.nama_posyandu || "-")} • BB ${a.bb_lahir_kg ?? "-"} kg</div>
                      </div>
                      <button class="btn btn-primary btn-sm btn-modal-anak-imun" data-id="${a.id}"><i data-lucide="syringe"></i> Imunisasi</button>
                    </div>
                  </div>
                `).join("")}
              </div>
            `}
          `);
          document.querySelectorAll(".btn-modal-anak-imun").forEach((b) => {
            b.onclick = () => openImunisasiAnakModal(Number(b.dataset.id), user, loadDashboard);
          });
        };
      });
      slot.querySelectorAll("[data-open-verif]").forEach((card) => {
        card.onclick = () => {
          openModal(`Ibu Menunggu Verifikasi (${menunggu_verifikasi_list.length})`, `
            ${menunggu_verifikasi_list.length === 0 ? `<div class="alert alert-green">Tidak ada pendaftaran ibu yang menunggu persetujuan.</div>` : `
              <div class="mobile-card-list">
                ${menunggu_verifikasi_list.map((v) => `
                  <div class="record-card kuning">
                    <div class="record-card-top">
                      <div>
                        <strong>${esc(v.nama_lengkap)}</strong> <span class="badge badge-navy">${esc(v.kode_qr)}</span>
                        <div style="font-size:0.82rem; color:var(--text-muted);">NIK: ${esc(v.nik || "-")} • ${esc(v.nama_posyandu || v.dusun || "-")}</div>
                      </div>
                      <button class="btn btn-primary btn-sm btn-modal-open-ibu" data-id="${v.ibu_id}">Buka &amp; Setujui</button>
                    </div>
                  </div>
                `).join("")}
              </div>
            `}
          `);
          document.querySelectorAll(".btn-modal-open-ibu").forEach((b) => {
            b.onclick = () => openIbuDetailModal(Number(b.dataset.id), user, loadDashboard);
          });
        };
      });

      slot.querySelectorAll(".btn-radar-k-box").forEach((btn) => {
        btn.onclick = () => {
          filterState.selectedK = filterState.selectedK === btn.dataset.k ? "" : btn.dataset.k;
          loadDashboard();
        };
      });
      const btnCloseK = document.getElementById("btn-close-k-list");
      if (btnCloseK) btnCloseK.onclick = () => { filterState.selectedK = ""; loadDashboard(); };

      slot.querySelectorAll(".btn-radar-kond").forEach((btn) => {
        btn.onclick = () => {
          filterState.selectedKondisi = filterState.selectedKondisi === btn.dataset.kond ? "" : btn.dataset.kond;
          loadDashboard();
        };
      });
      const btnCloseKond = document.getElementById("btn-close-kond-list");
      if (btnCloseKond) btnCloseKond.onclick = () => { filterState.selectedKondisi = ""; loadDashboard(); };

      const btnCloseBal = document.getElementById("btn-close-bal-list");
      if (btnCloseBal) btnCloseBal.onclick = () => { filterState.selectedBalitaBucket = ""; loadDashboard(); };
      slot.querySelectorAll(".btn-radar-anak-imun").forEach((b) => {
        b.onclick = () => openImunisasiAnakModal(Number(b.dataset.id), user, loadDashboard);
      });

      slot.querySelectorAll(".btn-konf-lahir").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const r = await apiFetch("/api/kelahiran", { method: "PUT", body: { id: Number(btn.dataset.id), action: "konfirmasi" } });
            showToast(r.message, "success");
            loadDashboard();
          } catch (err) { showToast(err.message, "error"); }
        };
      });
      slot.querySelectorAll(".btn-tolak-lahir").forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm(`Tolak laporan kelahiran dari Ibu ${btn.dataset.nama}?`)) return;
          try {
            const r = await apiFetch("/api/kelahiran", { method: "PUT", body: { id: Number(btn.dataset.id), action: "tolak" } });
            showToast(r.message, "info");
            loadDashboard();
          } catch (err) { showToast(err.message, "error"); }
        };
      });

      slot.querySelectorAll(".btn-open-detail").forEach((b) => {
        b.onclick = () => openIbuDetailModal(Number(b.dataset.id), user, loadDashboard);
      });

      slot.querySelectorAll(".btn-quick-klaim").forEach((b) => {
        b.onclick = async () => {
          try {
            const r = await apiFetch("/api/balita/imunisasi", {
              method: "PUT",
              body: { id: Number(b.dataset.id), status: "sudah" },
            });
            showToast(r.message, "success");
            loadDashboard();
          } catch (err) { showToast(err.message, "error"); }
        };
      });

      slot.querySelectorAll(".btn-jawab-keluhan").forEach((b) => {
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
              loadDashboard();
            } catch (err) { showToast(err.message, "error"); }
          };
        };
      });
    } catch (err) {
      slot.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
    }
  };

  const posEl = document.getElementById("radar-filter-pos");
  if (posEl) posEl.onchange = (e) => { filterState.posyandu_id = e.target.value; filterState.selectedK = ""; filterState.selectedKondisi = ""; filterState.selectedBalitaBucket = ""; loadDashboard(); };
  const btnReset = document.getElementById("btn-radar-reset");
  if (btnReset) {
    btnReset.onclick = () => {
      if (user.role !== "kader_posyandu") {
        filterState.posyandu_id = "";
        if (posEl) posEl.value = "";
      }
      filterState.selectedK = "";
      filterState.selectedKondisi = "";
      filterState.selectedBalitaBucket = "";
      loadDashboard();
    };
  }

  loadDashboard();
}

// ============================================================================
// B. MENU KOHORT IBU HAMIL (FILTER KE BAWAH DI HP + KATEGORI K1-K6 + RESTI)
// ============================================================================
export async function renderIbuHamilView(container, user, { initialPosyanduId = "" } = {}) {
  const canFilterDesa = ["super_admin", "bidan_koordinator"].includes(user.role);
  let state = {
    page: 1,
    q: "",
    status_kia: "hamil",
    status_verifikasi: "",
    resti: "",
    kategori_k: "",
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
        <h2 style="margin:0; color:var(--navy);">${user.role === "kader_posyandu" ? `Pantau Ibu Hamil — ${esc(user.nama_posyandu || "Posyandu Anda")}` : "Kohort Ibu &amp; Kehamilan"}</h2>
        <small style="color:var(--text-muted);">${user.role === "kader_posyandu" ? "Bantu Bidan mendaftarkan &amp; memantau ibu hamil di Posyandu Anda" : "Monitor K1–K6, pemeriksaan ANC, verifikasi, QR Buku KIA &amp; pindah domisili"}</small>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="btn-ibu-scan" class="btn btn-accent btn-sm"><i data-lucide="qr-code"></i> Scan QR</button>
        <button id="btn-ibu-print-qr" class="btn btn-outline btn-sm"><i data-lucide="printer"></i> Stiker QR</button>
        ${user.role !== "bidan_koordinator" ? `<button id="btn-ibu-kilat" class="btn btn-primary btn-sm"><i data-lucide="zap"></i> Daftar Kilat</button>` : ""}
        <button id="btn-ibu-excel" class="btn btn-excel btn-sm"><i data-lucide="file-spreadsheet"></i> Excel</button>
      </div>
    </div>

    <div class="card">
      <!-- FILTER TERSUSUN RAPI KE BAWAH DI HP (TIDAK TERPOTONG DI SAMPING CARI NAMA) -->
      <div class="kohort-filters" style="margin-bottom:14px;">
        <div class="form-group">
          <label for="ibu-search">Cari Nama / NIK / Kode QR / Dusun</label>
          <input id="ibu-search" class="form-control" placeholder="Ketik nama ibu, NIK, atau kode QR..." />
        </div>
        ${canFilterDesa && desaList.length > 0 ? `
          <div class="form-group">
            <label for="ibu-filter-desa">Filter Desa</label>
            <select id="ibu-filter-desa" class="form-control">
              <option value="">Semua Desa</option>
              ${desaList.map((d) => `<option value="${d.id}" ${String(d.id) === state.desa_id ? "selected" : ""}>${esc(d.nama_desa)}</option>`).join("")}
            </select>
          </div>
        ` : ""}
        ${user.role !== "kader_posyandu" ? `
          <div class="form-group">
            <label for="ibu-filter-pos">Filter Posyandu</label>
            <select id="ibu-filter-pos" class="form-control">
              <option value="">Semua Posyandu</option>
              ${posList.map((p) => `<option value="${p.id}" ${String(p.id) === state.posyandu_id ? "selected" : ""}>${esc(p.nama_posyandu)}</option>`).join("")}
            </select>
          </div>
        ` : ""}
        <div class="form-group">
          <label for="ibu-filter-status-kia">Status Ibu (Default: Hamil Aktif)</label>
          <select id="ibu-filter-status-kia" class="form-control">
            <option value="hamil" selected>Hamil Aktif</option>
            <option value="nifas">Nifas (KF1–KF4)</option>
            <option value="pasca_nifas">Pasca Nifas / Ibu Balita</option>
            <option value="all">Semua Status Ibu</option>
          </select>
        </div>
        <div class="form-group">
          <label for="ibu-filter-k">Filter Kategori K1–K6</label>
          <select id="ibu-filter-k" class="form-control">
            <option value="">Semua Kategori (K1–K6)</option>
            <option value="K1">K1 (0–12 mg • Puskes, Lab, USG)</option>
            <option value="K2">K2 (13–24 mg)</option>
            <option value="K3">K3 (25–28 mg)</option>
            <option value="K4">K4 (29–32 mg)</option>
            <option value="K5">K5 (33–36 mg • Puskes, Lab, USG)</option>
            <option value="K6">K6 (37–40 mg)</option>
          </select>
        </div>
        <div class="form-group">
          <label for="ibu-filter-verif">Filter Persetujuan</label>
          <select id="ibu-filter-verif" class="form-control">
            <option value="">Semua Status Persetujuan</option>
            <option value="menunggu">Menunggu Persetujuan</option>
            <option value="terverifikasi">Terverifikasi</option>
          </select>
        </div>
        <div class="form-group">
          <label for="ibu-filter-resti">Filter Risiko (RESTI)</label>
          <select id="ibu-filter-resti" class="form-control">
            <option value="">Semua Kondisi</option>
            <option value="1">Hanya Ibu RESTI</option>
          </select>
        </div>
      </div>

      <div id="ibu-list-container">Memuat data...</div>
      <div id="ibu-pagination" style="display:flex; justify-content:space-between; align-items:center; margin-top:12px; flex-wrap:wrap; gap:8px;"></div>
    </div>
  `;
  refreshIcons();

  const loadList = async () => {
    const qs = new URLSearchParams({
      page: String(state.page),
      limit: "30",
      ...(state.q ? { q: state.q } : {}),
      ...(state.status_kia && state.status_kia !== "all" ? { status_kia: state.status_kia } : {}),
      ...(state.status_verifikasi ? { status_verifikasi: state.status_verifikasi } : {}),
      ...(state.resti ? { resti: state.resti } : {}),
      ...(state.kategori_k ? { kategori_k: state.kategori_k } : {}),
      ...(state.desa_id ? { desa_id: state.desa_id } : {}),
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
          <div class="table-wrap desktop-only">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Kode QR &amp; Nama</th>
                  <th>NIK &amp; Tgl Lahir</th>
                  <th>Kategori K / UK</th>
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
                    <td>
                      ${r.hpht
                        ? `<span class="badge badge-gold">${esc(r.kategori_k || "K1")}</span> UK ${r.usia_kehamilan_minggu} mg<br><small>HPL ${fmtDate(r.hpl)}</small>`
                        : esc(r.status_kia)}
                    </td>
                    <td><span class="badge badge-gold">${esc(r.tipe_kontak)}</span><br><small>${esc(r.no_wa || r.no_wa_kader || "-")}</small></td>
                    <td>
                      ${r.status_verifikasi === "menunggu" ? `<span class="badge badge-gold">Menunggu</span>` : ""}
                      ${Number(r.status_meninggal) === 1 ? `<span class="badge badge-red">Meninggal</span>` : (r.is_risti ? `<span class="badge badge-red">RESTI</span>` : `<span class="badge badge-green">Aman</span>`)}
                      ${r.riwayat_penyakit ? `<div style="font-size:0.78rem; color:var(--red); font-weight:600; margin-top:3px;">Penyakit: ${esc(r.riwayat_penyakit)}</div>` : ""}
                    </td>
                    <td>
                      <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button class="btn btn-primary btn-sm btn-open-detail" data-id="${r.id}">Detail / K1–K6</button>
                        ${["super_admin", "bidan_desa"].includes(user.role) ? `<button class="btn btn-danger btn-sm btn-hapus-ibu-list" data-id="${r.id}" data-nama="${esc(r.nama_lengkap)}">Hapus</button>` : ""}
                      </div>
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>

          <div class="mobile-card-list mobile-only">
            ${lastRows.map((r) => `
              <div class="record-card ${r.is_risti ? "risti" : ""}">
                <div class="record-card-top">
                  <div>
                    <strong style="font-size:1.02rem;">${esc(r.nama_lengkap)}</strong>
                    <div style="font-size:0.84rem; color:var(--text-muted); margin-top:2px;">
                      ${esc(r.kode_qr)} • ${esc(r.nama_posyandu || r.dusun || "-")} • ${r.hpht ? `<strong>${esc(r.kategori_k || "K1")}</strong> (${r.usia_kehamilan_minggu} mg, HPL ${fmtDate(r.hpl)})` : esc(r.status_kia)}
                    </div>
                    <div style="font-size:0.82rem; color:var(--text-muted); margin-top:2px;">NIK: <strong>${esc(r.nik || "-")}</strong> • Lahir: <strong>${fmtDate(r.tgl_lahir)}</strong></div>
                    ${r.riwayat_penyakit ? `<div style="font-size:0.82rem; color:var(--red); font-weight:600; margin-top:2px;">Penyakit: ${esc(r.riwayat_penyakit)}</div>` : ""}
                  </div>
                  ${Number(r.status_meninggal) === 1 ? `<span class="badge badge-red">Meninggal</span>` : (r.is_risti ? `<span class="badge badge-red">RESTI</span>` : `<span class="badge badge-green">Aman</span>`)}
                </div>
                <div class="record-card-actions">
                  ${r.status_verifikasi === "menunggu" ? `<span class="badge badge-gold">${user.role === "kader_posyandu" ? "Menunggu Bidan (Preview)" : "Menunggu Persetujuan"}</span>` : ""}
                  <button class="btn btn-primary btn-sm btn-open-detail" data-id="${r.id}">Buka Rekam &amp; K1–K6</button>
                  ${["super_admin", "bidan_desa"].includes(user.role) ? `<button class="btn btn-danger btn-sm btn-hapus-ibu-list" data-id="${r.id}" data-nama="${esc(r.nama_lengkap)}">Hapus</button>` : ""}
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
      listBox.querySelectorAll(".btn-hapus-ibu-list").forEach((b) => {
        b.onclick = () => confirmHapusIbuModal(Number(b.dataset.id), b.dataset.nama, loadList);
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
  const posSel = document.getElementById("ibu-filter-pos");
  if (posSel) posSel.onchange = (e) => { state.posyandu_id = e.target.value; state.page = 1; loadList(); };
  const desaSel = document.getElementById("ibu-filter-desa");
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
            posList.map((p) => `<option value="${p.id}">${esc(p.nama_posyandu)}${!state.desa_id && p.nama_desa ? " (" + esc(p.nama_desa) + ")" : ""}</option>`).join("");
        } catch {}
      }
      loadList();
    };
  }
  document.getElementById("ibu-filter-status-kia").onchange = (e) => { state.status_kia = e.target.value; state.page = 1; loadList(); };
  document.getElementById("ibu-filter-k").onchange = (e) => { state.kategori_k = e.target.value; state.page = 1; loadList(); };
  document.getElementById("ibu-filter-verif").onchange = (e) => { state.status_verifikasi = e.target.value; state.page = 1; loadList(); };
  document.getElementById("ibu-filter-resti").onchange = (e) => { state.resti = e.target.value; state.page = 1; loadList(); };

  const btnIbuKilat = document.getElementById("btn-ibu-kilat");
  if (btnIbuKilat) btnIbuKilat.onclick = () => openDaftarKilatModal(user, loadList, "hamil");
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
      kategori_k: r.kategori_k || "",
      status_resti: r.is_risti ? "RESTI" : "Normal",
      faktor_resti: r.faktor_risti || "",
    }));
    exportSingleSheetExcel("Kohort_Ibu_Hamil", user.nama_desa || "Desa", mapped, todayISO().slice(0, 7));
  };

  loadList();
}

// ============================================================================
// C. MENU PERSALINAN & NIFAS KF1-KF4
// ============================================================================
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
          <small style="color:var(--text-muted);">Transisi 1-klik persalinan otomatis menjadwalkan KF1–KF4 &amp; imunisasi bayi</small>
        </div>
        <button id="btn-nifas-excel" class="btn btn-excel btn-sm"><i data-lucide="file-spreadsheet"></i> Unduh Excel</button>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px;"><span class="icon-badge gold"><i data-lucide="heart-pulse"></i></span> Jadwal Kunjungan Nifas per Ibu (Urut A–Z)</h3>
        ${(() => {
          if (nifasList.length === 0) return `<p style="color:var(--text-muted);">Belum ada jadwal nifas.</p>`;
          const byIbu = new Map();
          for (const n of nifasList) {
            const k = n.ibu_id;
            if (!byIbu.has(k)) byIbu.set(k, { nama: n.nama_lengkap, kode_qr: n.kode_qr, tgl_persalinan: n.tgl_persalinan, items: [] });
            byIbu.get(k).items.push(n);
          }
          const groups = Array.from(byIbu.values()).sort((a, b) => (a.nama || "").localeCompare(b.nama || "", "id"));
          return groups.map((g) => {
            const done = g.items.filter((x) => x.status_kunjungan === "selesai").length;
            const hasRisti = g.items.some((x) => x.is_risti);
            return `
              <details class="bp-accordion ${hasRisti ? "accent-red" : (done === g.items.length ? "accent-green" : "accent-gold")}">
                <summary>
                  <div class="acc-left">
                    <div>
                      <strong>Ibu ${esc(g.nama)}</strong> <span class="badge badge-navy">${esc(g.kode_qr || "")}</span>
                      <div style="font-size:0.78rem; color:var(--text-muted); font-weight:500;">Bersalin: ${fmtDate(g.tgl_persalinan)} • Progres: ${done}/${g.items.length} KF</div>
                    </div>
                  </div>
                  <i data-lucide="chevron-down" class="acc-chevron"></i>
                </summary>
                <div class="acc-body">
                  <div class="mobile-card-list">
                    ${g.items.map((n) => `
                      <div class="record-card ${n.is_risti ? "risti" : (n.status_kunjungan === "terjadwal" ? "kuning" : "")}">
                        <div class="record-card-top">
                          <div>
                            <strong>${esc(n.jenis_kf)}</strong> — Jadwal ${fmtDate(n.tgl_jadwal)}
                          </div>
                          <span class="badge ${n.status_kunjungan === "selesai" ? "badge-green" : "badge-gold"}">${esc(n.status_kunjungan)}</span>
                        </div>
                        ${n.status_kunjungan === "terjadwal" ? `
                          <div class="record-card-actions">
                            <button class="btn btn-primary btn-sm btn-catat-kf" data-id="${n.id}" data-kf="${esc(n.jenis_kf)}" data-nama="${esc(n.nama_lengkap)}">Catat Kunjungan ${esc(n.jenis_kf)}</button>
                          </div>
                        ` : `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;"><small>Diperiksa ${fmtDate(n.tgl_kunjungan)} • Tensi ${n.tensi_sistolik || "-"}/${n.tensi_diastolik || "-"} • Suhu ${n.suhu_c || "-"}°C</small><button class="btn btn-outline btn-sm btn-catat-kf" data-id="${n.id}" data-kf="${esc(n.jenis_kf)}" data-nama="${esc(n.nama_lengkap)}"><i data-lucide="pencil"></i> Edit</button></div>`}
                      </div>
                    `).join("")}
                  </div>
                </div>
              </details>
            `;
          }).join("");
        })()}
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title"><span class="icon-badge navy"><i data-lucide="clipboard-check"></i></span> Riwayat Persalinan <span id="pers-count-badge" class="badge badge-green" style="margin-left:6px;">${persList.length} Ibu Bersalin</span></h3>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <select id="pers-filter-bulan" class="form-control" style="min-height:38px; width:auto;">
              <option value="all">Semua Bulan</option>
              ${["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"].map((nb, i) => {
                const mVal = String(i + 1).padStart(2, "0");
                const isCur = mVal === todayISO().slice(5, 7);
                return `<option value="${mVal}" ${isCur ? "selected" : ""}>${nb}</option>`;
              }).join("")}
            </select>
            <input id="pers-filter-tahun" type="number" class="form-control" style="min-height:38px; width:96px;" value="${todayISO().slice(0, 4)}" />
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Tanggal</th><th>Ibu</th><th>Cara &amp; Penolong</th><th>Keadaan Ibu</th><th>KF Selesai</th></tr></thead>
            <tbody id="pers-riwayat-tbody"></tbody>
          </table>
        </div>
      </div>
    `;
    refreshIcons();

    const renderPersalinanTable = async () => {
      const bVal = document.getElementById("pers-filter-bulan")?.value || "all";
      const tVal = document.getElementById("pers-filter-tahun")?.value || todayISO().slice(0, 4);
      const tbody = document.getElementById("pers-riwayat-tbody");
      const badge = document.getElementById("pers-count-badge");
      if (!tbody) return;
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--text-muted);">Memuat...</td></tr>`;
      try {
        const qs = new URLSearchParams();
        if (bVal !== "all") { qs.set("bulan", bVal); qs.set("tahun", tVal); }
        else if (tVal) { qs.set("tahun", tVal); }
        const r = await apiFetch(`/api/persalinan?${qs}`);
        const rows = r.data || [];
        if (badge) badge.textContent = `${rows.length} Ibu Bersalin`;
        tbody.innerHTML = rows.map((p) => `
          <tr>
            <td>${fmtDate(p.tgl_persalinan)}</td>
            <td><strong>${esc(p.nama_lengkap)}</strong> (${esc(p.kode_qr)})</td>
            <td>${esc(p.cara_persalinan)} • ${esc(p.penolong)}</td>
            <td>${esc(p.keadaan_ibu)}</td>
            <td><span class="badge badge-green">${p.kf_selesai}/4 KF</span></td>
          </tr>
        `).join("") || `<tr><td colspan="5" style="text-align:center; color:var(--text-muted);">Belum ada persalinan tercatat pada periode ini.</td></tr>`;
      } catch (e) {
        tbody.innerHTML = `<tr><td colspan="5" style="color:var(--red);">${esc(e.message)}</td></tr>`;
      }
    };
    document.getElementById("pers-filter-bulan").onchange = renderPersalinanTable;
    document.getElementById("pers-filter-tahun").onchange = renderPersalinanTable;
    renderPersalinanTable();

    document.getElementById("btn-nifas-excel").onclick = () => {
      exportSingleSheetExcel("Rekap_Persalinan_Nifas", user.nama_desa || "Desa", nifasList, todayISO().slice(0, 7));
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

// ============================================================================
// D. MODAL DAFTAR KILAT (PILIHAN: IBU HAMIL ATAU BALITA SUDAH LAHIR)
// ============================================================================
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

  openModal(user.role === "kader_posyandu" ? "Bantu Pendaftaran Ibu Hamil (Kader)" : "Daftar Ibu Hamil Baru", `
    <form id="form-daftar-kilat" class="form-grid cols-2">
      <div class="form-group" style="grid-column:1 / -1;">
        <div class="alert alert-gold" style="margin-bottom:0;">
          <i data-lucide="heart-handshake"></i>
          <div>Pendaftaran awal khusus <strong>Ibu Hamil</strong>. Saat bayi lahir, gunakan <strong>Catat Persalinan (1-Klik)</strong> di Detail Ibu agar otomatis beralih ke <strong>Nifas (KF1–KF4)</strong> &amp; profil bayi.</div>
        </div>
        <input type="hidden" name="tipe_daftar" value="hamil" />
      </div>

      <div class="form-group">
        <label>Nama Lengkap Ibu *</label>
        <input name="nama_lengkap" class="form-control" required placeholder="Nama Ibu" />
      </div>
      <div class="form-group">
        <label>Tanggal Lahir Ibu *</label>
        <input name="tgl_lahir" type="date" class="form-control" required />
      </div>
      <div class="form-group">
        <label>Dusun / Blok / RT *</label>
        <input name="dusun" class="form-control" required placeholder="Contoh: Blok 1 RT 02" />
      </div>
      ${user.role === "super_admin" ? `
        <div class="form-group">
          <label>Desa *</label>
          <select name="desa_id" id="kilat-desa-id" class="form-control" required>
            ${desaList.map((d) => `<option value="${d.id}">${esc(d.nama_desa)}</option>`).join("")}
          </select>
        </div>
      ` : ""}
      <div class="form-group">
        <label>Posyandu Wilayah *</label>
        <select name="posyandu_id" id="kilat-posyandu-id" class="form-control" required>
          <option value="">-- Pilih Posyandu --</option>
          ${posyanduList.map((p) => `<option value="${p.id}" ${Number(user.posyandu_id) === Number(p.id) ? "selected" : ""}>${esc(p.nama_posyandu)} (${esc(p.dusun)})</option>`).join("")}
        </select>
      </div>
      <div class="form-group">
        <label>HPHT (Hari Pertama Haid Terakhir)</label>
        <input name="hpht" id="kilat-hpht" type="date" class="form-control" />
        <small id="kilat-hpl" style="color:var(--navy); font-weight:600;"></small>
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
        <label>NIK Ibu (opsional, bisa menyusul)</label>
        <input name="nik" class="form-control" inputmode="numeric" maxlength="16" placeholder="16 digit" />
      </div>
      <div class="form-group">
        <label>Riwayat Penyakit Penyerta (opsional)</label>
        <input name="riwayat_penyakit" class="form-control" placeholder="Contoh: Epilepsi, Hipertensi, Asma, DM" />
      </div>
      <div class="form-group" style="grid-column:1 / -1;">
        <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
          <input type="checkbox" name="is_risti" value="1" />
          <span>Tandai langsung sebagai <strong>Ibu Hamil RESTI (Risiko Tinggi)</strong></span>
        </label>
      </div>
      <div style="grid-column:1 / -1;">
        <button type="submit" class="btn btn-primary btn-block">Simpan &amp; Buat Kode QR</button>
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
    const fd = new FormData(e.target);
    const body = { ...Object.fromEntries(fd.entries()), is_risti: fd.get("is_risti") ? 1 : 0 };
    try {
      const res = await apiFetch("/api/ibu", { method: "POST", body, allowOfflineQueue: true, queueLabel: `Daftar ${body.nama_lengkap}` });
      showToast(res.message || "Tersimpan!", "success");
      closeModal();
      if (onSaved) onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  };
}

// ============================================================================
// E. MODAL DETAIL IBU + MONITOR K1-K6 (PUSKES, LAB, USG PADA K1 & K5) + ANC + PERSALINAN
// ============================================================================
export async function openIbuDetailModal(ibuId, user, onUpdated) {
  openModal("Memuat Rekam KIA...", `<p>Mengambil data klinis ibu...</p>`);
  try {
    const data = await apiFetch(`/api/ibu/${ibuId}`);
    const { ibu, kehamilan, anc, anak } = data;
    const hamilAktif = kehamilan.find((k) => Number(k.status_aktif) === 1);
    const isBidanOrAdmin = ["super_admin", "bidan_desa"].includes(user.role);

    openModal(`Rekam KIA — Ibu ${ibu.nama_lengkap} (${ibu.kode_qr})`, `
      ${ibu.status_verifikasi === "menunggu" ? `
        <div class="alert alert-gold" style="margin-bottom:12px; align-items:center;">
          <i data-lucide="clock"></i>
          <div style="flex:1;"><strong>Pendaftaran Menunggu Persetujuan Bidan Desa</strong></div>
          ${isBidanOrAdmin ? `<button id="btn-verif-ok" class="btn btn-excel btn-sm"><i data-lucide="check"></i> Setujui Pengajuan</button>` : `<span class="badge badge-gold">Preview</span>`}
        </div>
      ` : ""}

      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
        <div style="font-size:0.86rem; color:var(--text-muted);">
          <strong>${esc(ibu.kode_qr)}</strong> • Desa ${esc(ibu.nama_desa)}
          ${Number(ibu.status_meninggal) === 1 ? ` • <span class="badge badge-red">Meninggal (${fmtDate(ibu.tgl_meninggal)})</span>` : ""}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${isBidanOrAdmin ? `<button id="btn-atur-resti" class="btn btn-danger btn-sm"><i data-lucide="shield-alert"></i> Atur RESTI &amp; Penyakit</button>` : ""}
          ${isBidanOrAdmin ? `<button id="btn-edit-profil-ibu" class="btn btn-primary btn-sm"><i data-lucide="pencil"></i> Edit Profil Ibu</button>` : ""}
          ${hamilAktif && isBidanOrAdmin ? `<button id="btn-top-persalinan" class="btn btn-accent btn-sm"><i data-lucide="sparkles"></i> Catat Persalinan</button>` : ""}
          ${!hamilAktif && Number(ibu.status_meninggal) !== 1 && ["super_admin", "bidan_desa", "kader_posyandu"].includes(user.role) ? `<button id="btn-mulai-hamil-baru" class="btn btn-accent btn-sm"><i data-lucide="heart-handshake"></i> ${isBidanOrAdmin ? "+ Mulai Hamil Baru" : "+ Lapor Hamil Baru"}</button>` : ""}
        </div>
      </div>

      <div class="record-card" style="margin-bottom:12px; background:var(--bg);">
        <div><strong>NIK:</strong> ${esc(ibu.nik || "(Belum dilengkapi)")} • <strong>Tgl Lahir:</strong> ${fmtDate(ibu.tgl_lahir)} • <strong>Gol. Darah:</strong> ${esc(ibu.gol_darah || "-")}</div>
        <div><strong>Alamat:</strong> ${esc(ibu.dusun || "-")} RT ${esc(ibu.rt || "-")}/${esc(ibu.rw || "-")} • <strong>Posyandu:</strong> ${esc(ibu.nama_posyandu || "-")}</div>
        <div><strong>Kontak:</strong> ${esc(ibu.tipe_kontak)} (${esc(ibu.no_wa || ibu.no_wa_kader || "-")}) ${ibu.nama_pemilik_wa ? `— ${esc(ibu.nama_pemilik_wa)}` : ""}</div>
        <div style="margin-top:4px; padding-top:4px; border-top:1px dashed var(--border);">
          <strong>Riwayat Penyakit:</strong> ${ibu.riwayat_penyakit ? `<span class="badge badge-red">${esc(ibu.riwayat_penyakit)}</span>` : `<span style="color:var(--text-muted);">Tidak ada tercatat</span>`}
          ${ibu.riwayat_alergi ? ` • <strong>Alergi:</strong> <span class="badge badge-gold">${esc(ibu.riwayat_alergi)}</span>` : ""}
        </div>
      </div>

      ${hamilAktif ? `
        <div class="alert ${hamilAktif.is_risti ? "alert-red" : "alert-green"}">
          <i data-lucide="baby"></i>
          <div>
            <strong>Kehamilan ke-${hamilAktif.kehamilan_ke}</strong> • Kategori <strong>${esc(hamilAktif.kategori_k || "K1")}</strong> (${hamilAktif.usia_kehamilan_minggu} minggu) • HPL <strong>${fmtDate(hamilAktif.hpl)}</strong><br>
            ${hamilAktif.is_risti ? `<strong>Faktor RESTI:</strong> ${esc(hamilAktif.faktor_risti)}` : "Kondisi terpantau aman."}
          </div>
        </div>

        <!-- PANEL MONITOR K1 - K6 -->
        <form id="form-k-monitor" class="card" style="background:var(--bg); margin-bottom:12px;">
          <div style="font-weight:800; color:var(--navy); margin-bottom:8px; display:flex; align-items:center; gap:6px;">
            <i data-lucide="clipboard-check"></i> Monitor Pemeriksaan K1–K6 (Wajib Puskes, Lab &amp; USG di K1 &amp; K5)
          </div>
          <div class="k-grid-cards">
            ${K_SPEC.map((item) => {
              const st = hamilAktif.k_monitor?.[item.key] || {};
              const isCurr = hamilAktif.kategori_k === item.key;
              return `
                <div class="k-card ${st.done ? "done" : ""} ${isCurr ? "current" : ""}">
                  <label class="k-check-main">
                    <input type="checkbox" name="${item.key}_done" ${st.done ? "checked" : ""} ${!isBidanOrAdmin ? "disabled" : ""} />
                    <span><strong>${item.key}</strong> (${item.range})</span>
                  </label>
                  ${item.hasReq ? `
                    <div class="k-req-row">
                      <label><input type="checkbox" name="${item.key}_puskes" ${st.puskes ? "checked" : ""} ${!isBidanOrAdmin ? "disabled" : ""} /> Puskes</label>
                      <label><input type="checkbox" name="${item.key}_lab" ${st.lab ? "checked" : ""} ${!isBidanOrAdmin ? "disabled" : ""} /> Lab</label>
                      <label><input type="checkbox" name="${item.key}_usg" ${st.usg ? "checked" : ""} ${!isBidanOrAdmin ? "disabled" : ""} /> USG</label>
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("")}
          </div>
          <div class="form-group" style="margin-top:10px;">
            <label>Imunisasi TT Ibu Hamil (T1–T5)</label>
            <select name="status_tt" class="form-control" ${!isBidanOrAdmin ? "disabled" : ""}>
              <option value="">-- Belum Diisi --</option>
              ${["T1","T2","T3","T4","T5"].map((t) => `<option value="${t}" ${hamilAktif.status_tt === t ? "selected" : ""}>${t}</option>`).join("")}
            </select>
          </div>
          ${isBidanOrAdmin ? `
            <div style="margin-top:10px;">
              <button type="submit" class="btn btn-primary btn-sm btn-block"><i data-lucide="save"></i> Simpan Monitor K1–K6 &amp; TT</button>
            </div>
          ` : ""}
        </form>

        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:14px;">
          ${user.role === "kader_posyandu" ? `
            <button id="btn-kader-lapor" class="btn btn-accent btn-sm"><i data-lucide="message-square-warning"></i> Laporkan Kondisi Ibu ke Bidan</button>
          ` : (isBidanOrAdmin ? `
            <button id="btn-toggle-anc" class="btn btn-primary btn-sm"><i data-lucide="stethoscope"></i> + Catat ANC</button>
            <button id="btn-toggle-persalinan" class="btn btn-accent btn-sm"><i data-lucide="sparkles"></i> Catat Persalinan (1-Klik)</button>
          ` : "")}
        </div>

        <form id="form-anc" class="form-grid cols-2 card hidden" style="background:var(--bg);">
          <div style="grid-column:1 / -1;"><strong style="color:var(--navy);">Input Pemeriksaan ANC (Auto-Deteksi RESTI)</strong></div>
          <div class="form-group"><label>Tanggal Periksa</label><input name="tgl_periksa" type="date" class="form-control" value="${todayISO()}" required /></div>
          <div class="form-group"><label>Berat Badan (kg)</label><input name="bb_kg" type="number" step="0.1" class="form-control" placeholder="58.5" /></div>
          <div class="form-group"><label>Tensi Sistolik (mmHg)</label><input name="tensi_sistolik" type="number" class="form-control" placeholder="120 (>=140 RESTI)" /></div>
          <div class="form-group"><label>Tensi Diastolik (mmHg)</label><input name="tensi_diastolik" type="number" class="form-control" placeholder="80 (>=90 RESTI)" /></div>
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
          <div class="form-group"><label>Nama Bayi (opsional)</label><input name="nama_anak" class="form-control" placeholder="Kosongkan = Bayi Ibu ..." /></div>
          <div class="form-group"><label>Jenis Kelamin *</label><select name="jenis_kelamin" class="form-control"><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></div>
          <div class="form-group"><label>BB Lahir (kg)</label><input name="bb_lahir_kg" type="number" step="0.05" class="form-control" placeholder="3.1" /></div>
          <div class="form-group"><label>PB Lahir (cm)</label><input name="pb_lahir_cm" type="number" step="0.1" class="form-control" placeholder="49.0" /></div>
          <div class="form-group"><label>LK Lahir (cm)</label><input name="lk_lahir_cm" type="number" step="0.1" class="form-control" placeholder="34.0" /></div>
          <div class="form-group"><label>UK Saat Lahir (mg)</label><input name="umur_kehamilan_lahir_mg" type="number" class="form-control" placeholder="38" /></div>
          <div class="form-group"><label>Tempat di SHK</label><input name="tempat_shk" class="form-control" placeholder="Puskesmas / RS" /></div>
          <div class="form-group" style="justify-content:center;"><label><input type="checkbox" name="hb0_diberikan" checked /> Imunisasi HB0 sudah diberikan</label></div>
          <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary btn-block">Simpan Persalinan &amp; Aktifkan Nifas + Bayi</button></div>
        </form>
      ` : ""}

      <h4 style="margin:12px 0 6px; color:var(--navy);">Riwayat ANC (${anc.length})</h4>
      ${anc.length === 0 ? `<small style="color:var(--text-muted);">Belum ada riwayat ANC.</small>` : `
        <div class="mobile-card-list">
          ${anc.map((a) => `
            <div class="record-card ${a.is_risti ? "risti" : ""}">
              <div class="record-card-top">
                <div>
                  <strong>${fmtDate(a.tgl_periksa)} (UK ${a.usia_kehamilan_minggu || "-"} mg)</strong>
                  <div style="font-size:0.84rem; color:var(--text-muted);">
                    Tensi ${a.tensi_sistolik || "-"}/${a.tensi_diastolik || "-"} • BB ${a.bb_kg || "-"} kg • LILA ${a.lila_cm || "-"} cm • Hb ${a.hb_gdl || "-"}
                  </div>
                  ${(a.tfu_cm || a.djj_bpm || a.tablet_fe) ? `<div style="font-size:0.8rem; color:var(--text-muted);">TFU ${a.tfu_cm || "-"} cm • DJJ ${a.djj_bpm || "-"} bpm • Fe ${a.tablet_fe ?? 0} butir</div>` : ""}
                  ${a.tindakan ? `<div style="font-size:0.82rem; margin-top:2px;">Catatan: ${esc(a.tindakan)}</div>` : ""}
                  ${a.alasan_risti ? `<small style="color:var(--red); font-weight:700; display:block; margin-top:2px;">${esc(a.alasan_risti)}</small>` : ""}
                </div>
                ${isBidanOrAdmin ? `<button class="btn btn-outline btn-sm btn-edit-anc" data-id="${a.id}"><i data-lucide="pencil"></i> Edit</button>` : ""}
              </div>
            </div>
          `).join("")}
        </div>
      `}

      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin:14px 0 6px;">
        <h4 style="margin:0; color:var(--navy);">Anak Terdaftar (${anak.length})</h4>
        ${["super_admin", "bidan_desa", "kader_posyandu"].includes(user.role) ? `
          <button id="btn-tambah-anak-ibu" class="btn btn-accent btn-sm"><i data-lucide="baby"></i> + Tambah Anak</button>
        ` : ""}
      </div>
      ${anak.length === 0 ? `<small style="color:var(--text-muted);">Belum ada anak terdaftar untuk ibu ini.</small>` : `
        <div class="mobile-card-list">
          ${anak.map((a) => `
            <div class="record-card">
              <div class="record-card-top">
                <div>
                  <strong>${esc(a.nama_anak)}</strong> (${a.jenis_kelamin}) • Usia ${a.usia_bulan} bln
                  <div style="font-size:0.8rem; color:var(--text-muted);">Lahir: ${fmtDate(a.tgl_lahir)} • NIK Anak: ${a.nik_anak ? `<strong>${esc(a.nik_anak)}</strong>` : `<span style="color:var(--red); font-weight:600;">Belum ada</span>`}</div>
                </div>
                <button class="btn btn-primary btn-sm btn-detail-imun-anak" data-id="${a.id}"><i data-lucide="syringe"></i> Imunisasi</button>
              </div>
            </div>
          `).join("")}
        </div>
      `}

      ${["super_admin", "bidan_desa", "kader_posyandu"].includes(user.role) ? `
        <details class="bp-accordion accent-red" style="margin-top:16px;">
          <summary>
            <div class="acc-left">
              <span class="icon-badge red"><i data-lucide="alert-triangle"></i></span>
              <span>Aksi Lainnya / Berbahaya ${isBidanOrAdmin ? "(Pindah Desa, Meninggal, Hapus)" : "(Lengkapi NIK & Tgl Lahir)"}</span>
            </div>
            <i data-lucide="chevron-down" class="acc-chevron"></i>
          </summary>
          <div class="acc-body">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              ${user.role === "kader_posyandu" ? `
                <button id="btn-edit-nik" class="btn btn-outline btn-sm"><i data-lucide="id-card"></i> Lengkapi / Edit NIK</button>
                <button id="btn-reset-tgllahir" class="btn btn-outline btn-sm"><i data-lucide="calendar"></i> Reset Tgl Lahir</button>
              ` : ""}
              ${isBidanOrAdmin ? `<button id="btn-pindah-desa" class="btn btn-outline btn-sm"><i data-lucide="truck"></i> Pindah Desa</button>` : ""}
              ${isBidanOrAdmin && Number(ibu.status_meninggal) !== 1 ? `<button id="btn-ibu-meninggal" class="btn btn-outline btn-sm"><i data-lucide="file-x"></i> Catat Meninggal</button>` : ""}
              ${isBidanOrAdmin ? `<button id="btn-ibu-hapus" class="btn btn-danger btn-sm"><i data-lucide="trash-2"></i> Hapus Ibu</button>` : ""}
            </div>
            ${isBidanOrAdmin ? `<small style="display:block; margin-top:8px; color:var(--text-muted);">Edit NIK &amp; Tanggal Lahir kini disatukan di tombol <strong>Edit Profil Ibu</strong> di bagian atas.</small>` : ""}
          </div>
        </details>
      ` : ""}
    `);

    document.querySelectorAll(".btn-detail-imun-anak").forEach((b) => {
      b.onclick = () => openImunisasiAnakModal(Number(b.dataset.id), user, onUpdated);
    });

    const btnTambahAnak = document.getElementById("btn-tambah-anak-ibu");
    if (btnTambahAnak) {
      btnTambahAnak.onclick = () => openTambahAnakModal(ibu, ibuId, user, onUpdated);
    }

    document.querySelectorAll(".btn-edit-anc").forEach((b) => {
      b.onclick = () => {
        const rec = anc.find((x) => Number(x.id) === Number(b.dataset.id));
        if (rec) openEditAncModal(rec, ibu, ibuId, user, onUpdated);
      };
    });

    const btnMulaiHamil = document.getElementById("btn-mulai-hamil-baru");
    if (btnMulaiHamil) {
      btnMulaiHamil.onclick = () => openLaporHamilBaruModal({ ...ibu, total_anak: anak.length }, user, () => { openIbuDetailModal(ibuId, user, onUpdated); if (onUpdated) onUpdated(); });
    }

    const btnTopPers = document.getElementById("btn-top-persalinan");
    if (btnTopPers) {
      btnTopPers.onclick = () => {
        const fPers = document.getElementById("form-persalinan");
        const fAnc = document.getElementById("form-anc");
        if (fAnc) fAnc.classList.add("hidden");
        if (fPers) {
          fPers.classList.remove("hidden");
          fPers.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      };
    }

    const btnAturResti = document.getElementById("btn-atur-resti");
    if (btnAturResti) {
      btnAturResti.onclick = () => openAturRestiModal(ibu, hamilAktif, ibuId, user, onUpdated);
    }

    const btnEditProfilIbu = document.getElementById("btn-edit-profil-ibu");
    if (btnEditProfilIbu) {
      btnEditProfilIbu.onclick = () => openEditIbuModal(ibu, hamilAktif, ibuId, user, onUpdated);
    }

    const btnEditNik = document.getElementById("btn-edit-nik");
    if (btnEditNik) {
      btnEditNik.onclick = () => {
        openModal(`Edit NIK — Ibu ${ibu.nama_lengkap}`, `
          <div class="alert alert-gold">Perbarui NIK 16 digit jika ada kekeliruan input. Perubahan ini digunakan untuk login warga.</div>
          <form id="form-edit-nik" class="form-grid">
            <div class="form-group"><label>NIK Ibu (16 Digit) *</label><input name="nik" class="form-control" inputmode="numeric" minlength="16" maxlength="16" value="${esc(ibu.nik || "")}" required /></div>
            <button type="submit" class="btn btn-primary btn-block">Simpan NIK Baru</button>
          </form>
        `);
        document.getElementById("form-edit-nik").onsubmit = async (e) => {
          e.preventDefault();
          const nik = new FormData(e.target).get("nik");
          try {
            const res = await apiFetch(`/api/ibu/${ibuId}`, { method: "PUT", body: { nik } });
            showToast(res.message, "success");
            openIbuDetailModal(ibuId, user, onUpdated);
            if (onUpdated) onUpdated();
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    }

    const btnResetTgl = document.getElementById("btn-reset-tgllahir");
    if (btnResetTgl) {
      btnResetTgl.onclick = () => {
        openModal(`Reset Tanggal Lahir — Ibu ${ibu.nama_lengkap}`, `
          <div class="alert alert-gold">Gunakan fitur ini jika ibu salah memasukkan tanggal lahir saat mendaftar agar bisa login kembali dengan NIK <strong>${esc(ibu.nik || "-")}</strong>.</div>
          <form id="form-reset-tgllahir" class="form-grid">
            <div class="form-group"><label>Tanggal Lahir Baru *</label><input name="tgl_lahir" type="date" class="form-control" value="${esc(ibu.tgl_lahir || "")}" required /></div>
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
          showToast("Pengajuan ibu berhasil disetujui.", "success");
          openIbuDetailModal(ibuId, user, onUpdated);
          if (onUpdated) onUpdated();
        } catch (err) { showToast(err.message, "error"); }
      };
    }

    const btnHapusIbu = document.getElementById("btn-ibu-hapus");
    if (btnHapusIbu) {
      btnHapusIbu.onclick = () => confirmHapusIbuModal(ibuId, ibu.nama_lengkap, onUpdated);
    }

    const btnMeninggal = document.getElementById("btn-ibu-meninggal");
    if (btnMeninggal) {
      btnMeninggal.onclick = () => {
        openModal(`Catat Kematian Ibu — ${ibu.nama_lengkap}`, `
          <div class="alert alert-red">Data ibu tetap disimpan sebagai arsip kematian (tidak dihapus).</div>
          <form id="form-ibu-meninggal" class="form-grid">
            <div class="form-group"><label>Tanggal Meninggal</label><input name="tgl_meninggal" type="date" class="form-control" value="${todayISO()}" required /></div>
            <div class="form-group"><label>Tempat Meninggal (opsional)</label><input name="tempat_meninggal" class="form-control" placeholder="Contoh: Rumah / RS / Puskesmas" /></div>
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
      const formK = document.getElementById("form-k-monitor");
      if (formK && isBidanOrAdmin) {
        formK.onsubmit = async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const k_monitor = {};
          for (const item of K_SPEC) {
            k_monitor[item.key] = {
              done: Boolean(fd.get(`${item.key}_done`)),
              ...(item.hasReq ? {
                puskes: Boolean(fd.get(`${item.key}_puskes`)),
                lab: Boolean(fd.get(`${item.key}_lab`)),
                usg: Boolean(fd.get(`${item.key}_usg`)),
              } : {}),
            };
          }
          try {
            const res = await apiFetch("/api/kehamilan/k-monitor", {
              method: "PUT",
              body: { kehamilan_id: hamilAktif.id, k_monitor, status_tt: fd.get("status_tt") || "" },
            });
            showToast(res.message, "success");
            openIbuDetailModal(ibuId, user, onUpdated);
            if (onUpdated) onUpdated();
          } catch (err) { showToast(err.message, "error"); }
        };
      }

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
                  <option value="bahaya">BAHAYA / RESTI (Masuk Prioritas Merah Bidan)</option>
                </select>
              </div>
              <div class="form-group"><label>Catatan Pemantauan Kader *</label><textarea name="isi_keluhan" class="form-control" required placeholder="Contoh: Ibu mengeluh pusing/bengkak..."></textarea></div>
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


function confirmHapusIbuModal(ibuId, namaIbu, onDeleted) {
  openModal(`Hapus Data Ibu — ${namaIbu}`, `
    <div class="alert alert-red">
      <i data-lucide="alert-triangle"></i>
      <div>Hapus permanen data <strong>Ibu ${esc(namaIbu)}</strong> beserta seluruh riwayat kehamilan, ANC, nifas, keluhan, dan data anak terkait? Tindakan ini tidak dapat dibatalkan.</div>
    </div>
    <div style="display:flex; gap:8px; justify-content:flex-end;">
      <button id="btn-batal-hapus-ibu" class="btn btn-outline">Batal</button>
      <button id="btn-ok-hapus-ibu" class="btn btn-danger">Ya, Hapus Permanen</button>
    </div>
  `);
  document.getElementById("btn-batal-hapus-ibu").onclick = closeModal;
  document.getElementById("btn-ok-hapus-ibu").onclick = async () => {
    try {
      const res = await apiFetch(`/api/ibu/${ibuId}`, { method: "DELETE" });
      showToast(res.message || "Data ibu berhasil dihapus.", "success");
      closeModal();
      if (onDeleted) onDeleted();
    } catch (err) {
      showToast(err.message, "error");
    }
  };
}


function openEditAncModal(rec, ibu, ibuId, user, onUpdated) {
  openModal(`Edit Pemeriksaan ANC — Ibu ${ibu.nama_lengkap}`, `
    <div class="alert alert-gold">
      <i data-lucide="pencil"></i>
      <div>Perbaiki data ANC jika ada kekeliruan input. Status RESTI &amp; usia kehamilan akan dihitung ulang secara otomatis.</div>
    </div>
    <form id="form-edit-anc" class="form-grid cols-2">
      <div class="form-group"><label>Tanggal Periksa *</label><input name="tgl_periksa" type="date" class="form-control" value="${esc((rec.tgl_periksa || "").slice(0, 10))}" required /></div>
      <div class="form-group"><label>Berat Badan (kg)</label><input name="bb_kg" type="number" step="0.1" class="form-control" value="${rec.bb_kg ?? ""}" /></div>
      <div class="form-group"><label>Tensi Sistolik (mmHg)</label><input name="tensi_sistolik" type="number" class="form-control" value="${rec.tensi_sistolik ?? ""}" /></div>
      <div class="form-group"><label>Tensi Diastolik (mmHg)</label><input name="tensi_diastolik" type="number" class="form-control" value="${rec.tensi_diastolik ?? ""}" /></div>
      <div class="form-group"><label>LILA (cm)</label><input name="lila_cm" type="number" step="0.1" class="form-control" value="${rec.lila_cm ?? ""}" /></div>
      <div class="form-group"><label>Hb (g/dL)</label><input name="hb_gdl" type="number" step="0.1" class="form-control" value="${rec.hb_gdl ?? ""}" /></div>
      <div class="form-group"><label>TFU (cm)</label><input name="tfu_cm" type="number" step="0.1" class="form-control" value="${rec.tfu_cm ?? ""}" /></div>
      <div class="form-group"><label>DJJ (bpm)</label><input name="djj_bpm" type="number" class="form-control" value="${rec.djj_bpm ?? ""}" /></div>
      <div class="form-group"><label>Tablet Fe (butir)</label><input name="tablet_fe" type="number" class="form-control" value="${rec.tablet_fe ?? 0}" /></div>
      <div class="form-group"><label>Jadwal Kontrol Berikutnya</label><input name="jadwal_kontrol_berikutnya" type="date" class="form-control" value="${esc((rec.jadwal_kontrol_berikutnya || "").slice(0, 10))}" /></div>
      <div class="form-group" style="grid-column:1 / -1;"><label>Keluhan ANC</label><input name="keluhan_anc" class="form-control" value="${esc(rec.keluhan_anc || "")}" /></div>
      <div class="form-group" style="grid-column:1 / -1;"><label>Tindakan / Catatan</label><input name="tindakan" class="form-control" value="${esc(rec.tindakan || "")}" /></div>
      <div style="grid-column:1 / -1; display:flex; gap:8px;">
        <button type="button" id="btn-back-edit-anc" class="btn btn-outline">Kembali</button>
        <button type="submit" class="btn btn-primary" style="flex:1;"><i data-lucide="save"></i> Simpan Perubahan ANC</button>
      </div>
    </form>
  `);

  document.getElementById("btn-back-edit-anc").onclick = () => openIbuDetailModal(ibuId, user, onUpdated);

  document.getElementById("form-edit-anc").onsubmit = async (e) => {
    e.preventDefault();
    const body = { id: rec.id, ...Object.fromEntries(new FormData(e.target).entries()) };
    try {
      const res = await apiFetch("/api/anc", { method: "PUT", body });
      showToast(res.message, res.is_risti ? "error" : "success");
      openIbuDetailModal(ibuId, user, onUpdated);
      if (onUpdated) onUpdated();
    } catch (err) {
      showToast(err.message, "error");
    }
  };
}


async function openEditIbuModal(ibu, hamilAktif, ibuId, user, onUpdated) {
  let posOpts = [];
  try {
    const pRes = await apiFetch(`/api/master/posyandu?desa_id=${ibu.desa_id || ""}`);
    posOpts = pRes.data || [];
  } catch {}

  openModal(`Edit Profil Ibu — ${ibu.nama_lengkap}`, `
    <form id="form-edit-profil-ibu" class="form-grid cols-2">
      <div class="form-group"><label>Nama Lengkap Ibu *</label><input name="nama_lengkap" class="form-control" required value="${esc(ibu.nama_lengkap || "")}" /></div>
      <div class="form-group"><label>Tanggal Lahir *</label><input name="tgl_lahir" type="date" class="form-control" required value="${esc((ibu.tgl_lahir || "").slice(0, 10))}" /></div>
      <div class="form-group"><label>NIK Ibu (16 Digit)</label><input name="nik" class="form-control" inputmode="numeric" maxlength="16" value="${esc(ibu.nik || "")}" placeholder="16 digit" /></div>
      <div class="form-group"><label>No. KK (opsional)</label><input name="no_kk" class="form-control" inputmode="numeric" maxlength="16" value="${esc(ibu.no_kk || "")}" placeholder="16 digit" /></div>
      <div class="form-group"><label>Nama Suami</label><input name="nama_suami" class="form-control" value="${esc(ibu.nama_suami || "")}" /></div>
      <div class="form-group">
        <label>Golongan Darah</label>
        <select name="gol_darah" class="form-control">
          ${["Belum Tahu", "A", "B", "AB", "O"].map((g) => `<option value="${g}" ${ibu.gol_darah === g ? "selected" : ""}>${g}</option>`).join("")}
        </select>
      </div>
      <div class="form-group">
        <label>Posyandu Wilayah</label>
        <select name="posyandu_id" class="form-control">
          <option value="">-- Pilih Posyandu --</option>
          ${posOpts.map((p) => `<option value="${p.id}" ${Number(ibu.posyandu_id) === Number(p.id) ? "selected" : ""}>${esc(p.nama_posyandu)} (${esc(p.dusun)})</option>`).join("")}
        </select>
      </div>
      <div class="form-group"><label>Dusun / Blok</label><input name="dusun" class="form-control" value="${esc(ibu.dusun || "")}" /></div>
      <div class="form-group" style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
        <div><label>RT</label><input name="rt" class="form-control" value="${esc(ibu.rt || "")}" /></div>
        <div><label>RW</label><input name="rw" class="form-control" value="${esc(ibu.rw || "")}" /></div>
      </div>
      <div class="form-group">
        <label>Tipe Kontak</label>
        <select name="tipe_kontak" class="form-control">
          <option value="pribadi" ${ibu.tipe_kontak === "pribadi" ? "selected" : ""}>HP Pribadi</option>
          <option value="keluarga" ${ibu.tipe_kontak === "keluarga" ? "selected" : ""}>HP Keluarga / Suami</option>
          <option value="kader" ${ibu.tipe_kontak === "kader" ? "selected" : ""}>Tanpa HP (Titip Kader)</option>
        </select>
      </div>
      <div class="form-group"><label>No. WhatsApp</label><input name="no_wa" class="form-control" inputmode="tel" value="${esc(ibu.no_wa || "")}" placeholder="08..." /></div>
      <div class="form-group"><label>Nama Pemilik WA (jika HP keluarga)</label><input name="nama_pemilik_wa" class="form-control" value="${esc(ibu.nama_pemilik_wa || "")}" /></div>
      <div class="form-group"><label>HPHT (jika hamil)</label><input name="hpht" type="date" class="form-control" value="${esc((hamilAktif?.hpht || "").slice(0, 10))}" /></div>
      <div class="form-group" style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px;">
        <div><label>G</label><input name="kehamilan_ke" type="number" min="1" class="form-control" value="${hamilAktif?.kehamilan_ke ?? 1}" /></div>
        <div><label>P</label><input name="paritas" type="number" min="0" class="form-control" value="${hamilAktif?.paritas ?? 0}" /></div>
        <div><label>A</label><input name="abortus" type="number" min="0" class="form-control" value="${hamilAktif?.abortus ?? 0}" /></div>
      </div>
      <div class="form-group"><label>Riwayat Penyakit (mis. Epilepsi, Hipertensi, Asma)</label><input name="riwayat_penyakit" class="form-control" value="${esc(ibu.riwayat_penyakit || "")}" placeholder="Kosongkan jika tidak ada" /></div>
      <div class="form-group"><label>Riwayat Alergi (opsional)</label><input name="riwayat_alergi" class="form-control" value="${esc(ibu.riwayat_alergi || "")}" placeholder="Kosongkan jika tidak ada" /></div>
      ${hamilAktif ? `
        <div class="form-group">
          <label>Status Risiko Kehamilan (RESTI)</label>
          <select name="is_risti" class="form-control">
            <option value="0" ${!hamilAktif.is_risti ? "selected" : ""}>Kondisi Aman</option>
            <option value="1" ${hamilAktif.is_risti ? "selected" : ""}>RESTI (Risiko Tinggi)</option>
          </select>
        </div>
        <div class="form-group">
          <label>Faktor / Keterangan RESTI</label>
          <input name="faktor_risti" class="form-control" value="${esc(hamilAktif.faktor_risti || "")}" placeholder="Contoh: Epilepsi dalam pengobatan" />
        </div>
      ` : ""}
      <div class="form-group" style="grid-column:1 / -1;"><label>Catatan Bidan</label><input name="catatan_bidan" class="form-control" value="${esc(ibu.catatan_bidan || "")}" /></div>
      <div style="grid-column:1 / -1; display:flex; gap:8px;">
        <button type="button" id="btn-back-edit-ibu" class="btn btn-outline">Kembali</button>
        <button type="submit" class="btn btn-primary" style="flex:1;"><i data-lucide="save"></i> Simpan Perubahan Profil Ibu</button>
      </div>
    </form>
  `);

  document.getElementById("btn-back-edit-ibu").onclick = () => openIbuDetailModal(ibuId, user, onUpdated);
  document.getElementById("form-edit-profil-ibu").onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      const res = await apiFetch(`/api/ibu/${ibuId}`, { method: "PUT", body });
      showToast(res.message, "success");
      openIbuDetailModal(ibuId, user, onUpdated);
      if (onUpdated) onUpdated();
    } catch (err) {
      showToast(err.message, "error");
    }
  };
}


function openTambahAnakModal(ibu, ibuId, user, onUpdated) {
  const hasNikIbu = String(ibu.nik || "").replace(/\D/g, "").length === 16;
  openModal(`Tambah Anak — Ibu ${ibu.nama_lengkap}`, `
    <div class="alert alert-gold">
      <i data-lucide="baby"></i>
      <div>Anak baru akan langsung terhubung ke akun <strong>Ibu ${esc(ibu.nama_lengkap)}</strong> (${esc(ibu.kode_qr)}) tanpa membuat profil ibu baru, dan jadwal imunisasi otomatis dibuat.</div>
    </div>
    <form id="form-tambah-anak-ibu" class="form-grid cols-2">
      ${!hasNikIbu ? `
        <div class="form-group" style="grid-column:1 / -1;">
          <label>NIK Ibu / Orang Tua (16 Digit, Wajib untuk Login) *</label>
          <input name="nik_ibu" class="form-control" inputmode="numeric" minlength="16" maxlength="16" required placeholder="Wajib 16 digit NIK Ibu" />
          <small style="color:var(--navy);">NIK Ibu belum terisi. Lengkapi di sini agar orang tua bisa login memantau anak.</small>
        </div>
      ` : ""}
      <div class="form-group" style="grid-column:1 / -1;"><label>Nama Lengkap Bayi / Anak *</label><input name="nama_anak" class="form-control" required placeholder="Nama lengkap anak" /></div>
      <div class="form-group"><label>Jenis Kelamin *</label><select name="jenis_kelamin" class="form-control"><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></div>
      <div class="form-group"><label>Tanggal Lahir Anak *</label><input name="tgl_lahir" type="date" class="form-control" required /></div>
      <div class="form-group" style="grid-column:1 / -1;"><label>NIK Anak (opsional, 16 digit)</label><input name="nik_anak" class="form-control" inputmode="numeric" maxlength="16" placeholder="Kosongkan jika belum ada" /></div>
      <div class="form-group"><label>BB Lahir (kg, opsional)</label><input name="bb_lahir_kg" type="number" step="0.05" class="form-control" placeholder="3.1" /></div>
      <div class="form-group"><label>PB Lahir (cm, opsional)</label><input name="pb_lahir_cm" type="number" step="0.1" class="form-control" placeholder="49.0" /></div>
      <div class="form-group" style="grid-column:1 / -1;"><label>LK Lahir (cm, opsional)</label><input name="lk_lahir_cm" type="number" step="0.1" class="form-control" placeholder="34.0" /></div>
      <div style="grid-column:1 / -1; display:flex; gap:8px;">
        <button type="button" id="btn-back-tambah-anak" class="btn btn-outline">Kembali</button>
        <button type="submit" class="btn btn-primary" style="flex:1;"><i data-lucide="save"></i> Simpan Anak &amp; Buat Jadwal Imunisasi</button>
      </div>
    </form>
  `);

  document.getElementById("btn-back-tambah-anak").onclick = () => openIbuDetailModal(ibuId, user, onUpdated);
  document.getElementById("form-tambah-anak-ibu").onsubmit = async (e) => {
    e.preventDefault();
    const body = { ibu_id: ibu.id, ...Object.fromEntries(new FormData(e.target).entries()) };
    try {
      const res = await apiFetch("/api/balita", { method: "POST", body });
      showToast(res.message, "success");
      openIbuDetailModal(ibuId, user, onUpdated);
      if (onUpdated) onUpdated();
    } catch (err) {
      showToast(err.message, "error");
    }
  };
}


function openAturRestiModal(ibu, hamilAktif, ibuId, user, onUpdated) {
  const PRESET_PENYAKIT = [
    "Epilepsi",
    "Hipertensi Kronis",
    "Diabetes Melitus",
    "Asma",
    "Penyakit Jantung",
    "TBC",
    "Anemia Berat",
    "HIV / Sifilis / HBsAg",
    "Riwayat SC / Operasi",
    "Usia < 20 atau > 35 th",
  ];
  const currentPenyakit = String(ibu.riwayat_penyakit || "").trim();
  const currentFaktor = String(hamilAktif?.faktor_risti || "").trim();

  openModal(`Atur RESTI & Riwayat Penyakit — Ibu ${ibu.nama_lengkap}`, `
    <div class="alert alert-gold">
      <i data-lucide="shield-alert"></i>
      <div>Bidan dapat menambahkan atau memperbarui <strong>Riwayat Penyakit</strong> (seperti <em>Epilepsi</em>, <em>Hipertensi</em>, <em>Asma</em>, dll.) serta menandai <strong>RESTI</strong> kapan saja tanpa tergantung pendaftaran awal. Status RESTI penyakit penyerta tidak akan terhapus otomatis oleh kunjungan ANC.</div>
    </div>

    <div style="margin-bottom:10px;">
      <small style="font-weight:700; color:var(--navy); display:block; margin-bottom:6px;">Pilih Cepat Penyakit / Faktor Risiko (klik untuk menambahkan):</small>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        ${PRESET_PENYAKIT.map((p) => `<button type="button" class="btn btn-outline btn-sm btn-preset-resti" data-val="${esc(p)}" style="min-height:30px; padding:0 9px; font-size:0.78rem;">+ ${esc(p)}</button>`).join("")}
      </div>
    </div>

    <form id="form-atur-resti" class="form-grid">
      <div class="form-group">
        <label>Riwayat Penyakit Ibu (tampil di Profil, Kohort &amp; Radar)</label>
        <input name="riwayat_penyakit" id="resti-penyakit" class="form-control" value="${esc(currentPenyakit)}" placeholder="Contoh: Epilepsi, Hipertensi Kronis" />
      </div>
      <div class="form-group">
        <label>Riwayat Alergi (opsional)</label>
        <input name="riwayat_alergi" class="form-control" value="${esc(ibu.riwayat_alergi || "")}" placeholder="Contoh: Alergi obat tertentu" />
      </div>
      ${hamilAktif ? `
        <div class="form-group">
          <label>Status Risiko Kehamilan Aktif</label>
          <select name="is_risti" id="resti-status" class="form-control">
            <option value="1" ${hamilAktif.is_risti ? "selected" : ""}>RESTI — Risiko Tinggi (Masuk Radar Merah)</option>
            <option value="0" ${!hamilAktif.is_risti ? "selected" : ""}>Kondisi Aman</option>
          </select>
        </div>
        <div class="form-group">
          <label>Faktor / Alasan RESTI</label>
          <input name="faktor_risti" id="resti-faktor" class="form-control" value="${esc(currentFaktor)}" placeholder="Contoh: Penyakit penyerta Epilepsi dalam pengobatan" />
        </div>
      ` : `<div class="alert alert-gold" style="margin:0;">Ibu saat ini tidak sedang dalam kehamilan aktif. Riwayat penyakit tetap tersimpan di profil akun ibu untuk pemantauan jangka panjang.</div>`}
      <div style="display:flex; gap:8px;">
        <button type="button" id="btn-back-resti" class="btn btn-outline">Kembali</button>
        <button type="submit" class="btn btn-danger" style="flex:1;"><i data-lucide="save"></i> Simpan RESTI &amp; Riwayat Penyakit</button>
      </div>
    </form>
  `);

  document.querySelectorAll(".btn-preset-resti").forEach((b) => {
    b.onclick = () => {
      const val = b.dataset.val;
      const pEl = document.getElementById("resti-penyakit");
      const fEl = document.getElementById("resti-faktor");
      const sEl = document.getElementById("resti-status");
      if (pEl) {
        const cur = pEl.value.trim();
        if (!cur.toLowerCase().includes(val.toLowerCase())) {
          pEl.value = cur ? `${cur}, ${val}` : val;
        }
      }
      if (fEl) {
        const curF = fEl.value.trim();
        if (!curF.toLowerCase().includes(val.toLowerCase())) {
          fEl.value = curF ? `${curF}; ${val}` : `Penyakit/Risiko: ${val}`;
        }
      }
      if (sEl) sEl.value = "1";
    };
  });

  document.getElementById("btn-back-resti").onclick = () => openIbuDetailModal(ibuId, user, onUpdated);
  document.getElementById("form-atur-resti").onsubmit = async (e) => {
    e.preventDefault();
    const body = { action: "update_resti", ...Object.fromEntries(new FormData(e.target).entries()) };
    try {
      const res = await apiFetch(`/api/ibu/${ibuId}`, { method: "PUT", body });
      showToast(res.message, "success");
      openIbuDetailModal(ibuId, user, onUpdated);
      if (onUpdated) onUpdated();
    } catch (err) {
      showToast(err.message, "error");
    }
  };
}
