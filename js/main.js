// Main Application Controller: Clean Dual-Game Lobby, Modal System, Audio Controls, Bilingual Chat, Online Coordinator
import {
  t,
  tShort,
  getLangMode,
  getLangLabel,
  setLangMode,
  cycleLangMode,
  applyDomTranslations,
  prefersReducedMotion,
  QUICK_CHATS,
  QUICK_EMOTES,
} from "./i18n.js?v=23";
import { createSafeStorage } from "./core/rules.js?v=23";
import { sound } from "./audio.js?v=23";
import {
  celebrateVictory,
  attachButtonFeedback,
  playStageTransition,
  dismissUnifiedSettlement,
} from "./fx.js?v=23";
import { net } from "./network.js?v=23";
import { initAllVisualAssets, setSkin, refreshSkinDOM, buildSkinModalContent, activeSkins, getSkinSrc } from "./skins.js?v=23";
import { initPwa, promptPwaInstall, previewUpdateBanner, warmOfflineCache, refreshPwaBannerLang } from "./pwa.js?v=23";
import { createMonopolyEngine } from "./monopoly/engine.js?v=23";
import { createUnoEngine } from "./uno/uno.js?v=23";
import { createLudoEngine } from "./games/ludo.js?v=23";
import { createMemoryEngine } from "./games/memory.js?v=23";
import { createGomokuEngine } from "./games/gomoku.js?v=23";
import { createSuikaEngine } from "./games/suika.js?v=23";
import { createReactionEngine } from "./games/reaction.js?v=23";
import { createRhythmEngine } from "./games/rhythm.js?v=23";
import { recordGameResult, getStatsSummary } from "./stats.js?v=23";
import {
  initStatsUI,
  openStatsPage,
  closeStatsPage,
  showAchievementToasts,
  refreshStatsUI,
} from "./stats_ui.js?v=23";

const ALL_LOBBY_GAMES = ["monopoly", "uno", "ludo", "memory", "gomoku", "suika", "reaction", "rhythm"];
const SIMULTANEOUS_GAMES = ["suika", "reaction", "rhythm"];
const GAME_NAMES = {
  monopoly: { zh: "水豚大富翁", vi: "Cờ Tỷ Phú Capybara" },
  uno:      { zh: "水豚 UNO",   vi: "UNO Capybara" },
  ludo:     { zh: "水豚飞行棋", vi: "Cờ Cá Ngựa Capybara" },
  memory:   { zh: "美食翻翻乐", vi: "Lật Thẻ Ẩm Thực" },
  gomoku:   { zh: "水豚五子棋", vi: "Cờ Caro Capybara" },
  suika:    { zh: "合成大水豚", vi: "Ghép Capybara" },
  reaction: { zh: "闪电反应对决", vi: "Đấu Phản Xạ Capybara" },
  rhythm:   { zh: "橘子节拍战", vi: "Đập Nhịp Quýt Capybara" },
};
const FIRST_TURN_MODES = ["dice", "random", "lulu", "lumei"];
const FIRST_TURN_STORAGE_KEY = "capy_first_turn_mode_v1";
const appStorage = createSafeStorage();
let inviteUrlRoomCode = "";

const storedFirstTurn = appStorage.readString(FIRST_TURN_STORAGE_KEY, "dice");
let savedFirstTurn = FIRST_TURN_MODES.includes(storedFirstTurn) ? storedFirstTurn : "dice";

const appState = {
  selectedGame: "monopoly", // monopoly | uno | ludo | memory | gomoku | suika
  selectedMap: "cn",
  selectedWinMode: "bankrupt",
  selectedUnoCount: 2,
  selectedLudoCount: 2,
  selectedMemoryGrid: "4x4",
  selectedMemoryAi: false,
  selectedGomokuAi: false,
  selectedSuikaMode: "race",
  selectedReactionTarget: 3, // 3 = BO5, 4 = BO7
  selectedReactionAi: false,
  selectedRhythmTrack: "chill", // chill | party
  selectedRhythmAi: false,
  firstTurnMode: savedFirstTurn, // dice | random | lulu | lumei
  activeGame: null, // null (lobby) | one of ALL_LOBBY_GAMES
};

let pendingOnlineDuel = null;
let lastPlayedDuelId = "";
let duelTimers = [];
let connectedTimers = new Set();
let toastTimer = null;
const floatingBubbles = new Map();

function clearConnectedTimers() {
  connectedTimers.forEach((id) => clearTimeout(id));
  connectedTimers.clear();
}

function addConnectedTimer(fn, ms) {
  const id = setTimeout(() => {
    connectedTimers.delete(id);
    fn();
  }, ms);
  connectedTimers.add(id);
  return id;
}

function clearTransientUI({ hideToast = false } = {}) {
  dismissUnifiedSettlement();
  if (hideToast && toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
    const toastEl = document.getElementById("toast-banner");
    if (toastEl) toastEl.classList.add("hidden");
  }
  floatingBubbles.forEach((tid, el) => {
    clearTimeout(tid);
    el.remove();
  });
  floatingBubbles.clear();
}

function clearDuelTimers() {
  duelTimers.forEach((id) => clearTimeout(id));
  duelTimers = [];
}

function addDuelTimer(fn, ms) {
  const id = setTimeout(() => {
    duelTimers = duelTimers.filter((x) => x !== id);
    fn();
  }, ms);
  duelTimers.push(id);
  return id;
}

function rollDistinctDuel() {
  const r0 = Math.floor(Math.random() * 6) + 1;
  let r1 = Math.floor(Math.random() * 6) + 1;
  while (r1 === r0) r1 = Math.floor(Math.random() * 6) + 1;
  return {
    id: `ft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    r0,
    r1,
    winner: r0 > r1 ? 0 : 1,
  };
}

function pickFirstTurn() {
  const mode = appState.firstTurnMode;
  if (mode === "lulu") return { mode, winner: 0, duel: null };
  if (mode === "lumei") return { mode, winner: 1, duel: null };
  if (mode === "random") return { mode, winner: Math.random() < 0.5 ? 0 : 1, duel: null };
  const duel = rollDistinctDuel();
  return { mode: "dice", winner: duel.winner, duel };
}

function firstTurnName(pid, isAiSecond = false) {
  if (pid === 0) return tShort("噜噜", "Lulu");
  return isAiSecond ? tShort("水豚 AI", "Capy AI") : tShort("噜妹", "Lumei");
}

function openFirstTurnDuelModal(duel, { isAiSecond = false, allowReroll = false, autoCloseMs = 0, onReroll = null, onDone = null } = {}) {
  if (!duel) {
    if (onDone) onDone(0);
    return;
  }
  clearDuelTimers();
  lastPlayedDuelId = duel.id || "";

  const p0Name = tShort("噜噜", "Lulu");
  const p1Name = isAiSecond ? tShort("水豚 AI", "Capy AI") : tShort("噜妹", "Lumei");
  const winName = firstTurnName(duel.winner, isAiSecond);
  let settledDone = false;
  const finishConfirm = () => {
    if (settledDone) return;
    settledDone = true;
    clearDuelTimers();
    closeModal();
    if (onDone) onDone(duel.winner);
  };

  const customEl = document.getElementById("modal-custom");
  const reduced = prefersReducedMotion();
  customEl.innerHTML = `
    <div class="duel-arena">
      <div class="duel-box">
        <img id="ft-av-0" class="duel-avatar p0" src="${getSkinSrc(0)}" alt="${p0Name}" />
        <div class="duel-name">🧡 ${p0Name}</div>
        <div id="ft-die-0" class="duel-die${reduced ? "" : " rolling"}">🎲 ?</div>
      </div>
      <div class="duel-vs">VS</div>
      <div class="duel-box">
        <img id="ft-av-1" class="duel-avatar p1" src="${getSkinSrc(1)}" alt="${p1Name}" />
        <div class="duel-name">${isAiSecond ? "🤖" : "💖"} ${p1Name}</div>
        <div id="ft-die-1" class="duel-die${reduced ? "" : " rolling"}">🎲 ?</div>
      </div>
    </div>
    <div id="ft-banner" class="duel-result-banner">${t("🎲 双方正在掷骰子比大小…", "🎲 Đang tung xúc xắc chọn người đi trước...")}</div>
  `;

  openModal({
    ribbon: t("🎲 掷骰定先手", "🎲 Tung Xúc Xắc Chọn Lượt"),
    icon: "",
    title: t("谁点数大，谁先开局！", "Ai điểm cao hơn sẽ đi trước!"),
    desc: "",
    customHtmlReady: true,
    buttons: [
      { text: t("🎲 投掷中…", "🎲 Đang tung..."), cls: "m-btn-gray", preventEscape: true, onClick: () => {} },
    ],
  });
  const initBtn = document.querySelector("#modal-actions button");
  if (initBtn) initBtn.disabled = true;

  sound.playDice();

  // Rapidly shuffle faces while tumbling (shortened when reduced motion is enabled)
  const rollTicks = reduced ? 1 : 8;
  for (let k = 0; k < rollTicks; k++) {
    addDuelTimer(() => {
      const d0 = document.getElementById("ft-die-0");
      const d1 = document.getElementById("ft-die-1");
      if (d0) d0.textContent = `🎲 ${(k * 2 + 1) % 6 + 1}`;
      if (d1) d1.textContent = `🎲 ${(k * 5 + 3) % 6 + 1}`;
    }, k * 75);
  }

  addDuelTimer(() => {
    const d0 = document.getElementById("ft-die-0");
    const d1 = document.getElementById("ft-die-1");
    const av0 = document.getElementById("ft-av-0");
    const av1 = document.getElementById("ft-av-1");
    const banner = document.getElementById("ft-banner");
    if (!d0 || !d1) return;

    d0.classList.remove("rolling");
    d1.classList.remove("rolling");
    d0.textContent = `🎲 ${duel.r0}`;
    d1.textContent = `🎲 ${duel.r1}`;
    if (duel.winner === 0) {
      d0.classList.add("win");
      if (av0) av0.classList.add("win");
    } else {
      d1.classList.add("win");
      if (av1) av1.classList.add("win");
    }
    if (banner) {
      banner.textContent = t(
        `👑 ${winName} 点数获胜，本局先手行动！`,
        `👑 ${winName} thắng điểm, đi trước ván này!`
      );
    }
    sound.playSweet();

    const actionsEl = document.getElementById("modal-actions");
    if (actionsEl) {
      actionsEl.innerHTML = "";
      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "m-btn m-btn-green";
      goBtn.textContent = t(`🚀 ${winName}先手，开玩！`, `🚀 ${winName} đi trước!`);
      goBtn.onclick = finishConfirm;
      actionsEl.appendChild(goBtn);
      activeModalEscapeBtn = goBtn;

      if (allowReroll) {
        const reBtn = document.createElement("button");
        reBtn.type = "button";
        reBtn.className = "m-btn m-btn-gold";
        reBtn.textContent = t("🎲 不服重掷", "🎲 Tung lại");
        reBtn.onclick = () => {
          const nextDuel = rollDistinctDuel();
          if (onReroll) onReroll(nextDuel);
          openFirstTurnDuelModal(nextDuel, { isAiSecond, allowReroll, autoCloseMs, onReroll, onDone });
        };
        actionsEl.appendChild(reBtn);
      }
      goBtn.focus();
    }

    if (autoCloseMs > 0) {
      addDuelTimer(finishConfirm, autoCloseMs);
    }
  }, reduced ? 120 : 640);
}

function announceFirstTurn(pick, { isAiSecond = false, onApplyWinner = null, onConfirm = null, showModalNow = true } = {}) {
  const safePick = pick || { mode: "lulu", winner: 0, duel: null };
  const winName = firstTurnName(safePick.winner, isAiSecond);

  if (safePick.mode === "dice" && safePick.duel) {
    if (net.mode === "online" && net.role === 0) {
      if (net.isConnected()) {
        pendingOnlineDuel = null;
        net.send({ gameType: "common", eventType: "FIRST_TURN_DUEL", duel: safePick.duel });
      } else {
        pendingOnlineDuel = safePick.duel;
      }
    }
    if (showModalNow) {
      openFirstTurnDuelModal(safePick.duel, {
        isAiSecond,
        allowReroll: net.mode === "local",
        autoCloseMs: net.mode === "online" ? 2300 : 0,
        onReroll: (nd) => {
          if (onApplyWinner) onApplyWinner(nd.winner);
        },
        onDone: (w) => {
          if (onConfirm) onConfirm(w);
        },
      });
    } else if (onConfirm) {
      onConfirm(safePick.winner);
    }
    return;
  }

  pendingOnlineDuel = null;
  const winZh = safePick.winner === 0 ? "噜噜" : isAiSecond ? "水豚 AI" : "噜妹";
  const winVi = safePick.winner === 0 ? "Lulu" : isAiSecond ? "Capy AI" : "Lumei";
  if (safePick.mode === "random") {
    showToast(t(`🔀 随机抽签：本局由【${winZh}】先手！`, `🔀 Ngẫu nhiên: ${winVi} đi trước!`));
  } else {
    showToast(t(`${safePick.winner === 0 ? "🧡" : "💖"} 本局由【${winZh}】先手！`, `${safePick.winner === 0 ? "🧡" : "💖"} ${winVi} đi trước!`));
  }
  if (onConfirm) onConfirm(safePick.winner);
}

function showToast(msg) {
  const el = document.getElementById("toast-banner");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  const ticker = document.getElementById("log-ticker");
  if (ticker) ticker.textContent = msg;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastTimer = null;
    el.classList.add("hidden");
  }, 3400);
}

function showFloatingBubble(text, isEmoji = false) {
  const host = document.getElementById("app");
  if (!host) return;
  const div = document.createElement("div");
  div.className = isEmoji ? "emote-float" : "chat-bubble-float";
  div.textContent = text;
  host.appendChild(div);
  const tid = setTimeout(() => {
    floatingBubbles.delete(div);
    div.remove();
  }, isEmoji ? 1350 : 2500);
  floatingBubbles.set(div, tid);
}

let lastFocusedBeforeModal = null;
let activeModalEscapeBtn = null;

function getModalFocusableElements() {
  const card = document.getElementById("modal-card");
  if (!card) return [];
  const sel = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(card.querySelectorAll(sel)).filter((el) => {
    const st = window.getComputedStyle(el);
    return st.display !== "none" && st.visibility !== "hidden" && !el.closest(".hidden");
  });
}

function isVictoryModal({ ribbon = "", icon = "", title = "", celebrate = false }) {
  if (celebrate) return true;
  const hay = `${ribbon} ${icon} ${title}`;
  return /(🏆|👑|夺冠|获胜|大赢家|冠军|称王|vô địch|chiến thắng|thắng ván)/i.test(hay);
}

function openModal({
  ribbon,
  icon,
  title,
  desc,
  price,
  buttons = [],
  customHtmlReady = false,
  celebrate = false,
  celebrateColor = "",
  celebrateIntensity = "normal",
}) {
  const backdrop = document.getElementById("modal-backdrop");
  const card = document.getElementById("modal-card");
  const wasHidden = backdrop && backdrop.classList.contains("hidden");
  if (wasHidden && document.activeElement instanceof HTMLElement) {
    lastFocusedBeforeModal = document.activeElement;
  }
  document.getElementById("modal-ribbon").textContent = ribbon || "";
  const iconEl = document.getElementById("modal-icon");
  iconEl.textContent = icon || "";
  iconEl.style.display = icon ? "block" : "none";
  document.getElementById("modal-title").textContent = title || "";

  const descEl = document.getElementById("modal-desc");
  descEl.innerText = desc || "";
  descEl.style.display = desc ? "block" : "none";

  const customEl = document.getElementById("modal-custom");
  if (customHtmlReady) {
    customEl.classList.remove("hidden");
  } else {
    customEl.classList.add("hidden");
    customEl.innerHTML = "";
  }

  const priceEl = document.getElementById("modal-price-tag");
  if (price) {
    priceEl.style.display = "inline-block";
    priceEl.textContent = price;
  } else {
    priceEl.style.display = "none";
  }

  const actionsEl = document.getElementById("modal-actions");
  actionsEl.innerHTML = "";
  activeModalEscapeBtn = null;
  let fallbackSingleBtn = null;
  buttons.forEach((b) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `m-btn ${b.cls || "m-btn-gold"}`;
    btn.textContent = b.text;
    btn.onclick = b.onClick;
    actionsEl.appendChild(btn);
    if (!b.preventEscape) {
      if (!activeModalEscapeBtn && (b.isCancel || b.onClick === closeModal || b.cls === "m-btn-gray")) {
        activeModalEscapeBtn = btn;
      }
      if (buttons.length === 1) fallbackSingleBtn = btn;
    }
  });
  if (!activeModalEscapeBtn && fallbackSingleBtn) {
    activeModalEscapeBtn = fallbackSingleBtn;
  }

  if (backdrop) {
    backdrop.classList.remove("hidden");
    backdrop.setAttribute("aria-hidden", "false");
  }

  if (isVictoryModal({ ribbon, icon, title, celebrate })) {
    const cOpts = typeof celebrate === "object" && celebrate !== null ? celebrate : {};
    celebrateVictory({
      title: cOpts.title ?? (title || ""),
      color: cOpts.color ?? celebrateColor,
      intensity: cOpts.intensity ?? celebrateIntensity,
    });
  }

  requestAnimationFrame(() => {
    if (!backdrop || backdrop.classList.contains("hidden")) return;
    const focusables = getModalFocusableElements();
    if (focusables.length > 0) {
      focusables[0].focus();
    } else if (card) {
      card.focus();
    }
  });
}

function closeModal() {
  clearDuelTimers();
  activeModalEscapeBtn = null;
  const backdrop = document.getElementById("modal-backdrop");
  if (backdrop) {
    backdrop.classList.add("hidden");
    backdrop.setAttribute("aria-hidden", "true");
  }
  const restoreEl = lastFocusedBeforeModal;
  lastFocusedBeforeModal = null;
  if (restoreEl && restoreEl.isConnected && typeof restoreEl.focus === "function") {
    try { restoreEl.focus(); } catch (e) {}
  }
}

// Global keyboard accessibility: Modal Escape + Tab focus trap, and Enter/Space on role="button" elements
document.addEventListener("keydown", (ev) => {
  const backdrop = document.getElementById("modal-backdrop");
  const isModalOpen = backdrop && !backdrop.classList.contains("hidden");

  if (isModalOpen) {
    if (ev.key === "Escape") {
      if (activeModalEscapeBtn && !activeModalEscapeBtn.disabled) {
        ev.preventDefault();
        activeModalEscapeBtn.click();
      }
      return;
    }
    if (ev.key === "Tab") {
      const card = document.getElementById("modal-card");
      const focusables = getModalFocusableElements();
      if (focusables.length === 0) {
        ev.preventDefault();
        if (card) card.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (ev.shiftKey) {
        if (!card?.contains(active) || active === first || active === card) {
          ev.preventDefault();
          last.focus();
        }
      } else {
        if (!card?.contains(active) || active === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    }
    return;
  }

  if (ev.key === "Escape") {
    const unoWheel = document.getElementById("uno-wheel-overlay");
    if (unoWheel && !unoWheel.classList.contains("hidden")) {
      const cancelBtn = document.getElementById("uno-wheel-cancel");
      if (cancelBtn) {
        ev.preventDefault();
        cancelBtn.click();
        return;
      }
    }
    const statsScreen = document.getElementById("stats-screen");
    if (statsScreen && !statsScreen.classList.contains("hidden")) {
      ev.preventDefault();
      closeStatsPage();
      return;
    }
  }

  if (ev.key === "Enter" || ev.key === " ") {
    const target = ev.target;
    if (
      target instanceof HTMLElement &&
      target.getAttribute("role") === "button" &&
      target.tagName !== "BUTTON" &&
      target.tagName !== "A" &&
      target.tagName !== "INPUT"
    ) {
      ev.preventDefault();
      target.click();
    }
  }
});

function recordResult(payload) {
  const res = recordGameResult(payload);
  refreshStatsUI();
  if (res && Array.isArray(res.newlyUnlocked) && res.newlyUnlocked.length > 0) {
    showAchievementToasts(res.newlyUnlocked);
  }
  return res;
}

const uiCallbacks = {
  openModal,
  closeModal,
  showToast,
  backToLobby,
  pickFirstTurn,
  announceFirstTurn,
  recordResult,
};

const monopoly = createMonopolyEngine(uiCallbacks);
const uno = createUnoEngine(uiCallbacks);
const ludo = createLudoEngine(uiCallbacks);
const memory = createMemoryEngine(uiCallbacks);
const gomoku = createGomokuEngine(uiCallbacks);
const suika = createSuikaEngine(uiCallbacks);
const reaction = createReactionEngine(uiCallbacks);
const rhythm = createRhythmEngine(uiCallbacks);

const gameEngines = { monopoly, uno, ludo, memory, gomoku, suika, reaction, rhythm };
window.__CAPY_ENGINES__ = { ...gameEngines, net, sound };

function exitAllGames(exceptKey = null) {
  Object.entries(gameEngines).forEach(([k, eng]) => {
    if (k !== exceptKey) eng.exit();
  });
}

function updateMapButtonUI() {
  const btnMap = document.getElementById("btn-map");
  if (!btnMap) return;
  if (appState.activeGame === "monopoly") {
    btnMap.style.display = "inline-flex";
    btnMap.textContent = monopoly.state.mapKey === "cn" ? tShort("🇨🇳 中国图", "🇨🇳 TQ") : tShort("🇻🇳 越南图", "🇻🇳 VN");
  } else if (appState.activeGame) {
    btnMap.style.display = "inline-flex";
    btnMap.textContent = tShort("🎮 换游戏", "🎮 Đổi");
  } else {
    btnMap.textContent = appState.selectedMap === "vn" ? tShort("🇻🇳 越南图", "🇻🇳 VN") : tShort("🇨🇳 中国图", "🇨🇳 TQ");
  }
}

function setGameShellMode(mode) {
  const appEl = document.getElementById("app");
  const lobbyEl = document.getElementById("lobby-screen");
  const unoEl = document.getElementById("uno-stage");
  const arcadeEl = document.getElementById("arcade-stage");
  const btnMap = document.getElementById("btn-map");

  appEl.classList.remove(
    "uno-active",
    "monopoly-active",
    "minigame-active",
    "ludo-active",
    "memory-active",
    "gomoku-active",
    "suika-active",
    "reaction-active",
    "rhythm-active"
  );

  if (mode === "lobby") {
    appState.activeGame = null;
    clearConnectedTimers();
    clearDuelTimers();
    clearTransientUI({ hideToast: true });
    exitAllGames(null);
    lobbyEl.classList.remove("hidden");
    playStageTransition(lobbyEl, { direction: "back" });
    unoEl.classList.add("hidden");
    if (arcadeEl) {
      arcadeEl.classList.add("hidden");
      arcadeEl.innerHTML = "";
    }
    updateRoomBadgeUI(net.status, net.statusDetail);
    sound.playBgm("lobby");
    return;
  }

  dismissUnifiedSettlement();
  lobbyEl.classList.add("hidden");
  closeStatsPage();
  exitAllGames(mode);
  appState.activeGame = mode;

  if (mode === "monopoly") {
    unoEl.classList.add("hidden");
    if (arcadeEl) { arcadeEl.classList.add("hidden"); arcadeEl.innerHTML = ""; }
    appEl.classList.add("monopoly-active");
    if (btnMap) btnMap.style.display = "inline-flex";
    const topHud = appEl.querySelector(".top-hud");
    const boardCanvas = document.getElementById("board-canvas");
    const bottomDock = appEl.querySelector(".bottom-dock");
    if (topHud) playStageTransition(topHud, { direction: "enter" });
    if (boardCanvas) playStageTransition(boardCanvas, { direction: "enter" });
    if (bottomDock) playStageTransition(bottomDock, { direction: "enter" });
  } else if (mode === "uno") {
    unoEl.classList.remove("hidden");
    playStageTransition(unoEl, { direction: "enter" });
    if (arcadeEl) { arcadeEl.classList.add("hidden"); arcadeEl.innerHTML = ""; }
    appEl.classList.add("uno-active");
    updateMapButtonUI();
  } else {
    unoEl.classList.add("hidden");
    if (arcadeEl) {
      arcadeEl.classList.remove("hidden");
      playStageTransition(arcadeEl, { direction: "enter" });
    }
    appEl.classList.add("minigame-active", `${mode}-active`);
    updateMapButtonUI();
  }
}

function backToLobby() {
  if (appState.activeGame) {
    openModal({
      ribbon: t("🏠 返回游乐园大厅", "🏠 Quay về sảnh"),
      icon: "🏠",
      title: t("确定返回八合一大厅吗？", "Quay về màn hình chính?"),
      desc: t("返回大厅后可以随时切换 8 款水豚小游戏或重新联机。", "Bạn có thể đổi sang 8 trò chơi Capybara khác tại sảnh."),
      buttons: [
        { text: t("确认返回", "Về sảnh"), cls: "m-btn-gold", onClick: () => { closeModal(); setGameShellMode("lobby"); } },
        { text: t("继续当前对局", "Chơi tiếp"), cls: "m-btn-gray", onClick: closeModal },
      ],
    });
  } else {
    setGameShellMode("lobby");
  }
}

function selectLobbyGame(type) {
  appState.selectedGame = ALL_LOBBY_GAMES.includes(type) ? type : "monopoly";
  ALL_LOBBY_GAMES.forEach((g) => {
    const isSel = g === appState.selectedGame;
    const btn = document.getElementById(`opt-game-${g}`);
    if (btn) {
      btn.classList.toggle("active", isSel);
      btn.setAttribute("aria-pressed", String(isSel));
    }
    const cfg = document.getElementById(`${g}-lobby-config`);
    if (cfg) cfg.style.display = isSel ? "flex" : "none";
  });
  const ftCfg = document.getElementById("first-turn-config");
  if (ftCfg) ftCfg.style.display = SIMULTANEOUS_GAMES.includes(appState.selectedGame) ? "none" : "flex";
}

function selectFirstTurnMode(mode) {
  appState.firstTurnMode = FIRST_TURN_MODES.includes(mode) ? mode : "dice";
  appStorage.writeString(FIRST_TURN_STORAGE_KEY, appState.firstTurnMode);
  FIRST_TURN_MODES.forEach((m) => {
    const isSel = m === appState.firstTurnMode;
    const el = document.getElementById(`opt-first-${m}`);
    if (el) {
      el.classList.toggle("selected", isSel);
      el.setAttribute("aria-pressed", String(isSel));
    }
  });
}

function selectLobbyMap(key) {
  appState.selectedMap = key === "vn" ? "vn" : "cn";
  const cn = document.getElementById("opt-map-cn");
  const vn = document.getElementById("opt-map-vn");
  if (cn) {
    cn.classList.toggle("selected", appState.selectedMap === "cn");
    cn.setAttribute("aria-pressed", String(appState.selectedMap === "cn"));
  }
  if (vn) {
    vn.classList.toggle("selected", appState.selectedMap === "vn");
    vn.setAttribute("aria-pressed", String(appState.selectedMap === "vn"));
  }
}

function selectLobbyWinMode(mode) {
  appState.selectedWinMode = mode;
  ["bankrupt", "rounds25", "target40k"].forEach((k) => {
    const isSel = k === mode;
    const el = document.getElementById(`opt-win-${k}`);
    if (el) {
      el.classList.toggle("selected", isSel);
      el.setAttribute("aria-pressed", String(isSel));
    }
  });
}

function selectUnoCount(cnt) {
  appState.selectedUnoCount = Math.max(2, Math.min(4, Number(cnt) || 2));
  [2, 3, 4].forEach((n) => {
    const isSel = n === appState.selectedUnoCount;
    const el = document.getElementById(`opt-uno-p${n}`);
    if (el) {
      el.classList.toggle("selected", isSel);
      el.setAttribute("aria-pressed", String(isSel));
    }
  });
}

function selectLudoCount(cnt) {
  appState.selectedLudoCount = Number(cnt) === 4 ? 4 : 2;
  [2, 4].forEach((n) => {
    const isSel = n === appState.selectedLudoCount;
    const el = document.getElementById(`opt-ludo-p${n}`);
    if (el) {
      el.classList.toggle("selected", isSel);
      el.setAttribute("aria-pressed", String(isSel));
    }
  });
}

function selectMemoryGrid(grid) {
  appState.selectedMemoryGrid = grid === "4x6" ? "4x6" : "4x4";
  const g4 = document.getElementById("opt-mem-4x4");
  const g6 = document.getElementById("opt-mem-4x6");
  if (g4) {
    g4.classList.toggle("selected", appState.selectedMemoryGrid === "4x4");
    g4.setAttribute("aria-pressed", String(appState.selectedMemoryGrid === "4x4"));
  }
  if (g6) {
    g6.classList.toggle("selected", appState.selectedMemoryGrid === "4x6");
    g6.setAttribute("aria-pressed", String(appState.selectedMemoryGrid === "4x6"));
  }
}

function selectMemoryAi(useAi) {
  appState.selectedMemoryAi = !!useAi;
  const pvp = document.getElementById("opt-mem-pvp");
  const ai = document.getElementById("opt-mem-ai");
  if (pvp) {
    pvp.classList.toggle("selected", !appState.selectedMemoryAi);
    pvp.setAttribute("aria-pressed", String(!appState.selectedMemoryAi));
  }
  if (ai) {
    ai.classList.toggle("selected", appState.selectedMemoryAi);
    ai.setAttribute("aria-pressed", String(appState.selectedMemoryAi));
  }
}

function selectGomokuAi(useAi) {
  appState.selectedGomokuAi = !!useAi;
  const pvp = document.getElementById("opt-gomoku-pvp");
  const ai = document.getElementById("opt-gomoku-ai");
  if (pvp) {
    pvp.classList.toggle("selected", !appState.selectedGomokuAi);
    pvp.setAttribute("aria-pressed", String(!appState.selectedGomokuAi));
  }
  if (ai) {
    ai.classList.toggle("selected", appState.selectedGomokuAi);
    ai.setAttribute("aria-pressed", String(appState.selectedGomokuAi));
  }
}

function selectSuikaMode(mode) {
  appState.selectedSuikaMode = mode === "endless" ? "endless" : "race";
  const r = document.getElementById("opt-suika-race");
  const e = document.getElementById("opt-suika-endless");
  if (r) {
    r.classList.toggle("selected", appState.selectedSuikaMode === "race");
    r.setAttribute("aria-pressed", String(appState.selectedSuikaMode === "race"));
  }
  if (e) {
    e.classList.toggle("selected", appState.selectedSuikaMode === "endless");
    e.setAttribute("aria-pressed", String(appState.selectedSuikaMode === "endless"));
  }
}

function selectReactionTarget(wins) {
  appState.selectedReactionTarget = Number(wins) === 4 ? 4 : 3;
  const b5 = document.getElementById("opt-rx-bo5");
  const b7 = document.getElementById("opt-rx-bo7");
  if (b5) {
    b5.classList.toggle("selected", appState.selectedReactionTarget === 3);
    b5.setAttribute("aria-pressed", String(appState.selectedReactionTarget === 3));
  }
  if (b7) {
    b7.classList.toggle("selected", appState.selectedReactionTarget === 4);
    b7.setAttribute("aria-pressed", String(appState.selectedReactionTarget === 4));
  }
}

function selectReactionAi(useAi) {
  appState.selectedReactionAi = !!useAi;
  const pvp = document.getElementById("opt-rx-pvp");
  const ai = document.getElementById("opt-rx-ai");
  if (pvp) {
    pvp.classList.toggle("selected", !appState.selectedReactionAi);
    pvp.setAttribute("aria-pressed", String(!appState.selectedReactionAi));
  }
  if (ai) {
    ai.classList.toggle("selected", appState.selectedReactionAi);
    ai.setAttribute("aria-pressed", String(appState.selectedReactionAi));
  }
}

function selectRhythmTrack(track) {
  appState.selectedRhythmTrack = track === "party" ? "party" : "chill";
  const ch = document.getElementById("opt-rhy-chill");
  const pt = document.getElementById("opt-rhy-party");
  if (ch) {
    ch.classList.toggle("selected", appState.selectedRhythmTrack === "chill");
    ch.setAttribute("aria-pressed", String(appState.selectedRhythmTrack === "chill"));
  }
  if (pt) {
    pt.classList.toggle("selected", appState.selectedRhythmTrack === "party");
    pt.setAttribute("aria-pressed", String(appState.selectedRhythmTrack === "party"));
  }
}

function selectRhythmAi(useAi) {
  appState.selectedRhythmAi = !!useAi;
  const pvp = document.getElementById("opt-rhy-pvp");
  const ai = document.getElementById("opt-rhy-ai");
  if (pvp) {
    pvp.classList.toggle("selected", !appState.selectedRhythmAi);
    pvp.setAttribute("aria-pressed", String(!appState.selectedRhythmAi));
  }
  if (ai) {
    ai.classList.toggle("selected", appState.selectedRhythmAi);
    ai.setAttribute("aria-pressed", String(appState.selectedRhythmAi));
  }
}

function updateRoomBadgeUI(status, detail) {
  const dot = document.getElementById("net-status-dot");
  const badge = document.getElementById("ui-room-badge");
  const lobbyStatus = document.getElementById("room-status-box");
  const ticker = document.getElementById("log-ticker");
  const liveModalBox = document.getElementById("invite-live-status");

  if (dot) dot.className = `net-dot dot-${status || "offline"}`;
  if (lobbyStatus) {
    if (detail) {
      lobbyStatus.textContent = detail;
    } else if (inviteUrlRoomCode && net.mode === "local") {
      lobbyStatus.textContent = t(
        `检测到邀请房号 ${inviteUrlRoomCode}，点击「加入噜妹 P2」立刻连线！`,
        `Phát hiện mã phòng ${inviteUrlRoomCode}, bấm vào phòng P2 ngay!`
      );
    }
  }
  if (ticker && detail && net.mode === "online" && status !== "connected") {
    ticker.textContent = detail;
  }
  if (liveModalBox) {
    liveModalBox.innerHTML = buildInviteStatusHtml();
  }

  if (!badge) return;
  if (net.mode === "local") {
    const labels = {
      monopoly: tShort("同屏 • 大富翁", "Cờ Tỷ Phú"),
      uno: tShort(`UNO • ${appState.selectedUnoCount}人`, `UNO • ${appState.selectedUnoCount}P`),
      ludo: tShort("飞行棋", "Cá Ngựa"),
      memory: tShort("美食翻翻乐", "Ẩm Thực"),
      gomoku: tShort("五子棋", "Cờ Caro"),
      suika: tShort("合成大水豚", "Ghép Capy"),
      reaction: tShort("闪电反应", "Phản Xạ"),
      rhythm: tShort("橘子节拍", "Đập Nhịp"),
    };
    badge.textContent = labels[appState.activeGame] || tShort("同屏 • 大厅", "Sảnh");
  } else {
    const roleTag = net.role === 0 ? "P1" : "P2";
    badge.textContent = `${tShort("房", "Phòng")}:${net.roomCode} ${roleTag}`;
  }
}

function buildInviteStatusHtml() {
  const diag = net.getDiagnostics();
  const statusMap = {
    connected: t("🟢 双方已连线畅玩中", "🟢 Đã kết nối!"),
    waiting: t("🟡 等待噜妹输入房号加入…", "🟡 Đang chờ Lumei vào phòng..."),
    connecting: t("🔵 正在连接房主…", "🔵 Đang kết nối chủ phòng..."),
    reconnecting: t("🟠 网络波动，自动重连中…", "🟠 Đang kết nối lại..."),
    error: t("🔴 云端连接异常，请点下方重连", "🔴 Lỗi kết nối máy chủ"),
  };
  const rttBadge = typeof diag.rttMs === "number" ? ` · ${diag.rttMs}ms` : "";
  const relayChips = diag.relays
    .map((r) => {
      const cls = r.state === "ready" ? "relay-ok" : r.state === "failed" ? "relay-fail" : "relay-wait";
      const icon = r.state === "ready" ? "●" : r.state === "failed" ? "✕" : "◌";
      return `<span class="relay-chip ${cls}">${icon} ${r.name}</span>`;
    })
    .join("");
  return `
    <div style="font-size:12px;font-weight:900;color:#6d3b1e;margin-top:4px;">${statusMap[diag.status] || ""}${rttBadge}</div>
    ${diag.detail ? `<div style="font-size:10.5px;font-weight:700;color:#8d5a34;margin-top:3px;line-height:1.35;">${diag.detail}</div>` : ""}
    <div class="relay-chip-row">${relayChips}</div>
  `;
}

function enterSelectedGame({ asGuest = false, showFirstTurnModal = true } = {}) {
  const g = appState.selectedGame;
  const isSimultaneous = SIMULTANEOUS_GAMES.includes(g);
  setGameShellMode(g);
  const pick = !asGuest && !isSimultaneous ? pickFirstTurn() : { mode: "lulu", winner: 0, duel: null };
  const deferAi = pick.mode === "dice" && showFirstTurnModal;
  let isAiSecond = false;

  if (g === "uno") {
    if (asGuest) uno.enterAsGuest();
    else uno.enter(appState.selectedUnoCount, pick.winner);
  } else if (g === "ludo") {
    if (asGuest) ludo.enterAsGuest();
    else ludo.enter({ playerCount: appState.selectedLudoCount, firstPlayer: pick.winner });
  } else if (g === "memory") {
    isAiSecond = !asGuest && net.mode === "local" && appState.selectedMemoryAi;
    if (asGuest) memory.enterAsGuest();
    else memory.enter({ gridMode: appState.selectedMemoryGrid, vsAi: appState.selectedMemoryAi, firstPlayer: pick.winner, deferAiStart: deferAi });
  } else if (g === "gomoku") {
    isAiSecond = !asGuest && net.mode === "local" && appState.selectedGomokuAi;
    if (asGuest) gomoku.enterAsGuest();
    else gomoku.enter({ vsAi: appState.selectedGomokuAi, firstPlayer: pick.winner, deferAiStart: deferAi });
  } else if (g === "suika") {
    if (asGuest) suika.enterAsGuest();
    else suika.enter({ mode: appState.selectedSuikaMode });
  } else if (g === "reaction") {
    if (asGuest) reaction.enterAsGuest();
    else reaction.enter({ targetWins: appState.selectedReactionTarget, vsAi: appState.selectedReactionAi });
  } else if (g === "rhythm") {
    if (asGuest) rhythm.enterAsGuest();
    else rhythm.enter({ track: appState.selectedRhythmTrack, vsAi: appState.selectedRhythmAi });
  } else {
    monopoly.enter({ mapKey: appState.selectedMap, winMode: appState.selectedWinMode, firstPlayer: pick.winner });
  }

  if (!asGuest && !isSimultaneous) {
    const eng = gameEngines[g];
    announceFirstTurn(pick, {
      isAiSecond,
      showModalNow: showFirstTurnModal,
      onApplyWinner: (w) => {
        if (eng && eng.setFirstTurn) eng.setFirstTurn(w, false);
      },
      onConfirm: (w) => {
        if (eng && eng.setFirstTurn && isAiSecond) eng.setFirstTurn(w, true);
      },
    });
  }
  return pick;
}

function startLocalGame() {
  sound.unlock();
  clearConnectedTimers();
  clearTransientUI({ hideToast: true });
  net.setLocalMode();
  pendingOnlineDuel = null;
  const pick = enterSelectedGame({ asGuest: false, showFirstTurnModal: true });
  if (appState.selectedGame === "monopoly" && pick.mode !== "dice") {
    const starterZh = pick.winner === 0 ? "噜噜" : "噜妹";
    const starterVi = pick.winner === 0 ? "Lulu" : "Lumei";
    showToast(t(`${starterZh} 先手！开局送 1 张道具卡，双指可自由缩放～`, `${starterVi} đi trước! Tặng 1 thẻ đạo cụ, kéo 2 ngón phóng to!`));
  }
  updateRoomBadgeUI("offline", "");
}

function createOnlineRoom() {
  sound.unlock();
  clearConnectedTimers();
  clearTransientUI({ hideToast: true });
  const code = net.createRoom();
  enterSelectedGame({ asGuest: false, showFirstTurnModal: false });
  updateRoomBadgeUI(net.status, net.statusDetail);
  openInviteModal(code);
}

function joinOnlineRoom(overrideCode = null) {
  sound.unlock();
  const input = document.getElementById("input-room-code");
  const code = (overrideCode || (input ? input.value : "")).trim();
  if (!code) {
    const box = document.getElementById("room-status-box");
    if (box) box.textContent = t("请先输入 4 位房间号！", "Hãy nhập mã phòng 4 số!");
    return;
  }
  clearConnectedTimers();
  clearTransientUI({ hideToast: true });
  const ok = net.joinRoom(code);
  if (!ok) return;
  enterSelectedGame({ asGuest: true });
  updateRoomBadgeUI(net.status, net.statusDetail);
  showToast(t(`正在连接房间 ${net.roomCode}…`, `Đang nối phòng ${net.roomCode}...`));
}

function openInviteModal(code = net.roomCode) {
  if (net.mode !== "online" || !code) return;
  const url = net.getInviteUrl(appState.activeGame || appState.selectedGame);

  const firstHintMap = {
    dice: t("🎲 先手：掷骰比大小（连线后双方同步揭晓）", "🎲 Lượt đầu: Tung xúc xắc đồng bộ khi kết nối"),
    random: t("🔀 先手：已随机抽定", "🔀 Lượt đầu: Đã chọn ngẫu nhiên"),
    lulu: t("🧡 先手：噜噜先", "🧡 Lượt đầu: Lulu đi trước"),
    lumei: t("💖 先手：噜妹先", "💖 Lượt đầu: Lumei đi trước"),
  };
  const firstHint = !SIMULTANEOUS_GAMES.includes(appState.activeGame)
    ? `<div style="font-size:10.5px;font-weight:800;color:#9c4a1a;margin-top:5px;">${firstHintMap[appState.firstTurnMode] || ""}</div>`
    : "";

  document.getElementById("modal-custom").innerHTML = `
    <div class="invite-code-box">
      <div class="invite-code-num">${code}</div>
      <div id="invite-live-status">${buildInviteStatusHtml()}</div>
      ${firstHint}
    </div>
  `;

  const buttons = [
    {
      text: t("📋 复制房号", "📋 Copy mã phòng"),
      cls: "m-btn-green",
      onClick: () => {
        const activeKey = appState.activeGame || appState.selectedGame || "monopoly";
        const gn = GAME_NAMES[activeKey] || GAME_NAMES.monopoly;
        const copyText =
          url && url.startsWith("http")
            ? t(`${gn.zh}房号：${code}  直达链接：${url}`, `Mã phòng ${gn.vi}: ${code}  Link: ${url}`)
            : code;
        navigator.clipboard?.writeText(copyText).then(
          () => showToast(t("已复制！直接发微信/Zalo给对方即可加入", "Đã copy! Gửi cho người ấy nhé!")),
          () => showToast(t(`房号：${code}`, `Mã phòng: ${code}`))
        );
      },
    },
    {
      text: t("🔄 刷新重连", "🔄 Kết nối lại"),
      cls: "m-btn-gold",
      onClick: () => {
        net.manualReconnect();
        showToast(t("正在重新连接三路云端中继…", "Đang kết nối lại máy chủ..."));
      },
    },
    { text: t("关闭", "Đóng"), cls: "m-btn-gray", onClick: closeModal },
  ];

  openModal({
    ribbon: t("📡 异地联机房间信息", "📡 Thông tin phòng Online"),
    icon: "🏠",
    title: t(`房间号：${code}`, `Mã phòng: ${code}`),
    desc: t("把 4 位房间号发给对方，点「加入噜妹 P2」即可跨安卓/苹果/5G 秒连！切去微信发完房号记得切回此页哦～", "Gửi mã 4 số cho đối phương để cùng chơi Android + iOS!"),
    customHtmlReady: true,
    buttons,
  });
}

function refreshActiveGameUI() {
  if (monopoly.state.active) monopoly.refreshHUD();
  else if (uno.state.active) uno.render();
  else if (ludo.state.active) ludo.render();
  else if (memory.state.active) memory.render();
  else if (gomoku.state.active) gomoku.render();
  else if (suika.state.active) suika.render();
  else if (reaction.state.active) reaction.render();
  else if (rhythm.state.active) rhythm.render();
}

function openSkinModal(focusPlayerId = null) {
  const customEl = document.getElementById("modal-custom");
  customEl.innerHTML = "";
  const content = buildSkinModalContent({
    focusPlayerId,
    mode: net.mode,
    myRole: net.role,
    onPickSkin: (pid, skinId) => {
      const meta = setSkin(pid, skinId, {
        onSync: (pId, sId, m) => {
          net.send({ gameType: "common", eventType: "SKIN_CHANGE", playerId: pId, skinId: sId, toast: t(`👗 换装为【${m.zh}】`, `👗 Đổi skin ${m.vi}`) });
        },
      });
      sound.playSweet();
      refreshActiveGameUI();
      refreshStatsUI();
      openSkinModal(pid);
      showToast(t(`👗 已切换为【${meta.zh}】！`, `👗 Đã đổi sang ${meta.vi}!`));
    },
    onPickCoupleSet: (setKey) => {
      const map = { classic: ["classic", "classic"], bag: ["bag", "bag"], zoo: ["fox", "bunny"] };
      const [s0, s1] = map[setKey] || ["classic", "classic"];
      if (net.mode === "online" && net.role === 0) setSkin(0, s0, { onSync: (pId, sId) => net.send({ gameType: "common", eventType: "SKIN_CHANGE", playerId: pId, skinId: sId }) });
      else if (net.mode === "online" && net.role === 1) setSkin(1, s1, { onSync: (pId, sId) => net.send({ gameType: "common", eventType: "SKIN_CHANGE", playerId: pId, skinId: sId }) });
      else { setSkin(0, s0); setSkin(1, s1); }
      sound.playSweet();
      refreshActiveGameUI();
      refreshStatsUI();
      openSkinModal(focusPlayerId);
    },
  });
  customEl.appendChild(content);
  openModal({
    ribbon: t("👗 水豚手办换装衣橱", "👗 Tủ Đồ Capybara"),
    icon: "✨",
    title: t("随心搭配情侣手办皮肤", "Chọn trang phục nhân vật"),
    desc: "",
    customHtmlReady: true,
    buttons: [{ text: t("完成换装", "Xong"), cls: "m-btn-green", onClick: closeModal }],
  });
}

function openQuickChatModal() {
  const customEl = document.getElementById("modal-custom");
  customEl.innerHTML = "";

  const emRow = document.createElement("div");
  emRow.className = "quick-emote-row";
  QUICK_EMOTES.forEach((em) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "quick-em-btn";
    b.textContent = em;
    b.setAttribute("aria-label", t(`发送表情 ${em}`, `Gửi biểu cảm ${em}`));
    b.onclick = () => {
      closeModal();
      sendEmote(em);
    };
    emRow.appendChild(b);
  });
  customEl.appendChild(emRow);

  const langMode = getLangMode();
  const chatList = document.createElement("div");
  chatList.className = "quick-chat-grid";
  QUICK_CHATS.forEach((item) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "quick-chat-btn";
    if (langMode === "zh") {
      b.innerHTML = `<span>${item.icon} ${item.zh}</span>`;
    } else if (langMode === "vi") {
      b.innerHTML = `<span>${item.icon} ${item.vi}</span>`;
    } else {
      b.innerHTML = `<span>${item.icon} ${item.zh}</span><small>${item.vi}</small>`;
    }
    b.onclick = () => {
      closeModal();
      const text = `${item.icon} ${item.zh} • ${item.vi}`;
      showFloatingBubble(text, false);
      sound.playTone(760, "sine", 0.12, 0, 0.1);
      net.send({ gameType: "common", eventType: "QUICK_CHAT", text });
    };
    chatList.appendChild(b);
  });
  customEl.appendChild(chatList);

  openModal({
    ribbon: t("💬 双语快捷战况喊话", "💬 Tin Nhắn Nhanh Song Ngữ"),
    icon: "",
    title: t("点击发送中越双语气泡", "Chạm để gửi tin nhắn song ngữ"),
    desc: "",
    customHtmlReady: true,
    buttons: [{ text: t("关闭", "Đóng"), cls: "m-btn-gray", onClick: closeModal }],
  });
}

function sendEmote(emoji) {
  showFloatingBubble(emoji, true);
  sound.playTone(820, "sine", 0.12, 0, 0.1);
  net.send({ gameType: "common", eventType: "EMOTE", emoji });
}

function updateAudioButtonUI() {
  const btn = document.getElementById("btn-audio");
  if (!btn) return;
  const muted = sound.bgmMuted || sound.bgmVolume <= 0;
  btn.textContent = muted ? tShort("🔇 静音", "🔇 Tắt") : tShort("🎵 音乐", "🎵 Nhạc");
}

function openAudioModal() {
  sound.unlock();
  const customEl = document.getElementById("modal-custom");
  const bgmPct = Math.round(sound.bgmVolume * 100);
  const sfxPct = Math.round(sound.sfxVolume * 100);

  customEl.innerHTML = `
    <div class="audio-panel">
      <div class="audio-control-box">
        <div class="audio-control-head">
          <span class="audio-control-label">🎵 ${t("背景音乐音量", "Âm lượng nhạc nền")}</span>
          <span id="bgm-vol-val" class="audio-val-badge">${sound.bgmMuted ? tShort("静音", "Tắt") : `${bgmPct}%`}</span>
        </div>
        <div class="audio-slider-row">
          <button id="toggle-bgm-btn" type="button" class="audio-mute-btn ${sound.bgmMuted ? "off" : "on"}" aria-pressed="${!sound.bgmMuted}" aria-label="${t("开关背景音乐", "Bật tắt nhạc nền")}">
            ${sound.bgmMuted ? tShort("🔇 已关", "🔇 Tắt") : tShort("🔊 已开", "🔊 Bật")}
          </button>
          <input id="bgm-vol-slider" class="audio-range" type="range" min="0" max="100" step="1" value="${bgmPct}" aria-label="${t("背景音乐音量", "Âm lượng nhạc nền")}" ${sound.bgmMuted ? "disabled" : ""} />
        </div>
      </div>

      <div class="audio-control-box">
        <div class="audio-control-head">
          <span class="audio-control-label">🔊 ${t("真实音效音量", "Âm lượng hiệu ứng")}</span>
          <span id="sfx-vol-val" class="audio-val-badge">${sound.sfxMuted ? tShort("静音", "Tắt") : `${sfxPct}%`}</span>
        </div>
        <div class="audio-slider-row">
          <button id="toggle-sfx-btn" type="button" class="audio-mute-btn ${sound.sfxMuted ? "off" : "on"}" aria-pressed="${!sound.sfxMuted}" aria-label="${t("开关游戏音效", "Bật tắt hiệu ứng âm thanh")}">
            ${sound.sfxMuted ? tShort("🔕 已关", "🔕 Tắt") : tShort("🔔 已开", "🔔 Bật")}
          </button>
          <input id="sfx-vol-slider" class="audio-range" type="range" min="0" max="100" step="1" value="${sfxPct}" aria-label="${t("真实音效音量", "Âm lượng hiệu ứng")}" ${sound.sfxMuted ? "disabled" : ""} />
        </div>
      </div>

      <div class="audio-test-row">
        <button id="btn-test-sfx" type="button" class="m-btn m-btn-teal" data-silent-click>
          ✨ ${t("试听音效", "Thử âm thanh")}
        </button>
      </div>
    </div>
  `;

  openModal({
    ribbon: t("🎵 音效与 BGM 控制", "🎵 Cài Đặt Âm Thanh"),
    icon: "🎧",
    title: t("游乐园专属原声与音量调节", "Chỉnh nhạc nền & hiệu ứng âm thanh"),
    desc: t("支持独立滑动调节 BGM 与真实音效音量，并自动记忆偏好。", "Tự do kéo thanh chỉnh âm lượng nhạc nền và hiệu ứng riêng biệt."),
    customHtmlReady: true,
    buttons: [{ text: t("完成", "Xong"), cls: "m-btn-pink", onClick: closeModal }],
  });

  const bgmBtn = document.getElementById("toggle-bgm-btn");
  const bgmSlider = document.getElementById("bgm-vol-slider");
  const bgmVal = document.getElementById("bgm-vol-val");
  const sfxBtn = document.getElementById("toggle-sfx-btn");
  const sfxSlider = document.getElementById("sfx-vol-slider");
  const sfxVal = document.getElementById("sfx-vol-val");
  const testBtn = document.getElementById("btn-test-sfx");

  const syncAudioControlsUI = () => {
    const bp = Math.round(sound.bgmVolume * 100);
    const sp = Math.round(sound.sfxVolume * 100);
    if (bgmBtn) {
      bgmBtn.className = `audio-mute-btn ${sound.bgmMuted ? "off" : "on"}`;
      bgmBtn.textContent = sound.bgmMuted ? tShort("🔇 已关", "🔇 Tắt") : tShort("🔊 已开", "🔊 Bật");
    }
    if (bgmSlider) {
      bgmSlider.value = String(bp);
      bgmSlider.disabled = sound.bgmMuted;
    }
    if (bgmVal) bgmVal.textContent = sound.bgmMuted ? tShort("静音", "Tắt") : `${bp}%`;

    if (sfxBtn) {
      sfxBtn.className = `audio-mute-btn ${sound.sfxMuted ? "off" : "on"}`;
      sfxBtn.textContent = sound.sfxMuted ? tShort("🔕 已关", "🔕 Tắt") : tShort("🔔 已开", "🔔 Bật");
    }
    if (sfxSlider) {
      sfxSlider.value = String(sp);
      sfxSlider.disabled = sound.sfxMuted;
    }
    if (sfxVal) sfxVal.textContent = sound.sfxMuted ? tShort("静音", "Tắt") : `${sp}%`;
    updateAudioButtonUI();
  };

  if (bgmBtn) {
    bgmBtn.onclick = () => {
      sound.toggleBgm();
      syncAudioControlsUI();
    };
  }
  if (bgmSlider) {
    bgmSlider.oninput = (ev) => {
      sound.unlock();
      sound.setBgmVolume(Number(ev.target.value) / 100);
      syncAudioControlsUI();
    };
  }
  if (sfxBtn) {
    sfxBtn.onclick = () => {
      sound.toggleSfx();
      syncAudioControlsUI();
    };
  }
  if (sfxSlider) {
    sfxSlider.oninput = (ev) => {
      sound.unlock();
      sound.setSfxVolume(Number(ev.target.value) / 100);
      syncAudioControlsUI();
    };
    sfxSlider.onchange = () => {
      if (!sound.sfxMuted && sound.sfxVolume > 0) sound.playScore();
    };
  }
  if (testBtn) {
    testBtn.onclick = () => {
      sound.unlock();
      if (sound.sfxMuted || sound.sfxVolume <= 0) {
        showToast(t("🔕 当前音效已静音，请先开启音效再试听～", "🔕 Hiệu ứng đang tắt, hãy bật lên để nghe thử!"));
        return;
      }
      sound.playAchievement();
      showToast(t("✨ 音效试听正常！", "✨ Âm thanh hoạt động tốt!"));
    };
  }
}

// ============== Network Event Wiring ==============
net.on("status", (status, detail) => {
  updateRoomBadgeUI(status, detail);
});

net.on("connected", (role) => {
  clearConnectedTimers();
  const sessionRoom = net.roomCode;
  showToast(t("🟢 对方已连线成功！开始对战吧～", "🟢 Đã kết nối thành công!"));
  if (document.getElementById("invite-live-status")) {
    addConnectedTimer(() => {
      if (net.mode === "online" && net.roomCode === sessionRoom && document.getElementById("invite-live-status")) {
        closeModal();
      }
    }, pendingOnlineDuel ? 220 : 650);
  }
  if (role === 0) {
    const activeGameKey = appState.activeGame;
    const activeEng = activeGameKey ? gameEngines[activeGameKey] : null;
    if (activeEng && activeEng.syncFull) {
      addConnectedTimer(() => {
        if (net.mode === "online" && net.roomCode === sessionRoom && appState.activeGame === activeGameKey && activeEng.state.active) {
          activeEng.syncFull();
        }
      }, 180);
    }
    if (pendingOnlineDuel && activeGameKey && !SIMULTANEOUS_GAMES.includes(activeGameKey)) {
      const duelToRun = pendingOnlineDuel;
      pendingOnlineDuel = null;
      addConnectedTimer(() => {
        if (net.mode !== "online" || net.roomCode !== sessionRoom || appState.activeGame !== activeGameKey) return;
        net.send({ gameType: "common", eventType: "FIRST_TURN_DUEL", duel: duelToRun });
        openFirstTurnDuelModal(duelToRun, { allowReroll: false, autoCloseMs: 2400 });
      }, 360);
    }
  } else if (role === 1) {
    net.send({ gameType: "common", eventType: "SKIN_CHANGE", playerId: 1, skinId: activeSkins[1] });
  }
});

net.on("disconnected", () => {
  clearConnectedTimers();
  showToast(t("🟡 对方暂时断线，等待自动重连…", "🟡 Mất kết nối tạm thời, đang nối lại..."));
});

net.on("message", (data) => {
  if (!data) return;
  if (data.gameType === "common") {
    if (data.eventType === "SKIN_CHANGE" && typeof data.playerId === "number") {
      setSkin(data.playerId, data.skinId, { save: false });
      refreshActiveGameUI();
      if (data.toast) showToast(data.toast);
    } else if (data.eventType === "EMOTE" && data.emoji) {
      showFloatingBubble(data.emoji, true);
      sound.playTone(784, "sine", 0.12, 0, 0.09);
    } else if (data.eventType === "QUICK_CHAT" && data.text) {
      showFloatingBubble(data.text, false);
      sound.playTone(720, "sine", 0.12, 0, 0.09);
    } else if (data.eventType === "FIRST_TURN_DUEL" && data.duel) {
      if (data.duel.id && data.duel.id === lastPlayedDuelId) return;
      openFirstTurnDuelModal(data.duel, { allowReroll: false, autoCloseMs: 2400 });
    }
    return;
  }

  const targetKey = data.gameType;
  const eng = gameEngines[targetKey];
  if (!eng) return;

  if (!eng.state.active && net.role === 1) {
    setGameShellMode(targetKey);
    if (targetKey === "monopoly") {
      monopoly.enter({ mapKey: data.mapKey || "cn", winMode: data.winMode || "bankrupt" });
    } else {
      eng.enterAsGuest();
    }
    updateRoomBadgeUI(net.status, net.statusDetail);
  }
  eng.handleRemoteMessage(data);
});

function syncLangUI() {
  const label = getLangLabel();
  const btnLang = document.getElementById("btn-lang");
  const btnLobbyLang = document.getElementById("btn-lobby-lang");
  if (btnLang) btnLang.textContent = label;
  if (btnLobbyLang) btnLobbyLang.textContent = label;
  applyDomTranslations(document);
  refreshSkinDOM();
  updateAudioButtonUI();
  updateMapButtonUI();
  updateRoomBadgeUI(net.status, net.statusDetail);
  refreshActiveGameUI();
  refreshStatsUI();
  refreshPwaBannerLang();
}

function openStatsPageWithTransition() {
  openStatsPage();
  const statsScreen = document.getElementById("stats-screen");
  if (statsScreen) playStageTransition(statsScreen, { direction: "enter" });
}

// ============== Expose clean window bindings for HTML buttons ==============
window.app = {
  selectLobbyGame,
  selectFirstTurnMode,
  selectLobbyMap,
  selectLobbyWinMode,
  selectUnoCount,
  selectLudoCount,
  selectMemoryGrid,
  selectMemoryAi,
  selectGomokuAi,
  selectSuikaMode,
  selectReactionTarget,
  selectReactionAi,
  selectRhythmTrack,
  selectRhythmAi,
  startLocalGame,
  createOnlineRoom,
  joinOnlineRoom,
  backToLobby,
  openInviteModal,
  openSkinModal,
  openAudioModal,
  openQuickChatModal,
  openStatsPage: openStatsPageWithTransition,
  closeStatsPage,
  recordResult,
  getStatsSummary,
  showAchievementToasts,
  promptPwaInstall,
  previewUpdateBanner,
  warmOfflineCache,
  sendEmote,
  setLangMode: (idxOrMode) => {
    setLangMode(idxOrMode);
    syncLangUI();
  },
  cycleLang: () => {
    cycleLangMode();
    syncLangUI();
  },
  toggleMapOrBackMonopoly: () => {
    if (appState.activeGame && appState.activeGame !== "monopoly") {
      backToLobby();
      return;
    }
    monopoly.switchMapWithConfirm();
  },
  rollDice: () => monopoly.handleRollDice(),
  openBag: () => monopoly.openItemBagModal(),
  openAssets: () => monopoly.openAssetsModal(),
  openWeather: () => monopoly.openWeatherModal(),
  openRules: () => monopoly.openRulesModal(),
  cancelRoadblock: () => monopoly.cancelRoadblockPlacement(),
  toggleCam: () => monopoly.toggleCameraView(),
  unoDraw: () => uno.drawCardAction(),
  unoPass: () => uno.passAfterDrawAction(),
  unoCall: () => uno.callUnoAction(),
  unoCatch: () => uno.catchPenaltyAction(),
  unoPrivacy: () => uno.togglePrivacy(),
};

// ============== PWA Service Worker, Update Prompt & Install Support ==============
initPwa({ openModal, closeModal, showToast });

// ============== Bootstrap ==============
attachButtonFeedback();
selectLobbyGame(appState.selectedGame);
selectLobbyMap(appState.selectedMap);
selectLobbyWinMode(appState.selectedWinMode);
selectUnoCount(appState.selectedUnoCount);
selectLudoCount(appState.selectedLudoCount);
selectMemoryGrid(appState.selectedMemoryGrid);
selectMemoryAi(appState.selectedMemoryAi);
selectGomokuAi(appState.selectedGomokuAi);
selectSuikaMode(appState.selectedSuikaMode);
selectReactionTarget(appState.selectedReactionTarget);
selectReactionAi(appState.selectedReactionAi);
selectRhythmTrack(appState.selectedRhythmTrack);
selectRhythmAi(appState.selectedRhythmAi);
selectFirstTurnMode(appState.firstTurnMode);
initStatsUI({ openModal, closeModal, showToast });
initAllVisualAssets(() => {
  monopoly.initRenderer(document.getElementById("board-canvas"));
  syncLangUI();
});

// Support ?room=XXXX&game=uno/monopoly invite links!
try {
  const params = new URLSearchParams(window.location.search);
  const rCode = params.get("room");
  const rGame = params.get("game");
  if (ALL_LOBBY_GAMES.includes(rGame)) selectLobbyGame(rGame);
  if (rCode) {
    inviteUrlRoomCode = rCode;
    const inp = document.getElementById("input-room-code");
    if (inp) inp.value = rCode;
    updateRoomBadgeUI(net.status, net.statusDetail);
  }
} catch (e) {}
