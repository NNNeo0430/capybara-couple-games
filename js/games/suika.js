// Capybara Suika Merge Battle (合成大水豚 • Ghép Capybara Khổng Lồ Wave 2)
// 10 Colab Blind-Box Spheres, 3D Crystal Showcase Jar, 2nd-Order Jelly Squash & Bounce Physics Feel,
// Multi-Layer Juice Droplet & 4-Point Star Bursts, Evolution Radial Flash, Danger Ring Gauge,
// Incremental HUD DOM Updates & Non-Blocking Online Sync Queue!
import { t, tShort, prefersReducedMotion } from "../i18n.js?v=23";
import { createSafeStorage } from "../core/rules.js?v=23";
import { createAnimationSyncQueue } from "../core/sync_queue.js?v=23";
import { sound } from "../audio.js?v=23";
import { net } from "../network.js?v=23";
import { getSkinSrc, getArcadeImg, getArcadeImgSrc } from "../skins.js?v=23";
import {
  celebrateVictory,
  showUnifiedSettlement,
  dismissUnifiedSettlement,
  spawnFloatingBadge,
} from "../fx.js?v=23";

function suikaRoundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const [tl, tr, br, bl] = Array.isArray(r) ? r : [r, r, r, r];
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function drawStar4(ctx, cx, cy, outerR, innerR) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = (i * Math.PI) / 4;
    const px = cx + Math.cos(ang) * r;
    const py = cy + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function smoothCos(u) {
  const c = Math.max(0, Math.min(1, u));
  return 0.5 - 0.5 * Math.cos(c * Math.PI);
}

// Pure-visual jelly overshoot curve for merged balls: 1.28 -> 0.92 -> 1.035 -> 1.0
function computeMergeBirthScale(ageSec, reduced) {
  if (reduced) {
    const u = Math.min(1, ageSec / 0.18);
    return 1.12 - 0.12 * smoothCos(u);
  }
  const dur = 0.38;
  const u = Math.min(1, ageSec / dur);
  if (u < 0.44) {
    return 1.28 - 0.36 * smoothCos(u / 0.44);
  }
  if (u < 0.78) {
    return 0.92 + 0.115 * smoothCos((u - 0.44) / 0.34);
  }
  return 1.035 - 0.035 * smoothCos((u - 0.78) / 0.22);
}

function computeDropBirthScale(ageSec, isGarbage, reduced) {
  const peak = isGarbage ? 1.24 : 1.1;
  const dur = reduced ? 0.12 : isGarbage ? 0.26 : 0.18;
  const u = Math.min(1, ageSec / dur);
  return peak - (peak - 1.0) * smoothCos(u);
}

const SUIKA_W = 360;
const SUIKA_H = 500;
const SUIKA_JAR_L = 18;
const SUIKA_JAR_R = 342;
const SUIKA_JAR_B = 478;
const SUIKA_DANGER_Y = 92;
const SUIKA_DROP_Y = 46;
const SUIKA_RACE_SECONDS = 180;
const SUIKA_OVERFLOW_LIMIT = 2.8;
const SUIKA_SETTLE_GRACE_MS = 1300;
const SUIKA_NEAR_DANGER_PX = 42;

const MAX_PARTICLES = 96;
const MAX_SHOCKWAVES = 20;
const MAX_EVOLVE_FLASHES = 6;
const MAX_POPUPS = 16;

const SUIKA_TIERS = [
  { tier: 0, r: 16, pts: 2,   img: "suika_0", col: "#5c6bc0", emoji: "🫐", zh: "蓝莓豆",   vi: "Việt quất" },
  { tier: 1, r: 21, pts: 4,   img: "suika_1", col: "#e53935", emoji: "🍒", zh: "红樱桃",   vi: "Cherry" },
  { tier: 2, r: 26, pts: 8,   img: "suika_2", col: "#fb8c00", emoji: "🍊", zh: "迷你橘",   vi: "Quýt nhỏ" },
  { tier: 3, r: 32, pts: 14,  img: "suika_3", col: "#fdd835", emoji: "🍋", zh: "蜜柠檬",   vi: "Chanh vàng" },
  { tier: 4, r: 38, pts: 22,  img: "suika_4", col: "#66bb6a", emoji: "🥝", zh: "猕猴桃",   vi: "Kiwi" },
  { tier: 5, r: 45, pts: 36,  img: "suika_5", col: "#f48fb1", emoji: "🍑", zh: "水蜜桃",   vi: "Đào hồng" },
  { tier: 6, r: 52, pts: 54,  img: "suika_6", col: "#8d6e63", emoji: "🥥", zh: "椰子奶冻", vi: "Dừa tươi" },
  { tier: 7, r: 60, pts: 80,  img: "suika_7", col: "#c68b59", emoji: "🐾", zh: "幼豚宝宝", vi: "Capy con" },
  { tier: 8, r: 69, pts: 120, img: "suika_8", col: "#a46635", emoji: "🛁", zh: "温泉水豚", vi: "Capy Onsen" },
  { tier: 9, r: 79, pts: 240, img: "suika_9", col: "#ffb300", emoji: "👑", zh: "金冠豚王", vi: "Vua Capy" },
];

const SUIKA_TIER_JUICE = [
  { main: "#5c6bc0", light: "#c5cae9", deep: "#303f9f" },
  { main: "#e53935", light: "#ffcdd2", deep: "#b71c1c" },
  { main: "#fb8c00", light: "#ffe0b2", deep: "#e65100" },
  { main: "#fdd835", light: "#fff9c4", deep: "#f9a825" },
  { main: "#66bb6a", light: "#c8e6c9", deep: "#2e7d32" },
  { main: "#f48fb1", light: "#fce4ec", deep: "#d81b60" },
  { main: "#8d6e63", light: "#fff8e1", deep: "#5d4037" },
  { main: "#c68b59", light: "#ffe0b2", deep: "#8d5524" },
  { main: "#a46635", light: "#ffecb3", deep: "#6d3b1e" },
  { main: "#ffb300", light: "#fff8e1", deep: "#ff6f00" },
];

const SUIKA_BEST_STORAGE_KEY = "capy_suika_best_v10";
const suikaStorage = createSafeStorage();

export function createSuikaEngine(ui) {
  const syncQueue = createAnimationSyncQueue({ maxQueue: 24, maxSeen: 200 });
  const pendingTimers = new Set();
  let sessionGen = 0;
  let windowListenersAttached = false;

  const state = {
    active: false,
    mode: "race",
    balls: [],
    nextId: 1,
    score: 0,
    bestScore: 0,
    runStartBest: 0,
    maxTier: 0,
    curTier: 0,
    nextTier: 1,
    aimX: SUIKA_W / 2,
    dragging: false,
    canDropAt: 0,
    comboCount: 0,
    maxCombo: 1,
    kingCount: 0,
    lastMergeAt: 0,
    attacksSent: 0,
    overflowSec: 0,
    dangerApproach: 0,
    dangerLevel: 0,
    gameOver: false,
    timeLeft: SUIKA_RACE_SECONDS,
    endAtMs: 0,

    oppScore: 0,
    oppMaxTier: 0,
    oppOver: false,

    // Rich pure-visual FX arrays (strictly capped, zero canvas blur)
    particles: [],
    shockwaves: [],
    evolveFlashes: [],
    popups: [],
    sunMotes: [],
    dropPulse: null,
    screenFlash: null,
    shakeUntil: 0,
    shakeDur: 260,
    shakePower: 0,

    canvas: null,
    ctx: null,
    rafId: null,
    syncTimer: null,
    orientTimer: null,
    activePointerId: null,
    lastTickNow: 0,
  };

  // Incremental HUD DOM cache (avoids rewriting 12 <img> via innerHTML every 0.5s!)
  const dom = {
    stage: null,
    boardWrap: null,
    hud: null,
    evoStrip: null,
    comboChip: null,
    leftCard: null,
    leftImg: null,
    leftName: null,
    leftScore: null,
    timerPill: null,
    rightCard: null,
    rightImg: null,
    rightName: null,
    rightScore: null,
    dropBtn: null,
    restartBtn: null,
    chatBtn: null,
    evoIcons: [],
    scorePopToggle: false,
    comboPopToggle: false,
    glintToggle: false,
    comboHideTimer: null,
    lastScore: -1,
    lastLeftSrc: "",
    lastLeftAlt: "",
    lastLeftName: "",
    lastLeftScore: "",
    lastRightSrc: "",
    lastRightAlt: "",
    lastRightName: "",
    lastRightScore: "",
    lastTimerText: "",
    lastTimerUrgent: false,
    lastLeftLead: false,
    lastRightLead: false,
    lastMaxTier: -1,
    lastEvoLangKey: "",
    lastDangerLevel: 0,
    lastDropText: "",
    lastRestartText: "",
    lastRestartAria: "",
    lastChatAria: "",
  };

  state.bestScore = Number(suikaStorage.readString(SUIKA_BEST_STORAGE_KEY, "0")) || 0;
  state.runStartBest = state.bestScore;

  function later(fn, ms, gen = sessionGen) {
    const tid = setTimeout(() => {
      pendingTimers.delete(tid);
      if (gen !== sessionGen) return;
      fn();
    }, ms);
    pendingTimers.add(tid);
    return tid;
  }

  function clearPendingTimers() {
    pendingTimers.forEach((tid) => clearTimeout(tid));
    pendingTimers.clear();
    if (dom.comboHideTimer) {
      clearTimeout(dom.comboHideTimer);
      dom.comboHideTimer = null;
    }
  }

  function clearLoops() {
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    if (state.syncTimer) { clearInterval(state.syncTimer); state.syncTimer = null; }
    if (state.orientTimer) { clearTimeout(state.orientTimer); state.orientTimer = null; }
    clearPendingTimers();
  }

  function resetDomCache() {
    dom.stage = null;
    dom.boardWrap = null;
    dom.hud = null;
    dom.evoStrip = null;
    dom.comboChip = null;
    dom.leftCard = null;
    dom.leftImg = null;
    dom.leftName = null;
    dom.leftScore = null;
    dom.timerPill = null;
    dom.rightCard = null;
    dom.rightImg = null;
    dom.rightName = null;
    dom.rightScore = null;
    dom.dropBtn = null;
    dom.restartBtn = null;
    dom.chatBtn = null;
    dom.evoIcons = [];
    dom.lastScore = -1;
    dom.lastLeftSrc = "";
    dom.lastLeftAlt = "";
    dom.lastLeftName = "";
    dom.lastLeftScore = "";
    dom.lastRightSrc = "";
    dom.lastRightAlt = "";
    dom.lastRightName = "";
    dom.lastRightScore = "";
    dom.lastTimerText = "";
    dom.lastTimerUrgent = false;
    dom.lastLeftLead = false;
    dom.lastRightLead = false;
    dom.lastMaxTier = -1;
    dom.lastEvoLangKey = "";
    dom.lastDangerLevel = 0;
    dom.lastDropText = "";
    dom.lastRestartText = "";
    dom.lastRestartAria = "";
    dom.lastChatAria = "";
  }

  function initSunMotes() {
    state.sunMotes = Array.from({ length: 14 }, () => ({
      x: Math.random() * SUIKA_W,
      y: Math.random() * SUIKA_H,
      r: 1.5 + Math.random() * 2.8,
      vy: -0.14 - Math.random() * 0.2,
      phase: Math.random() * Math.PI * 2,
    }));
  }

  function pickRandomSpawnTier() {
    const maxPool = state.score > 160 ? 4 : 3;
    const weights = [30, 28, 22, 14, 6].slice(0, maxPool + 1);
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) return i;
    }
    return 0;
  }

  function pushParticle(p) {
    if (state.particles.length >= MAX_PARTICLES) {
      state.particles.shift();
    }
    state.particles.push(p);
  }

  function pushShockwave(sw) {
    if (state.shockwaves.length >= MAX_SHOCKWAVES) {
      state.shockwaves.shift();
    }
    state.shockwaves.push(sw);
  }

  function pushEvolveFlash(ef) {
    if (state.evolveFlashes.length >= MAX_EVOLVE_FLASHES) {
      state.evolveFlashes.shift();
    }
    state.evolveFlashes.push(ef);
  }

  function pushPopup(pop) {
    if (state.popups.length >= MAX_POPUPS) {
      state.popups.shift();
    }
    state.popups.push(pop);
  }

  function hideComboChip() {
    if (dom.comboHideTimer) {
      clearTimeout(dom.comboHideTimer);
      dom.comboHideTimer = null;
    }
    if (dom.comboChip) {
      dom.comboChip.classList.remove("show", "pop-a", "pop-b", "tier-2", "tier-3", "tier-4");
    }
  }

  function syncDangerClass(level) {
    if (level === dom.lastDangerLevel) return;
    dom.lastDangerLevel = level;
    if (!dom.boardWrap) return;
    dom.boardWrap.classList.toggle("suika-danger-near", level === 1);
    dom.boardWrap.classList.toggle("suika-danger-active", level === 2);
  }

  function resetRun(mode = state.mode, { resetQueue = false } = {}) {
    sessionGen += 1;
    clearPendingTimers();
    dismissUnifiedSettlement();
    if (resetQueue) syncQueue.reset();

    state.mode = mode === "endless" ? "endless" : "race";
    state.balls = [];
    state.nextId = 1;
    state.score = 0;
    state.runStartBest = state.bestScore;
    state.maxTier = 0;
    state.curTier = pickRandomSpawnTier();
    state.nextTier = pickRandomSpawnTier();
    state.aimX = SUIKA_W / 2;
    state.dragging = false;
    state.activePointerId = null;
    state.canDropAt = 0;
    state.comboCount = 0;
    state.maxCombo = 1;
    state.kingCount = 0;
    state.lastMergeAt = 0;
    state.attacksSent = 0;
    state.overflowSec = 0;
    state.dangerApproach = 0;
    state.dangerLevel = 0;
    state.gameOver = false;
    state.timeLeft = SUIKA_RACE_SECONDS;
    state.endAtMs = Date.now() + SUIKA_RACE_SECONDS * 1000;
    state.oppScore = 0;
    state.oppMaxTier = 0;
    state.oppOver = false;

    state.particles = [];
    state.shockwaves = [];
    state.evolveFlashes = [];
    state.popups = [];
    state.dropPulse = null;
    state.screenFlash = null;
    state.shakeUntil = 0;
    state.shakeDur = 260;
    state.shakePower = 0;
    state.lastTickNow = performance.now();

    dom.lastScore = 0;
    dom.lastMaxTier = -1;
    hideComboChip();
    syncDangerClass(0);
    dom.leftCard?.classList.remove("suika-score-pop-a", "suika-score-pop-b", "suika-lead");
    dom.rightCard?.classList.remove("suika-lead");
    dom.evoStrip?.classList.remove("suika-evo-glint-a", "suika-evo-glint-b");
    dom.lastLeftLead = false;
    dom.lastRightLead = false;
    dom.evoIcons.forEach((ico) => ico.classList.remove("suika-just-evolved"));
  }

  function spawnBall(tier, x, y, { isGarbage = false, birthMode = "drop" } = {}) {
    const spec = SUIKA_TIERS[tier] || SUIKA_TIERS[0];
    const clampedX = Math.max(SUIKA_JAR_L + spec.r + 2, Math.min(SUIKA_JAR_R - spec.r - 2, x));
    const resolvedBirth = isGarbage ? "garbage" : birthMode;
    const reduced = prefersReducedMotion();
    const initScale =
      resolvedBirth === "merge"
        ? computeMergeBirthScale(0, reduced)
        : computeDropBirthScale(0, isGarbage, reduced);

    state.balls.push({
      id: state.nextId++,
      tier,
      r: spec.r,
      x: clampedX,
      y,
      vx: (Math.random() - 0.5) * 0.4,
      vy: 0.4,
      angle: 0,
      vAngle: (Math.random() - 0.5) * 0.04,
      born: performance.now(),
      birthMode: resolvedBirth,
      birthAge: 0,
      popScale: initScale,
      // Pure visual 2nd-order spring squash & stretch state (0 physics rule impact)
      squash: 0,
      squashVel: 0,
      squashAngle: 0,
      squashX: 1,
      squashY: 1,
      impactFlash: resolvedBirth === "merge" ? 0.55 : 0,
      lastImpactFx: 0,
      overDanger: false,
      isGarbage,
      merged: false,
    });
  }

  function applyBallSquash(ball, amount, impactAngle, flashMul = 1) {
    if (!ball) return;
    const scaleFactor = prefersReducedMotion() ? 0.35 : 1;
    const clamped = Math.min(0.15, Math.max(0, amount)) * scaleFactor;
    if (clamped < 0.012) return;
    ball.squashAngle = impactAngle;
    ball.squash = Math.min(0.16, Math.max(ball.squash, clamped * 0.72));
    ball.squashVel = Math.min(2.8, Math.max(ball.squashVel, clamped * 6.5));
    ball.impactFlash = Math.min(0.9, Math.max(ball.impactFlash, clamped * 5.2 * flashMul));
  }

  function spawnImpactSplash(x, y, nx, ny, col, strength, now) {
    if (prefersReducedMotion()) return;
    const clampedStr = Math.min(1, Math.max(0.2, strength));
    pushShockwave({
      x,
      y,
      col: "#fffdf5",
      r0: 3,
      r1: 11 + clampedStr * 12,
      born: now,
      dur: 210,
      lineW: 2.2,
      fillAlpha: 0.14,
    });

    const baseAng = Math.atan2(ny, nx);
    const cnt = clampedStr > 0.65 ? 4 : 3;
    for (let i = 0; i < cnt; i++) {
      const spread = ((i / Math.max(1, cnt - 1)) - 0.5) * 1.9 + (Math.random() - 0.5) * 0.3;
      const ang = baseAng + spread;
      const spd = 1.0 + clampedStr * 1.6 + Math.random() * 0.9;
      pushParticle({
        kind: "dust",
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.35,
        col: i % 2 === 0 ? "#fff9eb" : col,
        r: 1.6 + Math.random() * 1.4,
        rot: ang,
        vRot: 0,
        born: now,
        life: 240 + Math.random() * 110,
      });
    }
  }

  function getComboColor(combo) {
    if (combo >= 4) return "#e91e63";
    if (combo === 3) return "#ff5252";
    return "#ff8f00";
  }

  function triggerComboChip(combo) {
    if (!dom.comboChip || combo < 2) return;
    const tierCls = combo >= 4 ? "tier-4" : combo === 3 ? "tier-3" : "tier-2";
    dom.comboChip.textContent = `🔥 COMBO ×${combo} · ${tShort("连消", "Chuỗi")}`;
    dom.comboChip.classList.remove("tier-2", "tier-3", "tier-4", "pop-a", "pop-b");
    dom.comboPopToggle = !dom.comboPopToggle;
    dom.comboChip.classList.add("show", tierCls, dom.comboPopToggle ? "pop-a" : "pop-b");

    if (dom.comboHideTimer) clearTimeout(dom.comboHideTimer);
    const gen = sessionGen;
    dom.comboHideTimer = setTimeout(() => {
      dom.comboHideTimer = null;
      if (gen !== sessionGen) return;
      hideComboChip();
    }, 1550);
  }

  function triggerEvolutionDomFx(tier, { isKing = false, isDoubleKing = false } = {}) {
    const spec = SUIKA_TIERS[tier] || SUIKA_TIERS[SUIKA_TIERS.length - 1];
    const ico = dom.evoIcons[tier];
    if (ico) {
      ico.classList.remove("suika-just-evolved");
      ico.classList.add("unlocked", "suika-just-evolved");
      later(() => {
        if (dom.evoIcons[tier]) dom.evoIcons[tier].classList.remove("suika-just-evolved");
      }, 780);
    }

    if (dom.evoStrip && !prefersReducedMotion()) {
      dom.evoStrip.classList.remove("suika-evo-glint-a", "suika-evo-glint-b");
      dom.glintToggle = !dom.glintToggle;
      dom.evoStrip.classList.add(dom.glintToggle ? "suika-evo-glint-a" : "suika-evo-glint-b");
    }

    if (dom.boardWrap) {
      const badgeText = isDoubleKing
        ? t("👑 双王大满贯！", "👑 Song Vương Vĩ Đại!")
        : isKing
          ? t("👑 大水豚诞生！", "👑 Capybara Vua!")
          : `${t("✨ 进化成功！", "✨ Tiến hóa!")} ${spec.emoji} ${tShort(spec.zh, spec.vi)}`;
      spawnFloatingBadge(dom.boardWrap, {
        x: "50%",
        y: isKing || isDoubleKing ? "24%" : "29%",
        text: badgeText,
        color: isKing || isDoubleKing ? "#ffb300" : spec.col,
        scale: isKing || isDoubleKing ? 1.24 : 1.08,
      });
    }
  }

  function addBurst(
    x,
    y,
    col,
    text,
    radius = 36,
    { isBig = false, tier = null, combo = 1, evolve = false, isKing = false } = {}
  ) {
    const now = performance.now();
    const reduced = prefersReducedMotion();
    const palette =
      tier !== null && SUIKA_TIER_JUICE[tier]
        ? SUIKA_TIER_JUICE[tier]
        : { main: col, light: "#fff59d", deep: col };

    // 1. Double-layer expanding jelly shockwave rings
    pushShockwave({
      x,
      y,
      col: palette.main,
      r0: radius * 0.34,
      r1: radius * (isKing ? 2.85 : isBig ? 2.45 : 1.92),
      born: now,
      dur: isKing ? 620 : isBig ? 520 : 400,
      lineW: isKing ? 5.6 : isBig ? 4.8 : 3.8,
      fillAlpha: reduced ? 0.1 : isKing ? 0.34 : isBig ? 0.26 : 0.18,
    });

    pushShockwave({
      x,
      y,
      col: isBig || isKing ? "#fff59d" : palette.light,
      r0: radius * 0.22,
      r1: radius * (isKing ? 2.0 : isBig ? 1.72 : 1.38),
      born: now + (reduced ? 25 : 55),
      dur: isKing ? 520 : isBig ? 440 : 330,
      lineW: isBig ? 3.2 : 2.4,
      fillAlpha: 0,
    });

    // 2. Multi-layer velocity-stretched juice droplets + 4-point sparkles + short flash rays
    const comboBoost = Math.min(4, Math.max(0, combo - 1));
    const dropletCount = reduced ? 5 : (isKing ? 18 : isBig ? 14 : 9) + comboBoost;
    for (let i = 0; i < dropletCount; i++) {
      const ang = (i / dropletCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
      const spd = (isKing ? 3.2 : isBig ? 2.5 : 1.8) + Math.random() * (isBig ? 3.2 : 2.4);
      const dropCol = i % 4 === 0 ? palette.light : i % 3 === 0 ? palette.deep : palette.main;
      pushParticle({
        kind: "droplet",
        x: x + Math.cos(ang) * radius * 0.18,
        y: y + Math.sin(ang) * radius * 0.18,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (reduced ? 0.4 : 1.15),
        col: dropCol,
        r: (isKing ? 3.8 : isBig ? 3.2 : 2.5) + Math.random() * 2.4,
        rot: ang,
        vRot: 0,
        born: now,
        life: (reduced ? 360 : 540) + Math.random() * 220,
      });
    }

    const starCount = reduced ? 3 : (isKing ? 12 : isBig ? 8 : 4) + Math.min(3, comboBoost);
    for (let i = 0; i < starCount; i++) {
      const ang = (i / starCount) * Math.PI * 2 + Math.random() * 0.5;
      const spd = (isKing ? 2.4 : isBig ? 1.9 : 1.3) + Math.random() * 2.2;
      pushParticle({
        kind: "star",
        x: x + Math.cos(ang) * radius * 0.25,
        y: y + Math.sin(ang) * radius * 0.25,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.85,
        col: i % 2 === 0 ? "#fffdf0" : isKing || combo >= 3 ? "#ffd54f" : palette.light,
        r: (isKing ? 6.2 : isBig ? 5.2 : 4.0) + Math.random() * 2.4,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.16,
        born: now,
        life: (reduced ? 380 : 620) + Math.random() * 240,
      });
    }

    if (!reduced) {
      const rayCount = isKing ? 10 : isBig ? 7 : 4;
      for (let i = 0; i < rayCount; i++) {
        const ang = (i / rayCount) * Math.PI * 2 + Math.random() * 0.25;
        const spd = 2.8 + Math.random() * 2.4;
        pushParticle({
          kind: "ray",
          x: x + Math.cos(ang) * radius * 0.22,
          y: y + Math.sin(ang) * radius * 0.22,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          col: i % 2 === 0 ? "#fff9d2" : palette.light,
          r: isKing ? 14 : isBig ? 11 : 8,
          rot: ang,
          vRot: 0,
          born: now,
          life: 210 + Math.random() * 90,
        });
      }
    }

    // 3. Evolution radial light beams + gentle warm flash wash + micro-shake
    if (evolve) {
      pushEvolveFlash({
        x,
        y,
        r: radius,
        col: palette.main,
        glowCol: isKing ? "#ffd54f" : palette.light,
        born: now,
        dur: reduced ? 520 : isKing ? 1040 : 760,
        rays: isKing ? 12 : 8,
        isKing,
      });
      if (!reduced) {
        state.screenFlash = {
          born: now,
          dur: isKing ? 380 : 280,
          maxAlpha: isKing ? 0.22 : 0.13,
          col: isKing ? "#fff8d6" : "#fffdf4",
        };
        state.shakeDur = isKing ? 320 : 220;
        state.shakeUntil = now + state.shakeDur;
        state.shakePower = isKing ? 5.0 : 3.2;
      }
    } else if (isBig && !reduced) {
      state.shakeDur = 220;
      state.shakeUntil = now + 220;
      state.shakePower = 3.2;
    }

    // 4. Score popup + escalating colorful COMBO x2/x3/xN popup
    const clampedX = Math.max(SUIKA_JAR_L + 46, Math.min(SUIKA_JAR_R - 46, x));
    if (text) {
      pushPopup({
        x: clampedX,
        y,
        text,
        col: isKing ? "#f57f17" : palette.deep,
        strokeCol: "#ffffff",
        big: isBig || isKing,
        scaleMul: isKing ? 1.18 : isBig ? 1.08 : 1.0,
        born: now,
        dur: isKing ? 1220 : 1020,
      });
    }
    if (combo >= 2) {
      const cScale = Math.min(1.42, 1.1 + (combo - 2) * 0.11);
      pushPopup({
        x: clampedX,
        y: Math.max(SUIKA_DANGER_Y + 10, y - 24),
        text: `🔥 COMBO ×${combo}!`,
        col: getComboColor(combo),
        strokeCol: combo >= 4 ? "#fff8e1" : "#ffffff",
        big: true,
        scaleMul: cScale,
        born: now,
        dur: 1120,
      });
    }
  }

  function dropCurrentBall() {
    if (!state.active || state.gameOver) return;
    const now = performance.now();
    if (now < state.canDropAt) return;
    state.canDropAt = now + 410;

    const dropTier = state.curTier;
    const spec = SUIKA_TIERS[dropTier] || SUIKA_TIERS[0];
    const clampedX = Math.max(SUIKA_JAR_L + spec.r + 2, Math.min(SUIKA_JAR_R - spec.r - 2, state.aimX));

    spawnBall(dropTier, clampedX, SUIKA_DROP_Y, { birthMode: "drop" });
    state.dropPulse = {
      x: clampedX,
      y: SUIKA_DROP_Y,
      r: spec.r,
      col: spec.col,
      born: now,
      dur: prefersReducedMotion() ? 160 : 290,
    };
    sound.playSuikaDrop(dropTier);

    state.curTier = state.nextTier;
    state.nextTier = pickRandomSpawnTier();
    updateHud();
  }

  function sendTelemetry() {
    if (net.mode !== "online" || !state.active) return;
    net.send({
      gameType: "suika",
      eventType: "SUIKA_TICK",
      score: state.score,
      maxTier: state.maxTier,
      over: state.gameOver,
      mode: state.mode,
    });
  }

  function fireGarbageAttack(reason) {
    state.attacksSent += 1;
    if (net.mode === "online") {
      net.send({
        gameType: "suika",
        eventType: "SUIKA_ATTACK",
        reason,
        score: state.score,
        maxTier: state.maxTier,
      });
      ui.showToast(t("😈 触发连击！向对方空投 1 颗捣蛋小橘子！", "😈 Combo! Ném 1 trái quýt phá đám sang đối phương!"));
    }
  }

  function finishGame(reason) {
    if (state.gameOver) return;
    state.gameOver = true;
    const gen = sessionGen;
    const isNewRecord = state.score > state.runStartBest && state.score > 0;

    if (state.score > state.bestScore) {
      state.bestScore = state.score;
      suikaStorage.writeString(SUIKA_BEST_STORAGE_KEY, String(state.bestScore));
    }
    sound.playWin();
    sendTelemetry();
    syncDangerClass(0);
    hideComboChip();
    updateHud();

    const myRole = net.mode === "online" && net.role === 1 ? 1 : 0;
    const oppRole = 1 - myRole;
    const myName = myRole === 1 ? tShort("噜妹", "Lumei") : tShort("噜噜", "Lulu");
    const oppName = oppRole === 1 ? tShort("噜妹", "Lumei") : tShort("噜噜", "Lulu");
    const topSpec = SUIKA_TIERS[state.maxTier] || SUIKA_TIERS[0];

    const isOnline = net.mode === "online";
    const luluScore = isOnline && net.role === 1 ? state.oppScore : state.score;
    const lumeiScore = isOnline ? (net.role === 1 ? state.score : state.oppScore) : 0;
    const suikaWinner = isOnline
      ? luluScore > lumeiScore
        ? 0
        : lumeiScore > luluScore
          ? 1
          : -1
      : null;

    ui.recordResult?.({
      game: "suika",
      winner: suikaWinner,
      scores: isOnline ? [luluScore, lumeiScore] : [state.score],
      isAi: false,
      meta: {
        score: state.score,
        oppScore: state.oppScore,
        maxTier: state.maxTier,
        maxCombo: state.maxCombo,
        mode: state.mode,
        reason,
        perfect: state.score >= 1500,
        summaryZh: isOnline
          ? `联机竞速 ${luluScore}:${lumeiScore} · ${topSpec.emoji}${topSpec.zh}`
          : `得分 ${state.score.toLocaleString()} 分 · ${topSpec.emoji}${topSpec.zh}`,
        summaryVi: isOnline
          ? `Đua Online ${luluScore}:${lumeiScore} · ${topSpec.emoji}${topSpec.vi}`
          : `Điểm ${state.score.toLocaleString()} · ${topSpec.emoji}${topSpec.vi}`,
      },
    });

    let title =
      reason === "time"
        ? t("⏱️ 3 分钟竞速时间到！", "⏱️ Hết giờ đua 3 phút!")
        : t("🍊 罐子装满溢出啦！", "🍊 Hũ đã đầy tràn rồi!");
    let desc = t(
      `${myName} 最终得分：${state.score} 分（最高合成：${topSpec.emoji} ${topSpec.zh}，最大连消 ×${state.maxCombo}）\n历史最高纪录：${state.bestScore} 分`,
      `${myName}: ${state.score} điểm (Cao nhất: ${topSpec.emoji} ${topSpec.vi}, Combo ×${state.maxCombo})\nKỷ lục: ${state.bestScore}`
    );

    let winnerAvatar = getSkinSrc(myRole);
    let winnerName = myName;
    let settleBadge = isNewRecord ? "👑" : state.maxTier >= 7 ? "🌟" : topSpec.emoji;
    let accentColor = isNewRecord ? "#ffb300" : "#ff8f00";
    let settleSubtitle =
      isNewRecord
        ? t("🎉 刷新个人历史最高分纪录！", "🎉 Phá kỷ lục điểm cao mới!")
        : reason === "time"
          ? t("3 分钟柑橘咖啡馆竞速圆满结束！", "Chặng đua 3 phút đã khép lại!")
          : t("满满一罐软萌水果水豚！", "Hũ Capybara trái cây siêu đầy ắp!");
    let celebrateIntensity = isNewRecord || state.maxTier >= 8 ? "grand" : "normal";

    if (isOnline) {
      if (state.score > state.oppScore) {
        title = t(`🏆 ${myName} 领先获胜！`, `🏆 ${myName} chiến thắng!`);
        winnerAvatar = getSkinSrc(myRole);
        winnerName = myName;
        settleBadge = "👑";
        accentColor = myRole === 0 ? "#ff8f00" : "#ec407a";
        settleSubtitle = t("联机竞速分数领先，完美夺冠！", "Dẫn điểm trận đua Online, vô địch!");
        celebrateIntensity = "grand";
      } else if (state.score < state.oppScore) {
        title = t(`💖 ${oppName} 分数更高！`, `💖 ${oppName} điểm cao hơn!`);
        winnerAvatar = getSkinSrc(oppRole);
        winnerName = oppName;
        settleBadge = "👑";
        accentColor = oppRole === 0 ? "#ff8f00" : "#ec407a";
        settleSubtitle = t("对手这局手感火热，再来一局反超！", "Đối phương ghi điểm quá đỉnh, tái đấu nhé!");
        celebrateIntensity = "normal";
      } else {
        title = t("🤝 难分高下，同分平局！", "🤝 Hòa điểm!");
        winnerAvatar = getSkinSrc(myRole);
        winnerName = `${myName} & ${oppName}`;
        settleBadge = "🤝";
        accentColor = "#ffca28";
        settleSubtitle = t("势均力敌的甜蜜平局！", "Trận hòa siêu cân sức!");
        celebrateIntensity = "normal";
      }
      desc += `\n${oppName}: ${state.oppScore} ${tShort("分", "điểm")}`;
    } else if (isNewRecord) {
      title = t("👑 刷新最高纪录！", "👑 Kỷ lục mới!");
    }

    celebrateVictory({
      title,
      color: accentColor,
      intensity: celebrateIntensity,
    });

    const openResultModal = () => {
      if (!state.active || gen !== sessionGen || !state.gameOver) return;
      ui.openModal({
        ribbon: t("🍉 合成大水豚结算", "🍉 Kết quả Ghép Capybara"),
        icon: topSpec.emoji,
        title,
        desc,
        celebrate: { color: accentColor, intensity: "light" },
        buttons: [
          {
            text: t("🔄 再来一局", "🔄 Chơi lại"),
            cls: "m-btn-green",
            onClick: () => {
              ui.closeModal();
              resetRun(state.mode, { resetQueue: true });
              updateHud();
              if (net.mode === "online") {
                net.send({ gameType: "suika", eventType: "SUIKA_RESTART", mode: state.mode });
              }
            },
          },
          {
            text: t("🏠 返回大厅", "🏠 Về sảnh"),
            cls: "m-btn-gray",
            onClick: () => {
              ui.closeModal();
              ui.backToLobby();
            },
          },
        ],
      });
    };

    const settleStats = [
      {
        labelZh: "⭐ 最终得分",
        labelVi: "⭐ Điểm cuối",
        value: isOnline
          ? `${state.score.toLocaleString()} : ${state.oppScore.toLocaleString()}`
          : state.score.toLocaleString(),
        highlight: true,
      },
      {
        labelZh: "🐾 最高等级",
        labelVi: "🐾 Cấp cao nhất",
        value: `${topSpec.emoji} ${tShort(topSpec.zh, topSpec.vi)} (Lv.${state.maxTier + 1})`,
        highlight: state.maxTier >= 7,
      },
      {
        labelZh: "🔥 最大连消",
        labelVi: "🔥 Combo tối đa",
        value: `×${Math.max(1, state.maxCombo)}`,
        highlight: state.maxCombo >= 3,
      },
      {
        labelZh: "🏆 历史最高",
        labelVi: "🏆 Kỷ lục",
        value: isNewRecord
          ? `${state.bestScore.toLocaleString()} ${tShort("✨新纪录", "✨Mới")}`
          : state.bestScore.toLocaleString(),
        highlight: isNewRecord,
      },
    ];

    const settleDelay = prefersReducedMotion() ? 70 : 240;
    later(() => {
      if (!state.active || gen !== sessionGen || !state.gameOver) return;
      void showUnifiedSettlement({
        container: dom.stage || document.getElementById("arcade-stage"),
        badge: settleBadge,
        title,
        subtitle: settleSubtitle,
        winnerAvatar,
        winnerName,
        accentColor,
        stats: settleStats,
        autoCloseMs: 3200,
        skipHint: t("轻点跳过查看结算", "Chạm để xem kết quả"),
        onClose: openResultModal,
      });
    }, settleDelay, gen);
  }

  function stepPhysics(dtSec, now) {
    if (state.gameOver) return;

    if (state.mode === "race") {
      state.timeLeft = Math.max(0, Math.ceil((state.endAtMs - Date.now()) / 1000));
      if (state.timeLeft <= 0) {
        finishGame("time");
        return;
      }
    }

    const reduced = prefersReducedMotion();
    const substeps = 2;
    const gravity = (0.44 * (dtSec * 60)) / substeps;
    const merges = [];

    // Update pure-visual birth jelly overshoot & 2nd-order damped squash spring once per frame
    const springK = 260;
    const springC = 15.2;
    for (const b of state.balls) {
      if (b.merged) continue;
      if (b.birthMode !== "none") {
        b.birthAge += dtSec;
        if (b.birthMode === "merge") {
          const maxDur = reduced ? 0.18 : 0.38;
          if (b.birthAge >= maxDur) {
            b.popScale = 1.0;
            b.birthMode = "none";
          } else {
            b.popScale = computeMergeBirthScale(b.birthAge, reduced);
          }
        } else {
          const maxDur = reduced ? 0.12 : b.isGarbage ? 0.26 : 0.18;
          if (b.birthAge >= maxDur) {
            b.popScale = 1.0;
            b.birthMode = "none";
          } else {
            b.popScale = computeDropBirthScale(b.birthAge, b.isGarbage, reduced);
          }
        }
      }

      if (Math.abs(b.squash) > 0.001 || Math.abs(b.squashVel) > 0.006) {
        const acc = -springK * b.squash - springC * b.squashVel;
        b.squashVel += acc * dtSec;
        b.squash += b.squashVel * dtSec;
        b.squash = Math.max(-0.14, Math.min(0.16, b.squash));
        if (Math.abs(b.squash) < 0.0015 && Math.abs(b.squashVel) < 0.008) {
          b.squash = 0;
          b.squashVel = 0;
        }
      } else {
        b.squash = 0;
        b.squashVel = 0;
      }
      b.squashX = 1 + b.squash;
      b.squashY = 1 - b.squash * 0.92;
      if (b.impactFlash > 0) {
        b.impactFlash = Math.max(0, b.impactFlash - dtSec * 4.6);
      }
      b.overDanger = false;
    }

    // Core rigid-body physics (100% original parameters preserved — zero rule/collision drift!)
    for (let step = 0; step < substeps; step++) {
      for (const b of state.balls) {
        if (b.merged) continue;
        b.vy += gravity;
        b.vx *= 0.994;
        b.vy *= 0.996;
        b.x += b.vx / substeps;
        b.y += b.vy / substeps;
        b.angle += b.vAngle / substeps;
        b.vAngle *= 0.96;

        if (b.x - b.r < SUIKA_JAR_L) {
          const hitVx = Math.abs(b.vx);
          b.x = SUIKA_JAR_L + b.r;
          b.vx = hitVx * 0.28;
          if (step === 0 && hitVx > 1.9) {
            applyBallSquash(b, (hitVx - 1.4) * 0.022, Math.PI / 2, 0.85);
            if (hitVx > 3.1 && now - b.lastImpactFx > 160) {
              b.lastImpactFx = now;
              const sp = SUIKA_TIERS[b.tier] || SUIKA_TIERS[0];
              spawnImpactSplash(SUIKA_JAR_L + 1, b.y, 1, 0, sp.col, (hitVx - 2.6) / 6, now);
            }
          }
        } else if (b.x + b.r > SUIKA_JAR_R) {
          const hitVx = Math.abs(b.vx);
          b.x = SUIKA_JAR_R - b.r;
          b.vx = -hitVx * 0.28;
          if (step === 0 && hitVx > 1.9) {
            applyBallSquash(b, (hitVx - 1.4) * 0.022, Math.PI / 2, 0.85);
            if (hitVx > 3.1 && now - b.lastImpactFx > 160) {
              b.lastImpactFx = now;
              const sp = SUIKA_TIERS[b.tier] || SUIKA_TIERS[0];
              spawnImpactSplash(SUIKA_JAR_R - 1, b.y, -1, 0, sp.col, (hitVx - 2.6) / 6, now);
            }
          }
        }

        if (b.y + b.r > SUIKA_JAR_B) {
          const hitVy = Math.abs(b.vy);
          b.y = SUIKA_JAR_B - b.r;
          if (step === 0 && hitVy > 1.65) {
            applyBallSquash(b, (hitVy - 1.15) * 0.024, 0, 1.0);
            if (hitVy > 2.7 && now - b.lastImpactFx > 140) {
              b.lastImpactFx = now;
              const sp = SUIKA_TIERS[b.tier] || SUIKA_TIERS[0];
              spawnImpactSplash(b.x, SUIKA_JAR_B - 1, 0, -1, sp.col, (hitVy - 2.2) / 7, now);
            }
          }
          if (hitVy > 1.2) b.vy = -b.vy * 0.22;
          else b.vy = 0;
          b.vx *= 0.88;
        }
      }

      for (let iter = 0; iter < 4; iter++) {
        const n = state.balls.length;
        for (let i = 0; i < n; i++) {
          const a = state.balls[i];
          if (a.merged) continue;
          for (let j = i + 1; j < n; j++) {
            const b = state.balls[j];
            if (b.merged) continue;

            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const distSq = dx * dx + dy * dy;
            const minDist = a.r + b.r;

            if (distSq < minDist * minDist) {
              if (iter === 0 && a.tier === b.tier) {
                a.merged = true;
                b.merged = true;
                merges.push([a, b]);
                continue;
              }

              const dist = Math.sqrt(distSq) || 0.001;
              const nx = dx / dist;
              const ny = dy / dist;
              const overlap = minDist - dist;
              const mA = a.r * a.r;
              const mB = b.r * b.r;
              const invTotal = 1 / (mA + mB);

              a.x -= nx * overlap * (mB * invTotal) * 0.85;
              a.y -= ny * overlap * (mB * invTotal) * 0.85;
              b.x += nx * overlap * (mA * invTotal) * 0.85;
              b.y += ny * overlap * (mA * invTotal) * 0.85;

              const rvx = b.vx - a.vx;
              const rvy = b.vy - a.vy;
              const velAlongNormal = rvx * nx + rvy * ny;
              if (velAlongNormal < 0) {
                if (step === 0 && iter === 0 && velAlongNormal < -2.1) {
                  const impSpd = Math.abs(velAlongNormal);
                  const baseAmt = (impSpd - 1.6) * 0.021;
                  const impAng = Math.atan2(ny, nx) - Math.PI / 2;
                  const wA = 0.72 + 0.56 * (mB * invTotal);
                  const wB = 0.72 + 0.56 * (mA * invTotal);
                  applyBallSquash(a, baseAmt * wA, impAng, 0.9);
                  applyBallSquash(b, baseAmt * wB, impAng, 0.9);

                  if (impSpd > 3.5 && now - a.lastImpactFx > 165 && now - b.lastImpactFx > 165) {
                    a.lastImpactFx = now;
                    b.lastImpactFx = now;
                    const cx = a.x + nx * a.r;
                    const cy = a.y + ny * a.r;
                    const col = (SUIKA_TIERS[Math.max(a.tier, b.tier)] || SUIKA_TIERS[0]).col;
                    spawnImpactSplash(cx, cy, -ny, nx, col, (impSpd - 3.0) / 7, now);
                  }
                }
                const jImp = -(1 + 0.16) * velAlongNormal * invTotal;
                a.vx -= jImp * mB * nx;
                a.vy -= jImp * mB * ny;
                b.vx += jImp * mA * nx;
                b.vy += jImp * mA * ny;
                const tx = -ny;
                const ty = nx;
                const tanV = rvx * tx + rvy * ty;
                a.vAngle += tanV * 0.003;
                b.vAngle -= tanV * 0.003;
              }
            }
          }
        }
      }
    }

    if (merges.length > 0) {
      state.balls = state.balls.filter((b) => !b.merged);
      merges.forEach(([a, b]) => {
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;

        if (now - state.lastMergeAt < 1450) state.comboCount += 1;
        else state.comboCount = 1;
        if (state.comboCount > state.maxCombo) state.maxCombo = state.comboCount;
        state.lastMergeAt = now;

        const comboMul = state.comboCount >= 3 ? 1.5 : state.comboCount === 2 ? 1.25 : 1;

        if (a.tier >= SUIKA_TIERS.length - 1) {
          const bonus = Math.round(500 * comboMul);
          state.score += bonus;
          state.kingCount += 1;
          sound.playSuikaMerge(9, state.comboCount);
          sound.playSuikaEvolve(9);
          addBurst(
            mx,
            my,
            "#ffca28",
            tShort(`👑 双王大满贯 +${bonus}!`, `👑 Song Vương +${bonus}!`),
            84,
            { isBig: true, tier: 9, combo: state.comboCount, evolve: true, isKing: true }
          );
          triggerEvolutionDomFx(9, { isKing: true, isDoubleKing: true });
          celebrateVictory({
            title: t("👑 双王大满贯！", "👑 Song Vương Vĩ Đại!"),
            color: "#ffb300",
            intensity: "normal",
          });
          fireGarbageAttack("king");
        } else {
          const nextT = a.tier + 1;
          const spec = SUIKA_TIERS[nextT];
          const isNewTier = nextT > state.maxTier;
          if (isNewTier) state.maxTier = nextT;
          const pts = Math.round(spec.pts * comboMul);
          state.score += pts;

          sound.playSuikaMerge(nextT, state.comboCount);
          spawnBall(nextT, mx, my, { birthMode: "merge" });

          const isKing = nextT >= SUIKA_TIERS.length - 1;
          const isEvolve = nextT >= 6;
          const isBig = isEvolve || state.comboCount >= 3;
          const label =
            nextT >= 7
              ? `✨ ${tShort(spec.zh, spec.vi)}! +${pts}`
              : `+${pts}`;

          addBurst(mx, my, spec.col, label, spec.r, {
            isBig,
            tier: nextT,
            combo: state.comboCount,
            evolve: isEvolve,
            isKing,
          });

          if (isEvolve) {
            sound.playSuikaEvolve(nextT);
            triggerEvolutionDomFx(nextT, { isKing });
            if (isKing) {
              state.kingCount += 1;
              celebrateVictory({
                title: t("👑 大水豚诞生！", "👑 Capybara Vua!"),
                color: "#ffb300",
                intensity: "normal",
              });
            }
          } else if (isNewTier && dom.evoIcons[nextT]) {
            const ico = dom.evoIcons[nextT];
            ico.classList.add("unlocked", "suika-just-evolved");
            later(() => {
              if (dom.evoIcons[nextT]) dom.evoIcons[nextT].classList.remove("suika-just-evolved");
            }, 720);
          }

          if (state.comboCount >= 2 || nextT >= 5) {
            fireGarbageAttack(nextT >= 5 ? "big" : "combo");
          }
        }

        if (state.comboCount >= 2) {
          triggerComboChip(state.comboCount);
        }
      });

      if (state.score > state.bestScore) state.bestScore = state.score;
      updateHud();
    }

    // Two-stage danger evaluation (overflow rule 100% unchanged: settled >1300ms & top < SUIKA_DANGER_Y for 2.8s)
    let anyAbove = false;
    let minGap = SUIKA_NEAR_DANGER_PX;
    for (const b of state.balls) {
      if (now - b.born <= SUIKA_SETTLE_GRACE_MS) continue;
      const gap = b.y - b.r - SUIKA_DANGER_Y;
      if (gap < 0) {
        anyAbove = true;
        b.overDanger = true;
        minGap = 0;
      } else if (gap < minGap) {
        minGap = gap;
      }
    }

    if (anyAbove) {
      state.overflowSec += dtSec;
      if (state.overflowSec > 0.08 && !state.gameOver) {
        sound.playSuikaDanger();
      }
      if (state.overflowSec >= SUIKA_OVERFLOW_LIMIT) {
        finishGame("overflow");
        return;
      }
    } else {
      state.overflowSec = Math.max(0, state.overflowSec - dtSec * 1.8);
    }

    state.dangerApproach = anyAbove
      ? 1
      : Math.max(0, Math.min(1, 1 - minGap / SUIKA_NEAR_DANGER_PX));
    state.dangerLevel = state.overflowSec > 0.05 ? 2 : state.dangerApproach > 0.02 ? 1 : 0;
    syncDangerClass(state.dangerLevel);
  }

  function drawBall(
    ctx,
    x,
    y,
    r,
    tier,
    angle,
    scale = 1,
    squashX = 1,
    squashY = 1,
    squashAngle = 0,
    impactFlash = 0,
    isGarbage = false,
    overDanger = false,
    now = 0
  ) {
    const spec = SUIKA_TIERS[tier] || SUIKA_TIERS[0];
    const drawR = r * scale;
    const img = getArcadeImg(spec.img);

    ctx.save();
    ctx.translate(x, y);

    // Apply pure-visual 2nd-order spring squash along collision axis before ball spin
    if (Math.abs(squashX - 1) > 0.002 || Math.abs(squashY - 1) > 0.002) {
      if (squashAngle) ctx.rotate(squashAngle);
      ctx.scale(squashX, squashY);
      if (squashAngle) ctx.rotate(-squashAngle);
    }
    ctx.rotate(angle);

    if (img && img.complete && img.naturalWidth > 0) {
      ctx.beginPath();
      ctx.arc(0, drawR * 0.08, drawR * 0.96, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(74, 37, 17, 0.16)";
      ctx.fill();
      const sz = drawR * 2.12;
      ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz);
    } else {
      const g = ctx.createRadialGradient(-drawR * 0.3, -drawR * 0.35, drawR * 0.1, 0, 0, drawR);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.28, spec.col);
      g.addColorStop(1, spec.col);
      ctx.beginPath();
      ctx.arc(0, 0, drawR, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#6d3b1e";
      ctx.stroke();
      ctx.font = `bold ${Math.round(drawR * 1.05)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(spec.emoji, 0, 1);
    }

    if (impactFlash > 0.04) {
      ctx.strokeStyle = `rgba(255, 253, 240, ${(impactFlash * 0.65).toFixed(3)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, drawR * 0.92, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (isGarbage) {
      ctx.strokeStyle = "#e53935";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, drawR + 1.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Soft pulsing coral warning ring around settled balls currently crossing the danger line
    if (overDanger) {
      const pulse = prefersReducedMotion() ? 0.78 : 0.45 + 0.48 * (0.5 + 0.5 * Math.sin(now * 0.02));
      ctx.save();
      ctx.strokeStyle = `rgba(255, 82, 82, ${(pulse * 0.32).toFixed(3)})`;
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.arc(x, y, drawR + 3.2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 23, 68, ${pulse.toFixed(3)})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(x, y, drawR + 3.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawDangerGauge(ctx, now, reduced) {
    if (state.overflowSec <= 0.05) return;
    const ratio = Math.max(0, Math.min(1, state.overflowSec / SUIKA_OVERFLOW_LIMIT));
    const remainRatio = 1 - ratio;
    const leftText = `${Math.max(0, SUIKA_OVERFLOW_LIMIT - state.overflowSec).toFixed(1)}s`;
    const pulse = reduced ? 1 : 0.94 + 0.08 * Math.sin(now * 0.022);

    // 1. Top-left circular countdown ring (symmetrical to top-right NEXT orb)
    const gx = 38;
    const gy = 34;
    const gr = 22;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.scale(pulse, pulse);

    // Soft coral outer glow ring (pure vector stroke, no blur)
    ctx.fillStyle = "rgba(255, 82, 82, 0.2)";
    ctx.beginPath();
    ctx.arc(0, 0, gr + 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Badge body
    ctx.fillStyle = "rgba(255, 245, 245, 0.95)";
    ctx.strokeStyle = "#d32f2f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, gr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Track circle
    ctx.strokeStyle = "rgba(229, 57, 53, 0.2)";
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.arc(0, 0, gr - 4.2, 0, Math.PI * 2);
    ctx.stroke();

    // Active remaining-time arc synced 100% with SUIKA_OVERFLOW_LIMIT (2.8s)
    ctx.strokeStyle = ratio > 0.65 ? "#d50000" : "#ff5252";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, gr - 4.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remainRatio);
    ctx.stroke();

    // Remaining seconds label
    ctx.fillStyle = "#b71c1c";
    ctx.font = "900 10.5px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(leftText, 0, 1);
    ctx.restore();

    // 2. Compact alert capsule along the danger line with synced progress bar
    const pillW = 152;
    const pillH = 22;
    const px = (SUIKA_W - pillW) / 2;
    const py = SUIKA_DANGER_Y - 11;

    ctx.save();
    ctx.fillStyle = "rgba(255, 244, 244, 0.92)";
    ctx.strokeStyle = "rgba(229, 57, 53, 0.85)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    suikaRoundRect(ctx, px, py, pillW, pillH, 11);
    ctx.fill();
    ctx.stroke();

    // Slim synced progress fill bar inside bottom of capsule
    ctx.fillStyle = "rgba(255, 82, 82, 0.26)";
    ctx.beginPath();
    suikaRoundRect(ctx, px + 3, py + pillH - 5, (pillW - 6) * ratio, 3, 2);
    ctx.fill();

    ctx.fillStyle = "#c62828";
    ctx.font = "900 11.5px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      tShort(`⚠️ 即将溢出 ${leftText}`, `⚠️ Sắp tràn ${leftText}`),
      SUIKA_W / 2,
      py + pillH / 2 - 0.5
    );
    ctx.restore();
  }

  function drawScene(now) {
    const ctx = state.ctx;
    if (!ctx) return;
    const reduced = prefersReducedMotion();

    ctx.save();
    if (!reduced && now < state.shakeUntil) {
      const p = (state.shakeUntil - now) / Math.max(1, state.shakeDur);
      ctx.translate(
        (Math.random() - 0.5) * state.shakePower * p * 2,
        (Math.random() - 0.5) * state.shakePower * p * 2
      );
    }

    // 1. Colab Sunlit Citrus Cafe Backdrop
    const bg = getArcadeImg("bg_suika");
    if (bg && bg.complete && bg.naturalWidth > 0) {
      ctx.drawImage(bg, 0, 0, SUIKA_W, SUIKA_H);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, SUIKA_H);
      g.addColorStop(0, "#fff4d9");
      g.addColorStop(1, "#f3c785");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, SUIKA_W, SUIKA_H);
    }

    // Dreamy floating golden sun motes
    for (let i = 0; i < state.sunMotes.length; i++) {
      const m = state.sunMotes[i];
      if (!reduced) {
        m.y += m.vy;
        if (m.y < -10) {
          m.y = SUIKA_H + 10;
          m.x = Math.random() * SUIKA_W;
        }
      }
      const alpha = reduced ? 0.34 : 0.28 + 0.25 * Math.sin(now * 0.003 + m.phase);
      ctx.fillStyle = `rgba(255, 248, 210, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(m.x + (reduced ? 0 : Math.sin(now * 0.001 + m.phase) * 4), m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Luxury 3D Crystal Showcase Jar
    ctx.save();
    const jarGrad = ctx.createLinearGradient(SUIKA_JAR_L, SUIKA_DANGER_Y, SUIKA_JAR_R, SUIKA_JAR_B);
    jarGrad.addColorStop(0, "rgba(255, 253, 246, 0.72)");
    jarGrad.addColorStop(0.5, "rgba(255, 250, 238, 0.62)");
    jarGrad.addColorStop(1, "rgba(255, 244, 224, 0.78)");
    ctx.fillStyle = jarGrad;
    ctx.beginPath();
    suikaRoundRect(
      ctx,
      SUIKA_JAR_L,
      SUIKA_DANGER_Y - 12,
      SUIKA_JAR_R - SUIKA_JAR_L,
      SUIKA_JAR_B - SUIKA_DANGER_Y + 14,
      [10, 10, 26, 26]
    );
    ctx.fill();

    // Top pulsing coral-red danger vignette inside jar mouth when approaching or overflowing
    if (state.dangerApproach > 0.02 || state.overflowSec > 0.02) {
      const isOverflow = state.overflowSec > 0.05;
      const pulse = reduced
        ? 0.85
        : isOverflow
          ? 0.55 + 0.45 * Math.sin(now * 0.02)
          : 0.45 + 0.35 * Math.sin(now * 0.009);
      const topAlpha = (isOverflow ? 0.34 : 0.19 * state.dangerApproach) * pulse;
      const vigH = isOverflow ? 84 : 52;
      const dGrad = ctx.createLinearGradient(0, SUIKA_DANGER_Y - 12, 0, SUIKA_DANGER_Y + vigH);
      dGrad.addColorStop(0, `rgba(255, 61, 87, ${topAlpha.toFixed(3)})`);
      dGrad.addColorStop(0.55, `rgba(255, 82, 82, ${(topAlpha * 0.42).toFixed(3)})`);
      dGrad.addColorStop(1, "rgba(255, 82, 82, 0)");
      ctx.fillStyle = dGrad;
      ctx.fillRect(SUIKA_JAR_L + 3, SUIKA_DANGER_Y - 12, SUIKA_JAR_R - SUIKA_JAR_L - 6, vigH + 12);
    }

    // Specular curved glass reflections
    ctx.fillStyle = "rgba(255, 255, 255, 0.44)";
    ctx.beginPath();
    suikaRoundRect(ctx, SUIKA_JAR_L + 9, SUIKA_DANGER_Y + 4, 9, SUIKA_JAR_B - SUIKA_DANGER_Y - 26, 5);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
    ctx.beginPath();
    suikaRoundRect(ctx, SUIKA_JAR_R - 17, SUIKA_DANGER_Y + 16, 5, SUIKA_JAR_B - SUIKA_DANGER_Y - 40, 3);
    ctx.fill();

    // Warm oak wooden base tray underneath jar
    const baseGrad = ctx.createLinearGradient(0, SUIKA_JAR_B, 0, SUIKA_H);
    baseGrad.addColorStop(0, "#b66d32");
    baseGrad.addColorStop(1, "#6c3812");
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    suikaRoundRect(ctx, SUIKA_JAR_L - 6, SUIKA_JAR_B - 2, SUIKA_JAR_R - SUIKA_JAR_L + 12, 18, [4, 4, 12, 12]);
    ctx.fill();
    ctx.strokeStyle = "#4a2511";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Dynamic Danger Line (calm dashed -> flowing coral-red glowing alert line)
    const isOver = state.overflowSec > 0.05;
    const isNear = !isOver && state.dangerApproach > 0.02;
    const dashOffset = reduced ? 0 : isOver ? -(now * 0.055) % 28 : isNear ? -(now * 0.026) % 28 : 0;

    if (isOver || isNear) {
      const glowPulse = reduced ? 0.45 : isOver ? 0.34 + 0.28 * Math.sin(now * 0.022) : 0.16 + 0.14 * state.dangerApproach;
      ctx.strokeStyle = `rgba(255, 82, 82, ${glowPulse.toFixed(3)})`;
      ctx.lineWidth = isOver ? 7.5 : 5;
      ctx.beginPath();
      ctx.moveTo(SUIKA_JAR_L + 6, SUIKA_DANGER_Y);
      ctx.lineTo(SUIKA_JAR_R - 6, SUIKA_DANGER_Y);
      ctx.stroke();
    }

    const lineAlpha = isOver
      ? reduced
        ? 0.95
        : 0.65 + 0.35 * Math.sin(now * 0.024)
      : isNear
        ? 0.48 + 0.38 * state.dangerApproach
        : 0.38;
    ctx.strokeStyle = isOver
      ? `rgba(255, 23, 68, ${lineAlpha.toFixed(3)})`
      : isNear
        ? `rgba(255, 82, 82, ${lineAlpha.toFixed(3)})`
        : `rgba(229, 57, 53, ${lineAlpha.toFixed(3)})`;
    ctx.lineWidth = isOver ? 3.2 : isNear ? 2.4 : 1.8;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = dashOffset;
    ctx.beginPath();
    ctx.moveTo(SUIKA_JAR_L + 6, SUIKA_DANGER_Y);
    ctx.lineTo(SUIKA_JAR_R - 6, SUIKA_DANGER_Y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;

    // Double-layered oak & gold crystal jar walls
    ctx.strokeStyle = "#6d3b1e";
    ctx.lineWidth = 6.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(SUIKA_JAR_L, SUIKA_DANGER_Y - 10);
    ctx.lineTo(SUIKA_JAR_L, SUIKA_JAR_B - 18);
    ctx.quadraticCurveTo(SUIKA_JAR_L, SUIKA_JAR_B + 2, SUIKA_JAR_L + 20, SUIKA_JAR_B + 2);
    ctx.lineTo(SUIKA_JAR_R - 20, SUIKA_JAR_B + 2);
    ctx.quadraticCurveTo(SUIKA_JAR_R, SUIKA_JAR_B + 2, SUIKA_JAR_R, SUIKA_JAR_B - 18);
    ctx.lineTo(SUIKA_JAR_R, SUIKA_DANGER_Y - 10);
    ctx.stroke();

    ctx.strokeStyle = isOver ? "#ff8a80" : "#f2be6b";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // 3. Drop Mouth Ripple & Aim Guide Soft Pulse
    if (state.dropPulse) {
      const dp = state.dropPulse;
      const p = (now - dp.born) / dp.dur;
      if (p >= 1) {
        state.dropPulse = null;
      } else {
        const ease = 1 - Math.pow(1 - p, 2);
        const alpha = (1 - p) * 0.65;
        ctx.save();
        // Soft vertical guide flash pulse along drop trajectory
        ctx.strokeStyle = `rgba(255, 224, 130, ${(alpha * 0.72).toFixed(3)})`;
        ctx.lineWidth = 3.2 * (1 - p * 0.5);
        ctx.beginPath();
        ctx.moveTo(dp.x, dp.y + dp.r * 0.4);
        ctx.lineTo(dp.x, SUIKA_JAR_B - 6);
        ctx.stroke();

        // Delicate expanding ring ripple at drop mouth
        ctx.strokeStyle = dp.col;
        ctx.globalAlpha = alpha * 0.85;
        ctx.lineWidth = 2.6 * (1 - p);
        ctx.beginPath();
        ctx.arc(dp.x, dp.y, dp.r * (0.65 + ease * 0.95), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Glowing Aim Guide + Hovering Next Ball
    if (!state.gameOver && now >= state.canDropAt - 120) {
      const spec = SUIKA_TIERS[state.curTier] || SUIKA_TIERS[0];
      const cx = Math.max(SUIKA_JAR_L + spec.r + 2, Math.min(SUIKA_JAR_R - spec.r - 2, state.aimX));
      const hoverBob = reduced ? 0 : Math.sin(now * 0.006) * 2.5;
      const beamAlpha = reduced ? 0.5 : 0.45 + 0.18 * Math.sin(now * 0.008);
      ctx.save();
      const beam = ctx.createLinearGradient(cx, SUIKA_DROP_Y + spec.r, cx, SUIKA_JAR_B);
      beam.addColorStop(0, `rgba(255, 193, 7, ${beamAlpha.toFixed(3)})`);
      beam.addColorStop(1, "rgba(255, 193, 7, 0.05)");
      ctx.strokeStyle = beam;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(cx, SUIKA_DROP_Y + spec.r);
      ctx.lineTo(cx, SUIKA_JAR_B - 4);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      drawBall(ctx, cx, SUIKA_DROP_Y + hoverBob, spec.r, state.curTier, 0, 1, 1, 1, 0, 0, false, false, now);
    }

    // 4. Floating NEXT Crystal Orb Badge inside Top-Right Corner
    ctx.save();
    ctx.fillStyle = "rgba(255, 253, 245, 0.92)";
    ctx.strokeStyle = "#8d4e1f";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(SUIKA_W - 32, 34, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#8d4e1f";
    ctx.font = "900 8px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(tShort("下个", "TIẾP"), SUIKA_W - 32, 16);
    drawBall(ctx, SUIKA_W - 32, 38, 14, state.nextTier, 0, 1, 1, 1, 0, 0, false, false, now);
    ctx.restore();

    // 5. Soft vertical falling trails (freshly dropped fast balls, pure visual)
    if (!reduced) {
      for (let i = 0; i < state.balls.length; i++) {
        const b = state.balls[i];
        if (now - b.born < 950 && b.vy > 3.2) {
          const trailH = Math.min(46, b.vy * 5.2);
          const alpha = Math.min(0.24, (b.vy - 3.0) * 0.032);
          const sp = SUIKA_TIERS[b.tier] || SUIKA_TIERS[0];
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = sp.col;
          ctx.beginPath();
          ctx.moveTo(b.x - b.r * 0.56, b.y);
          ctx.quadraticCurveTo(b.x, b.y - trailH, b.x + b.r * 0.56, b.y);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // 6. Physics Balls (with 2nd-order spring squash/stretch & danger rings)
    for (let i = 0; i < state.balls.length; i++) {
      const b = state.balls[i];
      drawBall(
        ctx,
        b.x,
        b.y,
        b.r,
        b.tier,
        b.angle,
        b.popScale,
        b.squashX,
        b.squashY,
        b.squashAngle,
        b.impactFlash,
        b.isGarbage,
        b.overDanger,
        now
      );
    }

    // 7. High-Tier Evolution Radial Light Beams & Starlight Halo (pure vector, no blur)
    if (state.evolveFlashes.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < state.evolveFlashes.length; i++) {
        const ef = state.evolveFlashes[i];
        const age = now - ef.born;
        if (age >= ef.dur) continue;
        state.evolveFlashes[writeIdx++] = ef;

        const p = age / ef.dur;
        const ease = 1 - Math.pow(1 - p, 2);
        const fade = p < 0.2 ? p / 0.2 : Math.pow(1 - (p - 0.2) / 0.8, 1.4);

        ctx.save();
        ctx.translate(ef.x, ef.y);

        if (!reduced) {
          // Rotating translucent sunburst wedges
          const rot = p * (ef.isKing ? 1.1 : 0.72);
          const outerLen = ef.r * (ef.isKing ? 2.8 : 2.2) * (0.45 + 0.55 * ease);
          const halfSpread = (Math.PI / ef.rays) * 0.34;
          ctx.rotate(rot);
          ctx.fillStyle = ef.glowCol;
          ctx.globalAlpha = fade * (ef.isKing ? 0.38 : 0.26);
          for (let k = 0; k < ef.rays; k++) {
            const a = (k / ef.rays) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a - halfSpread) * outerLen, Math.sin(a - halfSpread) * outerLen);
            ctx.lineTo(Math.cos(a + halfSpread) * outerLen, Math.sin(a + halfSpread) * outerLen);
            ctx.closePath();
            ctx.fill();
          }
          ctx.rotate(-rot);
        }

        // Expanding golden starlight halo ring
        const ringR = ef.r * (0.72 + ease * (ef.isKing ? 1.85 : 1.4));
        ctx.globalAlpha = fade * 0.82;
        ctx.strokeStyle = ef.isKing ? "#ffd54f" : "#fff59d";
        ctx.lineWidth = (ef.isKing ? 4.2 : 3.2) * (1 - p * 0.55);
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();

        // Orbital 4-point gold stars riding the halo
        if (!reduced) {
          const starN = ef.isKing ? 8 : 6;
          ctx.fillStyle = "#fffde7";
          ctx.globalAlpha = fade * 0.92;
          for (let s = 0; s < starN; s++) {
            const sa = (s / starN) * Math.PI * 2 + p * 1.4;
            const sx = Math.cos(sa) * ringR;
            const sy = Math.sin(sa) * ringR;
            const sr = (ef.isKing ? 6.4 : 4.8) * (1 - p * 0.45);
            drawStar4(ctx, sx, sy, sr, sr * 0.36);
            ctx.fill();
          }
        }
        ctx.restore();
      }
      state.evolveFlashes.length = writeIdx;
    }

    // 8. Double-Layer Luminous Merge & Impact Shockwaves
    if (state.shockwaves.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < state.shockwaves.length; i++) {
        const sw = state.shockwaves[i];
        if (now - sw.born >= sw.dur) continue;
        state.shockwaves[writeIdx++] = sw;
        if (now < sw.born) continue;

        const p = (now - sw.born) / sw.dur;
        const curR = sw.r0 + (sw.r1 - sw.r0) * (1 - Math.pow(1 - p, 3));
        const alpha = 1 - p;

        ctx.save();
        if (sw.fillAlpha && p < 0.42) {
          ctx.globalAlpha = sw.fillAlpha * (1 - p / 0.42);
          ctx.fillStyle = sw.col;
          ctx.beginPath();
          ctx.arc(sw.x, sw.y, curR * 0.82, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = alpha * 0.86;
        ctx.strokeStyle = sw.col;
        ctx.lineWidth = Math.max(0.8, (sw.lineW || 4.2) * alpha);
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, curR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      state.shockwaves.length = writeIdx;
    }

    // 9. Multi-Layer Juice Droplets, 4-Point Stars, Rays & Impact Dust (strictly <= 96 particles)
    if (state.particles.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < state.particles.length; i++) {
        const p = state.particles[i];
        const age = now - p.born;
        if (age >= p.life) continue;
        state.particles[writeIdx++] = p;

        const lifeProg = age / p.life;
        const alpha = Math.max(0, 1 - lifeProg);
        p.x += p.vx;
        p.y += p.vy;

        if (p.kind === "droplet") {
          p.vx *= 0.985;
          p.vy = p.vy * 0.988 + 0.105;
          const spd = Math.hypot(p.vx, p.vy);
          const ang = Math.atan2(p.vy, p.vx);
          const rad = p.r * (0.4 + alpha * 0.6);
          const len = rad * (1.2 + Math.min(2.1, spd * 0.34));

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(ang);
          ctx.fillStyle = p.col;
          ctx.beginPath();
          ctx.ellipse(0, 0, len, rad * 0.78, 0, 0, Math.PI * 2);
          ctx.fill();
          if (rad > 2.2) {
            ctx.fillStyle = "rgba(255, 255, 255, 0.62)";
            ctx.beginPath();
            ctx.arc(len * 0.22, -rad * 0.2, rad * 0.28, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        } else if (p.kind === "star") {
          p.vx *= 0.965;
          p.vy = p.vy * 0.97 + 0.04;
          p.rot += p.vRot;
          const outerR = p.r * (0.35 + alpha * 0.75);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.col;
          drawStar4(ctx, 0, 0, outerR, outerR * 0.36);
          ctx.fill();
          ctx.restore();
        } else if (p.kind === "ray") {
          p.vx *= 0.92;
          p.vy *= 0.92;
          const rayLen = p.r * (0.5 + (1 - lifeProg) * 0.8);
          ctx.save();
          ctx.globalAlpha = alpha * 0.85;
          ctx.strokeStyle = p.col;
          ctx.lineWidth = Math.max(1, 2.6 * alpha);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - Math.cos(p.rot) * rayLen, p.y - Math.sin(p.rot) * rayLen);
          ctx.stroke();
          ctx.restore();
        } else {
          p.vx *= 0.94;
          p.vy = p.vy * 0.94 + 0.05;
          ctx.save();
          ctx.globalAlpha = alpha * 0.78;
          ctx.fillStyle = p.col;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * (0.4 + alpha * 0.6), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      state.particles.length = writeIdx;
    }

    // 10. Danger Ring Countdown Indicator (always readable above balls/effects)
    drawDangerGauge(ctx, now, reduced);

    // 11. Juicy Bilingual & Combo Floating Score Popups
    if (state.popups.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < state.popups.length; i++) {
        const p = state.popups[i];
        const dur = p.dur || 1050;
        const age = now - p.born;
        if (age >= dur) continue;
        state.popups[writeIdx++] = p;

        const prog = age / dur;
        const baseScale = p.scaleMul || 1;
        const popSc =
          prog < 0.16
            ? (0.62 + (prog / 0.16) * 0.56) * baseScale
            : prog < 0.3
              ? (1.18 - ((prog - 0.16) / 0.14) * 0.14) * baseScale
              : 1.04 * baseScale;

        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - Math.pow(prog, 1.8));
        ctx.translate(p.x, p.y - prog * 42);
        ctx.scale(popSc, popSc);
        ctx.font = p.big ? "900 17px sans-serif" : "900 14.5px sans-serif";
        ctx.textAlign = "center";
        ctx.lineJoin = "round";
        ctx.lineWidth = 4.2;
        ctx.strokeStyle = p.strokeCol || "#ffffff";
        ctx.strokeText(p.text, 0, 0);
        ctx.fillStyle = p.col;
        ctx.fillText(p.text, 0, 0);
        ctx.restore();
      }
      state.popups.length = writeIdx;
    }

    // 12. Gentle Soft Evolution Flash Wash (low-opacity ivory glow, 0 under reduced motion)
    if (!reduced && state.screenFlash) {
      const sf = state.screenFlash;
      const p = (now - sf.born) / sf.dur;
      if (p >= 1) {
        state.screenFlash = null;
      } else {
        const alpha = sf.maxAlpha * (1 - p) * (1 - p);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = sf.col;
        ctx.fillRect(0, 0, SUIKA_W, SUIKA_H);
        ctx.restore();
      }
    }

    ctx.restore();
  }

  // Build HUD & 10-icon Evolution Strip ONCE on mount (zero innerHTML churn during play!)
  function buildHudDOM() {
    if (dom.hud && dom.hud.childElementCount === 0) {
      dom.hud.innerHTML = `
        <div class="suika-score-card" id="suika-card-left">
          <img id="suika-img-left" src="${getSkinSrc(0)}" alt="" decoding="async" />
          <div class="arc-seat-info">
            <div class="arc-seat-name" id="suika-name-left"></div>
            <div class="arc-seat-sub" id="suika-score-left"></div>
          </div>
        </div>
        <div class="suika-timer-pill" id="suika-timer-pill" role="status" aria-live="polite"></div>
        <div class="suika-score-card" id="suika-card-right">
          <img id="suika-img-right" src="${getSkinSrc(1)}" alt="" decoding="async" />
          <div class="arc-seat-info">
            <div class="arc-seat-name" id="suika-name-right"></div>
            <div class="arc-seat-sub" id="suika-score-right"></div>
          </div>
        </div>
      `;
    }

    dom.leftCard = document.getElementById("suika-card-left");
    dom.leftImg = document.getElementById("suika-img-left");
    dom.leftName = document.getElementById("suika-name-left");
    dom.leftScore = document.getElementById("suika-score-left");
    dom.timerPill = document.getElementById("suika-timer-pill");
    dom.rightCard = document.getElementById("suika-card-right");
    dom.rightImg = document.getElementById("suika-img-right");
    dom.rightName = document.getElementById("suika-name-right");
    dom.rightScore = document.getElementById("suika-score-right");

    if (dom.evoStrip && dom.evoIcons.length === 0) {
      const frag = document.createDocumentFragment();
      SUIKA_TIERS.forEach((sp, idx) => {
        if (idx > 0) {
          const arr = document.createElement("span");
          arr.className = "suika-evo-arr";
          arr.setAttribute("aria-hidden", "true");
          arr.textContent = "›";
          frag.appendChild(arr);
        }
        const img = document.createElement("img");
        img.className = "suika-evo-ico";
        img.src = getArcadeImgSrc(sp.img);
        img.decoding = "async";
        const spName = tShort(sp.zh, sp.vi);
        img.title = spName;
        img.alt = spName;
        dom.evoIcons.push(img);
        frag.appendChild(img);
      });
      dom.evoStrip.appendChild(frag);
    }
  }

  // Incremental HUD updater — mutates only changed text/attributes/classes, never destroys <img> nodes!
  function updateHud() {
    if (!state.active) return;
    if (!dom.leftCard || dom.evoIcons.length === 0) {
      buildHudDOM();
    }

    const myRole = net.mode === "online" && net.role >= 0 ? net.role : 0;
    const oppRole = 1 - myRole;
    const mySpec = SUIKA_TIERS[state.maxTier] || SUIKA_TIERS[0];
    const oppSpec = SUIKA_TIERS[state.oppMaxTier] || SUIKA_TIERS[0];

    const mm = Math.floor(state.timeLeft / 60);
    const ss = String(state.timeLeft % 60).padStart(2, "0");
    const endlessLbl = tShort("♾️ 无限", "♾️ Vô tận");
    const timerText = state.mode === "race" ? `⏱️ ${mm}:${ss}` : endlessLbl;
    const timerUrgent = state.mode === "race" && state.timeLeft <= 15 && state.timeLeft > 0 && !state.gameOver;

    let leftSrc;
    let leftAlt;
    let leftName;
    let leftScore;
    let rightSrc;
    let rightAlt;
    let rightName;
    let rightScore;
    let leftLead = false;
    let rightLead = false;

    if (net.mode === "online") {
      const myLbl = myRole === 0 ? tShort("🧡 噜噜", "🧡 Lulu") : tShort("💖 噜妹", "💖 Lumei");
      const oppLbl = oppRole === 0 ? tShort("🧡 噜噜", "🧡 Lulu") : tShort("💖 噜妹", "💖 Lumei");
      leftSrc = getSkinSrc(myRole);
      leftAlt = myLbl;
      leftName = `${myLbl} ${mySpec.emoji}`;
      leftScore = `⭐ ${state.score}`;
      rightSrc = getSkinSrc(oppRole);
      rightAlt = oppLbl;
      rightName = `${oppLbl} ${oppSpec.emoji}`;
      rightScore = `⭐ ${state.oppScore}${state.oppOver ? tShort(" (满)", " (Đầy)") : ""}`;
      leftLead = state.score > state.oppScore;
      rightLead = state.oppScore > state.score;
    } else {
      leftSrc = getSkinSrc(0);
      leftAlt = tShort("噜噜", "Lulu");
      leftName = `${tShort("当前得分", "Điểm")} ${mySpec.emoji}`;
      leftScore = `⭐ ${state.score}`;
      rightSrc = getSkinSrc(1);
      rightAlt = tShort("噜妹", "Lumei");
      rightName = `🏆 ${tShort("最高纪录", "Kỷ lục")}`;
      rightScore = `⭐ ${state.bestScore}`;
      leftLead = state.score > state.runStartBest && state.score > 0;
    }

    if (dom.leftImg) {
      if (dom.lastLeftSrc !== leftSrc) {
        dom.lastLeftSrc = leftSrc;
        dom.leftImg.src = leftSrc;
      }
      if (dom.lastLeftAlt !== leftAlt) {
        dom.lastLeftAlt = leftAlt;
        dom.leftImg.alt = leftAlt;
      }
    }
    if (dom.leftName && dom.lastLeftName !== leftName) {
      dom.lastLeftName = leftName;
      dom.leftName.textContent = leftName;
    }
    if (dom.leftScore && dom.lastLeftScore !== leftScore) {
      dom.lastLeftScore = leftScore;
      dom.leftScore.textContent = leftScore;
    }

    if (dom.leftCard) {
      if (state.score > dom.lastScore && dom.lastScore >= 0) {
        dom.leftCard.classList.remove("suika-score-pop-a", "suika-score-pop-b");
        dom.scorePopToggle = !dom.scorePopToggle;
        dom.leftCard.classList.add(dom.scorePopToggle ? "suika-score-pop-a" : "suika-score-pop-b");
      }
      if (dom.lastLeftLead !== leftLead) {
        dom.lastLeftLead = leftLead;
        dom.leftCard.classList.toggle("suika-lead", leftLead);
      }
    }
    dom.lastScore = state.score;

    if (dom.timerPill) {
      if (dom.lastTimerText !== timerText) {
        dom.lastTimerText = timerText;
        dom.timerPill.textContent = timerText;
      }
      if (dom.lastTimerUrgent !== timerUrgent) {
        dom.lastTimerUrgent = timerUrgent;
        dom.timerPill.classList.toggle("suika-urgent", timerUrgent);
      }
    }

    if (dom.rightImg) {
      if (dom.lastRightSrc !== rightSrc) {
        dom.lastRightSrc = rightSrc;
        dom.rightImg.src = rightSrc;
      }
      if (dom.lastRightAlt !== rightAlt) {
        dom.lastRightAlt = rightAlt;
        dom.rightImg.alt = rightAlt;
      }
    }
    if (dom.rightName && dom.lastRightName !== rightName) {
      dom.lastRightName = rightName;
      dom.rightName.textContent = rightName;
    }
    if (dom.rightScore && dom.lastRightScore !== rightScore) {
      dom.lastRightScore = rightScore;
      dom.rightScore.textContent = rightScore;
    }
    if (dom.rightCard && dom.lastRightLead !== rightLead) {
      dom.lastRightLead = rightLead;
      dom.rightCard.classList.toggle("suika-lead", rightLead);
    }

    // Incremental Evolution Strip update (only toggles .unlocked or updates localized title/alt)
    const evoLangKey = tShort(SUIKA_TIERS[0].zh, SUIKA_TIERS[0].vi);
    const langChanged = dom.lastEvoLangKey !== evoLangKey;
    const tierChanged = dom.lastMaxTier !== state.maxTier;
    if (langChanged || tierChanged) {
      dom.lastEvoLangKey = evoLangKey;
      dom.lastMaxTier = state.maxTier;
      for (let i = 0; i < dom.evoIcons.length; i++) {
        const ico = dom.evoIcons[i];
        const sp = SUIKA_TIERS[i];
        if (!ico || !sp) continue;
        if (tierChanged) {
          ico.classList.toggle("unlocked", sp.tier <= state.maxTier);
        }
        if (langChanged) {
          const spName = tShort(sp.zh, sp.vi);
          ico.title = spName;
          ico.alt = spName;
        }
      }
    }

    const dropText = t("👇 放下水豚", "👇 Thả ngay");
    if (dom.dropBtn && dom.lastDropText !== dropText) {
      dom.lastDropText = dropText;
      dom.dropBtn.textContent = dropText;
    }
    const restartText = tShort("🔄 重开", "🔄 Lại");
    const restartAria = t("重新开始", "Chơi lại");
    if (dom.restartBtn) {
      if (dom.lastRestartText !== restartText) {
        dom.lastRestartText = restartText;
        dom.restartBtn.textContent = restartText;
      }
      if (dom.lastRestartAria !== restartAria) {
        dom.lastRestartAria = restartAria;
        dom.restartBtn.setAttribute("aria-label", restartAria);
      }
    }
    const chatAria = t("双语快捷喊话", "Tin nhắn nhanh song ngữ");
    if (dom.chatBtn && dom.lastChatAria !== chatAria) {
      dom.lastChatAria = chatAria;
      dom.chatBtn.setAttribute("aria-label", chatAria);
    }
  }

  function pointerToCanvasX(ev) {
    if (!state.canvas) return state.aimX;
    const rect = state.canvas.getBoundingClientRect();
    if (!rect.width) return state.aimX;
    return ((ev.clientX - rect.left) / rect.width) * SUIKA_W;
  }

  function releaseCaptureSafe(pointerId) {
    if (state.canvas && pointerId !== null && pointerId !== undefined) {
      try {
        if (state.canvas.hasPointerCapture?.(pointerId)) {
          state.canvas.releasePointerCapture(pointerId);
        }
      } catch (e) {}
    }
  }

  function onCanvasPointerDown(ev) {
    if (!state.active || state.gameOver) return;
    state.dragging = true;
    state.activePointerId = ev.pointerId ?? null;
    state.aimX = pointerToCanvasX(ev);
    if (state.canvas && ev.pointerId !== undefined) {
      try { state.canvas.setPointerCapture?.(ev.pointerId); } catch (e) {}
    }
  }

  function onCanvasPointerMove(ev) {
    if (!state.active || state.gameOver) return;
    if (state.dragging || ev.pointerType === "mouse") state.aimX = pointerToCanvasX(ev);
  }

  function onWindowPointerUp(ev) {
    if (!state.active || state.gameOver || !state.dragging) return;
    if (state.activePointerId !== null && ev.pointerId !== undefined && ev.pointerId !== state.activePointerId) return;
    const pid = state.activePointerId;
    state.dragging = false;
    state.activePointerId = null;
    releaseCaptureSafe(pid);
    state.aimX = pointerToCanvasX(ev);
    dropCurrentBall();
  }

  function onWindowPointerCancel() {
    if (!state.dragging) return;
    const pid = state.activePointerId;
    state.dragging = false;
    state.activePointerId = null;
    releaseCaptureSafe(pid);
  }

  function detachPointerListeners() {
    if (state.canvas) {
      state.canvas.removeEventListener("pointerdown", onCanvasPointerDown);
      state.canvas.removeEventListener("pointermove", onCanvasPointerMove);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerup", onWindowPointerUp);
      window.removeEventListener("pointercancel", onWindowPointerCancel);
      window.removeEventListener("blur", onWindowPointerCancel);
    }
  }

  function mountDOM() {
    detachPointerListeners();
    resetDomCache();
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    stage.innerHTML = `
      <div id="suika-hud" class="suika-hud-bar"></div>
      <div id="suika-next-strip" class="suika-next-strip suika-evo-strip"></div>
      <div id="suika-board-wrap" class="arc-board-wrap suika-board-wrap">
        <div id="suika-combo-chip" class="suika-combo-chip" aria-hidden="true"></div>
        <canvas id="suika-canvas" class="arc-canvas suika-canvas"></canvas>
      </div>
      <div class="arc-footer">
        <button type="button" id="suika-drop" class="arc-btn m-btn-gold">${t("👇 放下水豚", "👇 Thả ngay")}</button>
        <button type="button" id="suika-restart" class="arc-btn arc-btn-sm m-btn-teal" aria-label="${t("重新开始", "Chơi lại")}">${tShort("🔄 重开", "🔄 Lại")}</button>
        <button type="button" id="suika-chat" class="arc-btn arc-btn-sm m-btn-pink" aria-label="${t("双语快捷喊话", "Tin nhắn nhanh song ngữ")}">💬</button>
      </div>
    `;

    dom.stage = stage;
    dom.hud = document.getElementById("suika-hud");
    dom.evoStrip = document.getElementById("suika-next-strip");
    dom.boardWrap = document.getElementById("suika-board-wrap");
    dom.comboChip = document.getElementById("suika-combo-chip");
    dom.dropBtn = document.getElementById("suika-drop");
    dom.restartBtn = document.getElementById("suika-restart");
    dom.chatBtn = document.getElementById("suika-chat");
    buildHudDOM();

    state.canvas = document.getElementById("suika-canvas");
    state.ctx = state.canvas.getContext("2d");

    state.canvas.addEventListener("pointerdown", onCanvasPointerDown);
    state.canvas.addEventListener("pointermove", onCanvasPointerMove);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
    window.addEventListener("blur", onWindowPointerCancel);

    dom.dropBtn.onclick = dropCurrentBall;
    dom.restartBtn.onclick = () => {
      resetRun(state.mode, { resetQueue: true });
      updateHud();
      if (net.mode === "online") net.send({ gameType: "suika", eventType: "SUIKA_RESTART", mode: state.mode });
    };
    dom.chatBtn.onclick = () => window.app?.openQuickChatModal();

    resizeCanvas();
    requestAnimationFrame(resizeCanvas);
  }

  function resizeCanvas() {
    const wrap = dom.boardWrap || document.getElementById("suika-board-wrap");
    if (!wrap || !state.canvas) return;
    const rect = wrap.getBoundingClientRect();
    const maxW = Math.min(rect.width - 8, (window.innerWidth || 412) - 28);
    const maxH = rect.height - 8;
    const scale = Math.min(maxW / SUIKA_W, maxH / SUIKA_H, 1.05);
    const cssW = Math.max(200, Math.floor(SUIKA_W * scale));
    const cssH = Math.max(280, Math.floor(SUIKA_H * scale));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    state.canvas.style.width = `${cssW}px`;
    state.canvas.style.height = `${cssH}px`;
    state.canvas.width = Math.round(SUIKA_W * dpr);
    state.canvas.height = Math.round(SUIKA_H * dpr);
    state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function startLoop() {
    clearLoops();
    state.lastTickNow = performance.now();
    let hudTick = 0;
    const tick = (now) => {
      if (!state.active) return;
      try {
        const dtSec = Math.min(0.035, Math.max(0.008, (now - state.lastTickNow) / 1000));
        state.lastTickNow = now;
        stepPhysics(dtSec, now);
        drawScene(now);
        hudTick += dtSec;
        if (hudTick >= 0.5) {
          hudTick = 0;
          if (state.mode === "race" && !state.gameOver) updateHud();
        }
      } catch (err) {
        console.error("[SuikaRender]", err);
      }
      if (state.active) state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
    state.syncTimer = setInterval(sendTelemetry, 1200);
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

  function attachWindowListeners() {
    if (windowListenersAttached || typeof window === "undefined") return;
    windowListenersAttached = true;
    window.addEventListener("resize", handleWindowResize);
    window.addEventListener("orientationchange", handleOrientationChange);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", handleWindowResize);
    }
  }

  function detachWindowListeners() {
    if (!windowListenersAttached || typeof window === "undefined") return;
    windowListenersAttached = false;
    window.removeEventListener("resize", handleWindowResize);
    window.removeEventListener("orientationchange", handleOrientationChange);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener("resize", handleWindowResize);
    }
  }

  function enter({ mode = "race" } = {}) {
    attachWindowListeners();
    clearLoops();
    state.active = true;
    initSunMotes();
    resetRun(mode, { resetQueue: true });
    mountDOM();
    sound.playBgm("suika");
    updateHud();
    startLoop();
    if (net.mode === "online" && net.role === 0) {
      net.send({ gameType: "suika", eventType: "SYNC_FULL", mode: state.mode });
    }
  }

  function enterAsGuest() { enter({ mode: "race" }); }

  function exit() {
    sessionGen += 1;
    clearLoops();
    dismissUnifiedSettlement();
    syncQueue.reset();
    detachPointerListeners();
    state.dragging = false;
    state.activePointerId = null;
    state.particles = [];
    state.shockwaves = [];
    state.evolveFlashes = [];
    state.popups = [];
    state.dropPulse = null;
    state.screenFlash = null;
    state.canvas = null;
    state.ctx = null;
    state.active = false;
    resetDomCache();
  }

  function destroy() {
    exit();
    detachWindowListeners();
  }

  // Non-blocking ordered/deduplicated/coalesced online message handler
  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "suika") return;
    const msgId = data._mid || null;

    if (data.eventType === "SUIKA_TICK") {
      syncQueue.enqueue(
        () => {
          if (!state.active) return;
          state.oppScore = data.score || 0;
          state.oppMaxTier = data.maxTier || 0;
          state.oppOver = !!data.over;
          updateHud();
        },
        { id: msgId, coalescingKey: "SUIKA_TICK" }
      );
      return;
    }

    if (data.eventType === "SUIKA_ATTACK") {
      syncQueue.enqueue(
        () => {
          if (!state.active) return;
          state.oppScore = data.score ?? state.oppScore;
          state.oppMaxTier = data.maxTier ?? state.oppMaxTier;
          if (!state.gameOver) {
            const dropX = SUIKA_JAR_L + 40 + Math.random() * (SUIKA_JAR_R - SUIKA_JAR_L - 80);
            spawnBall(2, dropX, SUIKA_DROP_Y + 6, { isGarbage: true });
            sound.playAlert();
            addBurst(dropX, SUIKA_DROP_Y + 22, "#ff5722", tShort("😈 捣蛋橘空投!", "😈 Quýt phá đám!"), 34, {
              isBig: true,
              tier: 2,
              combo: 1,
            });
            ui.showToast(t("😈 对方发来连击！给你空投了 1 颗捣蛋小橘子！", "😈 Đối phương combo! Ném 1 trái quýt vào hũ bạn!"));
          }
          updateHud();
        },
        { id: msgId }
      );
      return;
    }

    if (data.eventType === "SUIKA_RESTART") {
      syncQueue.enqueue(
        () => {
          if (!state.active) return;
          ui.closeModal?.();
          resetRun(data.mode || "race", { resetQueue: false });
          updateHud();
        },
        { id: msgId, coalescingKey: "SUIKA_RESTART" }
      );
      return;
    }

    if (data.eventType === "SYNC_FULL") {
      syncQueue.enqueue(
        () => {
          if (!state.active) return;
          if (typeof data.score === "number") state.oppScore = data.score;
          if (typeof data.maxTier === "number") state.oppMaxTier = data.maxTier;
          if (data.mode && data.mode !== state.mode && state.balls.length === 0) {
            resetRun(data.mode || "race", { resetQueue: false });
          }
          updateHud();
        },
        { id: msgId, coalescingKey: "SYNC_FULL" }
      );
    }
  }

  attachWindowListeners();

  return {
    state,
    enter,
    enterAsGuest,
    exit,
    destroy,
    render: updateHud,
    syncFull: () =>
      net.send({
        gameType: "suika",
        eventType: "SYNC_FULL",
        mode: state.mode,
        score: state.score,
        maxTier: state.maxTier,
      }),
    getSyncStats: () => syncQueue.getStats(),
    handleRemoteMessage,
  };
}
