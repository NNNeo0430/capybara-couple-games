// Capybara Gomoku (水豚五子棋 • Cờ Caro Capybara v22 Wave 2)
// Zen Luxury Kaya Wood Goban, Dual-Layer Ink/Jade Ripples, Zero-Blur 3-Layer Golden Five-in-a-Row Beam,
// Non-Blocking Retractable Undo Ghosts, Unified Coronation Settlement & Non-Blocking Online Sync Queue.
import { t, tShort, prefersReducedMotion } from "../i18n.js?v=23";
import { checkGomokuFive } from "../core/rules.js?v=23";
import { createAnimationSyncQueue } from "../core/sync_queue.js?v=23";
import { sound } from "../audio.js?v=23";
import { net } from "../network.js?v=23";
import { getSkinSprite, getSkinSrc, getArcadeImg } from "../skins.js?v=23";
import {
  celebrateVictory,
  showUnifiedSettlement,
  dismissUnifiedSettlement,
  spawnFloatingBadge,
} from "../fx.js?v=23";

const GMK_N = 15;
const GMK_STARS = [
  [3, 3], [3, 11], [7, 7], [11, 3], [11, 11],
];

const DROP_ANIM_MS = 260;
const RIPPLE_LIFE_MS = 700;
const WIN_BEAM_MS = 680;
const WIN_LEAD_IN_MS = 740;
const MAX_RIPPLES = 16;
const MAX_PLACE_SPARKS = 48;
const MAX_WIN_SPARKS = 90;
const MAX_UNDO_GHOSTS = 12;

export function createGomokuEngine(ui) {
  const syncQueue = createAnimationSyncQueue({ maxQueue: 24, maxSeen: 200 });

  const state = {
    active: false,
    vsAi: false,
    board: [],
    history: [],        // [{ r, c, player, born }]
    firstPlayer: 0,
    turn: 0,
    winnerId: null,
    resultRecorded: false,
    winLine: [],
    winBorn: 0,
    winBeamForcedDone: false,
    winLeadActive: false,
    settlementLaunched: false,
    seriesScore: [0, 0],
    precisionMode: false,
    previewCell: null,
    statusText: "",

    // Match telemetry (presentation & unified settlement stats)
    matchStartMs: 0,
    undoCount: 0,
    sessionGen: 0,
    matchGen: 0,

    // High-Craft Zero-Blur Canvas FX
    ripples: [],        // [{ r, c, isBlack, born }]
    placeSparks: [],    // [{ x, y, vx, vy, col, r, born, life, shape, rot, vRot }]
    undoGhostAnims: [], // [{ r, c, player, isBlack, born, duration }]
    petals: [],         // ambient drifting sakura petals
    winSparks: [],      // celebratory sakura petals & gold leaf shavings
    lastBeamSparkMs: 0,

    canvas: null,
    ctx: null,
    boardPx: 340,
    dpr: 1,
    padPx: 18,
    stepPx: 22,
    rafId: null,
    aiTimer: null,
    winLeadTimer: null,
    timers: [],
    orientTimer: null,
  };

  // Cached DOM references (avoids rebuilding header images on every move)
  const dom = {
    stage: null,
    header: null,
    seat0: null,
    seat1: null,
    img0: null,
    img1: null,
    name0: null,
    name1: null,
    sub0: null,
    sub1: null,
    scorePill: null,
    statusEl: null,
    frameEl: null,
    precBtn: null,
    confirmBtn: null,
    undoBtn: null,
    restartBtn: null,
    chatBtn: null,
  };

  let lastScoreKey = "";
  let scorePopFlip = false;

  // Offscreen static Kaya board & stone sprite caches for steady 60fps
  let staticBoardCanvas = null;
  let staticBoardKey = "";
  const stoneSpriteCache = new Map();

  function later(fn, ms, expectedMatchGen = state.matchGen) {
    const id = setTimeout(() => {
      state.timers = state.timers.filter((x) => x !== id);
      if (state.active && state.matchGen === expectedMatchGen) fn();
    }, ms);
    state.timers.push(id);
    return id;
  }

  function clearPendingTimers() {
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    if (state.winLeadTimer) { clearTimeout(state.winLeadTimer); state.winLeadTimer = null; }
    if (state.orientTimer) { clearTimeout(state.orientTimer); state.orientTimer = null; }
    state.winLeadActive = false;
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
  }

  function clearTimers({ resetQueue = false } = {}) {
    clearPendingTimers();
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    if (resetQueue) syncQueue.reset();
  }

  function clearOffscreenCaches() {
    staticBoardCanvas = null;
    staticBoardKey = "";
    stoneSpriteCache.clear();
  }

  function resetDomRefs() {
    Object.keys(dom).forEach((k) => { dom[k] = null; });
    lastScoreKey = "";
  }

  function formatDuration(ms) {
    const totalSec = Math.max(1, Math.round((Number(ms) || 0) / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  }

  function initPetals() {
    state.petals = Array.from({ length: 7 }, (_, i) => ({
      x: Math.random() * 380,
      y: Math.random() * 380,
      vx: 0.16 + Math.random() * 0.22,
      vy: 0.22 + Math.random() * 0.24,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.025,
      size: 3.5 + (i % 3) * 1.4,
    }));
  }

  function syncFrameClasses() {
    if (!dom.frameEl) return;
    dom.frameEl.classList.toggle("gmk-win-glow", state.winnerId === 0 || state.winnerId === 1);
    dom.frameEl.classList.toggle("gmk-skip-ready", Boolean(state.winLeadActive));
  }

  function resetBoard(keepScores = true) {
    state.matchGen += 1;
    clearPendingTimers();
    dismissUnifiedSettlement();
    state.board = Array.from({ length: GMK_N }, () => Array(GMK_N).fill(-1));
    state.history = [];
    state.turn = state.firstPlayer;
    state.winnerId = null;
    state.resultRecorded = false;
    state.winLine = [];
    state.winBorn = 0;
    state.winBeamForcedDone = false;
    state.winLeadActive = false;
    state.settlementLaunched = false;
    state.previewCell = null;
    state.ripples = [];
    state.placeSparks = [];
    state.undoGhostAnims = [];
    state.winSparks = [];
    state.lastBeamSparkMs = 0;
    state.matchStartMs = performance.now();
    state.undoCount = 0;
    if (!keepScores) state.seriesScore = [0, 0];
    syncFrameClasses();
    updateStatusLabel();
  }

  function playerLabel(pid) {
    if (pid === 0) return tShort("噜噜", "Lulu");
    return state.vsAi ? tShort("水豚 AI", "Capy AI") : tShort("噜妹", "Lumei");
  }

  function canLocalAct() {
    if (state.winnerId !== null) return false;
    if (state.vsAi && state.turn === 1) return false;
    if (net.mode === "online" && net.role !== state.turn) return false;
    return true;
  }

  function updateStatusLabel() {
    if (state.winnerId !== null) {
      if (state.winnerId === -1) {
        state.statusText = t("🤝 平局！棋逢对手～", "🤝 Hòa cờ!");
      } else {
        state.statusText = t(`🏆 ${playerLabel(state.winnerId)} 五子连珠获胜！`, `🏆 ${playerLabel(state.winnerId)} chiến thắng!`);
      }
      return;
    }
    const stoneTag = state.turn === state.firstPlayer ? "⚫" : "⚪";
    state.statusText = t(
      `${stoneTag} 轮到 ${playerLabel(state.turn)} 落子（第 ${state.history.length + 1} 手）`,
      `${stoneTag} Lượt của ${playerLabel(state.turn)} (Nước ${state.history.length + 1})`
    );
  }

  function checkFive(r, c, pid) {
    return checkGomokuFive(state.board, r, c, pid);
  }

  function spawnPlaceSparks(r, c, isBlack, now) {
    if (prefersReducedMotion()) return;
    const cx = state.padPx + c * state.stepPx;
    const cy = state.padPx + r * state.stepPx;
    const palette = isBlack
      ? ["#ffd54f", "#ffab40", "#fff8e1", "#d49b54"]
      : ["#f48fb1", "#f8bbd0", "#ffffff", "#ffe082"];
    const count = 8;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.48;
      const spd = 0.65 + Math.random() * 1.15;
      const offset = Math.max(4, state.stepPx * 0.24);
      state.placeSparks.push({
        x: cx + Math.cos(ang) * offset,
        y: cy + Math.sin(ang) * offset,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.15,
        col: palette[i % palette.length],
        r: 1.5 + Math.random() * 1.4,
        born: now,
        life: 360 + Math.random() * 170,
        shape: i % 2 === 0 ? "diamond" : "dot",
        rot: ang,
        vRot: (Math.random() - 0.5) * 0.14,
      });
    }
    if (state.placeSparks.length > MAX_PLACE_SPARKS) {
      state.placeSparks.splice(0, state.placeSparks.length - MAX_PLACE_SPARKS);
    }
  }

  function spawnUndoSparks(r, c, isBlack, bornMs) {
    if (prefersReducedMotion()) return;
    const cx = state.padPx + c * state.stepPx;
    const cy = state.padPx + r * state.stepPx;
    const palette = isBlack
      ? ["#ffd54f", "#ffe082", "#f8bbd0"]
      : ["#f48fb1", "#fce4ec", "#ffd54f"];
    const count = 6;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const spd = 0.4 + Math.random() * 0.7;
      state.placeSparks.push({
        x: cx + Math.cos(ang) * 4,
        y: cy + Math.sin(ang) * 4,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.55,
        col: palette[i % palette.length],
        r: 2.0 + Math.random() * 1.4,
        born: bornMs,
        life: 400 + Math.random() * 180,
        shape: i % 2 === 0 ? "petal" : "dot",
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.12,
      });
    }
    if (state.placeSparks.length > MAX_PLACE_SPARKS) {
      state.placeSparks.splice(0, state.placeSparks.length - MAX_PLACE_SPARKS);
    }
  }

  function spawnVictoryConfetti(cells) {
    if (prefersReducedMotion()) return;
    const now = performance.now();
    const goldCols = ["#ffca28", "#ffd54f", "#fff59d", "#ffab40"];
    const petalCols = ["#f48fb1", "#ff80ab", "#f8bbd0", "#fce4ec"];
    cells.forEach(([r, c], cellIdx) => {
      const cx = state.padPx + c * state.stepPx;
      const cy = state.padPx + r * state.stepPx;
      const stagger = cellIdx * 75;
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + Math.random() * 0.45;
        const spd = 0.9 + Math.random() * 2.1;
        const isPetal = i % 3 === 0;
        state.winSparks.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - (isPetal ? 0.85 : 0.65),
          col: isPetal ? petalCols[i % petalCols.length] : goldCols[i % goldCols.length],
          r: isPetal ? 3.2 + Math.random() * 1.8 : 2.2 + Math.random() * 1.8,
          born: now + stagger,
          life: 1050 + Math.random() * 480,
          shape: isPetal ? "petal" : (i % 2 === 0 ? "diamond" : "dot"),
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.16,
          gravity: isPetal ? 0.028 : 0.052,
        });
      }
    });
    if (state.winSparks.length > MAX_WIN_SPARKS) {
      state.winSparks.splice(0, state.winSparks.length - MAX_WIN_SPARKS);
    }
  }

  function spawnBeamTipSpark(x, y, now) {
    if (prefersReducedMotion()) return;
    if (now - state.lastBeamSparkMs < 28 || state.winSparks.length >= MAX_WIN_SPARKS) return;
    state.lastBeamSparkMs = now;
    const ang = Math.random() * Math.PI * 2;
    const spd = 0.5 + Math.random() * 1.1;
    state.winSparks.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 0.3,
      col: Math.random() > 0.35 ? "#ffd54f" : "#fffde7",
      r: 2.0 + Math.random() * 1.5,
      born: now,
      life: 480 + Math.random() * 240,
      shape: "diamond",
      rot: ang,
      vRot: (Math.random() - 0.5) * 0.18,
      gravity: 0.03,
    });
  }

  function launchSettlement(winnerId, expectedMatchGen) {
    if (!state.active || state.matchGen !== expectedMatchGen || state.winnerId !== winnerId || state.settlementLaunched) {
      return;
    }
    state.settlementLaunched = true;
    state.winLeadActive = false;
    if (state.winLeadTimer) {
      clearTimeout(state.winLeadTimer);
      state.winLeadTimer = null;
    }
    syncFrameClasses();

    const moves = state.history.length;
    const elapsedText = formatDuration(performance.now() - (state.matchStartMs || performance.now()));
    const undoText = String(state.undoCount);
    const stageContainer = dom.stage || document.getElementById("arcade-stage");

    if (winnerId === -1) {
      const drawTitle = t("🤝 难分伯仲 · 满盘和棋！", "🤝 Hòa cờ kín bàn!");
      celebrateVictory({ title: drawTitle, color: "#ffca28", intensity: "light" });
      void showUnifiedSettlement({
        container: stageContainer,
        badge: "🤝",
        title: drawTitle,
        subtitle: t("225 格棋盘落满，旗鼓相当！", "Kín cả 225 ô, kỳ phùng địch thủ!"),
        accentColor: "#ffca28",
        stats: [
          {
            label: t("系列赛比分", "Tỷ số loạt đấu"),
            value: `${tShort("噜噜", "Lulu")} ${state.seriesScore[0]} : ${state.seriesScore[1]} ${playerLabel(1)}`,
            highlight: true,
          },
          {
            label: t("总步数 / 用时", "Tổng nước / Thời gian"),
            value: `${moves} · ${elapsedText}`,
          },
          {
            label: t("悔棋次数", "Số lần đi lại"),
            value: undoText,
          },
        ],
        autoCloseMs: 2600,
        skipHint: t("轻点跳过查看结算", "Chạm để xem kết quả"),
        onClose: () => {
          if (state.active && state.matchGen === expectedMatchGen && state.winnerId === -1) {
            showWinModal(-1);
          }
        },
      });
      return;
    }

    const isWinnerBlack = winnerId === state.firstPlayer;
    const accentColor = winnerId === 0 ? "#ff8f00" : "#ec407a";
    const winTitle = t(
      `🏆 ${playerLabel(winnerId)} 五子连珠获胜！`,
      `🏆 ${playerLabel(winnerId)} thắng 5 liên tiếp!`
    );
    const campBadge = isWinnerBlack
      ? t("⚫ 黑方先手 · 五子连珠", "⚫ Quân Đen (Đi trước) · 5 quân liên tiếp")
      : t("⚪ 白方后手 · 五子连珠", "⚪ Quân Trắng (Đi sau) · 5 quân liên tiếp");

    celebrateVictory({ title: winTitle, color: accentColor, intensity: "grand" });
    void showUnifiedSettlement({
      container: stageContainer,
      badge: "👑",
      title: winTitle,
      subtitle: campBadge,
      winnerAvatar: getSkinSrc(winnerId),
      winnerName: playerLabel(winnerId),
      accentColor,
      stats: [
        {
          label: t("系列赛比分", "Tỷ số loạt đấu"),
          value: `${tShort("噜噜", "Lulu")} ${state.seriesScore[0]} : ${state.seriesScore[1]} ${playerLabel(1)}`,
          highlight: true,
        },
        {
          label: t("执子阵营", "Phe quân"),
          value: isWinnerBlack ? t("⚫ 黑棋", "⚫ Quân Đen") : t("⚪ 白棋", "⚪ Quân Trắng"),
        },
        {
          label: t("总步数 / 用时", "Tổng nước / Thời gian"),
          value: `${moves} · ${elapsedText}`,
        },
        {
          label: t("悔棋次数", "Số lần đi lại"),
          value: undoText,
        },
      ],
      autoCloseMs: 3000,
      skipHint: t("轻点跳过查看结算", "Chạm để xem kết quả"),
      onClose: () => {
        if (state.active && state.matchGen === expectedMatchGen && state.winnerId === winnerId) {
          showWinModal(winnerId);
        }
      },
    });
  }

  function scheduleWinLeadIn(winnerId, expectedMatchGen) {
    if (state.winLeadTimer) {
      clearTimeout(state.winLeadTimer);
      state.winLeadTimer = null;
    }
    const leadMs = prefersReducedMotion() ? 160 : WIN_LEAD_IN_MS;
    state.winLeadActive = true;
    syncFrameClasses();
    state.winLeadTimer = setTimeout(() => {
      state.winLeadTimer = null;
      launchSettlement(winnerId, expectedMatchGen);
    }, leadMs);
  }

  function skipWinLeadIn() {
    if (!state.active || state.winnerId === null || !state.winLeadActive) return;
    state.winBeamForcedDone = true;
    launchSettlement(state.winnerId, state.matchGen);
  }

  function placeStone(r, c, fromRemote = false, isAiMove = false) {
    if (!state.active || state.winnerId !== null) return;
    if (r < 0 || r >= GMK_N || c < 0 || c >= GMK_N) return;
    if (state.board[r][c] !== -1) return;
    if (!fromRemote && !isAiMove && !canLocalAct()) {
      ui.showToast(t("还没轮到你落子哦～", "Chưa đến lượt bạn!"));
      return;
    }

    const now = performance.now();
    const pid = state.turn;
    const isBlack = pid === state.firstPlayer;
    state.board[r][c] = pid;
    state.history.push({ r, c, player: pid, born: now });

    if (!prefersReducedMotion()) {
      state.ripples.push({ r, c, isBlack, born: now });
      if (state.ripples.length > MAX_RIPPLES) {
        state.ripples.splice(0, state.ripples.length - MAX_RIPPLES);
      }
      spawnPlaceSparks(r, c, isBlack, now);
    }

    state.previewCell = null;
    sound.playGomokuPlace(isBlack);

    const win = checkFive(r, c, pid);
    if (win) {
      const myGen = state.matchGen;
      state.winnerId = pid;
      state.winLine = win;
      state.winBorn = now;
      state.winBeamForcedDone = prefersReducedMotion();
      state.seriesScore[pid] = (state.seriesScore[pid] || 0) + 1;
      spawnVictoryConfetti(win);
      updateStatusLabel();
      sound.playGomokuWin();
      if (!state.resultRecorded) {
        state.resultRecorded = true;
        const moves = state.history.length;
        ui.recordResult?.({
          game: "gomoku",
          winner: pid,
          scores: [...state.seriesScore],
          isAi: state.vsAi && pid === 1,
          meta: {
            moves,
            vsAi: state.vsAi,
            summaryZh: `第 ${moves} 手五子连珠 (${state.seriesScore[0]}:${state.seriesScore[1]})`,
            summaryVi: `Thắng ở nước ${moves} (${state.seriesScore[0]}:${state.seriesScore[1]})`,
          },
        });
      }
      syncFrameClasses();
      updateUI();
      if (!fromRemote) net.send({ gameType: "gomoku", eventType: "GMK_MOVE", r, c, player: pid });
      scheduleWinLeadIn(pid, myGen);
      return;
    }

    if (state.history.length >= GMK_N * GMK_N) {
      const myGen = state.matchGen;
      state.winnerId = -1;
      updateStatusLabel();
      if (!state.resultRecorded) {
        state.resultRecorded = true;
        ui.recordResult?.({
          game: "gomoku",
          winner: -1,
          scores: [...state.seriesScore],
          isAi: state.vsAi,
          meta: {
            moves: state.history.length,
            summaryZh: "棋逢对手 · 满盘平局",
            summaryVi: "Hòa cờ kín bàn",
          },
        });
      }
      syncFrameClasses();
      updateUI();
      if (!fromRemote) net.send({ gameType: "gomoku", eventType: "GMK_MOVE", r, c, player: pid });
      later(() => launchSettlement(-1, myGen), prefersReducedMotion() ? 120 : 320, myGen);
      return;
    }

    state.turn = 1 - pid;
    updateStatusLabel();
    updateUI();
    if (!fromRemote) net.send({ gameType: "gomoku", eventType: "GMK_MOVE", r, c, player: pid });

    if (state.vsAi && state.turn === 1 && state.winnerId === null) {
      state.aiTimer = setTimeout(playAiMove, 460);
    }
  }

  function undoMove(fromRemote = false) {
    if (!state.active || state.winnerId !== null || state.history.length === 0) return;
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }

    const popped = [];
    if (state.vsAi && !fromRemote) {
      const popCount = state.turn === 0 && state.history.length >= 2 ? 2 : 1;
      for (let i = 0; i < popCount; i++) {
        const last = state.history.pop();
        if (last) {
          state.board[last.r][last.c] = -1;
          popped.push(last);
        }
      }
      state.turn = 0;
    } else {
      const last = state.history[state.history.length - 1];
      if (!fromRemote && net.mode === "online" && last.player !== net.role) {
        ui.showToast(t("只能撤回自己刚刚下的那一步哦～", "Chỉ có thể hoàn tác nước bạn vừa đi!"));
        return;
      }
      state.history.pop();
      state.board[last.r][last.c] = -1;
      state.turn = last.player;
      popped.push(last);
    }

    if (popped.length === 0) return;

    state.undoCount += 1;
    state.previewCell = null;

    // Pure visual undo ghosts — never block immediate next placement
    const now = performance.now();
    const reduced = prefersReducedMotion();
    popped.forEach((m, idx) => {
      const isBlack = m.player === state.firstPlayer;
      const bornMs = now + (reduced ? 0 : idx * 90);
      state.undoGhostAnims.push({
        r: m.r,
        c: m.c,
        player: m.player,
        isBlack,
        born: bornMs,
        duration: reduced ? 120 : 360,
      });
      spawnUndoSparks(m.r, m.c, isBlack, bornMs);
    });
    if (state.undoGhostAnims.length > MAX_UNDO_GHOSTS) {
      state.undoGhostAnims.splice(0, state.undoGhostAnims.length - MAX_UNDO_GHOSTS);
    }

    sound.playGomokuUndo();

    const primary = popped[popped.length - 1] || popped[0];
    const badgeHost = dom.frameEl || document.querySelector(".gmk-wooden-frame");
    if (badgeHost && primary && state.boardPx > 0) {
      const rawX = ((state.padPx + primary.c * state.stepPx) / state.boardPx) * 100;
      const rawY = ((state.padPx + primary.r * state.stepPx) / state.boardPx) * 100;
      const bx = Math.max(18, Math.min(82, rawX));
      const by = Math.max(14, Math.min(84, rawY));
      spawnFloatingBadge(badgeHost, {
        x: `${bx.toFixed(1)}%`,
        y: `${by.toFixed(1)}%`,
        text: tShort("↩ 悔棋", "↩ Đi lại"),
        color: primary.player === state.firstPlayer ? "#ff8f00" : "#ec407a",
        scale: 1,
      });
    }

    updateStatusLabel();
    updateUI();
    if (!fromRemote) {
      ui.showToast(t("🙏 撒娇悔棋成功！重新落子吧～", "🙏 Đã đi lại 1 nước!"));
      net.send({ gameType: "gomoku", eventType: "GMK_UNDO" });
    } else {
      ui.showToast(t("🙏 对方撤回了一步棋！", "🙏 Đối phương đã hoàn tác 1 nước!"));
    }
  }

  function evalPoint(r, c, pid) {
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    let total = 0;
    for (const [dr, dc] of dirs) {
      let cnt = 1;
      let openEnds = 0;
      for (const sign of [-1, 1]) {
        let nr = r + dr * sign;
        let nc = c + dc * sign;
        while (nr >= 0 && nr < GMK_N && nc >= 0 && nc < GMK_N && state.board[nr][nc] === pid) {
          cnt += 1;
          nr += dr * sign;
          nc += dc * sign;
        }
        if (nr >= 0 && nr < GMK_N && nc >= 0 && nc < GMK_N && state.board[nr][nc] === -1) openEnds += 1;
      }
      if (cnt >= 5) total += 1000000;
      else if (cnt === 4) total += openEnds === 2 ? 90000 : openEnds === 1 ? 14000 : 0;
      else if (cnt === 3) total += openEnds === 2 ? 12000 : openEnds === 1 ? 1200 : 0;
      else if (cnt === 2) total += openEnds === 2 ? 900 : openEnds === 1 ? 120 : 0;
      else if (openEnds === 2) total += 25;
    }
    return total;
  }

  function playAiMove() {
    if (!state.active || state.winnerId !== null || state.turn !== 1) return;
    if (state.history.length === 0) {
      placeStone(7, 7, false, true);
      return;
    }

    const candidates = [];
    for (let r = 0; r < GMK_N; r++) {
      for (let c = 0; c < GMK_N; c++) {
        if (state.board[r][c] !== -1) continue;
        let near = false;
        for (let dr = -2; dr <= 2 && !near; dr++) {
          for (let dc = -2; dc <= 2 && !near; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < GMK_N && cc >= 0 && cc < GMK_N && state.board[rr][cc] !== -1) near = true;
          }
        }
        if (!near) continue;
        const atk = evalPoint(r, c, 1);
        const def = evalPoint(r, c, 0);
        const centerBonus = 14 - (Math.abs(r - 7) + Math.abs(c - 7));
        candidates.push({ r, c, score: atk * 1.08 + def * 0.96 + centerBonus + Math.random() * 4 });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const pick = candidates[0] || { r: 7, c: 7 };
    placeStone(pick.r, pick.c, false, true);
  }

  function showWinModal(winnerId) {
    const isDraw = winnerId === -1;
    const moves = state.history.length;
    const elapsedText = formatDuration(performance.now() - (state.matchStartMs || performance.now()));
    const accentColor = winnerId === 0 ? "#ff8f00" : "#ec407a";
    const title = isDraw
      ? t("🤝 难分伯仲，本局平局！", "🤝 Hòa cờ!")
      : t(`🏆 ${playerLabel(winnerId)} 五子连珠大获全胜！`, `🏆 ${playerLabel(winnerId)} chiến thắng!`);
    const desc = t(
      `总比分：噜噜 ${state.seriesScore[0]} : ${state.seriesScore[1]} ${playerLabel(1)} · 共 ${moves} 手 · 用时 ${elapsedText} · 悔棋 ${state.undoCount} 次`,
      `Tỷ số: Lulu ${state.seriesScore[0]} : ${state.seriesScore[1]} ${playerLabel(1)} · ${moves} nước · ${elapsedText} · Đi lại ${state.undoCount}`
    );
    ui.openModal({
      ribbon: t("⚫⚪ 水豚五子棋结算", "⚫⚪ Kết quả Cờ Caro"),
      icon: isDraw ? "🤝" : "🏆",
      title,
      desc,
      celebrate: isDraw ? false : { color: accentColor, intensity: "normal" },
      buttons: [
        {
          text: t("🔄 再来一局", "🔄 Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            dismissUnifiedSettlement();
            ui.closeModal();
            restartWithFirstTurn(t("⚫⚪ 新一局开始！", "⚫⚪ Ván mới bắt đầu!"));
          },
        },
        {
          text: t("🏠 返回大厅", "🏠 Về sảnh"),
          cls: "m-btn-gray",
          onClick: () => {
            dismissUnifiedSettlement();
            ui.closeModal();
            ui.backToLobby();
          },
        },
      ],
    });
  }

  function sendSync(eventType, extra = {}) {
    if (net.mode !== "online") return;
    net.send({
      gameType: "gomoku",
      eventType,
      extra,
      firstPlayer: state.firstPlayer,
      turn: state.turn,
      winnerId: state.winnerId,
      winLine: state.winLine,
      seriesScore: [...state.seriesScore],
      history: state.history.map(({ r, c, player }) => ({ r, c, player })),
    });
  }

  function detachCanvasListeners() {
    if (state.canvas) {
      state.canvas.removeEventListener("pointerdown", onCanvasTap);
    }
  }

  function mountDOM() {
    detachCanvasListeners();
    resetDomRefs();
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    stage.innerHTML = `
      <div id="gmk-header" class="arc-header gmk-header">
        <div id="gmk-seat-0" class="arc-seat">
          <img id="gmk-img-0" src="${getSkinSrc(0)}" alt="${tShort("噜噜", "Lulu")}" decoding="async" />
          <div class="arc-seat-info">
            <div id="gmk-name-0" class="arc-seat-name"></div>
            <div id="gmk-sub-0" class="arc-seat-sub"></div>
          </div>
        </div>
        <div id="gmk-score-pill" class="gmk-score-pill">0 : 0</div>
        <div id="gmk-seat-1" class="arc-seat">
          <img id="gmk-img-1" src="${getSkinSrc(1)}" alt="${playerLabel(1)}" decoding="async" />
          <div class="arc-seat-info">
            <div id="gmk-name-1" class="arc-seat-name"></div>
            <div id="gmk-sub-1" class="arc-seat-sub"></div>
          </div>
        </div>
      </div>
      <div id="gmk-status" class="arc-status-pill" role="status" aria-live="polite"></div>
      <div id="gmk-board-wrap" class="arc-board-wrap">
        <div id="gmk-frame" class="gmk-wooden-frame">
          <canvas id="gmk-canvas" class="arc-canvas gmk-canvas"></canvas>
        </div>
      </div>
      <div class="arc-footer">
        <button type="button" id="gmk-undo" class="arc-btn m-btn-gold">${tShort("🙏 悔棋", "🙏 Đi lại")}</button>
        <button type="button" id="gmk-prec" class="arc-btn m-btn-teal" aria-pressed="false">${tShort("🎯 防误触:关", "🎯 Xác nhận:Tắt")}</button>
        <button type="button" id="gmk-confirm" class="arc-btn m-btn-green" style="display:none;">${tShort("✅ 确认落子", "✅ Đặt quân")}</button>
        <button type="button" id="gmk-restart" class="arc-btn arc-btn-sm m-btn-gray" aria-label="${t("重新开始一局", "Chơi lại ván mới")}">🔄</button>
        <button type="button" id="gmk-chat" class="arc-btn arc-btn-sm m-btn-pink" aria-label="${t("双语快捷喊话", "Tin nhắn nhanh song ngữ")}">💬</button>
      </div>
    `;

    dom.stage = stage;
    dom.header = document.getElementById("gmk-header");
    dom.seat0 = document.getElementById("gmk-seat-0");
    dom.seat1 = document.getElementById("gmk-seat-1");
    dom.img0 = document.getElementById("gmk-img-0");
    dom.img1 = document.getElementById("gmk-img-1");
    dom.name0 = document.getElementById("gmk-name-0");
    dom.name1 = document.getElementById("gmk-name-1");
    dom.sub0 = document.getElementById("gmk-sub-0");
    dom.sub1 = document.getElementById("gmk-sub-1");
    dom.scorePill = document.getElementById("gmk-score-pill");
    dom.statusEl = document.getElementById("gmk-status");
    dom.frameEl = document.getElementById("gmk-frame");
    dom.precBtn = document.getElementById("gmk-prec");
    dom.confirmBtn = document.getElementById("gmk-confirm");
    dom.undoBtn = document.getElementById("gmk-undo");
    dom.restartBtn = document.getElementById("gmk-restart");
    dom.chatBtn = document.getElementById("gmk-chat");

    state.canvas = document.getElementById("gmk-canvas");
    state.ctx = state.canvas.getContext("2d");
    state.canvas.addEventListener("pointerdown", onCanvasTap);

    dom.undoBtn.onclick = () => undoMove(false);
    dom.precBtn.onclick = () => {
      state.precisionMode = !state.precisionMode;
      state.previewCell = null;
      updateUI();
    };
    dom.confirmBtn.onclick = () => {
      if (state.previewCell) placeStone(state.previewCell.r, state.previewCell.c, false);
    };
    dom.restartBtn.onclick = () => {
      restartWithFirstTurn(t("⚫⚪ 已重开新一局！", "⚫⚪ Đã bắt đầu ván mới!"));
    };
    dom.chatBtn.onclick = () => window.app?.openQuickChatModal();

    resizeCanvas();
    requestAnimationFrame(resizeCanvas);
  }

  function resizeCanvas() {
    const wrap = document.getElementById("gmk-board-wrap");
    if (!wrap || !state.canvas) return;
    const rect = wrap.getBoundingClientRect();
    const maxW = Math.min(rect.width - 18, (window.innerWidth || 412) - 34);
    const maxH = rect.height - 18;
    const size = Math.max(220, Math.floor(Math.min(maxW, maxH, 412)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const changed = state.boardPx !== size || state.dpr !== dpr;
    state.boardPx = size;
    state.dpr = dpr;
    state.padPx = Math.round(size * 0.056);
    state.stepPx = (size - state.padPx * 2) / (GMK_N - 1);
    state.canvas.style.width = `${size}px`;
    state.canvas.style.height = `${size}px`;
    state.canvas.width = Math.round(size * dpr);
    state.canvas.height = Math.round(size * dpr);
    state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (changed) clearOffscreenCaches();
  }

  function onCanvasTap(ev) {
    if (!state.active) return;
    // Allow immediate tap-to-skip during the 5-in-a-row beam lead-in
    if (state.winnerId !== null && state.winLeadActive) {
      skipWinLeadIn();
      return;
    }
    if (!canLocalAct()) return;
    const rect = state.canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    const c = Math.round((x - state.padPx) / state.stepPx);
    const r = Math.round((y - state.padPx) / state.stepPx);
    if (r < 0 || r >= GMK_N || c < 0 || c >= GMK_N) return;
    if (state.board[r][c] !== -1) return;

    if (state.precisionMode) {
      if (state.previewCell && state.previewCell.r === r && state.previewCell.c === c) {
        placeStone(r, c, false);
      } else {
        state.previewCell = { r, c };
        sound.playTone(620, "sine", 0.06, 0, 0.08);
        updateUI();
      }
    } else {
      placeStone(r, c, false);
    }
  }

  function updateUI() {
    if (!state.active) return;
    updateStatusLabel();

    const p0Mark = state.firstPlayer === 0 ? tShort("⚫ 先手", "⚫ Đi trước") : tShort("⚪ 后手", "⚪ Đi sau");
    const p1Mark = state.firstPlayer === 1 ? tShort("⚫ 先手", "⚫ Đi trước") : tShort("⚪ 后手", "⚪ Đi sau");
    const p0Src = getSkinSrc(0);
    const p1Src = getSkinSrc(1);

    if (dom.seat0) {
      dom.seat0.classList.toggle("active", state.turn === 0 && state.winnerId === null);
      dom.seat0.classList.toggle("gmk-winner-seat", state.winnerId === 0);
    }
    if (dom.seat1) {
      dom.seat1.classList.toggle("active", state.turn === 1 && state.winnerId === null);
      dom.seat1.classList.toggle("gmk-winner-seat", state.winnerId === 1);
    }
    if (dom.img0 && dom.img0.getAttribute("src") !== p0Src) {
      dom.img0.src = p0Src;
    }
    if (dom.img1 && dom.img1.getAttribute("src") !== p1Src) {
      dom.img1.src = p1Src;
    }
    if (dom.img0) dom.img0.alt = tShort("噜噜", "Lulu");
    if (dom.img1) dom.img1.alt = playerLabel(1);
    if (dom.name0) dom.name0.textContent = `🧡 ${tShort("噜噜", "Lulu")}`;
    if (dom.name1) dom.name1.textContent = `💖 ${playerLabel(1)}`;
    if (dom.sub0) dom.sub0.textContent = p0Mark;
    if (dom.sub1) dom.sub1.textContent = p1Mark;

    if (dom.scorePill) {
      const nextScore = `${state.seriesScore[0]} : ${state.seriesScore[1]}`;
      dom.scorePill.textContent = nextScore;
      if (lastScoreKey && lastScoreKey !== nextScore && !prefersReducedMotion()) {
        scorePopFlip = !scorePopFlip;
        dom.scorePill.classList.remove("gmk-score-pop-a", "gmk-score-pop-b");
        dom.scorePill.classList.add(scorePopFlip ? "gmk-score-pop-a" : "gmk-score-pop-b");
      }
      lastScoreKey = nextScore;
    }

    if (dom.statusEl) {
      dom.statusEl.textContent = state.statusText;
      dom.statusEl.classList.toggle("gmk-status-win", state.winnerId === 0 || state.winnerId === 1);
    }
    if (dom.precBtn) {
      dom.precBtn.textContent = state.precisionMode
        ? tShort("🎯 防误触:开", "🎯 Xác nhận:Bật")
        : tShort("🎯 防误触:关", "🎯 Xác nhận:Tắt");
      dom.precBtn.setAttribute("aria-pressed", String(state.precisionMode));
    }
    if (dom.confirmBtn) {
      dom.confirmBtn.textContent = tShort("✅ 确认落子", "✅ Đặt quân");
      dom.confirmBtn.style.display = state.precisionMode && state.previewCell ? "inline-flex" : "none";
    }
    if (dom.undoBtn) {
      dom.undoBtn.textContent = tShort("🙏 悔棋", "🙏 Đi lại");
      dom.undoBtn.disabled = state.history.length === 0 || state.winnerId !== null;
    }
    if (dom.restartBtn) dom.restartBtn.setAttribute("aria-label", t("重新开始一局", "Chơi lại ván mới"));
    if (dom.chatBtn) dom.chatBtn.setAttribute("aria-label", t("双语快捷喊话", "Tin nhắn nhanh song ngữ"));
    syncFrameClasses();
  }

  // ==================== Offscreen Static Board & Stone Caches ====================

  function ensureStaticBoardCache() {
    const S = state.boardPx;
    const P = state.padPx;
    const D = state.stepPx;
    const dpr = state.dpr || 1;
    const bg = getArcadeImg("bg_gomoku");
    const bgReady = Boolean(bg && bg.complete && bg.naturalWidth > 0);
    const key = `${S}|${P}|${dpr}|${bgReady ? 1 : 0}`;
    if (staticBoardCanvas && staticBoardKey === key) return staticBoardCanvas;

    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(S * dpr));
    c.height = Math.max(1, Math.round(S * dpr));
    const bctx = c.getContext("2d");
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Heirloom Golden Kaya Wood Texture
    if (bgReady) {
      bctx.drawImage(bg, 0, 0, S, S);
      bctx.fillStyle = "rgba(248, 218, 162, 0.14)";
      bctx.fillRect(0, 0, S, S);
    } else {
      const grad = bctx.createLinearGradient(0, 0, S, S);
      grad.addColorStop(0, "#f5d79c");
      grad.addColorStop(1, "#d9a962");
      bctx.fillStyle = grad;
      bctx.fillRect(0, 0, S, S);
    }

    // Subtle warm sunlit bevel inset
    const vig = bctx.createRadialGradient(S * 0.45, S * 0.4, S * 0.2, S * 0.5, S * 0.5, S * 0.74);
    vig.addColorStop(0, "rgba(255, 250, 230, 0.08)");
    vig.addColorStop(1, "rgba(92, 48, 16, 0.18)");
    bctx.fillStyle = vig;
    bctx.fillRect(0, 0, S, S);

    // 2. Hand-Inked 15x15 Grid Lines
    bctx.strokeStyle = "rgba(68, 32, 12, 0.8)";
    bctx.lineWidth = 1.05;
    bctx.beginPath();
    for (let i = 0; i < GMK_N; i++) {
      const pos = P + i * D;
      bctx.moveTo(P, pos);
      bctx.lineTo(S - P, pos);
      bctx.moveTo(pos, P);
      bctx.lineTo(pos, S - P);
    }
    bctx.stroke();

    // Outer frame & fine gilt inner highlight
    bctx.strokeStyle = "rgba(68, 32, 12, 0.94)";
    bctx.lineWidth = 2.2;
    bctx.strokeRect(P - 3.5, P - 3.5, S - P * 2 + 7, S - P * 2 + 7);
    bctx.strokeStyle = "rgba(255, 232, 180, 0.34)";
    bctx.lineWidth = 0.8;
    bctx.strokeRect(P - 5, P - 5, S - P * 2 + 10, S - P * 2 + 10);

    // Polished brass/ink star points
    GMK_STARS.forEach(([sr, sc]) => {
      const sx = P + sc * D;
      const sy = P + sr * D;
      bctx.beginPath();
      bctx.arc(sx, sy, 3.4, 0, Math.PI * 2);
      bctx.fillStyle = "#3e1d0b";
      bctx.fill();
      bctx.beginPath();
      bctx.arc(sx - 0.8, sy - 0.8, 1.1, 0, Math.PI * 2);
      bctx.fillStyle = "rgba(255, 232, 180, 0.58)";
      bctx.fill();
    });

    staticBoardCanvas = c;
    staticBoardKey = key;
    return staticBoardCanvas;
  }

  function getStoneDiskSprite(r, pid, isBlack) {
    const dpr = state.dpr || 1;
    const sprite = getSkinSprite(pid);
    const spriteReady = Boolean(sprite && sprite.complete && sprite.naturalWidth > 0);
    const spriteSrc = spriteReady ? sprite.src : "";
    const key = `${Math.round(r * 10)}|${dpr}|${isBlack ? 1 : 0}|${pid}|${spriteReady ? 1 : 0}|${spriteSrc}`;
    const existing = stoneSpriteCache.get(key);
    if (existing) return existing;

    if (stoneSpriteCache.size > 12) stoneSpriteCache.clear();

    const half = Math.ceil(r + 3);
    const box = half * 2;
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(box * dpr));
    c.height = Math.max(1, Math.round(box * dpr));
    const sctx = c.getContext("2d");
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.translate(half, half);

    // Sculpted 3D jade / obsidian glossy stone body
    const grad = sctx.createRadialGradient(-r * 0.32, -r * 0.35, r * 0.1, 0, 0, r);
    if (isBlack) {
      grad.addColorStop(0, "#7b5847");
      grad.addColorStop(0.5, "#331e14");
      grad.addColorStop(1, "#140a05");
    } else {
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.68, "#fff6ea");
      grad.addColorStop(1, "#dfbfa0");
    }
    sctx.beginPath();
    sctx.arc(0, 0, r, 0, Math.PI * 2);
    sctx.fillStyle = grad;
    sctx.fill();
    sctx.lineWidth = 1.65;
    sctx.strokeStyle = isBlack ? "#ffca28" : "#ec407a";
    sctx.stroke();

    // Subtle inner bevel sheen
    sctx.beginPath();
    sctx.arc(0, 0, Math.max(1, r - 1.4), 0, Math.PI * 2);
    sctx.lineWidth = 0.85;
    sctx.strokeStyle = isBlack ? "rgba(255, 224, 130, 0.28)" : "rgba(255, 255, 255, 0.65)";
    sctx.stroke();

    // Specular glaze dot
    sctx.beginPath();
    sctx.arc(-r * 0.32, -r * 0.34, r * 0.22, 0, Math.PI * 2);
    sctx.fillStyle = "rgba(255, 255, 255, 0.36)";
    sctx.fill();

    // Capybara avatar clipped neatly inside
    if (spriteReady) {
      sctx.save();
      sctx.beginPath();
      sctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      sctx.clip();
      const sw = sprite.naturalWidth;
      const sh = sprite.naturalHeight;
      sctx.drawImage(sprite, sw * 0.14, sh * 0.04, sw * 0.72, sh * 0.62, -r * 0.82, -r * 0.82, r * 1.64, r * 1.64);
      sctx.restore();
    }

    const entry = { canvas: c, half, box };
    stoneSpriteCache.set(key, entry);
    return entry;
  }

  // ==================== Canvas FX Drawing (Zero Blur) ====================

  function drawFourPointStar(ctx, x, y, outerR, innerR, rot, fillStyle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? outerR : innerR;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
    ctx.restore();
  }

  function drawParticle(ctx, sp, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(sp.x, sp.y);
    if (sp.rot) ctx.rotate(sp.rot);
    ctx.fillStyle = sp.col;
    if (sp.shape === "petal") {
      ctx.beginPath();
      ctx.ellipse(0, 0, sp.r, sp.r * 0.56, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (sp.shape === "diamond") {
      const s = sp.r;
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.25);
      ctx.lineTo(s * 0.75, 0);
      ctx.lineTo(0, s * 1.25);
      ctx.lineTo(-s * 0.75, 0);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, sp.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawStone(ctx, x, y, r, pid, isLast, bornMs, now, opts = {}) {
    const {
      ghostAlpha = 1,
      isBlack = pid === state.firstPlayer,
      extraScale = 1,
      extraLiftY = 0,
      rot = 0,
      reduced = prefersReducedMotion(),
    } = opts;

    let scaleX = extraScale;
    let scaleY = extraScale;
    let liftY = extraLiftY;

    // Tactile drop-in descent + elastic micro-press cushion over 260ms
    if (!reduced && bornMs && now - bornMs < DROP_ANIM_MS) {
      const p = Math.max(0, now - bornMs) / DROP_ANIM_MS;
      if (p < 0.38) {
        const k = p / 0.38;
        const easeIn = k * k;
        const sc = 1.3 - 0.32 * easeIn;
        scaleX *= sc;
        scaleY *= sc;
        liftY += (1 - easeIn) * 10;
      } else if (p < 0.66) {
        const k = (p - 0.38) / 0.28;
        const squash = Math.sin(k * Math.PI);
        scaleX *= 1 + 0.085 * squash;
        scaleY *= 1 - 0.075 * squash;
      } else {
        const k = (p - 0.66) / 0.34;
        const rebound = Math.sin(k * Math.PI) * 0.032;
        scaleX *= 1 - rebound * 0.5;
        scaleY *= 1 + rebound;
      }
    }

    const disk = getStoneDiskSprite(r, pid, isBlack);

    ctx.save();
    ctx.globalAlpha = ghostAlpha;

    // Ground drop shadow
    ctx.beginPath();
    const shadowScale = Math.max(0.45, Math.min(1.06, scaleX * (1 - liftY * 0.015)));
    ctx.ellipse(
      x + 1.8,
      y + 2.5 + liftY * 0.18,
      r * shadowScale,
      r * shadowScale * 0.92,
      0,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = "rgba(42, 20, 6, 0.33)";
    ctx.fill();

    ctx.translate(x, y - liftY);
    if (rot) ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);
    ctx.drawImage(disk.canvas, -disk.half, -disk.half, disk.box, disk.box);

    // Last-move breathing locator ring (hidden once 5-in-a-row takes spotlight)
    if (isLast && state.winnerId === null) {
      const pulse = reduced ? 0.55 : 0.5 + 0.5 * Math.sin(now * 0.0068);
      const outerR = r + 2.2 + pulse * 2.6;
      const innerR = r + 1.5 + pulse * 1.4;

      // Soft translucent outer breathing aura (zero blur)
      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, Math.PI * 2);
      ctx.strokeStyle = isBlack
        ? `rgba(255, 193, 7, ${0.26 + pulse * 0.18})`
        : `rgba(236, 64, 122, ${0.24 + pulse * 0.18})`;
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // Crisp inner locator ring
      ctx.beginPath();
      ctx.arc(0, 0, innerR, 0, Math.PI * 2);
      ctx.strokeStyle = isBlack
        ? `rgba(255, 87, 34, ${0.72 + pulse * 0.28})`
        : `rgba(233, 30, 99, ${0.72 + pulse * 0.28})`;
      ctx.lineWidth = 1.9;
      ctx.stroke();

      // Subtle 4-corner focus ticks
      const tickR = innerR + 1.6;
      ctx.lineWidth = 1.8;
      ctx.lineCap = "round";
      ctx.strokeStyle = isBlack ? "rgba(255, 224, 130, 0.9)" : "rgba(255, 228, 236, 0.92)";
      for (let q = 0; q < 4; q++) {
        const a0 = q * (Math.PI / 2) + Math.PI / 4 - 0.16;
        ctx.beginPath();
        ctx.arc(0, 0, tickR, a0, a0 + 0.32);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  function drawPlacementRipples(ctx, P, D, now) {
    state.ripples = state.ripples.filter((rp) => now - rp.born < RIPPLE_LIFE_MS);
    state.ripples.forEach((rp) => {
      const age = Math.max(0, now - rp.born);
      const cx = P + rp.c * D;
      const cy = P + rp.r * D;

      // Soft initial ink/jade impact glow disc (0..220ms)
      if (age < 220) {
        const pd = age / 220;
        ctx.save();
        ctx.globalAlpha = (1 - pd) * (rp.isBlack ? 0.22 : 0.25);
        ctx.fillStyle = rp.isBlack ? "#ffca28" : "#f8bbd0";
        ctx.beginPath();
        ctx.arc(cx, cy, D * (0.46 + pd * 0.56), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Layer 1: Primary outer ripple (warm gold for black, sakura rose for white)
      if (age < 680) {
        const p1 = age / 680;
        const e1 = 1 - Math.pow(1 - p1, 3);
        ctx.save();
        ctx.globalAlpha = (1 - p1) * 0.78;
        ctx.strokeStyle = rp.isBlack ? "#ffca28" : "#ec407a";
        ctx.lineWidth = Math.max(0.6, 2.7 * (1 - p1));
        ctx.beginPath();
        ctx.arc(cx, cy, D * (0.42 + e1 * 1.48), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Layer 2: Staggered inner ink/jade ripple (+85ms)
      if (age >= 85 && age < 685) {
        const p2 = (age - 85) / 600;
        const e2 = 1 - (1 - p2) * (1 - p2);
        ctx.save();
        ctx.globalAlpha = (1 - p2) * 0.62;
        ctx.strokeStyle = rp.isBlack ? "#9c6230" : "#f48fb1";
        ctx.lineWidth = Math.max(0.5, 2.0 * (1 - p2));
        ctx.beginPath();
        ctx.arc(cx, cy, D * (0.34 + e2 * 1.18), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  function drawUndoGhosts(ctx, P, D, stoneR, now, reduced) {
    state.undoGhostAnims = state.undoGhostAnims.filter((g) => now < g.born + g.duration);
    state.undoGhostAnims.forEach((g) => {
      const cx = P + g.c * D;
      const cy = P + g.r * D;
      const cellOccupied = state.board[g.r] && state.board[g.r][g.c] !== -1;

      // Waiting during stagger window before lift-off (if cell was re-occupied, lift immediately)
      const effBorn = cellOccupied ? Math.min(g.born, now - 40) : g.born;
      if (now < effBorn) {
        drawStone(ctx, cx, cy, stoneR, g.player, false, 0, now, {
          isBlack: g.isBlack,
          ghostAlpha: 0.94,
          reduced: true,
        });
        return;
      }

      const p = Math.min(1, Math.max(0, (now - effBorn) / g.duration));
      const e = 1 - (1 - p) * (1 - p);

      // Reverse-contracting dust ring on the vacated intersection
      if (!reduced) {
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.68;
        ctx.strokeStyle = g.isBlack ? "#ffca28" : "#f48fb1";
        ctx.lineWidth = Math.max(0.6, 2.3 * (1 - p * 0.6));
        ctx.beginPath();
        ctx.arc(cx, cy, D * Math.max(0.2, 1.15 - 0.88 * e), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Smooth shrinking + upward floating + fading stone ghost
      const scale = Math.max(0.25, 1 - 0.56 * e);
      const liftY = reduced ? 4 * e : 18 * e;
      const rot = reduced ? 0 : (g.isBlack ? -1 : 1) * 0.42 * e;
      const alpha = Math.max(0, (1 - p) * 0.95);
      drawStone(ctx, cx, cy, stoneR, g.player, false, 0, now, {
        isBlack: g.isBlack,
        ghostAlpha: alpha,
        extraScale: scale,
        extraLiftY: liftY,
        rot,
        reduced: true,
      });
    });
  }

  function drawVictoryFiveBeam(ctx, P, D, stoneR, now, reduced) {
    if (state.winLine.length < 5) return;

    const first = state.winLine[0];
    const end = state.winLine[state.winLine.length - 1];
    const sx = P + first[1] * D;
    const sy = P + first[0] * D;
    const tx = P + end[1] * D;
    const ty = P + end[0] * D;

    const elapsed = Math.max(0, now - state.winBorn);
    const instant = reduced || state.winBeamForcedDone;
    const rawGrow = instant ? 1 : Math.min(1, elapsed / WIN_BEAM_MS);
    const grow = 1 - Math.pow(1 - rawGrow, 3);
    const ex = sx + (tx - sx) * grow;
    const ey = sy + (ty - sy) * grow;
    const pulse = reduced ? 0.82 : 0.64 + 0.36 * Math.sin(now * 0.011);

    // 3-layer zero-blur translucent golden highlight strokes
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Layer 1: Outer soft gold wide halo stroke
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.strokeStyle = `rgba(255, 202, 40, ${(0.22 + pulse * 0.14).toFixed(3)})`;
    ctx.lineWidth = Math.max(15, D * 0.72);
    ctx.stroke();

    // Layer 2: Middle rich amber stroke
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.strokeStyle = `rgba(255, 160, 0, ${(0.56 + pulse * 0.24).toFixed(3)})`;
    ctx.lineWidth = Math.max(9.2, D * 0.42);
    ctx.stroke();

    // Layer 3: Inner white-gold luminous core
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.strokeStyle = "rgba(255, 253, 234, 0.95)";
    ctx.lineWidth = Math.max(3.4, D * 0.16);
    ctx.stroke();
    ctx.restore();

    // Sequential rhythmic pulse gold rings on each of the 5+ winning stones
    state.winLine.forEach(([wr, wc], idx) => {
      const threshold = instant ? 0 : idx * 108;
      if (elapsed < threshold) return;
      const localMs = elapsed - threshold;
      const wx = P + wc * D;
      const wy = P + wr * D;

      // One-shot outward shock ring when beam touches this stone
      if (!reduced && localMs < 420) {
        const rp = localMs / 420;
        const re = 1 - Math.pow(1 - rp, 2);
        ctx.save();
        ctx.globalAlpha = (1 - rp) * 0.85;
        ctx.strokeStyle = "#ffd54f";
        ctx.lineWidth = Math.max(0.8, 3.0 * (1 - rp));
        ctx.beginPath();
        ctx.arc(wx, wy, stoneR * (0.95 + re * 1.05), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Persistent rhythmic staggered golden crown halo
      const beat = reduced ? 0.65 : 0.5 + 0.5 * Math.sin(now * 0.009 - idx * 0.68);
      ctx.save();
      ctx.beginPath();
      ctx.arc(wx, wy, stoneR + 2.4 + beat * 2.0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 202, 40, ${(0.34 + beat * 0.3).toFixed(3)})`;
      ctx.lineWidth = 3.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(wx, wy, stoneR + 1.4 + beat * 1.0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 250, 224, 0.9)";
      ctx.lineWidth = 1.55;
      ctx.stroke();
      ctx.restore();
    });

    // Leading star flare while beam sweeps from start to end
    if (!reduced && rawGrow > 0 && rawGrow < 1) {
      ctx.save();
      ctx.fillStyle = "rgba(255, 213, 79, 0.32)";
      ctx.beginPath();
      ctx.arc(ex, ey, Math.max(10, D * 0.54), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      drawFourPointStar(ctx, ex, ey, Math.max(9.5, D * 0.48), Math.max(3.2, D * 0.16), now * 0.011, "#ffca28");
      drawFourPointStar(ctx, ex, ey, Math.max(6.2, D * 0.3), Math.max(2.0, D * 0.1), -now * 0.009, "#fffde7");
      spawnBeamTipSpark(ex, ey, now);
    } else if (!reduced && rawGrow >= 1) {
      // Gliding luminous golden pearl travelling back and forth after sweep completes
      const u = 0.5 - 0.5 * Math.cos(Math.max(0, elapsed - WIN_BEAM_MS) * 0.0038);
      const gx = sx + (tx - sx) * u;
      const gy = sy + (ty - sy) * u;
      ctx.save();
      ctx.fillStyle = "rgba(255, 213, 79, 0.34)";
      ctx.beginPath();
      ctx.arc(gx, gy, Math.max(7, D * 0.34), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      drawFourPointStar(ctx, gx, gy, Math.max(6.2, D * 0.28), Math.max(2.0, D * 0.1), now * 0.008, "#fffef0");
    }
  }

  function drawBoard(now) {
    const ctx = state.ctx;
    if (!ctx) return;
    const S = state.boardPx;
    const P = state.padPx;
    const D = state.stepPx;
    const reduced = prefersReducedMotion();

    // 1. Cached Static Kaya Wood Goban + Grid + Star Points (1 drawImage per frame)
    const staticBoard = ensureStaticBoardCache();
    ctx.drawImage(staticBoard, 0, 0, S, S);

    // 2. Dual-Layer Concentric Ink/Jade Placement Ripples
    drawPlacementRipples(ctx, P, D, now);

    // 3. Placed Stones (with elastic drop-in bounce & winning stone rhythmic pop)
    const bornMap = new Map();
    state.history.forEach((h) => bornMap.set(`${h.r},${h.c}`, h.born || 0));
    const winIndexMap = new Map();
    if (state.winLine.length >= 5) {
      state.winLine.forEach(([wr, wc], idx) => winIndexMap.set(`${wr},${wc}`, idx));
    }
    const last = state.history[state.history.length - 1];
    const stoneR = Math.max(7.5, D * 0.455);
    const winElapsed = state.winLine.length >= 5 ? Math.max(0, now - state.winBorn) : 0;

    for (let r = 0; r < GMK_N; r++) {
      for (let c = 0; c < GMK_N; c++) {
        const pid = state.board[r][c];
        if (pid === -1) continue;
        const key = `${r},${c}`;
        const isLast = last && last.r === r && last.c === c;
        let extraScale = 1;
        if (winIndexMap.has(key)) {
          const wIdx = winIndexMap.get(key);
          const threshold = (reduced || state.winBeamForcedDone) ? 0 : wIdx * 108;
          if (winElapsed >= threshold) {
            if (reduced) {
              extraScale = 1.04;
            } else {
              const localMs = winElapsed - threshold;
              if (localMs < 260) {
                extraScale = 1 + Math.sin((localMs / 260) * Math.PI) * 0.13 + 0.03 * (localMs / 260);
              } else {
                extraScale = 1.03 + 0.025 * Math.sin(now * 0.009 - wIdx * 0.68);
              }
            }
          }
        }
        drawStone(ctx, P + c * D, P + r * D, stoneR, pid, isLast, bornMap.get(key), now, {
          extraScale,
          reduced,
        });
      }
    }

    // 4. Non-Blocking Undo Ghost Animations (floating shrink + contracting ring)
    if (state.undoGhostAnims.length > 0) {
      drawUndoGhosts(ctx, P, D, stoneR, now, reduced);
    }

    // 5. Precision Mode Ghost Stone Preview
    if (state.previewCell && state.winnerId === null) {
      const px = P + state.previewCell.c * D;
      const py = P + state.previewCell.r * D;
      const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now * 0.01);
      drawStone(ctx, px, py, stoneR, state.turn, false, 0, now, {
        ghostAlpha: 0.56,
        reduced: true,
      });
      ctx.save();
      ctx.strokeStyle = "#d84315";
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.arc(px, py, stoneR * (1.05 + pulse * 0.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Placement & Undo Micro-Sparks
    if (state.placeSparks.length > 0) {
      state.placeSparks = state.placeSparks.filter((sp) => now < sp.born + sp.life);
      state.placeSparks.forEach((sp) => {
        if (now < sp.born) return;
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.vx *= 0.92;
        sp.vy *= 0.92;
        sp.rot += sp.vRot || 0;
        const alpha = Math.max(0, 1 - (now - sp.born) / sp.life);
        drawParticle(ctx, sp, alpha);
      });
    }

    // 7. Zero-Blur 3-Layer Flowing Golden Five-in-a-Row Beam
    if (state.winLine.length >= 5) {
      drawVictoryFiveBeam(ctx, P, D, stoneR, now, reduced);
    }

    // 8. Victory Sakura Petals & Gold Shavings
    if (state.winSparks.length > 0) {
      state.winSparks = state.winSparks.filter((sp) => now < sp.born + sp.life);
      state.winSparks.forEach((sp) => {
        if (now < sp.born) return;
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.vy += sp.gravity || 0.045;
        sp.vx *= 0.985;
        sp.rot += sp.vRot || 0;
        const alpha = Math.max(0, 1 - (now - sp.born) / sp.life);
        drawParticle(ctx, sp, alpha);
      });
    }

    // 9. Ambient Drifting Sakura Petals
    if (!reduced) {
      state.petals.forEach((pt) => {
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.rot += pt.vRot;
        if (pt.x > S + 12) pt.x = -10;
        if (pt.y > S + 12) pt.y = -10;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.globalAlpha = 0.34;
        ctx.fillStyle = "#f48fb1";
        ctx.beginPath();
        ctx.ellipse(0, 0, pt.size, pt.size * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }
  }

  function startLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const tick = (now) => {
      if (!state.active) return;
      try {
        drawBoard(now);
      } catch (err) {
        console.error("[GomokuRender]", err);
      }
      if (state.active) state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function setFirstTurn(pid, triggerAi = false, keepScores = false) {
    state.firstPlayer = pid === 1 ? 1 : 0;
    resetBoard(keepScores);
    updateUI();
    if (triggerAi && state.vsAi && state.turn === 1 && state.winnerId === null) {
      state.aiTimer = setTimeout(playAiMove, 450);
    }
  }

  function restartWithFirstTurn(toastMsg) {
    syncQueue.reset();
    const pick = ui.pickFirstTurn ? ui.pickFirstTurn() : { mode: "lulu", winner: 1 - state.firstPlayer, duel: null };
    state.firstPlayer = pick.winner === 1 ? 1 : 0;
    resetBoard(true);
    updateUI();
    sendSync("GMK_REMATCH", { toast: toastMsg });
    if (ui.announceFirstTurn) {
      ui.announceFirstTurn(pick, {
        isAiSecond: state.vsAi,
        onApplyWinner: (w) => setFirstTurn(w, false, true),
        onConfirm: (w) => setFirstTurn(w, true, true),
      });
    } else if (state.vsAi && state.turn === 1) {
      state.aiTimer = setTimeout(playAiMove, 450);
    }
  }

  function enter({ vsAi = false, firstPlayer = 0, deferAiStart = false } = {}) {
    state.sessionGen += 1;
    clearTimers({ resetQueue: true });
    dismissUnifiedSettlement();
    clearOffscreenCaches();
    state.active = true;
    state.vsAi = net.mode === "online" ? false : !!vsAi;
    state.firstPlayer = firstPlayer === 1 ? 1 : 0;
    initPetals();
    resetBoard(false);
    mountDOM();
    sound.playBgm("gomoku");
    updateUI();
    startLoop();
    if (net.mode === "online" && net.role === 0) sendSync("SYNC_FULL");
    if (!deferAiStart && state.vsAi && state.turn === 1) {
      state.aiTimer = setTimeout(playAiMove, 520);
    }
  }

  function enterAsGuest() { enter({ vsAi: false }); }

  function exit() {
    state.sessionGen += 1;
    state.matchGen += 1;
    dismissUnifiedSettlement();
    clearTimers({ resetQueue: true });
    detachCanvasListeners();
    clearOffscreenCaches();
    resetDomRefs();
    state.ripples = [];
    state.placeSparks = [];
    state.undoGhostAnims = [];
    state.winSparks = [];
    state.canvas = null;
    state.ctx = null;
    state.active = false;
  }

  function destroy() {
    exit();
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", handleWindowResize);
      window.removeEventListener("orientationchange", handleOrientationChange);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener("resize", handleWindowResize);
      }
    }
  }

  // ==================== Non-Blocking Online Message Queue ====================

  function applyRemoteSnapshot(data) {
    const prevWinner = state.winnerId;
    const prevSettled = state.settlementLaunched;
    const nextWinner = typeof data.winnerId === "number" ? data.winnerId : null;
    const isExplicitReset = data.eventType === "GMK_REMATCH" || data.eventType === "GMK_RESET";
    const alreadySettledSameWin =
      data.eventType === "SYNC_FULL" && prevWinner !== null && prevWinner === nextWinner && prevSettled;

    state.vsAi = false;
    state.firstPlayer = data.firstPlayer === 1 ? 1 : 0;
    if (Array.isArray(data.seriesScore)) state.seriesScore = [...data.seriesScore];

    if (!alreadySettledSameWin) {
      resetBoard(true);
    } else {
      state.board = Array.from({ length: GMK_N }, () => Array(GMK_N).fill(-1));
      state.history = [];
    }
    if (Array.isArray(data.history)) {
      data.history.forEach((m) => {
        if (m && m.r >= 0 && m.r < GMK_N && m.c >= 0 && m.c < GMK_N) {
          state.board[m.r][m.c] = m.player;
          state.history.push({ ...m, born: 0 });
        }
      });
    }
    state.turn = typeof data.turn === "number" ? data.turn : state.firstPlayer;
    state.winnerId = nextWinner;
    state.winLine = Array.isArray(data.winLine) ? data.winLine : [];
    state.winBorn = performance.now();
    state.winBeamForcedDone = state.winnerId !== null;

    if ((isExplicitReset || (prevWinner !== null && state.winnerId === null)) && ui.closeModal) {
      ui.closeModal();
    }

    syncFrameClasses();
    updateStatusLabel();
    updateUI();
    if (data.extra?.toast) ui.showToast(data.extra.toast);
    if (state.winnerId !== null && !alreadySettledSameWin) {
      const myGen = state.matchGen;
      later(() => launchSettlement(state.winnerId, myGen), 120, myGen);
    }
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "gomoku") return;
    const msgId = data._mid || null;
    const gen = state.sessionGen;

    if (
      (data.eventType === "GMK_MOVE" || data.eventType === "GMK_PLACE") &&
      typeof data.r === "number" &&
      typeof data.c === "number"
    ) {
      syncQueue.enqueue(
        async () => {
          if (!state.active || gen !== state.sessionGen || state.winnerId !== null) return;
          if (typeof data.player === "number" && (data.player === 0 || data.player === 1)) {
            state.turn = data.player;
          }
          placeStone(data.r, data.c, true);
        },
        { id: msgId }
      );
      return;
    }

    if (data.eventType === "GMK_UNDO") {
      syncQueue.enqueue(
        async () => {
          if (!state.active || gen !== state.sessionGen) return;
          undoMove(true);
        },
        { id: msgId }
      );
      return;
    }

    if (
      data.eventType === "GMK_REMATCH" ||
      data.eventType === "GMK_RESET" ||
      data.eventType === "SYNC_FULL"
    ) {
      const isCoalesce = data.eventType === "SYNC_FULL";
      syncQueue.enqueue(
        async () => {
          if (!state.active || gen !== state.sessionGen) return;
          applyRemoteSnapshot(data);
        },
        {
          id: msgId,
          coalescingKey: isCoalesce ? "GMK_SYNC_FULL" : null,
        }
      );
    }
  }

  function handleWindowResize() {
    if (state.active) resizeCanvas();
  }

  function handleOrientationChange() {
    if (!state.active) return;
    if (state.orientTimer) clearTimeout(state.orientTimer);
    state.orientTimer = setTimeout(() => {
      state.orientTimer = null;
      if (state.active) resizeCanvas();
    }, 180);
  }

  if (typeof window !== "undefined") {
    window.addEventListener("resize", handleWindowResize);
    window.addEventListener("orientationchange", handleOrientationChange);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", handleWindowResize);
    }
  }

  return {
    state,
    setFirstTurn,
    enter,
    enterAsGuest,
    exit,
    destroy,
    render: updateUI,
    syncFull: () => sendSync("SYNC_FULL"),
    getSyncStats: () => syncQueue.getStats(),
    handleRemoteMessage,
  };
}
