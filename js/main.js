// Main Application Controller: Clean Dual-Game Lobby, Modal System, Audio Controls, Bilingual Chat, Online Coordinator
import { t, tShort, cycleLangMode, QUICK_CHATS, QUICK_EMOTES } from "./i18n.js?v=17";
import { sound } from "./audio.js?v=17";
import { celebrateVictory, attachButtonFeedback } from "./fx.js?v=17";
import { net } from "./network.js?v=17";
import { initAllVisualAssets, setSkin, refreshSkinDOM, buildSkinModalContent, activeSkins, getSkinSrc } from "./skins.js?v=17";
import { createMonopolyEngine } from "./monopoly/engine.js?v=17";
import { createUnoEngine } from "./uno/uno.js?v=17";
import { createLudoEngine } from "./games/ludo.js?v=17";
import { createMemoryEngine } from "./games/memory.js?v=17";
import { createGomokuEngine } from "./games/gomoku.js?v=17";
import { createSuikaEngine } from "./games/suika.js?v=17";

const ALL_LOBBY_GAMES = ["monopoly", "uno", "ludo", "memory", "gomoku", "suika"];
const FIRST_TURN_MODES = ["dice", "random", "lulu", "lumei"];
const FIRST_TURN_STORAGE_KEY = "capy_first_turn_mode_v1";

let savedFirstTurn = "dice";
try {
  const s = localStorage.getItem(FIRST_TURN_STORAGE_KEY);
  if (FIRST_TURN_MODES.includes(s)) savedFirstTurn = s;
} catch (e) {}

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
  firstTurnMode: savedFirstTurn, // dice | random | lulu | lumei
  activeGame: null, // null (lobby) | one of ALL_LOBBY_GAMES
};

let pendingOnlineDuel = null;
let lastPlayedDuelId = "";
let duelTimers = [];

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
  customEl.innerHTML = `
    <div class="duel-arena">
      <div class="duel-box">
        <img id="ft-av-0" class="duel-avatar p0" src="${getSkinSrc(0)}" alt="Lulu" />
        <div class="duel-name">🧡 ${p0Name}</div>
        <div id="ft-die-0" class="duel-die rolling">🎲 ?</div>
      </div>
      <div class="duel-vs">VS</div>
      <div class="duel-box">
        <img id="ft-av-1" class="duel-avatar p1" src="${getSkinSrc(1)}" alt="Lumei" />
        <div class="duel-name">${isAiSecond ? "🤖" : "💖"} ${p1Name}</div>
        <div id="ft-die-1" class="duel-die rolling">🎲 ?</div>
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
      { text: t("🎲 投掷中…", "🎲 Đang tung..."), cls: "m-btn-gray", onClick: () => {} },
    ],
  });
  const initBtn = document.querySelector("#modal-actions button");
  if (initBtn) initBtn.disabled = true;

  sound.playDice();

  // Rapidly shuffle faces while tumbling for 640ms
  const rollTicks = 8;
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
      goBtn.className = "m-btn m-btn-green";
      goBtn.textContent = t(`🚀 ${winName}先手，开玩！`, `🚀 ${winName} đi trước!`);
      goBtn.onclick = finishConfirm;
      actionsEl.appendChild(goBtn);

      if (allowReroll) {
        const reBtn = document.createElement("button");
        reBtn.className = "m-btn m-btn-gold";
        reBtn.textContent = t("🎲 不服重掷", "🎲 Tung lại");
        reBtn.onclick = () => {
          const nextDuel = rollDistinctDuel();
          if (onReroll) onReroll(nextDuel);
          openFirstTurnDuelModal(nextDuel, { isAiSecond, allowReroll, autoCloseMs, onReroll, onDone });
        };
        actionsEl.appendChild(reBtn);
      }
    }

    if (autoCloseMs > 0) {
      addDuelTimer(finishConfirm, autoCloseMs);
    }
  }, 640);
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
  if (safePick.mode === "random") {
    showToast(t(`🔀 随机抽签：本局由【${winName}】先手！`, `🔀 Ngẫu nhiên: ${winName} đi trước!`));
  } else {
    showToast(t(`${safePick.winner === 0 ? "🧡" : "💖"} 本局由【${winName}】先手！`, `${safePick.winner === 0 ? "🧡" : "💖"} ${winName} đi trước!`));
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
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add("hidden"), 3400);
}

function showFloatingBubble(text, isEmoji = false) {
  const div = document.createElement("div");
  div.className = isEmoji ? "emote-float" : "chat-bubble-float";
  div.textContent = text;
  document.getElementById("app").appendChild(div);
  setTimeout(() => div.remove(), isEmoji ? 1350 : 2500);
}

function isVictoryModal({ ribbon = "", icon = "", title = "", celebrate = false }) {
  if (celebrate) return true;
  const hay = `${ribbon} ${icon} ${title}`;
  return /(🏆|👑|夺冠|获胜|大赢家|冠军|称王|vô địch|chiến thắng|thắng ván)/i.test(hay);
}

function openModal({ ribbon, icon, title, desc, price, buttons = [], customHtmlReady = false, celebrate = false }) {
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
  buttons.forEach((b) => {
    const btn = document.createElement("button");
    btn.className = `m-btn ${b.cls || "m-btn-gold"}`;
    btn.textContent = b.text;
    btn.onclick = b.onClick;
    actionsEl.appendChild(btn);
  });

  document.getElementById("modal-backdrop").classList.remove("hidden");
  if (isVictoryModal({ ribbon, icon, title, celebrate })) {
    celebrateVictory({ title: title || "" });
  }
}

function closeModal() {
  clearDuelTimers();
  document.getElementById("modal-backdrop").classList.add("hidden");
}

const uiCallbacks = {
  openModal,
  closeModal,
  showToast,
  backToLobby,
  pickFirstTurn,
  announceFirstTurn,
};

const monopoly = createMonopolyEngine(uiCallbacks);
const uno = createUnoEngine(uiCallbacks);
const ludo = createLudoEngine(uiCallbacks);
const memory = createMemoryEngine(uiCallbacks);
const gomoku = createGomokuEngine(uiCallbacks);
const suika = createSuikaEngine(uiCallbacks);

const gameEngines = { monopoly, uno, ludo, memory, gomoku, suika };

function exitAllGames(exceptKey = null) {
  Object.entries(gameEngines).forEach(([k, eng]) => {
    if (k !== exceptKey) eng.exit();
  });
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
    "suika-active"
  );

  if (mode === "lobby") {
    appState.activeGame = null;
    exitAllGames(null);
    lobbyEl.classList.remove("hidden");
    unoEl.classList.add("hidden");
    if (arcadeEl) {
      arcadeEl.classList.add("hidden");
      arcadeEl.innerHTML = "";
    }
    if (sound.unlocked) sound.playBgm("lobby");
    return;
  }

  lobbyEl.classList.add("hidden");
  exitAllGames(mode);
  appState.activeGame = mode;

  if (mode === "monopoly") {
    unoEl.classList.add("hidden");
    if (arcadeEl) { arcadeEl.classList.add("hidden"); arcadeEl.innerHTML = ""; }
    appEl.classList.add("monopoly-active");
    if (btnMap) btnMap.style.display = "inline-flex";
  } else if (mode === "uno") {
    unoEl.classList.remove("hidden");
    if (arcadeEl) { arcadeEl.classList.add("hidden"); arcadeEl.innerHTML = ""; }
    appEl.classList.add("uno-active");
    if (btnMap) {
      btnMap.style.display = "inline-flex";
      btnMap.textContent = "🎮 换游戏";
    }
  } else {
    unoEl.classList.add("hidden");
    if (arcadeEl) arcadeEl.classList.remove("hidden");
    appEl.classList.add("minigame-active", `${mode}-active`);
    if (btnMap) {
      btnMap.style.display = "inline-flex";
      btnMap.textContent = "🎮 换游戏";
    }
  }
}

function backToLobby() {
  if (appState.activeGame) {
    openModal({
      ribbon: t("🏠 返回游乐园大厅", "🏠 Quay về sảnh"),
      icon: "🏠",
      title: t("确定返回六合一大厅吗？", "Quay về màn hình chính?"),
      desc: t("返回大厅后可以随时切换 6 款水豚小游戏或重新联机。", "Bạn có thể đổi sang 6 trò chơi Capybara khác tại sảnh."),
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
    const btn = document.getElementById(`opt-game-${g}`);
    if (btn) btn.classList.toggle("active", g === appState.selectedGame);
    const cfg = document.getElementById(`${g}-lobby-config`);
    if (cfg) cfg.style.display = g === appState.selectedGame ? "flex" : "none";
  });
  const ftCfg = document.getElementById("first-turn-config");
  if (ftCfg) ftCfg.style.display = appState.selectedGame === "suika" ? "none" : "flex";
}

function selectFirstTurnMode(mode) {
  appState.firstTurnMode = FIRST_TURN_MODES.includes(mode) ? mode : "dice";
  try { localStorage.setItem(FIRST_TURN_STORAGE_KEY, appState.firstTurnMode); } catch (e) {}
  FIRST_TURN_MODES.forEach((m) => {
    const el = document.getElementById(`opt-first-${m}`);
    if (el) el.classList.toggle("selected", m === appState.firstTurnMode);
  });
}

function selectLobbyMap(key) {
  appState.selectedMap = key === "vn" ? "vn" : "cn";
  document.getElementById("opt-map-cn").classList.toggle("selected", appState.selectedMap === "cn");
  document.getElementById("opt-map-vn").classList.toggle("selected", appState.selectedMap === "vn");
}

function selectLobbyWinMode(mode) {
  appState.selectedWinMode = mode;
  ["bankrupt", "rounds25", "target40k"].forEach((k) => {
    const el = document.getElementById(`opt-win-${k}`);
    if (el) el.classList.toggle("selected", k === mode);
  });
}

function selectUnoCount(cnt) {
  appState.selectedUnoCount = Math.max(2, Math.min(4, Number(cnt) || 2));
  [2, 3, 4].forEach((n) => {
    const el = document.getElementById(`opt-uno-p${n}`);
    if (el) el.classList.toggle("selected", n === appState.selectedUnoCount);
  });
}

function selectLudoCount(cnt) {
  appState.selectedLudoCount = Number(cnt) === 4 ? 4 : 2;
  [2, 4].forEach((n) => {
    const el = document.getElementById(`opt-ludo-p${n}`);
    if (el) el.classList.toggle("selected", n === appState.selectedLudoCount);
  });
}

function selectMemoryGrid(grid) {
  appState.selectedMemoryGrid = grid === "4x6" ? "4x6" : "4x4";
  const g4 = document.getElementById("opt-mem-4x4");
  const g6 = document.getElementById("opt-mem-4x6");
  if (g4) g4.classList.toggle("selected", appState.selectedMemoryGrid === "4x4");
  if (g6) g6.classList.toggle("selected", appState.selectedMemoryGrid === "4x6");
}

function selectMemoryAi(useAi) {
  appState.selectedMemoryAi = !!useAi;
  const pvp = document.getElementById("opt-mem-pvp");
  const ai = document.getElementById("opt-mem-ai");
  if (pvp) pvp.classList.toggle("selected", !appState.selectedMemoryAi);
  if (ai) ai.classList.toggle("selected", appState.selectedMemoryAi);
}

function selectGomokuAi(useAi) {
  appState.selectedGomokuAi = !!useAi;
  const pvp = document.getElementById("opt-gomoku-pvp");
  const ai = document.getElementById("opt-gomoku-ai");
  if (pvp) pvp.classList.toggle("selected", !appState.selectedGomokuAi);
  if (ai) ai.classList.toggle("selected", appState.selectedGomokuAi);
}

function selectSuikaMode(mode) {
  appState.selectedSuikaMode = mode === "endless" ? "endless" : "race";
  const r = document.getElementById("opt-suika-race");
  const e = document.getElementById("opt-suika-endless");
  if (r) r.classList.toggle("selected", appState.selectedSuikaMode === "race");
  if (e) e.classList.toggle("selected", appState.selectedSuikaMode === "endless");
}

function updateRoomBadgeUI(status, detail) {
  const dot = document.getElementById("net-status-dot");
  const badge = document.getElementById("ui-room-badge");
  const lobbyStatus = document.getElementById("room-status-box");
  const ticker = document.getElementById("log-ticker");
  const liveModalBox = document.getElementById("invite-live-status");

  if (dot) dot.className = `net-dot dot-${status}`;
  if (lobbyStatus && detail) lobbyStatus.textContent = detail;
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
      uno: `UNO • ${appState.selectedUnoCount}人`,
      ludo: tShort("飞行棋", "Cá Ngựa"),
      memory: tShort("美食翻翻乐", "Ẩm Thực"),
      gomoku: tShort("五子棋", "Cờ Caro"),
      suika: tShort("合成大水豚", "Ghép Capy"),
    };
    badge.textContent = labels[appState.activeGame] || tShort("同屏 • 大厅", "Chung");
  } else {
    const roleTag = net.role === 0 ? "P1" : "P2";
    badge.textContent = `房:${net.roomCode} ${roleTag}`;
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
  setGameShellMode(g);
  const pick = !asGuest && g !== "suika" ? pickFirstTurn() : { mode: "lulu", winner: 0, duel: null };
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
  } else {
    monopoly.enter({ mapKey: appState.selectedMap, winMode: appState.selectedWinMode, firstPlayer: pick.winner });
  }

  if (!asGuest && g !== "suika") {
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
  net.setLocalMode();
  pendingOnlineDuel = null;
  const pick = enterSelectedGame({ asGuest: false, showFirstTurnModal: true });
  if (appState.selectedGame === "monopoly" && pick.mode !== "dice") {
    const starter = firstTurnName(pick.winner);
    showToast(t(`${starter} 先手！开局送 1 张道具卡，双指可自由缩放～`, `${starter} đi trước! Tặng 1 thẻ đạo cụ, kéo 2 ngón phóng to!`));
  }
  updateRoomBadgeUI("offline", "");
}

function createOnlineRoom() {
  sound.unlock();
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
  const firstHint = appState.activeGame !== "suika"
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
        const copyText = url && url.startsWith("http") ? `水豚大富翁房号：${code}  直达链接：${url}` : code;
        navigator.clipboard?.writeText(copyText).then(
          () => showToast(t("已复制！直接发微信/Zalo给对方即可加入", "Đã copy! Gửi cho người ấy nhé!")),
          () => showToast(`房号：${code}`)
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
    b.className = "quick-em-btn";
    b.textContent = em;
    b.onclick = () => {
      closeModal();
      sendEmote(em);
    };
    emRow.appendChild(b);
  });
  customEl.appendChild(emRow);

  const chatList = document.createElement("div");
  chatList.className = "quick-chat-grid";
  QUICK_CHATS.forEach((item) => {
    const b = document.createElement("button");
    b.className = "quick-chat-btn";
    b.innerHTML = `<span>${item.icon} ${item.zh}</span><small>${item.vi}</small>`;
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
  btn.textContent = muted ? tShort("🔇 静音", "🔇 Tắt nhạc") : tShort("🎵 音乐", "🎵 Nhạc");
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
          <button id="toggle-bgm-btn" type="button" class="audio-mute-btn ${sound.bgmMuted ? "off" : "on"}">
            ${sound.bgmMuted ? tShort("🔇 已关", "🔇 Tắt") : tShort("🔊 已开", "🔊 Bật")}
          </button>
          <input id="bgm-vol-slider" class="audio-range" type="range" min="0" max="100" step="1" value="${bgmPct}" ${sound.bgmMuted ? "disabled" : ""} />
        </div>
      </div>

      <div class="audio-control-box">
        <div class="audio-control-head">
          <span class="audio-control-label">🔊 ${t("真实音效音量", "Âm lượng hiệu ứng")}</span>
          <span id="sfx-vol-val" class="audio-val-badge">${sound.sfxMuted ? tShort("静音", "Tắt") : `${sfxPct}%`}</span>
        </div>
        <div class="audio-slider-row">
          <button id="toggle-sfx-btn" type="button" class="audio-mute-btn ${sound.sfxMuted ? "off" : "on"}">
            ${sound.sfxMuted ? tShort("🔕 已关", "🔕 Tắt") : tShort("🔔 已开", "🔔 Bật")}
          </button>
          <input id="sfx-vol-slider" class="audio-range" type="range" min="0" max="100" step="1" value="${sfxPct}" ${sound.sfxMuted ? "disabled" : ""} />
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
  showToast(t("🟢 对方已连线成功！开始对战吧～", "🟢 Đã kết nối thành công!"));
  if (document.getElementById("invite-live-status")) {
    setTimeout(() => {
      if (document.getElementById("invite-live-status")) closeModal();
    }, pendingOnlineDuel ? 220 : 650);
  }
  if (role === 0) {
    const activeEng = appState.activeGame ? gameEngines[appState.activeGame] : null;
    if (activeEng && activeEng.syncFull) setTimeout(() => activeEng.syncFull(), 180);
    if (pendingOnlineDuel && appState.activeGame && appState.activeGame !== "suika") {
      const duelToRun = pendingOnlineDuel;
      pendingOnlineDuel = null;
      setTimeout(() => {
        net.send({ gameType: "common", eventType: "FIRST_TURN_DUEL", duel: duelToRun });
        openFirstTurnDuelModal(duelToRun, { allowReroll: false, autoCloseMs: 2400 });
      }, 360);
    }
  } else if (role === 1) {
    net.send({ gameType: "common", eventType: "SKIN_CHANGE", playerId: 1, skinId: activeSkins[1] });
  }
});

net.on("disconnected", () => {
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
  startLocalGame,
  createOnlineRoom,
  joinOnlineRoom,
  backToLobby,
  openInviteModal,
  openSkinModal,
  openAudioModal,
  openQuickChatModal,
  promptPwaInstall,
  sendEmote,
  cycleLang: () => {
    const { label } = cycleLangMode();
    document.getElementById("btn-lang").textContent = label;
    updateAudioButtonUI();
    refreshSkinDOM();
    refreshActiveGameUI();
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

// ============== PWA Service Worker & Add-to-Home-Screen Support ==============
let deferredPwaPrompt = null;

function isStandalonePwa() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function updatePwaInstallBtn() {
  const btn = document.getElementById("btn-pwa-install");
  if (!btn) return;
  const isHttp = location.protocol === "https:" || location.hostname === "localhost";
  if (!isHttp || isStandalonePwa()) {
    btn.classList.add("hidden");
    return;
  }
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (deferredPwaPrompt || isIos) {
    btn.classList.remove("hidden");
  }
}

function promptPwaInstall() {
  if (deferredPwaPrompt) {
    deferredPwaPrompt.prompt();
    deferredPwaPrompt.userChoice
      .then((res) => {
        if (res && res.outcome === "accepted") {
          showToast(t("🎉 已开始安装「水豚游乐园」到桌面！", "🎉 Đang thêm vào màn hình chính!"));
          const btn = document.getElementById("btn-pwa-install");
          if (btn) btn.classList.add("hidden");
        }
      })
      .finally(() => {
        deferredPwaPrompt = null;
      });
    return;
  }

  openModal({
    ribbon: t("📲 添加到手机桌面", "📲 Thêm vào màn hình chính"),
    icon: "📱",
    title: t("变成独立情侣小游戏 App！", "Cài như ứng dụng toàn màn hình!"),
    desc: t(
      "🍎 苹果 iPhone（Safari 打开）：\n1. 点屏幕正下方【分享 ⬆️】按钮\n2. 往下滑点【添加到主屏幕 ➕】→【添加】\n\n🤖 安卓手机（Chrome / Edge）：\n点右上角【⋮】菜单 →【安装应用 / 添加到主屏幕】即可生成撸噜&噜妹专属桌面图标！",
      "🍎 iPhone (Safari): Chạm nút Chia sẻ ⬆️ ở dưới → Thêm vào MH chính\n🤖 Android (Chrome): Chạm ⋮ góc trên → Cài đặt ứng dụng / Thêm vào MH chính"
    ),
    buttons: [{ text: t("知道啦", "Đã hiểu"), cls: "m-btn-green", onClick: closeModal }],
  });
}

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
  "serviceWorker" in navigator &&
  (location.protocol === "https:" || location.hostname === "localhost") &&
  !window.__INLINE_ASSETS__
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").then((reg) => {
      if (reg && reg.update) reg.update().catch(() => {});
    }).catch(() => {});
    updatePwaInstallBtn();
  });
}

// ============== Bootstrap ==============
attachButtonFeedback();
selectFirstTurnMode(appState.firstTurnMode);
initAllVisualAssets(() => {
  monopoly.initRenderer(document.getElementById("board-canvas"));
  updateAudioButtonUI();
});

// Support ?room=XXXX&game=uno/monopoly invite links!
try {
  const params = new URLSearchParams(window.location.search);
  const rCode = params.get("room");
  const rGame = params.get("game");
  if (ALL_LOBBY_GAMES.includes(rGame)) selectLobbyGame(rGame);
  if (rCode) {
    const inp = document.getElementById("input-room-code");
    if (inp) inp.value = rCode;
    const box = document.getElementById("room-status-box");
    if (box) box.textContent = t(`检测到邀请房号 ${rCode}，点击「加入噜妹 P2」立刻连线！`, `Phát hiện mã phòng ${rCode}, bấm vào phòng ngay!`);
  }
} catch (e) {}
