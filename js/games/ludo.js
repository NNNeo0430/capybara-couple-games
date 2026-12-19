// Capybara Ludo / Cờ Cá Ngựa (水豚飞行棋) — 15x15 Storybook Board, Shortcuts, Kicks, 2P & 4P+AI, Online Sync
import { t, tShort } from "../i18n.js";
import { sound } from "../audio.js";
import { net } from "../network.js";
import { getSkinSprite, getSkinSrc, getArcadeImg } from "../skins.js";

// Exact 52-cell clockwise outer perimeter track on 15x15 grid [col, row]
const LUDO_TRACK = [
  [6,13],[6,12],[6,11],[6,10],[6,9],
  [5,8],[4,8],[3,8],[2,8],[1,8],[0,8],
  [0,7],
  [0,6],[1,6],[2,6],[3,6],[4,6],[5,6],
  [6,5],[6,4],[6,3],[6,2],[6,1],[6,0],
  [7,0],
  [8,0],[8,1],[8,2],[8,3],[8,4],[8,5],
  [9,6],[10,6],[11,6],[12,6],[13,6],[14,6],
  [14,7],
  [14,8],[13,8],[12,8],[11,8],[10,8],[9,8],
  [8,9],[8,10],[8,11],[8,12],[8,13],[8,14],
  [7,14],[6,14],
];

// Player configs (colorIdx matches startIdx % 4!)
// 2P uses indices 0 (Bottom-Left Lulu) & 1 (Top-Right Lumei) for balanced diagonal symmetry!
const LUDO_PLAYER_DEFS = [
  {
    id: 0,
    skinPid: 0,
    zh: "噜噜",
    vi: "Lulu",
    emoji: "🧡",
    color: "#f57c00",
    light: "#ffe0b2",
    dark: "#a64b00",
    colorSlot: 0,
    startIdx: 0,
    yard: [[1.6, 10.6], [3.8, 10.6], [1.6, 12.8], [3.8, 12.8]],
    yardBox: [0, 9, 6, 6],
    homeStretch: [[7,13],[7,12],[7,11],[7,10],[7,9]],
    goalPos: [7, 7.95],
  },
  {
    id: 1,
    skinPid: 1,
    zh: "噜妹",
    vi: "Lumei",
    emoji: "💖",
    color: "#e91e63",
    light: "#f8bbd0",
    dark: "#9c0d43",
    colorSlot: 2,
    startIdx: 26,
    yard: [[10.2, 1.2], [12.4, 1.2], [10.2, 3.4], [12.4, 3.4]],
    yardBox: [9, 0, 6, 6],
    homeStretch: [[7,1],[7,2],[7,3],[7,4],[7,5]],
    goalPos: [7, 6.05],
  },
  {
    id: 2,
    skinPid: -1,
    zh: "猕猴豚 AI",
    vi: "Kiwi AI",
    emoji: "🥝",
    color: "#00897b",
    light: "#b2dfdb",
    dark: "#004d40",
    colorSlot: 1,
    startIdx: 13,
    yard: [[1.6, 1.2], [3.8, 1.2], [1.6, 3.4], [3.8, 3.4]],
    yardBox: [0, 0, 6, 6],
    homeStretch: [[1,7],[2,7],[3,7],[4,7],[5,7]],
    goalPos: [6.05, 7],
  },
  {
    id: 3,
    skinPid: -1,
    zh: "香芋豚 AI",
    vi: "Taro AI",
    emoji: "🍇",
    color: "#7e57c2",
    light: "#d1c4e9",
    dark: "#4527a0",
    colorSlot: 3,
    startIdx: 39,
    yard: [[10.2, 10.6], [12.4, 10.6], [10.2, 12.8], [12.4, 12.8]],
    yardBox: [9, 9, 6, 6],
    homeStretch: [[13,7],[12,7],[11,7],[10,7],[9,7]],
    goalPos: [7.95, 7],
  },
];

const LUDO_SLOT_COLORS = ["#ffb74d", "#80cbc4", "#f48fb1", "#b39ddb"];
const LUDO_SAFE_TRACK_SET = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const LUDO_DICE_FACES = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];

export function createLudoEngine(ui) {
  const state = {
    active: false,
    playerCount: 2,
    players: [],
    turnIdx: 0,
    phase: "ROLL", // ROLL | CHOOSE | ANIM | OVER
    diceVal: 0,
    consecutiveSixes: 0,
    validTokenIds: [],
    statusText: "",
    winnerId: null,
    aiTimer: null,
    rafId: null,
    canvas: null,
    ctx: null,
    boardPx: 340,
    cellPx: 22,
    tokenDrawCoords: [], // hit test cache [{ playerId, tokenIdx, x, y, r }]
    burstEffects: [],    // [{ x, y, text, color, born }]
  };

  function getDef(pid) {
    return LUDO_PLAYER_DEFS[pid] || LUDO_PLAYER_DEFS[0];
  }

  function getActivePlayer() {
    return state.players[state.turnIdx] || state.players[0];
  }

  function canLocalControl(player) {
    if (!player || player.isAi) return false;
    if (net.mode === "local") return true;
    return net.role === player.id;
  }

  function clearTimers() {
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
  }

  function getTokenGridCoord(pid, tokenIdx, progress) {
    const def = getDef(pid);
    if (progress < 0) return def.yard[tokenIdx];
    if (progress <= 50) {
      const tIdx = (def.startIdx + progress) % 52;
      return LUDO_TRACK[tIdx];
    }
    if (progress <= 55) {
      return def.homeStretch[progress - 51];
    }
    return def.goalPos;
  }

  function getTrackIdx(pid, progress) {
    if (progress < 0 || progress > 50) return -1;
    return (getDef(pid).startIdx + progress) % 52;
  }

  function buildNewMatch(playerCount = 2) {
    state.playerCount = playerCount === 4 ? 4 : 2;
    const ids = state.playerCount === 4 ? [0, 2, 1, 3] : [0, 1];
    state.players = ids.map((id) => ({
      id,
      isAi: id >= 2,
      // Start 1 piece on start pad (0) and 3 in yard (-1) for snappy turn-1 fun!
      tokens: [0, -1, -1, -1],
    }));
    state.turnIdx = 0;
    state.phase = "ROLL";
    state.diceVal = 0;
    state.consecutiveSixes = 0;
    state.validTokenIds = [];
    state.winnerId = null;
    state.burstEffects = [];
    const cur = getActivePlayer();
    const def = getDef(cur.id);
    state.statusText = t(`轮到 ${def.zh} 掷骰子！`, `Đến lượt ${def.vi} tung xúc xắc!`);
  }

  function buildSnapshot(eventType, extra = {}) {
    return {
      gameType: "ludo",
      eventType,
      extra,
      playerCount: state.playerCount,
      players: state.players.map((p) => ({ id: p.id, isAi: p.isAi, tokens: [...p.tokens] })),
      turnIdx: state.turnIdx,
      phase: state.phase,
      diceVal: state.diceVal,
      consecutiveSixes: state.consecutiveSixes,
      validTokenIds: [...state.validTokenIds],
      statusText: state.statusText,
      winnerId: state.winnerId,
    };
  }

  function sendSync(eventType, extra = {}) {
    if (net.mode !== "online") return;
    net.send(buildSnapshot(eventType, extra));
  }

  function computeValidTokens(player, roll) {
    const valid = [];
    player.tokens.forEach((prog, idx) => {
      if (prog >= 56) return;
      if (prog < 0) {
        if (roll === 5 || roll === 6) valid.push(idx);
      } else {
        valid.push(idx);
      }
    });
    return valid;
  }

  function addBurst(gx, gy, text, color = "#ff6f00") {
    state.burstEffects.push({ gx, gy, text, color, born: performance.now() });
  }

  function advanceTurn(grantExtra = false) {
    if (state.winnerId !== null) return;
    if (grantExtra && state.consecutiveSixes < 2) {
      state.phase = "ROLL";
      state.validTokenIds = [];
      const def = getDef(getActivePlayer().id);
      state.statusText = t(`🎉 ${def.zh} 获得额外掷骰机会！`, `🎉 ${def.vi} được tung thêm lượt!`);
    } else {
      state.consecutiveSixes = 0;
      state.turnIdx = (state.turnIdx + 1) % state.players.length;
      state.phase = "ROLL";
      state.validTokenIds = [];
      const def = getDef(getActivePlayer().id);
      state.statusText = t(`轮到 ${def.zh} 掷骰子！`, `Đến lượt ${def.vi} tung xúc xắc!`);
    }
    updateUI();
    scheduleAiIfNeeded();
  }

  function executeMove(tokenIdx, fromRemote = false) {
    if (!state.active || state.winnerId !== null) return;
    const player = getActivePlayer();
    if (!player) return;
    if (!fromRemote && !player.isAi && !canLocalControl(player)) return;
    if (!state.validTokenIds.includes(tokenIdx)) return;

    const def = getDef(player.id);
    const oldProg = player.tokens[tokenIdx];
    const roll = state.diceVal;
    let newProg = oldProg;
    let bonusRoll = roll === 6;
    let toastMsg = "";

    if (oldProg < 0) {
      newProg = 0;
      sound.playHop();
      toastMsg = t(`🛫 ${def.zh} 派出 1 只小水豚起飞！`, `🛫 ${def.vi} xuất quân!`);
    } else {
      newProg = oldProg + roll;
      if (newProg > 56) {
        newProg = 56 - (newProg - 56);
      }
      sound.playHop();

      // Super Flight Shortcut at progress === 16 (+12 steps!)
      if (newProg === 16) {
        newProg = 28;
        sound.playPlane();
        const gc = getTokenGridCoord(player.id, tokenIdx, newProg);
        addBurst(gc[0], gc[1], "✈️ +12!", "#0288d1");
        toastMsg = t(`✈️ ${def.zh} 触发超级航线，直飞 +12 格！`, `✈️ ${def.vi} bay tắt +12 ô!`);
      } else if (newProg > 0 && newProg <= 46 && newProg % 4 === 0 && !LUDO_SAFE_TRACK_SET.has(getTrackIdx(player.id, newProg))) {
        // Same-color hop (+4 steps)
        newProg += 4;
        sound.playSweet();
        const gc = getTokenGridCoord(player.id, tokenIdx, newProg);
        addBurst(gc[0], gc[1], "⚡ 跳+4!", def.color);
        toastMsg = t(`⚡ ${def.zh} 踩中同色格，向前连跳 +4 格！`, `⚡ ${def.vi} nhảy màu +4 ô!`);
      }
    }

    player.tokens[tokenIdx] = newProg;

    // Check kick opponents on shared outer track (non-safe tiles only)
    const landedTrack = getTrackIdx(player.id, newProg);
    if (landedTrack >= 0 && !LUDO_SAFE_TRACK_SET.has(landedTrack)) {
      let kickedNames = [];
      state.players.forEach((other) => {
        if (other.id === player.id) return;
        other.tokens.forEach((oProg, oIdx) => {
          if (getTrackIdx(other.id, oProg) === landedTrack) {
            other.tokens[oIdx] = -1;
            kickedNames.push(getDef(other.id).zh);
          }
        });
      });
      if (kickedNames.length) {
        bonusRoll = true;
        sound.playBuild();
        const gc = LUDO_TRACK[landedTrack];
        addBurst(gc[0], gc[1], "💥 撞飞!", "#d84315");
        toastMsg = t(
          `💥 ${def.zh} 把 ${kickedNames[0]} 撞回老家！奖励再掷一次！`,
          `💥 ${def.vi} đá văng đối thủ về chuồng! Thêm lượt!`
        );
      }
    }

    // Check arrival at goal
    if (newProg === 56) {
      sound.playCoin();
      const gc = def.goalPos;
      addBurst(gc[0], gc[1], "⭐ 抵达!", "#ffab00");
      toastMsg = t(`🌟 ${def.zh} 有 1 只水豚抵达终点！`, `🌟 ${def.vi} về đích 1 quân!`);
      bonusRoll = true;
    }

    // Check overall winner (all 4 tokens at 56)
    if (player.tokens.every((p) => p >= 56)) {
      state.winnerId = player.id;
      state.phase = "OVER";
      state.validTokenIds = [];
      state.statusText = t(`🏆 ${def.zh} 赢得水豚飞行棋冠军！`, `🏆 ${def.vi} vô địch Cờ Cá Ngựa!`);
      sound.playWin();
      updateUI();
      if (!fromRemote) sendSync("LUDO_MOVE", { tokenIdx, toast: state.statusText });
      showWinModal(player.id);
      return;
    }

    if (toastMsg) ui.showToast(toastMsg);

    if (roll === 6) state.consecutiveSixes += 1;
    else state.consecutiveSixes = 0;

    advanceTurn(bonusRoll);
    if (!fromRemote) sendSync("LUDO_MOVE", { tokenIdx, toast: toastMsg });
  }

  function rollDice(fromRemote = false, forcedRoll = null) {
    if (!state.active || state.phase !== "ROLL" || state.winnerId !== null) return;
    const player = getActivePlayer();
    if (!fromRemote && !player.isAi && !canLocalControl(player)) {
      ui.showToast(t("还没轮到你掷骰子哦～", "Chưa đến lượt bạn tung xúc xắc!"));
      return;
    }

    const roll = forcedRoll || (Math.floor(Math.random() * 6) + 1);
    state.diceVal = roll;
    state.phase = "ANIM";
    sound.playDice();

    const badge = document.getElementById("ludo-dice-badge");
    if (badge) {
      badge.classList.add("rolling");
      badge.textContent = "🎲";
    }

    if (!fromRemote) sendSync("LUDO_ROLL", { roll });

    setTimeout(() => {
      if (!state.active || state.winnerId !== null) return;
      if (badge) {
        badge.classList.remove("rolling");
        badge.textContent = LUDO_DICE_FACES[roll] || String(roll);
      }

      const valid = computeValidTokens(player, roll);
      state.validTokenIds = valid;
      const def = getDef(player.id);

      if (valid.length === 0) {
        state.statusText = t(`${def.zh} 掷出 ${roll}，无可走棋子`, `${def.vi} ra ${roll}, chưa có quân đi được`);
        updateUI();
        setTimeout(() => {
          if (state.active && state.winnerId === null) advanceTurn(false);
        }, 700);
        return;
      }

      state.phase = "CHOOSE";
      state.statusText = t(
        `${def.zh} 掷出 ${roll}！点击发光水豚前进`,
        `${def.vi} ra ${roll}! Chạm vào Capybara phát sáng`
      );
      updateUI();

      // Auto-move if only 1 token can move (or all valid tokens sit on identical progress)
      const uniqueProgs = new Set(valid.map((i) => player.tokens[i]));
      if (uniqueProgs.size === 1) {
        if (!fromRemote && (canLocalControl(player) || (player.isAi && (net.mode === "local" || net.role === 0)))) {
          setTimeout(() => {
            if (state.active && state.phase === "CHOOSE" && getActivePlayer().id === player.id) {
              executeMove(valid[0], false);
            }
          }, 340);
        }
        return;
      }

      if (player.isAi && (net.mode === "local" || net.role === 0)) {
        state.aiTimer = setTimeout(() => pickAiMove(player, valid, roll), 520);
      }
    }, 340);
  }

  function pickAiMove(player, valid, roll) {
    if (!state.active || state.phase !== "CHOOSE") return;
    let bestIdx = valid[0];
    let bestScore = -999;

    valid.forEach((tIdx) => {
      const cur = player.tokens[tIdx];
      let sc = 0;
      if (cur < 0) {
        sc += 48; // get pieces out
      } else {
        const next = cur + roll > 56 ? 56 - (cur + roll - 56) : cur + roll;
        if (next === 56) sc += 120;
        if (next === 16) sc += 95; // super flight
        if (next > 50) sc += 55 + next;
        const trk = getTrackIdx(player.id, next);
        if (trk >= 0 && LUDO_SAFE_TRACK_SET.has(trk)) sc += 32;
        if (trk >= 0 && !LUDO_SAFE_TRACK_SET.has(trk)) {
          // Check kick bonus
          state.players.forEach((other) => {
            if (other.id !== player.id && other.tokens.some((op) => getTrackIdx(other.id, op) === trk)) {
              sc += 110;
            }
          });
        }
        sc += next * 0.6;
      }
      if (sc > bestScore) {
        bestScore = sc;
        bestIdx = tIdx;
      }
    });

    executeMove(bestIdx, false);
  }

  function scheduleAiIfNeeded() {
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    if (!state.active || state.winnerId !== null || state.phase !== "ROLL") return;
    const player = getActivePlayer();
    if (!player || !player.isAi) return;
    if (net.mode === "online" && net.role !== 0) return;
    state.aiTimer = setTimeout(() => {
      if (state.active && state.phase === "ROLL" && getActivePlayer().isAi) {
        rollDice(false);
      }
    }, 650);
  }

  function showWinModal(winnerId) {
    const def = getDef(winnerId);
    ui.openModal({
      ribbon: t("✈️ 水豚飞行棋结算", "✈️ Kết quả Cờ Cá Ngựa"),
      icon: "🏆",
      title: t(`${def.emoji} ${def.zh} 夺得冠军！`, `${def.emoji} ${def.vi} chiến thắng!`),
      desc: t("4 只小水豚全部率先抵达金色温泉终点！", "Cả 4 Capybara đã về đích đầu tiên!"),
      buttons: [
        {
          text: t("🔄 再来一局", "🔄 Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            buildNewMatch(state.playerCount);
            updateUI();
            sendSync("SYNC_FULL", { toast: t("✈️ 飞行棋新局开始！", "✈️ Bắt đầu ván mới!") });
          },
        },
        { text: t("🏠 返回大厅", "🏠 Về sảnh"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); ui.backToLobby(); } },
      ],
    });
  }

  function mountDOM() {
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    stage.innerHTML = `
      <div id="ludo-seats" class="ludo-seats-grid"></div>
      <div id="ludo-status" class="arc-status-pill"></div>
      <div id="ludo-board-wrap" class="arc-board-wrap">
        <canvas id="ludo-canvas" class="arc-canvas"></canvas>
      </div>
      <div class="arc-footer">
        <div id="ludo-dice-badge" class="ludo-dice-badge">🎲</div>
        <button id="ludo-roll-btn" class="arc-btn m-btn-gold">🎲 掷骰子 • Tung</button>
        <button id="ludo-chat-btn" class="arc-btn arc-btn-sm m-btn-teal">💬</button>
        <button id="ludo-rules-btn" class="arc-btn arc-btn-sm m-btn-gray">📖</button>
      </div>
    `;

    state.canvas = document.getElementById("ludo-canvas");
    state.ctx = state.canvas.getContext("2d");

    document.getElementById("ludo-roll-btn").onclick = () => rollDice(false);
    document.getElementById("ludo-chat-btn").onclick = () => window.app?.openQuickChatModal();
    document.getElementById("ludo-rules-btn").onclick = () => {
      ui.openModal({
        ribbon: t("✈️ 飞行棋规则", "✈️ Luật Cờ Cá Ngựa"),
        icon: "✈️",
        title: t("水豚飞行棋速览", "Cách chơi nhanh"),
        desc: t(
          "• 开局送 1 只上跑道，掷出 5 或 6 可派基地新水豚起飞\n• 掷出 6 或撞飞对方均可获得额外掷骰机会\n• 踩到同色格自动连跳 +4 格，踩中 ✈️ 航线格直飞 +12 格\n• ♨️ 温泉星格为安全区，不会被撞飞！先让 4 只进中心星夺冠！",
          "• Ra 5 hoặc 6 để xuất quân; ra 6 hoặc đá đối thủ được đi thêm lượt\n• Đúng ô cùng màu nhảy +4 ô; ô ✈️ bay tắt +12 ô\n• Ô ⭐ an toàn không bị đá; cả 4 quân vào trung tâm là thắng!"
        ),
        buttons: [{ text: t("明白了", "Đã hiểu"), cls: "m-btn-green", onClick: ui.closeModal }],
      });
    };

    state.canvas.addEventListener("pointerdown", onCanvasTap);
    resizeCanvas();
    requestAnimationFrame(resizeCanvas);
  }

  function resizeCanvas() {
    const wrap = document.getElementById("ludo-board-wrap");
    if (!wrap || !state.canvas) return;
    const rect = wrap.getBoundingClientRect();
    const maxW = Math.min(rect.width - 8, (window.innerWidth || 412) - 28);
    const maxH = rect.height - 8;
    const size = Math.max(220, Math.floor(Math.min(maxW, maxH, 420)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.boardPx = size;
    state.cellPx = size / 15;
    state.canvas.style.width = `${size}px`;
    state.canvas.style.height = `${size}px`;
    state.canvas.width = Math.round(size * dpr);
    state.canvas.height = Math.round(size * dpr);
    state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function onCanvasTap(ev) {
    if (!state.active || state.phase !== "CHOOSE") return;
    const player = getActivePlayer();
    if (!canLocalControl(player)) return;
    const rect = state.canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;

    let picked = -1;
    let bestDist = 9999;
    state.tokenDrawCoords.forEach((item) => {
      if (item.playerId !== player.id) return;
      if (!state.validTokenIds.includes(item.tokenIdx)) return;
      const d = Math.hypot(x - item.x, y - item.y);
      if (d <= Math.max(26, item.r * 1.9) && d < bestDist) {
        bestDist = d;
        picked = item.tokenIdx;
      }
    });
    if (picked >= 0) executeMove(picked, false);
  }

  function updateUI() {
    if (!state.active) return;
    const seatsEl = document.getElementById("ludo-seats");
    const statusEl = document.getElementById("ludo-status");
    const rollBtn = document.getElementById("ludo-roll-btn");
    const cur = getActivePlayer();

    if (seatsEl) {
      seatsEl.className = `ludo-seats-grid${state.playerCount === 4 ? " four-p" : ""}`;
      seatsEl.innerHTML = state.players
        .map((p) => {
          const def = getDef(p.id);
          const homeCnt = p.tokens.filter((x) => x >= 56).length;
          const isCur = cur && cur.id === p.id;
          const imgHtml =
            def.skinPid >= 0
              ? `<img src="${getSkinSrc(def.skinPid)}" alt="${def.zh}" />`
              : `<div style="width:30px;height:30px;border-radius:50%;border:2px solid #6d3b1e;background:${def.light};display:flex;align-items:center;justify-content:center;font-size:17px;flex-shrink:0;">${def.emoji}</div>`;
          return `
            <div class="arc-seat${isCur ? " active" : ""}" style="border-color:${isCur ? def.color : "#6d3b1e"};">
              ${imgHtml}
              <div class="arc-seat-info">
                <div class="arc-seat-name">${def.emoji} ${tShort(def.zh, def.vi)}</div>
                <div class="arc-seat-sub">${tShort(`到家 ${homeCnt}/4`, `Đích ${homeCnt}/4`)}</div>
              </div>
            </div>
          `;
        })
        .join("");
    }

    if (statusEl) statusEl.textContent = state.statusText;
    if (rollBtn) {
      const canRoll = state.phase === "ROLL" && state.winnerId === null && canLocalControl(cur);
      rollBtn.disabled = !canRoll;
      const curDef = cur ? getDef(cur.id) : LUDO_PLAYER_DEFS[0];
      rollBtn.textContent = canRoll
        ? t(`🎲 ${curDef.zh} 掷骰子`, `🎲 ${curDef.vi} tung`)
        : state.phase === "CHOOSE" && canLocalControl(cur)
          ? t("👆 点棋盘发光水豚", "👆 Chạm quân phát sáng")
          : t(`等待 ${curDef.zh}…`, `Chờ ${curDef.vi}...`);
    }
  }

  function drawBoard(now) {
    const ctx = state.ctx;
    if (!ctx) return;
    const S = state.boardPx;
    const C = state.cellPx;

    // Warm cream storybook backdrop (Colab illustrated bg_ludo.webp!)
    const bgLudo = getArcadeImg("bg_ludo");
    if (bgLudo && bgLudo.complete && bgLudo.naturalWidth > 0) {
      ctx.drawImage(bgLudo, 0, 0, S, S);
      ctx.fillStyle = "rgba(255, 249, 237, 0.36)";
      ctx.fillRect(0, 0, S, S);
    } else {
      ctx.fillStyle = "#fff9ed";
      ctx.fillRect(0, 0, S, S);
    }

    // 1. Draw 4 Corner Yards
    LUDO_PLAYER_DEFS.forEach((def) => {
      const [bx, by, bw, bh] = def.yardBox;
      ctx.fillStyle = def.light;
      ctx.fillRect(bx * C, by * C, bw * C, bh * C);
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 2;
      ctx.strokeRect(bx * C + 1, by * C + 1, bw * C - 2, bh * C - 2);

      // Inner cozy cream pad
      ctx.fillStyle = "#fffdf7";
      ctx.beginPath();
      ctx.roundRect((bx + 0.65) * C, (by + 0.65) * C, (bw - 1.3) * C, (bh - 1.3) * C, 12);
      ctx.fill();
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // 4 Hangar pads
      def.yard.forEach(([yx, yy]) => {
        ctx.beginPath();
        ctx.arc((yx + 0.5) * C, (yy + 0.5) * C, C * 0.52, 0, Math.PI * 2);
        ctx.fillStyle = def.light;
        ctx.fill();
        ctx.strokeStyle = def.color;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      });
    });

    // 2. Draw 52 Outer Track Cells
    LUDO_TRACK.forEach(([gx, gy], idx) => {
      const x = gx * C;
      const y = gy * C;
      const slotColor = LUDO_SLOT_COLORS[idx % 4];
      const isSafe = LUDO_SAFE_TRACK_SET.has(idx);

      ctx.fillStyle = isSafe ? slotColor : "#fffdf7";
      ctx.fillRect(x, y, C, C);

      // Soft colored tint strip on regular tiles so same-color jumps are visually intuitive!
      if (!isSafe) {
        ctx.fillStyle = slotColor;
        ctx.globalAlpha = 0.32;
        ctx.fillRect(x + 1.5, y + 1.5, C - 3, C - 3);
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = "rgba(109, 59, 30, 0.42)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, C, C);

      // Safe star / start indicator
      if (isSafe) {
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold ${Math.round(C * 0.56)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const isStart = idx === 0 || idx === 13 || idx === 26 || idx === 39;
        ctx.fillText(isStart ? "🛫" : "⭐", x + C * 0.5, y + C * 0.53);
      }

      // Super flight markers (progress === 16 for each player: 16, 29, 42, 3)
      if (idx === 16 || idx === 29 || idx === 42 || idx === 3) {
        ctx.fillStyle = "#0277bd";
        ctx.font = `bold ${Math.round(C * 0.5)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("✈️", x + C * 0.5, y + C * 0.53);
      }
    });

    // 3. Draw 4 Colored Home Stretches
    LUDO_PLAYER_DEFS.forEach((def) => {
      def.homeStretch.forEach(([gx, gy]) => {
        ctx.fillStyle = def.color;
        ctx.globalAlpha = 0.78;
        ctx.fillRect(gx * C, gy * C, C, C);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#fffdf7";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(gx * C + 0.6, gy * C + 0.6, C - 1.2, C - 1.2);
      });
    });

    // 4. Center 3x3 Golden Victory Star
    const cx0 = 6 * C;
    const cy0 = 6 * C;
    const cs = 3 * C;
    const midX = 7.5 * C;
    const midY = 7.5 * C;
    const tris = [
      { pts: [[cx0, cy0 + cs], [cx0 + cs, cy0 + cs], [midX, midY]], col: LUDO_PLAYER_DEFS[0].color },
      { pts: [[cx0, cy0], [cx0 + cs, cy0], [midX, midY]], col: LUDO_PLAYER_DEFS[1].color },
      { pts: [[cx0, cy0], [cx0, cy0 + cs], [midX, midY]], col: LUDO_PLAYER_DEFS[2].color },
      { pts: [[cx0 + cs, cy0], [cx0 + cs, cy0 + cs], [midX, midY]], col: LUDO_PLAYER_DEFS[3].color },
    ];
    tris.forEach((tr) => {
      ctx.beginPath();
      ctx.moveTo(tr.pts[0][0], tr.pts[0][1]);
      ctx.lineTo(tr.pts[1][0], tr.pts[1][1]);
      ctx.lineTo(tr.pts[2][0], tr.pts[2][1]);
      ctx.closePath();
      ctx.fillStyle = tr.col;
      ctx.fill();
      ctx.strokeStyle = "#fffdf7";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.arc(midX, midY, C * 0.68, 0, Math.PI * 2);
    ctx.fillStyle = "#ffca28";
    ctx.fill();
    ctx.strokeStyle = "#6d3b1e";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = `bold ${Math.round(C * 0.8)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👑", midX, midY + 1);

    // 5. Group tokens by coordinate so stacked tokens offset nicely
    const coordGroups = new Map();
    state.players.forEach((p) => {
      p.tokens.forEach((prog, tIdx) => {
        const [gx, gy] = getTokenGridCoord(p.id, tIdx, prog);
        const key = `${gx.toFixed(1)},${gy.toFixed(1)}`;
        if (!coordGroups.has(key)) coordGroups.set(key, []);
        coordGroups.get(key).push({ player: p, tokenIdx: tIdx, prog, gx, gy });
      });
    });

    state.tokenDrawCoords = [];
    const curPlayer = getActivePlayer();
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.01);

    coordGroups.forEach((list) => {
      list.forEach((item, stackIdx) => {
        const { player, tokenIdx, gx, gy } = item;
        const def = getDef(player.id);
        const isSelectable =
          state.phase === "CHOOSE" &&
          curPlayer &&
          curPlayer.id === player.id &&
          state.validTokenIds.includes(tokenIdx) &&
          canLocalControl(player);

        let ox = 0;
        let oy = 0;
        if (list.length > 1) {
          const ang = (stackIdx / list.length) * Math.PI * 2;
          ox = Math.cos(ang) * C * 0.24;
          oy = Math.sin(ang) * C * 0.24;
        }
        const cx = (gx + 0.5) * C + ox;
        const cy = (gy + 0.5) * C + oy - (isSelectable ? pulse * 3.5 : 0);
        const r = C * (list.length > 1 ? 0.42 : 0.48);

        state.tokenDrawCoords.push({ playerId: player.id, tokenIdx, x: cx, y: cy, r });

        // Selectable glowing halo
        if (isSelectable) {
          ctx.beginPath();
          ctx.arc(cx, cy, r + 3.5 + pulse * 3, 0, Math.PI * 2);
          ctx.strokeStyle = "#ffeb3b";
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        // Token base shadow + colored rim
        ctx.beginPath();
        ctx.arc(cx, cy + 2, r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = "#fffef8";
        ctx.fill();
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = def.color;
        ctx.stroke();

        // Draw character figurine head inside token!
        const sprite = def.skinPid >= 0 ? getSkinSprite(def.skinPid) : null;
        if (sprite && sprite.complete && sprite.naturalWidth > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
          ctx.clip();
          const sw = sprite.naturalWidth;
          const sh = sprite.naturalHeight;
          ctx.drawImage(sprite, sw * 0.14, sh * 0.04, sw * 0.72, sh * 0.62, cx - r + 1, cy - r + 1, (r - 1) * 2, (r - 1) * 2);
          ctx.restore();
        } else {
          ctx.font = `bold ${Math.round(r * 1.15)}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(def.emoji, cx, cy + 1);
        }
      });
    });

    // 6. Floating burst labels
    state.burstEffects = state.burstEffects.filter((b) => now - b.born < 1200);
    state.burstEffects.forEach((b) => {
      const p = (now - b.born) / 1200;
      const bx = (b.gx + 0.5) * C;
      const by = (b.gy + 0.5) * C - p * 34;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.font = "900 13px sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#fff";
      ctx.strokeText(b.text, bx, by);
      ctx.fillStyle = b.color;
      ctx.fillText(b.text, bx, by);
      ctx.restore();
    });
  }

  function startLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const tick = (now) => {
      if (!state.active) return;
      drawBoard(now);
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function enter({ playerCount = 2 } = {}) {
    clearTimers();
    state.active = true;
    buildNewMatch(playerCount);
    mountDOM();
    sound.playBgm("arcade");
    updateUI();
    startLoop();
    if (net.mode === "online" && net.role === 0) sendSync("SYNC_FULL");
    scheduleAiIfNeeded();
  }

  function enterAsGuest() {
    clearTimers();
    state.active = true;
    buildNewMatch(2);
    state.statusText = t("正在同步房主飞行棋棋盘…", "Đang đồng bộ bàn cờ...");
    mountDOM();
    sound.playBgm("arcade");
    updateUI();
    startLoop();
  }

  function exit() {
    clearTimers();
    state.active = false;
    window.removeEventListener("resize", resizeCanvas);
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "ludo") return;
    if (data.eventType === "LUDO_ROLL" && data.extra?.roll) {
      rollDice(true, data.extra.roll);
      return;
    }
    if (data.players) {
      state.playerCount = data.playerCount || 2;
      state.players = data.players.map((p) => ({ id: p.id, isAi: !!p.isAi, tokens: [...p.tokens] }));
      state.turnIdx = data.turnIdx || 0;
      state.phase = data.phase || "ROLL";
      state.diceVal = data.diceVal || 0;
      state.consecutiveSixes = data.consecutiveSixes || 0;
      state.validTokenIds = Array.isArray(data.validTokenIds) ? [...data.validTokenIds] : [];
      state.statusText = data.statusText || "";
      state.winnerId = typeof data.winnerId === "number" ? data.winnerId : null;
      const badge = document.getElementById("ludo-dice-badge");
      if (badge && state.diceVal) badge.textContent = LUDO_DICE_FACES[state.diceVal] || "🎲";
      if (data.extra?.toast) ui.showToast(data.extra.toast);
      updateUI();
      if (state.winnerId !== null) {
        sound.playWin();
        showWinModal(state.winnerId);
      } else {
        scheduleAiIfNeeded();
      }
    }
  }

  window.addEventListener("resize", () => {
    if (state.active) resizeCanvas();
  });

  return {
    state,
    enter,
    enterAsGuest,
    exit,
    render: updateUI,
    syncFull: () => sendSync("SYNC_FULL"),
    handleRemoteMessage,
  };
}
