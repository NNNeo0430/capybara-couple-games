// Capybara Hot-Spring Battleship (水豚温泉海战 • Bắn Tàu Suối Nước Nóng)
// High-craft 8x8 Canvas Onsen Pool with Colab-illustrated bobbing 3D floats, 1x Orange Sonar, Online + Local 2P!
import { t, tShort } from "../i18n.js";
import { sound } from "../audio.js";
import { net } from "../network.js";
import { getSkinSrc, getArcadeImg } from "../skins.js";

const BS_GRID_N = 8;
const BS_FLEET = [
  { id: 0, len: 4, imgKey: "ship_0", icon: "🍊", zh: "巨型橘子船", vi: "Thuyền Cam Lớn" },
  { id: 1, len: 3, imgKey: "ship_1", icon: "🛁", zh: "双豚木浴盆", vi: "Bồn Tắm Gỗ" },
  { id: 2, len: 3, imgKey: "ship_2", icon: "🧋", zh: "珍珠奶茶艇", vi: "Tàu Trà Sữa" },
  { id: 3, len: 2, imgKey: "ship_3", icon: "🦆", zh: "萌鸭橡皮艇", vi: "Phao Vịt Vàng" },
  { id: 4, len: 2, imgKey: "ship_4", icon: "🛟", zh: "水豚泳圈",   vi: "Phao Bơi Capy" },
];

export function createBattleshipEngine(ui) {
  const state = {
    active: false,
    phase: "SETUP", // SETUP | BATTLE | OVER
    localSetupIdx: 0, // Local mode: 0 (P1 setup) -> 1 (P2 setup) -> battle
    coverText: "",    // Local privacy handoff banner text (empty = no cover)
    selectedShipId: 0,
    placeVertical: false,
    viewingOwn: false,
    sonarArmed: false,

    // Per-player data [P0 Lulu, P1 Lumei]
    boards: [null, null], // each: { ships: [{ id, r, c, len, vertical, cells:[[r,c]] }], ready: bool, shots: {}, sonarUsed: bool, sonarMarks: [] }
    turn: 0,
    winnerId: null,
    statusText: "",

    canvas: null,
    ctx: null,
    boardPx: 340,
    cellPx: 42,
    rafId: null,
    fxList: [], // [{ r, c, kind: 'miss'|'hit'|'sunk'|'sonar', born, text }]
  };

  function makeEmptyPlayerBoard() {
    return {
      ships: [],
      ready: false,
      // shots[key "r,c"] = "miss" | "hit" — shots FIRED BY opponent ONTO this board
      shots: {},
      sonarUsed: false,
      // sonarMarks: [{ r, c, count }] placed on enemy board by this player
      sonarMarks: [],
    };
  }

  function randomLayout() {
    const ships = [];
    const occupied = new Set();

    for (const def of BS_FLEET) {
      let placed = false;
      for (let attempt = 0; attempt < 240; attempt++) {
        const vertical = Math.random() < 0.5;
        const maxR = vertical ? BS_GRID_N - def.len : BS_GRID_N - 1;
        const maxC = vertical ? BS_GRID_N - 1 : BS_GRID_N - def.len;
        const r = Math.floor(Math.random() * (maxR + 1));
        const c = Math.floor(Math.random() * (maxC + 1));
        const cells = [];
        let ok = true;
        for (let k = 0; k < def.len; k++) {
          const cr = r + (vertical ? k : 0);
          const cc = c + (vertical ? 0 : k);
          if (occupied.has(`${cr},${cc}`)) {
            ok = false;
            break;
          }
          cells.push([cr, cc]);
        }
        if (ok) {
          cells.forEach(([cr, cc]) => occupied.add(`${cr},${cc}`));
          ships.push({ id: def.id, r, c, len: def.len, vertical, cells });
          placed = true;
          break;
        }
      }
      if (!placed) return randomLayout();
    }
    return ships;
  }

  function tryPlaceShip(board, shipId, r, c, vertical) {
    const def = BS_FLEET.find((f) => f.id === shipId);
    if (!def) return false;
    const cells = [];
    for (let k = 0; k < def.len; k++) {
      const cr = r + (vertical ? k : 0);
      const cc = c + (vertical ? 0 : k);
      if (cr < 0 || cr >= BS_GRID_N || cc < 0 || cc >= BS_GRID_N) return false;
      cells.push([cr, cc]);
    }
    // Check overlap with OTHER ships
    const others = board.ships.filter((s) => s.id !== shipId);
    for (const os of others) {
      for (const [or, oc] of os.cells) {
        if (cells.some(([cr, cc]) => cr === or && cc === oc)) return false;
      }
    }
    board.ships = [...others, { id: def.id, r, c, len: def.len, vertical, cells }].sort((a, b) => a.id - b.id);
    return true;
  }

  function getMyRole() {
    if (net.mode === "online" && net.role >= 0) return net.role;
    if (state.phase === "SETUP") return state.localSetupIdx;
    return state.turn;
  }

  function isShipSunk(board, ship) {
    return ship.cells.every(([r, c]) => board.shots[`${r},${c}`] === "hit");
  }

  function countRemainingShips(board) {
    return board.ships.filter((s) => !isShipSunk(board, s)).length;
  }

  function initNewMatch() {
    state.phase = "SETUP";
    state.localSetupIdx = 0;
    state.coverText = "";
    state.selectedShipId = 0;
    state.placeVertical = false;
    state.viewingOwn = false;
    state.sonarArmed = false;
    state.turn = 0;
    state.winnerId = null;
    state.fxList = [];
    state.boards = [makeEmptyPlayerBoard(), makeEmptyPlayerBoard()];
    state.boards[0].ships = randomLayout();
    state.boards[1].ships = randomLayout();

    const role = getMyRole();
    const who = role === 0 ? tShort("噜噜", "Lulu") : tShort("噜妹", "Lumei");
    state.statusText = t(
      `${who} 藏好 5 只水豚泳圈后点「准备开战」`,
      `${who} giấu xong 5 phao Capybara rồi bấm Sẵn sàng`
    );
  }

  function sendSync(eventType, extra = {}) {
    if (net.mode !== "online") return;
    net.send({
      gameType: "battleship",
      eventType,
      extra,
      phase: state.phase,
      turn: state.turn,
      winnerId: state.winnerId,
      boards: state.boards,
    });
  }

  function lockSetupForCurrent() {
    const pid = getMyRole();
    const myBoard = state.boards[pid];
    myBoard.ready = true;
    sound.playBuild();

    if (net.mode === "online") {
      net.send({
        gameType: "battleship",
        eventType: "BS_READY",
        playerId: pid,
        ships: myBoard.ships,
      });
      if (state.boards[0].ready && state.boards[1].ready) {
        startBattlePhase();
      } else {
        state.statusText = t("已藏好泳圈！等待对方完成布阵…", "Đã sẵn sàng! Chờ đối phương bố trí...");
        updateUI();
      }
      return;
    }

    // Local 2P mode: pass phone cleanly to Lumei, then start battle
    if (state.localSetupIdx === 0) {
      state.localSetupIdx = 1;
      state.selectedShipId = 0;
      state.coverText = t("🙈 噜噜布阵完成！请把手机递给噜妹藏泳圈", "🙈 Lulu xếp xong! Đưa máy cho Lumei xếp nhé");
      updateUI();
    } else {
      startBattlePhase();
      state.coverText = t("🌊 双方布阵完毕！请交给噜噜先扔第一颗水球", "🌊 Sẵn sàng! Đưa máy cho Lulu ném bóng nước trước");
      updateUI();
    }
  }

  function startBattlePhase() {
    state.phase = "BATTLE";
    state.turn = 0;
    state.viewingOwn = false;
    state.sonarArmed = false;
    state.statusText = t("🎯 轮到 噜噜 扔水球炸温泉！", "🎯 Đến lượt Lulu ném bóng nước!");
    sound.playSweet();
    updateUI();
  }

  function fireAt(r, c, fromRemote = false) {
    if (!state.active || state.phase !== "BATTLE" || state.winnerId !== null) return;
    const shooter = state.turn;
    if (!fromRemote && net.mode === "online" && net.role !== shooter) {
      ui.showToast(t("还没轮到你扔水球哦～", "Chưa đến lượt bạn!"));
      return;
    }

    const enemyId = 1 - shooter;
    const enemyBoard = state.boards[enemyId];
    const key = `${r},${c}`;
    if (enemyBoard.shots[key]) return;

    const hitShip = enemyBoard.ships.find((s) => s.cells.some(([sr, sc]) => sr === r && sc === c));
    const shooterName = shooter === 0 ? tShort("噜噜", "Lulu") : tShort("噜妹", "Lumei");

    if (hitShip) {
      enemyBoard.shots[key] = "hit";
      const sunk = isShipSunk(enemyBoard, hitShip);
      const def = BS_FLEET.find((f) => f.id === hitShip.id);
      sound.playBoom();
      state.fxList.push({ r, c, kind: sunk ? "sunk" : "hit", born: performance.now(), text: sunk ? `💥 击沉!` : "💥 命中!" });

      if (sunk) {
        ui.showToast(
          t(`💥 ${shooterName} 击沉了【${def.icon} ${def.zh}】！奖励连炸！`, `💥 ${shooterName} đánh chìm ${def.icon} ${def.vi}!`)
        );
      } else {
        ui.showToast(t(`💥 ${shooterName} 命中水豚泳圈！继续连炸！`, `💥 ${shooterName} bắn trúng! Bắn tiếp!`));
      }

      // Check victory
      if (countRemainingShips(enemyBoard) === 0) {
        state.winnerId = shooter;
        state.phase = "OVER";
        state.viewingOwn = false;
        state.statusText = t(`🏆 ${shooterName} 赢得温泉海战胜利！`, `🏆 ${shooterName} thắng Bắn Tàu!`);
        sound.playWin();
        updateUI();
        if (!fromRemote) net.send({ gameType: "battleship", eventType: "BS_FIRE", shooter, r, c });
        showWinModal(shooter);
        return;
      }

      state.statusText = t(`🔥 ${shooterName} 命中连击！请再扔一颗水球`, `🔥 ${shooterName} trúng rồi! Ném tiếp!`);
    } else {
      enemyBoard.shots[key] = "miss";
      sound.playSplash();
      state.fxList.push({ r, c, kind: "miss", born: performance.now(), text: "💧" });
      state.turn = enemyId;
      const nextName = enemyId === 0 ? tShort("噜噜", "Lulu") : tShort("噜妹", "Lumei");
      state.statusText = t(`💧 扑通落空！轮到 ${nextName} 反击`, `💧 Trượt rồi! Đến lượt ${nextName}`);

      if (net.mode === "local" && !fromRemote) {
        setTimeout(() => {
          if (state.active && state.phase === "BATTLE" && state.winnerId === null) {
            state.viewingOwn = false;
            state.coverText = t(`🔄 请把手机交给 ${nextName} 扔水球`, `🔄 Đưa máy cho ${nextName} tấn công`);
            updateUI();
          }
        }, 720);
      }
    }

    updateUI();
    if (!fromRemote) net.send({ gameType: "battleship", eventType: "BS_FIRE", shooter, r, c });
  }

  function useSonarAt(r, c, fromRemote = false) {
    if (!state.active || state.phase !== "BATTLE" || state.winnerId !== null) return;
    const shooter = state.turn;
    const myBoard = state.boards[shooter];
    const enemyBoard = state.boards[1 - shooter];
    if (myBoard.sonarUsed) return;
    if (!fromRemote && net.mode === "online" && net.role !== shooter) return;

    myBoard.sonarUsed = true;
    state.sonarArmed = false;

    let count = 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= BS_GRID_N || cc < 0 || cc >= BS_GRID_N) continue;
        const has = enemyBoard.ships.some((s) => s.cells.some(([sr, sc]) => sr === rr && sc === cc));
        if (has) count += 1;
      }
    }
    myBoard.sonarMarks.push({ r, c, count });
    sound.playSweet();
    state.fxList.push({ r, c, kind: "sonar", born: performance.now(), text: `📡 ${count}格` });

    const shooterName = shooter === 0 ? tShort("噜噜", "Lulu") : tShort("噜妹", "Lumei");
    ui.showToast(
      t(
        `📡 ${shooterName} 橘子声呐扫描 3×3 区域：探测到 ${count} 格泳圈！`,
        `📡 Sonar 3×3 của ${shooterName}: phát hiện ${count} ô phao!`
      )
    );
    updateUI();
    if (!fromRemote) net.send({ gameType: "battleship", eventType: "BS_SONAR", shooter, r, c });
  }

  function showWinModal(winnerId) {
    const name = winnerId === 0 ? t("🧡 噜噜 Lulu", "🧡 Lulu") : t("💖 噜妹 Lumei", "💖 Lumei");
    ui.openModal({
      ribbon: t("🚢 温泉海战结算", "🚢 Kết quả Bắn Tàu"),
      icon: "🏆",
      title: t(`${name} 炸光了对方的水豚舰队！`, `${name} chiến thắng!`),
      desc: t("所有隐藏在温泉池里的泳圈浮船已全部击沉！", "Toàn bộ đội phao Capybara đối phương đã bị đánh chìm!"),
      buttons: [
        {
          text: t("🔄 再战一局", "🔄 Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            initNewMatch();
            updateUI();
            sendSync("BS_REMATCH", { toast: t("🚢 温泉海战重新布阵！", "🚢 Bố trí ván mới!") });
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
      <div id="bs-header" class="arc-header"></div>
      <div id="bs-status" class="arc-status-pill"></div>
      <div id="bs-fleet-bar" class="bs-fleet-bar"></div>
      <div id="bs-board-wrap" class="arc-board-wrap">
        <canvas id="bs-canvas" class="arc-canvas"></canvas>
        <div id="bs-cover" class="bs-cover hidden">
          <div style="font-size:44px;">🙈🛁</div>
          <div id="bs-cover-text" style="font-size:15px;font-weight:900;line-height:1.45;"></div>
          <button id="bs-cover-btn" class="m-btn m-btn-gold" style="flex:0 0 auto;padding:10px 26px;">✅ 我接过手机啦 • Sẵn sàng</button>
        </div>
      </div>
      <div id="bs-footer" class="arc-footer"></div>
    `;

    state.canvas = document.getElementById("bs-canvas");
    state.ctx = state.canvas.getContext("2d");
    state.canvas.addEventListener("pointerdown", onCanvasTap);
    document.getElementById("bs-cover-btn").onclick = () => {
      state.coverText = "";
      updateUI();
    };
    resizeCanvas();
    requestAnimationFrame(resizeCanvas);
  }

  function resizeCanvas() {
    const wrap = document.getElementById("bs-board-wrap");
    if (!wrap || !state.canvas) return;
    const rect = wrap.getBoundingClientRect();
    const maxW = Math.min(rect.width - 8, (window.innerWidth || 412) - 28);
    const maxH = rect.height - 8;
    const size = Math.max(220, Math.floor(Math.min(maxW, maxH, 400)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.boardPx = size;
    state.cellPx = size / BS_GRID_N;
    state.canvas.style.width = `${size}px`;
    state.canvas.style.height = `${size}px`;
    state.canvas.width = Math.round(size * dpr);
    state.canvas.height = Math.round(size * dpr);
    state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function onCanvasTap(ev) {
    if (!state.active || state.coverText) return;
    const rect = state.canvas.getBoundingClientRect();
    const c = Math.floor((ev.clientX - rect.left) / state.cellPx);
    const r = Math.floor((ev.clientY - rect.top) / state.cellPx);
    if (r < 0 || r >= BS_GRID_N || c < 0 || c >= BS_GRID_N) return;

    const myRole = getMyRole();
    if (state.phase === "SETUP") {
      if (state.boards[myRole].ready) return;
      const ok = tryPlaceShip(state.boards[myRole], state.selectedShipId, r, c, state.placeVertical);
      if (ok) {
        sound.playHop();
        updateUI();
      } else {
        sound.playAlert();
        ui.showToast(t("位置放不下或重叠了，试试点「↻ 旋转」", "Không đặt được, thử xoay hướng!"));
      }
      return;
    }

    if (state.phase === "BATTLE") {
      if (state.viewingOwn) {
        state.viewingOwn = false;
        updateUI();
        return;
      }
      if (state.sonarArmed) {
        useSonarAt(r, c, false);
      } else {
        fireAt(r, c, false);
      }
    }
  }

  function updateUI() {
    if (!state.active) return;
    const header = document.getElementById("bs-header");
    const statusEl = document.getElementById("bs-status");
    const fleetBar = document.getElementById("bs-fleet-bar");
    const footer = document.getElementById("bs-footer");
    const coverEl = document.getElementById("bs-cover");
    const coverTxt = document.getElementById("bs-cover-text");

    const myRole = getMyRole();
    const enemyRole = 1 - myRole;
    const p0Left = countRemainingShips(state.boards[0]);
    const p1Left = countRemainingShips(state.boards[1]);

    if (header) {
      const p0Act = state.phase === "BATTLE" ? state.turn === 0 : myRole === 0;
      const p1Act = state.phase === "BATTLE" ? state.turn === 1 : myRole === 1;
      header.innerHTML = `
        <div class="arc-seat${p0Act ? " active" : ""}">
          <img src="${getSkinSrc(0)}" alt="Lulu" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">🧡 ${tShort("噜噜", "Lulu")}</div>
            <div class="arc-seat-sub">${state.phase === "SETUP" ? (state.boards[0].ready ? "✅ 已布阵" : "🔧 布阵中") : tShort(`剩余 ${p0Left}/5 船`, `Còn ${p0Left}/5`)}</div>
          </div>
        </div>
        <div class="arc-seat${p1Act ? " active" : ""}">
          <img src="${getSkinSrc(1)}" alt="Lumei" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">💖 ${tShort("噜妹", "Lumei")}</div>
            <div class="arc-seat-sub">${state.phase === "SETUP" ? (state.boards[1].ready ? "✅ 已布阵" : "🔧 布阵中") : tShort(`剩余 ${p1Left}/5 船`, `Còn ${p1Left}/5`)}</div>
          </div>
        </div>
      `;
    }

    if (statusEl) {
      if (state.phase === "BATTLE" && state.viewingOwn) {
        statusEl.textContent = t("🛁 正在查看【我的温泉池】（点击切换回攻击）", "🛁 Đang xem bể của mình (chạm để quay lại)");
      } else if (state.sonarArmed) {
        statusEl.textContent = t("📡 声呐已激活！点敌方池任意格扫描 3×3", "📡 Sonar sẵn sàng! Chạm 1 ô để quét 3×3");
      } else {
        statusEl.textContent = state.statusText;
      }
    }

    if (fleetBar) {
      if (state.phase === "SETUP") {
        fleetBar.innerHTML = BS_FLEET.map(
          (f) =>
            `<button type="button" class="bs-ship-pill${state.selectedShipId === f.id ? " selected" : ""}" data-sid="${f.id}">${f.icon}${tShort(f.zh, f.vi)}(${f.len})</button>`
        ).join("");
        fleetBar.querySelectorAll("[data-sid]").forEach((btn) => {
          btn.onclick = () => {
            state.selectedShipId = Number(btn.dataset.sid);
            updateUI();
          };
        });
      } else {
        const inspectBoard = state.viewingOwn ? state.boards[myRole] : state.boards[enemyRole];
        fleetBar.innerHTML = BS_FLEET.map((f) => {
          const ship = inspectBoard.ships.find((s) => s.id === f.id);
          const sunk = ship && isShipSunk(inspectBoard, ship);
          return `<span class="bs-ship-pill${sunk ? " sunk" : ""}">${f.icon}${f.len}格${sunk ? "💥" : ""}</span>`;
        }).join("");
      }
    }

    if (coverEl && coverTxt) {
      if (state.coverText) {
        coverTxt.textContent = state.coverText;
        coverEl.classList.remove("hidden");
      } else {
        coverEl.classList.add("hidden");
      }
    }

    if (footer) {
      if (state.phase === "SETUP") {
        const isLocked = state.boards[myRole].ready;
        footer.innerHTML = `
          <button id="bs-rot" class="arc-btn m-btn-teal" ${isLocked ? "disabled" : ""}>${state.placeVertical ? "↕️ 竖放" : "↔️ 横放"}</button>
          <button id="bs-rand" class="arc-btn m-btn-gold" ${isLocked ? "disabled" : ""}>🎲 随机排</button>
          <button id="bs-ready" class="arc-btn m-btn-green" ${isLocked ? "disabled" : ""}>${isLocked ? "⏳ 等对方" : "✅ 藏好了!"}</button>
          <button id="bs-chat" class="arc-btn arc-btn-sm m-btn-pink">💬</button>
        `;
        document.getElementById("bs-rot").onclick = () => {
          state.placeVertical = !state.placeVertical;
          updateUI();
        };
        document.getElementById("bs-rand").onclick = () => {
          state.boards[myRole].ships = randomLayout();
          sound.playCard();
          updateUI();
        };
        document.getElementById("bs-ready").onclick = lockSetupForCurrent;
        document.getElementById("bs-chat").onclick = () => window.app?.openQuickChatModal();
      } else {
        const myBoard = state.boards[myRole];
        const canAct = state.phase === "BATTLE" && (net.mode === "local" || net.role === state.turn);
        footer.innerHTML = `
          <button id="bs-view" class="arc-btn m-btn-teal">${state.viewingOwn ? "🎯 切回攻击池" : "🛁 看我的泳圈"}</button>
          <button id="bs-sonar" class="arc-btn ${state.sonarArmed ? "m-btn-pink" : "m-btn-gold"}" ${myBoard.sonarUsed || !canAct ? "disabled" : ""}>${myBoard.sonarUsed ? "📡 已用完" : state.sonarArmed ? "📡 取消声呐" : "📡 声呐(×1)"}</button>
          <button id="bs-chat" class="arc-btn arc-btn-sm m-btn-pink">💬</button>
        `;
        document.getElementById("bs-view").onclick = () => {
          state.viewingOwn = !state.viewingOwn;
          state.sonarArmed = false;
          updateUI();
        };
        document.getElementById("bs-sonar").onclick = () => {
          if (myBoard.sonarUsed) return;
          state.viewingOwn = false;
          state.sonarArmed = !state.sonarArmed;
          updateUI();
        };
        document.getElementById("bs-chat").onclick = () => window.app?.openQuickChatModal();
      }
    }
  }

  function drawShipSprite(ctx, ship, cellPx, now, sunkTint = false) {
    const def = BS_FLEET.find((f) => f.id === ship.id);
    const img = def ? getArcadeImg(def.imgKey) : null;
    const x0 = ship.c * cellPx;
    const y0 = ship.r * cellPx;
    const spanW = (ship.vertical ? 1 : ship.len) * cellPx;
    const spanH = (ship.vertical ? ship.len : 1) * cellPx;
    const cx = x0 + spanW * 0.5;
    const cy = y0 + spanH * 0.5;
    const bob = Math.sin(now * 0.0032 + ship.id * 1.4) * 1.8;

    ctx.save();
    ctx.translate(cx, cy + bob);

    // Subtle water shadow beneath float
    ctx.fillStyle = "rgba(6, 46, 62, 0.34)";
    ctx.beginPath();
    ctx.roundRect(-spanW * 0.45, -spanH * 0.42 + 4, spanW * 0.9, spanH * 0.84, cellPx * 0.32);
    ctx.fill();

    if (img && img.complete && img.naturalWidth > 0) {
      if (ship.vertical) ctx.rotate(Math.PI / 2);
      const drawW = ship.len * cellPx * 0.96;
      const drawH = cellPx * 0.92;
      if (sunkTint) ctx.filter = "brightness(0.72) saturate(0.75)";
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.filter = "none";
    } else {
      // Fallback glossy float pill
      ctx.fillStyle = sunkTint ? "#795548" : "#ffb74d";
      ctx.strokeStyle = "#6d3b1e";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(-spanW * 0.44, -spanH * 0.42, spanW * 0.88, spanH * 0.84, cellPx * 0.34);
      ctx.fill();
      ctx.stroke();
      ctx.font = `bold ${Math.round(cellPx * 0.52)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(def ? def.icon : "🛟", 0, 1);
    }

    if (sunkTint) {
      ctx.strokeStyle = "#ffca28";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.roundRect(-spanW * 0.46, -spanH * 0.44, spanW * 0.92, spanH * 0.88, cellPx * 0.3);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawPool(now) {
    const ctx = state.ctx;
    if (!ctx) return;
    const S = state.boardPx;
    const C = state.cellPx;

    // 1. Hot-Spring Backdrop (Colab illustrated bg_hotspring.webp)
    const bg = getArcadeImg("bg_hotspring");
    if (bg && bg.complete && bg.naturalWidth > 0) {
      ctx.drawImage(bg, 0, 0, S, S);
      // Soft aqua veil so grid and markers stay super legible
      ctx.fillStyle = "rgba(10, 88, 114, 0.24)";
      ctx.fillRect(0, 0, S, S);
    } else {
      const grad = ctx.createLinearGradient(0, 0, S, S);
      grad.addColorStop(0, "#4ecce0");
      grad.addColorStop(1, "#187a96");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
    }

    // Gentle animated water caustics shimmer
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      const phase = (now * 0.0005 + i * 0.27) % 1;
      const rx = ((i * 97 + 45) % (S - 40)) + 20;
      const ry = ((i * 131 + 55) % (S - 40)) + 20;
      ctx.globalAlpha = (1 - phase) * 0.35;
      ctx.beginPath();
      ctx.arc(rx, ry, 8 + phase * 32, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Crisp 8x8 Hot-Spring Grid Cells
    for (let r = 0; r < BS_GRID_N; r++) {
      for (let c = 0; c < BS_GRID_N; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? "rgba(255,255,255,0.08)" : "rgba(0,40,56,0.08)";
        ctx.fillRect(c * C, r * C, C, C);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
        ctx.lineWidth = 1;
        ctx.strokeRect(c * C + 0.5, r * C + 0.5, C - 1, C - 1);
      }
    }

    const myRole = getMyRole();
    const enemyRole = 1 - myRole;
    const showBoard =
      state.phase === "SETUP"
        ? state.boards[myRole]
        : state.viewingOwn
          ? state.boards[myRole]
          : state.boards[enemyRole];
    const revealAllShips = state.phase === "SETUP" || state.viewingOwn || state.phase === "OVER";

    // 3. Draw Visible Floats (all in Setup/Own/Over, or SUNK floats on Enemy pool)
    showBoard.ships.forEach((ship) => {
      const sunk = isShipSunk(showBoard, ship);
      if (revealAllShips || sunk) {
        drawShipSprite(ctx, ship, C, now, sunk);
      }
    });

    // Highlight selected ship outline during SETUP
    if (state.phase === "SETUP") {
      const sel = showBoard.ships.find((s) => s.id === state.selectedShipId);
      if (sel) {
        const pulse = 0.55 + 0.45 * Math.sin(now * 0.008);
        ctx.strokeStyle = `rgba(255, 235, 59, ${pulse})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(
          sel.c * C + 2,
          sel.r * C + 2,
          (sel.vertical ? 1 : sel.len) * C - 4,
          (sel.vertical ? sel.len : 1) * C - 4,
          10
        );
        ctx.stroke();
      }
    }

    // 4. Draw Sonar Marks on Enemy Board
    if (state.phase === "BATTLE" && !state.viewingOwn) {
      const marks = state.boards[myRole].sonarMarks || [];
      marks.forEach((m) => {
        ctx.save();
        ctx.strokeStyle = "rgba(255, 235, 59, 0.85)";
        ctx.lineWidth = 2.2;
        ctx.setLineDash([5, 4]);
        const x0 = Math.max(0, m.c - 1) * C + 2;
        const y0 = Math.max(0, m.r - 1) * C + 2;
        const x1 = Math.min(BS_GRID_N, m.c + 2) * C - 2;
        const y1 = Math.min(BS_GRID_N, m.r + 2) * C - 2;
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(45, 24, 8, 0.85)";
        ctx.beginPath();
        ctx.roundRect(m.c * C + 4, m.r * C + C * 0.56, C - 8, C * 0.4, 6);
        ctx.fill();
        ctx.fillStyle = "#ffeb3b";
        ctx.font = `900 ${Math.round(C * 0.28)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`📡${m.count}`, (m.c + 0.5) * C, m.r * C + C * 0.76);
        ctx.restore();
      });
    }

    // 5. Draw Shots (Miss splashes & Hit flames)
    Object.entries(showBoard.shots).forEach(([key, res]) => {
      const [r, c] = key.split(",").map(Number);
      const cx = (c + 0.5) * C;
      const cy = (r + 0.5) * C;
      if (res === "miss") {
        ctx.beginPath();
        ctx.arc(cx, cy, C * 0.27, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.36)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.82)";
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.font = `${Math.round(C * 0.38)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("💧", cx, cy + 1);
      } else if (res === "hit") {
        ctx.beginPath();
        ctx.arc(cx, cy, C * 0.33, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 87, 34, 0.82)";
        ctx.fill();
        ctx.strokeStyle = "#fff3cd";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = `${Math.round(C * 0.48)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("💥", cx, cy + 1);
      }
    });

    // 6. Expanding Splash / Explosion / Sonar FX
    state.fxList = state.fxList.filter((f) => now - f.born < 900);
    state.fxList.forEach((f) => {
      const p = (now - f.born) / 900;
      const cx = (f.c + 0.5) * C;
      const cy = (f.r + 0.5) * C;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.beginPath();
      ctx.arc(cx, cy, C * (0.25 + p * (f.kind === "sonar" ? 1.8 : 0.85)), 0, Math.PI * 2);
      ctx.strokeStyle = f.kind === "miss" ? "#e0f7fa" : f.kind === "sonar" ? "#ffeb3b" : "#ff6d00";
      ctx.lineWidth = 3.2;
      ctx.stroke();
      if (f.text) {
        ctx.font = "900 13px sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#3e1c0a";
        ctx.strokeText(f.text, cx, cy - p * 26);
        ctx.fillStyle = "#fff8e1";
        ctx.fillText(f.text, cx, cy - p * 26);
      }
      ctx.restore();
    });
  }

  function startLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const tick = (now) => {
      if (!state.active) return;
      drawPool(now);
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function enter() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.active = true;
    initNewMatch();
    mountDOM();
    sound.playBgm("arcade");
    updateUI();
    startLoop();
    if (net.mode === "online" && net.role === 0) sendSync("SYNC_FULL");
  }

  function enterAsGuest() {
    enter();
  }

  function exit() {
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    state.active = false;
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "battleship") return;
    if (data.eventType === "BS_READY" && typeof data.playerId === "number" && Array.isArray(data.ships)) {
      state.boards[data.playerId].ships = data.ships;
      state.boards[data.playerId].ready = true;
      ui.showToast(t("✅ 对方已藏好所有水豚泳圈！", "✅ Đối phương đã bố trí xong!"));
      if (state.boards[0].ready && state.boards[1].ready && state.phase === "SETUP") {
        startBattlePhase();
      } else {
        updateUI();
      }
      return;
    }
    if (data.eventType === "BS_FIRE" && typeof data.r === "number" && typeof data.c === "number") {
      fireAt(data.r, data.c, true);
      return;
    }
    if (data.eventType === "BS_SONAR" && typeof data.r === "number" && typeof data.c === "number") {
      useSonarAt(data.r, data.c, true);
      return;
    }
    if (data.eventType === "BS_REMATCH" || data.eventType === "SYNC_FULL") {
      if (data.eventType === "BS_REMATCH") {
        initNewMatch();
        if (data.extra?.toast) ui.showToast(data.extra.toast);
      } else if (data.phase === "BATTLE" && Array.isArray(data.boards)) {
        state.phase = data.phase;
        state.turn = data.turn || 0;
        state.winnerId = typeof data.winnerId === "number" ? data.winnerId : null;
        state.boards = data.boards;
      } else if (Array.isArray(data.boards) && data.boards[0]?.ready) {
        // Host already finished setup before guest joined!
        state.boards[0] = data.boards[0];
      }
      updateUI();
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
