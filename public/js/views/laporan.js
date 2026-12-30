import { apiFetch } from "../api.js";
import {
  downloadTemplateImporExcel,
  exportMultiSheetExcel,
  parseImportExcelFile,
} from "../excel.js";
import { esc, refreshIcons, showToast, todayISO } from "../utils.js";

const NAMA_BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"
];

export async function renderLaporanView(container, user) {
  const nowYM = todayISO().slice(0, 7);
  const [nowYStr, nowM] = nowYM.split("-");
  const nowY = Number(nowYStr);
  const allowedYears = [nowY, nowY - 1];
  const isKoordOrAdmin = ["super_admin", "bidan_koordinator"].includes(user.role);

  let desaList = [];
  let posyanduList = [];
  if (isKoordOrAdmin) {
    try {
      const dRes = await apiFetch("/api/master/desa");
      desaList = dRes.data || [];
    } catch {}
  }
  try {
    const pRes = await apiFetch(`/api/master/posyandu?desa_id=${user.desa_id || ""}`);
    posyanduList = pRes.data || [];
  } catch {}

  const yearOptionsHtml = (selectedYear) => allowedYears.map((y, idx) =>
    `<option value="${y}" ${Number(selectedYear) === y ? "selected" : ""}>${y}${idx === 0 ? " (Tahun Berjalan)" : " (1 Tahun Lalu)"}</option>`
  ).join("");

  container.innerHTML = `
    <div class="toolbar">
      <div>
        <h2 style="margin:0; color:var(--navy);">Arsip, Rekap Keadaan &amp; Excel (.xlsx)</h2>
        <small style="color:var(--text-muted);">Rentang data dibatasi tahun berjalan (${nowY}) &amp; 1 tahun lalu (${nowY - 1}) agar sistem tetap ringan</small>
      </div>
    </div>

    <!-- REKAP KEADAAN PER BULAN & TAHUN (K1–K6 & BALITA) -->
    <div class="card" style="border-top:4px solid var(--gold);">
      <h3 class="card-title" style="margin-bottom:6px;">
        <span class="icon-badge gold"><i data-lucide="calendar-search"></i></span>
        Rekap Keadaan per Bulan &amp; Tahun (K1–K6 &amp; Balita)
      </h3>
      <p style="margin:0 0 12px; font-size:0.85rem; color:var(--text-muted);">
        Potret jumlah Ibu Hamil (K1–K6) dan Balita dihitung berdasarkan tanggal akhir bulan yang dipilih.
      </p>
      <div class="kohort-filters" style="margin-bottom:12px;">
        <div class="form-group">
          <label for="keadaan-bulan">Bulan</label>
          <select id="keadaan-bulan" class="form-control">
            ${NAMA_BULAN.map((nb, i) => {
              const mv = String(i + 1).padStart(2, "0");
              return `<option value="${i + 1}" ${mv === nowM ? "selected" : ""}>${nb}</option>`;
            }).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="keadaan-tahun">Tahun (Maks. 2 Tahun)</label>
          <select id="keadaan-tahun" class="form-control">
            ${yearOptionsHtml(nowY)}
          </select>
        </div>
        ${isKoordOrAdmin ? `
          <div class="form-group">
            <label for="keadaan-desa">Desa</label>
            <select id="keadaan-desa" class="form-control">
              <option value="all">Semua Desa</option>
              ${desaList.map((d) => `<option value="${d.id}">${esc(d.nama_desa)}</option>`).join("")}
            </select>
          </div>
        ` : ""}
        <div class="form-group">
          <label for="keadaan-pos">Posyandu</label>
          <select id="keadaan-pos" class="form-control">
            <option value="">Semua Posyandu</option>
            ${posyanduList.map((p) => `<option value="${p.id}">${esc(p.nama_posyandu)} (${esc(p.dusun)})</option>`).join("")}
          </select>
        </div>
      </div>

      <div id="keadaan-result-box">Memuat rekap keadaan...</div>
    </div>

    <div class="card" style="border-top:4px solid var(--navy);">
      <h3 class="card-title" style="margin-bottom:10px;">
        <span class="icon-badge navy"><i data-lucide="archive"></i></span>
        Arsip Tahunan (1 Januari – 31 Desember) — Multi-Tab Excel
      </h3>
      <p style="margin:0 0 12px; font-size:0.86rem; color:var(--text-muted);">
        Unduh seluruh arsip data 1 tahun penuh dalam 1 file Excel berisi 8 tab: Ringkasan, Ibu Hamil, ANC, Persalinan &amp; Nifas, Bayi/Balita, serta Rekap Imunisasi, Indikator Kemandirian, dan Penimbangan 12 bulan.
      </p>
      <div class="form-grid cols-2" style="margin-bottom:12px;">
        <div class="form-group">
          <label>Tahun Arsip (mulai 1 Januari)</label>
          <select id="arsip-tahun" class="form-control">
            ${yearOptionsHtml(nowY)}
          </select>
        </div>
        ${isKoordOrAdmin ? `
          <div class="form-group">
            <label>Wilayah Desa</label>
            <select id="arsip-desa" class="form-control">
              <option value="all">Semua Desa</option>
              ${desaList.map((d) => `<option value="${d.id}">${esc(d.nama_desa)}</option>`).join("")}
            </select>
          </div>
        ` : ""}
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;"><button id="btn-dl-arsip-tahun" class="btn btn-excel"><i data-lucide="file-spreadsheet"></i> Download Arsip 1 Tahun (.xlsx)</button></div>
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:12px;">
        <span class="icon-badge green"><i data-lucide="file-spreadsheet"></i></span>
        Unduh Laporan PWS KIA Multi-Sheet
      </h3>
      <div class="form-grid cols-2" style="margin-bottom:14px;">
        <div class="form-group">
          <label>Bulan</label>
          <select id="lap-bulan" class="form-control">
            ${["01","02","03","04","05","06","07","08","09","10","11","12"].map((m, i) =>
              `<option value="${m}" ${m === nowM ? "selected" : ""}>${NAMA_BULAN[i]}</option>`
            ).join("")}
          </select>
        </div>
        <div class="form-group">
          <label>Tahun</label>
          <select id="lap-tahun" class="form-control">
            ${yearOptionsHtml(nowY)}
          </select>
        </div>
        ${isKoordOrAdmin ? `
          <div class="form-group" style="grid-column:1 / -1;">
            <label>Filter Desa (khusus Laporan Per Desa)</label>
            <select id="lap-desa" class="form-control">
              <option value="all">Semua Desa</option>
              ${desaList.map((d) => `<option value="${d.id}">${esc(d.nama_desa)} ${d.aktif ? "(Aktif)" : "(Non-Aktif)"}</option>`).join("")}
            </select>
          </div>
        ` : ""}
      </div>

      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button id="btn-dl-pws-desa" class="btn btn-excel">
          <i data-lucide="download"></i> Unduh PWS KIA Multi-Sheet (4 Sheet)
        </button>
        ${isKoordOrAdmin ? `
          <button id="btn-dl-pws-koord" class="btn btn-primary">
            <i data-lucide="layers"></i> Unduh Rekap Semua Desa &amp; Daftar Resti
          </button>
        ` : ""}
      </div>
    </div>

    ${["super_admin", "bidan_desa"].includes(user.role) ? `
      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px;">
          <span class="icon-badge gold"><i data-lucide="database-backup"></i></span>
          Pengaturan — Cadangan (Full Backup) &amp; Migrasi Data Lama
        </h3>
        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:16px;">
          <button id="btn-full-backup" class="btn btn-excel">
            <i data-lucide="hard-drive-download"></i> Full Backup 1 Desa (.xlsx)
          </button>
          <button id="btn-dl-template" class="btn btn-outline">
            <i data-lucide="file-down"></i> Unduh Template Impor Excel
          </button>
        </div>

        <div class="record-card" style="background:var(--bg);">
          <strong>Unggah Impor Data Lama (.xlsx)</strong>
          <small style="color:var(--text-muted);">Gunakan template di atas. Sistem otomatis mencegah duplikat NIK dan membuat Kode QR baru.</small>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:8px;">
            <input id="input-import-xlsx" type="file" accept=".xlsx,.xls,.csv" class="form-control" style="max-width:320px;" />
            <button id="btn-run-import" class="btn btn-primary">Impor Sekarang</button>
          </div>
          <div id="import-result" style="margin-top:8px;"></div>
        </div>
      </div>
    ` : ""}
  `;
  refreshIcons();

  // Load Rekap Keadaan per Bulan & Tahun
  let lastKeadaanRes = null;
  const loadKeadaan = async () => {
    const box = document.getElementById("keadaan-result-box");
    const b = document.getElementById("keadaan-bulan").value;
    const t = document.getElementById("keadaan-tahun").value;
    const d = document.getElementById("keadaan-desa")?.value || "";
    const p = document.getElementById("keadaan-pos")?.value || "";
    box.innerHTML = `<p style="color:var(--text-muted);">Memuat rekap keadaan ${NAMA_BULAN[Number(b) - 1]} ${t}...</p>`;
    try {
      const qs = new URLSearchParams({
        bulan: b,
        tahun: t,
        ...(d && d !== "all" ? { desa_id: d } : {}),
        ...(p ? { posyandu_id: p } : {}),
      });
      const res = await apiFetch(`/api/laporan/keadaan?${qs}`);
      lastKeadaanRes = res;
      const k = res.k1_k6 || {};
      const kc = k.counts || {};
      const bal = res.balita || {};
      const ku = bal.kelompok_umur || {};

      box.innerHTML = `
        <div class="kpi-grid" style="margin-bottom:12px;">
          <div class="kpi-card"><div class="icon-badge navy"><i data-lucide="users"></i></div><div><div class="kpi-value">${k.total_bumil ?? 0}</div><div class="kpi-label">Ibu Hamil (${esc(res.periode)})</div></div></div>
          <div class="kpi-card"><div class="icon-badge red"><i data-lucide="alert-octagon"></i></div><div><div class="kpi-value" style="color:var(--red);">${k.bumil_resti ?? 0}</div><div class="kpi-label">Ibu Hamil RESTI</div></div></div>
          <div class="kpi-card"><div class="icon-badge green"><i data-lucide="baby"></i></div><div><div class="kpi-value">${bal.total ?? 0}</div><div class="kpi-label">Total Bayi &amp; Balita</div></div></div>
          <div class="kpi-card"><div class="icon-badge gold"><i data-lucide="sparkles"></i></div><div><div class="kpi-value" style="color:var(--green);">${bal.lahir_bulan_ini ?? 0}</div><div class="kpi-label">Lahir di Bulan Ini</div></div></div>
        </div>

        <div class="table-wrap" style="margin-bottom:12px;">
          <table class="data-table compact-table">
            <thead>
              <tr><th colspan="6" style="text-align:center;">Sebaran Ibu Hamil K1–K6 (per ${esc(res.ref_date)})</th></tr>
              <tr><th style="text-align:center;">K1</th><th style="text-align:center;">K2</th><th style="text-align:center;">K3</th><th style="text-align:center;">K4</th><th style="text-align:center;">K5</th><th style="text-align:center;">K6</th></tr>
            </thead>
            <tbody>
              <tr>
                <td style="text-align:center;"><strong>${kc.K1 ?? 0}</strong></td>
                <td style="text-align:center;"><strong>${kc.K2 ?? 0}</strong></td>
                <td style="text-align:center;"><strong>${kc.K3 ?? 0}</strong></td>
                <td style="text-align:center;"><strong>${kc.K4 ?? 0}</strong></td>
                <td style="text-align:center;"><strong>${kc.K5 ?? 0}</strong></td>
                <td style="text-align:center;"><strong>${kc.K6 ?? 0}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px;">
          <span class="badge badge-gold">K1 Lengkap: ${k.k1_lengkap ?? 0}/${k.k1_total ?? 0}</span>
          <span class="badge badge-navy">K5 Lengkap: ${k.k5_lengkap ?? 0}/${k.k5_total ?? 0}</span>
        </div>

        <div class="table-wrap" style="margin-bottom:12px;">
          <table class="data-table compact-table">
            <thead>
              <tr><th colspan="5" style="text-align:center;">Sebaran Balita per Kelompok Umur (per ${esc(res.ref_date)})</th></tr>
              <tr><th style="text-align:center;">0–5 bln</th><th style="text-align:center;">6–11 bln</th><th style="text-align:center;">12–23 bln</th><th style="text-align:center;">24–59 bln</th><th style="text-align:center;">&ge; 60 bln</th></tr>
            </thead>
            <tbody>
              <tr>
                <td style="text-align:center;"><strong>${ku.u0_5 ?? 0}</strong></td>
                <td style="text-align:center;"><strong>${ku.u6_11 ?? 0}</strong></td>
                <td style="text-align:center;"><strong>${ku.u12_23 ?? 0}</strong></td>
                <td style="text-align:center;"><strong>${ku.u24_59 ?? 0}</strong></td>
                <td style="text-align:center;"><strong>${ku.u60_plus ?? 0}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <span class="badge badge-navy">Laki-laki: ${bal.jk?.L ?? 0}</span>
            <span class="badge badge-gold">Perempuan: ${bal.jk?.P ?? 0}</span>
            <span class="badge badge-green">Gizi Normal: ${bal.gizi?.normal ?? 0}</span>
            <span class="badge ${(bal.gizi?.pantauan ?? 0) > 0 ? "badge-red" : "badge-green"}">Perlu Pantauan: ${bal.gizi?.pantauan ?? 0}</span>
          </div>
          <button id="btn-dl-keadaan-xlsx" class="btn btn-excel btn-sm"><i data-lucide="download"></i> Download Excel Keadaan (.xlsx)</button>
        </div>
      `;
      refreshIcons();

      document.getElementById("btn-dl-keadaan-xlsx").onclick = () => {
        if (!lastKeadaanRes) return;
        exportMultiSheetExcel("Rekap_Keadaan_KIA", lastKeadaanRes.wilayah, {
          Ringkasan_Keadaan: lastKeadaanRes.ringkasan,
          Daftar_Bumil_K1_K6: lastKeadaanRes.daftar_bumil,
          Daftar_Balita: lastKeadaanRes.daftar_balita,
        }, lastKeadaanRes.periode);
      };
    } catch (err) {
      box.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
    }
  };

  document.getElementById("keadaan-bulan").onchange = loadKeadaan;
  document.getElementById("keadaan-tahun").onchange = loadKeadaan;
  document.getElementById("keadaan-pos").onchange = loadKeadaan;
  const kDesaEl = document.getElementById("keadaan-desa");
  if (kDesaEl) {
    kDesaEl.onchange = async () => {
      const dVal = kDesaEl.value;
      const pEl = document.getElementById("keadaan-pos");
      try {
        const pRes = await apiFetch(`/api/master/posyandu?desa_id=${dVal !== "all" ? dVal : ""}`);
        const pList = pRes.data || [];
        pEl.innerHTML = `<option value="">Semua Posyandu</option>` +
          pList.map((p) => `<option value="${p.id}">${esc(p.nama_posyandu)} (${esc(p.dusun)})</option>`).join("");
      } catch {}
      loadKeadaan();
    };
  }
  loadKeadaan();

  const getPeriode = () => {
    const b = document.getElementById("lap-bulan").value;
    const t = document.getElementById("lap-tahun").value;
    const d = document.getElementById("lap-desa")?.value || "";
    return { bulan: b, tahun: t, ym: `${t}-${b}`, desa_id: d };
  };

  document.getElementById("btn-dl-arsip-tahun").onclick = async () => {
    const tahun = document.getElementById("arsip-tahun").value || nowYStr;
    const desa_id = document.getElementById("arsip-desa")?.value || "";
    try {
      const qs = new URLSearchParams({ tahun, ...(desa_id && desa_id !== "all" ? { desa_id } : {}) });
      const res = await apiFetch(`/api/laporan/arsip?${qs}`);
      exportMultiSheetExcel(`Arsip_Tahunan_${tahun}`, res.wilayah, {
        Ringkasan_Tahunan: res.ringkasan,
        Ibu_Hamil_Kehamilan: res.ibu_hamil_kehamilan,
        Pemeriksaan_ANC: res.pemeriksaan_anc,
        Persalinan_Nifas: res.persalinan_nifas,
        Data_Bayi_Balita: res.data_bayi_balita,
        Imunisasi_12Bln: res.rekap_imunisasi,
        Kemandirian_12Bln: res.rekap_kemandirian,
        Penimbangan_12Bln: res.rekap_penimbangan,
      }, `${tahun}-12`);
    } catch (err) { showToast(err.message, "error"); }
  };

  document.getElementById("btn-dl-pws-desa").onclick = async () => {
    const { bulan, tahun, ym, desa_id } = getPeriode();
    try {
      const qs = new URLSearchParams({ mode: "bidan_pws", bulan, tahun, ...(desa_id ? { desa_id } : {}) });
      const res = await apiFetch(`/api/laporan/export-data?${qs}`);
      exportMultiSheetExcel("PWS_KIA", res.wilayah, {
        Ringkasan_PWS: res.ringkasan_pws,
        Ibu_Hamil_Aktif: res.ibu_hamil_aktif,
        Persalinan_Nifas: res.persalinan_nifas,
        Balita_Gizi_Imunisasi: res.balita_gizi_imunisasi,
      }, ym);
    } catch (err) { showToast(err.message, "error"); }
  };

  const btnKoord = document.getElementById("btn-dl-pws-koord");
  if (btnKoord) {
    btnKoord.onclick = async () => {
      const { bulan, tahun, ym } = getPeriode();
      try {
        const res = await apiFetch(`/api/laporan/export-data?mode=koordinator&bulan=${bulan}&tahun=${tahun}`);
        exportMultiSheetExcel("PWS_KIA_Gabungan", res.wilayah || "Semua_Desa", {
          Rekap_Semua_Desa: res.rekap_semua_desa || res.rekap_10_desa || [],
          Daftar_Resti_Wilayah: res.daftar_risti_wilayah || res.daftar_risti_kecamatan || [],
        }, ym);
      } catch (err) { showToast(err.message, "error"); }
    };
  }

  const btnBackup = document.getElementById("btn-full-backup");
  if (btnBackup) {
    btnBackup.onclick = async () => {
      const { bulan, tahun, ym, desa_id } = getPeriode();
      try {
        const qs = new URLSearchParams({ mode: "full_backup", bulan, tahun, ...(desa_id ? { desa_id } : {}) });
        const res = await apiFetch(`/api/laporan/export-data?${qs}`);
        exportMultiSheetExcel("Full_Backup_Desa", res.wilayah, {
          Semua_Ibu: res.semua_ibu,
          Ibu_Hamil_Aktif: res.ibu_hamil_aktif,
          Persalinan_Nifas: res.persalinan_nifas,
          Balita_Gizi_Imunisasi: res.balita_gizi_imunisasi,
        }, ym);
      } catch (err) { showToast(err.message, "error"); }
    };
  }

  const btnTpl = document.getElementById("btn-dl-template");
  if (btnTpl) btnTpl.onclick = () => downloadTemplateImporExcel();

  const btnImp = document.getElementById("btn-run-import");
  if (btnImp) {
    btnImp.onclick = async () => {
      const fileInput = document.getElementById("input-import-xlsx");
      const file = fileInput?.files?.[0];
      if (!file) return showToast("Pilih file Excel terlebih dahulu.", "error");
      try {
        const rows = await parseImportExcelFile(file);
        const res = await apiFetch("/api/migrasi/import", {
          method: "POST",
          body: { rows, desa_id: user.desa_id || 2 },
        });
        showToast(res.message, "success");
        document.getElementById("import-result").innerHTML = `
          <div class="alert alert-green">${esc(res.message)}</div>
          ${res.errors?.length ? `<small style="color:var(--red);">${res.errors.map(esc).join("<br>")}</small>` : ""}
        `;
      } catch (err) { showToast(err.message, "error"); }
    };
  }
}
