// Capybara Gomoku (水豚五子棋 • Cờ Caro Capybara) — 15x15 Kaya Wood Board, Figurine Stones, Smart AI, Online 2P
import { t, tShort } from "../i18n.js";
import { sound } from "../audio.js";
import { net } from "../network.js";
import { getSkinSprite, getSkinSrc, getArcadeImg } from "../skins.js";

const GMK_N = 15;
const GMK_STARS = [
  [3, 3], [3, 11], [7, 7], [11, 3], [11, 11],
];

export function createGomokuEngine(ui) {
  const state = {
    active: false,
    vsAi: false,
    board: [],       // 15x15: -1 empty, 0 Lulu, 1 Lumei
    history: [],     // [{ r, c, player }]
    firstPlayer: 0,  // Swaps each rematch for fairness
    turn: 0,
    winnerId: null,
    winLine: [],     // [[r,c], ...]
    seriesScore: [0, 0],
    precisionMode: false,
    previewCell: null, // { r, c } when precisionMode is on
    statusText: "",

    canvas: null,
    ctx: null,
    boardPx: 340,
    padPx: 18,
    stepPx: 22,
    rafId: null,
    aiTimer: null,
  };

  function clearTimers() {
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
  }

  function resetBoard(keepScores = true) {
    state.board = Array.from({ length: GMK_N }, () => Array(GMK_N).fill(-1));
    state.history = [];
    state.turn = state.firstPlayer;
    state.winnerId = null;
    state.winLine = [];
    state.previewCell = null;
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
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (const [dr, dc] of dirs) {
      const cells = [[r, c]];
      for (const sign of [-1, 1]) {
        let nr = r + dr * sign;
        let nc = c + dc * sign;
        while (nr >= 0 && nr < GMK_N && nc >= 0 && nc < GMK_N && state.board[nr][nc] === pid) {
          cells.push([nr, nc]);
          nr += dr * sign;
          nc += dc * sign;
        }
      }
      if (cells.length >= 5) {
        cells.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
        return cells;
      }
    }
    return null;
  }

  function placeStone(r, c, fromRemote = false, isAiMove = false) {
    if (!state.active || state.winnerId !== null) return;
    if (r < 0 || r >= GMK_N || c < 0 || c >= GMK_N) return;
    if (state.board[r][c] !== -1) return;
    if (!fromRemote && !isAiMove && !canLocalAct()) {
      ui.showToast(t("还没轮到你落子哦～", "Chưa đến lượt bạn!"));
      return;
    }

    const pid = state.turn;
    state.board[r][c] = pid;
    state.history.push({ r, c, player: pid });
    state.previewCell = null;
    sound.playStone();

    const win = checkFive(r, c, pid);
    if (win) {
      state.winnerId = pid;
      state.winLine = win;
      state.seriesScore[pid] = (state.seriesScore[pid] || 0) + 1;
      updateStatusLabel();
      sound.playWin();
      updateUI();
      if (!fromRemote) net.send({ gameType: "gomoku", eventType: "GMK_MOVE", r, c, player: pid });
      setTimeout(() => { if (state.active) showWinModal(pid); }, 650);
      return;
    }

    if (state.history.length >= GMK_N * GMK_N) {
      state.winnerId = -1;
      updateStatusLabel();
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
      state.aiTimer = setTimeout(playAiMove, 420);
    }
  }

  function undoMove(fromRemote = false) {
    if (!state.active || state.winnerId !== null || state.history.length === 0) return;
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }

    if (state.vsAi && !fromRemote) {
      // Undo AI reply + player move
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

  // Heuristic Gomoku AI (Evaluates open/blocked 2/3/4/5 patterns across 4 directions)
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
        if (nr >= 0 && nr < GMK_N && nc >= 0 && nc < GMK_N && state.board[nr][nc] === -1) {
          openEnds += 1;
        }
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
        // Consider cells within distance 2 of any placed stone
        let near = false;
        for (let dr = -2; dr <= 2 && !near; dr++) {
          for (let dc = -2; dc <= 2 && !near; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < GMK_N && cc >= 0 && cc < GMK_N && state.board[rr][cc] !== -1) {
              near = true;
            }
          }
        }
        if (!near) continue;
        const atk = evalPoint(r, c, 1);
        const def = evalPoint(r, c, 0);
        const centerBonus = 14 - (Math.abs(r - 7) + Math.abs(c - 7));
        const score = atk * 1.08 + def * 0.96 + centerBonus + Math.random() * 4;
        candidates.push({ r, c, score });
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
        `当前总比分：噜噜 ${state.seriesScore[0]} : ${state.seriesScore[1]} ${playerLabel(1)}\n下局将自动交换先后手！`,
        `Tỷ số: Lulu ${state.seriesScore[0]} : ${state.seriesScore[1]} ${playerLabel(1)}`
      ),
      buttons: [
        {
          text: t("🔄 再来一局(换先手)", "🔄 Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            state.firstPlayer = 1 - state.firstPlayer;
            resetBoard(true);
            updateUI();
            sendSync("GMK_REMATCH", { toast: t("⚫⚪ 新一局开始，已互换先后手！", "⚫⚪ Ván mới, đổi lượt đi trước!") });
            if (state.vsAi && state.turn === 1) state.aiTimer = setTimeout(playAiMove, 450);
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
      history: state.history,
    });
  }

  function mountDOM() {
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    stage.innerHTML = `
      <div id="gmk-header" class="arc-header"></div>
      <div id="gmk-status" class="arc-status-pill"></div>
      <div id="gmk-board-wrap" class="arc-board-wrap">
        <canvas id="gmk-canvas" class="arc-canvas"></canvas>
      </div>
      <div class="arc-footer">
        <button id="gmk-undo" class="arc-btn m-btn-gold">🙏 悔棋</button>
        <button id="gmk-prec" class="arc-btn m-btn-teal">🎯 防误触:关</button>
        <button id="gmk-confirm" class="arc-btn m-btn-green" style="display:none;">✅ 确认落子</button>
        <button id="gmk-restart" class="arc-btn arc-btn-sm m-btn-gray">🔄</button>
        <button id="gmk-chat" class="arc-btn arc-btn-sm m-btn-pink">💬</button>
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
      state.firstPlayer = 1 - state.firstPlayer;
      resetBoard(true);
      updateUI();
      sendSync("GMK_REMATCH", { toast: t("⚫⚪ 已重开新一局！", "⚫⚪ Đã bắt đầu ván mới!") });
      if (state.vsAi && state.turn === 1) state.aiTimer = setTimeout(playAiMove, 450);
    };
    document.getElementById("gmk-chat").onclick = () => window.app?.openQuickChatModal();

    resizeCanvas();
    requestAnimationFrame(resizeCanvas);
  }

  function resizeCanvas() {
    const wrap = document.getElementById("gmk-board-wrap");
    if (!wrap || !state.canvas) return;
    const rect = wrap.getBoundingClientRect();
    const maxW = Math.min(rect.width - 8, (window.innerWidth || 412) - 28);
    const maxH = rect.height - 8;
    const size = Math.max(220, Math.floor(Math.min(maxW, maxH, 420)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.boardPx = size;
    state.padPx = Math.round(size * 0.055);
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
    const header = document.getElementById("gmk-header");
    const statusEl = document.getElementById("gmk-status");
    const precBtn = document.getElementById("gmk-prec");
    const confirmBtn = document.getElementById("gmk-confirm");
    const undoBtn = document.getElementById("gmk-undo");

    if (header) {
      const p0Mark = state.firstPlayer === 0 ? "⚫ 先手" : "⚪ 后手";
      const p1Mark = state.firstPlayer === 1 ? "⚫ 先手" : "⚪ 后手";
      header.innerHTML = `
        <div class="arc-seat${state.turn === 0 && state.winnerId === null ? " active" : ""}">
          <img src="${getSkinSrc(0)}" alt="Lulu" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">🧡 ${tShort("噜噜", "Lulu")} (${state.seriesScore[0]})</div>
            <div class="arc-seat-sub">${p0Mark}</div>
          </div>
        </div>
        <div class="arc-seat${state.turn === 1 && state.winnerId === null ? " active" : ""}">
          <img src="${getSkinSrc(1)}" alt="Lumei" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">💖 ${playerLabel(1)} (${state.seriesScore[1]})</div>
            <div class="arc-seat-sub">${p1Mark}</div>
          </div>
        </div>
      `;
    }

    if (statusEl) statusEl.textContent = state.statusText;
    if (precBtn) {
      precBtn.textContent = state.precisionMode ? t("🎯 防误触:开", "🎯 Xác nhận:Bật") : t("🎯 防误触:关", "🎯 Xác nhận:Tắt");
    }
    if (confirmBtn) {
      confirmBtn.style.display = state.precisionMode && state.previewCell ? "inline-flex" : "none";
    }
    if (undoBtn) {
      undoBtn.disabled = state.history.length === 0 || state.winnerId !== null;
    }
  }

  function drawStone(ctx, x, y, r, pid, isLast) {
    const isBlack = pid === state.firstPlayer;

    // Drop shadow
    ctx.beginPath();
    ctx.arc(x + 1.5, y + 2.2, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(42, 20, 6, 0.36)";
    ctx.fill();

    // Sculpted 3D glossy stone base
    const grad = ctx.createRadialGradient(x - r * 0.32, y - r * 0.35, r * 0.12, x, y, r);
    if (isBlack) {
      grad.addColorStop(0, "#6d4c3d");
      grad.addColorStop(0.55, "#331e14");
      grad.addColorStop(1, "#170c07");
    } else {
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.7, "#fff4e6");
      grad.addColorStop(1, "#e2c4a8");
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = isBlack ? "#ffca28" : "#ec407a";
    ctx.stroke();

    // Capybara avatar clipped neatly inside the stone!
    const sprite = getSkinSprite(pid);
    if (sprite && sprite.complete && sprite.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.78, 0, Math.PI * 2);
      ctx.clip();
      const sw = sprite.naturalWidth;
      const sh = sprite.naturalHeight;
      ctx.drawImage(sprite, sw * 0.14, sh * 0.04, sw * 0.72, sh * 0.62, x - r * 0.82, y - r * 0.82, r * 1.64, r * 1.64);
      ctx.restore();
    }

    // Last-move pulsing indicator
    if (isLast) {
      ctx.beginPath();
      ctx.arc(x, y, r + 2.2, 0, Math.PI * 2);
      ctx.strokeStyle = "#ff3d00";
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }

  function drawBoard(now) {
    const ctx = state.ctx;
    if (!ctx) return;
    const S = state.boardPx;
    const P = state.padPx;
    const D = state.stepPx;

    // 1. Colab Golden Kaya/Hinoki Wood Texture
    const bg = getArcadeImg("bg_gomoku");
    if (bg && bg.complete && bg.naturalWidth > 0) {
      ctx.drawImage(bg, 0, 0, S, S);
      ctx.fillStyle = "rgba(246, 212, 152, 0.22)";
      ctx.fillRect(0, 0, S, S);
    } else {
      const grad = ctx.createLinearGradient(0, 0, S, S);
      grad.addColorStop(0, "#f5d79c");
      grad.addColorStop(1, "#d9a962");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
    }

    // 2. Crisp 15x15 Grid Lines
    ctx.strokeStyle = "rgba(74, 37, 17, 0.78)";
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

    // Outer double border
    ctx.strokeStyle = "rgba(74, 37, 17, 0.92)";
    ctx.lineWidth = 2;
    ctx.strokeRect(P - 3, P - 3, S - P * 2 + 6, S - P * 2 + 6);

    // 5 Star points
    ctx.fillStyle = "#4a2511";
    GMK_STARS.forEach(([sr, sc]) => {
      ctx.beginPath();
      ctx.arc(P + sc * D, P + sr * D, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // 3. Stones
    const last = state.history[state.history.length - 1];
    const stoneR = Math.max(7.5, D * 0.45);
    for (let r = 0; r < GMK_N; r++) {
      for (let c = 0; c < GMK_N; c++) {
        const pid = state.board[r][c];
        if (pid === -1) continue;
        const isLast = last && last.r === r && last.c === c;
        drawStone(ctx, P + c * D, P + r * D, stoneR, pid, isLast);
      }
    }

    // 4. Precision Mode Crosshair Preview
    if (state.previewCell && state.winnerId === null) {
      const px = P + state.previewCell.c * D;
      const py = P + state.previewCell.r * D;
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.01);
      ctx.save();
      ctx.strokeStyle = "#d84315";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(px, py, stoneR * (0.95 + pulse * 0.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Golden 5-in-a-Row Victory Laser
    if (state.winLine.length >= 5) {
      const first = state.winLine[0];
      const end = state.winLine[state.winLine.length - 1];
      const pulse = 0.65 + 0.35 * Math.sin(now * 0.012);
      ctx.save();
      ctx.lineCap = "round";
      ctx.strokeStyle = `rgba(255, 215, 0, ${pulse})`;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(P + first[1] * D, P + first[0] * D);
      ctx.lineTo(P + end[1] * D, P + end[0] * D);
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }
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

  function enter({ vsAi = false } = {}) {
    clearTimers();
    state.active = true;
    state.vsAi = net.mode === "online" ? false : !!vsAi;
    state.firstPlayer = 0;
    resetBoard(false);
    mountDOM();
    sound.playBgm("arcade");
    updateUI();
    startLoop();
    if (net.mode === "online" && net.role === 0) sendSync("SYNC_FULL");
  }

  function enterAsGuest() {
    enter({ vsAi: false });
  }

  function exit() {
    clearTimers();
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
            state.history.push(m);
          }
        });
      }
      state.turn = typeof data.turn === "number" ? data.turn : state.firstPlayer;
      state.winnerId = typeof data.winnerId === "number" ? data.winnerId : null;
      state.winLine = Array.isArray(data.winLine) ? data.winLine : [];
      updateStatusLabel();
      updateUI();
      if (data.extra?.toast) ui.showToast(data.extra.toast);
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
