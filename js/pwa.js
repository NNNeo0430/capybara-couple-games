// PWA Install Manager, Service Worker Lifecycle & Bilingual Non-Blocking Update Banner
import { t } from "./i18n.js?v=22";

let uiHooks = {
  openModal: null,
  closeModal: null,
  showToast: null,
};

let deferredPwaPrompt = null;
let swRegistration = null;
let activeBannerState = null; // { reg, preview }
let initialized = false;
let controllerChangeWired = false;
let lastUpdateCheckAt = 0;

function isSwAllowedHost() {
  return (
    location.protocol === "https:" ||
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1"
  );
}

export function isStandalonePwa() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

export function updatePwaInstallBtn() {
  const btn = document.getElementById("btn-pwa-install");
  if (!btn) return;
  if (!isSwAllowedHost() || isStandalonePwa()) {
    btn.classList.add("hidden");
    return;
  }
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (deferredPwaPrompt || isIos) {
    btn.classList.remove("hidden");
  }
}

export function promptPwaInstall() {
  if (deferredPwaPrompt) {
    deferredPwaPrompt.prompt();
    deferredPwaPrompt.userChoice
      .then((res) => {
        if (res && res.outcome === "accepted") {
          uiHooks.showToast?.(
            t("🎉 已开始安装「水豚游乐园」到桌面！", "🎉 Đang thêm vào màn hình chính!")
          );
          const btn = document.getElementById("btn-pwa-install");
          if (btn) btn.classList.add("hidden");
        }
      })
      .finally(() => {
        deferredPwaPrompt = null;
      });
    return;
  }

  uiHooks.openModal?.({
    ribbon: t("📲 添加到手机桌面", "📲 Thêm vào màn hình chính"),
    icon: "📱",
    title: t("变成独立情侣小游戏 App！", "Cài như ứng dụng toàn màn hình!"),
    desc: t(
      "🍎 苹果 iPhone（Safari 打开）：\n1. 点屏幕正下方【分享 ⬆️】按钮\n2. 往下滑点【添加到主屏幕 ➕】→【添加】\n\n🤖 安卓手机（Chrome / Edge）：\n点右上角【⋮】菜单 →【安装应用 / 添加到主屏幕】即可生成噜噜&噜妹专属桌面图标！",
      "🍎 iPhone (Safari): Chạm nút Chia sẻ ⬆️ ở dưới → Thêm vào MH chính\n🤖 Android (Chrome): Chạm ⋮ góc trên → Cài đặt ứng dụng / Thêm vào MH chính"
    ),
    buttons: [
      {
        text: t("知道啦", "Đã hiểu"),
        cls: "m-btn-green",
        onClick: () => uiHooks.closeModal?.(),
      },
    ],
  });
}

function ensureBannerElement() {
  let el = document.getElementById("pwa-update-banner");
  if (el) return el;

  el = document.createElement("aside");
  el.id = "pwa-update-banner";
  el.className = "pwa-update-banner hidden";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.innerHTML = `
    <div class="pwa-update-head">
      <div class="pwa-update-badge" aria-hidden="true">✨</div>
      <div class="pwa-update-copy">
        <div id="pwa-update-title" class="pwa-update-title"></div>
        <div id="pwa-update-sub" class="pwa-update-sub"></div>
      </div>
    </div>
    <div class="pwa-update-actions">
      <button type="button" id="pwa-btn-refresh" class="pwa-update-btn pwa-update-btn-primary"></button>
      <button type="button" id="pwa-btn-later" class="pwa-update-btn pwa-update-btn-later"></button>
    </div>
  `;
  document.body.appendChild(el);
  return el;
}

function renderBannerText() {
  const titleEl = document.getElementById("pwa-update-title");
  const subEl = document.getElementById("pwa-update-sub");
  const refreshBtn = document.getElementById("pwa-btn-refresh");
  const laterBtn = document.getElementById("pwa-btn-later");
  if (!titleEl || !subEl || !refreshBtn || !laterBtn) return;

  titleEl.textContent = t("✨ 发现新版本！", "Đã có phiên bản mới!");
  subEl.textContent = t(
    "新版本已就绪，点击刷新立即生效",
    "Bản mới đã sẵn sàng, chạm để cập nhật"
  );
  if (!refreshBtn.disabled) {
    refreshBtn.textContent = `🔄 ${t("立即刷新更新", "Cập nhật ngay")}`;
  }
  laterBtn.textContent = t("稍后再说", "Để sau");
}

export function hideUpdateBanner() {
  const el = document.getElementById("pwa-update-banner");
  if (el) el.classList.add("hidden");
  activeBannerState = null;
}

export function refreshPwaBannerLang() {
  if (activeBannerState) {
    renderBannerText();
  }
}

export function showUpdateBanner(reg, { preview = false } = {}) {
  const el = ensureBannerElement();
  activeBannerState = { reg: reg || swRegistration, preview };

  const refreshBtn = document.getElementById("pwa-btn-refresh");
  const laterBtn = document.getElementById("pwa-btn-later");
  refreshBtn.disabled = false;
  renderBannerText();

  refreshBtn.onclick = () => {
    const waiting = activeBannerState?.reg?.waiting;
    if (waiting) {
      refreshBtn.disabled = true;
      refreshBtn.textContent = `⏳ ${t("正在刷新更新…", "Đang cập nhật...")}`;
      waiting.postMessage({ type: "SKIP_WAITING" });
      // Fallback reload if controllerchange does not fire quickly
      setTimeout(() => {
        if (!document.hidden) window.location.reload();
      }, 2500);
      return;
    }

    if (activeBannerState?.preview) {
      hideUpdateBanner();
      uiHooks.showToast?.(
        t("✨ 当前已是最新版本！", "✨ Bạn đang dùng phiên bản mới nhất!")
      );
      return;
    }

    window.location.reload();
  };

  laterBtn.onclick = () => {
    hideUpdateBanner();
  };

  el.classList.remove("hidden");
}

export function previewUpdateBanner() {
  showUpdateBanner(swRegistration, { preview: true });
  return true;
}

export function warmOfflineCache() {
  if (!("serviceWorker" in navigator) || !isSwAllowedHost() || window.__INLINE_ASSETS__) {
    return Promise.resolve(false);
  }
  return navigator.serviceWorker.ready
    .then((reg) => {
      const worker = reg.active || navigator.serviceWorker.controller;
      if (worker) {
        worker.postMessage({ type: "WARM_MEDIA_CACHE" });
        return true;
      }
      return false;
    })
    .catch(() => false);
}

function scheduleIdleOfflineWarmup() {
  const run = () => {
    warmOfflineCache();
  };
  setTimeout(() => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(run, { timeout: 6000 });
    } else {
      run();
    }
  }, 4500);
}

function wireRegistrationUpdates(reg) {
  swRegistration = reg;

  if (reg.waiting && navigator.serviceWorker.controller) {
    showUpdateBanner(reg);
  }

  reg.addEventListener("updatefound", () => {
    const installing = reg.installing;
    if (!installing) return;
    installing.addEventListener("statechange", () => {
      if (installing.state === "installed" && navigator.serviceWorker.controller) {
        showUpdateBanner(reg);
      }
    });
  });
}

export function initPwa({ openModal, closeModal, showToast } = {}) {
  uiHooks = { openModal, closeModal, showToast };
  if (initialized) return;
  initialized = true;

  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
    deferredPwaPrompt = ev;
    updatePwaInstallBtn();
  });

  window.addEventListener("appinstalled", () => {
    deferredPwaPrompt = null;
    const btn = document.getElementById("btn-pwa-install");
    if (btn) btn.classList.add("hidden");
  });

  if (
    !("serviceWorker" in navigator) ||
    !isSwAllowedHost() ||
    window.__INLINE_ASSETS__
  ) {
    return;
  }

  if (!controllerChangeWired) {
    controllerChangeWired = true;
    let hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  }

  const registerNow = () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => {
        lastUpdateCheckAt = Date.now();
        wireRegistrationUpdates(reg);
        scheduleIdleOfflineWarmup();
      })
      .catch(() => {});
    updatePwaInstallBtn();
  };

  if (document.readyState === "complete") {
    registerNow();
  } else {
    window.addEventListener("load", registerNow, { once: true });
  }

  // Gently check for SW updates when returning to the app after 15+ minutes
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !swRegistration) return;
    const now = Date.now();
    if (now - lastUpdateCheckAt > 15 * 60 * 1000) {
      lastUpdateCheckAt = now;
      swRegistration.update().catch(() => {});
    }
  });
}
