export function esc(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function fmtDate(iso) {
  if (!iso) return "-";
  const parts = String(iso).slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  const bulan = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${Number(parts[2])} ${bulan[Number(parts[1]) - 1] || parts[1]} ${parts[0]}`;
}

export function fmtDayDate(iso) {
  if (!iso) return "-";
  const str = String(iso).slice(0, 10);
  const parts = str.split("-");
  if (parts.length !== 3) return iso;
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  if (Number.isNaN(d.getTime())) return fmtDate(iso);
  const hari = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const bulan = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];
  return `${hari[d.getUTCDay()]}, ${Number(parts[2])} ${bulan[Number(parts[1]) - 1] || parts[1]} ${parts[0]}`;
}

export function getBidanSignature(namaBidan = "", user = null) {
  const fromArg = String(namaBidan || "").trim();
  const fromUser = user
    ? (user.role === "bidan_desa" ? String(user.nama_lengkap || "").trim() : String(user.nama_bidan_pj || "").trim())
    : "";
  const nama = fromArg || fromUser || "Bidan Desa";
  return `${nama} - SAHABAT BUNDA`;
}

export function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function calcHPLClient(hpht) {
  if (!hpht) return "";
  const d = new Date(`${hpht}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  d.setDate(d.getDate() + 280);
  return d.toISOString().slice(0, 10);
}

export function debounce(fn, delay = 500) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export function normalizeWA(no) {
  if (!no) return "";
  let clean = String(no).replace(/\D/g, "");
  if (clean.startsWith("0")) clean = "62" + clean.slice(1);
  if (!clean.startsWith("62") && clean.length >= 9) clean = "62" + clean;
  return clean;
}

export function buildWaLink(no, text) {
  const phone = normalizeWA(no);
  if (!phone) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

export function buildReminderWaLink(item, user = null) {
  const nama = item.nama_lengkap || "Ibu";
  const jadwal = item.jenis_jadwal || "pemeriksaan KIA";
  const tgl = fmtDayDate(item.tgl_jatuh_tempo || item.hpl);
  const tempat = item.nama_posyandu ? `Posyandu ${item.nama_posyandu} / Polindes` : "Posyandu / Bidan Desa";
  const sig = getBidanSignature(item.nama_bidan_pj, user);

  if (item.tipe_kontak === "kader") {
    const phone = item.no_wa_kader;
    const msg = [
      `Assalamu'alaikum Wr. Wb. Ibu Kader ${item.nama_kader_pj || ""},`,
      `Semoga Ibu selalu sehat dan penuh semangat.`,
      ``,
      `Mohon bantuannya untuk menyampaikan pengingat jadwal kesehatan berikut kepada warga kita:`,
      `• Nama Ibu : *Ibu ${nama}* (${item.kode_qr || "-"})`,
      `• Wilayah : ${item.dusun || item.nama_posyandu || "-"}`,
      `• Agenda : *${jadwal}*`,
      `• Hari/Tanggal : *${tgl}*`,
      `• Tempat : ${tempat}`,
      ``,
      `Mohon diingatkan untuk membawa *Buku KIA (Pink)* ya Bu. Terima kasih banyak atas bantuannya.`,
      ``,
      `Salam hangat,`,
      `*${sig}*`,
    ].join("\n");
    return buildWaLink(phone, msg);
  }

  const sapaan = item.tipe_kontak === "keluarga"
    ? `Assalamu'alaikum Wr. Wb. Bapak/Ibu ${item.nama_pemilik_wa || "Keluarga"} (pendamping Ibu ${nama}),`
    : `Assalamu'alaikum Wr. Wb. Ibu ${nama} yang berbahagia,`;

  const msg = [
    sapaan,
    `Semoga Ibu dan keluarga selalu dalam keadaan sehat wal'afiat.`,
    ``,
    `Dengan penuh kasih, kami ingin mengingatkan jadwal pemeriksaan kesehatan Ibu:`,
    `• Agenda : *${jadwal}*`,
    `• Hari/Tanggal : *${tgl}*`,
    `• Tempat : ${tempat}`,
    ``,
    `Jangan lupa membawa *Buku KIA (Pink)* saat berkunjung ya Bu. Apabila ada keluhan atau kendala hadir, silakan kabari kami.`,
    ``,
    `Salam hangat,`,
    `*${sig}*`,
  ].join("\n");
  return buildWaLink(item.no_wa, msg);
}

export function buildTitipKaderWaLink(group, user = null) {
  const sig = getBidanSignature(group.nama_bidan_pj, user);
  const lines = group.daftar_warga.map(
    (w, i) => `${i + 1}. *Ibu ${w.nama_lengkap}* (${w.kode_qr})\n   Agenda: ${w.jenis_jadwal}\n   Hari/Tgl: ${fmtDayDate(w.tgl_jatuh_tempo)}`
  );
  const msg = [
    `Assalamu'alaikum Wr. Wb. Ibu Kader ${group.nama_kader_pj || ""},`,
    `Semoga Ibu selalu diberikan kesehatan.`,
    ``,
    `Mohon bantuan titip pesan pengingat jadwal KIA minggu ini untuk bunda-bunda tanpa HP di wilayah *${group.nama_posyandu}* (${group.dusun}):`,
    ``,
    ...lines,
    ``,
    `Mohon dibantu ingatkan untuk membawa *Buku KIA (Pink)* ya Bu. Terima kasih banyak atas kerja sama dan kebaikannya.`,
    ``,
    `Salam hangat,`,
    `*${sig}*`,
  ].join("\n");
  return buildWaLink(group.no_wa_kader, msg);
}

export function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.25s";
    setTimeout(() => el.remove(), 260);
  }, 3600);
}

export function openModal(title, htmlBody) {
  const backdrop = document.getElementById("modal-backdrop");
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = htmlBody;
  backdrop.classList.remove("hidden");
  backdrop.setAttribute("aria-hidden", "false");
  refreshIcons();
}

export function closeModal() {
  const backdrop = document.getElementById("modal-backdrop");
  backdrop.classList.add("hidden");
  backdrop.setAttribute("aria-hidden", "true");
  document.getElementById("modal-body").innerHTML = "";
}

export function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }
}

export function roleLabel(role) {
  const map = {
    super_admin: "Super Admin",
    bidan_koordinator: "Bidan Koordinator",
    bidan_desa: "Bidan Desa",
    kader_posyandu: "Kader Posyandu",
    warga: "Warga / Ibu",
  };
  return map[role] || role;
}
