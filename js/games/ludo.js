// Capybara Ludo / Cờ Cá Ngựa (水豚飞行棋 v22 Wave 2 FX)
// High-Craft Upgrade:
// - Monopoly-Spec 3D Parabolic Toss & Bounce Dice with Dynamic Ground Shadow, Golden Impact Ring,
//   Lucky-6 Starburst & Tap-to-Skip (<= 0.95s, zero forced reflow)
// - Radiant Flight Trails, Gradient Trail Particles, Double Ripples, Winged Comet Super-Flight (+12)
// - Comic Cross-Starburst Knockback with Dizzy Halo & High-Spin Return Arc
// - Multi-Wave Goal Fireworks, Lotus Star Pulse & Unified Skippable Victory Coronation
// - Non-Blocking Online Animation Sync Queue (ordered, deduplicated, coalesced, adaptive fast-forward)
import { t, tShort, getLangMode, prefersReducedMotion } from "../i18n.js?v=23";
import { computeLudoValidTokens, computeLudoDestination, checkLudoWin, LUDO_SAFE_TRACK_SET } from "../core/rules.js?v=23";
import { createAnimationSyncQueue } from "../core/sync_queue.js?v=23";
import { sound } from "../audio.js?v=23";
import { net } from "../network.js?v=23";
import { getSkinSprite, getSkinSrc, getArcadeImg, getArcadeImgSrc } from "../skins.js?v=23";
import {
  celebrateVictory,
  showUnifiedSettlement,
  dismissUnifiedSettlement,
  spawnFloatingBadge,
} from "../fx.js?v=23";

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
const LUDO_DICE_ANGLES = {
  1: [0, 0],
  2: [0, -90],
  3: [0, 180],
  4: [0, 90],
  5: [-90, 0],
  6: [90, 0],
};
const LUDO_MAX_PARTICLES = 90;
const LUDO_MAX_RIPPLES = 24;
const LUDO_MAX_BURSTS = 12;
const LUDO_MAX_FLASHES = 8;
const LUDO_FIREWORK_COLORS = ["#ffd54f", "#ff7043", "#f06292", "#4fc3f7", "#4db6ac", "#fff59d", "#ba68c8"];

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
  const syncQueue = createAnimationSyncQueue({ maxQueue: 24, maxSeen: 200 });
  const pendingTimers = new Set();
  const pendingRafs = new Set();
  const pendingResolvers = new Set();
  let sessionGen = 0;
  let diceSkipFn = null;
  let activeAnimCount = 0;
  let waitingRemoteCount = 0;
  const animIdleWaiters = [];
  let staticBoardCanvas = null;
  let staticBoardKey = "";
  const tokenSpriteCache = new Map();
  let medallionDiskCanvas = null;
  let medallionCrownCanvas = null;
  let medallionCacheKey = "";
  let lastSeatsSig = "";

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
    coronationShown: false,
    aiTimer: null,
    orientTimer: null,
    timers: [],
    rafId: null,
    lastFrameNow: 0,
    canvas: null,
    ctx: null,
    boardPx: 340,
    cellPx: 22,
    tokenDrawCoords: [],

    // Match presentation telemetry for unified settlement card
    stats: {
      turns: 0,
      kicks: { 0: 0, 1: 0, 2: 0, 3: 0 },
      shortcuts: { 0: 0, 1: 0, 2: 0, 3: 0 },
    },

    // Rich Canvas Animation Layers (multi-layer glow, capped counts)
    activeMove: null,    // { playerId, tokenIdx, segments, segIdx, segElapsed, trail, lastTrailX, lastTrailY, lastSparkMs, onComplete }
    kickAnims: [],       // [{ playerId, tokenIdx, from:[gx,gy], to:[gx,gy], elapsed, dur, lastSparkMs }]
    ripples: [],         // [{ gx, gy, color, born, dur, maxR, double }]
    particles: [],       // [{ x, y, vx, vy, col, r, born, life, shape, drag, gravity }]
    flightArcs: [],      // [{ from:[gx,gy], to:[gx,gy], color, kind, born, dur, arcH }]
    impactFlashes: [],   // [{ gx, gy, color, born, dur }]
    burstEffects: [],    // [{ gx, gy, text, color, born }]
    goalPulseUntil: 0,
    goalPulseColor: "#ffca28",
    boardShakeUntil: 0,
  };

  function getDef(pid) { return LUDO_PLAYER_DEFS[pid] || LUDO_PLAYER_DEFS[0]; }
  function getActivePlayer() { return state.players[state.turnIdx] || state.players[0]; }

  function canLocalControl(player) {
    if (!player || player.isAi) return false;
    if (net.mode === "local") return true;
    return net.role === player.id;
  }

  function resetMatchStats() {
    state.stats = {
      turns: 0,
      kicks: { 0: 0, 1: 0, 2: 0, 3: 0 },
      shortcuts: { 0: 0, 1: 0, 2: 0, 3: 0 },
    };
  }

  function shouldFastForward() {
    return prefersReducedMotion() || syncQueue.hasPending() || waitingRemoteCount > 0;
  }

  function fastForwardActiveAnims() {
    if (diceSkipFn) {
      const fn = diceSkipFn;
      fn();
    }
  }

  const unsubPending = syncQueue.onPendingChange((pendingCount) => {
    if (pendingCount > 0 && state.active) {
      fastForwardActiveAnims();
    }
  });

  function beginAnim() {
    activeAnimCount += 1;
  }

  function endAnim() {
    activeAnimCount = Math.max(0, activeAnimCount - 1);
    if (activeAnimCount === 0 && animIdleWaiters.length > 0) {
      const list = animIdleWaiters.splice(0, animIdleWaiters.length);
      list.forEach((fn) => fn());
    }
  }

  function waitForActiveAnimIdle(gen) {
    if (activeAnimCount === 0 || !state.active || gen !== sessionGen) {
      return Promise.resolve(state.active && gen === sessionGen);
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        pendingResolvers.delete(onCancel);
        resolve(ok && state.active && gen === sessionGen);
      };
      const onDone = () => finish(true);
      const onCancel = () => finish(false);
      pendingResolvers.add(onCancel);
      animIdleWaiters.push(onDone);
    });
  }

  function later(fn, ms, gen = sessionGen) {
    const id = setTimeout(() => {
      pendingTimers.delete(id);
      state.timers = state.timers.filter((x) => x !== id);
      if (state.active && gen === sessionGen) fn();
    }, ms);
    pendingTimers.add(id);
    state.timers.push(id);
    return id;
  }

  function waitMs(ms, gen = sessionGen) {
    if (!state.active || gen !== sessionGen) return Promise.resolve(false);
    if (ms <= 0) return Promise.resolve(true);
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(tid);
        pendingTimers.delete(tid);
        pendingResolvers.delete(onCancel);
        resolve(ok && state.active && gen === sessionGen);
      };
      const onCancel = () => finish(false);
      const tid = setTimeout(() => finish(true), ms);
      pendingTimers.add(tid);
      pendingResolvers.add(onCancel);
    });
  }

  function waitDoubleFrame(gen = sessionGen) {
    if (!state.active || gen !== sessionGen) return Promise.resolve(false);
    return new Promise((resolve) => {
      let done = false;
      let r1 = null;
      let r2 = null;
      const finish = (ok) => {
        if (done) return;
        done = true;
        if (r1 !== null) { cancelAnimationFrame(r1); pendingRafs.delete(r1); }
        if (r2 !== null) { cancelAnimationFrame(r2); pendingRafs.delete(r2); }
        clearTimeout(guard);
        pendingTimers.delete(guard);
        pendingResolvers.delete(onCancel);
        resolve(ok && state.active && gen === sessionGen);
      };
      const onCancel = () => finish(false);
      pendingResolvers.add(onCancel);
      const guard = setTimeout(() => finish(true), 64);
      pendingTimers.add(guard);
      r1 = requestAnimationFrame(() => {
        pendingRafs.delete(r1);
        r1 = null;
        if (done) return;
        r2 = requestAnimationFrame(() => {
          pendingRafs.delete(r2);
          r2 = null;
          finish(true);
        });
        pendingRafs.add(r2);
      });
      pendingRafs.add(r1);
    });
  }

  function resetDiceOverlayUI() {
    if (typeof document === "undefined") return;
    const overlay = document.getElementById("ludo-dice-overlay");
    if (overlay) {
      overlay.classList.add("hidden");
      overlay.classList.remove("is-six");
      overlay.setAttribute("aria-hidden", "true");
    }
    const tossWrap = document.getElementById("ludo-dice-toss-wrap");
    if (tossWrap) tossWrap.classList.remove("tossing");
    const ring1 = document.getElementById("ludo-dice-land-ring");
    if (ring1) ring1.classList.remove("burst");
    const ring2 = document.getElementById("ludo-dice-land-ring-2");
    if (ring2) ring2.classList.remove("burst");
    const sixStars = document.getElementById("ludo-dice-six-stars");
    if (sixStars) sixStars.classList.remove("burst");
    const cube = document.getElementById("ludo-cube-dice");
    if (cube) {
      cube.classList.remove("rolling", "landed", "six-glow");
      cube.style.transition = "none";
    }
    const pop = document.getElementById("ludo-dice-pop");
    if (pop) pop.classList.remove("show", "is-six");
    const badge = document.getElementById("ludo-dice-badge");
    if (badge) badge.classList.remove("rolling", "can-skip");
  }

  function clearTimers({ resetQueue = false } = {}) {
    sessionGen += 1;
    diceSkipFn = null;
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    if (state.orientTimer) { clearTimeout(state.orientTimer); state.orientTimer = null; }
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
    pendingTimers.forEach((id) => clearTimeout(id));
    pendingTimers.clear();
    pendingRafs.forEach((id) => cancelAnimationFrame(id));
    pendingRafs.clear();
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    const resolvers = Array.from(pendingResolvers);
    pendingResolvers.clear();
    resolvers.forEach((fn) => { try { fn(); } catch {} });
    activeAnimCount = 0;
    waitingRemoteCount = 0;
    animIdleWaiters.length = 0;
    state.activeMove = null;
    if (resetQueue) syncQueue.reset();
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

  function pushParticle(p) {
    if (state.particles.length >= LUDO_MAX_PARTICLES) {
      state.particles.shift();
    }
    state.particles.push(p);
  }

  function addBurst(gx, gy, text, color = "#ff6f00") {
    if (state.burstEffects.length >= LUDO_MAX_BURSTS) {
      state.burstEffects.shift();
    }
    state.burstEffects.push({ gx, gy, text, color, born: performance.now() });
  }

  function addRipple(gx, gy, color = "#ffca28", maxR = 1.15, { double = false, dur = 480 } = {}) {
    if (state.ripples.length >= LUDO_MAX_RIPPLES) {
      state.ripples.shift();
    }
    state.ripples.push({ gx, gy, color, born: performance.now(), dur, maxR, double });
  }

  function addFlightArc(from, to, color, kind = "flight", dur = 860, arcH = 2.4) {
    if (state.flightArcs.length >= 6) {
      state.flightArcs.shift();
    }
    state.flightArcs.push({ from, to, color, kind, born: performance.now(), dur, arcH });
  }

  function addImpactFlash(gx, gy, color = "#ff5722", dur = 460) {
    if (state.impactFlashes.length >= LUDO_MAX_FLASHES) {
      state.impactFlashes.shift();
    }
    state.impactFlashes.push({ gx, gy, color, born: performance.now(), dur });
  }

  function spawnParticlesAtGrid(gx, gy, color = "#ffca28", count = 12, { shapes = ["circle", "star"], speed = 2.5, life = 540 } = {}) {
    const cx = (gx + 0.5) * state.cellPx;
    const cy = (gy + 0.5) * state.cellPx;
    const now = performance.now();
    const effCount = prefersReducedMotion() ? Math.min(count, 4) : count;
    for (let i = 0; i < effCount; i++) {
      const ang = (i / Math.max(1, effCount)) * Math.PI * 2 + Math.random() * 0.45;
      const spd = (0.45 + Math.random() * 0.75) * speed;
      pushParticle({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.85,
        col: i % 3 === 0 ? "#fff8e1" : (i % 3 === 1 ? color : "#ffd54f"),
        r: 2.3 + Math.random() * 2.5,
        born: now,
        life: life + Math.random() * 200,
        shape: shapes[i % shapes.length],
        drag: 0.985,
        gravity: 0.08,
      });
    }
  }

  function spawnGoalFireworks(gx, gy, accentColor, isFinal = false) {
    const gen = sessionGen;
    const reduced = prefersReducedMotion();
    const burstAt = (bx, by, count, speed) => {
      const cx = (bx + 0.5) * state.cellPx;
      const cy = (by + 0.5) * state.cellPx;
      const now = performance.now();
      addRipple(bx, by, "#ffd54f", isFinal ? 2.3 : 1.75, { double: true, dur: 640 });
      const effCount = reduced ? Math.min(count, 8) : count;
      for (let i = 0; i < effCount; i++) {
        const ang = (i / Math.max(1, effCount)) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
        const spd = (0.55 + Math.random() * 0.75) * speed;
        const col = i % 4 === 0 ? accentColor : LUDO_FIREWORK_COLORS[i % LUDO_FIREWORK_COLORS.length];
        pushParticle({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.15,
          col,
          r: 2.6 + Math.random() * 2.4,
          born: now,
          life: 620 + Math.random() * 280,
          shape: i % 3 === 0 ? "streak" : (i % 3 === 1 ? "star" : "circle"),
          drag: 0.968,
          gravity: 0.065,
        });
      }
    };

    burstAt(gx, gy, isFinal ? 26 : 18, isFinal ? 3.5 : 2.9);
    if (!reduced) {
      later(() => {
        burstAt(7.0, 7.0, isFinal ? 24 : 16, 3.3);
      }, 170, gen);
      if (isFinal) {
        later(() => {
          burstAt(6.35, 6.45, 16, 3.0);
          burstAt(7.65, 7.55, 16, 3.0);
        }, 340, gen);
      }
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
    state.coronationShown = false;
    state.activeMove = null;
    state.kickAnims = [];
    state.ripples = [];
    state.particles = [];
    state.flightArcs = [];
    state.impactFlashes = [];
    state.burstEffects = [];
    state.goalPulseUntil = 0;
    state.boardShakeUntil = 0;
    state.lastFrameNow = 0;
    resetMatchStats();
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

  async function play3dDiceAnimation(roll, colorHex) {
    const gen = sessionGen;
    const safeRoll = Math.max(1, Math.min(6, Number(roll) || 1));
    const isSix = safeRoll === 6;
    const [tx, ty] = LUDO_DICE_ANGLES[safeRoll] || [0, 0];
    const targetTransform = `rotateX(${tx}deg) rotateY(${ty}deg) rotateZ(0deg) scale(1.04)`;

    const overlay = document.getElementById("ludo-dice-overlay");
    const tossWrap = document.getElementById("ludo-dice-toss-wrap");
    const ring1 = document.getElementById("ludo-dice-land-ring");
    const ring2 = document.getElementById("ludo-dice-land-ring-2");
    const sixStars = document.getElementById("ludo-dice-six-stars");
    const cube = document.getElementById("ludo-cube-dice");
    const pop = document.getElementById("ludo-dice-pop");
    const skipHint = document.getElementById("ludo-dice-skip-hint");
    const badge = document.getElementById("ludo-dice-badge");
    const boardWrap = document.getElementById("ludo-board-wrap");

    const reduced = prefersReducedMotion();
    const fast = reduced || shouldFastForward();

    if (badge) {
      if (!fast) badge.classList.add("rolling");
      badge.classList.add("can-skip");
      badge.innerHTML = `<span style="font-size:20px;">🎲</span>`;
    }

    if (!overlay || !cube) {
      sound.playLudoDiceRoll();
      if (!(await waitMs(fast ? 40 : 280, gen))) return false;
      sound.playLudoDiceLand(safeRoll);
      if (badge) badge.classList.remove("rolling", "can-skip");
      renderMiniDieFace(safeRoll);
      return state.active && gen === sessionGen;
    }

    let skipped = false;
    let landedApplied = false;
    let activeWake = null;

    const triggerSkip = () => {
      skipped = true;
      if (activeWake) {
        const wake = activeWake;
        activeWake = null;
        wake();
      }
    };
    diceSkipFn = triggerSkip;

    const waitSkippable = (ms) => {
      if (skipped) return Promise.resolve(state.active && gen === sessionGen);
      const effMs = fast ? Math.min(ms, 70) : ms;
      if (effMs <= 0) return Promise.resolve(state.active && gen === sessionGen);
      return new Promise((resolve) => {
        let done = false;
        const finish = (ok) => {
          if (done) return;
          done = true;
          clearTimeout(tid);
          pendingTimers.delete(tid);
          pendingResolvers.delete(onCancel);
          if (activeWake === onWake) activeWake = null;
          resolve(ok && state.active && gen === sessionGen);
        };
        const onWake = () => finish(true);
        const onCancel = () => finish(false);
        activeWake = onWake;
        const tid = setTimeout(() => finish(true), effMs);
        pendingTimers.add(tid);
        pendingResolvers.add(onCancel);
      });
    };

    const applyLandedVisual = (instant = false) => {
      if (landedApplied) return;
      landedApplied = true;
      if (tossWrap && instant) tossWrap.classList.remove("tossing");
      cube.classList.remove("rolling");
      cube.querySelectorAll(".cube-face.active-face").forEach((el) => el.classList.remove("active-face"));
      const winFace = cube.querySelector(`.face-${safeRoll}`);
      if (winFace) winFace.classList.add("active-face");
      cube.style.transition = instant || fast ? "none" : "transform 0.14s cubic-bezier(0.22, 1.32, 0.36, 1)";
      cube.style.transform = targetTransform;
      cube.classList.add("landed");
      cube.classList.toggle("six-glow", isSix);
      overlay.classList.toggle("is-six", isSix);

      if (!reduced) {
        if (ring1) ring1.classList.add("burst");
        if (isSix) {
          if (ring2) ring2.classList.add("burst");
          if (sixStars) sixStars.classList.add("burst");
        }
      }

      sound.playLudoDiceLand(safeRoll);

      if (pop) {
        pop.classList.toggle("is-six", isSix);
        pop.style.color = isSix ? "#fff59d" : (colorHex || "#ffeb3b");
        pop.textContent = isSix
          ? tShort("⭐ 6! 再掷一次", "⭐ 6! Đổ tiếp")
          : tShort(`${safeRoll}点`, `${safeRoll} điểm`);
        pop.classList.add("show");
      }
      if (isSix && boardWrap && !reduced) {
        spawnFloatingBadge(boardWrap, {
          x: "50%",
          y: "26%",
          text: tShort("✨ 6! 再掷一次", "✨ 6! Đổ tiếp"),
          color: "#ff8f00",
          scale: 1.12,
        });
      }
      if (badge) {
        badge.classList.remove("rolling");
        renderMiniDieFace(safeRoll);
      }
    };

    try {
      // Clean initial state before showing overlay (zero forced synchronous layout!)
      overlay.classList.remove("is-six");
      if (tossWrap) tossWrap.classList.remove("tossing");
      if (ring1) ring1.classList.remove("burst");
      if (ring2) ring2.classList.remove("burst");
      if (sixStars) sixStars.classList.remove("burst");
      if (pop) {
        pop.classList.remove("show", "is-six");
        pop.textContent = String(safeRoll);
      }
      if (skipHint) {
        skipHint.textContent = tShort("轻点跳过", "Chạm để bỏ qua");
      }
      cube.classList.remove("rolling", "landed", "six-glow");
      cube.querySelectorAll(".cube-face.active-face").forEach((el) => el.classList.remove("active-face"));

      // Deterministic multi-axis 3D tumble into exact target face
      const spinSign = (safeRoll + state.stats.turns) % 2 === 0 ? 1 : -1;
      const startTransform = `rotateX(${tx + 540 * spinSign}deg) rotateY(${ty + 720 * spinSign}deg) rotateZ(${360 * spinSign}deg) scale(1.12)`;
      cube.style.transition = "none";
      cube.style.transform = fast ? targetTransform : startTransform;

      overlay.classList.remove("hidden");
      overlay.setAttribute("aria-hidden", "false");
      sound.playLudoDiceRoll();

      if (fast) {
        applyLandedVisual(true);
        if (!(await waitSkippable(reduced ? 110 : 85))) return false;
        return state.active && gen === sessionGen;
      }

      // Commit initial transform cleanly over 2 rAFs before triggering GPU transition
      if (!(await waitDoubleFrame(gen))) return false;
      if (!skipped) {
        if (tossWrap) tossWrap.classList.add("tossing");
        cube.style.transition = "transform 0.50s cubic-bezier(0.18, 0.86, 0.28, 1.05)";
        cube.style.transform = targetTransform;
      }

      // Phase 1: Parabolic toss + 3D tumble (500ms, immediately skippable on tap)
      if (!(await waitSkippable(500))) return false;

      // Phase 2: Landed gold shockwave + sound + result pop
      applyLandedVisual(skipped);

      // Phase 3: Hold landed die briefly (total <= 0.90s; tap-skip cuts straight through)
      if (skipped) {
        skipped = false;
        if (!(await waitSkippable(85))) return false;
      } else {
        if (!(await waitSkippable(330))) return false;
      }

      return state.active && gen === sessionGen;
    } finally {
      if (diceSkipFn === triggerSkip) diceSkipFn = null;
      if (gen === sessionGen) {
        resetDiceOverlayUI();
        renderMiniDieFace(safeRoll);
      }
    }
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
  async function executeMove(tokenIdx, fromRemote = false) {
    if (!state.active || state.winnerId !== null || state.activeMove) return;
    const player = getActivePlayer();
    if (!player) return;
    if (!fromRemote && !player.isAi && !canLocalControl(player)) return;
    if (!state.validTokenIds.includes(tokenIdx)) return;

    const gen = sessionGen;
    const def = getDef(player.id);
    const oldProg = player.tokens[tokenIdx];
    const roll = state.diceVal;
    let bonusRoll = roll === 6;
    let toastMsg = "";
    const segments = [];
    const movePlan = computeLudoDestination(oldProg, roll, { startIdx: def.startIdx });
    if (!movePlan.valid) return;
    const finalProg = movePlan.finalProg;
    const boardWrap = document.getElementById("ludo-board-wrap");

    if (movePlan.tookOff) {
      const fromC = getTokenGridCoord(player.id, tokenIdx, -1);
      const toC = getTokenGridCoord(player.id, tokenIdx, 0);
      segments.push({
        from: fromC,
        to: toC,
        dur: 370,
        arcH: 2.25,
        kind: "takeoff",
        onStart: () => {
          sound.playLudoFly("takeoff");
          addRipple(fromC[0], fromC[1], def.color, 1.1, { double: true, dur: 440 });
          addFlightArc(fromC, toC, def.color, "takeoff", 620, 2.0);
          addBurst(toC[0], toC[1], tShort("🛫 起飞!", "🛫 Xuất quân!"), def.color);
        },
        onEnd: () => {
          addRipple(toC[0], toC[1], def.color, 1.38, { double: true, dur: 520 });
          spawnParticlesAtGrid(toC[0], toC[1], def.color, 12, { shapes: ["circle", "star"], speed: 2.3 });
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
          dur: 170,
          arcH: 0.92,
          kind: "hop",
          onStart: () => {
            sound.playLudoFly(false);
            addRipple(fromC[0], fromC[1], def.light, 0.58, { dur: 320 });
          },
          onEnd: () => {
            addRipple(toC[0], toC[1], def.color, 0.92, { dur: 400 });
          },
        });
        cursor = next;
      }

      // Check Super Flight Shortcut (+12)
      if (movePlan.shortcut === "flight") {
        state.stats.shortcuts[player.id] = (state.stats.shortcuts[player.id] || 0) + 1;
        const fromFlight = getTokenGridCoord(player.id, tokenIdx, movePlan.landedProg);
        const toFlight = getTokenGridCoord(player.id, tokenIdx, finalProg);
        segments.push({
          from: fromFlight,
          to: toFlight,
          dur: 640,
          arcH: 2.9,
          kind: "flight",
          onStart: () => {
            sound.playLudoFly("shortcut");
            addFlightArc(fromFlight, toFlight, "#ffd54f", "flight", 960, 2.7);
            addRipple(fromFlight[0], fromFlight[1], "#ffd54f", 1.5, { double: true, dur: 520 });
            addBurst(fromFlight[0], fromFlight[1], tShort("✈️ 超级航线 +12!", "✈️ Bay tắt +12!"), "#ff8f00");
            if (boardWrap && !prefersReducedMotion()) {
              spawnFloatingBadge(boardWrap, {
                x: "50%",
                y: "24%",
                text: tShort("✈️ 超级航线 +12!", "✈️ Bay tắt +12!"),
                color: "#0288d1",
                scale: 1.06,
              });
            }
          },
          onEnd: () => {
            addRipple(toFlight[0], toFlight[1], "#ffd54f", 1.85, { double: true, dur: 580 });
            spawnParticlesAtGrid(toFlight[0], toFlight[1], "#ffd54f", 18, { shapes: ["star", "streak", "circle"], speed: 3.1 });
          },
        });
        toastMsg = t(`✈️ ${def.zh} 触发超级航线，直飞 +12 格！`, `✈️ ${def.vi} bay tắt +12 ô!`);
      } else if (movePlan.shortcut === "boost") {
        // Same-color combo leap (+4)
        state.stats.shortcuts[player.id] = (state.stats.shortcuts[player.id] || 0) + 1;
        const fromJump = getTokenGridCoord(player.id, tokenIdx, movePlan.landedProg);
        const toJump = getTokenGridCoord(player.id, tokenIdx, finalProg);
        segments.push({
          from: fromJump,
          to: toJump,
          dur: 400,
          arcH: 1.9,
          kind: "boost",
          onStart: () => {
            sound.playLudoFly("jump");
            addFlightArc(fromJump, toJump, def.color, "boost", 740, 1.85);
            addRipple(fromJump[0], fromJump[1], "#ffeb3b", 1.25, { double: true, dur: 450 });
            addBurst(fromJump[0], fromJump[1], tShort("⚡ 同色跳 +4!", "⚡ Nhảy màu +4!"), def.color);
          },
          onEnd: () => {
            addRipple(toJump[0], toJump[1], def.color, 1.5, { double: true, dur: 500 });
            spawnParticlesAtGrid(toJump[0], toJump[1], "#ffeb3b", 14, { shapes: ["star", "circle"], speed: 2.6 });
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

    beginAnim();
    try {
      const totalSegDur = segments.reduce((sum, s) => sum + (s.dur || 180), 0);
      const completed = await new Promise((resolve) => {
        let done = false;
        const finish = (ok) => {
          if (done) return;
          done = true;
          clearTimeout(guardTid);
          pendingTimers.delete(guardTid);
          pendingResolvers.delete(onCancel);
          resolve(ok && state.active && gen === sessionGen);
        };
        const onCancel = () => finish(false);
        pendingResolvers.add(onCancel);

        // Safety fallback if rAF is throttled/paused in a background tab
        const guardTid = setTimeout(() => {
          if (done) return;
          const mv = state.activeMove;
          if (mv) {
            state.activeMove = null;
          }
          finish(true);
        }, totalSegDur + 900);
        pendingTimers.add(guardTid);

        state.activeMove = {
          playerId: player.id,
          tokenIdx,
          segments,
          segIdx: 0,
          segElapsed: 0,
          trail: [],
          lastTrailX: -999,
          lastTrailY: -999,
          lastSparkMs: 0,
          onComplete: () => finish(true),
        };
        if (segments[0]?.onStart) segments[0].onStart();
      });

      if (!completed || !state.active || gen !== sessionGen) return;

      player.tokens[tokenIdx] = finalProg;
      state.activeMove = null;

      // Check kick opponents on shared outer track (non-safe tiles only)
      let kickedCount = 0;
      const landedTrack = getTrackIdx(player.id, finalProg);
      if (landedTrack >= 0 && !LUDO_SAFE_TRACK_SET.has(landedTrack)) {
        const kickedDefs = [];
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
                elapsed: 0,
                dur: 680,
                lastSparkMs: 0,
              });
              other.tokens[oIdx] = -1;
              kickedDefs.push(getDef(other.id));
              kickedCount += 1;
            }
          });
        });
        if (kickedDefs.length) {
          bonusRoll = true;
          state.stats.kicks[player.id] = (state.stats.kicks[player.id] || 0) + kickedDefs.length;
          sound.playLudoKick();
          state.boardShakeUntil = prefersReducedMotion() ? 0 : performance.now() + 320;
          const gc = LUDO_TRACK[landedTrack];
          addImpactFlash(gc[0], gc[1], "#ff5722", 460);
          addBurst(gc[0], gc[1], tShort("💥 击飞回家!", "💥 Đá về chuồng!"), "#d84315");
          addRipple(gc[0], gc[1], "#ff5722", 2.05, { double: true, dur: 540 });
          spawnParticlesAtGrid(gc[0], gc[1], "#ff5722", 22, { shapes: ["star", "streak", "circle"], speed: 3.3, life: 560 });
          if (boardWrap && !prefersReducedMotion()) {
            spawnFloatingBadge(boardWrap, {
              x: "50%",
              y: "24%",
              text: tShort("💥 击飞回家!", "💥 Đá về chuồng!"),
              color: "#e64a19",
              scale: 1.14,
            });
          }
          toastMsg = t(
            `💥 ${def.zh} 把 ${kickedDefs[0].zh} 撞回老家！奖励再掷一次！`,
            `💥 ${def.vi} đá văng ${kickedDefs[0].vi} về chuồng! Thêm lượt!`
          );
        }
      }

      // Check arrival at goal
      const isWinnerNow = checkLudoWin(player.tokens);
      if (finalProg === 56) {
        sound.playLudoGoal(isWinnerNow);
        const gc = def.goalPos;
        state.goalPulseUntil = performance.now() + 980;
        state.goalPulseColor = def.color;
        addBurst(
          gc[0],
          gc[1],
          isWinnerNow ? tShort("👑 全员抵达!", "👑 Về đích hết!") : tShort("🎆 抵达终点!", "🎆 Về đích!"),
          "#ff8f00"
        );
        spawnGoalFireworks(gc[0], gc[1], def.color, isWinnerNow);
        if (boardWrap) {
          spawnFloatingBadge(boardWrap, {
            x: "50%",
            y: "30%",
            text: isWinnerNow ? tShort("👑 4只全归位!", "👑 Cả 4 về đích!") : tShort("🎆 抵达终点!", "🎆 Về đích!"),
            color: def.color,
            scale: 1.12,
          });
        }
        toastMsg = t(`🌟 ${def.zh} 有 1 只水豚抵达终点！`, `🌟 ${def.vi} về đích 1 quân!`);
        bonusRoll = true;
      }

      // Check overall winner
      if (isWinnerNow) {
        state.winnerId = player.id;
        state.phase = "OVER";
        state.validTokenIds = [];
        state.statusText = t(`🏆 ${def.zh} 赢得水豚飞行棋冠军！`, `🏆 ${def.vi} vô địch Cờ Cá Ngựa!`);
        recordWinOnce(player.id);
        updateUI();
        launchVictoryCoronation(player.id, gen);
        return;
      }

      if (toastMsg) ui.showToast(toastMsg);
      if (roll === 6) state.consecutiveSixes += 1;
      else state.consecutiveSixes = 0;

      const settleDelay = kickedCount > 0
        ? (shouldFastForward() ? 150 : 440)
        : (shouldFastForward() ? 65 : 170);
      if (!(await waitMs(settleDelay, gen))) return;
      advanceTurn(bonusRoll);
    } finally {
      endAnim();
    }
  }

  async function rollDice(fromRemote = false, forcedRoll = null) {
    if (!state.active || state.phase !== "ROLL" || state.winnerId !== null || state.activeMove) return;
    const player = getActivePlayer();
    if (!player) return;
    if (!fromRemote && !player.isAi && !canLocalControl(player)) {
      ui.showToast(t("还没轮到你掷骰子哦～", "Chưa đến lượt bạn tung xúc xắc!"));
      return;
    }

    const gen = sessionGen;
    const roll = forcedRoll || (Math.floor(Math.random() * 6) + 1);
    const def = getDef(player.id);
    state.stats.turns += 1;
    state.diceVal = roll;
    state.phase = "ANIM";
    state.statusText = t(`🎲 ${def.zh} 正在掷骰子…`, `🎲 ${def.vi} đang tung xúc xắc...`);
    updateUI();

    if (!fromRemote) sendSync("LUDO_ROLL", { roll });

    let valid = [];
    beginAnim();
    try {
      const ok = await play3dDiceAnimation(roll, def.color);
      if (!ok || !state.active || gen !== sessionGen || state.winnerId !== null) return;

      valid = computeValidTokens(player, roll);
      state.validTokenIds = valid;

      if (valid.length === 0) {
        state.statusText = t(`${def.zh} 掷出 ${roll} 点，暂无可移动水豚`, `${def.vi} ra ${roll}, chưa có quân đi được`);
        updateUI();
        const waitNoMove = shouldFastForward() ? 160 : 620;
        if (!(await waitMs(waitNoMove, gen))) return;
        if (state.active && gen === sessionGen && state.winnerId === null) {
          advanceTurn(false);
        }
        return;
      }

      state.phase = "CHOOSE";
      state.statusText = t(
        `${def.zh} 掷出 ${roll} 点！点击发光水豚前进`,
        `${def.vi} ra ${roll}! Chạm vào Capybara phát sáng`
      );
      updateUI();
    } finally {
      endAnim();
    }

    if (!state.active || gen !== sessionGen || state.winnerId !== null || state.phase !== "CHOOSE") return;

    // Auto-move smoothly if only 1 unique choice exists
    const uniqueProgs = new Set(valid.map((i) => player.tokens[i]));
    if (uniqueProgs.size === 1) {
      if (!fromRemote && (canLocalControl(player) || (player.isAi && (net.mode === "local" || net.role === 0)))) {
        later(() => {
          if (state.active && state.phase === "CHOOSE" && getActivePlayer().id === player.id) {
            void executeMove(valid[0], false);
          }
        }, shouldFastForward() ? 110 : 320, gen);
      }
      return;
    }

    if (player.isAi && (net.mode === "local" || net.role === 0)) {
      state.aiTimer = setTimeout(() => {
        state.aiTimer = null;
        if (state.active && gen === sessionGen) pickAiMove(player, valid, roll);
      }, shouldFastForward() ? 150 : 480);
    }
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

    void executeMove(bestIdx, false);
  }

  function scheduleAiIfNeeded() {
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    if (!state.active || state.winnerId !== null || state.phase !== "ROLL") return;
    const player = getActivePlayer();
    if (!player || !player.isAi) return;
    if (net.mode === "online" && net.role !== 0) return;
    const gen = sessionGen;
    state.aiTimer = setTimeout(() => {
      state.aiTimer = null;
      if (state.active && gen === sessionGen && state.phase === "ROLL" && getActivePlayer().isAi) {
        void rollDice(false);
      }
    }, shouldFastForward() ? 180 : 620);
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

  function launchVictoryCoronation(winnerId, gen = sessionGen) {
    if (state.coronationShown || !state.active || gen !== sessionGen) return;
    state.coronationShown = true;
    const def = getDef(winnerId);
    const winnerAvatar = def.skinPid >= 0 ? getSkinSrc(def.skinPid) : getArcadeImgSrc(def.aiImgKey);
    const winnerKicks = state.stats.kicks[winnerId] || 0;
    const totalKicks = Object.values(state.stats.kicks).reduce((a, b) => a + b, 0);
    const winnerShortcuts = state.stats.shortcuts[winnerId] || 0;
    const totalShortcuts = Object.values(state.stats.shortcuts).reduce((a, b) => a + b, 0);

    sound.playLudoVictory();
    celebrateVictory({
      title: t(`${def.emoji} ${def.zh} 夺得冠军！`, `${def.emoji} ${def.vi} chiến thắng!`),
      color: def.color,
      intensity: "grand",
    });

    const delay = prefersReducedMotion() ? 90 : 340;
    later(() => {
      if (!state.active || gen !== sessionGen || state.winnerId !== winnerId) return;
      void showUnifiedSettlement({
        badge: "👑",
        title: t(`${def.emoji} ${def.zh} 夺得冠军！`, `${def.emoji} ${def.vi} chiến thắng!`),
        subtitle: t("4 只小水豚全部率先抵达金色莲花终点！", "Cả 4 Capybara đã về đích đầu tiên!"),
        winnerAvatar,
        winnerName: tShort(def.zh, def.vi),
        accentColor: def.color,
        stats: [
          {
            labelZh: "💥 击飞对手",
            labelVi: "💥 Đá đối thủ",
            value: `${winnerKicks} / ${totalKicks}`,
            highlight: winnerKicks > 0,
          },
          {
            labelZh: "✈️ 捷径飞跃",
            labelVi: "✈️ Bay tắt",
            value: `${winnerShortcuts} / ${totalShortcuts}`,
            highlight: winnerShortcuts > 0,
          },
          {
            labelZh: "🎲 总回合数",
            labelVi: "🎲 Tổng số lượt",
            value: String(Math.max(1, state.stats.turns)),
          },
        ],
        autoCloseMs: 3200,
        skipHint: t("轻点跳过查看结算", "Chạm để xem kết quả"),
        onClose: () => {
          if (state.active && gen === sessionGen && state.winnerId === winnerId) {
            showWinModal(winnerId);
          }
        },
      });
    }, delay, gen);
  }

  function showWinModal(winnerId) {
    const def = getDef(winnerId);
    ui.openModal({
      ribbon: t("✈️ 水豚飞行棋结算", "✈️ Kết quả Cờ Cá Ngựa"),
      icon: "🏆",
      title: t(`${def.emoji} ${def.zh} 夺得冠军！`, `${def.emoji} ${def.vi} chiến thắng!`),
      desc: t("4 只小水豚全部率先抵达金色莲花终点！", "Cả 4 Capybara đã về đích đầu tiên!"),
      celebrate: { color: def.color, intensity: "normal" },
      buttons: [
        {
          text: t("🔄 再来一局", "🔄 Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            dismissUnifiedSettlement();
            clearTimers({ resetQueue: true });
            const pick = ui.pickFirstTurn ? ui.pickFirstTurn() : { mode: "lulu", winner: 0, duel: null };
            buildNewMatch(state.playerCount, pick.winner);
            renderMiniDieFace(0);
            updateUI();
            startLoop();
            scheduleAiIfNeeded();
            sendSync("SYNC_FULL", { toast: t("✈️ 飞行棋新局开始！", "✈️ Bắt đầu ván mới!") });
            if (ui.announceFirstTurn) ui.announceFirstTurn(pick, { onApplyWinner: setFirstTurn });
          },
        },
        { text: t("🏠 返回大厅", "🏠 Về sảnh"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); dismissUnifiedSettlement(); ui.backToLobby(); } },
      ],
    });
  }

  function onDiceOverlayTap(ev) {
    if (diceSkipFn) {
      ev.preventDefault();
      ev.stopPropagation();
      const fn = diceSkipFn;
      fn();
    }
  }

  function detachCanvasListeners() {
    if (state.canvas) {
      state.canvas.removeEventListener("pointerdown", onCanvasTap);
    }
    const overlay = document.getElementById("ludo-dice-overlay");
    if (overlay) {
      overlay.removeEventListener("pointerdown", onDiceOverlayTap);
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
          <div id="ludo-dice-toss-wrap" class="ludo-dice-toss-wrap">
            <div id="ludo-dice-land-ring" class="ludo-dice-land-ring" aria-hidden="true"></div>
            <div id="ludo-dice-land-ring-2" class="ludo-dice-land-ring secondary" aria-hidden="true"></div>
            <div id="ludo-dice-six-stars" class="ludo-dice-six-stars" aria-hidden="true">
              <span>✦</span><span>★</span><span>✦</span><span>★</span><span>✦</span><span>★</span>
            </div>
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
            <div id="ludo-dice-ground-shadow" class="ludo-dice-ground-shadow" aria-hidden="true"></div>
          </div>
          <div id="ludo-dice-pop" class="ludo-dice-pop">6</div>
          <div id="ludo-dice-skip-hint" class="ludo-dice-skip-hint">${tShort("轻点跳过", "Chạm để bỏ qua")}</div>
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

    const triggerBadgeAction = () => {
      if (diceSkipFn) {
        diceSkipFn();
        return;
      }
      void rollDice(false);
    };

    document.getElementById("ludo-roll-btn").onclick = () => { void rollDice(false); };
    const badgeEl = document.getElementById("ludo-dice-badge");
    badgeEl.onclick = triggerBadgeAction;
    badgeEl.onkeydown = (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        triggerBadgeAction();
      }
    };
    const overlayEl = document.getElementById("ludo-dice-overlay");
    if (overlayEl) overlayEl.addEventListener("pointerdown", onDiceOverlayTap);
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
    if (!state.active) return;
    if (diceSkipFn) {
      diceSkipFn();
      return;
    }
    if (state.phase !== "CHOOSE" || state.activeMove) return;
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
    if (picked >= 0) void executeMove(picked, false);
  }

  function updateUI() {
    if (!state.active) return;
    const seatsEl = document.getElementById("ludo-seats");
    const statusEl = document.getElementById("ludo-status");
    const rollBtn = document.getElementById("ludo-roll-btn");
    const diceBadge = document.getElementById("ludo-dice-badge");
    const skipHint = document.getElementById("ludo-dice-skip-hint");
    const chatBtn = document.getElementById("ludo-chat-btn");
    const rulesBtn = document.getElementById("ludo-rules-btn");
    const cur = getActivePlayer();
    const curDef = cur ? getDef(cur.id) : LUDO_PLAYER_DEFS[0];

    if (diceBadge) diceBadge.setAttribute("aria-label", t("点击掷骰子", "Chạm để tung xúc xắc"));
    if (skipHint) skipHint.textContent = tShort("轻点跳过", "Chạm để bỏ qua");
    if (chatBtn) chatBtn.setAttribute("aria-label", t("双语快捷喊话", "Tin nhắn nhanh song ngữ"));
    if (rulesBtn) rulesBtn.setAttribute("aria-label", t("查看飞行棋规则", "Xem luật chơi Cờ Cá Ngựa"));

    if (seatsEl) {
      const seatItems = state.players.map((p) => {
        const def = getDef(p.id);
        const homeCnt = p.tokens.filter((x) => x >= 56).length;
        const isCur = cur && cur.id === p.id;
        const imgSrc = def.skinPid >= 0 ? getSkinSrc(def.skinPid) : getArcadeImgSrc(def.aiImgKey);
        const label = tShort(def.zh, def.vi);
        return { p, def, homeCnt, isCur, imgSrc, label };
      });
      const sig = `${state.playerCount}|${seatItems.map((s) => `${s.p.id}:${s.homeCnt}:${s.isCur ? 1 : 0}:${s.imgSrc}:${s.label}`).join(",")}`;
      if (sig !== lastSeatsSig || seatsEl.children.length !== seatItems.length) {
        lastSeatsSig = sig;
        seatsEl.className = `ludo-seats-grid${state.playerCount === 4 ? " four-p" : ""}`;
        seatsEl.innerHTML = seatItems
          .map(({ def, homeCnt, isCur, imgSrc, label }) => {
            const pips = [0, 1, 2, 3].map((k) => `<span class="ludo-goal-dot${k < homeCnt ? " done" : ""}" style="--dot-col:${def.color}"></span>`).join("");
            return `
              <div class="arc-seat ludo-seat${isCur ? " active" : ""}" style="border-color:${isCur ? def.color : "#6d3b1e"};">
                <img src="${imgSrc}" alt="${label}" />
                <div class="arc-seat-info">
                  <div class="arc-seat-name">${def.emoji} ${label}</div>
                  <div class="ludo-goal-pips">${pips}</div>
                </div>
              </div>
            `;
          })
          .join("");
      }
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

  function drawFourPointStar(ctx, cx, cy, outerR, innerR = outerR * 0.42, rot = 0) {
    ctx.save();
    ctx.translate(cx, cy);
    if (rot) ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? outerR : innerR;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawDizzyHalo(ctx, cx, cy, r, now) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.14);
    const rx = r * 1.05;
    const ry = r * 0.36;
    // Layered translucent halo ring (multi-layer glow)
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255, 213, 79, 0.35)";
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = "#ffe082";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // 3 orbiting dizzy stars
    const phase = now * 0.011;
    for (let i = 0; i < 3; i++) {
      const a = phase + (i * Math.PI * 2) / 3;
      const sx = Math.cos(a) * rx;
      const sy = Math.sin(a) * ry;
      ctx.fillStyle = i % 2 === 0 ? "#fff59d" : "#ffca28";
      drawFourPointStar(ctx, sx, sy, r * 0.36, r * 0.14, a);
    }
    ctx.restore();
  }

  function drawImpactStarburst(ctx, cx, cy, C, prog) {
    const scale = prog < 0.28 ? 0.28 + (prog / 0.28) * 0.98 : 1.26 * (1 - (prog - 0.28) * 0.65);
    const alpha = Math.max(0, 1 - Math.pow(prog, 1.55));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.rotate(prog * 0.45);

    // Outer crimson-orange 8-ray comic starburst
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = "#ff5722";
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const rad = i % 2 === 0 ? C * 1.48 : C * 0.46;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // Mid golden cross burst
    ctx.globalAlpha = alpha * 0.92;
    ctx.fillStyle = "#ffd54f";
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8 + 0.1;
      const rad = i % 2 === 0 ? C * 1.04 : C * 0.32;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // Crisp bright white cross core
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#ffffff";
    drawFourPointStar(ctx, 0, 0, C * 0.66, C * 0.2, 0);
    ctx.restore();
  }

  function drawMotionRibbon(ctx, pts, def, kind) {
    if (!pts || pts.length < 2) return;
    const isFlight = kind === "flight";
    const isBoost = kind === "boost";
    const outerCol = isFlight ? "#ffd54f" : isBoost ? "#ffeb3b" : def.color;
    const midCol = isFlight ? "#4fc3f7" : isBoost ? def.color : def.light;
    const baseW = isFlight ? 11.5 : isBoost ? 9.0 : 6.5;

    const strokeSlice = (startIdx, color, width, alpha) => {
      if (startIdx >= pts.length - 1) return;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(pts[startIdx].x, pts[startIdx].y);
      for (let i = startIdx + 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
    };

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    // 3 fast polyline passes (outer aura, vivid core, bright comet head)
    strokeSlice(0, outerCol, baseW, 0.26);
    strokeSlice(Math.floor(pts.length * 0.28), midCol, baseW * 0.54, 0.58);
    strokeSlice(Math.floor(pts.length * 0.55), "#fffef6", baseW * 0.24, 0.88);
    ctx.restore();
  }

  function getCachedTokenSprite(def, r) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const sprite = def.skinPid >= 0 ? getSkinSprite(def.skinPid) : getArcadeImg(def.aiImgKey);
    const loaded = Boolean(sprite && sprite.complete && sprite.naturalWidth > 0);
    const srcKey = loaded ? (sprite.currentSrc || sprite.src || "ok") : "fb";
    const quantR = Math.max(6, Math.round(r * 2) / 2);
    const key = `${def.id}@${quantR}@${dpr}@${srcKey}`;
    const existing = tokenSpriteCache.get(key);
    if (existing) return existing;

    const pad = 3;
    const size = (quantR + pad) * 2;
    const cv = document.createElement("canvas");
    cv.width = Math.ceil(size * dpr);
    cv.height = Math.ceil(size * dpr);
    const tctx = cv.getContext("2d");
    if (!tctx) return null;
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tctx.translate(size / 2, size / 2);

    const rimGrad = tctx.createLinearGradient(0, -quantR, 0, quantR);
    rimGrad.addColorStop(0, "#ffffff");
    rimGrad.addColorStop(1, def.light);
    tctx.beginPath();
    tctx.arc(0, 0, quantR, 0, Math.PI * 2);
    tctx.fillStyle = rimGrad;
    tctx.fill();
    tctx.lineWidth = 2.6;
    tctx.strokeStyle = def.color;
    tctx.stroke();

    tctx.beginPath();
    tctx.arc(0, 0, quantR - 2.2, 0, Math.PI * 2);
    tctx.strokeStyle = "rgba(255,255,255,0.85)";
    tctx.lineWidth = 1.1;
    tctx.stroke();

    if (loaded) {
      tctx.save();
      tctx.beginPath();
      tctx.arc(0, 0, quantR * 0.85, 0, Math.PI * 2);
      tctx.clip();
      const sw = sprite.naturalWidth;
      const sh = sprite.naturalHeight;
      if (def.skinPid >= 0) {
        tctx.drawImage(sprite, sw * 0.14, sh * 0.04, sw * 0.72, sh * 0.62, -quantR * 0.92, -quantR * 0.92, quantR * 1.84, quantR * 1.84);
      } else {
        tctx.drawImage(sprite, -quantR * 0.96, -quantR * 0.96, quantR * 1.92, quantR * 1.92);
      }
      tctx.restore();
    } else {
      tctx.font = `bold ${Math.round(quantR * 1.1)}px sans-serif`;
      tctx.textAlign = "center";
      tctx.textBaseline = "middle";
      tctx.fillText(def.emoji, 0, 1);
    }

    if (tokenSpriteCache.size >= 24) tokenSpriteCache.clear();
    const entry = { cv, size };
    tokenSpriteCache.set(key, entry);
    return entry;
  }

  function ensureMedallionCache(C) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const key = `${Math.round(C * 4)}@${dpr}`;
    if (medallionDiskCanvas && medallionCrownCanvas && medallionCacheKey === key) {
      return { disk: medallionDiskCanvas, crown: medallionCrownCanvas, size: Math.ceil(C * 1.9) };
    }
    const size = Math.ceil(C * 1.9);
    const half = size / 2;

    if (!medallionDiskCanvas) medallionDiskCanvas = document.createElement("canvas");
    medallionDiskCanvas.width = Math.ceil(size * dpr);
    medallionDiskCanvas.height = Math.ceil(size * dpr);
    const dctx = medallionDiskCanvas.getContext("2d");
    if (dctx) {
      dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dctx.translate(half, half);
      dctx.beginPath();
      dctx.arc(0, 0, C * 0.72, 0, Math.PI * 2);
      const gGold = dctx.createRadialGradient(-3, -3, 2, 0, 0, C * 0.74);
      gGold.addColorStop(0, "#fff59d");
      gGold.addColorStop(0.55, "#ffca28");
      gGold.addColorStop(1, "#e68900");
      dctx.fillStyle = gGold;
      dctx.fill();
      dctx.strokeStyle = "#6d3b1e";
      dctx.lineWidth = 2;
      dctx.stroke();
    }

    if (!medallionCrownCanvas) medallionCrownCanvas = document.createElement("canvas");
    medallionCrownCanvas.width = Math.ceil(size * dpr);
    medallionCrownCanvas.height = Math.ceil(size * dpr);
    const cctx = medallionCrownCanvas.getContext("2d");
    if (cctx) {
      cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cctx.font = `bold ${Math.round(C * 0.8)}px sans-serif`;
      cctx.textAlign = "center";
      cctx.textBaseline = "middle";
      cctx.fillText("👑", half, half + 1);
    }

    medallionCacheKey = key;
    return { disk: medallionDiskCanvas, crown: medallionCrownCanvas, size };
  }

  function drawFigurineToken(
    ctx,
    cx,
    cy,
    r,
    def,
    {
      scaleX = 1,
      scaleY = 1,
      rot = 0,
      shadowScale = 1,
      elevation = 0,
      isSelectable = false,
      pulse = 0,
      showWings = false,
      showBoostAura = false,
      now = 0,
    } = {}
  ) {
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

    // Selectable dual-layer orbiting golden halo (multi-layer glow)
    if (isSelectable) {
      ctx.beginPath();
      ctx.arc(0, 0, r + 4.2 + pulse * 3.8, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 213, 79, ${0.28 + pulse * 0.18})`;
      ctx.lineWidth = 6.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, r + 3.2 + pulse * 3.2, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 241, 118, ${0.72 + pulse * 0.28})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }

    // Same-color boost electric speed aura
    if (showBoostAura) {
      ctx.beginPath();
      ctx.arc(0, 0, r + 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 235, 59, 0.42)";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r + 2.5, 0, Math.PI * 2);
      ctx.strokeStyle = "#fffde7";
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // Flapping golden-haloed wings during +12 Super Flight!
    if (showWings) {
      const flap = Math.sin(now * 0.036) * 0.28;
      // Layered golden-sky wing aura (multi-layer glow)
      ctx.fillStyle = "rgba(255, 213, 79, 0.28)";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 2.15, r * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(79, 195, 247, 0.22)";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.75, r * 0.92, 0, 0, Math.PI * 2);
      ctx.fill();

      [-1, 1].forEach((side) => {
        ctx.save();
        ctx.translate(side * (r * 0.92), -1);
        ctx.rotate(side * (-0.24 + flap));
        ctx.fillStyle = "rgba(255, 253, 244, 0.96)";
        ctx.strokeStyle = "#ffca28";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(side * (r * 0.56), 0, r * 0.72, r * 0.34, side * -0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Secondary lower feather
        ctx.fillStyle = "rgba(225, 245, 254, 0.9)";
        ctx.strokeStyle = "#29b6f6";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(side * (r * 0.44), r * 0.2, r * 0.46, r * 0.2, side * 0.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
    }

    // Fast single-blit cached porcelain figurine sprite (zero per-frame clip/gradient/WebP decode!)
    const cached = getCachedTokenSprite(def, r);
    if (cached) {
      const half = cached.size / 2;
      ctx.drawImage(cached.cv, -half, -half, cached.size, cached.size);
    }

    ctx.restore();
  }

  function stepActiveMove(now, dt, speedMult) {
    const mv = state.activeMove;
    if (!mv) return null;
    const seg = mv.segments[mv.segIdx];
    if (!seg) return null;
    mv.segElapsed += dt * speedMult;
    if (mv.segElapsed >= seg.dur) {
      const overflow = mv.segElapsed - seg.dur;
      if (seg.onEnd) seg.onEnd();
      mv.segIdx += 1;
      if (mv.segIdx >= mv.segments.length) {
        const done = mv.onComplete;
        state.activeMove = null;
        if (done) done();
        return null;
      }
      mv.segElapsed = Math.min(overflow, 16);
      const nextSeg = mv.segments[mv.segIdx];
      if (nextSeg?.onStart) nextSeg.onStart();
      return stepActiveMove(now, 0, speedMult);
    }
    const rawT = Math.max(0, Math.min(1, mv.segElapsed / seg.dur));
    const tPos = seg.kind === "flight" ? ludoEaseInOutQuad(rawT) : ludoEaseOutCubic(rawT);
    const gx = seg.from[0] + (seg.to[0] - seg.from[0]) * tPos;
    const gy = seg.from[1] + (seg.to[1] - seg.from[1]) * tPos;
    const arc = Math.sin(rawT * Math.PI);
    const elevation = arc * state.cellPx * seg.arcH;
    // Cute squash-and-stretch during hop & flight!
    const stretch = rawT < 0.16 ? -0.15 : rawT > 0.86 ? -0.15 : arc * 0.13;
    const scaleX = 1 - stretch * 0.8;
    const scaleY = 1 + stretch;
    const shadowScale = Math.max(0.4, 1 - arc * 0.46);
    const rot = seg.kind === "flight" ? Math.atan2(seg.to[1] - seg.from[1], seg.to[0] - seg.from[0]) * 0.12 : 0;

    // Record real-time screen trail for radiant arc ribbon & emit gradient trail sparks
    const screenX = (gx + 0.5) * state.cellPx;
    const screenY = (gy + 0.5) * state.cellPx - elevation;
    if (Math.hypot(screenX - mv.lastTrailX, screenY - mv.lastTrailY) >= 2.8) {
      mv.trail.push({ x: screenX, y: screenY });
      if (mv.trail.length > 16) mv.trail.shift();
      mv.lastTrailX = screenX;
      mv.lastTrailY = screenY;
    }

    const sparkInterval = seg.kind === "flight" ? 22 : seg.kind === "boost" ? 28 : 44;
    if (!prefersReducedMotion() && now - mv.lastSparkMs >= sparkInterval) {
      mv.lastSparkMs = now;
      const def = getDef(mv.playerId);
      const isSpecial = seg.kind === "flight" || seg.kind === "boost";
      pushParticle({
        x: screenX + (Math.random() - 0.5) * 6,
        y: screenY + (Math.random() - 0.5) * 5,
        vx: (Math.random() - 0.5) * (isSpecial ? 1.4 : 0.7),
        vy: 0.35 + Math.random() * 0.75,
        col: seg.kind === "flight" ? (Math.random() > 0.4 ? "#ffd54f" : "#81d4fa") : (isSpecial ? "#fff176" : def.light),
        r: isSpecial ? 2.6 + Math.random() * 2.1 : 1.9 + Math.random() * 1.4,
        born: now,
        life: isSpecial ? 420 : 280,
        shape: isSpecial ? "star" : "circle",
        drag: 0.96,
        gravity: 0.03,
      });
    }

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
      kind: seg.kind,
      trail: mv.trail,
      showWings: seg.kind === "flight",
      showBoostAura: seg.kind === "boost",
    };
  }

  function ensureStaticBoardCache(S, C) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bgLudo = getArcadeImg("bg_ludo");
    const bgLoaded = Boolean(bgLudo && bgLudo.complete && bgLudo.naturalWidth > 0);
    const key = `${S}@${dpr}@${bgLoaded ? 1 : 0}`;
    if (staticBoardCanvas && staticBoardKey === key) return staticBoardCanvas;

    if (!staticBoardCanvas) {
      staticBoardCanvas = document.createElement("canvas");
    }
    staticBoardCanvas.width = Math.round(S * dpr);
    staticBoardCanvas.height = Math.round(S * dpr);
    const bctx = staticBoardCanvas.getContext("2d");
    if (!bctx) return null;
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Rich Storybook Garden Painting (Colab bg_ludo.webp shining through!)
    if (bgLoaded) {
      bctx.drawImage(bgLudo, 0, 0, S, S);
      bctx.fillStyle = "rgba(255, 250, 238, 0.16)";
      bctx.fillRect(0, 0, S, S);
    } else {
      const grad = bctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.08, S * 0.5, S * 0.5, S * 0.72);
      grad.addColorStop(0, "#d8f3ec");
      grad.addColorStop(0.55, "#fff8e8");
      grad.addColorStop(1, "#f2dbb6");
      bctx.fillStyle = grad;
      bctx.fillRect(0, 0, S, S);
    }

    // 2. 4 Ornate Translucent Garden Pavilions (Yards)
    LUDO_PLAYER_DEFS.forEach((def) => {
      const [bx, by, bw, bh] = def.yardBox;
      const x0 = bx * C + 3;
      const y0 = by * C + 3;
      const w0 = bw * C - 6;
      const h0 = bh * C - 6;

      bctx.save();
      bctx.fillStyle = def.soft;
      bctx.beginPath();
      ludoRoundRect(bctx, x0, y0, w0, h0, 14);
      bctx.fill();
      bctx.lineWidth = 2;
      bctx.strokeStyle = def.color;
      bctx.stroke();

      bctx.fillStyle = "rgba(255, 253, 247, 0.88)";
      bctx.beginPath();
      ludoRoundRect(bctx, x0 + C * 0.42, y0 + C * 0.42, w0 - C * 0.84, h0 - C * 0.84, 11);
      bctx.fill();
      bctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
      bctx.lineWidth = 1.2;
      bctx.stroke();

      def.yard.forEach(([yx, yy]) => {
        const px = (yx + 0.5) * C;
        const py = (yy + 0.5) * C;
        bctx.beginPath();
        bctx.arc(px, py + 1.5, C * 0.56, 0, Math.PI * 2);
        bctx.fillStyle = "rgba(109, 59, 30, 0.14)";
        bctx.fill();

        bctx.beginPath();
        bctx.arc(px, py, C * 0.55, 0, Math.PI * 2);
        bctx.fillStyle = def.light;
        bctx.fill();
        bctx.strokeStyle = def.color;
        bctx.lineWidth = 1.6;
        bctx.stroke();
      });
      bctx.restore();
    });

    // 3. 52 Glossy Porcelain Stepping Stones
    LUDO_TRACK.forEach(([gx, gy], idx) => {
      const pad = 1.35;
      const x = gx * C + pad;
      const y = gy * C + pad;
      const sz = C - pad * 2;
      const slotColor = LUDO_SLOT_COLORS[idx % 4];
      const isSafe = LUDO_SAFE_TRACK_SET.has(idx);
      const isFlight = idx === 16 || idx === 29 || idx === 42 || idx === 3;

      bctx.fillStyle = "rgba(74, 37, 17, 0.22)";
      bctx.beginPath();
      ludoRoundRect(bctx, x, y + 1.4, sz, sz, 5);
      bctx.fill();

      bctx.fillStyle = isSafe ? slotColor : "rgba(255, 253, 246, 0.9)";
      bctx.beginPath();
      ludoRoundRect(bctx, x, y, sz, sz, 5);
      bctx.fill();

      if (!isSafe) {
        bctx.fillStyle = slotColor;
        bctx.globalAlpha = isFlight ? 0.55 : 0.34;
        bctx.beginPath();
        ludoRoundRect(bctx, x + 1.2, y + 1.2, sz - 2.4, sz - 2.4, 4);
        bctx.fill();
        bctx.globalAlpha = 1;
      }

      bctx.fillStyle = "rgba(255, 255, 255, 0.45)";
      bctx.beginPath();
      ludoRoundRect(bctx, x + 1.5, y + 1, sz - 3, sz * 0.32, 3);
      bctx.fill();

      bctx.strokeStyle = isSafe ? "#ffffff" : "rgba(109, 59, 30, 0.45)";
      bctx.lineWidth = isSafe ? 1.4 : 0.9;
      bctx.beginPath();
      ludoRoundRect(bctx, x, y, sz, sz, 5);
      bctx.stroke();

      if (isSafe) {
        bctx.font = `bold ${Math.round(C * 0.54)}px sans-serif`;
        bctx.textAlign = "center";
        bctx.textBaseline = "middle";
        const isStart = idx === 0 || idx === 13 || idx === 26 || idx === 39;
        bctx.fillText(isStart ? "🛫" : "⭐", gx * C + C * 0.5, gy * C + C * 0.54);
      } else if (isFlight) {
        bctx.font = `bold ${Math.round(C * 0.52)}px sans-serif`;
        bctx.textAlign = "center";
        bctx.textBaseline = "middle";
        bctx.fillText("✈️", gx * C + C * 0.5, gy * C + C * 0.54);
      }
    });

    // 4. Colored Enamel Home Stretches
    LUDO_PLAYER_DEFS.forEach((def) => {
      def.homeStretch.forEach(([gx, gy]) => {
        const x = gx * C + 1.3;
        const y = gy * C + 1.3;
        const sz = C - 2.6;
        bctx.fillStyle = def.color;
        bctx.globalAlpha = 0.85;
        bctx.beginPath();
        ludoRoundRect(bctx, x, y, sz, sz, 5);
        bctx.fill();
        bctx.globalAlpha = 1;
        bctx.fillStyle = "rgba(255,255,255,0.32)";
        bctx.beginPath();
        ludoRoundRect(bctx, x + 1.5, y + 1, sz - 3, sz * 0.35, 3);
        bctx.fill();
        bctx.strokeStyle = "#fffdf7";
        bctx.lineWidth = 1.2;
        bctx.beginPath();
        ludoRoundRect(bctx, x, y, sz, sz, 5);
        bctx.stroke();
      });
    });

    // 5. Center 3x3 Stained-Glass Lotus Victory Pavilion Backdrop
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
    bctx.save();
    bctx.beginPath();
    ludoRoundRect(bctx, cx0, cy0, cs, cs, 10);
    bctx.clip();
    tris.forEach((tr) => {
      bctx.beginPath();
      bctx.moveTo(tr.pts[0][0], tr.pts[0][1]);
      bctx.lineTo(tr.pts[1][0], tr.pts[1][1]);
      bctx.lineTo(tr.pts[2][0], tr.pts[2][1]);
      bctx.closePath();
      bctx.fillStyle = tr.col;
      bctx.globalAlpha = 0.82;
      bctx.fill();
      bctx.globalAlpha = 1;
      bctx.strokeStyle = "rgba(255, 253, 245, 0.9)";
      bctx.lineWidth = 1.6;
      bctx.stroke();
    });
    bctx.restore();

    bctx.strokeStyle = "#fff8e1";
    bctx.lineWidth = 2;
    bctx.beginPath();
    ludoRoundRect(bctx, cx0, cy0, cs, cs, 10);
    bctx.stroke();

    staticBoardKey = key;
    return staticBoardCanvas;
  }

  function drawBoard(now) {
    const ctx = state.ctx;
    if (!ctx) return;
    const S = state.boardPx;
    const C = state.cellPx;
    const dt = state.lastFrameNow ? Math.min(50, Math.max(1, now - state.lastFrameNow)) : 16.67;
    state.lastFrameNow = now;
    const speedMult = prefersReducedMotion() ? 3.0 : (shouldFastForward() ? 2.5 : 1.0);
    const dtScale = dt / 16.67;

    const animToken = stepActiveMove(now, dt, speedMult);

    ctx.save();
    // Subtle micro-shake on kick collision!
    if (now < state.boardShakeUntil) {
      const mag = ((state.boardShakeUntil - now) / 320) * 4.8;
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    // 1-5. Single blit of pre-rendered static garden board, pavilions, tiles & lotus backdrop
    const cachedBoard = ensureStaticBoardCache(S, C);
    if (cachedBoard) {
      ctx.drawImage(cachedBoard, 0, 0, S, S);
    }

    const midX = 7.5 * C;
    const midY = 7.5 * C;

    // Goal arrival lotus star pulse (layered radiant star & rings)
    let medallionScale = 1;
    if (now < state.goalPulseUntil) {
      const rem = (state.goalPulseUntil - now) / 980;
      const gp = 1 - rem;
      medallionScale = 1 + Math.sin(gp * Math.PI * 3) * 0.14 * rem;
      ctx.save();
      ctx.translate(midX, midY);
      ctx.globalAlpha = rem * 0.48;
      ctx.fillStyle = "#fff59d";
      drawFourPointStar(ctx, 0, 0, C * (1.2 + gp * 0.95), C * 0.45, now * 0.004);
      ctx.globalAlpha = rem * 0.55;
      ctx.strokeStyle = state.goalPulseColor || "#ffca28";
      ctx.lineWidth = 3.2 * rem;
      ctx.beginPath();
      ctx.arc(0, 0, C * (0.85 + gp * 1.15), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Glowing rotating gold center medallion (cached disk + cached upright crown!)
    const sunRot = now * 0.0007;
    const med = ensureMedallionCache(C);
    const medHalf = med.size / 2;
    ctx.save();
    ctx.translate(midX, midY);
    ctx.scale(medallionScale, medallionScale);
    ctx.rotate(sunRot);
    if (med.disk) ctx.drawImage(med.disk, -medHalf, -medHalf, med.size, med.size);
    ctx.restore();
    if (med.crown) ctx.drawImage(med.crown, midX - medHalf, midY - medHalf, med.size, med.size);

    // 6. Active Step & Landing Ripples (supports single & double concentric rings)
    state.ripples = state.ripples.filter((rp) => now - rp.born < rp.dur);
    state.ripples.forEach((rp) => {
      const p = (now - rp.born) / rp.dur;
      const rx = (rp.gx + 0.5) * C;
      const ry = (rp.gy + 0.5) * C;
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.85;
      ctx.beginPath();
      ctx.arc(rx, ry, C * (0.28 + p * rp.maxR), 0, Math.PI * 2);
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = Math.max(0.8, 3.2 * (1 - p));
      ctx.stroke();
      if (rp.double && p > 0.14) {
        const p2 = (p - 0.14) / 0.86;
        ctx.globalAlpha = (1 - p2) * 0.62;
        ctx.beginPath();
        ctx.arc(rx, ry, C * (0.24 + p2 * rp.maxR * 0.78), 0, Math.PI * 2);
        ctx.strokeStyle = "#fffde7";
        ctx.lineWidth = Math.max(0.6, 2.2 * (1 - p2));
        ctx.stroke();
      }
      ctx.restore();
    });

    // 7. Lingering Curved Flight & Shortcut Comet Arcs (multi-layer glow)
    state.flightArcs = state.flightArcs.filter((fa) => now - fa.born < fa.dur);
    state.flightArcs.forEach((fa) => {
      const p = (now - fa.born) / fa.dur;
      const fade = 1 - Math.pow(p, 1.3);
      const sx = (fa.from[0] + 0.5) * C;
      const sy = (fa.from[1] + 0.5) * C;
      const ex = (fa.to[0] + 0.5) * C;
      const ey = (fa.to[1] + 0.5) * C;
      const mx = (sx + ex) / 2;
      const my = (sy + ey) / 2 - C * fa.arcH;

      ctx.save();
      ctx.lineCap = "round";
      if (fa.kind === "flight") {
        // Golden comet multi-layer arc
        ctx.globalAlpha = fade * 0.34;
        ctx.strokeStyle = "#ffd54f";
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.78;
        ctx.strokeStyle = "#ffca28";
        ctx.lineWidth = 5.2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.96;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.4;
        ctx.setLineDash([9, 7]);
        ctx.lineDashOffset = -now * 0.08;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (fa.kind === "boost") {
        ctx.globalAlpha = fade * 0.34;
        ctx.strokeStyle = fa.color;
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.9;
        ctx.strokeStyle = "#fff59d";
        ctx.lineWidth = 3.0;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = -now * 0.07;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.globalAlpha = fade * 0.45;
        ctx.strokeStyle = fa.color;
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.82;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
      }
      ctx.restore();
    });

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
          now,
        });
      });
    });

    // 10. Impact Cross Starbursts on Kick Collision!
    state.impactFlashes = state.impactFlashes.filter((fl) => now - fl.born < fl.dur);
    state.impactFlashes.forEach((fl) => {
      const prog = (now - fl.born) / fl.dur;
      drawImpactStarburst(ctx, (fl.gx + 0.5) * C, (fl.gy + 0.5) * C, C, prog);
    });

    // 11. High-Arc Spinning Knockback Tokens Flying Back to Yard + Dizzy Ring!
    const nextKicks = [];
    state.kickAnims.forEach((k) => {
      k.elapsed += dt * speedMult;
      if (k.elapsed >= k.dur) {
        // Soft landing thump in yard
        addRipple(k.to[0], k.to[1], getDef(k.playerId).color, 0.95, { dur: 380 });
        spawnParticlesAtGrid(k.to[0], k.to[1], "#ffe082", 6, { shapes: ["circle"], speed: 1.5, life: 340 });
        return;
      }
      nextKicks.push(k);
      const tVal = Math.min(1, k.elapsed / k.dur);
      const gx = k.from[0] + (k.to[0] - k.from[0]) * tVal;
      const gy = k.from[1] + (k.to[1] - k.from[1]) * tVal;
      const arc = Math.sin(tVal * Math.PI);
      const def = getDef(k.playerId);
      const kx = (gx + 0.5) * C;
      const ky = (gy + 0.5) * C;
      const elev = arc * C * 3.1;
      const kr = C * 0.52;

      if (!prefersReducedMotion() && now - k.lastSparkMs >= 32) {
        k.lastSparkMs = now;
        pushParticle({
          x: kx + (Math.random() - 0.5) * 6,
          y: ky - elev + (Math.random() - 0.5) * 6,
          vx: (Math.random() - 0.5) * 1.1,
          vy: 0.4 + Math.random() * 0.6,
          col: Math.random() > 0.5 ? "#ff7043" : "#ffd54f",
          r: 2.3 + Math.random() * 1.6,
          born: now,
          life: 320,
          shape: "star",
          drag: 0.96,
          gravity: 0.04,
        });
      }

      drawFigurineToken(ctx, kx, ky, kr, def, {
        elevation: elev,
        rot: tVal * Math.PI * 6,
        shadowScale: Math.max(0.32, 1 - arc * 0.52),
        now,
      });
      drawDizzyHalo(ctx, kx, ky - elev - kr * 1.02, kr, now);
    });
    state.kickAnims = nextKicks;

    // 12. Real-time Radiant Motion Ribbon + Active Hopping / Flying Capybara Token!
    if (animToken) {
      const def = getDef(animToken.playerId);
      if (animToken.trail && animToken.trail.length >= 2) {
        drawMotionRibbon(ctx, animToken.trail, def, animToken.kind);
      }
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
          showBoostAura: animToken.showBoostAura,
          now,
        }
      );
    }

    // 13. Confetti, Star & Firework Streak Particles (capped <= LUDO_MAX_PARTICLES)
    state.particles = state.particles.filter((p) => now - p.born < p.life);
    state.particles.forEach((p) => {
      const drag = p.drag ?? 0.985;
      const grav = p.gravity ?? 0.08;
      p.vx *= Math.pow(drag, dtScale);
      p.vy = p.vy * Math.pow(drag, dtScale) + grav * dtScale;
      p.x += p.vx * dtScale;
      p.y += p.vy * dtScale;
      const alpha = Math.max(0, 1 - (now - p.born) / p.life);
      const rad = p.r * (0.4 + alpha * 0.65);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.col;
      if (p.shape === "star") {
        drawFourPointStar(ctx, p.x, p.y, rad * 1.45, rad * 0.5, (now - p.born) * 0.008);
      } else if (p.shape === "streak") {
        ctx.strokeStyle = p.col;
        ctx.lineWidth = Math.max(1.4, rad * 0.9);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 3.1, p.y - p.vy * 3.1);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    // 14. Floating Action Bursts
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
    state.lastFrameNow = 0;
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
    dismissUnifiedSettlement();
    clearTimers({ resetQueue: true });
    state.active = true;
    buildNewMatch(playerCount, firstPlayer);
    mountDOM();
    renderMiniDieFace(0);
    sound.playBgm("ludo");
    updateUI();
    startLoop();
    scheduleAiIfNeeded();
    if (net.mode === "online" && net.role === 0) sendSync("SYNC_FULL");
  }

  function enterAsGuest() { enter({ playerCount: 2 }); }

  function exit() {
    dismissUnifiedSettlement();
    clearTimers({ resetQueue: true });
    detachCanvasListeners();
    state.activeMove = null;
    state.kickAnims = [];
    state.ripples = [];
    state.particles = [];
    state.flightArcs = [];
    state.impactFlashes = [];
    state.burstEffects = [];
    staticBoardCanvas = null;
    staticBoardKey = "";
    tokenSpriteCache.clear();
    medallionDiskCanvas = null;
    medallionCrownCanvas = null;
    medallionCacheKey = "";
    lastSeatsSig = "";
    state.canvas = null;
    state.ctx = null;
    state.active = false;
  }

  function destroy() {
    exit();
    unsubPending();
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", handleWindowResize);
      window.removeEventListener("orientationchange", handleOrientationChange);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener("resize", handleWindowResize);
      }
    }
  }

  function applyAuthoritativeSnapshot(data) {
    if (!state.active || !data) return;
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    state.playerCount = data.playerCount || 2;
    if (Array.isArray(data.players)) {
      state.players = data.players.map((p) => ({ id: p.id, isAi: !!p.isAi, tokens: [...p.tokens] }));
    }
    state.turnIdx = typeof data.turnIdx === "number" ? data.turnIdx : 0;
    state.phase = data.phase || "ROLL";
    state.diceVal = data.diceVal || 0;
    state.consecutiveSixes = data.consecutiveSixes || 0;
    state.validTokenIds = Array.isArray(data.validTokenIds) ? [...data.validTokenIds] : [];
    state.statusText = data.statusText || "";
    const prevWinner = state.winnerId;
    state.winnerId = typeof data.winnerId === "number" ? data.winnerId : null;
    if (state.winnerId === null) {
      if (prevWinner !== null) {
        dismissUnifiedSettlement();
        resetMatchStats();
      }
      state.resultRecorded = false;
      state.coronationShown = false;
    }
    state.activeMove = null;
    renderMiniDieFace(state.diceVal);
    updateUI();
    if (!state.rafId) startLoop();
    if (data.extra?.toast) ui.showToast(data.extra.toast);
    if (state.winnerId !== null) {
      recordWinOnce(state.winnerId);
      launchVictoryCoronation(state.winnerId, sessionGen);
    } else {
      scheduleAiIfNeeded();
    }
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "ludo" || !state.active) return;
    const msgId = data._mid || null;
    const gen = sessionGen;

    const runWhenReady = async (fn) => {
      if (!state.active || gen !== sessionGen) return;
      if (activeAnimCount > 0) {
        waitingRemoteCount += 1;
        fastForwardActiveAnims();
        try {
          const ok = await waitForActiveAnimIdle(gen);
          if (!ok || !state.active || gen !== sessionGen) return;
        } finally {
          waitingRemoteCount = Math.max(0, waitingRemoteCount - 1);
        }
      }
      if (!state.active || gen !== sessionGen) return;
      await fn();
    };

    if (data.eventType === "LUDO_ROLL" && data.extra?.roll) {
      syncQueue.enqueue(
        () => runWhenReady(async () => {
          if (state.winnerId !== null) return;
          if (typeof data.turnIdx === "number" && data.turnIdx >= 0 && data.turnIdx < state.players.length) {
            state.turnIdx = data.turnIdx;
          }
          // Never drop remote LUDO_ROLL due to transitional phase mismatch
          state.phase = "ROLL";
          state.validTokenIds = [];
          await rollDice(true, data.extra.roll);
        }),
        { id: msgId }
      );
      return;
    }

    if (data.eventType === "LUDO_MOVE" && typeof data.extra?.tokenIdx === "number") {
      syncQueue.enqueue(
        () => runWhenReady(async () => {
          if (state.winnerId !== null) return;
          if (typeof data.turnIdx === "number" && data.turnIdx >= 0 && data.turnIdx < state.players.length) {
            state.turnIdx = data.turnIdx;
          }
          if (data.extra.roll) state.diceVal = data.extra.roll;
          const cur = getActivePlayer();
          if (cur) state.validTokenIds = computeValidTokens(cur, state.diceVal);
          if (cur && state.validTokenIds.includes(data.extra.tokenIdx) && !state.activeMove) {
            await executeMove(data.extra.tokenIdx, true);
          } else {
            applyAuthoritativeSnapshot(data);
          }
        }),
        { id: msgId }
      );
      return;
    }

    // Full authoritative sync (SYNC_FULL / LUDO_SYNC): queued & coalesced without interrupting active flight
    syncQueue.enqueue(
      () => runWhenReady(async () => {
        applyAuthoritativeSnapshot(data);
      }),
      { id: msgId, coalescingKey: "SYNC_FULL" }
    );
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
