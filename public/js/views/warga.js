import { apiFetch } from "../api.js";
import { openKmsModal } from "../kms.js";
import { buildWaLink, closeModal, esc, fmtDate, openModal, refreshIcons, showToast } from "../utils.js";

export async function renderWargaView(container) {
  container.innerHTML = `<div class="card">Memuat Buku KIA Digital Anda...</div>`;
  try {
    const data = await apiFetch("/api/dashboard/warga");
    const { ibu, kehamilan_aktif: hamil, anc, nifas, anak, keluhan } = data;
    const waBidan = buildWaLink(
      ibu.no_wa_bidan,
      `Assalamu'alaikum Ibu Bidan ${ibu.nama_bidan_pj || ""}, saya Ibu ${ibu.nama_lengkap} (${ibu.kode_qr}) ingin berkonsultasi mengenai KIA.`
    );

    container.innerHTML = `
      ${ibu.status_verifikasi === "menunggu" ? `
        <div class="alert alert-gold">
          <i data-lucide="clock"></i>
          <div><strong>Menunggu Verifikasi Bidan Desa:</strong> Profil Anda sudah aktif dan sedang menunggu pengecekan Bidan ${esc(ibu.nama_desa)}.</div>
        </div>
      ` : ""}

      <div class="card" style="background: linear-gradient(135deg, var(--navy) 0%, var(--navy-hover) 100%); color:#fff; border:none;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">
          <div>
            <span class="badge badge-gold">${esc(ibu.kode_qr)} • Desa ${esc(ibu.nama_desa)}</span>
            <h2 style="margin:8px 0 4px; color:#fff;">Buku KIA Digital — Ibu ${esc(ibu.nama_lengkap)}</h2>
            <div style="opacity:0.85; font-size:0.88rem;">
              ${esc(ibu.nama_posyandu || ibu.dusun || "-")} • Gol. Darah: <strong>${esc(ibu.gol_darah || "-")}</strong>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button id="btn-lapor-keluhan" class="btn btn-accent">
              <i data-lucide="message-square-warning"></i> Lapor Keluhan
            </button>
            ${waBidan ? `<a href="${waBidan}" target="_blank" rel="noopener" class="btn btn-wa"><i data-lucide="phone"></i> Chat Bidan</a>` : ""}
          </div>
        </div>
      </div>

      ${hamil ? `
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><span class="icon-badge gold"><i data-lucide="baby"></i></span> Status Kehamilan Saat Ini</h3>
            ${hamil.is_risti ? `<span class="badge badge-red">Perlu Pemantauan Khusus (Risti)</span>` : `<span class="badge badge-green">Kondisi Terpantau Aman</span>`}
          </div>
          <div class="kpi-grid">
            <div class="kpi-card">
              <div class="icon-badge navy"><i data-lucide="calendar-heart"></i></div>
              <div><div class="kpi-value">${hamil.usia_kehamilan_minggu} mg</div><div class="kpi-label">Usia Kehamilan</div></div>
            </div>
            <div class="kpi-card">
              <div class="icon-badge gold"><i data-lucide="calendar-check"></i></div>
              <div><div class="kpi-value" style="font-size:1.1rem;">${fmtDate(hamil.hpl)}</div><div class="kpi-label">Estimasi HPL</div></div>
            </div>
            <div class="kpi-card">
              <div class="icon-badge green"><i data-lucide="clock"></i></div>
              <div><div class="kpi-value" style="font-size:1.1rem;">${fmtDate(hamil.jadwal_kontrol_berikutnya)}</div><div class="kpi-label">Jadwal Kontrol</div></div>
            </div>
            <div class="kpi-card">
              <div class="icon-badge navy"><i data-lucide="activity"></i></div>
              <div><div class="kpi-value">${anc.length}x</div><div class="kpi-label">Riwayat ANC</div></div>
            </div>
          </div>
          ${anc.length > 0 ? `
            <h4 style="margin:8px 0; color:var(--navy);">Riwayat Pemeriksaan ANC Terakhir</h4>
            <div class="mobile-card-list">
              ${anc.map((a) => `
                <div class="record-card ${a.is_risti ? "risti" : ""}">
                  <div class="record-card-top">
                    <strong>${fmtDate(a.tgl_periksa)} (UK ${a.usia_kehamilan_minggu || "-"} mg)</strong>
                    ${a.is_risti ? `<span class="badge badge-red">Risti</span>` : `<span class="badge badge-green">Normal</span>`}
                  </div>
                  <div style="font-size:0.88rem; color:var(--text-muted);">
                    Tensi: <strong>${a.tensi_sistolik || "-"}/${a.tensi_diastolik || "-"}</strong> •
                    BB: <strong>${a.bb_kg || "-"} kg</strong> •
                    LILA: <strong>${a.lila_cm || "-"} cm</strong> •
                    Hb: <strong>${a.hb_gdl || "-"}</strong>
                  </div>
                  ${a.tindakan ? `<div style="font-size:0.85rem;">Catatan: ${esc(a.tindakan)}</div>` : ""}
                </div>
              `).join("")}
            </div>
          ` : `<p style="color:var(--text-muted);">Belum ada catatan pemeriksaan ANC dari Bidan.</p>`}
        </div>
      ` : ""}

      ${nifas.length > 0 ? `
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><span class="icon-badge navy"><i data-lucide="heart-pulse"></i></span> Jadwal Pemantauan Nifas (KF1–KF4)</h3>
          </div>
          <div class="mobile-card-list">
            ${nifas.map((n) => `
              <div class="record-card">
                <div class="record-card-top">
                  <strong>${esc(n.jenis_kf)} — Jadwal ${fmtDate(n.tgl_jadwal)}</strong>
                  <span class="badge ${n.status_kunjungan === "selesai" ? "badge-green" : "badge-gold"}">${n.status_kunjungan === "selesai" ? "Selesai" : "Terjadwal"}</span>
                </div>
                ${n.tgl_kunjungan ? `<small>Diperiksa: ${fmtDate(n.tgl_kunjungan)} • Tensi ${n.tensi_sistolik || "-"}/${n.tensi_diastolik || "-"}</small>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
      ` : ""}

      ${anak.length > 0 ? `
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><span class="icon-badge green"><i data-lucide="smile"></i></span> Tumbuh Kembang (KMS) &amp; Imunisasi Anak</h3>
          </div>
          ${anak.map((a) => `
            <div class="record-card" style="margin-bottom:12px;">
              <div class="record-card-top">
                <div>
                  <strong>${esc(a.nama_anak)}</strong> (${a.jenis_kelamin === "L" ? "Laki-laki" : "Perempuan"})<br>
                  <small>Lahir ${fmtDate(a.tgl_lahir)} • Usia ${a.usia_bulan} bulan</small>
                </div>
                <span class="badge ${a.is_stunting_alert ? "badge-red" : "badge-green"}">${esc(a.status_gizi_terakhir || "Normal")}</span>
              </div>
              <div style="font-size:0.86rem; margin-top:6px;">
                <strong>Jadwal Imunisasi Terdekat:</strong>
                ${(a.imunisasi || []).filter((im) => im.status === "belum").slice(0, 3).map((im) =>
                  `<span class="badge badge-gold" style="margin:2px;">${esc(im.jenis_vaksin)} (${fmtDate(im.tgl_jadwal)})</span>`
                ).join("") || `<span class="badge badge-green">Imunisasi Dasar Lengkap</span>`}
              </div>
              <div class="record-card-actions">
                <button class="btn btn-primary btn-sm btn-warga-kms" data-id="${a.id}">
                  <i data-lucide="trending-up"></i> Lihat Grafik KMS Interaktif
                </button>
              </div>
            </div>
          `).join("")}
        </div>
      ` : ""}

      <div class="card">
        <div class="card-header">
          <h3 class="card-title"><span class="icon-badge red"><i data-lucide="bell-ring"></i></span> Riwayat Laporan Keluhan Saya</h3>
        </div>
        ${keluhan.length === 0 ? `<p style="color:var(--text-muted); margin:0;">Belum ada keluhan yang dikirim.</p>` : `
          <div class="mobile-card-list">
            ${keluhan.map((k) => `
              <div class="record-card ${k.tingkat === "bahaya" ? "risti" : ""}">
                <div class="record-card-top">
                  <span class="badge ${k.tingkat === "bahaya" ? "badge-red" : "badge-gold"}">${esc(k.kategori)} • ${esc(k.tingkat.toUpperCase())}</span>
                  <span class="badge badge-navy">${esc(k.status)}</span>
                </div>
                <div>${esc(k.isi_keluhan)}</div>
                ${k.balasan_bidan ? `<div class="alert alert-green" style="margin:4px 0 0;"><strong>Balasan Bidan:</strong> ${esc(k.balasan_bidan)}</div>` : ""}
              </div>
            `).join("")}
          </div>
        `}
      </div>
    `;

    refreshIcons();

    container.querySelectorAll(".btn-warga-kms").forEach((b) => {
      b.onclick = () => {
        const child = anak.find((x) => x.id === Number(b.dataset.id));
        if (child) openKmsModal(child, child.penimbangan || []);
      };
    });

    document.getElementById("btn-lapor-keluhan").onclick = () => {
      openModal("Kirim Laporan Keluhan ke Bidan Desa", `
        <form id="form-keluhan-warga" class="form-grid">
          <div class="form-group">
            <label>Kategori</label>
            <select name="kategori" class="form-control">
              <option value="Kehamilan">Kehamilan</option>
              <option value="Bahaya">Tanda Bahaya (Pendarahan / Kencang / Demam Tinggi)</option>
              <option value="Nifas">Masa Nifas</option>
              <option value="Balita">Kesehatan Balita</option>
            </select>
          </div>
          <div class="form-group">
            <label>Tingkat Keparahan</label>
            <select name="tingkat" class="form-control">
              <option value="ringan">Ringan (Konsultasi Biasa)</option>
              <option value="sedang">Sedang (Perlu Diperiksa)</option>
              <option value="bahaya">BAHAYA / DARURAT (Masuk Radar Merah Bidan)</option>
            </select>
          </div>
          <div class="form-group">
            <label>Jelaskan Keluhan Anda *</label>
            <textarea name="isi_keluhan" class="form-control" required placeholder="Contoh: Pusing hebat, pandangan kabur, kaki bengkak sejak kemarin..."></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-block">Kirim Laporan</button>
        </form>
      `);

      document.getElementById("form-keluhan-warga").onsubmit = async (e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target).entries());
        try {
          const res = await apiFetch("/api/keluhan", { method: "POST", body });
          showToast(res.message, "success");
          closeModal();
          renderWargaView(container);
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    };
  } catch (err) {
    container.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
  }
}
