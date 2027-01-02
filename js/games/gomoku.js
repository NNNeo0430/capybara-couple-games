// Capybara Gomoku (水豚五子棋 • Cờ Caro Capybara v11)
// Zen Luxury Kaya Wood Goban, Elastic Stone Drop-In Bounce, Wood Ripple Rings, Drifting Sakura Petals & Flowing Victory Beam
import { t, tShort, prefersReducedMotion } from "../i18n.js?v=22";
import { checkGomokuFive } from "../core/rules.js?v=22";
import { sound } from "../audio.js?v=22";
import { net } from "../network.js?v=22";
import { getSkinSprite, getSkinSrc, getArcadeImg } from "../skins.js?v=22";

const GMK_N = 15;
const GMK_STARS = [
  [3, 3], [3, 11], [7, 7], [11, 3], [11, 11],
];

export function createGomokuEngine(ui) {
  const state = {
    active: false,
    vsAi: false,
    board: [],
    history: [],     // [{ r, c, player, born }]
    firstPlayer: 0,
    turn: 0,
    winnerId: null,
    resultRecorded: false,
    winLine: [],
    winBorn: 0,
    seriesScore: [0, 0],
    precisionMode: false,
    previewCell: null,
    statusText: "",

    // High-Craft Canvas FX
    ripples: [],     // [{ r, c, color, born }]
    petals: [],      // ambient drifting sakura petals
    winSparks: [],   // celebratory sparkles

    canvas: null,
    ctx: null,
    boardPx: 340,
    padPx: 18,
    stepPx: 22,
    rafId: null,
    aiTimer: null,
    timers: [],
    orientTimer: null,
  };

  function later(fn, ms) {
    const id = setTimeout(() => {
      state.timers = state.timers.filter((x) => x !== id);
      if (state.active) fn();
    }, ms);
    state.timers.push(id);
    return id;
  }

  function clearPendingTimers() {
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    if (state.orientTimer) { clearTimeout(state.orientTimer); state.orientTimer = null; }
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
  }

  function clearTimers() {
    clearPendingTimers();
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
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

  function resetBoard(keepScores = true) {
    clearPendingTimers();
    state.board = Array.from({ length: GMK_N }, () => Array(GMK_N).fill(-1));
    state.history = [];
    state.turn = state.firstPlayer;
    state.winnerId = null;
    state.resultRecorded = false;
    state.winLine = [];
    state.winBorn = 0;
    state.previewCell = null;
    state.ripples = [];
    state.winSparks = [];
    if (!keepScores) state.seriesScore = [0, 0];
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

  function spawnVictoryConfetti(cells) {
    const now = performance.now();
    cells.forEach(([r, c]) => {
      const cx = state.padPx + c * state.stepPx;
      const cy = state.padPx + r * state.stepPx;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
        const spd = 1.1 + Math.random() * 2.4;
        state.winSparks.push({
          x: cx, y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.6,
          col: i % 2 === 0 ? "#ffca28" : "#ff80ab",
          r: 2.5 + Math.random() * 2.5,
          born: now,
          life: 950 + Math.random() * 350,
        });
      }
    });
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
    state.board[r][c] = pid;
    state.history.push({ r, c, player: pid, born: now });
    state.ripples.push({ r, c, color: pid === state.firstPlayer ? "#ffca28" : "#f06292", born: now });
    state.previewCell = null;
    sound.playStone();

    const win = checkFive(r, c, pid);
    if (win) {
      state.winnerId = pid;
      state.winLine = win;
      state.winBorn = now;
      state.seriesScore[pid] = (state.seriesScore[pid] || 0) + 1;
      spawnVictoryConfetti(win);
      updateStatusLabel();
      sound.playWin();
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
      updateUI();
      if (!fromRemote) net.send({ gameType: "gomoku", eventType: "GMK_MOVE", r, c, player: pid });
      later(() => { if (state.winnerId === pid) showWinModal(pid); }, 900);
      return;
    }

    if (state.history.length >= GMK_N * GMK_N) {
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
      updateUI();
      if (!fromRemote) net.send({ gameType: "gomoku", eventType: "GMK_MOVE", r, c, player: pid });
      showWinModal(-1);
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

    if (state.vsAi && !fromRemote) {
      const popCount = state.turn === 0 && state.history.length >= 2 ? 2 : 1;
      for (let i = 0; i < popCount; i++) {
        const last = state.history.pop();
        if (last) state.board[last.r][last.c] = -1;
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
    }

    state.previewCell = null;
    sound.playCard();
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
    const title =
      winnerId === -1
        ? t("🤝 难分伯仲，本局平局！", "🤝 Hòa cờ!")
        : t(`🏆 ${playerLabel(winnerId)} 五子连珠大获全胜！`, `🏆 ${playerLabel(winnerId)} chiến thắng!`);
    ui.openModal({
      ribbon: t("⚫⚪ 水豚五子棋结算", "⚫⚪ Kết quả Cờ Caro"),
      icon: winnerId === -1 ? "🤝" : "🏆",
      title,
      desc: t(
        `当前总比分：噜噜 ${state.seriesScore[0]} : ${state.seriesScore[1]} ${playerLabel(1)}`,
        `Tỷ số: Lulu ${state.seriesScore[0]} : ${state.seriesScore[1]} ${playerLabel(1)}`
      ),
      buttons: [
        {
          text: t("🔄 再来一局", "🔄 Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            restartWithFirstTurn(t("⚫⚪ 新一局开始！", "⚫⚪ Ván mới bắt đầu!"));
          },
        },
        { text: t("🏠 返回大厅", "🏠 Về sảnh"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); ui.backToLobby(); } },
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
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    stage.innerHTML = `
      <div id="gmk-header" class="arc-header gmk-header"></div>
      <div id="gmk-status" class="arc-status-pill" role="status" aria-live="polite"></div>
      <div id="gmk-board-wrap" class="arc-board-wrap">
        <div class="gmk-wooden-frame">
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

    state.canvas = document.getElementById("gmk-canvas");
    state.ctx = state.canvas.getContext("2d");
    state.canvas.addEventListener("pointerdown", onCanvasTap);

    document.getElementById("gmk-undo").onclick = () => undoMove(false);
    document.getElementById("gmk-prec").onclick = () => {
      state.precisionMode = !state.precisionMode;
      state.previewCell = null;
      updateUI();
    };
    document.getElementById("gmk-confirm").onclick = () => {
      if (state.previewCell) placeStone(state.previewCell.r, state.previewCell.c, false);
    };
    document.getElementById("gmk-restart").onclick = () => {
      restartWithFirstTurn(t("⚫⚪ 已重开新一局！", "⚫⚪ Đã bắt đầu ván mới!"));
    };
    document.getElementById("gmk-chat").onclick = () => window.app?.openQuickChatModal();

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
    state.boardPx = size;
    state.padPx = Math.round(size * 0.056);
    state.stepPx = (size - state.padPx * 2) / (GMK_N - 1);
    state.canvas.style.width = `${size}px`;
    state.canvas.style.height = `${size}px`;
    state.canvas.width = Math.round(size * dpr);
    state.canvas.height = Math.round(size * dpr);
    state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function onCanvasTap(ev) {
    if (!state.active || !canLocalAct()) return;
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
    const header = document.getElementById("gmk-header");
    const statusEl = document.getElementById("gmk-status");
    const precBtn = document.getElementById("gmk-prec");
    const confirmBtn = document.getElementById("gmk-confirm");
    const undoBtn = document.getElementById("gmk-undo");
    const restartBtn = document.getElementById("gmk-restart");
    const chatBtn = document.getElementById("gmk-chat");

    if (header) {
      const p0Mark = state.firstPlayer === 0 ? tShort("⚫ 先手", "⚫ Đi trước") : tShort("⚪ 后手", "⚪ Đi sau");
      const p1Mark = state.firstPlayer === 1 ? tShort("⚫ 先手", "⚫ Đi trước") : tShort("⚪ 后手", "⚪ Đi sau");
      header.innerHTML = `
        <div class="arc-seat${state.turn === 0 && state.winnerId === null ? " active" : ""}">
          <img src="${getSkinSrc(0)}" alt="${tShort("噜噜", "Lulu")}" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">🧡 ${tShort("噜噜", "Lulu")}</div>
            <div class="arc-seat-sub">${p0Mark}</div>
          </div>
        </div>
        <div class="gmk-score-pill">${state.seriesScore[0]} : ${state.seriesScore[1]}</div>
        <div class="arc-seat${state.turn === 1 && state.winnerId === null ? " active" : ""}">
          <img src="${getSkinSrc(1)}" alt="${playerLabel(1)}" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">💖 ${playerLabel(1)}</div>
            <div class="arc-seat-sub">${p1Mark}</div>
          </div>
        </div>
      `;
    }

    if (statusEl) statusEl.textContent = state.statusText;
    if (precBtn) {
      precBtn.textContent = state.precisionMode ? tShort("🎯 防误触:开", "🎯 Xác nhận:Bật") : tShort("🎯 防误触:关", "🎯 Xác nhận:Tắt");
      precBtn.setAttribute("aria-pressed", String(state.precisionMode));
    }
    if (confirmBtn) {
      confirmBtn.textContent = tShort("✅ 确认落子", "✅ Đặt quân");
      confirmBtn.style.display = state.precisionMode && state.previewCell ? "inline-flex" : "none";
    }
    if (undoBtn) {
      undoBtn.textContent = tShort("🙏 悔棋", "🙏 Đi lại");
      undoBtn.disabled = state.history.length === 0 || state.winnerId !== null;
    }
    if (restartBtn) restartBtn.setAttribute("aria-label", t("重新开始一局", "Chơi lại ván mới"));
    if (chatBtn) chatBtn.setAttribute("aria-label", t("双语快捷喊话", "Tin nhắn nhanh song ngữ"));
  }

  function drawStone(ctx, x, y, r, pid, isLast, bornMs, now, ghostAlpha = 1) {
    const isBlack = pid === state.firstPlayer;
    // Elastic drop-in bounce over 240ms!
    let scale = 1;
    let liftY = 0;
    if (bornMs && now - bornMs < 240) {
      const p = (now - bornMs) / 240;
      if (p < 0.45) {
        const k = p / 0.45;
        scale = 1.42 - 0.5 * k;
        liftY = (1 - k) * 9;
      } else {
        const k = (p - 0.45) / 0.55;
        scale = 0.92 + 0.08 * Math.sin(k * Math.PI * 0.5) + Math.sin(k * Math.PI) * 0.08;
      }
    }

    ctx.save();
    ctx.globalAlpha = ghostAlpha;

    // Ground drop shadow
    ctx.beginPath();
    ctx.arc(x + 1.8, y + 2.5 + liftY * 0.2, r * (scale > 1 ? 0.92 : 1), 0, Math.PI * 2);
    ctx.fillStyle = "rgba(42, 20, 6, 0.34)";
    ctx.fill();

    ctx.translate(x, y - liftY);
    ctx.scale(scale, scale);

    // Sculpted 3D jade/obsidian glossy stone
    const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.35, r * 0.1, 0, 0, r);
    if (isBlack) {
      grad.addColorStop(0, "#755242");
      grad.addColorStop(0.5, "#331e14");
      grad.addColorStop(1, "#140a05");
    } else {
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.7, "#fff5e8");
      grad.addColorStop(1, "#dfbfa0");
    }
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = isBlack ? "#ffca28" : "#ec407a";
    ctx.stroke();

    // Specular glaze dot
    ctx.beginPath();
    ctx.arc(-r * 0.32, -r * 0.34, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
    ctx.fill();

    // Capybara avatar clipped neatly inside
    const sprite = getSkinSprite(pid);
    if (sprite && sprite.complete && sprite.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      ctx.clip();
      const sw = sprite.naturalWidth;
      const sh = sprite.naturalHeight;
      ctx.drawImage(sprite, sw * 0.14, sh * 0.04, sw * 0.72, sh * 0.62, -r * 0.82, -r * 0.82, r * 1.64, r * 1.64);
      ctx.restore();
    }

    // Last-move breathing amber halo
    if (isLast) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
      ctx.beginPath();
      ctx.arc(0, 0, r + 1.8 + pulse * 2.2, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 61, 0, ${0.65 + pulse * 0.35})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawBoard(now) {
    const ctx = state.ctx;
    if (!ctx) return;
    const S = state.boardPx;
    const P = state.padPx;
    const D = state.stepPx;

    // 1. Colab Heirloom Golden Kaya Wood Texture
    const bg = getArcadeImg("bg_gomoku");
    if (bg && bg.complete && bg.naturalWidth > 0) {
      ctx.drawImage(bg, 0, 0, S, S);
      ctx.fillStyle = "rgba(248, 218, 162, 0.14)";
      ctx.fillRect(0, 0, S, S);
    } else {
      const grad = ctx.createLinearGradient(0, 0, S, S);
      grad.addColorStop(0, "#f5d79c");
      grad.addColorStop(1, "#d9a962");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
    }

    // Subtle warm sunlit bevel inset
    const vig = ctx.createRadialGradient(S * 0.45, S * 0.4, S * 0.2, S * 0.5, S * 0.5, S * 0.74);
    vig.addColorStop(0, "rgba(255, 250, 230, 0.08)");
    vig.addColorStop(1, "rgba(92, 48, 16, 0.18)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, S, S);

    // 2. Hand-Inked 15x15 Grid Lines
    ctx.strokeStyle = "rgba(68, 32, 12, 0.8)";
    ctx.lineWidth = 1.05;
    for (let i = 0; i < GMK_N; i++) {
      const pos = P + i * D;
      ctx.beginPath();
      ctx.moveTo(P, pos);
      ctx.lineTo(S - P, pos);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pos, P);
      ctx.lineTo(pos, S - P);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(68, 32, 12, 0.94)";
    ctx.lineWidth = 2.2;
    ctx.strokeRect(P - 3.5, P - 3.5, S - P * 2 + 7, S - P * 2 + 7);

    // Polished brass/ink star points
    GMK_STARS.forEach(([sr, sc]) => {
      ctx.beginPath();
      ctx.arc(P + sc * D, P + sr * D, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = "#3e1d0b";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(P + sc * D - 0.8, P + sr * D - 0.8, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 232, 180, 0.55)";
      ctx.fill();
    });

    // 3. Concentric Zen Wood Ripples on Fresh Placements!
    state.ripples = state.ripples.filter((rp) => now - rp.born < 620);
    state.ripples.forEach((rp) => {
      const p = (now - rp.born) / 620;
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.75;
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = 2.6 * (1 - p);
      ctx.beginPath();
      ctx.arc(P + rp.c * D, P + rp.r * D, D * (0.45 + p * 1.35), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });

    // 4. Placed Stones (lookup born timestamp for drop bounce!)
    const bornMap = new Map();
    state.history.forEach((h) => bornMap.set(`${h.r},${h.c}`, h.born || 0));
    const last = state.history[state.history.length - 1];
    const stoneR = Math.max(7.5, D * 0.455);

    for (let r = 0; r < GMK_N; r++) {
      for (let c = 0; c < GMK_N; c++) {
        const pid = state.board[r][c];
        if (pid === -1) continue;
        const isLast = last && last.r === r && last.c === c;
        drawStone(ctx, P + c * D, P + r * D, stoneR, pid, isLast, bornMap.get(`${r},${c}`), now);
      }
    }

    // 5. Precision Mode Ghost Stone Preview
    if (state.previewCell && state.winnerId === null) {
      const px = P + state.previewCell.c * D;
      const py = P + state.previewCell.r * D;
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.01);
      drawStone(ctx, px, py, stoneR, state.turn, false, 0, now, 0.56);
      ctx.save();
      ctx.strokeStyle = "#d84315";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(px, py, stoneR * (1.05 + pulse * 0.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Flowing Animated Golden 5-in-a-Row Victory Laser
    if (state.winLine.length >= 5) {
      const first = state.winLine[0];
      const end = state.winLine[state.winLine.length - 1];
      const grow = Math.min(1, (now - state.winBorn) / 480);
      const sx = P + first[1] * D;
      const sy = P + first[0] * D;
      const ex = sx + (P + end[1] * D - sx) * grow;
      const ey = sy + (P + end[0] * D - sy) * grow;
      const pulse = 0.68 + 0.32 * Math.sin(now * 0.012);
      ctx.save();
      ctx.lineCap = "round";
      ctx.shadowColor = "#ffca28";
      ctx.shadowBlur = 16;
      ctx.strokeStyle = `rgba(255, 215, 0, ${pulse})`;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.restore();
    }

    // 7. Victory Confetti & Ambient Drifting Sakura Petals
    state.winSparks = state.winSparks.filter((sp) => now - sp.born < sp.life);
    state.winSparks.forEach((sp) => {
      sp.x += sp.vx;
      sp.y += sp.vy;
      sp.vy += 0.06;
      const alpha = Math.max(0, 1 - (now - sp.born) / sp.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = sp.col;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    if (!prefersReducedMotion()) {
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
    clearTimers();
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
    clearTimers();
    detachCanvasListeners();
    state.canvas = null;
    state.ctx = null;
    state.active = false;
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "gomoku") return;
    if (data.eventType === "GMK_MOVE" && typeof data.r === "number" && typeof data.c === "number") {
      placeStone(data.r, data.c, true);
      return;
    }
    if (data.eventType === "GMK_UNDO") {
      undoMove(true);
      return;
    }
    if (data.eventType === "GMK_REMATCH" || data.eventType === "SYNC_FULL") {
      state.vsAi = false;
      state.firstPlayer = data.firstPlayer || 0;
      if (Array.isArray(data.seriesScore)) state.seriesScore = [...data.seriesScore];
      resetBoard(true);
      if (Array.isArray(data.history)) {
        data.history.forEach((m) => {
          if (m.r >= 0 && m.r < GMK_N && m.c >= 0 && m.c < GMK_N) {
            state.board[m.r][m.c] = m.player;
            state.history.push({ ...m, born: 0 });
          }
        });
      }
      state.turn = typeof data.turn === "number" ? data.turn : state.firstPlayer;
      state.winnerId = typeof data.winnerId === "number" ? data.winnerId : null;
      state.winLine = Array.isArray(data.winLine) ? data.winLine : [];
      state.winBorn = performance.now();
      updateStatusLabel();
      updateUI();
      if (data.extra?.toast) ui.showToast(data.extra.toast);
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

  window.addEventListener("resize", handleWindowResize);
  window.addEventListener("orientationchange", handleOrientationChange);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", handleWindowResize);
  }

  return {
    state,
    setFirstTurn,
    enter,
    enterAsGuest,
    exit,
    render: updateUI,
    syncFull: () => sendSync("SYNC_FULL"),
    handleRemoteMessage,
  };
}
