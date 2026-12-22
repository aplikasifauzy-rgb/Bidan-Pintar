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
      { id: "rekap", label: "Input Lap.", icon: "clipboard-list" },
      { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
      { id: "radar", label: "Radar", icon: "radar" },
      { id: "balita", label: "Balita", icon: "baby" },
    ];
  }
  if (role === "bidan_desa") {
    return [
      { id: "radar", label: "Radar", icon: "radar" },
      { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
      { id: "rekap", label: "Rekap F4", icon: "clipboard-list" },
      { id: "posyandu", label: "Posyandu", icon: "map-pin" },
      { id: "laporan", label: "Arsip", icon: "archive" },
      { id: "nifas", label: "Nifas", icon: "heart-pulse" },
      { id: "balita", label: "Balita", icon: "baby" },
    ];
  }
  if (role === "bidan_koordinator") {
    return [
      { id: "koordinator", label: "Rekap Desa", icon: "map" },
      { id: "rekap", label: "Rekap F4", icon: "clipboard-list" },
      { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
      { id: "laporan", label: "Arsip", icon: "archive" },
    ];
  }
  return [
    { id: "admin", label: "Master", icon: "shield" },
    { id: "koordinator", label: "Rekap Desa", icon: "map" },
    { id: "rekap", label: "Rekap F4", icon: "clipboard-list" },
    { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
    { id: "laporan", label: "Arsip", icon: "archive" },
  ];
}

function renderShell() {
  const menu = getMenuForRole(currentUser.role);
  if (!currentRoute || !menu.some((m) => m.id === currentRoute)) {
    currentRoute = menu[0].id;
  }
  const installEnv = detectInstallEnvironment();
  const canPromptInstall = installEnv.type === "android-ready";
  const subtitle = currentUser.role === "kader_posyandu"
    ? (currentUser.nama_posyandu || currentUser.nama_desa || "Kader Posyandu")
    : (currentUser.nama_desa || "Semua Wilayah");

  appEl.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="sidebar-brand">
          <div class="brand-logo-box"><img src="/icons/logo.png" alt="Logo Bidan Pintar" /></div>
          <div>
            <h2>BIDAN PINTAR</h2>
            <small>${esc(subtitle)}</small>
          </div>
        </div>
        <nav class="nav-list">
          ${menu.map((m) => `
            <button class="nav-item ${currentRoute === m.id ? "active" : ""}" data-route="${m.id}">
              <i data-lucide="${m.icon}"></i> <span>${esc(m.label)}</span>
            </button>
          `).join("")}
        </nav>
        <div class="sidebar-footer">
          ${canPromptInstall ? `
            <button id="btn-install-sidebar" class="btn btn-accent btn-block btn-sm">
              <i data-lucide="smartphone"></i> Pasang Aplikasi
            </button>
          ` : ""}
          <div class="user-chip">
            <strong>${esc(currentUser.nama_lengkap)}</strong>
            <span>${esc(roleLabel(currentUser.role))}</span>
          </div>
          <button id="btn-logout-desktop" class="btn btn-sidebar-logout btn-block">
            <i data-lucide="log-out"></i> Keluar / Ganti Akun
          </button>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar topbar-mobile-only">
          <div class="topbar-left">
            <div class="topbar-logo-box"><img src="/icons/logo.png" alt="Logo" /></div>
            <div class="topbar-title-wrap">
              <h1>BIDAN PINTAR</h1>
              <small>${esc(currentUser.nama_lengkap)} • ${esc(subtitle)}</small>
            </div>
          </div>
          <div class="topbar-actions">
            ${canPromptInstall ? `
              <button id="btn-install-mobile" class="btn btn-accent btn-sm" title="Pasang di HP">
                <i data-lucide="download"></i>
              </button>
            ` : ""}
            <button id="btn-logout-mobile" class="btn btn-accent btn-sm" title="Keluar">
              <i data-lucide="log-out"></i>
            </button>
          </div>
        </header>

        <main id="page-content" class="page-content"></main>

        <nav class="bottom-nav">
          ${menu.slice(0, 5).map((m) => `
            <button class="bottom-nav-btn ${currentRoute === m.id ? "active" : ""}" data-route="${m.id}">
              <i data-lucide="${m.icon}"></i>
              <span>${esc(m.label)}</span>
            </button>
          `).join("")}
        </nav>
      </div>
    </div>
  `;

  refreshIcons();

  appEl.querySelectorAll("[data-route]").forEach((btn) => {
    btn.onclick = () => {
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
  else if (currentRoute === "koordinator") renderKoordinatorView(contentEl);
  else if (currentRoute === "admin") renderSuperAdminView(contentEl);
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
