import { apiFetch, getSavedUser, initOfflineListeners, saveLocalUser, syncOfflineQueue } from "./api.js";
import { detectInstallEnvironment, initPWA, onInstallPromptReady, triggerInstallPrompt } from "./pwa.js";
import { closeModal, esc, refreshIcons, roleLabel, showToast } from "./utils.js";
import { renderSuperAdminView, renderKoordinatorView } from "./views/admin.js";
import { renderBalitaView } from "./views/balita.js";
import { renderIbuHamilView, renderPersalinanNifasView, renderRadarView } from "./views/bidan.js";
import { renderLaporanView } from "./views/laporan.js";
import { renderLoginView } from "./views/login.js";
import { renderPosyanduView } from "./views/posyandu.js";
import { renderRekapPosyanduView } from "./views/rekap_posyandu.js";
import { renderWargaView } from "./views/warga.js";
import { renderProfilAkunView } from "./views/profil_akun.js";
import { renderExportSpmView } from "./views/export_spm.js";
import { renderSiklusHidupView } from "./views/siklus_hidup.js";

const appEl = document.getElementById("app");
let currentUser = null;
let currentRoute = "";
let routeParams = {};
let turnstileSiteKey = "1x00000000000000000000AA";
let needsSuperadminSetup = false;

function getMenuForRole(role) {
  if (role === "warga") {
    return [{ id: "warga", label: "Buku KIA", icon: "book-heart" }];
  }
  if (role === "kader_posyandu") {
    return [
      { id: "rekap", label: "Input Laporan", icon: "clipboard-list" },
      { id: "siklus_hidup", label: "Laporan Siklus Hidup", icon: "external-link" },
      { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
      { id: "balita", label: "Balita & Imunisasi", icon: "baby" },
      { id: "radar", label: "Radar", icon: "radar" },
      { id: "akun", label: "Pengaturan Akun", icon: "user-cog" },
    ];
  }
  if (role === "bidan_desa") {
    return [
      { id: "radar", label: "Radar", icon: "radar" },
      { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
      { id: "nifas", label: "Persalinan & Nifas", icon: "heart-pulse" },
      { id: "balita", label: "Balita & Imunisasi", icon: "baby" },
      { id: "rekap", label: "Rekap Bulanan", icon: "clipboard-list" },
      { id: "posyandu", label: "Posyandu & Kader", icon: "map-pin" },
      { id: "spm", label: "Export SPM & ANC", icon: "file-spreadsheet" },
      { id: "laporan", label: "Arsip & Excel", icon: "archive" },
      { id: "akun", label: "Pengaturan Akun", icon: "user-cog" },
    ];
  }
  if (role === "bidan_koordinator") {
    return [
      { id: "koordinator", label: "Rekap Desa", icon: "map" },
      { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
      { id: "balita", label: "Balita & Imunisasi", icon: "baby" },
      { id: "rekap", label: "Rekap Bulanan", icon: "clipboard-list" },
      { id: "spm", label: "Export SPM & ANC", icon: "file-spreadsheet" },
      { id: "laporan", label: "Arsip & Excel", icon: "archive" },
      { id: "akun", label: "Pengaturan Akun", icon: "user-cog" },
    ];
  }
  return [
    { id: "admin", label: "Master Admin", icon: "shield" },
    { id: "koordinator", label: "Rekap Desa", icon: "map" },
    { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
    { id: "balita", label: "Balita & Imunisasi", icon: "baby" },
    { id: "rekap", label: "Rekap Bulanan", icon: "clipboard-list" },
    { id: "spm", label: "Export SPM & ANC", icon: "file-spreadsheet" },
    { id: "laporan", label: "Arsip & Excel", icon: "archive" },
  ];
}

function renderShell() {
  const menu = getMenuForRole(currentUser.role);
  if (!currentRoute || !menu.some((m) => m.id === currentRoute)) {
    currentRoute = menu[0].id;
  }
  const activeMenu = menu.find((m) => m.id === currentRoute) || menu[0];
  const installEnv = detectInstallEnvironment();
  const canPromptInstall = installEnv.type === "android-ready";
  const subtitle = currentUser.role === "kader_posyandu"
    ? (currentUser.nama_posyandu || currentUser.nama_desa || "Kader Posyandu")
    : (currentUser.nama_desa || "Semua Wilayah");

  appEl.innerHTML = `
    <div class="app-shell">
      <div id="sidebar-backdrop" class="sidebar-backdrop"></div>
      <aside id="app-sidebar" class="sidebar" aria-label="Menu Navigasi">
        <div class="sidebar-brand">
          <div class="brand-logo-box"><img src="/icons/logo.png" alt="Logo Bidan Pintar" /></div>
          <div style="flex:1; min-width:0;">
            <h2>BIDAN PINTAR</h2>
            <small>${esc(subtitle)}</small>
          </div>
          <button id="btn-close-sidebar" class="sidebar-close-btn" type="button" aria-label="Tutup Menu">
            <i data-lucide="x"></i>
          </button>
        </div>
        <nav class="nav-list">
          ${menu.map((m) => `
            <button class="nav-item ${currentRoute === m.id ? "active" : ""}" data-route="${m.id}" type="button">
              <i data-lucide="${m.icon}"></i> <span>${esc(m.label)}</span>
            </button>
          `).join("")}
        </nav>
        <div class="sidebar-footer">
          ${canPromptInstall ? `
            <button id="btn-install-sidebar" class="btn btn-accent btn-block btn-sm" type="button">
              <i data-lucide="smartphone"></i> Pasang Aplikasi
            </button>
          ` : ""}
          <div class="user-chip">
            <strong>${esc(currentUser.nama_lengkap)}</strong>
            <span>${esc(roleLabel(currentUser.role))}</span>
          </div>
          <button id="btn-logout-desktop" class="btn btn-sidebar-logout btn-block" type="button">
            <i data-lucide="log-out"></i> Keluar / Ganti Akun
          </button>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar topbar-mobile-only">
          <div class="topbar-left">
            <button id="btn-open-sidebar" class="topbar-menu-btn" type="button" aria-label="Buka Menu">
              <i data-lucide="menu"></i>
            </button>
            <div class="topbar-logo-box"><img src="/icons/logo.png" alt="Logo" /></div>
            <div class="topbar-title-wrap">
              <h1>${esc(activeMenu.label)}</h1>
              <small>${esc(currentUser.nama_lengkap)} • ${esc(subtitle)}</small>
            </div>
          </div>
          <div class="topbar-actions">
            ${canPromptInstall ? `
              <button id="btn-install-mobile" class="btn btn-accent btn-sm" title="Pasang di HP" type="button">
                <i data-lucide="download"></i>
              </button>
            ` : ""}
            <button id="btn-logout-mobile" class="btn btn-accent btn-sm" title="Keluar" type="button">
              <i data-lucide="log-out"></i>
            </button>
          </div>
        </header>

        <main id="page-content" class="page-content"></main>
      </div>
    </div>
  `;

  refreshIcons();

  const sidebarEl = document.getElementById("app-sidebar");
  const backdropEl = document.getElementById("sidebar-backdrop");
  const openDrawer = () => {
    sidebarEl.classList.add("open");
    backdropEl.classList.add("open");
    document.body.style.overflow = "hidden";
  };
  const closeDrawer = () => {
    sidebarEl.classList.remove("open");
    backdropEl.classList.remove("open");
    document.body.style.overflow = "";
  };

  const btnOpen = document.getElementById("btn-open-sidebar");
  const btnClose = document.getElementById("btn-close-sidebar");
  if (btnOpen) btnOpen.onclick = openDrawer;
  if (btnClose) btnClose.onclick = closeDrawer;
  if (backdropEl) backdropEl.onclick = closeDrawer;

  appEl.querySelectorAll("[data-route]").forEach((btn) => {
    btn.onclick = () => {
      closeDrawer();
      currentRoute = btn.dataset.route;
      routeParams = {};
      renderShell();
    };
  });

  const bindInstall = (id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = async () => {
      const ok = await triggerInstallPrompt();
      if (ok) renderShell();
    };
  };
  bindInstall("btn-install-sidebar");
  bindInstall("btn-install-mobile");

  const handleLogout = async () => {
    closeDrawer();
    try { await apiFetch("/api/auth/logout", { method: "POST" }); } catch {}
    saveLocalUser(null);
    currentUser = null;
    currentRoute = "";
    routeParams = {};
    showToast("Anda telah keluar dari akun.", "info");
    showLogin();
  };
  document.getElementById("btn-logout-desktop").onclick = handleLogout;
  document.getElementById("btn-logout-mobile").onclick = handleLogout;

  const contentEl = document.getElementById("page-content");
  if (currentRoute === "warga") renderWargaView(contentEl);
  else if (currentRoute === "radar") renderRadarView(contentEl, currentUser);
  else if (currentRoute === "rekap") renderRekapPosyanduView(contentEl, currentUser);
  else if (currentRoute === "posyandu") {
    renderPosyanduView(contentEl, currentUser, {
      onNavigateFiltered: (targetRoute, posyanduId) => {
        currentRoute = targetRoute;
        routeParams = { initialPosyanduId: posyanduId };
        renderShell();
      },
    });
  }
  else if (currentRoute === "ibu") renderIbuHamilView(contentEl, currentUser, routeParams);
  else if (currentRoute === "nifas") renderPersalinanNifasView(contentEl, currentUser);
  else if (currentRoute === "balita") renderBalitaView(contentEl, currentUser, routeParams);
  else if (currentRoute === "laporan") renderLaporanView(contentEl, currentUser);
  else if (currentRoute === "spm") renderExportSpmView(contentEl, currentUser);
  else if (currentRoute === "siklus_hidup") renderSiklusHidupView(contentEl, currentUser);
  else if (currentRoute === "koordinator") renderKoordinatorView(contentEl);
  else if (currentRoute === "admin") renderSuperAdminView(contentEl);
  else if (currentRoute === "akun") renderProfilAkunView(contentEl, currentUser, (u) => { currentUser = u; saveLocalUser(u); renderShell(); });
}

function showLogin() {
  renderLoginView(appEl, {
    turnstileSiteKey,
    needsSuperadminSetup,
    onLoginSuccess: (user) => {
      needsSuperadminSetup = false;
      currentUser = user;
      currentRoute = "";
      routeParams = {};
      renderShell();
    },
  });
}

async function bootstrap() {
  initPWA();
  initOfflineListeners();
  onInstallPromptReady(() => {
    if (currentUser) renderShell();
  });

  document.getElementById("modal-close").onclick = closeModal;
  document.getElementById("modal-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop") closeModal();
  });

  try {
    const h = await apiFetch("/api/health");
    if (h?.turnstile_site_key) turnstileSiteKey = h.turnstile_site_key;
    needsSuperadminSetup = Boolean(h?.needs_superadmin_setup);
  } catch {}

  const localUser = getSavedUser();
  if (navigator.onLine) {
    try {
      const me = await apiFetch("/api/auth/me");
      if (me.authenticated && me.user) {
        currentUser = me.user;
        saveLocalUser(me.user);
        syncOfflineQueue();
        renderShell();
        return;
      }
      saveLocalUser(null);
      showLogin();
    } catch {
      if (localUser) {
        currentUser = localUser;
        renderShell();
      } else {
        showLogin();
      }
    }
  } else if (localUser) {
    currentUser = localUser;
    renderShell();
  } else {
    showLogin();
  }
}

bootstrap();
