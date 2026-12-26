// Capybara Ludo / Cờ Cá Ngựa (水豚飞行棋 v11)
// Complete High-Craft Overhaul:
// - Real 3D Tumbling Ivory-Gold Cube Dice Overlay + Live Mini Die
// - Smooth Step-by-Step Parabolic Hop Animations with Squash-and-Stretch & Tile Ripples
// - Curved Sky-Arc Airplane Flight (+12), Electric Color-Hop (+4), Spinning Kickback-to-Yard Arcs!
// - Translucent Porcelain Stepping Stones over Colab Storybook Garden Backdrop + 3D AI Capybara Figurines
import { t, tShort, getLangMode, prefersReducedMotion } from "../i18n.js?v=18";
import { computeLudoValidTokens, computeLudoDestination, checkLudoWin, LUDO_SAFE_TRACK_SET } from "../core/rules.js?v=18";
import { sound } from "../audio.js?v=18";
import { net } from "../network.js?v=18";
import { getSkinSprite, getSkinSrc, getArcadeImg, getArcadeImgSrc } from "../skins.js?v=18";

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

const LUDO_PLAYER_DEFS = [
  {
    id: 0,
    skinPid: 0,
    aiImgKey: null,
    zh: "噜噜",
    vi: "Lulu",
    emoji: "🧡",
    color: "#f57c00",
    light: "#ffe0b2",
    soft: "rgba(255, 224, 178, 0.78)",
    dark: "#a64b00",
    colorSlot: 0,
    startIdx: 0,
    yard: [[1.45, 10.45], [3.55, 10.45], [1.45, 12.55], [3.55, 12.55]],
    yardBox: [0, 9, 6, 6],
    homeStretch: [[7,13],[7,12],[7,11],[7,10],[7,9]],
    goalPos: [7, 7.92],
  },
  {
    id: 1,
    skinPid: 1,
    aiImgKey: null,
    zh: "噜妹",
    vi: "Lumei",
    emoji: "💖",
    color: "#e91e63",
    light: "#f8bbd0",
    soft: "rgba(248, 187, 208, 0.78)",
    dark: "#9c0d43",
    colorSlot: 2,
    startIdx: 26,
    yard: [[10.45, 1.45], [12.55, 1.45], [10.45, 3.55], [12.55, 3.55]],
    yardBox: [9, 0, 6, 6],
    homeStretch: [[7,1],[7,2],[7,3],[7,4],[7,5]],
    goalPos: [7, 6.08],
  },
  {
    id: 2,
    skinPid: -1,
    aiImgKey: "ludo_ai_kiwi",
    zh: "猕猴豚 AI",
    vi: "Kiwi AI",
    emoji: "🥝",
    color: "#00897b",
    light: "#b2dfdb",
    soft: "rgba(178, 223, 219, 0.78)",
    dark: "#004d40",
    colorSlot: 1,
    startIdx: 13,
    yard: [[1.45, 1.45], [3.55, 1.45], [1.45, 3.55], [3.55, 3.55]],
    yardBox: [0, 0, 6, 6],
    homeStretch: [[1,7],[2,7],[3,7],[4,7],[5,7]],
    goalPos: [6.08, 7],
  },
  {
    id: 3,
    skinPid: -1,
    aiImgKey: "ludo_ai_taro",
    zh: "香芋豚 AI",
    vi: "Taro AI",
    emoji: "🍇",
    color: "#7e57c2",
    light: "#d1c4e9",
    soft: "rgba(209, 196, 233, 0.78)",
    dark: "#4527a0",
    colorSlot: 3,
    startIdx: 39,
    yard: [[10.45, 10.45], [12.55, 10.45], [10.45, 12.55], [12.55, 12.55]],
    yardBox: [9, 9, 6, 6],
    homeStretch: [[13,7],[12,7],[11,7],[10,7],[9,7]],
    goalPos: [7.92, 7],
  },
];

const LUDO_SLOT_COLORS = ["#ffb74d", "#80cbc4", "#f48fb1", "#b39ddb"];
const LUDO_DICE_ROTATIONS = {
  1: "rotateX(0deg) rotateY(0deg)",
  2: "rotateX(0deg) rotateY(-90deg)",
  3: "rotateX(0deg) rotateY(180deg)",
  4: "rotateX(0deg) rotateY(90deg)",
  5: "rotateX(-90deg) rotateY(0deg)",
  6: "rotateX(90deg) rotateY(0deg)",
};

function ludoEaseOutCubic(tVal) { return 1 - Math.pow(1 - tVal, 3); }
function ludoEaseInOutQuad(tVal) { return tVal < 0.5 ? 2 * tVal * tVal : 1 - Math.pow(-2 * tVal + 2, 2) / 2; }
function ludoRoundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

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
    resultRecorded: false,
    aiTimer: null,
    orientTimer: null,
    timers: [],
    rafId: null,
    canvas: null,
    ctx: null,
    boardPx: 340,
    cellPx: 22,
    tokenDrawCoords: [],

    // Rich Canvas Animation Layers!
    activeMove: null,    // { playerId, tokenIdx, segments: [{from:[gx,gy], to:[gx,gy], dur, arcH, kind, sound, onStart}], segIdx, segStart, onComplete }
    kickAnims: [],       // [{ playerId, tokenIdx, from:[gx,gy], to:[gx,gy], start, dur }]
    ripples: [],         // [{ gx, gy, color, born, maxR }]
    particles: [],       // [{ x, y, vx, vy, col, r, born, life }]
    flightTrail: null,   // { from:[gx,gy], to:[gx,gy], color, born, dur }
    burstEffects: [],    // [{ gx, gy, text, color, born }]
    boardShakeUntil: 0,
  };

  function getDef(pid) { return LUDO_PLAYER_DEFS[pid] || LUDO_PLAYER_DEFS[0]; }
  function getActivePlayer() { return state.players[state.turnIdx] || state.players[0]; }

  function canLocalControl(player) {
    if (!player || player.isAi) return false;
    if (net.mode === "local") return true;
    return net.role === player.id;
  }

  function later(fn, ms) {
    const id = setTimeout(() => {
      state.timers = state.timers.filter((x) => x !== id);
      if (state.active) fn();
    }, ms);
    state.timers.push(id);
    return id;
  }

  function resetDiceOverlayUI() {
    const overlay = document.getElementById("ludo-dice-overlay");
    if (overlay) overlay.classList.add("hidden");
    const cube = document.getElementById("ludo-cube-dice");
    if (cube) cube.classList.remove("rolling", "landed");
    const pop = document.getElementById("ludo-dice-pop");
    if (pop) pop.classList.remove("show");
    const badge = document.getElementById("ludo-dice-badge");
    if (badge) badge.classList.remove("rolling");
  }

  function clearTimers() {
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    if (state.orientTimer) { clearTimeout(state.orientTimer); state.orientTimer = null; }
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    resetDiceOverlayUI();
  }

  function getTokenGridCoord(pid, tokenIdx, progress) {
    const def = getDef(pid);
    if (progress < 0) return def.yard[tokenIdx];
    if (progress <= 50) return LUDO_TRACK[(def.startIdx + progress) % 52];
    if (progress <= 55) return def.homeStretch[progress - 51];
    return def.goalPos;
  }

  function getTrackIdx(pid, progress) {
    if (progress < 0 || progress > 50) return -1;
    return (getDef(pid).startIdx + progress) % 52;
  }

  function addBurst(gx, gy, text, color = "#ff6f00") {
    state.burstEffects.push({ gx, gy, text, color, born: performance.now() });
  }

  function addRipple(gx, gy, color = "#ffca28", maxR = 1.15) {
    state.ripples.push({ gx, gy, color, born: performance.now(), maxR });
  }

  function spawnParticlesAtGrid(gx, gy, color = "#ffca28", count = 12) {
    const cx = (gx + 0.5) * state.cellPx;
    const cy = (gy + 0.5) * state.cellPx;
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 1.2 + Math.random() * 2.6;
      state.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.9,
        col: i % 2 === 0 ? color : "#fff8e1",
        r: 2.4 + Math.random() * 2.6,
        born: now,
        life: 520 + Math.random() * 220,
      });
    }
  }

  function buildNewMatch(playerCount = 2, firstPlayer = 0) {
    state.playerCount = playerCount === 4 ? 4 : 2;
    const ids = state.playerCount === 4 ? [0, 2, 1, 3] : [0, 1];
    state.players = ids.map((id) => ({
      id,
      isAi: id >= 2,
      tokens: [0, -1, -1, -1],
    }));
    const startPid = firstPlayer === 1 ? 1 : 0;
    const foundIdx = state.players.findIndex((p) => p.id === startPid);
    state.turnIdx = foundIdx >= 0 ? foundIdx : 0;
    state.phase = "ROLL";
    state.diceVal = 0;
    state.consecutiveSixes = 0;
    state.validTokenIds = [];
    state.winnerId = null;
    state.resultRecorded = false;
    state.activeMove = null;
    state.kickAnims = [];
    state.ripples = [];
    state.particles = [];
    state.flightTrail = null;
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
    return computeLudoValidTokens(player.tokens, roll);
  }

  function renderMiniDieFace(val) {
    const el = document.getElementById("ludo-dice-badge");
    if (!el) return;
    if (!val || val < 1 || val > 6) {
      el.innerHTML = `<span style="font-size:21px;">🎲</span>`;
      return;
    }
    const pipMap = {
      1: [4],
      2: [0, 8],
      3: [0, 4, 8],
      4: [0, 2, 6, 8],
      5: [0, 2, 4, 6, 8],
      6: [0, 2, 3, 5, 6, 8],
    };
    const isRed = val === 1 || val === 4;
    const set = new Set(pipMap[val]);
    let html = `<div class="ludo-mini-pips">`;
    for (let i = 0; i < 9; i++) {
      html += `<span class="ludo-pip${set.has(i) ? (isRed ? " on red" : " on") : ""}"></span>`;
    }
    html += `</div>`;
    el.innerHTML = html;
  }

  function play3dDiceAnimation(roll, colorHex, onFinished) {
    const overlay = document.getElementById("ludo-dice-overlay");
    const cube = document.getElementById("ludo-cube-dice");
    const pop = document.getElementById("ludo-dice-pop");
    const badge = document.getElementById("ludo-dice-badge");

    if (badge) {
      badge.classList.add("rolling");
      badge.innerHTML = `<span style="font-size:20px;">🎲</span>`;
    }

    if (!overlay || !cube) {
      later(() => {
        if (badge) badge.classList.remove("rolling");
        renderMiniDieFace(roll);
        if (onFinished) onFinished();
      }, 480);
      return;
    }

    overlay.classList.remove("hidden");
    if (pop) {
      pop.classList.remove("show");
      pop.textContent = `${roll}`;
      pop.style.color = colorHex || "#ffeb3b";
    }
    cube.style.transition = "none";
    cube.style.transform = "";
    cube.classList.remove("landed");
    cube.querySelectorAll(".cube-face.active-face").forEach((el) => el.classList.remove("active-face"));
    cube.classList.add("rolling");

    // Spin dramatically for 560ms, then snap with spring easing onto the exact face!
    later(() => {
      cube.classList.remove("rolling");
      const winFace = cube.querySelector(`.face-${roll}`);
      if (winFace) winFace.classList.add("active-face");
      void cube.offsetWidth;
      cube.style.transition = "transform 0.34s cubic-bezier(0.22, 1.38, 0.36, 1)";
      cube.style.transform = `${LUDO_DICE_ROTATIONS[roll] || LUDO_DICE_ROTATIONS[1]} scale(1.08)`;
      later(() => {
        if (state.active) cube.classList.add("landed");
      }, 170);
      sound.playDiceDone();
      if (pop) {
        pop.textContent = roll === 6 ? tShort("🎉 6点!", "🎉 Điểm 6!") : tShort(`${roll}点`, `${roll} điểm`);
        pop.classList.add("show");
      }
      if (badge) {
        badge.classList.remove("rolling");
        renderMiniDieFace(roll);
      }

      // Hold the landed 3D die briefly so player clearly enjoys the roll, then fade out!
      later(() => {
        overlay.classList.add("hidden");
        if (onFinished) onFinished();
      }, 480);
    }, 560);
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

  // Build exact animated trajectory segments (takeoff, step-by-step hops, bounce-back, +4 jump, +12 flight!)
  function executeMove(tokenIdx, fromRemote = false) {
    if (!state.active || state.winnerId !== null || state.activeMove) return;
    const player = getActivePlayer();
    if (!player) return;
    if (!fromRemote && !player.isAi && !canLocalControl(player)) return;
    if (!state.validTokenIds.includes(tokenIdx)) return;

    const def = getDef(player.id);
    const oldProg = player.tokens[tokenIdx];
    const roll = state.diceVal;
    let bonusRoll = roll === 6;
    let toastMsg = "";
    const segments = [];
    const movePlan = computeLudoDestination(oldProg, roll, { startIdx: def.startIdx });
    if (!movePlan.valid) return;
    let finalProg = movePlan.finalProg;

    if (movePlan.tookOff) {
      segments.push({
        from: getTokenGridCoord(player.id, tokenIdx, -1),
        to: getTokenGridCoord(player.id, tokenIdx, 0),
        dur: 380,
        arcH: 2.2,
        kind: "takeoff",
        onStart: () => {
          sound.playHop();
          addBurst(...getTokenGridCoord(player.id, tokenIdx, 0), tShort("🛫 起飞!", "🛫 Xuất quân!"), def.color);
        },
        onEnd: () => {
          const gc = getTokenGridCoord(player.id, tokenIdx, 0);
          addRipple(gc[0], gc[1], def.color, 1.3);
          spawnParticlesAtGrid(gc[0], gc[1], def.color, 10);
        },
      });
      toastMsg = t(`🛫 ${def.zh} 派出 1 只小水豚起飞！`, `🛫 ${def.vi} xuất quân!`);
    } else {
      // Build individual step-by-step hops (including smooth bounce-back past 56!)
      let cursor = oldProg;
      for (const next of movePlan.steps) {
        const fromC = getTokenGridCoord(player.id, tokenIdx, cursor);
        const toC = getTokenGridCoord(player.id, tokenIdx, next);
        segments.push({
          from: fromC,
          to: toC,
          dur: 175,
          arcH: 0.88,
          kind: "hop",
          onStart: () => { sound.playHop(); },
          onEnd: () => { addRipple(toC[0], toC[1], def.color, 0.85); },
        });
        cursor = next;
      }

      // Check Super Flight Shortcut (+12)
      if (movePlan.shortcut === "flight") {
        const fromFlight = getTokenGridCoord(player.id, tokenIdx, movePlan.landedProg);
        const toFlight = getTokenGridCoord(player.id, tokenIdx, finalProg);
        segments.push({
          from: fromFlight,
          to: toFlight,
          dur: 680,
          arcH: 2.8,
          kind: "flight",
          onStart: () => {
            sound.playPlane();
            state.flightTrail = { from: fromFlight, to: toFlight, color: def.color, born: performance.now(), dur: 980 };
            addBurst(fromFlight[0], fromFlight[1], tShort("✈️ 超级航线 +12!", "✈️ Bay tắt +12!"), "#0288d1");
          },
          onEnd: () => {
            addRipple(toFlight[0], toFlight[1], "#29b6f6", 1.7);
            spawnParticlesAtGrid(toFlight[0], toFlight[1], "#29b6f6", 16);
          },
        });
        toastMsg = t(`✈️ ${def.zh} 触发超级航线，直飞 +12 格！`, `✈️ ${def.vi} bay tắt +12 ô!`);
      } else if (movePlan.shortcut === "boost") {
        // Same-color combo leap (+4)
        const fromJump = getTokenGridCoord(player.id, tokenIdx, movePlan.landedProg);
        const toJump = getTokenGridCoord(player.id, tokenIdx, finalProg);
        segments.push({
          from: fromJump,
          to: toJump,
          dur: 420,
          arcH: 1.85,
          kind: "boost",
          onStart: () => {
            sound.playSweet();
            addBurst(fromJump[0], fromJump[1], tShort("⚡ 同色跳 +4!", "⚡ Nhảy màu +4!"), def.color);
          },
          onEnd: () => {
            addRipple(toJump[0], toJump[1], def.color, 1.45);
            spawnParticlesAtGrid(toJump[0], toJump[1], "#ffeb3b", 12);
          },
        });
        toastMsg = t(`⚡ ${def.zh} 踩中同色格，向前连跳 +4 格！`, `⚡ ${def.vi} nhảy màu +4 ô!`);
      }
    }

    // Broadcast move immediately so partner's phone animates in sync!
    if (!fromRemote) {
      sendSync("LUDO_MOVE", { tokenIdx, roll });
    }

    state.phase = "ANIM";
    state.validTokenIds = [];
    updateUI();

    const finishLanding = () => {
      player.tokens[tokenIdx] = finalProg;
      state.activeMove = null;

      // Check kick opponents on shared outer track (non-safe tiles only)
      const landedTrack = getTrackIdx(player.id, finalProg);
      if (landedTrack >= 0 && !LUDO_SAFE_TRACK_SET.has(landedTrack)) {
        const kickedDefs = [];
        const now = performance.now();
        state.players.forEach((other) => {
          if (other.id === player.id) return;
          other.tokens.forEach((oProg, oIdx) => {
            if (getTrackIdx(other.id, oProg) === landedTrack) {
              const fromPos = LUDO_TRACK[landedTrack];
              const toYard = getDef(other.id).yard[oIdx];
              state.kickAnims.push({
                playerId: other.id,
                tokenIdx: oIdx,
                from: fromPos,
                to: toYard,
                start: now,
                dur: 620,
              });
              other.tokens[oIdx] = -1;
              kickedDefs.push(getDef(other.id));
            }
          });
        });
        if (kickedDefs.length) {
          bonusRoll = true;
          sound.playBuild();
          state.boardShakeUntil = prefersReducedMotion() ? 0 : performance.now() + 340;
          const gc = LUDO_TRACK[landedTrack];
          addBurst(gc[0], gc[1], tShort("💥 撞飞回老家!", "💥 Đá về chuồng!"), "#d84315");
          addRipple(gc[0], gc[1], "#ff5722", 1.9);
          spawnParticlesAtGrid(gc[0], gc[1], "#ff5722", 20);
          toastMsg = t(
            `💥 ${def.zh} 把 ${kickedDefs[0].zh} 撞回老家！奖励再掷一次！`,
            `💥 ${def.vi} đá văng ${kickedDefs[0].vi} về chuồng! Thêm lượt!`
          );
        }
      }

      // Check arrival at goal
      if (finalProg === 56) {
        sound.playCoin();
        const gc = def.goalPos;
        addBurst(gc[0], gc[1], tShort("👑 抵达终点!", "👑 Về đích!"), "#ffab00");
        spawnParticlesAtGrid(gc[0], gc[1], "#ffca28", 22);
        toastMsg = t(`🌟 ${def.zh} 有 1 只水豚抵达终点！`, `🌟 ${def.vi} về đích 1 quân!`);
        bonusRoll = true;
      }

      // Check overall winner
      if (checkLudoWin(player.tokens)) {
        state.winnerId = player.id;
        state.phase = "OVER";
        state.validTokenIds = [];
        state.statusText = t(`🏆 ${def.zh} 赢得水豚飞行棋冠军！`, `🏆 ${def.vi} vô địch Cờ Cá Ngựa!`);
        sound.playWin();
        recordWinOnce(player.id);
        updateUI();
        later(() => showWinModal(player.id), 450);
        return;
      }

      if (toastMsg) ui.showToast(toastMsg);
      if (roll === 6) state.consecutiveSixes += 1;
      else state.consecutiveSixes = 0;

      later(() => advanceTurn(bonusRoll), state.kickAnims.length ? 460 : 180);
    };

    // Start the step-by-step animation!
    state.activeMove = {
      playerId: player.id,
      tokenIdx,
      segments,
      segIdx: 0,
      segStart: performance.now(),
      onComplete: finishLanding,
    };
    if (segments[0]?.onStart) segments[0].onStart();
  }

  function rollDice(fromRemote = false, forcedRoll = null) {
    if (!state.active || state.phase !== "ROLL" || state.winnerId !== null || state.activeMove) return;
    const player = getActivePlayer();
    if (!fromRemote && !player.isAi && !canLocalControl(player)) {
      ui.showToast(t("还没轮到你掷骰子哦～", "Chưa đến lượt bạn tung xúc xắc!"));
      return;
    }

    const roll = forcedRoll || (Math.floor(Math.random() * 6) + 1);
    const def = getDef(player.id);
    state.diceVal = roll;
    state.phase = "ANIM";
    state.statusText = t(`🎲 ${def.zh} 正在掷骰子…`, `🎲 ${def.vi} đang tung xúc xắc...`);
    updateUI();
    sound.playDice();

    if (!fromRemote) sendSync("LUDO_ROLL", { roll });

    play3dDiceAnimation(roll, def.color, () => {
      if (!state.active || state.winnerId !== null) return;
      const valid = computeValidTokens(player, roll);
      state.validTokenIds = valid;

      if (valid.length === 0) {
        state.statusText = t(`${def.zh} 掷出 ${roll} 点，暂无可移动水豚`, `${def.vi} ra ${roll}, chưa có quân đi được`);
        updateUI();
        later(() => {
          if (state.active && state.winnerId === null) advanceTurn(false);
        }, 720);
        return;
      }

      state.phase = "CHOOSE";
      state.statusText = t(
        `${def.zh} 掷出 ${roll} 点！点击发光水豚前进`,
        `${def.vi} ra ${roll}! Chạm vào Capybara phát sáng`
      );
      updateUI();

      // Auto-move smoothly if only 1 unique choice exists
      const uniqueProgs = new Set(valid.map((i) => player.tokens[i]));
      if (uniqueProgs.size === 1) {
        if (!fromRemote && (canLocalControl(player) || (player.isAi && (net.mode === "local" || net.role === 0)))) {
          later(() => {
            if (state.active && state.phase === "CHOOSE" && getActivePlayer().id === player.id) {
              executeMove(valid[0], false);
            }
          }, 360);
        }
        return;
      }

      if (player.isAi && (net.mode === "local" || net.role === 0)) {
        state.aiTimer = setTimeout(() => pickAiMove(player, valid, roll), 520);
      }
    });
  }

  function pickAiMove(player, valid, roll) {
    if (!state.active || state.phase !== "CHOOSE") return;
    let bestIdx = valid[0];
    let bestScore = -999;

    valid.forEach((tIdx) => {
      const cur = player.tokens[tIdx];
      let sc = 0;
      if (cur < 0) {
        sc += 48;
      } else {
        const next = cur + roll > 56 ? 56 - (cur + roll - 56) : cur + roll;
        if (next === 56) sc += 120;
        if (next === 16) sc += 95;
        if (next > 50) sc += 55 + next;
        const trk = getTrackIdx(player.id, next);
        if (trk >= 0 && LUDO_SAFE_TRACK_SET.has(trk)) sc += 32;
        if (trk >= 0 && !LUDO_SAFE_TRACK_SET.has(trk)) {
          state.players.forEach((other) => {
            if (other.id !== player.id && other.tokens.some((op) => getTrackIdx(other.id, op) === trk)) {
              sc += 110;
            }
          });
        }
        sc += next * 0.6;
      }
      if (sc > bestScore) { bestScore = sc; bestIdx = tIdx; }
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
    }, 680);
  }

  function recordWinOnce(winnerId) {
    if (state.resultRecorded || winnerId === null || winnerId === undefined) return;
    state.resultRecorded = true;
    const winPlayer = state.players.find((p) => p.id === winnerId);
    const isAiWinner = Boolean(winPlayer && winPlayer.isAi) || winnerId >= 2;
    const def = getDef(winnerId);
    const done0 = (state.players.find((p) => p.id === 0)?.tokens || []).filter((p) => p >= 56).length;
    const done1 = (state.players.find((p) => p.id === 1)?.tokens || []).filter((p) => p >= 56).length;
    ui.recordResult?.({
      game: "ludo",
      winner: isAiWinner ? 1 : winnerId,
      scores: [done0, done1],
      isAi: isAiWinner,
      meta: {
        playerCount: state.playerCount,
        summaryZh: `${state.playerCount}人飞行棋 · ${def.zh} 4只抵达终点`,
        summaryVi: `Cờ Cá Ngựa ${state.playerCount}P · ${def.vi} về đích`,
      },
    });
  }

  function showWinModal(winnerId) {
    const def = getDef(winnerId);
    ui.openModal({
      ribbon: t("✈️ 水豚飞行棋结算", "✈️ Kết quả Cờ Cá Ngựa"),
      icon: "🏆",
      title: t(`${def.emoji} ${def.zh} 夺得冠军！`, `${def.emoji} ${def.vi} chiến thắng!`),
      desc: t("4 只小水豚全部率先抵达金色莲花终点！", "Cả 4 Capybara đã về đích đầu tiên!"),
      buttons: [
        {
          text: t("🔄 再来一局", "🔄 Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            const pick = ui.pickFirstTurn ? ui.pickFirstTurn() : { mode: "lulu", winner: 0, duel: null };
            buildNewMatch(state.playerCount, pick.winner);
            renderMiniDieFace(0);
            updateUI();
            sendSync("SYNC_FULL", { toast: t("✈️ 飞行棋新局开始！", "✈️ Bắt đầu ván mới!") });
            if (ui.announceFirstTurn) ui.announceFirstTurn(pick, { onApplyWinner: setFirstTurn });
          },
        },
        { text: t("🏠 返回大厅", "🏠 Về sảnh"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); ui.backToLobby(); } },
      ],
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
      <div id="ludo-seats" class="ludo-seats-grid"></div>
      <div id="ludo-status" class="arc-status-pill" role="status" aria-live="polite"></div>
      <div id="ludo-board-wrap" class="arc-board-wrap ludo-board-wrap">
        <div class="ludo-wooden-frame">
          <canvas id="ludo-canvas" class="arc-canvas ludo-canvas"></canvas>
        </div>
        <div id="ludo-dice-overlay" class="ludo-dice-overlay hidden" aria-hidden="true">
          <div class="ludo-dice-scene">
            <div id="ludo-cube-dice" class="cube ludo-cube">
              <div class="cube-face face-1"><span class="dot red-dot"></span></div>
              <div class="cube-face face-2"><span class="dot"></span><span class="dot"></span></div>
              <div class="cube-face face-3"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
              <div class="cube-face face-4"><span class="dot red-dot"></span><span class="dot red-dot"></span><span class="dot red-dot"></span><span class="dot red-dot"></span></div>
              <div class="cube-face face-5"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
              <div class="cube-face face-6"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
            </div>
          </div>
          <div id="ludo-dice-pop" class="ludo-dice-pop">6</div>
        </div>
      </div>
      <div class="arc-footer">
        <div id="ludo-dice-badge" class="ludo-dice-badge" role="button" tabindex="0" aria-label="${t("点击掷骰子", "Chạm để tung xúc xắc")}">🎲</div>
        <button type="button" id="ludo-roll-btn" class="arc-btn m-btn-gold">${tShort("🎲 掷骰子", "🎲 Tung")}</button>
        <button type="button" id="ludo-chat-btn" class="arc-btn arc-btn-sm m-btn-teal" aria-label="${t("双语快捷喊话", "Tin nhắn nhanh song ngữ")}">💬</button>
        <button type="button" id="ludo-rules-btn" class="arc-btn arc-btn-sm m-btn-gray" aria-label="${t("查看飞行棋规则", "Xem luật chơi Cờ Cá Ngựa")}">📖</button>
      </div>
    `;

    state.canvas = document.getElementById("ludo-canvas");
    state.ctx = state.canvas.getContext("2d");

    document.getElementById("ludo-roll-btn").onclick = () => rollDice(false);
    document.getElementById("ludo-dice-badge").onclick = () => rollDice(false);
    document.getElementById("ludo-chat-btn").onclick = () => window.app?.openQuickChatModal();
    document.getElementById("ludo-rules-btn").onclick = () => {
      const langMode = getLangMode();
      const rules = [
        {
          icon: "🚀",
          zh: "开局送 1 只水豚上跑道，掷出 5 或 6 可派基地新水豚起飞出发！",
          vi: "Tặng sẵn 1 Capybara trên đường đua; tung ra 5 hoặc 6 để xuất thêm quân từ căn cứ!",
        },
        {
          icon: "🎲",
          zh: "掷出 6 点或撞飞对方水豚，均可立刻获得额外掷骰机会！",
          vi: "Tung ra 6 hoặc đá quân đối thủ về chuồng đều được thưởng thêm 1 lượt tung!",
        },
        {
          icon: "⚡",
          zh: "踩到同色格自动电光连跳 +4 格，踩中 ✈️ 航线格直飞云霄 +12 格！",
          vi: "Đúng ô cùng màu tự động nhảy vọt +4 ô; trúng ô ✈️ bay tắt trên không +12 ô!",
        },
        {
          icon: "👑",
          zh: "⭐ 莲花星格为安全区不会被撞飞；率先让 4 只水豚抵达中心皇冠夺冠！",
          vi: "Ô ⭐ hoa sen là vùng an toàn không bị đá; đưa cả 4 Capybara vào vương miện trung tâm là thắng!",
        },
      ];
      const customEl = document.getElementById("modal-custom");
      customEl.innerHTML = `<div class="rules-list">${rules.map((r) => `
        <div class="rule-item">
          <div class="rule-badge">${r.icon}</div>
          <div class="rule-body">
            ${langMode !== "vi" ? `<div class="rule-zh">${r.zh}</div>` : ""}
            ${langMode !== "zh" ? `<div class="rule-vi">${r.vi}</div>` : ""}
          </div>
        </div>`).join("")}</div>`;
      ui.openModal({
        ribbon: t("✈️ 飞行棋规则", "✈️ Luật Cờ Cá Ngựa"),
        icon: "✈️",
        title: t("水豚飞行棋速览", "Cách chơi nhanh"),
        desc: "",
        customHtmlReady: true,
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
    const maxW = Math.min(rect.width - 18, (window.innerWidth || 412) - 34);
    const maxH = rect.height - 18;
    const size = Math.max(220, Math.floor(Math.min(maxW, maxH, 412)));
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
    if (!state.active || state.phase !== "CHOOSE" || state.activeMove) return;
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
      if (d <= Math.max(28, item.r * 2.0) && d < bestDist) {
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
    const diceBadge = document.getElementById("ludo-dice-badge");
    const chatBtn = document.getElementById("ludo-chat-btn");
    const rulesBtn = document.getElementById("ludo-rules-btn");
    const cur = getActivePlayer();
    const curDef = cur ? getDef(cur.id) : LUDO_PLAYER_DEFS[0];

    if (diceBadge) diceBadge.setAttribute("aria-label", t("点击掷骰子", "Chạm để tung xúc xắc"));
    if (chatBtn) chatBtn.setAttribute("aria-label", t("双语快捷喊话", "Tin nhắn nhanh song ngữ"));
    if (rulesBtn) rulesBtn.setAttribute("aria-label", t("查看飞行棋规则", "Xem luật chơi Cờ Cá Ngựa"));

    if (seatsEl) {
      seatsEl.className = `ludo-seats-grid${state.playerCount === 4 ? " four-p" : ""}`;
      seatsEl.innerHTML = state.players
        .map((p) => {
          const def = getDef(p.id);
          const homeCnt = p.tokens.filter((x) => x >= 56).length;
          const isCur = cur && cur.id === p.id;
          const imgSrc = def.skinPid >= 0 ? getSkinSrc(def.skinPid) : getArcadeImgSrc(def.aiImgKey);
          const pips = [0, 1, 2, 3].map((k) => `<span class="ludo-goal-dot${k < homeCnt ? " done" : ""}" style="--dot-col:${def.color}"></span>`).join("");
          return `
            <div class="arc-seat ludo-seat${isCur ? " active" : ""}" style="border-color:${isCur ? def.color : "#6d3b1e"};">
              <img src="${imgSrc}" alt="${tShort(def.zh, def.vi)}" />
              <div class="arc-seat-info">
                <div class="arc-seat-name">${def.emoji} ${tShort(def.zh, def.vi)}</div>
                <div class="ludo-goal-pips">${pips}</div>
              </div>
            </div>
          `;
        })
        .join("");
    }

    if (state.winnerId !== null) {
      const wDef = getDef(state.winnerId);
      state.statusText = t(`🏆 ${wDef.zh} 赢得水豚飞行棋冠军！`, `🏆 ${wDef.vi} vô địch Cờ Cá Ngựa!`);
    } else if (state.phase === "ROLL") {
      state.statusText = state.consecutiveSixes > 0
        ? t(`🎉 ${curDef.zh} 获得额外掷骰机会！`, `🎉 ${curDef.vi} được tung thêm lượt!`)
        : t(`轮到 ${curDef.zh} 掷骰子！`, `Đến lượt ${curDef.vi} tung xúc xắc!`);
    } else if (state.phase === "CHOOSE") {
      state.statusText = t(
        `${curDef.zh} 掷出 ${state.diceVal} 点！点击发光水豚前进`,
        `${curDef.vi} ra ${state.diceVal}! Chạm vào Capybara phát sáng`
      );
    }

    if (statusEl) statusEl.textContent = state.statusText;
    if (rollBtn) {
      const canRoll = state.phase === "ROLL" && state.winnerId === null && canLocalControl(cur);
      rollBtn.disabled = !canRoll;
      rollBtn.classList.toggle("pulse-cta", canRoll);
      rollBtn.textContent = canRoll
        ? tShort(`🎲 ${curDef.zh} 掷骰子`, `🎲 ${curDef.vi} tung`)
        : state.phase === "CHOOSE" && canLocalControl(cur)
          ? tShort("👆 点发光水豚", "👆 Chạm quân sáng")
          : state.phase === "ANIM"
            ? tShort("✨ 小水豚奔跑中…", "✨ Đang chạy...")
            : tShort(`等待 ${curDef.zh}…`, `Chờ ${curDef.vi}...`);
    }
  }

  function drawFigurineToken(ctx, cx, cy, r, def, { scaleX = 1, scaleY = 1, rot = 0, shadowScale = 1, elevation = 0, isSelectable = false, pulse = 0, showWings = false } = {}) {
    // 1. Dynamic Ground Contact Shadow
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.65, r * 0.85 * shadowScale, r * 0.42 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(54, 26, 8, ${0.28 * shadowScale})`;
    ctx.fill();
    ctx.restore();

    const drawY = cy - elevation;
    ctx.save();
    ctx.translate(cx, drawY);
    if (rot) ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);

    // Selectable orbiting golden halo
    if (isSelectable) {
      ctx.beginPath();
      ctx.arc(0, 0, r + 3.5 + pulse * 3.5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 235, 59, ${0.65 + pulse * 0.35})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Little angelic/airplane wings during +12 Super Flight!
    if (showWings) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.strokeStyle = "#0288d1";
      ctx.lineWidth = 1.5;
      [-1, 1].forEach((side) => {
        ctx.beginPath();
        ctx.ellipse(side * (r + 5), 0, r * 0.62, r * 0.3, side * -0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }

    // Sculpted 3D porcelain pedestal badge
    const rimGrad = ctx.createLinearGradient(0, -r, 0, r);
    rimGrad.addColorStop(0, "#ffffff");
    rimGrad.addColorStop(1, def.light);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = def.color;
    ctx.stroke();

    // Inner specular highlight ring
    ctx.beginPath();
    ctx.arc(0, 0, r - 2.2, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // High-craft figurine portrait (player skin or Colab 3D AI figurine!)
    const sprite = def.skinPid >= 0 ? getSkinSprite(def.skinPid) : getArcadeImg(def.aiImgKey);
    if (sprite && sprite.complete && sprite.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
      ctx.clip();
      const sw = sprite.naturalWidth;
      const sh = sprite.naturalHeight;
      if (def.skinPid >= 0) {
        ctx.drawImage(sprite, sw * 0.14, sh * 0.04, sw * 0.72, sh * 0.62, -r * 0.92, -r * 0.92, r * 1.84, r * 1.84);
      } else {
        ctx.drawImage(sprite, -r * 0.96, -r * 0.96, r * 1.92, r * 1.92);
      }
      ctx.restore();
    } else {
      ctx.font = `bold ${Math.round(r * 1.1)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(def.emoji, 0, 1);
    }

    ctx.restore();
  }

  function stepActiveMove(now) {
    const mv = state.activeMove;
    if (!mv) return null;
    const seg = mv.segments[mv.segIdx];
    if (!seg) return null;
    const elapsed = now - mv.segStart;
    if (elapsed >= seg.dur) {
      if (seg.onEnd) seg.onEnd();
      mv.segIdx += 1;
      if (mv.segIdx >= mv.segments.length) {
        const done = mv.onComplete;
        state.activeMove = null;
        if (done) done();
        return null;
      }
      mv.segStart = now;
      const nextSeg = mv.segments[mv.segIdx];
      if (nextSeg?.onStart) nextSeg.onStart();
      return stepActiveMove(now);
    }
    const rawT = Math.max(0, Math.min(1, elapsed / seg.dur));
    const tPos = seg.kind === "flight" ? ludoEaseInOutQuad(rawT) : ludoEaseOutCubic(rawT);
    const gx = seg.from[0] + (seg.to[0] - seg.from[0]) * tPos;
    const gy = seg.from[1] + (seg.to[1] - seg.from[1]) * tPos;
    const arc = Math.sin(rawT * Math.PI);
    const elevation = arc * state.cellPx * seg.arcH;
    // Cute squash-and-stretch during hop!
    const stretch = rawT < 0.16 ? -0.14 : rawT > 0.86 ? -0.14 : arc * 0.12;
    const scaleX = 1 - stretch * 0.8;
    const scaleY = 1 + stretch;
    const shadowScale = Math.max(0.42, 1 - arc * 0.45);
    const rot = seg.kind === "flight" ? Math.atan2(seg.to[1] - seg.from[1], seg.to[0] - seg.from[0]) * 0.12 : 0;
    return {
      playerId: mv.playerId,
      tokenIdx: mv.tokenIdx,
      gx,
      gy,
      elevation,
      scaleX,
      scaleY,
      shadowScale,
      rot,
      showWings: seg.kind === "flight",
    };
  }

  function drawBoard(now) {
    const ctx = state.ctx;
    if (!ctx) return;
    const S = state.boardPx;
    const C = state.cellPx;

    const animToken = stepActiveMove(now);

    ctx.save();
    // Subtle micro-shake on kick collision!
    if (now < state.boardShakeUntil) {
      const mag = ((state.boardShakeUntil - now) / 340) * 5;
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    // 1. Rich Storybook Garden Painting (Colab bg_ludo.webp shining through!)
    const bgLudo = getArcadeImg("bg_ludo");
    if (bgLudo && bgLudo.complete && bgLudo.naturalWidth > 0) {
      ctx.drawImage(bgLudo, 0, 0, S, S);
      ctx.fillStyle = "rgba(255, 250, 238, 0.16)";
      ctx.fillRect(0, 0, S, S);
    } else {
      const grad = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.08, S * 0.5, S * 0.5, S * 0.72);
      grad.addColorStop(0, "#d8f3ec");
      grad.addColorStop(0.55, "#fff8e8");
      grad.addColorStop(1, "#f2dbb6");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
    }

    // 2. 4 Ornate Translucent Garden Pavilions (Yards)
    LUDO_PLAYER_DEFS.forEach((def) => {
      const [bx, by, bw, bh] = def.yardBox;
      const x0 = bx * C + 3;
      const y0 = by * C + 3;
      const w0 = bw * C - 6;
      const h0 = bh * C - 6;

      // Frosted tinted pavilion deck
      ctx.save();
      ctx.fillStyle = def.soft;
      ctx.beginPath();
      ludoRoundRect(ctx, x0, y0, w0, h0, 14);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = def.color;
      ctx.stroke();

      // Inner ivory silk cushion
      ctx.fillStyle = "rgba(255, 253, 247, 0.88)";
      ctx.beginPath();
      ludoRoundRect(ctx, x0 + C * 0.42, y0 + C * 0.42, w0 - C * 0.84, h0 - C * 0.84, 11);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // 4 Soft porcelain landing pads
      def.yard.forEach(([yx, yy]) => {
        const px = (yx + 0.5) * C;
        const py = (yy + 0.5) * C;
        ctx.beginPath();
        ctx.arc(px, py + 1.5, C * 0.56, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(109, 59, 30, 0.14)";
        ctx.fill();

        ctx.beginPath();
        ctx.arc(px, py, C * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = def.light;
        ctx.fill();
        ctx.strokeStyle = def.color;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      });
      ctx.restore();
    });

    // 3. 52 Glossy Porcelain Stepping Stones (letting garden breathe between gaps!)
    LUDO_TRACK.forEach(([gx, gy], idx) => {
      const pad = 1.35;
      const x = gx * C + pad;
      const y = gy * C + pad;
      const sz = C - pad * 2;
      const slotColor = LUDO_SLOT_COLORS[idx % 4];
      const isSafe = LUDO_SAFE_TRACK_SET.has(idx);
      const isFlight = idx === 16 || idx === 29 || idx === 42 || idx === 3;

      // Soft bottom drop shadow
      ctx.fillStyle = "rgba(74, 37, 17, 0.22)";
      ctx.beginPath();
      ludoRoundRect(ctx, x, y + 1.4, sz, sz, 5);
      ctx.fill();

      // Translucent glazed tile fill
      ctx.fillStyle = isSafe ? slotColor : "rgba(255, 253, 246, 0.9)";
      ctx.beginPath();
      ludoRoundRect(ctx, x, y, sz, sz, 5);
      ctx.fill();

      if (!isSafe) {
        ctx.fillStyle = slotColor;
        ctx.globalAlpha = isFlight ? 0.55 : 0.34;
        ctx.beginPath();
        ludoRoundRect(ctx, x + 1.2, y + 1.2, sz - 2.4, sz - 2.4, 4);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Glossy top lip highlight
      ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
      ctx.beginPath();
      ludoRoundRect(ctx, x + 1.5, y + 1, sz - 3, sz * 0.32, 3);
      ctx.fill();

      ctx.strokeStyle = isSafe ? "#ffffff" : "rgba(109, 59, 30, 0.45)";
      ctx.lineWidth = isSafe ? 1.4 : 0.9;
      ctx.beginPath();
      ludoRoundRect(ctx, x, y, sz, sz, 5);
      ctx.stroke();

      if (isSafe) {
        ctx.font = `bold ${Math.round(C * 0.54)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const isStart = idx === 0 || idx === 13 || idx === 26 || idx === 39;
        ctx.fillText(isStart ? "🛫" : "⭐", gx * C + C * 0.5, gy * C + C * 0.54);
      } else if (isFlight) {
        ctx.font = `bold ${Math.round(C * 0.52)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("✈️", gx * C + C * 0.5, gy * C + C * 0.54);
      }
    });

    // 4. Colored Enamel Home Stretches
    LUDO_PLAYER_DEFS.forEach((def) => {
      def.homeStretch.forEach(([gx, gy]) => {
        const x = gx * C + 1.3;
        const y = gy * C + 1.3;
        const sz = C - 2.6;
        ctx.fillStyle = def.color;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ludoRoundRect(ctx, x, y, sz, sz, 5);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = "rgba(255,255,255,0.32)";
        ctx.beginPath();
        ludoRoundRect(ctx, x + 1.5, y + 1, sz - 3, sz * 0.35, 3);
        ctx.fill();
        ctx.strokeStyle = "#fffdf7";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ludoRoundRect(ctx, x, y, sz, sz, 5);
        ctx.stroke();
      });
    });

    // 5. Center 3x3 Stained-Glass Lotus Victory Pavilion
    const cx0 = 6 * C + 2;
    const cy0 = 6 * C + 2;
    const cs = 3 * C - 4;
    const midX = 7.5 * C;
    const midY = 7.5 * C;
    const tris = [
      { pts: [[cx0, cy0 + cs], [cx0 + cs, cy0 + cs], [midX, midY]], col: LUDO_PLAYER_DEFS[0].color },
      { pts: [[cx0, cy0], [cx0 + cs, cy0], [midX, midY]], col: LUDO_PLAYER_DEFS[1].color },
      { pts: [[cx0, cy0], [cx0, cy0 + cs], [midX, midY]], col: LUDO_PLAYER_DEFS[2].color },
      { pts: [[cx0 + cs, cy0], [cx0 + cs, cy0 + cs], [midX, midY]], col: LUDO_PLAYER_DEFS[3].color },
    ];
    ctx.save();
    ctx.beginPath();
    ludoRoundRect(ctx, cx0, cy0, cs, cs, 10);
    ctx.clip();
    tris.forEach((tr) => {
      ctx.beginPath();
      ctx.moveTo(tr.pts[0][0], tr.pts[0][1]);
      ctx.lineTo(tr.pts[1][0], tr.pts[1][1]);
      ctx.lineTo(tr.pts[2][0], tr.pts[2][1]);
      ctx.closePath();
      ctx.fillStyle = tr.col;
      ctx.globalAlpha = 0.82;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "rgba(255, 253, 245, 0.9)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });
    ctx.restore();

    ctx.strokeStyle = "#fff8e1";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ludoRoundRect(ctx, cx0, cy0, cs, cs, 10);
    ctx.stroke();

    // Glowing rotating gold center medallion
    const sunRot = now * 0.0007;
    ctx.save();
    ctx.translate(midX, midY);
    ctx.rotate(sunRot);
    ctx.beginPath();
    ctx.arc(0, 0, C * 0.72, 0, Math.PI * 2);
    const gGold = ctx.createRadialGradient(-3, -3, 2, 0, 0, C * 0.74);
    gGold.addColorStop(0, "#fff59d");
    gGold.addColorStop(0.55, "#ffca28");
    gGold.addColorStop(1, "#e68900");
    ctx.fillStyle = gGold;
    ctx.fill();
    ctx.strokeStyle = "#6d3b1e";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    ctx.font = `bold ${Math.round(C * 0.8)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👑", midX, midY + 1);

    // 6. Active Step Ripples
    state.ripples = state.ripples.filter((rp) => now - rp.born < 480);
    state.ripples.forEach((rp) => {
      const p = (now - rp.born) / 480;
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.85;
      ctx.beginPath();
      ctx.arc((rp.gx + 0.5) * C, (rp.gy + 0.5) * C, C * (0.3 + p * rp.maxR), 0, Math.PI * 2);
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = 3 * (1 - p);
      ctx.stroke();
      ctx.restore();
    });

    // 7. Curved Super-Flight Vapor Ribbon!
    if (state.flightTrail) {
      const ft = state.flightTrail;
      const p = (now - ft.born) / ft.dur;
      if (p >= 1) {
        state.flightTrail = null;
      } else {
        const sx = (ft.from[0] + 0.5) * C;
        const sy = (ft.from[1] + 0.5) * C;
        const ex = (ft.to[0] + 0.5) * C;
        const ey = (ft.to[1] + 0.5) * C;
        const mx = (sx + ex) / 2;
        const my = (sy + ey) / 2 - C * 2.2;
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.setLineDash([8, 7]);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
        ctx.strokeStyle = "#29b6f6";
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // 8. Destination Landing Preview Dots when Choosing Token
    const curPlayer = getActivePlayer();
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.01);
    if (state.phase === "CHOOSE" && curPlayer && canLocalControl(curPlayer)) {
      const def = getDef(curPlayer.id);
      state.validTokenIds.forEach((tIdx) => {
        const curP = curPlayer.tokens[tIdx];
        let destP = curP < 0 ? 0 : curP + state.diceVal;
        if (destP > 56) destP = 56 - (destP - 56);
        const [dx, dy] = getTokenGridCoord(curPlayer.id, tIdx, destP);
        ctx.save();
        ctx.beginPath();
        ctx.arc((dx + 0.5) * C, (dy + 0.5) * C, C * (0.28 + pulse * 0.14), 0, Math.PI * 2);
        ctx.strokeStyle = def.color;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      });
    }

    // 9. Static Tokens (excluding currently animating or kicked tokens!)
    const coordGroups = new Map();
    state.players.forEach((p) => {
      p.tokens.forEach((prog, tIdx) => {
        if (animToken && animToken.playerId === p.id && animToken.tokenIdx === tIdx) return;
        if (state.kickAnims.some((k) => k.playerId === p.id && k.tokenIdx === tIdx)) return;
        const [gx, gy] = getTokenGridCoord(p.id, tIdx, prog);
        const key = `${gx.toFixed(1)},${gy.toFixed(1)}`;
        if (!coordGroups.has(key)) coordGroups.set(key, []);
        coordGroups.get(key).push({ player: p, tokenIdx: tIdx, prog, gx, gy });
      });
    });

    state.tokenDrawCoords = [];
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
          ox = Math.cos(ang) * C * 0.25;
          oy = Math.sin(ang) * C * 0.25;
        }
        const cx = (gx + 0.5) * C + ox;
        const cy = (gy + 0.5) * C + oy;
        const r = C * (list.length > 1 ? 0.44 : 0.52);

        state.tokenDrawCoords.push({ playerId: player.id, tokenIdx, x: cx, y: cy, r });

        drawFigurineToken(ctx, cx, cy, r, def, {
          elevation: isSelectable ? pulse * 5.5 : 0,
          shadowScale: isSelectable ? 1 - pulse * 0.16 : 1,
          isSelectable,
          pulse,
        });
      });
    });

    // 10. Spinning Knockback Kicked Tokens Flying Back to Yard!
    state.kickAnims = state.kickAnims.filter((k) => now - k.start < k.dur);
    state.kickAnims.forEach((k) => {
      const tVal = Math.min(1, (now - k.start) / k.dur);
      const gx = k.from[0] + (k.to[0] - k.from[0]) * tVal;
      const gy = k.from[1] + (k.to[1] - k.from[1]) * tVal;
      const arc = Math.sin(tVal * Math.PI);
      const def = getDef(k.playerId);
      drawFigurineToken(ctx, (gx + 0.5) * C, (gy + 0.5) * C, C * 0.52, def, {
        elevation: arc * C * 2.8,
        rot: tVal * Math.PI * 4,
        shadowScale: Math.max(0.35, 1 - arc * 0.5),
      });
    });

    // 11. Active Hopping / Flying Capybara Token (always drawn on top!)
    if (animToken) {
      const def = getDef(animToken.playerId);
      drawFigurineToken(
        ctx,
        (animToken.gx + 0.5) * C,
        (animToken.gy + 0.5) * C,
        C * 0.54,
        def,
        {
          elevation: animToken.elevation,
          scaleX: animToken.scaleX,
          scaleY: animToken.scaleY,
          shadowScale: animToken.shadowScale,
          rot: animToken.rot,
          showWings: animToken.showWings,
        }
      );
    }

    // 12. Confetti & Sparkle Particles
    state.particles = state.particles.filter((p) => now - p.born < p.life);
    state.particles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      const alpha = Math.max(0, 1 - (now - p.born) / p.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.4 + alpha * 0.6), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // 13. Floating Action Bursts
    state.burstEffects = state.burstEffects.filter((b) => now - b.born < 1200);
    state.burstEffects.forEach((b) => {
      const prog = (now - b.born) / 1200;
      const x = Math.max(46, Math.min(S - 46, (b.gx + 0.5) * C));
      const y = Math.max(22, (b.gy + 0.5) * C - prog * 36);
      const scale = prog < 0.18 ? 0.6 + (prog / 0.18) * 0.5 : 1.05;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(prog, 1.8));
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.font = "900 13.5px sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeText(b.text, 0, 0);
      ctx.fillStyle = b.color;
      ctx.fillText(b.text, 0, 0);
      ctx.restore();
    });

    ctx.restore();
  }

  function startLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const tick = (now) => {
      if (!state.active) return;
      try {
        drawBoard(now);
      } catch (err) {
        console.error("[LudoRender]", err);
      }
      if (state.active) state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function setFirstTurn(pid) {
    const startPid = pid === 1 ? 1 : 0;
    const foundIdx = state.players.findIndex((p) => p.id === startPid);
    state.turnIdx = foundIdx >= 0 ? foundIdx : 0;
    const cur = getActivePlayer();
    const def = getDef(cur.id);
    state.statusText = t(`轮到 ${def.zh} 掷骰子！`, `Đến lượt ${def.vi} tung xúc xắc!`);
    updateUI();
  }

  function enter({ playerCount = 2, firstPlayer = 0 } = {}) {
    clearTimers();
    state.active = true;
    buildNewMatch(playerCount, firstPlayer);
    mountDOM();
    renderMiniDieFace(0);
    sound.playBgm("arcade");
    updateUI();
    startLoop();
    if (net.mode === "online" && net.role === 0) sendSync("SYNC_FULL");
  }

  function enterAsGuest() { enter({ playerCount: 2 }); }

  function exit() {
    clearTimers();
    detachCanvasListeners();
    state.activeMove = null;
    state.canvas = null;
    state.ctx = null;
    state.active = false;
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "ludo") return;
    if (data.eventType === "LUDO_ROLL" && data.extra?.roll) {
      if (state.phase === "ROLL") {
        rollDice(true, data.extra.roll);
      }
      return;
    }
    if (data.eventType === "LUDO_MOVE" && typeof data.extra?.tokenIdx === "number") {
      // Replay the exact step-by-step animated move on partner's phone!
      if (data.extra.roll) state.diceVal = data.extra.roll;
      const cur = getActivePlayer();
      if (cur) state.validTokenIds = computeValidTokens(cur, state.diceVal);
      if (!state.activeMove) {
        executeMove(data.extra.tokenIdx, true);
        return;
      }
    }
    // Full authoritative sync
    clearTimers();
    state.playerCount = data.playerCount || 2;
    if (Array.isArray(data.players)) {
      state.players = data.players.map((p) => ({ id: p.id, isAi: !!p.isAi, tokens: [...p.tokens] }));
    }
    state.turnIdx = data.turnIdx || 0;
    state.phase = data.phase || "ROLL";
    state.diceVal = data.diceVal || 0;
    state.consecutiveSixes = data.consecutiveSixes || 0;
    state.validTokenIds = Array.isArray(data.validTokenIds) ? [...data.validTokenIds] : [];
    state.statusText = data.statusText || "";
    state.winnerId = typeof data.winnerId === "number" ? data.winnerId : null;
    if (state.winnerId === null) state.resultRecorded = false;
    state.activeMove = null;
    renderMiniDieFace(state.diceVal);
    updateUI();
    startLoop();
    if (data.extra?.toast) ui.showToast(data.extra.toast);
    if (state.winnerId !== null) {
      recordWinOnce(state.winnerId);
      showWinModal(state.winnerId);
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
