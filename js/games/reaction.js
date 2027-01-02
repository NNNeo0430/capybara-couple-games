// Capybara Lightning Reaction Duel (⚡ 闪电水豚反应对决 • Đấu Phản Xạ)
// Same-screen 2P split arena (Portrait top/bottom, Landscape left/right), Keyboard, AI Rival & Online WSS Sync
import { t, tShort, prefersReducedMotion } from "../i18n.js?v=22";
import { sound } from "../audio.js?v=22";
import { net } from "../network.js?v=22";
import { getSkinSrc } from "../skins.js?v=22";
import { createAnimationSyncQueue } from "../core/sync_queue.js?v=22";
import {
  celebrateVictory,
  showUnifiedSettlement,
  dismissUnifiedSettlement,
  spawnFloatingBadge,
} from "../fx.js?v=22";

const RX_WAIT_MIN_MS = 1500;
const RX_WAIT_MAX_MS = 4200;
const RX_TRAP_HOLD_MS = 1200;
const RX_TRAP_PROB = 0.25;
const RX_ROUND_PAUSE_MS = 1650;
const RX_ONLINE_GRACE_MS = 220;

const MAX_PARTICLES = 56;
const MAX_EMBERS = 22;
const MAX_DIRECT_SEEN = 200;

function rxPlaySfx(kind) {
  if (kind === "click") {
    if (typeof sound.playClick === "function") sound.playClick();
    else sound.playHop();
  } else if (kind === "countdown") {
    if (typeof sound.playCountdown === "function") sound.playCountdown(false);
    else sound.playTone(640, "sine", 0.08, 0, 0.09);
  } else if (kind === "go") {
    if (typeof sound.playCountdown === "function") sound.playCountdown(true);
    else sound.playClick();
  } else if (kind === "score") {
    if (typeof sound.playScore === "function") sound.playScore();
    else sound.playCoin();
  } else if (kind === "lose") {
    if (typeof sound.playLose === "function") sound.playLose();
    else sound.playAlert();
  } else if (kind === "boom") {
    sound.playBoom();
  } else if (kind === "sweet") {
    sound.playSweet();
  } else if (kind === "win") {
    sound.playWin();
  }
}

function rxPlaySignalSfx(isFake) {
  if (typeof sound.playReactionSignal === "function") {
    sound.playReactionSignal(!!isFake);
  } else {
    rxPlaySfx(isFake ? "lose" : "go");
  }
}

function rxPlayJudgeSfx(grade) {
  if (typeof sound.playReactionJudge === "function") {
    sound.playReactionJudge(grade);
  } else if (grade === "trap") {
    rxPlaySfx("boom");
  } else if (grade === "foul" || grade === "miss") {
    rxPlaySfx("lose");
  } else {
    rxPlaySfx("score");
  }
}

function rxPlayStreakSfx(streak) {
  if (typeof sound.playReactionStreak === "function") {
    sound.playReactionStreak(streak);
  } else {
    rxPlaySfx("sweet");
  }
}

function rxSpeedGrade(ms) {
  if (ms < 190) return tShort("⚡ 神速", "⚡ Siêu tốc");
  if (ms < 280) return tShort("🔥 闪电", "🔥 Tia chớp");
  if (ms < 400) return tShort("🍊 敏捷", "🍊 Nhanh nhẹn");
  return tShort("🐾 稳健", "🐾 Ổn định");
}

function rxGradeMeta(ms) {
  if (ms < 190) {
    return {
      tier: "S",
      zoneCls: "rx-grade-s",
      badgeCls: "grade-s",
      color: "#ffca28",
      ringOuter: "#ffca28",
      ringInner: "#fff59d",
      accent: "#ff8f00",
      scale: 1.24,
      stampText: (v) => t(`⚡ S 神速! · ${v}ms`, `⚡ S Siêu tốc! · ${v}ms`),
      shortGrade: () => tShort("⚡ S 神速", "⚡ S Siêu tốc"),
    };
  }
  if (ms < 280) {
    return {
      tier: "A",
      zoneCls: "rx-grade-a",
      badgeCls: "grade-a",
      color: "#00c853",
      ringOuter: "#00e676",
      ringInner: "#b9f6ca",
      accent: "#2e7d32",
      scale: 1.14,
      stampText: (v) => t(`✨ A 疾速! · ${v}ms`, `✨ A Thần tốc! · ${v}ms`),
      shortGrade: () => tShort("✨ A 疾速", "✨ A Thần tốc"),
    };
  }
  if (ms < 400) {
    return {
      tier: "B",
      zoneCls: "rx-grade-b",
      badgeCls: "grade-b",
      color: "#ff9800",
      ringOuter: "#ffa726",
      ringInner: "#ffe0b2",
      accent: "#ef6c00",
      scale: 1.04,
      stampText: (v) => t(`🍊 B 敏捷! · ${v}ms`, `🍊 B Nhanh nhẹn! · ${v}ms`),
      shortGrade: () => tShort("🍊 B 敏捷", "🍊 B Nhanh nhẹn"),
    };
  }
  return {
    tier: "C",
    zoneCls: "rx-grade-c",
    badgeCls: "grade-c",
    color: "#29b6f6",
    ringOuter: "#4fc3f7",
    ringInner: "#b3e5fc",
    accent: "#0288d1",
    scale: 0.96,
    stampText: (v) => t(`🐾 C 稳健 · ${v}ms`, `🐾 C Ổn định · ${v}ms`),
    shortGrade: () => tShort("🐾 C 稳健", "🐾 C Ổn định"),
  };
}

function rxFlameTier(streak) {
  if (streak >= 4) return 3;
  if (streak === 3) return 2;
  if (streak === 2) return 1;
  return 0;
}

function rxStreakLabel(streak) {
  if (streak >= 4) return tShort(`💙🔥 ${streak}连超神`, `💙🔥 Chuỗi ${streak}`);
  if (streak === 3) return tShort("⚡ 3连狂飙", "⚡ Chuỗi 3");
  if (streak === 2) return tShort("🔥 2连胜", "🔥 Chuỗi 2");
  return "";
}

function rxSpeedBarPct(ms) {
  if (!Number.isFinite(ms)) return 0;
  // 140ms => 100%, 620ms+ => 18%
  const ratio = 1 - Math.max(0, Math.min(480, ms - 140)) / 480;
  return Math.round(18 + ratio * 82);
}

function rxOpenRulesModal(ui) {
  const rows = [
    {
      ico: "👀",
      zh: "双方屏息等待中间水晶球出现信号，千万不要提前抢跑！",
      vi: "Chờ tín hiệu xuất hiện ở giữa, tuyệt đối không nhấn sớm!",
    },
    {
      ico: "🍊",
      zh: "75% 概率出现「金橘水豚 🍊」：谁反应最快（显示毫秒 ms）就赢下本回合！",
      vi: "75% ra Quýt Vàng 🍊: ai bấm nhanh hơn (tính bằng ms) sẽ thắng vòng!",
    },
    {
      ico: "💣",
      zh: "25% 概率出现「辛辣炸弹 💣」陷阱：千万别点！误点直接送对手 1 分；双方稳住 1.2 秒后将刷新真信号！",
      vi: "25% ra Bom Cay 💣 bẫy: ĐỪNG NHẤN! Bấm nhầm tặng đối thủ 1 điểm; giữ yên 1.2 giây sẽ đổi sang tín hiệu thật!",
    },
    {
      ico: "⌨️",
      zh: "操作方式：支持触屏/鼠标直接点击各自区域，或键盘 Lulu（A / 空格）vs Lumei（L / 回车）。",
      vi: "Điều khiển: chạm/click vùng của bạn hoặc phím Lulu (A / Space) vs Lumei (L / Enter).",
    },
  ];
  const customEl = document.getElementById("modal-custom");
  if (customEl) {
    customEl.innerHTML = `<div class="rules-list">${rows
      .map(
        (r) => `
      <div class="rule-item">
        <div class="rule-badge">${r.ico}</div>
        <div class="rule-body">
          <div class="rule-zh">${r.zh}</div>
          <div class="rule-vi">${r.vi}</div>
        </div>
      </div>`
      )
      .join("")}</div>`;
  }
  ui.openModal({
    ribbon: t("⚡ 闪电反应对决规则", "⚡ Luật Đấu Phản Xạ"),
    icon: "",
    title: t("毫秒级水豚反应 PK！", "Thi phản xạ Capybara từng mili-giây!"),
    desc: "",
    customHtmlReady: true,
    buttons: [{ text: t("明白啦！", "Đã hiểu!"), cls: "m-btn-green", onClick: ui.closeModal }],
  });
}

function drawFourPointStar(ctx, x, y, r, rot) {
  const inner = r * 0.36;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const ang = rot + (i * Math.PI) / 4;
    const px = x + Math.cos(ang) * rad;
    const py = y + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

export function createReactionEngine(ui) {
  const syncQueue = createAnimationSyncQueue({ maxQueue: 24, maxSeen: 200 });
  const directSeenIds = new Set();
  const directSeenOrder = [];
  let directProcessed = 0;
  let directDroppedDuplicates = 0;

  function rememberDirectId(id) {
    if (!id) return false;
    if (directSeenIds.has(id)) {
      directDroppedDuplicates += 1;
      return true;
    }
    directSeenIds.add(id);
    directSeenOrder.push(id);
    if (directSeenOrder.length > MAX_DIRECT_SEEN) {
      const oldest = directSeenOrder.shift();
      directSeenIds.delete(oldest);
    }
    return false;
  }

  function clearDirectSeen() {
    directSeenIds.clear();
    directSeenOrder.length = 0;
  }

  const state = {
    active: false,
    sessionGen: 0,
    matchGen: 0,
    targetWins: 3, // 3 = BO5, 4 = BO7
    vsAi: false,
    scores: [0, 0],
    streaks: [0, 0],
    maxStreaks: [0, 0],
    hitMsLog: [[], []],
    allHitMs: [],
    roundNum: 1,
    signalSeq: 0,
    phase: "waiting", // waiting | signal_good | signal_trap | round_result | match_over
    signalAt: 0,
    bestMs: Infinity,
    playerBestMs: [Infinity, Infinity],
    lastMsText: ["", ""],
    lastMsFoul: [false, false],
    lastGradeTier: ["", ""], // "S" | "A" | "B" | "C" | "foul" | "trap" | ""
    lastRoundWinner: -1,
    lastRoundReason: "",
    bannerText: "",
    tappedThisSignal: [false, false],
    pendingOnlineHits: {}, // { 0: ms, 1: ms }
    trapDodgedOnce: false,
    localFoulFeedbackSeq: -1,
    lastAppliedRoundEndKey: "",
    shakeToggle: false,
    streakPopToggle: [false, false],

    // FX Canvas state (demand-driven auto-sleep loop + tight dirty-rect clearing)
    canvas: null,
    ctx: null,
    canvasCssW: 360,
    canvasCssH: 360,
    canvasDirty: false,
    dirtyRect: null,
    particles: [],
    rings: [],
    rays: [],
    cracks: [],
    embers: [],
    lastFxTs: 0,
    lastEmberSpawnAt: [0, 0],
    rafId: null,
    resizeRafId: null,

    // Timers & listeners
    timers: [],
    boundKeyDown: null,
    boundResize: null,
    boundOrientation: null,
    zonePointerHandlers: [null, null],
  };

  // Cached DOM handles and incremental render diff cache (zero hot-path querySelector / innerHTML / img.src thrash)
  let dom = null;
  let renderCache = null;

  function createFreshRenderCache() {
    return {
      pillLead: [null, null],
      pillAvatarSrc: ["", ""],
      pillName: ["", ""],
      pillFlameTier: [0, 0],
      pipsTargetWins: 0,
      pipScores: [-1, -1],
      roundText: "",
      bestText: "",
      hubClass: "",
      orbIcon: "",
      orbLabel: "",
      bannerText: "",
      zoneLocked: [null, null],
      zoneGoGood: [null, null],
      zoneGoTrap: [null, null],
      zoneWinFlash: [null, null],
      zoneFoulFlash: [null, null],
      zoneGradeCls: ["", ""],
      zoneFlameTier: [0, 0],
      zoneAvatarSrc: ["", ""],
      zoneTitle: ["", ""],
      zoneCta: ["", ""],
      zoneKbd: ["", ""],
      msText: ["", ""],
      msShow: [null, null],
      msBadgeCls: ["", ""],
      streakText: ["", ""],
      streakShow: [null, null],
      streakTier: [0, 0],
      btnRestartText: "",
      btnRulesText: "",
    };
  }

  function addTimer(fn, ms) {
    const id = setTimeout(() => {
      state.timers = state.timers.filter((x) => x !== id);
      if (state.active) fn();
    }, ms);
    state.timers.push(id);
    return id;
  }

  function clearAllTimers() {
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
  }

  function clearFxEntities(clearCanvasNow = false) {
    state.particles.length = 0;
    state.rings.length = 0;
    state.rays.length = 0;
    state.cracks.length = 0;
    state.embers.length = 0;
    state.lastEmberSpawnAt = [0, 0];
    if (clearCanvasNow && state.ctx && state.canvasDirty) {
      clearDirtyRegion(state.ctx);
      state.canvasDirty = false;
      state.dirtyRect = null;
    }
  }

  function clearDirtyRegion(ctx) {
    if (state.dirtyRect) {
      const dr = state.dirtyRect;
      const x = Math.max(0, Math.floor(dr.minX));
      const y = Math.max(0, Math.floor(dr.minY));
      const w = Math.min(state.canvasCssW - x, Math.ceil(dr.maxX - x));
      const h = Math.min(state.canvasCssH - y, Math.ceil(dr.maxY - y));
      if (w > 0 && h > 0) {
        ctx.clearRect(x, y, w, h);
      }
    } else {
      ctx.clearRect(0, 0, state.canvasCssW, state.canvasCssH);
    }
  }

  function clearLoops() {
    clearAllTimers();
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.resizeRafId) {
      cancelAnimationFrame(state.resizeRafId);
      state.resizeRafId = null;
    }
  }

  function playerName(pid) {
    if (pid === 0) return tShort("噜噜", "Lulu");
    return state.vsAi ? tShort("水豚 AI", "Capy AI") : tShort("噜妹", "Lumei");
  }

  function canLocalControl(pid) {
    if (!state.active || state.phase === "match_over" || state.phase === "round_result") return false;
    if (net.mode === "online") {
      return net.role === pid;
    }
    if (state.vsAi && pid === 1) return false;
    return true;
  }

  function getZoneAnchor(pid) {
    const w = state.canvasCssW || 360;
    const h = state.canvasCssH || 360;
    const isLand = w > h;
    if (pid === 0) {
      return { x: isLand ? w * 0.25 : w * 0.5, y: isLand ? h * 0.5 : h * 0.75, w, h, isLand };
    }
    if (pid === 1) {
      return { x: isLand ? w * 0.75 : w * 0.5, y: isLand ? h * 0.5 : h * 0.25, w, h, isLand };
    }
    return { x: w * 0.5, y: h * 0.5, w, h, isLand };
  }

  function hasActiveFlame() {
    if (!state.active || state.phase === "match_over" || prefersReducedMotion()) return false;
    return state.streaks[0] >= 2 || state.streaks[1] >= 2;
  }

  function pushParticle(pt) {
    if (state.particles.length >= MAX_PARTICLES) {
      state.particles.shift();
    }
    state.particles.push(pt);
  }

  function spawnSignalFx(isTrap) {
    if (!state.canvas || !state.ctx) return;
    if (prefersReducedMotion()) return;
    const { x, y, w, h } = getZoneAnchor(-1);
    const minSide = Math.min(w, h);
    const now = performance.now();

    if (isTrap) {
      state.rings.push({
        x,
        y,
        r0: 32,
        r1: minSide * 0.42,
        col: "#ef5350",
        lw: 5,
        born: now,
        delay: 0,
        dur: 440,
      });
      state.rings.push({
        x,
        y,
        r0: 26,
        r1: minSide * 0.3,
        col: "#ff8a80",
        lw: 3,
        born: now,
        delay: 55,
        dur: 360,
      });
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + 0.25;
        state.cracks.push({
          x,
          y,
          ang,
          len: minSide * (0.16 + (i % 2) * 0.05),
          col: i % 2 === 0 ? "#ff5252" : "#ff8a80",
          born: now,
          dur: 360,
        });
      }
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.3;
        const spd = 2.4 + Math.random() * 2.8;
        pushParticle({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          r: 3 + Math.random() * 3.2,
          rot: ang,
          vrot: (Math.random() - 0.5) * 0.2,
          shape: "shard",
          col: i % 3 === 0 ? "#ffcdd2" : "#ef5350",
          born: now,
          life: 400 + Math.random() * 200,
          gravity: 0.07,
        });
      }
    } else {
      state.rings.push({
        x,
        y,
        r0: 36,
        r1: minSide * 0.46,
        col: "#ffca28",
        lw: 5.5,
        born: now,
        delay: 0,
        dur: 460,
      });
      state.rings.push({
        x,
        y,
        r0: 28,
        r1: minSide * 0.34,
        col: "#fff59d",
        lw: 3,
        born: now,
        delay: 50,
        dur: 380,
      });
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        state.rays.push({
          x,
          y,
          ang,
          rStart: 42,
          rEnd: minSide * 0.28,
          col: i % 2 === 0 ? "#ffd54f" : "#fffde7",
          lw: 2.5,
          born: now,
          dur: 280,
        });
      }
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.3;
        const spd = 2.0 + Math.random() * 3.0;
        pushParticle({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          r: 3.5 + Math.random() * 3.2,
          rot: ang,
          vrot: (Math.random() - 0.5) * 0.16,
          shape: "star",
          col: i % 2 === 0 ? "#ffd54f" : "#fffdf8",
          born: now,
          life: 440 + Math.random() * 200,
          gravity: 0.05,
        });
      }
    }
    ensureFxLoop();
  }

  function spawnFxBurst(pid, color, isBomb = false) {
    if (!state.canvas || !state.ctx || prefersReducedMotion()) return;
    const { x, y, w, h } = getZoneAnchor(pid);
    const now = performance.now();
    state.rings.push({
      x,
      y,
      r0: 14,
      r1: Math.min(w, h) * 0.4,
      col: color,
      lw: 4.5,
      born: now,
      delay: 0,
      dur: 480,
    });
    const count = isBomb ? 18 : 16;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.35;
      const spd = (isBomb ? 2.6 : 2.1) + Math.random() * 3.2;
      pushParticle({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 3 + Math.random() * 3.8,
        rot: ang,
        vrot: (Math.random() - 0.5) * 0.16,
        shape: isBomb ? "shard" : "dot",
        col: i % 3 === 0 ? "#fffdf8" : color,
        born: now,
        life: 460 + Math.random() * 220,
        gravity: 0.07,
      });
    }
    ensureFxLoop();
  }

  function spawnJudgmentFx(pid, kind, { ms = null, gradeMeta = null } = {}) {
    const anchor = getZoneAnchor(pid);
    const { x, y, w, h } = anchor;
    const minSide = Math.min(w, h);
    const reduced = prefersReducedMotion();
    const now = performance.now();
    const badgeY = Math.max(42, y - 16);

    if (kind === "good_hit" && gradeMeta) {
      // Bilingual graded floating stamp via H-layer GPU floating badge
      if (dom?.arenaWrap) {
        spawnFloatingBadge(dom.arenaWrap, {
          x,
          y: badgeY,
          text: gradeMeta.stampText(ms),
          color: gradeMeta.accent,
          scale: gradeMeta.scale,
        });
      }

      if (!reduced && state.canvas && state.ctx) {
        if (gradeMeta.tier === "S") {
          // S-Grade: dual-layer electric gold shockwaves + flare rays + 22 radiating gold stars
          state.rings.push({
            x,
            y,
            r0: 14,
            r1: minSide * 0.48,
            col: "#ffca28",
            lw: 6,
            born: now,
            delay: 0,
            dur: 520,
          });
          state.rings.push({
            x,
            y,
            r0: 10,
            r1: minSide * 0.36,
            col: "#fff59d",
            lw: 3.5,
            born: now,
            delay: 65,
            dur: 430,
          });
          for (let i = 0; i < 10; i++) {
            const ang = (i / 10) * Math.PI * 2 + 0.12;
            state.rays.push({
              x,
              y,
              ang,
              rStart: 18,
              rEnd: minSide * 0.32,
              col: i % 2 === 0 ? "#ffd54f" : "#40c4ff",
              lw: 2.8,
              born: now,
              dur: 320,
            });
          }
          const starCount = 22;
          for (let i = 0; i < starCount; i++) {
            const ang = (i / starCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.24;
            const spd = 2.6 + Math.random() * 4.1;
            const palette = ["#ffd54f", "#ff8f00", "#fffde7", "#40c4ff"];
            pushParticle({
              x,
              y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.5,
              r: 4.2 + Math.random() * 4.2,
              rot: Math.random() * Math.PI,
              vrot: (Math.random() - 0.5) * 0.24,
              shape: "star",
              col: palette[i % palette.length],
              born: now,
              life: 520 + Math.random() * 260,
              gravity: 0.06,
            });
          }
        } else if (gradeMeta.tier === "A") {
          // A-Grade: emerald flowing shockwave + 16 mint/emerald stardust
          state.rings.push({
            x,
            y,
            r0: 14,
            r1: minSide * 0.42,
            col: "#00e676",
            lw: 5,
            born: now,
            delay: 0,
            dur: 480,
          });
          state.rings.push({
            x,
            y,
            r0: 10,
            r1: minSide * 0.3,
            col: "#b9f6ca",
            lw: 3,
            born: now,
            delay: 60,
            dur: 380,
          });
          for (let i = 0; i < 16; i++) {
            const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.28;
            const spd = 2.1 + Math.random() * 3.3;
            pushParticle({
              x,
              y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.3,
              r: 3.5 + Math.random() * 3.4,
              rot: Math.random() * Math.PI,
              vrot: (Math.random() - 0.5) * 0.18,
              shape: i % 2 === 0 ? "star" : "dot",
              col: i % 3 === 0 ? "#e8f5e9" : i % 2 === 0 ? "#00e676" : "#69f0ae",
              born: now,
              life: 480 + Math.random() * 220,
              gravity: 0.055,
            });
          }
        } else if (gradeMeta.tier === "B") {
          // B-Grade: warm orange expanding ring + 12 amber sparks
          state.rings.push({
            x,
            y,
            r0: 14,
            r1: minSide * 0.36,
            col: "#ffa726",
            lw: 4.5,
            born: now,
            delay: 0,
            dur: 450,
          });
          for (let i = 0; i < 12; i++) {
            const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.3;
            const spd = 1.8 + Math.random() * 2.6;
            pushParticle({
              x,
              y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              r: 3.2 + Math.random() * 2.8,
              rot: ang,
              vrot: 0.12,
              shape: i % 3 === 0 ? "star" : "dot",
              col: i % 2 === 0 ? "#ff9800" : "#ffe0b2",
              born: now,
              life: 420 + Math.random() * 180,
              gravity: 0.06,
            });
          }
        } else {
          // C-Grade: soft sky-blue ripple + 8 gentle particles
          state.rings.push({
            x,
            y,
            r0: 14,
            r1: minSide * 0.3,
            col: "#4fc3f7",
            lw: 3.5,
            born: now,
            delay: 0,
            dur: 420,
          });
          for (let i = 0; i < 8; i++) {
            const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.35;
            const spd = 1.4 + Math.random() * 2.0;
            pushParticle({
              x,
              y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              r: 2.8 + Math.random() * 2.2,
              rot: 0,
              vrot: 0,
              shape: "dot",
              col: i % 2 === 0 ? "#4fc3f7" : "#e1f5fe",
              born: now,
              life: 380 + Math.random() * 160,
              gravity: 0.04,
            });
          }
        }
        ensureFxLoop();
      }
      return;
    }

    // Foul / Trap warning FX
    const isTrap = kind === "trap_hit";
    const warnText = isTrap
      ? t("💥 踩中陷阱!", "💥 Trúng bẫy bom!")
      : t("🚫 抢跑犯规!", "🚫 Phạm lỗi nhấn sớm!");
    if (dom?.arenaWrap) {
      spawnFloatingBadge(dom.arenaWrap, {
        x,
        y: badgeY,
        text: warnText,
        color: isTrap ? "#c62828" : "#e53935",
        scale: 1.08,
      });
    }

    if (!reduced && state.canvas && state.ctx) {
      state.rings.push({
        x,
        y,
        r0: 14,
        r1: minSide * 0.4,
        col: "#ff5252",
        lw: 5,
        born: now,
        delay: 0,
        dur: 440,
      });
      for (let i = 0; i < 7; i++) {
        const ang = (i / 7) * Math.PI * 2 + 0.18;
        state.cracks.push({
          x,
          y,
          ang,
          len: minSide * (0.16 + (i % 3) * 0.04),
          col: i % 2 === 0 ? "#ff5252" : "#ff8a80",
          born: now,
          dur: 410,
        });
      }
      const shardCount = isTrap ? 16 : 12;
      for (let i = 0; i < shardCount; i++) {
        const ang = (i / shardCount) * Math.PI * 2 + Math.random() * 0.32;
        const spd = 2.2 + Math.random() * 3.1;
        pushParticle({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          r: 3.2 + Math.random() * 3.4,
          rot: ang,
          vrot: (Math.random() - 0.5) * 0.24,
          shape: "shard",
          col: i % 3 === 0 ? "#ffcdd2" : "#ff5252",
          born: now,
          life: 420 + Math.random() * 200,
          gravity: 0.08,
        });
      }
      ensureFxLoop();
    }
  }

  function triggerArenaShake() {
    if (prefersReducedMotion()) return;
    const arena = dom?.arenaWrap;
    if (!arena) return;
    state.shakeToggle = !state.shakeToggle;
    arena.classList.remove("rx-shake", "rx-shake-a", "rx-shake-b");
    arena.classList.add(state.shakeToggle ? "rx-shake-a" : "rx-shake-b");
  }

  function triggerStreakPop(pid) {
    if (prefersReducedMotion()) return;
    const el = dom?.zones?.[pid]?.streakBadge;
    if (!el) return;
    state.streakPopToggle[pid] = !state.streakPopToggle[pid];
    el.classList.remove("rx-streak-pop-a", "rx-streak-pop-b");
    el.classList.add(state.streakPopToggle[pid] ? "rx-streak-pop-a" : "rx-streak-pop-b");
  }

  function flashZonePress(pid) {
    const el = dom?.zones?.[pid]?.root;
    if (!el) return;
    el.classList.add("rx-pressed");
    addTimer(() => {
      const z = dom?.zones?.[pid]?.root;
      if (z) z.classList.remove("rx-pressed");
    }, 140);
  }

  function spawnStreakEmber(pid, level, now) {
    if (state.embers.length >= MAX_EMBERS) return;
    const w = state.canvasCssW || 360;
    const h = state.canvasCssH || 360;
    const isLand = w > h;
    let x;
    let y;
    if (isLand) {
      const padX = 14;
      const halfW = w * 0.5;
      const minX = pid === 0 ? padX : halfW + padX;
      const maxX = pid === 0 ? halfW - padX : w - padX;
      // Bias embers along edges and lower portion of the active half-court
      const edgeBias = Math.random();
      if (edgeBias < 0.35) {
        x = minX + Math.random() * 24;
        y = h * (0.28 + Math.random() * 0.68);
      } else if (edgeBias < 0.7) {
        x = maxX - Math.random() * 24;
        y = h * (0.28 + Math.random() * 0.68);
      } else {
        x = minX + Math.random() * Math.max(20, maxX - minX);
        y = h - 10 - Math.random() * 26;
      }
    } else {
      const halfH = h * 0.5;
      const topY = pid === 1 ? 14 : halfH + 14;
      const botY = pid === 1 ? halfH - 14 : h - 14;
      const edgeBias = Math.random();
      if (edgeBias < 0.32) {
        x = 12 + Math.random() * 22;
        y = topY + Math.random() * Math.max(20, botY - topY);
      } else if (edgeBias < 0.64) {
        x = w - 12 - Math.random() * 22;
        y = topY + Math.random() * Math.max(20, botY - topY);
      } else {
        x = 16 + Math.random() * Math.max(20, w - 32);
        y = botY - Math.random() * 20;
      }
    }

    const palette =
      level >= 3
        ? ["#29b6f6", "#80d8ff", "#ffd54f", "#ffab00"]
        : level === 2
          ? ["#ff6d00", "#ffab00", "#fff176", "#ff3d00"]
          : ["#ff9800", "#ffb74d", "#ffd54f"];
    const col = palette[Math.floor(Math.random() * palette.length)];

    state.embers.push({
      x,
      y,
      vy: -(0.75 + Math.random() * (0.85 + level * 0.28)),
      swayAmp: 0.35 + Math.random() * 0.45,
      swayPhase: Math.random() * Math.PI * 2,
      r: 2.0 + Math.random() * (1.8 + level * 0.45),
      col,
      born: now,
      life: 620 + Math.random() * 380,
    });
  }

  function startRound(roundNum = state.roundNum, { forceGoodAfterTrap = false } = {}) {
    clearAllTimers();
    state.roundNum = roundNum;
    state.phase = "waiting";
    state.signalAt = 0;
    state.tappedThisSignal = [false, false];
    state.pendingOnlineHits = {};
    state.localFoulFeedbackSeq = -1;
    if (!forceGoodAfterTrap) {
      state.trapDodgedOnce = false;
      state.lastMsText = ["", ""];
      state.lastMsFoul = [false, false];
      state.lastGradeTier = ["", ""];
      state.lastRoundWinner = -1;
      state.lastRoundReason = "";
      state.bannerText = `👀 ${t("屏息等待金橘信号… 别抢跑！", "Chờ tín hiệu Quýt Vàng... Đừng bấm sớm!")}`;
    } else {
      state.bannerText = `😎 ${t("识破炸弹！真信号随时出现…", "Né bẫy thành công! Tín hiệu thật sắp ra...")}`;
    }

    rxPlaySfx("countdown");
    render();
    if (hasActiveFlame()) ensureFxLoop();

    // Online guest waits for host signal
    if (net.mode === "online" && net.role === 1) return;

    if (net.mode === "online" && net.role === 0) {
      net.send({
        gameType: "reaction",
        eventType: "RX_WAIT",
        roundNum: state.roundNum,
        forceGoodAfterTrap,
      });
    }

    const waitMs = forceGoodAfterTrap
      ? 900 + Math.floor(Math.random() * 1400)
      : RX_WAIT_MIN_MS + Math.floor(Math.random() * (RX_WAIT_MAX_MS - RX_WAIT_MIN_MS));

    addTimer(() => {
      if (state.phase !== "waiting") return;
      const isTrap = !forceGoodAfterTrap && !state.trapDodgedOnce && Math.random() < RX_TRAP_PROB;
      state.signalSeq += 1;
      const signalType = isTrap ? "trap" : "good";

      if (net.mode === "online" && net.role === 0) {
        net.send({
          gameType: "reaction",
          eventType: "RX_SIGNAL",
          roundNum: state.roundNum,
          seq: state.signalSeq,
          signalType,
        });
      }
      activateSignal(signalType, state.signalSeq);
    }, waitMs);
  }

  function activateSignal(signalType, seq) {
    state.signalSeq = seq;
    state.tappedThisSignal = [false, false];
    state.pendingOnlineHits = {};
    state.signalAt = performance.now();

    if (signalType === "trap") {
      state.phase = "signal_trap";
      state.bannerText = `💣 ${t("辣味炸弹陷阱！千万别点！", "BOM CAY BẪY! ĐỪNG NHẤN!")}`;
      rxPlaySignalSfx(true);
      spawnSignalFx(true);
      render();

      // Local AI occasionally falls for trap (12%) for comedic couple fun
      if (net.mode === "local" && state.vsAi && Math.random() < 0.12) {
        const aiMistakeMs = 290 + Math.floor(Math.random() * 260);
        addTimer(() => {
          if (state.phase === "signal_trap" && state.signalSeq === seq) {
            handlePlayerTap(1, true);
          }
        }, aiMistakeMs);
      }

      // Host or local manages 1.2s steady hold -> fresh real signal
      if (net.mode === "local" || net.role === 0) {
        addTimer(() => {
          if (state.phase !== "signal_trap" || state.signalSeq !== seq) return;
          state.trapDodgedOnce = true;
          rxPlaySfx("sweet");
          spawnFxBurst(-1, "#66bb6a", false);
          if (dom?.arenaWrap) {
            const center = getZoneAnchor(-1);
            spawnFloatingBadge(dom.arenaWrap, {
              x: center.x,
              y: Math.max(44, center.y - 52),
              text: t("😎 识破陷阱!", "😎 Né bẫy chuẩn!"),
              color: "#2e7d32",
              scale: 1.0,
            });
          }
          startRound(state.roundNum, { forceGoodAfterTrap: true });
        }, RX_TRAP_HOLD_MS);
      }
      return;
    }

    // Good golden orange signal!
    state.phase = "signal_good";
    state.bannerText = `🍊 ${t("金橘水豚出现！立刻抢点！", "QUÝT VÀNG XUẤT HIỆN! BẤM NGAY!")}`;
    rxPlaySignalSfx(false);
    spawnSignalFx(false);
    render();

    if (net.mode === "local" && state.vsAi) {
      const aiReactMs = 265 + Math.floor(Math.random() * 235);
      addTimer(() => {
        if (state.phase === "signal_good" && state.signalSeq === seq) {
          handlePlayerTap(1, true);
        }
      }, aiReactMs);
    }
  }

  function presentRoundOutcome({ winnerPid, reason, ms = null, offenderPid = null, suppressLocalFoulEcho = false }) {
    state.phase = "round_result";
    state.lastRoundWinner = winnerPid;
    state.lastRoundReason = reason;

    // Update win streaks & max streaks for both players
    if (winnerPid === 0 || winnerPid === 1) {
      state.streaks[winnerPid] += 1;
      state.streaks[1 - winnerPid] = 0;
      if (state.streaks[winnerPid] > state.maxStreaks[winnerPid]) {
        state.maxStreaks[winnerPid] = state.streaks[winnerPid];
      }
    }

    if (reason === "good_hit" && typeof ms === "number") {
      if (ms < state.bestMs) state.bestMs = ms;
      if (ms < state.playerBestMs[winnerPid]) state.playerBestMs[winnerPid] = ms;
      state.hitMsLog[winnerPid].push(ms);
      state.allHitMs.push(ms);

      const gradeMeta = rxGradeMeta(ms);
      state.lastGradeTier[winnerPid] = gradeMeta.tier;
      state.lastGradeTier[1 - winnerPid] = "";
      state.lastMsText[winnerPid] = `⚡ ${ms} ms · ${rxSpeedGrade(ms)}`;
      state.lastMsFoul[winnerPid] = false;
      state.lastMsText[1 - winnerPid] = tShort("慢了一步", "Chậm hơn chút");
      state.lastMsFoul[1 - winnerPid] = false;
      state.bannerText = t(
        `🎉 ${playerName(winnerPid)} ${ms} ms ${gradeMeta.shortGrade()} +1 分！`,
        `🎉 ${playerName(winnerPid)} ${ms} ms ${gradeMeta.shortGrade()} +1 điểm!`
      );

      rxPlayJudgeSfx(gradeMeta.tier);
      spawnJudgmentFx(winnerPid, "good_hit", { ms, gradeMeta });
    } else if (reason === "false_start") {
      const foulPid = offenderPid !== null ? offenderPid : 1 - winnerPid;
      state.lastGradeTier[foulPid] = "foul";
      state.lastGradeTier[winnerPid] = "";
      state.lastMsText[foulPid] = tShort("🚫 抢跑犯规!", "🚫 Nhấn sớm!");
      state.lastMsFoul[foulPid] = true;
      state.lastMsText[winnerPid] = tShort("🎁 获赠 +1 分", "🎁 Nhận +1 điểm");
      state.lastMsFoul[winnerPid] = false;
      state.bannerText = t(
        `🚫 ${playerName(foulPid)} 抢跑犯规！${playerName(winnerPid)} +1 分`,
        `🚫 ${playerName(foulPid)} nhấn sớm! ${playerName(winnerPid)} +1 điểm`
      );
      if (!suppressLocalFoulEcho) {
        triggerArenaShake();
        rxPlayJudgeSfx("foul");
        spawnJudgmentFx(foulPid, "false_start");
      }
    } else if (reason === "trap_hit") {
      const foulPid = offenderPid !== null ? offenderPid : 1 - winnerPid;
      state.lastGradeTier[foulPid] = "trap";
      state.lastGradeTier[winnerPid] = "";
      state.lastMsText[foulPid] = tShort("💥 踩中炸弹!", "💥 Trúng bom!");
      state.lastMsFoul[foulPid] = true;
      state.lastMsText[winnerPid] = tShort("😎 冷静得分 +1", "😎 Bình tĩnh +1");
      state.lastMsFoul[winnerPid] = false;
      state.bannerText = t(
        `💥 ${playerName(foulPid)} 误点炸弹！${playerName(winnerPid)} +1 分`,
        `💥 ${playerName(foulPid)} bấm trúng bom! ${playerName(winnerPid)} +1 điểm`
      );
      if (!suppressLocalFoulEcho) {
        triggerArenaShake();
        rxPlayJudgeSfx("trap");
        spawnJudgmentFx(foulPid, "trap_hit");
      }
    }

    render();

    // Ignite streak flame SFX & pop animation when winning streak reaches >= 2
    if ((winnerPid === 0 || winnerPid === 1) && state.streaks[winnerPid] >= 2) {
      rxPlayStreakSfx(state.streaks[winnerPid]);
      triggerStreakPop(winnerPid);
      if (hasActiveFlame()) ensureFxLoop();
    }
  }

  function applyRoundResult({ winnerPid, reason, ms = null, offenderPid = null }) {
    if (state.phase === "round_result" || state.phase === "match_over") return;
    clearAllTimers();
    state.scores[winnerPid] += 1;

    presentRoundOutcome({ winnerPid, reason, ms, offenderPid });

    const matchOver = state.scores[winnerPid] >= state.targetWins;

    if (net.mode === "online" && net.role === 0) {
      net.send({
        gameType: "reaction",
        eventType: "RX_ROUND_END",
        roundNum: state.roundNum,
        winnerPid,
        reason,
        ms,
        offenderPid,
        scores: [...state.scores],
        bestMs: Number.isFinite(state.bestMs) ? state.bestMs : null,
        playerBestMs: state.playerBestMs.map((v) => (Number.isFinite(v) ? v : null)),
        matchOver,
      });
    }

    if (matchOver) {
      addTimer(() => finishMatch(winnerPid), 950);
    } else if (net.mode === "local" || net.role === 0) {
      addTimer(() => {
        startRound(state.roundNum + 1);
      }, RX_ROUND_PAUSE_MS);
    }
  }

  function computeMatchStats() {
    const bestMsOut = Number.isFinite(state.bestMs) ? state.bestMs : null;
    const avgMsOut =
      state.allHitMs.length > 0
        ? Math.round(state.allHitMs.reduce((a, b) => a + b, 0) / state.allHitMs.length)
        : null;
    const topStreak = Math.max(state.maxStreaks[0], state.maxStreaks[1]);
    const evalMs = avgMsOut !== null ? avgMsOut : bestMsOut;
    const overallGrade = evalMs !== null ? rxGradeMeta(evalMs) : null;
    return { bestMsOut, avgMsOut, topStreak, overallGrade };
  }

  function openResultModal(winnerId) {
    if (!state.active || state.phase !== "match_over") return;
    const isDraw = winnerId !== 0 && winnerId !== 1;
    const boLabel = state.targetWins === 4 ? "BO7" : "BO5";
    const loserScore = isDraw ? state.scores[0] : state.scores[1 - winnerId];
    const { bestMsOut, avgMsOut, topStreak, overallGrade } = computeMatchStats();

    const p0BestNum = state.playerBestMs[0];
    const p1BestNum = state.playerBestMs[1];
    const p0Best = Number.isFinite(p0BestNum) ? `${p0BestNum} ms` : "--";
    const p1Best = Number.isFinite(p1BestNum) ? `${p1BestNum} ms` : "--";
    const p0BarPct = rxSpeedBarPct(p0BestNum);
    const p1BarPct = rxSpeedBarPct(p1BestNum);
    const perfectTag = !isDraw && loserScore === 0 ? t("✨ 零封完胜！", "✨ Chiến thắng tuyệt đối!") : "";
    const accentColor = isDraw ? "#ffca28" : winnerId === 0 ? "#ff8f00" : "#ec407a";

    const customEl = document.getElementById("modal-custom");
    if (customEl) {
      customEl.innerHTML = `
        <div class="duel-arena">
          <div class="duel-box">
            <img class="duel-avatar p0${winnerId === 0 ? " win" : ""}" src="${getSkinSrc(0)}" alt="Lulu" />
            <div class="duel-name">🧡 ${playerName(0)}</div>
            <div class="duel-die${winnerId === 0 ? " win" : ""}">${state.scores[0]}</div>
            <div style="font-size:10.5px;font-weight:800;color:#8d4e2a;">⚡ ${p0Best}</div>
          </div>
          <div class="duel-vs">${boLabel}</div>
          <div class="duel-box">
            <img class="duel-avatar p1${winnerId === 1 ? " win" : ""}" src="${getSkinSrc(1)}" alt="Lumei" />
            <div class="duel-name">${state.vsAi ? "🤖" : "💖"} ${playerName(1)}</div>
            <div class="duel-die${winnerId === 1 ? " win" : ""}">${state.scores[1]}</div>
            <div style="font-size:10.5px;font-weight:800;color:#8d4e2a;">⚡ ${p1Best}</div>
          </div>
        </div>
        <div class="rx-modal-metrics">
          <div class="rx-bar-row">
            <div class="rx-bar-head">
              <span>🧡 ${playerName(0)} · ${tShort("最快", "Nhanh nhất")}</span>
              <span>${p0Best}</span>
            </div>
            <div class="rx-bar-track"><div class="rx-bar-fill p0" style="width:${p0BarPct}%"></div></div>
          </div>
          <div class="rx-bar-row">
            <div class="rx-bar-head">
              <span>${state.vsAi ? "🤖" : "💖"} ${playerName(1)} · ${tShort("最快", "Nhanh nhất")}</span>
              <span>${p1Best}</span>
            </div>
            <div class="rx-bar-track"><div class="rx-bar-fill p1" style="width:${p1BarPct}%"></div></div>
          </div>
          <div class="rx-summary-chips">
            <span class="rx-summary-chip">⏱️ ${tShort("平均", "TB")}: ${avgMsOut !== null ? `${avgMsOut} ms` : "--"}</span>
            <span class="rx-summary-chip">🔥 ${tShort("最高连击", "Chuỗi max")}: ${topStreak}</span>
            ${
              overallGrade
                ? `<span class="rx-summary-chip rx-grade-stamp-chip ${overallGrade.badgeCls}">${tShort("综合评级", "Hạng")}: ${overallGrade.shortGrade()}</span>`
                : ""
            }
          </div>
        </div>
        ${
          bestMsOut !== null
            ? `<div class="duel-result-banner">${t(`⚡ 全场最快反应：${bestMsOut} ms`, `⚡ Phản xạ nhanh nhất: ${bestMsOut} ms`)}${perfectTag ? " · " + perfectTag : ""}</div>`
            : perfectTag
              ? `<div class="duel-result-banner">${perfectTag}</div>`
              : ""
        }
      `;
    }

    const modalTitle = isDraw
      ? t("🤝 旗鼓相当 · 闪电平局！", "🤝 Hòa nhau kịch tính!")
      : t(`🏆 ${playerName(winnerId)} 夺得闪电冠军！`, `🏆 ${playerName(winnerId)} vô địch phản xạ!`);

    ui.openModal({
      ribbon: t("⚡ 闪电反应对决结算", "⚡ Kết Quả Đấu Phản Xạ"),
      icon: "",
      title: modalTitle,
      desc: "",
      customHtmlReady: true,
      celebrate: !isDraw,
      celebrateColor: accentColor,
      celebrateIntensity: isDraw ? "light" : "normal",
      buttons: [
        {
          text: t("🔄 再来一局", "🔄 Đấu lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            restartMatch(true);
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
  }

  function finishMatch(winnerId) {
    if (state.phase === "match_over") return;
    clearAllTimers();
    state.phase = "match_over";
    const expectedMatchGen = state.matchGen;
    const isDraw = winnerId !== 0 && winnerId !== 1;
    const loserScore = isDraw ? state.scores[0] : state.scores[1 - winnerId];
    const { bestMsOut, avgMsOut, topStreak, overallGrade } = computeMatchStats();

    rxPlaySfx("win");
    spawnFxBurst(isDraw ? -1 : winnerId, isDraw ? "#ffca28" : winnerId === 0 ? "#ffca28" : "#f48fb1", false);

    if (!isDraw) {
      ui.recordResult?.({
        game: "reaction",
        winner: winnerId,
        scores: [...state.scores],
        isAi: state.vsAi,
        meta: {
          bestMs: bestMsOut,
          perfectWin: loserScore === 0,
        },
      });
    }

    render();

    const boLabel = state.targetWins === 4 ? "BO7" : "BO5";
    const accentColor = isDraw ? "#ffca28" : winnerId === 0 ? "#ff8f00" : "#ec407a";
    const winTitle = isDraw
      ? t("🤝 旗鼓相当 · 闪电平局！", "🤝 Hòa nhau kịch tính!")
      : t(`🏆 ${playerName(winnerId)} 夺得闪电冠军！`, `🏆 ${playerName(winnerId)} vô địch phản xạ!`);
    const subtitle = isDraw
      ? t("双方旗鼓相当，再来一局决出闪电之王！", "Ngang tài ngang sức, làm thêm ván nữa nhé!")
      : loserScore === 0
        ? t("✨ 零封完胜 · 毫秒级绝杀！", "✨ Thắng tuyệt đối · Phản xạ đỉnh cao!")
        : t(`⚡ ${boLabel} 闪电反应对决胜利`, `⚡ Chiến thắng Đấu Phản Xạ ${boLabel}`);

    const stats = [
      {
        label: t("最终比分", "Tỷ số chung cuộc"),
        value: `${playerName(0)} ${state.scores[0]} : ${state.scores[1]} ${playerName(1)} (${boLabel})`,
        highlight: true,
      },
      {
        label: t("最快反应", "Phản xạ nhanh nhất"),
        value: bestMsOut !== null ? `${bestMsOut} ms` : "--",
      },
      {
        label: t("平均反应", "Phản xạ trung bình"),
        value: avgMsOut !== null ? `${avgMsOut} ms` : "--",
      },
      {
        label: t("最高连击", "Chuỗi thắng cao nhất"),
        value: topStreak > 0 ? `🔥 ${topStreak} ${tShort("连胜", "chuỗi")}` : "--",
      },
      {
        label: t("综合速度评级", "Xếp hạng tốc độ"),
        value: overallGrade ? overallGrade.shortGrade() : tShort("🐾 稳健", "🐾 Ổn định"),
        highlight: overallGrade?.tier === "S" || overallGrade?.tier === "A",
      },
    ];

    celebrateVictory({
      title: winTitle,
      color: accentColor,
      intensity: isDraw ? "light" : "grand",
    });

    void showUnifiedSettlement({
      container: dom?.stage || document.getElementById("arcade-stage"),
      badge: isDraw ? "🤝" : "👑",
      title: winTitle,
      subtitle,
      winnerAvatar: isDraw ? "" : getSkinSrc(winnerId),
      winnerName: isDraw ? "" : playerName(winnerId),
      accentColor,
      stats,
      autoCloseMs: 2800,
      skipHint: t("轻点跳过查看结算", "Chạm để xem kết quả"),
      onClose: () => {
        if (state.active && state.matchGen === expectedMatchGen && state.phase === "match_over") {
          openResultModal(winnerId);
        }
      },
    });
  }

  function resolveOnlineGoodHits(seq) {
    if (state.phase !== "signal_good" || state.signalSeq !== seq) return;
    const h0 = state.pendingOnlineHits[0];
    const h1 = state.pendingOnlineHits[1];
    if (typeof h0 === "number" && typeof h1 === "number") {
      const winnerPid = h0 <= h1 ? 0 : 1;
      applyRoundResult({ winnerPid, reason: "good_hit", ms: winnerPid === 0 ? h0 : h1 });
    } else if (typeof h0 === "number") {
      applyRoundResult({ winnerPid: 0, reason: "good_hit", ms: h0 });
    } else if (typeof h1 === "number") {
      applyRoundResult({ winnerPid: 1, reason: "good_hit", ms: h1 });
    }
  }

  function handlePlayerTap(pid, fromAi = false) {
    if (!state.active) return;
    if (!fromAi && !canLocalControl(pid)) return;
    if (state.phase === "round_result" || state.phase === "match_over") return;

    flashZonePress(pid);

    // 1. False start during waiting
    if (state.phase === "waiting") {
      if (net.mode === "online" && net.role === 1) {
        net.send({
          gameType: "reaction",
          eventType: "RX_TAP",
          roundNum: state.roundNum,
          seq: state.signalSeq,
          kind: "false_start",
          pid,
        });
        state.localFoulFeedbackSeq = state.roundNum;
        state.lastMsText[pid] = tShort("🚫 抢跑！", "🚫 Nhấn sớm!");
        state.lastMsFoul[pid] = true;
        state.lastGradeTier[pid] = "foul";
        triggerArenaShake();
        rxPlayJudgeSfx("foul");
        spawnJudgmentFx(pid, "false_start");
        render();
        return;
      }
      applyRoundResult({ winnerPid: 1 - pid, reason: "false_start", offenderPid: pid });
      return;
    }

    // 2. Hit decoy bomb trap
    if (state.phase === "signal_trap") {
      if (state.tappedThisSignal[pid]) return;
      state.tappedThisSignal[pid] = true;
      if (net.mode === "online" && net.role === 1) {
        net.send({
          gameType: "reaction",
          eventType: "RX_TAP",
          roundNum: state.roundNum,
          seq: state.signalSeq,
          kind: "trap_hit",
          pid,
        });
        state.localFoulFeedbackSeq = state.roundNum;
        state.lastMsText[pid] = tShort("💥 踩中炸弹!", "💥 Trúng bom!");
        state.lastMsFoul[pid] = true;
        state.lastGradeTier[pid] = "trap";
        triggerArenaShake();
        rxPlayJudgeSfx("trap");
        spawnJudgmentFx(pid, "trap_hit");
        render();
        return;
      }
      applyRoundResult({ winnerPid: 1 - pid, reason: "trap_hit", offenderPid: pid });
      return;
    }

    // 3. Valid tap on Gold Capybara Orange!
    if (state.phase === "signal_good") {
      if (state.tappedThisSignal[pid]) return;
      state.tappedThisSignal[pid] = true;
      const ms = Math.max(1, Math.round(performance.now() - state.signalAt));

      if (net.mode === "online") {
        if (net.role === 1) {
          state.lastMsText[pid] = `⚡ ${ms} ms`;
          state.lastMsFoul[pid] = false;
          rxPlaySfx("click");
          render();
          net.send({
            gameType: "reaction",
            eventType: "RX_TAP",
            roundNum: state.roundNum,
            seq: state.signalSeq,
            kind: "good_hit",
            pid,
            ms,
          });
          return;
        }
        // Host records its own ms and grants brief grace window for P2 in-flight packet
        state.pendingOnlineHits[pid] = ms;
        state.lastMsText[pid] = `⚡ ${ms} ms`;
        state.lastMsFoul[pid] = false;
        render();
        const curSeq = state.signalSeq;
        if (typeof state.pendingOnlineHits[1 - pid] === "number") {
          resolveOnlineGoodHits(curSeq);
        } else {
          addTimer(() => resolveOnlineGoodHits(curSeq), RX_ONLINE_GRACE_MS);
        }
        return;
      }

      // Local 2P or vsAi: instant win!
      applyRoundResult({ winnerPid: pid, reason: "good_hit", ms });
    }
  }

  function resetMatchState() {
    state.scores = [0, 0];
    state.streaks = [0, 0];
    state.maxStreaks = [0, 0];
    state.hitMsLog = [[], []];
    state.allHitMs = [];
    state.roundNum = 1;
    state.signalSeq = 0;
    state.bestMs = Infinity;
    state.playerBestMs = [Infinity, Infinity];
    state.lastMsText = ["", ""];
    state.lastMsFoul = [false, false];
    state.lastGradeTier = ["", ""];
    state.lastRoundWinner = -1;
    state.lastRoundReason = "";
    state.trapDodgedOnce = false;
    state.localFoulFeedbackSeq = -1;
    state.lastAppliedRoundEndKey = "";
  }

  function restartMatch(broadcast = false, { resetQueue = true } = {}) {
    state.matchGen += 1;
    dismissUnifiedSettlement();
    clearAllTimers();
    if (resetQueue) syncQueue.reset();
    clearDirectSeen();
    resetMatchState();
    clearFxEntities(true);

    if (broadcast && net.mode === "online") {
      net.send({
        gameType: "reaction",
        eventType: "RX_RESTART",
        targetWins: state.targetWins,
      });
    }
    startRound(1);
  }

  function resizeFxCanvas() {
    const wrap = dom?.arenaWrap;
    if (!wrap || !state.canvas || !state.ctx) return;
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(100, Math.floor(rect.width));
    const cssH = Math.max(100, Math.floor(rect.height));
    state.canvasCssW = cssW;
    state.canvasCssH = cssH;
    state.canvas.width = Math.round(cssW * dpr);
    state.canvas.height = Math.round(cssH * dpr);
    state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    state.canvasDirty = false;
    state.dirtyRect = null;
  }

  function fxTick(now) {
    state.rafId = null;
    if (!state.active || !state.canvas || !state.ctx) return;

    const flameActive = hasActiveFlame();
    if (flameActive) {
      for (let pid = 0; pid <= 1; pid++) {
        const level = rxFlameTier(state.streaks[pid]);
        if (level <= 0) continue;
        const interval = level >= 3 ? 58 : level === 2 ? 75 : 98;
        if (now - state.lastEmberSpawnAt[pid] >= interval) {
          state.lastEmberSpawnAt[pid] = now;
          spawnStreakEmber(pid, level, now);
        }
      }
    }

    const hasWork =
      state.rings.length > 0 ||
      state.rays.length > 0 ||
      state.cracks.length > 0 ||
      state.particles.length > 0 ||
      state.embers.length > 0 ||
      flameActive;

    if (!hasWork) {
      if (state.canvasDirty) {
        clearDirtyRegion(state.ctx);
        state.canvasDirty = false;
        state.dirtyRect = null;
      }
      state.lastFxTs = 0;
      return;
    }

    const dt = state.lastFxTs > 0 ? Math.min(34, Math.max(4, now - state.lastFxTs)) / 16.67 : 1;
    state.lastFxTs = now;

    const ctx = state.ctx;
    if (state.canvasDirty) {
      clearDirtyRegion(ctx);
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const markDirty = (x0, y0, x1, y1) => {
      if (x0 < minX) minX = x0;
      if (y0 < minY) minY = y0;
      if (x1 > maxX) maxX = x1;
      if (y1 > maxY) maxY = y1;
    };

    // 1. Shockwave rings (in-place compaction, zero shadowBlur)
    let wIdx = 0;
    for (let i = 0; i < state.rings.length; i++) {
      const r = state.rings[i];
      const elapsed = now - r.born - (r.delay || 0);
      if (elapsed >= r.dur) continue;
      state.rings[wIdx++] = r;
      if (elapsed < 0) continue;
      const p = elapsed / r.dur;
      const ease = 1 - Math.pow(1 - p, 3);
      const curR = r.r0 + (r.r1 - r.r0) * ease;
      const lw = (r.lw || 5) * (1 - p * 0.8) + 0.8;
      ctx.globalAlpha = (1 - p) * 0.88;
      ctx.strokeStyle = r.col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(r.x, r.y, curR, 0, Math.PI * 2);
      ctx.stroke();
      const pad = curR + lw + 4;
      markDirty(r.x - pad, r.y - pad, r.x + pad, r.y + pad);
    }
    state.rings.length = wIdx;

    // 2. Electric starburst rays
    wIdx = 0;
    ctx.lineCap = "round";
    for (let i = 0; i < state.rays.length; i++) {
      const ray = state.rays[i];
      const elapsed = now - ray.born;
      if (elapsed >= ray.dur) continue;
      state.rays[wIdx++] = ray;
      const p = elapsed / ray.dur;
      const ease = 1 - (1 - p) * (1 - p);
      const r0 = ray.rStart + (ray.rEnd - ray.rStart) * (p * 0.55);
      const r1 = ray.rStart + (ray.rEnd - ray.rStart) * ease;
      const cos = Math.cos(ray.ang);
      const sin = Math.sin(ray.ang);
      const x0 = ray.x + cos * r0;
      const y0 = ray.y + sin * r0;
      const x1 = ray.x + cos * r1;
      const y1 = ray.y + sin * r1;
      ctx.globalAlpha = (1 - p) * 0.92;
      ctx.strokeStyle = ray.col;
      ctx.lineWidth = ray.lw * (1 - p * 0.65);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      markDirty(Math.min(x0, x1) - 6, Math.min(y0, y1) - 6, Math.max(x0, x1) + 6, Math.max(y0, y1) + 6);
    }
    state.rays.length = wIdx;

    // 3. Coral-red warning cracks
    wIdx = 0;
    for (let i = 0; i < state.cracks.length; i++) {
      const cr = state.cracks[i];
      const elapsed = now - cr.born;
      if (elapsed >= cr.dur) continue;
      state.cracks[wIdx++] = cr;
      const p = elapsed / cr.dur;
      const reach = cr.len * Math.min(1, p * 2.6);
      const midR = reach * 0.54;
      const cos = Math.cos(cr.ang);
      const sin = Math.sin(cr.ang);
      const perpX = -sin;
      const perpY = cos;
      const jag = 7 * (i % 2 === 0 ? 1 : -1);
      const ax = cr.x + cos * 14;
      const ay = cr.y + sin * 14;
      const mx = cr.x + cos * midR + perpX * jag;
      const my = cr.y + sin * midR + perpY * jag;
      const bx = cr.x + cos * reach;
      const by = cr.y + sin * reach;
      ctx.globalAlpha = (1 - p) * 0.9;
      ctx.strokeStyle = cr.col;
      ctx.lineWidth = 3.2 * (1 - p * 0.55);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(mx, my);
      ctx.lineTo(bx, by);
      ctx.stroke();
      markDirty(
        Math.min(ax, mx, bx) - 6,
        Math.min(ay, my, by) - 6,
        Math.max(ax, mx, bx) + 6,
        Math.max(ay, my, by) + 6
      );
    }
    state.cracks.length = wIdx;

    // 4. Burst particles (stars / dots / shards)
    wIdx = 0;
    for (let i = 0; i < state.particles.length; i++) {
      const pt = state.particles[i];
      const elapsed = now - pt.born;
      if (elapsed >= pt.life) continue;
      state.particles[wIdx++] = pt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += (pt.gravity ?? 0.07) * dt;
      pt.rot += (pt.vrot || 0) * dt;
      const alpha = Math.max(0, 1 - elapsed / pt.life);
      const rad = pt.r * (0.42 + 0.58 * alpha);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.col;
      if (pt.shape === "star") {
        drawFourPointStar(ctx, pt.x, pt.y, rad * 1.25, pt.rot);
      } else if (pt.shape === "shard") {
        const c = Math.cos(pt.rot);
        const s = Math.sin(pt.rot);
        ctx.beginPath();
        ctx.moveTo(pt.x + c * rad * 1.4, pt.y + s * rad * 1.4);
        ctx.lineTo(pt.x - s * rad * 0.65, pt.y + c * rad * 0.65);
        ctx.lineTo(pt.x - c * rad * 0.9, pt.y - s * rad * 0.9);
        ctx.lineTo(pt.x + s * rad * 0.65, pt.y - c * rad * 0.65);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      const pad = rad * 1.6 + 3;
      markDirty(pt.x - pad, pt.y - pad, pt.x + pad, pt.y + pad);
    }
    state.particles.length = wIdx;

    // 5. Rising combo flame embers
    wIdx = 0;
    for (let i = 0; i < state.embers.length; i++) {
      const em = state.embers[i];
      const elapsed = now - em.born;
      if (elapsed >= em.life) continue;
      state.embers[wIdx++] = em;
      const p = elapsed / em.life;
      em.y += em.vy * dt;
      em.x += Math.sin(em.swayPhase + p * 7.5) * em.swayAmp * dt;
      const fade = p < 0.2 ? p / 0.2 : Math.max(0, 1 - (p - 0.2) / 0.8);
      const rad = em.r * (1 - p * 0.52);
      ctx.globalAlpha = fade * 0.9;
      ctx.fillStyle = em.col;
      ctx.beginPath();
      ctx.arc(em.x, em.y, rad, 0, Math.PI * 2);
      ctx.fill();
      if (rad > 1.5) {
        ctx.globalAlpha = fade * 0.72;
        ctx.fillStyle = "#fffde7";
        ctx.beginPath();
        ctx.arc(em.x, em.y, rad * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      const pad = rad + 3;
      markDirty(em.x - pad, em.y - pad, em.x + pad, em.y + pad);
    }
    state.embers.length = wIdx;

    ctx.globalAlpha = 1;

    if (maxX >= minX && maxY >= minY) {
      state.canvasDirty = true;
      state.dirtyRect = { minX: minX - 4, minY: minY - 4, maxX: maxX + 4, maxY: maxY + 4 };
    } else {
      state.canvasDirty = false;
      state.dirtyRect = null;
    }

    if (
      state.rings.length > 0 ||
      state.rays.length > 0 ||
      state.cracks.length > 0 ||
      state.particles.length > 0 ||
      state.embers.length > 0 ||
      flameActive
    ) {
      state.rafId = requestAnimationFrame(fxTick);
    } else {
      if (state.canvasDirty) {
        clearDirtyRegion(ctx);
        state.canvasDirty = false;
        state.dirtyRect = null;
      }
      state.lastFxTs = 0;
    }
  }

  function ensureFxLoop() {
    if (!state.active || state.rafId) return;
    state.lastFxTs = 0;
    state.rafId = requestAnimationFrame(fxTick);
  }

  function syncPipsIncremental(pid) {
    const pill = dom?.pills?.[pid];
    if (!pill || !pill.pipsWrap || !renderCache) return;

    // Only build pip span DOM nodes when targetWins changes (once per match)
    if (pill.pipEls.length !== state.targetWins) {
      pill.pipsWrap.textContent = "";
      pill.pipEls = [];
      for (let i = 0; i < state.targetWins; i++) {
        const span = document.createElement("span");
        span.className = "rx-pip";
        pill.pipsWrap.appendChild(span);
        pill.pipEls.push(span);
      }
      renderCache.pipScores[pid] = -1;
    }

    const score = state.scores[pid];
    if (renderCache.pipScores[pid] !== score) {
      renderCache.pipScores[pid] = score;
      const wonCls = `won-p${pid}`;
      for (let i = 0; i < pill.pipEls.length; i++) {
        pill.pipEls[i].classList.toggle(wonCls, i < score);
      }
    }
  }

  function applyFlameClass(el, prevTier, nextTier) {
    if (!el || prevTier === nextTier) return;
    if (prevTier > 0) el.classList.remove(`rx-flame-${prevTier}`);
    if (nextTier > 0) el.classList.add(`rx-flame-${nextTier}`);
  }

  function render() {
    if (!state.active || !dom || !renderCache) return;
    const boText = state.targetWins === 4 ? "BO7" : "BO5";
    const bestTxt = Number.isFinite(state.bestMs) ? `⚡ ${state.bestMs} ms` : "⚡ -- ms";
    const roundTxt = `R${state.roundNum} · ${boText}`;

    // Header player pills (strict incremental diffing: zero blind img.src or innerHTML writes)
    for (let pid = 0; pid <= 1; pid++) {
      const pill = dom.pills[pid];
      if (!pill) continue;
      const lead = state.scores[pid] > state.scores[1 - pid];
      if (renderCache.pillLead[pid] !== lead) {
        renderCache.pillLead[pid] = lead;
        pill.root.classList.toggle("rx-lead", lead);
      }
      const skinSrc = getSkinSrc(pid);
      if (renderCache.pillAvatarSrc[pid] !== skinSrc && pill.img) {
        renderCache.pillAvatarSrc[pid] = skinSrc;
        pill.img.src = skinSrc;
      }
      const nameTxt =
        pid === 0
          ? `🧡 ${playerName(0)}`
          : `${state.vsAi ? "🤖" : "💖"} ${playerName(1)}`;
      if (renderCache.pillName[pid] !== nameTxt && pill.name) {
        renderCache.pillName[pid] = nameTxt;
        pill.name.textContent = nameTxt;
      }
      const flameTier = state.phase === "match_over" ? 0 : rxFlameTier(state.streaks[pid]);
      if (renderCache.pillFlameTier[pid] !== flameTier) {
        applyFlameClass(pill.root, renderCache.pillFlameTier[pid], flameTier);
        renderCache.pillFlameTier[pid] = flameTier;
      }
      syncPipsIncremental(pid);
    }
    renderCache.pipsTargetWins = state.targetWins;

    if (renderCache.roundText !== roundTxt && dom.roundBadge) {
      renderCache.roundText = roundTxt;
      dom.roundBadge.textContent = roundTxt;
    }
    if (renderCache.bestText !== bestTxt && dom.bestBadge) {
      renderCache.bestText = bestTxt;
      dom.bestBadge.textContent = bestTxt;
    }

    // Center Signal Orb
    const hubCls = `rx-signal-hub phase-${state.phase}`;
    if (renderCache.hubClass !== hubCls && dom.hub) {
      renderCache.hubClass = hubCls;
      dom.hub.className = hubCls;
    }

    let orbIconTxt = "🏆";
    let orbLabelTxt = tShort("比赛结束", "Kết thúc");
    if (state.phase === "waiting") {
      orbIconTxt = "👀";
      orbLabelTxt = tShort("准备中…", "Sẵn sàng...");
    } else if (state.phase === "signal_good") {
      orbIconTxt = "🍊";
      orbLabelTxt = tShort("快抢！", "BẤM NGAY!");
    } else if (state.phase === "signal_trap") {
      orbIconTxt = "💣";
      orbLabelTxt = tShort("别点！陷阱", "ĐỪNG BẤM!");
    } else if (state.phase === "round_result") {
      orbIconTxt =
        state.lastRoundReason === "good_hit"
          ? "⚡"
          : state.lastRoundReason === "trap_hit"
            ? "💥"
            : "🚫";
      orbLabelTxt = state.lastRoundWinner >= 0 ? `${playerName(state.lastRoundWinner)} +1` : "OK";
    }
    if (renderCache.orbIcon !== orbIconTxt && dom.orbIcon) {
      renderCache.orbIcon = orbIconTxt;
      dom.orbIcon.textContent = orbIconTxt;
    }
    if (renderCache.orbLabel !== orbLabelTxt && dom.orbLabel) {
      renderCache.orbLabel = orbLabelTxt;
      dom.orbLabel.textContent = orbLabelTxt;
    }
    if (renderCache.bannerText !== state.bannerText && dom.banner) {
      renderCache.bannerText = state.bannerText;
      dom.banner.textContent = state.bannerText;
    }

    // Both player zones (strict incremental diffing)
    for (let pid = 0; pid <= 1; pid++) {
      const z = dom.zones[pid];
      if (!z || !z.root) continue;

      const locked =
        (net.mode === "online" && net.role !== pid) ||
        (net.mode === "local" && state.vsAi && pid === 1);
      const goGood = state.phase === "signal_good";
      const goTrap = state.phase === "signal_trap";
      const winFlash = state.phase === "round_result" && state.lastRoundWinner === pid;
      const foulFlash = state.phase === "round_result" && state.lastMsFoul[pid];

      if (renderCache.zoneLocked[pid] !== locked) {
        renderCache.zoneLocked[pid] = locked;
        z.root.classList.toggle("rx-locked", locked);
      }
      if (renderCache.zoneGoGood[pid] !== goGood) {
        renderCache.zoneGoGood[pid] = goGood;
        z.root.classList.toggle("rx-go-good", goGood);
      }
      if (renderCache.zoneGoTrap[pid] !== goTrap) {
        renderCache.zoneGoTrap[pid] = goTrap;
        z.root.classList.toggle("rx-go-trap", goTrap);
      }
      if (renderCache.zoneWinFlash[pid] !== winFlash) {
        renderCache.zoneWinFlash[pid] = winFlash;
        z.root.classList.toggle("rx-win-flash", winFlash);
      }
      if (renderCache.zoneFoulFlash[pid] !== foulFlash) {
        renderCache.zoneFoulFlash[pid] = foulFlash;
        z.root.classList.toggle("rx-foul-flash", foulFlash);
      }

      const tier = state.phase === "round_result" ? state.lastGradeTier[pid] : "";
      const nextZoneGradeCls =
        tier === "S"
          ? "rx-grade-s"
          : tier === "A"
            ? "rx-grade-a"
            : tier === "B"
              ? "rx-grade-b"
              : tier === "C"
                ? "rx-grade-c"
                : "";
      if (renderCache.zoneGradeCls[pid] !== nextZoneGradeCls) {
        if (renderCache.zoneGradeCls[pid]) z.root.classList.remove(renderCache.zoneGradeCls[pid]);
        if (nextZoneGradeCls) z.root.classList.add(nextZoneGradeCls);
        renderCache.zoneGradeCls[pid] = nextZoneGradeCls;
      }

      const flameTier = state.phase === "match_over" ? 0 : rxFlameTier(state.streaks[pid]);
      if (renderCache.zoneFlameTier[pid] !== flameTier) {
        applyFlameClass(z.root, renderCache.zoneFlameTier[pid], flameTier);
        renderCache.zoneFlameTier[pid] = flameTier;
      }

      const skinSrc = getSkinSrc(pid);
      if (renderCache.zoneAvatarSrc[pid] !== skinSrc && z.avatar) {
        renderCache.zoneAvatarSrc[pid] = skinSrc;
        z.avatar.src = skinSrc;
      }

      const titleTxt =
        pid === 0
          ? `🧡 ${playerName(0)}`
          : `${state.vsAi ? "🤖" : "💖"} ${playerName(1)}`;
      if (renderCache.zoneTitle[pid] !== titleTxt && z.title) {
        renderCache.zoneTitle[pid] = titleTxt;
        z.title.textContent = titleTxt;
      }

      let ctaTxt;
      if (locked) {
        ctaTxt = state.vsAi
          ? tShort("🤖 AI 自动应战", "🤖 AI tự đấu")
          : tShort("🔒 对方区域", "🔒 Khu đối thủ");
      } else if (state.phase === "signal_good") {
        ctaTxt = `🍊 ${t("立刻抢点！", "BẤM NGAY!")}`;
      } else if (state.phase === "signal_trap") {
        ctaTxt = `✋ ${t("忍住别点！", "GIỮ TAY!")}`;
      } else {
        ctaTxt = `👆 ${t("见橘再点", "Thấy quýt mới bấm")}`;
      }
      if (renderCache.zoneCta[pid] !== ctaTxt && z.cta) {
        renderCache.zoneCta[pid] = ctaTxt;
        z.cta.textContent = ctaTxt;
      }

      const kbdTxt =
        pid === 0
          ? tShort("⌨️ A / 空格 抢拍", "⌨️ Phím A / Space")
          : state.vsAi
            ? tShort("🤖 智能水豚陪练", "🤖 Capy AI")
            : tShort("⌨️ L / 回车 抢拍", "⌨️ Phím L / Enter");
      if (renderCache.zoneKbd[pid] !== kbdTxt && z.kbd) {
        renderCache.zoneKbd[pid] = kbdTxt;
        z.kbd.textContent = kbdTxt;
      }

      if (z.msBadge) {
        const rawTxt = state.lastMsText[pid];
        const displayTxt = rawTxt || " ";
        const showMs = !!rawTxt;
        const badgeCls = state.lastMsFoul[pid]
          ? "foul"
          : state.lastGradeTier[pid] === "S"
            ? "grade-s"
            : state.lastGradeTier[pid] === "A"
              ? "grade-a"
              : state.lastGradeTier[pid] === "B"
                ? "grade-b"
                : state.lastGradeTier[pid] === "C"
                  ? "grade-c"
                  : "";
        if (renderCache.msText[pid] !== displayTxt) {
          renderCache.msText[pid] = displayTxt;
          z.msBadge.textContent = displayTxt;
        }
        if (renderCache.msShow[pid] !== showMs) {
          renderCache.msShow[pid] = showMs;
          z.msBadge.classList.toggle("show", showMs);
        }
        if (renderCache.msBadgeCls[pid] !== badgeCls) {
          if (renderCache.msBadgeCls[pid]) z.msBadge.classList.remove(renderCache.msBadgeCls[pid]);
          if (badgeCls) z.msBadge.classList.add(badgeCls);
          renderCache.msBadgeCls[pid] = badgeCls;
        }
      }

      if (z.streakBadge) {
        const stShow = flameTier > 0;
        const stTxt = stShow ? rxStreakLabel(state.streaks[pid]) : "";
        if (renderCache.streakText[pid] !== stTxt) {
          renderCache.streakText[pid] = stTxt;
          z.streakBadge.textContent = stTxt;
        }
        if (renderCache.streakShow[pid] !== stShow) {
          renderCache.streakShow[pid] = stShow;
          z.streakBadge.classList.toggle("show", stShow);
        }
        if (renderCache.streakTier[pid] !== flameTier) {
          if (renderCache.streakTier[pid] > 0) {
            z.streakBadge.classList.remove(`flame-${renderCache.streakTier[pid]}`);
          }
          if (flameTier > 0) {
            z.streakBadge.classList.add(`flame-${flameTier}`);
          }
          renderCache.streakTier[pid] = flameTier;
        }
      }
    }

    const restartTxt = `🔄 ${t("重新开始", "Chơi lại")}`;
    const rulesTxt = `📖 ${tShort("规则", "Luật")}`;
    if (renderCache.btnRestartText !== restartTxt && dom.btnRestart) {
      renderCache.btnRestartText = restartTxt;
      dom.btnRestart.textContent = restartTxt;
    }
    if (renderCache.btnRulesText !== rulesTxt && dom.btnRules) {
      renderCache.btnRulesText = rulesTxt;
      dom.btnRules.textContent = rulesTxt;
    }
  }

  function unbindZoneListeners() {
    if (!dom || !dom.zones) return;
    [0, 1].forEach((pid) => {
      const z = dom.zones[pid]?.root;
      const fn = state.zonePointerHandlers[pid];
      if (z && fn) {
        z.removeEventListener("pointerdown", fn);
      }
      state.zonePointerHandlers[pid] = null;
    });
  }

  function mountDOM() {
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    unbindZoneListeners();

    stage.innerHTML = `
      <div class="rx-header">
        <div id="rx-pill-0" class="rx-player-pill rx-p0">
          <img src="${getSkinSrc(0)}" alt="Lulu" />
          <div class="rx-player-meta">
            <div class="rx-player-name">🧡 ${playerName(0)}</div>
            <div class="rx-pips"></div>
          </div>
        </div>
        <div class="rx-center-meta">
          <div id="rx-round-badge" class="rx-round-badge">R1 · BO5</div>
          <div id="rx-best-badge" class="rx-best-badge">⚡ -- ms</div>
        </div>
        <div id="rx-pill-1" class="rx-player-pill rx-p1">
          <img src="${getSkinSrc(1)}" alt="Lumei" />
          <div class="rx-player-meta">
            <div class="rx-player-name">💖 ${playerName(1)}</div>
            <div class="rx-pips"></div>
          </div>
        </div>
      </div>

      <div id="rx-result-banner" class="arc-status-pill rx-status-bar"></div>

      <div id="rx-arena-wrap" class="rx-arena-wrap fx-badge-host">
        <canvas id="rx-fx-canvas" class="rx-fx-canvas"></canvas>

        <button type="button" id="rx-zone-1" class="rx-zone rx-zone-p1">
          <div class="rx-streak-badge" aria-live="polite"></div>
          <img class="rx-zone-avatar" src="${getSkinSrc(1)}" alt="Lumei" />
          <div class="rx-zone-title"></div>
          <div class="rx-zone-cta"></div>
          <div class="rx-ms-badge"></div>
          <div class="rx-zone-kbd"></div>
        </button>

        <button type="button" id="rx-zone-0" class="rx-zone rx-zone-p0">
          <div class="rx-streak-badge" aria-live="polite"></div>
          <img class="rx-zone-avatar" src="${getSkinSrc(0)}" alt="Lulu" />
          <div class="rx-zone-title"></div>
          <div class="rx-zone-cta"></div>
          <div class="rx-ms-badge"></div>
          <div class="rx-zone-kbd"></div>
        </button>

        <div id="rx-signal-hub" class="rx-signal-hub phase-waiting">
          <div class="rx-orb-ring"></div>
          <div class="rx-orb">
            <div id="rx-orb-icon" class="rx-orb-icon">👀</div>
            <div id="rx-orb-label" class="rx-orb-label">准备中…</div>
          </div>
        </div>
      </div>

      <div class="arc-footer">
        <button type="button" id="rx-btn-restart" class="arc-btn m-btn-teal">🔄 重新开始</button>
        <button type="button" id="rx-btn-rules" class="arc-btn arc-btn-sm m-btn-gold">📖 规则</button>
        <button type="button" id="rx-btn-chat" class="arc-btn arc-btn-sm m-btn-pink" aria-label="${t("双语快捷喊话", "Tin nhắn nhanh song ngữ")}">💬</button>
      </div>
    `;

    const p0Root = document.getElementById("rx-pill-0");
    const p1Root = document.getElementById("rx-pill-1");
    const z0Root = document.getElementById("rx-zone-0");
    const z1Root = document.getElementById("rx-zone-1");

    dom = {
      stage,
      arenaWrap: document.getElementById("rx-arena-wrap"),
      roundBadge: document.getElementById("rx-round-badge"),
      bestBadge: document.getElementById("rx-best-badge"),
      hub: document.getElementById("rx-signal-hub"),
      orbIcon: document.getElementById("rx-orb-icon"),
      orbLabel: document.getElementById("rx-orb-label"),
      banner: document.getElementById("rx-result-banner"),
      btnRestart: document.getElementById("rx-btn-restart"),
      btnRules: document.getElementById("rx-btn-rules"),
      btnChat: document.getElementById("rx-btn-chat"),
      pills: [p0Root, p1Root].map((root) => ({
        root,
        img: root?.querySelector("img") || null,
        name: root?.querySelector(".rx-player-name") || null,
        pipsWrap: root?.querySelector(".rx-pips") || null,
        pipEls: [],
      })),
      zones: [z0Root, z1Root].map((root) => ({
        root,
        streakBadge: root?.querySelector(".rx-streak-badge") || null,
        avatar: root?.querySelector(".rx-zone-avatar") || null,
        title: root?.querySelector(".rx-zone-title") || null,
        cta: root?.querySelector(".rx-zone-cta") || null,
        msBadge: root?.querySelector(".rx-ms-badge") || null,
        kbd: root?.querySelector(".rx-zone-kbd") || null,
      })),
    };

    renderCache = createFreshRenderCache();
    renderCache.pillAvatarSrc = [getSkinSrc(0), getSkinSrc(1)];
    renderCache.zoneAvatarSrc = [getSkinSrc(0), getSkinSrc(1)];

    state.canvas = document.getElementById("rx-fx-canvas");
    state.ctx = state.canvas ? state.canvas.getContext("2d") : null;

    [0, 1].forEach((pid) => {
      const z = dom.zones[pid]?.root;
      if (!z) return;
      const onDown = (ev) => {
        ev.preventDefault();
        sound.unlock();
        handlePlayerTap(pid, false);
      };
      state.zonePointerHandlers[pid] = onDown;
      z.addEventListener("pointerdown", onDown);
    });

    if (dom.btnRestart) {
      dom.btnRestart.onclick = () => {
        rxPlaySfx("click");
        restartMatch(true);
      };
    }
    if (dom.btnRules) {
      dom.btnRules.onclick = () => rxOpenRulesModal(ui);
    }
    if (dom.btnChat) {
      dom.btnChat.onclick = () => window.app?.openQuickChatModal();
    }

    resizeFxCanvas();
    state.resizeRafId = requestAnimationFrame(() => {
      state.resizeRafId = null;
      if (state.active) resizeFxCanvas();
    });
  }

  function bindGlobalListeners() {
    unbindGlobalListeners();
    state.boundKeyDown = (ev) => {
      if (!state.active || ev.repeat) return;
      const modal = document.getElementById("modal-backdrop");
      if (modal && !modal.classList.contains("hidden")) return;
      if (ev.code === "KeyA" || ev.code === "Space") {
        ev.preventDefault();
        sound.unlock();
        handlePlayerTap(0, false);
      } else if (ev.code === "KeyL" || ev.code === "Enter") {
        ev.preventDefault();
        sound.unlock();
        handlePlayerTap(1, false);
      }
    };
    state.boundResize = () => {
      if (state.active) resizeFxCanvas();
    };
    state.boundOrientation = () => {
      if (state.active) addTimer(resizeFxCanvas, 160);
    };
    window.addEventListener("keydown", state.boundKeyDown);
    window.addEventListener("resize", state.boundResize);
    window.addEventListener("orientationchange", state.boundOrientation);
  }

  function unbindGlobalListeners() {
    if (state.boundKeyDown) {
      window.removeEventListener("keydown", state.boundKeyDown);
      state.boundKeyDown = null;
    }
    if (state.boundResize) {
      window.removeEventListener("resize", state.boundResize);
      state.boundResize = null;
    }
    if (state.boundOrientation) {
      window.removeEventListener("orientationchange", state.boundOrientation);
      state.boundOrientation = null;
    }
  }

  function enter({ targetWins = 3, vsAi = false } = {}) {
    state.sessionGen += 1;
    state.matchGen += 1;
    dismissUnifiedSettlement();
    clearLoops();
    syncQueue.reset();
    clearDirectSeen();

    state.active = true;
    state.targetWins = Number(targetWins) === 4 ? 4 : 3;
    state.vsAi = net.mode === "online" ? false : !!vsAi;
    resetMatchState();
    clearFxEntities(false);

    mountDOM();
    bindGlobalListeners();

    sound.playBgm("reaction");
    if (sound.currentBgmKey !== "reaction") sound.playBgm("arcade");

    if (net.mode === "online" && net.role === 0) {
      syncFull();
    }
    startRound(1);
  }

  function enterAsGuest() {
    enter({ targetWins: 3, vsAi: false });
  }

  function exit() {
    state.sessionGen += 1;
    state.matchGen += 1;
    state.active = false;
    dismissUnifiedSettlement();
    clearLoops();
    unbindGlobalListeners();
    unbindZoneListeners();
    syncQueue.reset();
    clearDirectSeen();
    clearFxEntities(true);
    dom = null;
    renderCache = null;
    state.canvas = null;
    state.ctx = null;
  }

  function destroy() {
    exit();
  }

  function syncFull() {
    if (net.mode !== "online" || !state.active) return;
    net.send({
      gameType: "reaction",
      eventType: "SYNC_FULL",
      targetWins: state.targetWins,
      scores: [...state.scores],
      roundNum: state.roundNum,
      bestMs: Number.isFinite(state.bestMs) ? state.bestMs : null,
      playerBestMs: state.playerBestMs.map((v) => (Number.isFinite(v) ? v : null)),
    });
  }

  function applyRemoteSyncFull(data) {
    state.targetWins = Number(data.targetWins) === 4 ? 4 : 3;
    if (Array.isArray(data.scores) && data.scores.length === 2) {
      state.scores = [Number(data.scores[0]) || 0, Number(data.scores[1]) || 0];
    }
    if (typeof data.roundNum === "number") state.roundNum = data.roundNum;
    if (typeof data.bestMs === "number") state.bestMs = data.bestMs;
    if (Array.isArray(data.playerBestMs)) {
      state.playerBestMs = data.playerBestMs.map((v) => (typeof v === "number" ? v : Infinity));
    }
    render();
  }

  function applyRemoteWait(data) {
    clearAllTimers();
    state.roundNum = data.roundNum || state.roundNum;
    state.phase = "waiting";
    state.signalAt = 0;
    state.tappedThisSignal = [false, false];
    state.localFoulFeedbackSeq = -1;
    if (!data.forceGoodAfterTrap) {
      state.lastMsText = ["", ""];
      state.lastMsFoul = [false, false];
      state.lastGradeTier = ["", ""];
      state.lastRoundWinner = -1;
      state.bannerText = `👀 ${t("屏息等待金橘信号… 别抢跑！", "Chờ tín hiệu Quýt Vàng... Đừng bấm sớm!")}`;
    } else {
      state.bannerText = `😎 ${t("识破炸弹！真信号随时出现…", "Né bẫy thành công! Tín hiệu thật sắp ra...")}`;
    }
    rxPlaySfx("countdown");
    render();
    if (hasActiveFlame()) ensureFxLoop();
  }

  function applyRemoteRoundEnd(data) {
    const roundKey = `${data.roundNum ?? state.roundNum}:${data.winnerPid}:${Array.isArray(data.scores) ? data.scores.join("-") : ""}`;
    if (state.lastAppliedRoundEndKey === roundKey) return;
    state.lastAppliedRoundEndKey = roundKey;

    clearAllTimers();
    if (Array.isArray(data.scores) && data.scores.length === 2) {
      state.scores = [Number(data.scores[0]) || 0, Number(data.scores[1]) || 0];
    }
    if (typeof data.bestMs === "number") state.bestMs = data.bestMs;
    if (Array.isArray(data.playerBestMs)) {
      state.playerBestMs = data.playerBestMs.map((v) => (typeof v === "number" ? v : Infinity));
    }

    const reason = data.reason || "good_hit";
    const offenderPid = typeof data.offenderPid === "number" ? data.offenderPid : null;
    const suppressLocalFoulEcho =
      (reason === "false_start" || reason === "trap_hit") &&
      offenderPid === net.role &&
      state.localFoulFeedbackSeq === (data.roundNum ?? state.roundNum);

    presentRoundOutcome({
      winnerPid: data.winnerPid,
      reason,
      ms: typeof data.ms === "number" ? data.ms : null,
      offenderPid,
      suppressLocalFoulEcho,
    });

    if (data.matchOver) {
      addTimer(() => finishMatch(data.winnerPid), 900);
    }
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "reaction") return;
    const msgId = data._mid || null;
    const gen = state.sessionGen;

    // ZERO-LATENCY DIRECT PASSTHROUGH for millisecond-critical signal & tap messages!
    // Never enqueue RX_SIGNAL or RX_TAP behind animation/state tasks; deduplicate by _mid only.
    if (data.eventType === "RX_SIGNAL") {
      if (rememberDirectId(msgId)) return;
      directProcessed += 1;
      if (state.active && net.role === 1) {
        activateSignal(data.signalType === "trap" ? "trap" : "good", data.seq || state.signalSeq + 1);
      }
      return;
    }

    if (data.eventType === "RX_TAP") {
      if (rememberDirectId(msgId)) return;
      directProcessed += 1;
      if (!state.active || net.role !== 0) return;
      const pid = data.pid === 1 ? 1 : 0;
      if (data.kind === "false_start" && state.phase === "waiting") {
        applyRoundResult({ winnerPid: 1 - pid, reason: "false_start", offenderPid: pid });
      } else if (data.kind === "trap_hit" && state.phase === "signal_trap") {
        applyRoundResult({ winnerPid: 1 - pid, reason: "trap_hit", offenderPid: pid });
      } else if (data.kind === "good_hit" && state.phase === "signal_good" && data.seq === state.signalSeq) {
        const ms = Math.max(1, Number(data.ms) || 300);
        state.pendingOnlineHits[pid] = ms;
        const curSeq = state.signalSeq;
        if (typeof state.pendingOnlineHits[1 - pid] === "number") {
          resolveOnlineGoodHits(curSeq);
        } else {
          addTimer(() => resolveOnlineGoodHits(curSeq), RX_ONLINE_GRACE_MS);
        }
      }
      return;
    }

    // ORDERED NON-BLOCKING SYNC QUEUE for round/state/settlement/restart/snapshot messages
    if (data.eventType === "SYNC_FULL") {
      syncQueue.enqueue(
        () => {
          if (!state.active || gen !== state.sessionGen) return;
          applyRemoteSyncFull(data);
        },
        { id: msgId, coalescingKey: "RX_SYNC_FULL" }
      );
      return;
    }

    if (data.eventType === "RX_RESTART" || data.eventType === "RX_START" || data.eventType === "RX_REMATCH") {
      syncQueue.enqueue(
        () => {
          if (!state.active || gen !== state.sessionGen) return;
          ui.closeModal?.();
          state.targetWins = Number(data.targetWins) === 4 ? 4 : state.targetWins;
          restartMatch(false, { resetQueue: false });
        },
        { id: msgId, coalescingKey: "RX_RESTART" }
      );
      return;
    }

    if (data.eventType === "RX_WAIT" || data.eventType === "RX_ROUND") {
      syncQueue.enqueue(
        () => {
          if (!state.active || gen !== state.sessionGen) return;
          applyRemoteWait(data);
        },
        { id: msgId }
      );
      return;
    }

    if (data.eventType === "RX_ROUND_END" || data.eventType === "RX_RESULT") {
      syncQueue.enqueue(
        () => {
          if (!state.active || gen !== state.sessionGen || net.role !== 1) return;
          applyRemoteRoundEnd(data);
        },
        { id: msgId }
      );
    }
  }

  function getSyncStats() {
    return {
      ...syncQueue.getStats(),
      directProcessed,
      directDroppedDuplicates,
    };
  }

  return {
    state,
    enter,
    enterAsGuest,
    exit,
    destroy,
    render,
    syncFull,
    getSyncStats,
    handleRemoteMessage,
  };
}
