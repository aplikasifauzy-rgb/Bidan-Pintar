import { apiFetch } from "../api.js";
import { exportMultiSheetExcel } from "../excel.js";
import { closeModal, esc, fmtDate, openModal, refreshIcons, showToast, todayISO } from "../utils.js";

export async function renderKoordinatorView(container) {
  container.innerHTML = `<div class="card">Memuat Rekap Wilayah Desa...</div>`;
  try {
    const data = await apiFetch("/api/dashboard/koordinator");
    const desa = data.rekap_desa || [];
    const risti = data.daftar_risti || [];

    const totHamil = desa.reduce((s, d) => s + Number(d.ibu_hamil_aktif || 0), 0);
    const totResti = desa.reduce((s, d) => s + Number(d.ibu_risti || 0), 0);
    const totBalita = desa.reduce((s, d) => s + Number(d.balita_aktif || 0), 0);
    const aktifCount = desa.filter((d) => d.aktif).length;

    container.innerHTML = `
      <div class="toolbar">
        <div>
          <h2 style="margin:0; color:var(--navy);">Rekap Wilayah Desa</h2>
          <small style="color:var(--text-muted);">Pemantauan KIA lintas desa</small>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card"><div class="icon-badge navy"><i data-lucide="map"></i></div><div><div class="kpi-value">${aktifCount}/${desa.length}</div><div class="kpi-label">Desa Aktif</div></div></div>
        <div class="kpi-card"><div class="icon-badge gold"><i data-lucide="users"></i></div><div><div class="kpi-value">${totHamil}</div><div class="kpi-label">Ibu Hamil Aktif</div></div></div>
        <div class="kpi-card"><div class="icon-badge red"><i data-lucide="alert-octagon"></i></div><div><div class="kpi-value" style="color:var(--red);">${totResti}</div><div class="kpi-label">Ibu Risiko Tinggi</div></div></div>
        <div class="kpi-card"><div class="icon-badge green"><i data-lucide="baby"></i></div><div><div class="kpi-value">${totBalita}</div><div class="kpi-label">Total Bayi/Balita</div></div></div>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px;"><span class="icon-badge navy"><i data-lucide="building-2"></i></span> Rekap Data Per Desa (${desa.length} Desa)</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Desa</th><th>Status</th><th>Bidan PJ</th><th>Bumil Aktif</th><th>Resti</th><th>Persalinan</th><th>Balita</th><th>Arsip Kematian</th></tr>
            </thead>
            <tbody>
              ${desa.map((d) => `
                <tr>
                  <td><strong>${esc(d.nama_desa)}</strong></td>
                  <td><span class="badge ${d.aktif ? "badge-green" : "badge-gold"}">${d.aktif ? "Aktif" : "Non-Aktif"}</span></td>
                  <td>${esc(d.nama_bidan_pj || "-")}</td>
                  <td>${d.ibu_hamil_aktif}</td>
                  <td>${d.ibu_risti > 0 ? `<span class="badge badge-red">${d.ibu_risti}</span>` : "0"}</td>
                  <td>${d.total_persalinan}</td>
                  <td>${d.balita_aktif}</td>
                  <td>${(Number(d.ibu_meninggal || 0) + Number(d.balita_meninggal || 0)) > 0 ? `<span class="badge badge-red">Ibu: ${d.ibu_meninggal || 0} / Anak: ${d.balita_meninggal || 0}</span>` : `<span class="badge badge-green">0</span>`}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px; color:var(--red);"><span class="icon-badge red"><i data-lucide="siren"></i></span> Peta Ibu Risiko Tinggi (Resti) (${risti.length})</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Desa</th><th>Ibu &amp; Kode QR</th><th>HPL</th><th>Faktor Risiko</th></tr></thead>
            <tbody>
              ${risti.map((r) => `
                <tr>
                  <td><strong>${esc(r.nama_desa)}</strong><br><small>${esc(r.dusun || "-")}</small></td>
                  <td>${esc(r.nama_lengkap)} (${esc(r.kode_qr)})</td>
                  <td>${fmtDate(r.hpl)}</td>
                  <td style="color:var(--red); font-weight:600;">${esc(r.faktor_risti || "HPL <= 14 hari")}</td>
                </tr>
              `).join("") || `<tr><td colspan="4" style="text-align:center;">Tidak ada ibu Resti saat ini.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
    refreshIcons();
  } catch (err) {
    container.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
  }
}

export async function renderSuperAdminView(container) {
  container.innerHTML = `<div class="card">Memuat Pengaturan Master...</div>`;
  try {
    const [desaRes, posRes, userRes, dummyRes] = await Promise.all([
      apiFetch("/api/master/desa"),
      apiFetch("/api/master/posyandu"),
      apiFetch("/api/master/users"),
      apiFetch("/api/master/dummy"),
    ]);
    const desaList = desaRes.data || [];
    const posList = posRes.data || [];
    const users = userRes.data || [];
    const nowY = todayISO().slice(0, 4);

    container.innerHTML = `
      <div class="toolbar">
        <div>
          <h2 style="margin:0; color:var(--navy);">Pengaturan Master — Super Admin</h2>
          <small style="color:var(--text-muted);">Edit/hapus desa, edit Bidan Desa &amp; user, reset password (abc12345), dan unduh arsip tahunan</small>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button id="btn-add-desa" class="btn btn-accent btn-sm"><i data-lucide="plus"></i> Tambah Desa</button>
          <button id="btn-add-posyandu" class="btn btn-outline btn-sm">+ Posyandu</button>
          <button id="btn-add-user" class="btn btn-primary btn-sm">+ Petugas</button>
        </div>
      </div>

      ${dummyRes.ibu_dummy > 0 ? `
      <div class="card" style="background:var(--gold-soft); border-color:var(--gold-border);">
        <div class="card-header" style="margin-bottom:8px;">
          <h3 class="card-title"><span class="icon-badge red"><i data-lucide="trash-2"></i></span> Pembersihan Data Dummy Latihan</h3>
          <button id="btn-clear-dummy" class="btn btn-danger btn-sm"><i data-lucide="trash-2"></i> Bersihkan ${dummyRes.ibu_dummy} Data Dummy</button>
        </div>
        <div style="font-size:0.88rem; color:var(--navy);">
          Data Dummy Aktif: <strong>${dummyRes.ibu_dummy} Ibu</strong> &amp; <strong>${dummyRes.anak_dummy} Anak</strong> •
          Data Warga Asli (Aman): <strong>${dummyRes.ibu_asli} Ibu</strong>.
          <br><small>Setelah dibersihkan, panel ini otomatis menghilang.</small>
        </div>
      </div>
      ` : ""}

      <div class="card">
        <div class="card-header">
          <h3 class="card-title"><span class="icon-badge green"><i data-lucide="archive"></i></span> Unduh Arsip Tahunan (1 Jan – 31 Des)</h3>
        </div>
        <div class="form-grid cols-2" style="margin-bottom:10px;">
          <div class="form-group">
            <label>Pilih Desa</label>
            <select id="sa-arsip-desa" class="form-control">
              <option value="all">Semua Desa</option>
              ${desaList.map((d) => `<option value="${d.id}">${esc(d.nama_desa)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label>Tahun Arsip</label>
            <input id="sa-arsip-tahun" type="number" class="form-control" value="${nowY}" />
          </div>
        </div>
        <button id="btn-sa-arsip" class="btn btn-excel btn-sm"><i data-lucide="download"></i> Download Arsip Excel Multi-Tab</button>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px;"><span class="icon-badge gold"><i data-lucide="map"></i></span> Master Desa (${desaList.length} Desa)</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Kode</th><th>Nama Desa</th><th>Bidan PJ</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              ${desaList.map((d) => `
                <tr>
                  <td>${esc(d.kode_desa)}</td>
                  <td><strong>${esc(d.nama_desa)}</strong></td>
                  <td>${esc(d.nama_bidan_pj || "-")}<br><small>${esc(d.no_wa_bidan || "-")}</small></td>
                  <td><span class="badge ${d.aktif ? "badge-green" : "badge-gold"}">${d.aktif ? "AKTIF" : "NON-AKTIF"}</span></td>
                  <td>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                      <button class="btn btn-sm ${d.aktif ? "btn-outline" : "btn-primary"} btn-toggle-desa" data-id="${d.id}" data-next="${d.aktif ? 0 : 1}">${d.aktif ? "Nonaktifkan" : "Aktifkan"}</button>
                      <button class="btn btn-sm btn-outline btn-edit-desa" data-id="${d.id}">Edit</button>
                      <button class="btn btn-sm btn-danger btn-del-desa" data-id="${d.id}" data-nama="${esc(d.nama_desa)}">Hapus</button>
                    </div>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px;"><span class="icon-badge green"><i data-lucide="shield"></i></span> Semua Akun Petugas (${users.length})</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Username</th><th>Nama Lengkap</th><th>Peran</th><th>Wilayah</th><th>Aksi</th></tr></thead>
            <tbody>
              ${users.map((u) => `
                <tr>
                  <td><strong>${esc(u.username)}</strong><br><small>${esc(u.no_hp || "-")}</small></td>
                  <td>${esc(u.nama_lengkap)}</td>
                  <td><span class="badge badge-navy">${esc(u.role)}</span></td>
                  <td>${esc(u.nama_desa || "Semua Wilayah")} ${u.nama_posyandu ? `• ${esc(u.nama_posyandu)}` : ""}</td>
                  <td>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                      <button class="btn btn-outline btn-sm btn-edit-user" data-id="${u.id}">Edit</button>
                      <button class="btn btn-accent btn-sm btn-reset-user" data-id="${u.id}" data-user="${esc(u.username)}">Reset PW</button>
                      <button class="btn btn-danger btn-sm btn-del-user" data-id="${u.id}" data-nama="${esc(u.nama_lengkap)}">Hapus</button>
                    </div>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px;"><span class="icon-badge navy"><i data-lucide="map-pin"></i></span> Master Posyandu (${posList.length})</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Desa</th><th>Posyandu</th><th>Dusun</th><th>Kader PJ &amp; WA</th><th>Aksi</th></tr></thead>
            <tbody>
              ${posList.map((p) => `
                <tr>
                  <td>${esc(p.nama_desa)}</td>
                  <td><strong>${esc(p.nama_posyandu)}</strong></td>
                  <td>${esc(p.dusun)}</td>
                  <td>${esc(p.nama_kader_pj || "-")} (${esc(p.no_wa_kader || "-")})</td>
                  <td><button class="btn btn-danger btn-sm btn-sa-del-pos" data-id="${p.id}" data-nama="${esc(p.nama_posyandu)}">Hapus</button></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
    refreshIcons();

    const reload = () => renderSuperAdminView(container);

    document.getElementById("btn-sa-arsip").onclick = async () => {
      const desa_id = document.getElementById("sa-arsip-desa").value;
      const tahun = document.getElementById("sa-arsip-tahun").value;
      try {
        const qs = new URLSearchParams({ tahun, ...(desa_id !== "all" ? { desa_id } : {}) });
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

    const btnClearDummy = document.getElementById("btn-clear-dummy");
    if (btnClearDummy) {
      btnClearDummy.onclick = () => {
        openModal("Konfirmasi Bersihkan Data Dummy", `
          <div class="alert alert-red"><i data-lucide="alert-triangle"></i><div>Hapus permanen <strong>${dummyRes.ibu_dummy} data warga dummy</strong>? Data asli &amp; master tetap aman.</div></div>
          <div style="display:flex; gap:8px; justify-content:flex-end;">
            <button id="btn-cancel-clear" class="btn btn-outline">Batal</button>
            <button id="btn-confirm-clear" class="btn btn-danger">Ya, Bersihkan</button>
          </div>
        `);
        document.getElementById("btn-cancel-clear").onclick = closeModal;
        document.getElementById("btn-confirm-clear").onclick = async () => {
          try {
            const res = await apiFetch("/api/master/dummy", { method: "POST", body: { action: "clear" } });
            showToast(res.message, "success");
            closeModal();
            reload();
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    }

    document.getElementById("btn-add-desa").onclick = () => openDesaModal(null, reload);
    container.querySelectorAll(".btn-edit-desa").forEach((b) => {
      b.onclick = () => {
        const d = desaList.find((x) => x.id === Number(b.dataset.id));
        if (d) openDesaModal(d, reload);
      };
    });
    container.querySelectorAll(".btn-del-desa").forEach((b) => {
      b.onclick = () => {
        openModal(`Hapus Desa — ${b.dataset.nama}`, `
          <div class="alert alert-red"><i data-lucide="alert-triangle"></i><div>PERHATIAN: Menghapus Desa <strong>${esc(b.dataset.nama)}</strong> akan menghapus seluruh Posyandu, akun petugas desa, ibu, balita, dan laporan di desa tersebut secara permanen.</div></div>
          <div style="display:flex; gap:8px; justify-content:flex-end;">
            <button id="btn-cancel-del-desa" class="btn btn-outline">Batal</button>
            <button id="btn-ok-del-desa" class="btn btn-danger">Ya, Hapus Desa</button>
          </div>
        `);
        document.getElementById("btn-cancel-del-desa").onclick = closeModal;
        document.getElementById("btn-ok-del-desa").onclick = async () => {
          try {
            const res = await apiFetch(`/api/master/desa?id=${b.dataset.id}`, { method: "DELETE" });
            showToast(res.message, "success");
            closeModal();
            reload();
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    });
    container.querySelectorAll(".btn-toggle-desa").forEach((b) => {
      b.onclick = async () => {
        try {
          const res = await apiFetch("/api/master/desa", {
            method: "PUT",
            body: { id: Number(b.dataset.id), aktif: Number(b.dataset.next), generate_dummy: Number(b.dataset.next) === 1 },
          });
          showToast(res.message || "Status desa diperbarui.", "success");
          reload();
        } catch (err) { showToast(err.message, "error"); }
      };
    });

    document.getElementById("btn-add-user").onclick = () => openUserModal(null, desaList, posList, reload);
    container.querySelectorAll(".btn-edit-user").forEach((b) => {
      b.onclick = () => {
        const u = users.find((x) => x.id === Number(b.dataset.id));
        if (u) openUserModal(u, desaList, posList, reload);
      };
    });
    container.querySelectorAll(".btn-del-user").forEach((b) => {
      b.onclick = async () => {
        if (!confirm(`Hapus permanen akun "${b.dataset.nama}"?`)) return;
        try {
          const res = await apiFetch(`/api/master/users?id=${b.dataset.id}`, { method: "DELETE" });
          showToast(res.message, "success");
          reload();
        } catch (err) { showToast(err.message, "error"); }
      };
    });
    container.querySelectorAll(".btn-sa-del-pos").forEach((b) => {
      b.onclick = async () => {
        if (!confirm(`Hapus permanen Posyandu "${b.dataset.nama}"?`)) return;
        try {
          const res = await apiFetch(`/api/master/posyandu?id=${b.dataset.id}`, { method: "DELETE" });
          showToast(res.message, "success");
          reload();
        } catch (err) { showToast(err.message, "error"); }
      };
    });
    container.querySelectorAll(".btn-reset-user").forEach((b) => {
      b.onclick = () => {
        openModal(`Reset Password — @${b.dataset.user}`, `
          <div class="alert alert-gold">Password user <strong>@${esc(b.dataset.user)}</strong> akan direset ke default <strong>abc12345</strong>.</div>
          <div style="display:flex; gap:8px; justify-content:flex-end;">
            <button id="btn-cancel-rpw" class="btn btn-outline">Batal</button>
            <button id="btn-ok-rpw" class="btn btn-primary">Reset ke abc12345</button>
          </div>
        `);
        document.getElementById("btn-cancel-rpw").onclick = closeModal;
        document.getElementById("btn-ok-rpw").onclick = async () => {
          try {
            const res = await apiFetch("/api/master/users", {
              method: "PUT",
              body: { id: Number(b.dataset.id), action: "reset_password", new_password: "abc12345" },
            });
            showToast(res.message, "success");
            closeModal();
          } catch (err) { showToast(err.message, "error"); }
        };
      };
    });

    document.getElementById("btn-add-posyandu").onclick = () => {
      openModal("Tambah Master Posyandu", `
        <form id="form-add-pos" class="form-grid">
          <div class="form-group"><label>Desa *</label><select name="desa_id" class="form-control">${desaList.map((d) => `<option value="${d.id}">${esc(d.nama_desa)}</option>`).join("")}</select></div>
          <div class="form-group"><label>Nama Posyandu *</label><input name="nama_posyandu" class="form-control" required placeholder="ANGGREK / MELATI" /></div>
          <div class="form-group"><label>Dusun / Blok *</label><input name="dusun" class="form-control" required placeholder="Blok 1" /></div>
          <div class="form-group"><label>Nama Kader PJ</label><input name="nama_kader_pj" class="form-control" /></div>
          <div class="form-group"><label>No. WA Kader</label><input name="no_wa_kader" class="form-control" placeholder="08..." /></div>
          <button type="submit" class="btn btn-primary btn-block">Simpan Posyandu</button>
        </form>
      `);
      document.getElementById("form-add-pos").onsubmit = async (e) => {
        e.preventDefault();
        try {
          await apiFetch("/api/master/posyandu", { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) });
          showToast("Posyandu ditambahkan.", "success");
          closeModal();
          reload();
        } catch (err) { showToast(err.message, "error"); }
      };
    };
  } catch (err) {
    container.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
  }
}

function openDesaModal(existing, onSaved) {
  const isEdit = Boolean(existing);
  openModal(isEdit ? `Edit Desa — ${existing.nama_desa}` : "Tambah Desa Baru", `
    <form id="form-desa-modal" class="form-grid">
      <div class="form-group"><label>Nama Desa *</label><input name="nama_desa" class="form-control" required value="${esc(existing?.nama_desa || "")}" placeholder="Contoh: Ciawigajah" /></div>
      <div class="form-group"><label>Kode Desa</label><input name="kode_desa" class="form-control" value="${esc(existing?.kode_desa || "")}" placeholder="Otomatis jika dikosongkan" /></div>
      <div class="form-group"><label>Nama Bidan Penanggung Jawab</label><input name="nama_bidan_pj" class="form-control" value="${esc(existing?.nama_bidan_pj || "")}" placeholder="Bella Lutviani, A.Md.Keb" /></div>
      <div class="form-group"><label>No. WA Bidan PJ</label><input name="no_wa_bidan" class="form-control" inputmode="tel" value="${esc(existing?.no_wa_bidan || "")}" placeholder="08..." /></div>
      ${!isEdit ? `
        <div class="form-group"><label><input type="checkbox" name="aktif" checked /> Langsung aktifkan desa ini</label></div>
        <div class="form-group"><label><input type="checkbox" name="generate_dummy" /> Sertakan 200 data dummy latihan (termasuk 80 ibu hamil)</label></div>
      ` : ""}
      <button type="submit" class="btn btn-primary btn-block">${isEdit ? "Simpan Perubahan Desa" : "Simpan Desa Baru"}</button>
    </form>
  `);
  document.getElementById("form-desa-modal").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = Object.fromEntries(fd.entries());
    try {
      if (isEdit) {
        const res = await apiFetch("/api/master/desa", { method: "PUT", body: { id: existing.id, ...body, generate_dummy: false } });
        showToast(res.message, "success");
      } else {
        const res = await apiFetch("/api/master/desa", {
          method: "POST",
          body: { ...body, aktif: fd.get("aktif") ? 1 : 0, generate_dummy: Boolean(fd.get("generate_dummy")) },
        });
        showToast(res.message, "success");
      }
      closeModal();
      if (onSaved) onSaved();
    } catch (err) { showToast(err.message, "error"); }
  };
}

function openUserModal(existing, desaList, posList, onSaved) {
  const isEdit = Boolean(existing);
  openModal(isEdit ? `Edit Petugas — @${existing.username}` : "Tambah Akun Petugas Baru", `
    <form id="form-user-modal" class="form-grid cols-2">
      ${!isEdit ? `
        <div class="form-group"><label>Username *</label><input name="username" class="form-control" required /></div>
        <div class="form-group"><label>Password *</label><input name="password" class="form-control" value="abc12345" required minlength="6" /></div>
      ` : ""}
      <div class="form-group"><label>Nama Lengkap *</label><input name="nama_lengkap" class="form-control" required value="${esc(existing?.nama_lengkap || "")}" /></div>
      <div class="form-group"><label>No. HP</label><input name="no_hp" class="form-control" inputmode="tel" value="${esc(existing?.no_hp || "")}" /></div>
      <div class="form-group">
        <label>Peran *</label>
        <select name="role" class="form-control">
          <option value="bidan_desa" ${existing?.role === "bidan_desa" ? "selected" : ""}>Bidan Desa</option>
          <option value="kader_posyandu" ${existing?.role === "kader_posyandu" ? "selected" : ""}>Kader Posyandu</option>
          <option value="bidan_koordinator" ${existing?.role === "bidan_koordinator" ? "selected" : ""}>Bidan Koordinator</option>
          <option value="super_admin" ${existing?.role === "super_admin" ? "selected" : ""}>Super Admin</option>
        </select>
      </div>
      <div class="form-group">
        <label>Desa</label>
        <select name="desa_id" class="form-control">
          <option value="">-- Semua Wilayah --</option>
          ${desaList.map((d) => `<option value="${d.id}" ${Number(existing?.desa_id) === Number(d.id) ? "selected" : ""}>${esc(d.nama_desa)}</option>`).join("")}
        </select>
      </div>
      <div class="form-group" style="grid-column:1 / -1;">
        <label>Posyandu (khusus Kader)</label>
        <select name="posyandu_id" class="form-control">
          <option value="">-- Opsional --</option>
          ${posList.map((p) => `<option value="${p.id}" ${Number(existing?.posyandu_id) === Number(p.id) ? "selected" : ""}>${esc(p.nama_desa)} - ${esc(p.nama_posyandu)}</option>`).join("")}
        </select>
      </div>
      <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary btn-block">${isEdit ? "Simpan Perubahan User" : "Buat Akun Petugas"}</button></div>
    </form>
  `);
  document.getElementById("form-user-modal").onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      if (isEdit) {
        const res = await apiFetch("/api/master/users", { method: "PUT", body: { id: existing.id, ...body } });
        showToast(res.message, "success");
      } else {
        const res = await apiFetch("/api/master/users", { method: "POST", body });
        showToast(res.message, "success");
      }
      closeModal();
      if (onSaved) onSaved();
    } catch (err) { showToast(err.message, "error"); }
  };
}
