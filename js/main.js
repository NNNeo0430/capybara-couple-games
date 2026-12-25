// Main Application Controller: Clean Dual-Game Lobby, Modal System, Audio Controls, Bilingual Chat, Online Coordinator
import { t, tShort, cycleLangMode, QUICK_CHATS, QUICK_EMOTES } from "./i18n.js?v=16";
import { sound } from "./audio.js?v=16";
import { net } from "./network.js?v=16";
import { initAllVisualAssets, setSkin, refreshSkinDOM, buildSkinModalContent, activeSkins } from "./skins.js?v=16";
import { createMonopolyEngine } from "./monopoly/engine.js?v=16";
import { createUnoEngine } from "./uno/uno.js?v=16";
import { createLudoEngine } from "./games/ludo.js?v=16";
import { createMemoryEngine } from "./games/memory.js?v=16";
import { createGomokuEngine } from "./games/gomoku.js?v=16";
import { createSuikaEngine } from "./games/suika.js?v=16";

const ALL_LOBBY_GAMES = ["monopoly", "uno", "ludo", "memory", "gomoku", "suika"];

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
  activeGame: null, // null (lobby) | one of ALL_LOBBY_GAMES
};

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

function openModal({ ribbon, icon, title, desc, price, buttons = [], customHtmlReady = false }) {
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
}

function closeModal() {
  document.getElementById("modal-backdrop").classList.add("hidden");
}

const uiCallbacks = {
  openModal,
  closeModal,
  showToast,
  backToLobby,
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

function enterSelectedGame({ asGuest = false } = {}) {
  const g = appState.selectedGame;
  setGameShellMode(g);
  if (g === "uno") {
    if (asGuest) uno.enterAsGuest();
    else uno.enter(appState.selectedUnoCount);
  } else if (g === "ludo") {
    if (asGuest) ludo.enterAsGuest();
    else ludo.enter({ playerCount: appState.selectedLudoCount });
  } else if (g === "memory") {
    if (asGuest) memory.enterAsGuest();
    else memory.enter({ gridMode: appState.selectedMemoryGrid, vsAi: appState.selectedMemoryAi });
  } else if (g === "gomoku") {
    if (asGuest) gomoku.enterAsGuest();
    else gomoku.enter({ vsAi: appState.selectedGomokuAi });
  } else if (g === "suika") {
    if (asGuest) suika.enterAsGuest();
    else suika.enter({ mode: appState.selectedSuikaMode });
  } else {
    monopoly.enter({ mapKey: appState.selectedMap, winMode: appState.selectedWinMode });
  }
}

function startLocalGame() {
  sound.unlock();
  net.setLocalMode();
  enterSelectedGame({ asGuest: false });
  if (appState.selectedGame === "monopoly") {
    showToast(t("开局赠送 1 张道具卡！点击城市查地契，双指可自由缩放～", "Tặng 1 thẻ đạo cụ! Bấm ô xem đất, kéo 2 ngón phóng to!"));
  }
  updateRoomBadgeUI("offline", "");
}

function createOnlineRoom() {
  sound.unlock();
  const code = net.createRoom();
  enterSelectedGame({ asGuest: false });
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

  document.getElementById("modal-custom").innerHTML = `
    <div class="invite-code-box">
      <div class="invite-code-num">${code}</div>
      <div id="invite-live-status">${buildInviteStatusHtml()}</div>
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
  btn.textContent = sound.bgmMuted ? "🔇 静音" : "🎵 音乐";
}

function openAudioModal() {
  const customEl = document.getElementById("modal-custom");
  customEl.innerHTML = `
    <div class="audio-modal-row">
      <button id="toggle-bgm-btn" class="m-btn ${sound.bgmMuted ? "m-btn-gray" : "m-btn-green"}">
        ${sound.bgmMuted ? t("🔇 背景音乐：关", "🔇 Nhạc nền: Tắt") : t("🎵 背景音乐：开", "🎵 Nhạc nền: Bật")}
      </button>
      <button id="toggle-sfx-btn" class="m-btn ${sound.sfxMuted ? "m-btn-gray" : "m-btn-gold"}">
        ${sound.sfxMuted ? t("🔕 真实音效：关", "🔕 Hiệu ứng: Tắt") : t("🔊 真实音效：开", "🔊 Hiệu ứng: Bật")}
      </button>
    </div>
  `;
  openModal({
    ribbon: t("🎵 音效与 BGM 控制", "🎵 Cài Đặt Âm Thanh"),
    icon: "🎧",
    title: t("Colab GPU 定制原声音乐", "Nhạc nền & Hiệu ứng âm thanh"),
    desc: t("支持分别开关各场景专属 BGM 与骰子/建楼/甩牌音效。", "Bật/tắt riêng nhạc nền và hiệu ứng âm thanh."),
    customHtmlReady: true,
    buttons: [{ text: t("确定", "OK"), cls: "m-btn-pink", onClick: closeModal }],
  });

  document.getElementById("toggle-bgm-btn").onclick = () => {
    sound.toggleBgm();
    updateAudioButtonUI();
    openAudioModal();
  };
  document.getElementById("toggle-sfx-btn").onclick = () => {
    sound.toggleSfx();
    openAudioModal();
  };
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
    }, 650);
  }
  if (role === 0) {
    const activeEng = appState.activeGame ? gameEngines[appState.activeGame] : null;
    if (activeEng && activeEng.syncFull) setTimeout(() => activeEng.syncFull(), 180);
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
