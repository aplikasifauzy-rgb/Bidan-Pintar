import { apiFetch, getSavedUser, initOfflineListeners, saveLocalUser, syncOfflineQueue } from "./api.js";
import { detectInstallEnvironment, initPWA, onInstallPromptReady, triggerInstallPrompt } from "./pwa.js";
import { closeModal, esc, refreshIcons, roleLabel, showToast } from "./utils.js";
import { renderSuperAdminView, renderKoordinatorView } from "./views/admin.js";
import { renderAkunIbuView } from "./views/akun_ibu.js";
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
let userDynamicLinks = [];
let turnstileSiteKey = "1x00000000000000000000AA";
let needsSuperadminSetup = false;

const LINKS_CACHE_KEY = "sb_dynamic_links_v1_";

async function loadDynamicLinksForUser(user) {
  if (!user) {
    userDynamicLinks = [];
    return;
  }
  const cacheKey = LINKS_CACHE_KEY + user.role;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) userDynamicLinks = JSON.parse(cached) || [];
  } catch {
    userDynamicLinks = [];
  }
  if (navigator.onLine) {
    try {
      const res = await apiFetch("/api/master/links");
      userDynamicLinks = res.data || [];
      try { localStorage.setItem(cacheKey, JSON.stringify(userDynamicLinks)); } catch {}
    } catch {}
  }
}

function buildDynamicLinkMenus() {
  return (userDynamicLinks || []).map((lk) => ({
    id: `link_${lk.id}`,
    label: lk.judul,
    icon: "external-link",
    linkData: lk,
  }));
}

function getMenuForRole(role) {
  const dynMenus = buildDynamicLinkMenus();

  if (role === "warga") {
    return [
      { id: "warga", label: "Buku KIA", icon: "book-heart" },
      ...dynMenus,
    ];
  }
  if (role === "kader_posyandu") {
    const kaderLinks = dynMenus.length > 0
      ? dynMenus
      : [{ id: "siklus_hidup", label: "Laporan Siklus Hidup", icon: "external-link" }];
    return [
      { id: "radar", label: "Radar", icon: "radar" },
      { id: "akun_ibu", label: "Akun Ibu", icon: "users" },
      { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
      { id: "balita", label: "Balita & Imunisasi", icon: "baby" },
      { id: "rekap", label: "Input Laporan", icon: "clipboard-list" },
      ...kaderLinks,
      { id: "akun", label: "Pengaturan Akun", icon: "user-cog" },
    ];
  }
  if (role === "bidan_desa") {
    return [
      { id: "radar", label: "Radar", icon: "radar" },
      { id: "akun_ibu", label: "Akun Ibu", icon: "users" },
      { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
      { id: "nifas", label: "Persalinan & Nifas", icon: "heart-pulse" },
      { id: "balita", label: "Balita & Imunisasi", icon: "baby" },
      { id: "posyandu", label: "Posyandu & Kader", icon: "map-pin" },
      { id: "rekap", label: "Rekap Bulanan", icon: "clipboard-list" },
      { id: "spm", label: "Export SPM & ANC", icon: "file-spreadsheet" },
      { id: "laporan", label: "Arsip & Excel", icon: "archive" },
      ...dynMenus,
      { id: "akun", label: "Pengaturan Akun", icon: "user-cog" },
    ];
  }
  if (role === "bidan_koordinator") {
    return [
      { id: "radar", label: "Radar", icon: "radar" },
      { id: "akun_ibu", label: "Akun Ibu", icon: "users" },
      { id: "koordinator", label: "Rekap Desa", icon: "map" },
      { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
      { id: "balita", label: "Balita & Imunisasi", icon: "baby" },
      { id: "rekap", label: "Rekap Bulanan", icon: "clipboard-list" },
      { id: "spm", label: "Export SPM & ANC", icon: "file-spreadsheet" },
      { id: "laporan", label: "Arsip & Excel", icon: "archive" },
      ...dynMenus,
      { id: "akun", label: "Pengaturan Akun", icon: "user-cog" },
    ];
  }
  return [
    { id: "radar", label: "Radar", icon: "radar" },
    { id: "akun_ibu", label: "Akun Ibu", icon: "users" },
    { id: "admin", label: "Master Admin", icon: "shield" },
    { id: "koordinator", label: "Rekap Desa", icon: "map" },
    { id: "ibu", label: "Ibu Hamil", icon: "heart-handshake" },
    { id: "nifas", label: "Persalinan & Nifas", icon: "heart-pulse" },
    { id: "balita", label: "Balita & Imunisasi", icon: "baby" },
    { id: "posyandu", label: "Posyandu & Kader", icon: "map-pin" },
    { id: "rekap", label: "Rekap Bulanan", icon: "clipboard-list" },
    { id: "spm", label: "Export SPM & ANC", icon: "file-spreadsheet" },
    { id: "laporan", label: "Arsip & Excel", icon: "archive" },
    ...dynMenus,
    { id: "akun", label: "Pengaturan Akun", icon: "user-cog" },
  ];
}

let routeHistory = [];

function navigateTo(targetRoute, params = {}, { pushHistory = true } = {}) {
  if (!currentUser) return;
  const menu = getMenuForRole(currentUser.role);
  const nextRoute = menu.some((m) => m.id === targetRoute) ? targetRoute : menu[0].id;
  if (pushHistory && currentRoute && currentRoute !== nextRoute) {
    routeHistory.push({ route: currentRoute, params: { ...routeParams } });
    if (routeHistory.length > 30) routeHistory.shift();
    try {
      window.history.pushState({ sbRoute: nextRoute, sbParams: params }, "", `#${nextRoute}`);
    } catch {}
  } else if (pushHistory && !currentRoute) {
    try {
      window.history.replaceState({ sbRoute: nextRoute, sbParams: params }, "", `#${nextRoute}`);
    } catch {}
  }
  currentRoute = nextRoute;
  routeParams = params || {};
  renderShell();
}

function goBackRoute() {
  if (!currentUser) return;
  if (routeHistory.length > 0) {
    const prev = routeHistory.pop();
    currentRoute = prev.route;
    routeParams = prev.params || {};
    renderShell();
    return;
  }
  const menu = getMenuForRole(currentUser.role);
  if (currentRoute !== menu[0].id) {
    currentRoute = menu[0].id;
    routeParams = {};
    renderShell();
  }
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
          <div class="brand-logo-box"><img src="/icons/logo.png" alt="Logo Sahabat Bunda" /></div>
          <div style="flex:1; min-width:0;">
            <h2>SAHABAT BUNDA</h2>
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
            ${(routeHistory.length > 0 || currentRoute !== menu[0].id) ? `
              <button id="btn-topbar-back" class="topbar-menu-btn" type="button" aria-label="Kembali ke Menu Sebelumnya" title="Kembali">
                <i data-lucide="arrow-left"></i>
              </button>
            ` : ""}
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

  const btnTopBack = document.getElementById("btn-topbar-back");
  if (btnTopBack) {
    btnTopBack.onclick = () => {
      closeDrawer();
      if (routeHistory.length > 0) {
        window.history.back();
      } else {
        goBackRoute();
      }
    };
  }

  appEl.querySelectorAll("[data-route]").forEach((btn) => {
    btn.onclick = () => {
      closeDrawer();
      navigateTo(btn.dataset.route, {}, { pushHistory: true });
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
    userDynamicLinks = [];
    currentRoute = "";
    routeParams = {};
    routeHistory = [];
    try { window.history.replaceState({ sbLoggedOut: true }, "", "#login"); } catch {}
    showToast("Anda telah keluar dari akun.", "info");
    showLogin();
  };
  document.getElementById("btn-logout-desktop").onclick = handleLogout;
  document.getElementById("btn-logout-mobile").onclick = handleLogout;

  const contentEl = document.getElementById("page-content");
  if (currentRoute === "warga") renderWargaView(contentEl);
  else if (currentRoute === "radar") {
    renderRadarView(contentEl, currentUser, {
      onNavigate: (targetRoute) => {
        navigateTo(targetRoute, {}, { pushHistory: true });
      },
    });
  }
  else if (currentRoute === "rekap") renderRekapPosyanduView(contentEl, currentUser);
  else if (currentRoute === "posyandu") {
    renderPosyanduView(contentEl, currentUser, {
      onNavigateFiltered: (targetRoute, posyanduId) => {
        navigateTo(targetRoute, { initialPosyanduId: posyanduId }, { pushHistory: true });
      },
    });
  }
  else if (currentRoute === "ibu") renderIbuHamilView(contentEl, currentUser, routeParams);
  else if (currentRoute === "akun_ibu") renderAkunIbuView(contentEl, currentUser, routeParams);
  else if (currentRoute === "nifas") renderPersalinanNifasView(contentEl, currentUser);
  else if (currentRoute === "balita") renderBalitaView(contentEl, currentUser, routeParams);
  else if (currentRoute === "laporan") renderLaporanView(contentEl, currentUser);
  else if (currentRoute === "spm") renderExportSpmView(contentEl, currentUser);
  else if (currentRoute === "siklus_hidup") renderSiklusHidupView(contentEl, currentUser);
  else if (currentRoute.startsWith("link_") && activeMenu.linkData) {
    renderSiklusHidupView(contentEl, currentUser, activeMenu.linkData);
  }
  else if (currentRoute === "koordinator") renderKoordinatorView(contentEl);
  else if (currentRoute === "admin") {
    renderSuperAdminView(contentEl, {
      onLinksUpdated: async () => {
        await loadDynamicLinksForUser(currentUser);
        renderShell();
      },
    });
  }
  else if (currentRoute === "akun") renderProfilAkunView(contentEl, currentUser, (u) => { currentUser = u; saveLocalUser(u); renderShell(); });
}

function showLogin() {
  renderLoginView(appEl, {
    turnstileSiteKey,
    needsSuperadminSetup,
    onLoginSuccess: async (user) => {
      needsSuperadminSetup = false;
      currentUser = user;
      currentRoute = "";
      routeParams = {};
      routeHistory = [];
      await loadDynamicLinksForUser(user);
      const firstMenu = getMenuForRole(user.role)[0]?.id || "radar";
      try { window.history.replaceState({ sbRoute: firstMenu, sbParams: {} }, "", `#${firstMenu}`); } catch {}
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

  // Dukung tombol Back HP/Browser untuk kembali ke menu sebelumnya (atau menutup modal dulu)
  window.addEventListener("popstate", (event) => {
    if (!currentUser) return;
    const modalBackdrop = document.getElementById("modal-backdrop");
    if (modalBackdrop && !modalBackdrop.classList.contains("hidden")) {
      closeModal();
      try {
        window.history.pushState({ sbRoute: currentRoute, sbParams: routeParams }, "", `#${currentRoute}`);
      } catch {}
      return;
    }
    const st = event.state;
    if (st && st.sbRoute) {
      if (routeHistory.length > 0) routeHistory.pop();
      currentRoute = st.sbRoute;
      routeParams = st.sbParams || {};
      renderShell();
    } else {
      goBackRoute();
    }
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
        await loadDynamicLinksForUser(me.user);
        renderShell();
        return;
      }
      saveLocalUser(null);
      showLogin();
    } catch {
      if (localUser) {
        currentUser = localUser;
        await loadDynamicLinksForUser(localUser);
        renderShell();
      } else {
        showLogin();
      }
    }
  } else if (localUser) {
    currentUser = localUser;
    await loadDynamicLinksForUser(localUser);
    renderShell();
  } else {
    showLogin();
  }
}

bootstrap();
