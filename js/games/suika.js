// Capybara Suika Merge Battle (合成大水豚 • Ghép Capybara Khổng Lồ v11)
// 10 Colab Blind-Box Spheres, 3D Crystal Showcase Jar, Squash-and-Stretch Physics,
// Double-Ring Starburst Merge Shockwaves, Real Sprite Evolution Strip & Parachute Orange Attacks!
import { t, tShort, prefersReducedMotion } from "../i18n.js?v=17";
import { createSafeStorage } from "../core/rules.js?v=17";
import { sound } from "../audio.js?v=17";
import { net } from "../network.js?v=17";
import { getSkinSrc, getArcadeImg, getArcadeImgSrc } from "../skins.js?v=17";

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

const SUIKA_W = 360;
const SUIKA_H = 500;
const SUIKA_JAR_L = 18;
const SUIKA_JAR_R = 342;
const SUIKA_JAR_B = 478;
const SUIKA_DANGER_Y = 92;
const SUIKA_DROP_Y = 46;
const SUIKA_RACE_SECONDS = 180;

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

const SUIKA_BEST_STORAGE_KEY = "capy_suika_best_v10";
const suikaStorage = createSafeStorage();

export function createSuikaEngine(ui) {
  const state = {
    active: false,
    mode: "race",
    balls: [],
    nextId: 1,
    score: 0,
    bestScore: 0,
    maxTier: 0,
    curTier: 0,
    nextTier: 1,
    aimX: SUIKA_W / 2,
    dragging: false,
    canDropAt: 0,
    comboCount: 0,
    lastMergeAt: 0,
    attacksSent: 0,
    overflowSec: 0,
    gameOver: false,
    timeLeft: SUIKA_RACE_SECONDS,
    endAtMs: 0,

    oppScore: 0,
    oppMaxTier: 0,
    oppOver: false,

    // Rich FX arrays
    particles: [],   // confetti & juice droplets
    shockwaves: [],  // expanding luminous merge rings
    popups: [],      // floating bilingual/score badges
    sunMotes: [],    // dreamy sunlit orchard sparkles
    shakeUntil: 0,
    shakePower: 0,

    canvas: null,
    ctx: null,
    rafId: null,
    syncTimer: null,
    orientTimer: null,
    activePointerId: null,
    lastTickNow: 0,
  };

  state.bestScore = Number(suikaStorage.readString(SUIKA_BEST_STORAGE_KEY, "0")) || 0;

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

  function clearLoops() {
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    if (state.syncTimer) { clearInterval(state.syncTimer); state.syncTimer = null; }
    if (state.orientTimer) { clearTimeout(state.orientTimer); state.orientTimer = null; }
  }

  function resetRun(mode = state.mode) {
    state.mode = mode === "endless" ? "endless" : "race";
    state.balls = [];
    state.nextId = 1;
    state.score = 0;
    state.maxTier = 0;
    state.curTier = pickRandomSpawnTier();
    state.nextTier = pickRandomSpawnTier();
    state.aimX = SUIKA_W / 2;
    state.dragging = false;
    state.activePointerId = null;
    state.canDropAt = 0;
    state.comboCount = 0;
    state.lastMergeAt = 0;
    state.attacksSent = 0;
    state.overflowSec = 0;
    state.gameOver = false;
    state.timeLeft = SUIKA_RACE_SECONDS;
    state.endAtMs = Date.now() + SUIKA_RACE_SECONDS * 1000;
    state.oppScore = 0;
    state.oppMaxTier = 0;
    state.oppOver = false;
    state.particles = [];
    state.shockwaves = [];
    state.popups = [];
    state.shakeUntil = 0;
    state.lastTickNow = performance.now();
  }

  function spawnBall(tier, x, y, { isGarbage = false, popScale = 1.0 } = {}) {
    const spec = SUIKA_TIERS[tier] || SUIKA_TIERS[0];
    const clampedX = Math.max(SUIKA_JAR_L + spec.r + 2, Math.min(SUIKA_JAR_R - spec.r - 2, x));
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
      popScale: isGarbage ? 1.28 : popScale,
      squash: 0, // spring squash on impact!
      isGarbage,
      merged: false,
    });
  }

  function addBurst(x, y, col, text, radius = 36, isBig = false) {
    const now = performance.now();
    state.shockwaves.push({ x, y, col, r0: radius * 0.4, r1: radius * (isBig ? 2.5 : 1.9), born: now, dur: isBig ? 560 : 420 });
    if (isBig && !prefersReducedMotion()) {
      state.shockwaves.push({ x, y, col: "#fff59d", r0: radius * 0.25, r1: radius * 1.65, born: now + 60, dur: 460 });
      state.shakeUntil = now + 260;
      state.shakePower = 4.5;
    }

    const cnt = isBig ? 22 : 14;
    for (let i = 0; i < cnt; i++) {
      const ang = (i / cnt) * Math.PI * 2 + Math.random() * 0.35;
      const spd = (isBig ? 2.4 : 1.7) + Math.random() * 3.0;
      state.particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 1.0,
        col: i % 3 === 0 ? "#fff8e1" : col,
        r: (isBig ? 3.5 : 2.8) + Math.random() * 3.2,
        star: i % 4 === 0,
        born: now,
        life: 620 + Math.random() * 240,
      });
    }
    if (text) state.popups.push({ x, y, text, col, big: isBig, born: now });
  }

  function dropCurrentBall() {
    if (!state.active || state.gameOver) return;
    const now = performance.now();
    if (now < state.canDropAt) return;
    state.canDropAt = now + 410;
    spawnBall(state.curTier, state.aimX, SUIKA_DROP_Y, { popScale: 1.12 });
    sound.playHop();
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
    if (state.score > state.bestScore) {
      state.bestScore = state.score;
      suikaStorage.writeString(SUIKA_BEST_STORAGE_KEY, String(state.bestScore));
    }
    sound.playWin();
    sendTelemetry();
    updateHud();

    const myName = net.mode === "online" && net.role === 1 ? tShort("噜妹", "Lumei") : tShort("噜噜", "Lulu");
    const oppName = net.mode === "online" && net.role === 1 ? tShort("噜噜", "Lulu") : tShort("噜妹", "Lumei");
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

    let title = reason === "time" ? t("⏱️ 3 分钟竞速时间到！", "⏱️ Hết giờ đua 3 phút!") : t("🍊 罐子装满溢出啦！", "🍊 Hũ đã đầy tràn rồi!");
    let desc = t(
      `${myName} 最终得分：${state.score} 分（最高合成：${topSpec.emoji} ${topSpec.zh}）\n历史最高纪录：${state.bestScore} 分`,
      `${myName}: ${state.score} điểm (Cao nhất: ${topSpec.emoji} ${topSpec.vi})\nKỷ lục: ${state.bestScore}`
    );

    if (net.mode === "online") {
      const resultLine =
        state.score > state.oppScore
          ? t(`🏆 ${myName} 领先获胜！`, `🏆 ${myName} chiến thắng!`)
          : state.score < state.oppScore
            ? t(`💖 ${oppName} 分数更高！`, `💖 ${oppName} điểm cao hơn!`)
            : t("🤝 难分高下，同分平局！", "🤝 Hòa điểm!");
      title = resultLine;
      desc += `\n${oppName}: ${state.oppScore} ${tShort("分", "điểm")}`;
    }

    ui.openModal({
      ribbon: t("🍉 合成大水豚结算", "🍉 Kết quả Ghép Capybara"),
      icon: topSpec.emoji,
      title,
      desc,
      buttons: [
        {
          text: t("🔄 再来一局", "🔄 Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            resetRun(state.mode);
            updateHud();
            if (net.mode === "online") net.send({ gameType: "suika", eventType: "SUIKA_RESTART", mode: state.mode });
          },
        },
        { text: t("🏠 返回大厅", "🏠 Về sảnh"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); ui.backToLobby(); } },
      ],
    });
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

    const substeps = 2;
    const gravity = 0.44 * (dtSec * 60) / substeps;
    const merges = [];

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

        if (b.popScale > 1.0) b.popScale = Math.max(1.0, b.popScale - 0.042);
        if (b.squash > 0.002) b.squash *= 0.86;
        else b.squash = 0;

        if (b.x - b.r < SUIKA_JAR_L) {
          b.x = SUIKA_JAR_L + b.r;
          b.vx = Math.abs(b.vx) * 0.28;
        } else if (b.x + b.r > SUIKA_JAR_R) {
          b.x = SUIKA_JAR_R - b.r;
          b.vx = -Math.abs(b.vx) * 0.28;
        }
        if (b.y + b.r > SUIKA_JAR_B) {
          b.y = SUIKA_JAR_B - b.r;
          if (Math.abs(b.vy) > 2.4) b.squash = Math.min(0.18, Math.abs(b.vy) * 0.025);
          if (Math.abs(b.vy) > 1.2) b.vy = -b.vy * 0.22;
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
                if (iter === 0 && velAlongNormal < -2.6) {
                  a.squash = Math.min(0.14, Math.abs(velAlongNormal) * 0.02);
                  b.squash = Math.min(0.14, Math.abs(velAlongNormal) * 0.02);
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
        state.lastMergeAt = now;

        const comboMul = state.comboCount >= 3 ? 1.5 : state.comboCount === 2 ? 1.25 : 1;

        if (a.tier >= SUIKA_TIERS.length - 1) {
          const bonus = Math.round(500 * comboMul);
          state.score += bonus;
          sound.playWin();
          addBurst(mx, my, "#ffca28", tShort(`👑 双王大满贯 +${bonus}!`, `👑 Song Vương +${bonus}!`), 84, true);
          fireGarbageAttack("king");
        } else {
          const nextT = a.tier + 1;
          const spec = SUIKA_TIERS[nextT];
          if (nextT > state.maxTier) state.maxTier = nextT;
          const pts = Math.round(spec.pts * comboMul);
          state.score += pts;
          sound.playPop(nextT);
          spawnBall(nextT, mx, my, { popScale: 1.42 });

          const isBig = nextT >= 6 || state.comboCount >= 3;
          const label =
            nextT >= 7
              ? `✨ ${tShort(spec.zh, spec.vi)}! +${pts}`
              : state.comboCount >= 2
                ? `🔥×${state.comboCount} +${pts}`
                : `+${pts}`;
          addBurst(mx, my, spec.col, label, spec.r, isBig);

          if (state.comboCount >= 2 || nextT >= 5) {
            fireGarbageAttack(nextT >= 5 ? "big" : "combo");
          }
        }
      });

      if (state.score > state.bestScore) state.bestScore = state.score;
      updateHud();
    }

    const anyAbove = state.balls.some((b) => now - b.born > 1300 && b.y - b.r < SUIKA_DANGER_Y);
    if (anyAbove) {
      state.overflowSec += dtSec;
      if (state.overflowSec >= 2.8) finishGame("overflow");
    } else {
      state.overflowSec = Math.max(0, state.overflowSec - dtSec * 1.8);
    }
  }

  function drawBall(ctx, x, y, r, tier, angle, scale = 1, squash = 0, isGarbage = false) {
    const spec = SUIKA_TIERS[tier] || SUIKA_TIERS[0];
    const drawR = r * scale;
    const img = getArcadeImg(spec.img);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (squash > 0.003) ctx.scale(1 + squash, 1 - squash * 0.85);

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
  }

  function drawScene(now) {
    const ctx = state.ctx;
    if (!ctx) return;

    ctx.save();
    if (now < state.shakeUntil) {
      const p = (state.shakeUntil - now) / 260;
      ctx.translate((Math.random() - 0.5) * state.shakePower * p * 2, (Math.random() - 0.5) * state.shakePower * p * 2);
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
    state.sunMotes.forEach((m) => {
      m.y += m.vy;
      if (m.y < -10) { m.y = SUIKA_H + 10; m.x = Math.random() * SUIKA_W; }
      const alpha = 0.28 + 0.25 * Math.sin(now * 0.003 + m.phase);
      ctx.fillStyle = `rgba(255, 248, 210, ${alpha})`;
      ctx.beginPath();
      ctx.arc(m.x + Math.sin(now * 0.001 + m.phase) * 4, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    });

    // 2. Luxury 3D Crystal Showcase Jar
    ctx.save();
    const jarGrad = ctx.createLinearGradient(SUIKA_JAR_L, SUIKA_DANGER_Y, SUIKA_JAR_R, SUIKA_JAR_B);
    jarGrad.addColorStop(0, "rgba(255, 253, 246, 0.72)");
    jarGrad.addColorStop(0.5, "rgba(255, 250, 238, 0.62)");
    jarGrad.addColorStop(1, "rgba(255, 244, 224, 0.78)");
    ctx.fillStyle = jarGrad;
    ctx.beginPath();
    suikaRoundRect(ctx, SUIKA_JAR_L, SUIKA_DANGER_Y - 12, SUIKA_JAR_R - SUIKA_JAR_L, SUIKA_JAR_B - SUIKA_DANGER_Y + 14, [10, 10, 26, 26]);
    ctx.fill();

    // Specular curved glass reflections
    ctx.fillStyle = "rgba(255, 255, 255, 0.44)";
    ctx.beginPath();
    suikaRoundRect(ctx, SUIKA_JAR_L + 9, SUIKA_DANGER_Y + 4, 9, SUIKA_JAR_B - SUIKA_DANGER_Y - 26, 5);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
    ctx.beginPath();
    suikaRoundRect(ctx, SUIKA_JAR_R - 17, SUIKA_DANGER_Y + 16, 5, SUIKA_JAR_B - SUIKA_DANGER_Y - 40, 3);
    ctx.fill();

    // Warm oak wooden base tray underneath jar!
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

    // Danger line & glowing alert bar
    const dangerPulse = state.overflowSec > 0 ? 0.55 + 0.45 * Math.sin(now * 0.022) : 0.4;
    ctx.strokeStyle = `rgba(229, 57, 53, ${dangerPulse})`;
    ctx.lineWidth = state.overflowSec > 0 ? 3.2 : 1.8;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(SUIKA_JAR_L + 6, SUIKA_DANGER_Y);
    ctx.lineTo(SUIKA_JAR_R - 6, SUIKA_DANGER_Y);
    ctx.stroke();
    ctx.setLineDash([]);

    if (state.overflowSec > 0.2) {
      const left = Math.max(0, 2.8 - state.overflowSec).toFixed(1);
      ctx.fillStyle = "rgba(229, 57, 53, 0.14)";
      ctx.fillRect(SUIKA_JAR_L, SUIKA_DANGER_Y - 12, SUIKA_JAR_R - SUIKA_JAR_L, 26);
      ctx.fillStyle = "#c62828";
      ctx.font = "900 12.5px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(tShort(`⚠️ 即将溢出 ${left}s`, `⚠️ Sắp tràn ${left}s`), SUIKA_W / 2, SUIKA_DANGER_Y - 4);
    }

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

    ctx.strokeStyle = "#f2be6b";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // 3. Glowing Aim Guide + Hovering Next Ball (subtle floating bob!)
    if (!state.gameOver && now >= state.canDropAt - 120) {
      const spec = SUIKA_TIERS[state.curTier] || SUIKA_TIERS[0];
      const cx = Math.max(SUIKA_JAR_L + spec.r + 2, Math.min(SUIKA_JAR_R - spec.r - 2, state.aimX));
      const hoverBob = Math.sin(now * 0.006) * 2.5;
      ctx.save();
      const beam = ctx.createLinearGradient(cx, SUIKA_DROP_Y + spec.r, cx, SUIKA_JAR_B);
      beam.addColorStop(0, "rgba(255, 193, 7, 0.55)");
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

      drawBall(ctx, cx, SUIKA_DROP_Y + hoverBob, spec.r, state.curTier, 0, 1, 0, false);
    }

    // 4. Floating NEXT Crystal Orb Badge inside Top-Right Corner!
    const nextSpec = SUIKA_TIERS[state.nextTier] || SUIKA_TIERS[0];
    ctx.save();
    ctx.fillStyle = "rgba(255, 253, 245, 0.9)";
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
    drawBall(ctx, SUIKA_W - 32, 38, 14, state.nextTier, 0, 1, 0, false);
    ctx.restore();

    // 5. Physics Balls
    for (const b of state.balls) {
      drawBall(ctx, b.x, b.y, b.r, b.tier, b.angle, b.popScale, b.squash, b.isGarbage);
    }

    // 6. Luminous Merge Shockwaves!
    state.shockwaves = state.shockwaves.filter((sw) => now - sw.born < sw.dur);
    state.shockwaves.forEach((sw) => {
      if (now < sw.born) return;
      const p = (now - sw.born) / sw.dur;
      const curR = sw.r0 + (sw.r1 - sw.r0) * (1 - Math.pow(1 - p, 2));
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.85;
      ctx.strokeStyle = sw.col;
      ctx.lineWidth = 4.5 * (1 - p);
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, curR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });

    // 7. Sparkle Particles & Confetti
    state.particles = state.particles.filter((p) => now - p.born < p.life);
    for (const p of state.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.085;
      const alpha = Math.max(0, 1 - (now - p.born) / p.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.35 + alpha * 0.65), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8. Juicy Popups
    state.popups = state.popups.filter((p) => now - p.born < 1050);
    for (const p of state.popups) {
      const prog = (now - p.born) / 1050;
      const popSc = prog < 0.16 ? 0.6 + (prog / 0.16) * 0.55 : 1.05;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(prog, 1.8));
      ctx.translate(p.x, p.y - prog * 40);
      ctx.scale(popSc, popSc);
      ctx.font = p.big ? "900 17px sans-serif" : "900 14.5px sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.col;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  function updateHud() {
    if (!state.active) return;
    const hud = document.getElementById("suika-hud");
    const evoStrip = document.getElementById("suika-next-strip");
    const myRole = net.mode === "online" && net.role >= 0 ? net.role : 0;
    const oppRole = 1 - myRole;
    const mySpec = SUIKA_TIERS[state.maxTier] || SUIKA_TIERS[0];
    const oppSpec = SUIKA_TIERS[state.oppMaxTier] || SUIKA_TIERS[0];

    const mm = Math.floor(state.timeLeft / 60);
    const ss = String(state.timeLeft % 60).padStart(2, "0");

    if (hud) {
      const endlessLbl = tShort("♾️ 无限", "♾️ Vô tận");
      if (net.mode === "online") {
        const myLbl = myRole === 0 ? tShort("🧡 噜噜", "🧡 Lulu") : tShort("💖 噜妹", "💖 Lumei");
        const oppLbl = oppRole === 0 ? tShort("🧡 噜噜", "🧡 Lulu") : tShort("💖 噜妹", "💖 Lumei");
        hud.innerHTML = `
          <div class="suika-score-card">
            <img src="${getSkinSrc(myRole)}" alt="${myLbl}" />
            <div class="arc-seat-info">
              <div class="arc-seat-name">${myLbl} ${mySpec.emoji}</div>
              <div class="arc-seat-sub">⭐ ${state.score}</div>
            </div>
          </div>
          <div class="suika-timer-pill" role="status" aria-live="polite">${state.mode === "race" ? `⏱️ ${mm}:${ss}` : endlessLbl}</div>
          <div class="suika-score-card">
            <img src="${getSkinSrc(oppRole)}" alt="${oppLbl}" />
            <div class="arc-seat-info">
              <div class="arc-seat-name">${oppLbl} ${oppSpec.emoji}</div>
              <div class="arc-seat-sub">⭐ ${state.oppScore}${state.oppOver ? tShort(" (满)", " (Đầy)") : ""}</div>
            </div>
          </div>
        `;
      } else {
        hud.innerHTML = `
          <div class="suika-score-card">
            <img src="${getSkinSrc(0)}" alt="${tShort("噜噜", "Lulu")}" />
            <div class="arc-seat-info">
              <div class="arc-seat-name">${tShort("当前得分", "Điểm")} ${mySpec.emoji}</div>
              <div class="arc-seat-sub">⭐ ${state.score}</div>
            </div>
          </div>
          <div class="suika-timer-pill" role="status" aria-live="polite">${state.mode === "race" ? `⏱️ ${mm}:${ss}` : endlessLbl}</div>
          <div class="suika-score-card">
            <img src="${getSkinSrc(1)}" alt="${tShort("噜妹", "Lumei")}" />
            <div class="arc-seat-info">
              <div class="arc-seat-name">🏆 ${tShort("最高纪录", "Kỷ lục")}</div>
              <div class="arc-seat-sub">⭐ ${state.bestScore}</div>
            </div>
          </div>
        `;
      }
    }

    if (evoStrip) {
      evoStrip.innerHTML = SUIKA_TIERS.map((sp) => {
        const unlocked = sp.tier <= state.maxTier;
        const src = getArcadeImgSrc(sp.img);
        const spName = tShort(sp.zh, sp.vi);
        return `<img class="suika-evo-ico${unlocked ? " unlocked" : ""}" src="${src}" title="${spName}" alt="${spName}" />`;
      }).join(`<span class="suika-evo-arr" aria-hidden="true">›</span>`);
    }

    const dropBtn = document.getElementById("suika-drop");
    if (dropBtn) dropBtn.textContent = t("👇 放下水豚", "👇 Thả ngay");
    const restartBtn = document.getElementById("suika-restart");
    if (restartBtn) {
      restartBtn.textContent = tShort("🔄 重开", "🔄 Lại");
      restartBtn.setAttribute("aria-label", t("重新开始", "Chơi lại"));
    }
    const chatBtn = document.getElementById("suika-chat");
    if (chatBtn) chatBtn.setAttribute("aria-label", t("双语快捷喊话", "Tin nhắn nhanh song ngữ"));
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
    window.removeEventListener("pointerup", onWindowPointerUp);
    window.removeEventListener("pointercancel", onWindowPointerCancel);
    window.removeEventListener("blur", onWindowPointerCancel);
  }

  function mountDOM() {
    detachPointerListeners();
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    stage.innerHTML = `
      <div id="suika-hud" class="suika-hud-bar"></div>
      <div id="suika-next-strip" class="suika-next-strip suika-evo-strip"></div>
      <div id="suika-board-wrap" class="arc-board-wrap">
        <canvas id="suika-canvas" class="arc-canvas suika-canvas"></canvas>
      </div>
      <div class="arc-footer">
        <button type="button" id="suika-drop" class="arc-btn m-btn-gold">${t("👇 放下水豚", "👇 Thả ngay")}</button>
        <button type="button" id="suika-restart" class="arc-btn arc-btn-sm m-btn-teal" aria-label="${t("重新开始", "Chơi lại")}">${tShort("🔄 重开", "🔄 Lại")}</button>
        <button type="button" id="suika-chat" class="arc-btn arc-btn-sm m-btn-pink" aria-label="${t("双语快捷喊话", "Tin nhắn nhanh song ngữ")}">💬</button>
      </div>
    `;

    state.canvas = document.getElementById("suika-canvas");
    state.ctx = state.canvas.getContext("2d");

    state.canvas.addEventListener("pointerdown", onCanvasPointerDown);
    state.canvas.addEventListener("pointermove", onCanvasPointerMove);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
    window.addEventListener("blur", onWindowPointerCancel);

    document.getElementById("suika-drop").onclick = dropCurrentBall;
    document.getElementById("suika-restart").onclick = () => {
      resetRun(state.mode);
      updateHud();
      if (net.mode === "online") net.send({ gameType: "suika", eventType: "SUIKA_RESTART", mode: state.mode });
    };
    document.getElementById("suika-chat").onclick = () => window.app?.openQuickChatModal();

    resizeCanvas();
    requestAnimationFrame(resizeCanvas);
  }

  function resizeCanvas() {
    const wrap = document.getElementById("suika-board-wrap");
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

  function enter({ mode = "race" } = {}) {
    clearLoops();
    state.active = true;
    initSunMotes();
    resetRun(mode);
    mountDOM();
    sound.playBgm("arcade");
    updateHud();
    startLoop();
    if (net.mode === "online" && net.role === 0) {
      net.send({ gameType: "suika", eventType: "SYNC_FULL", mode: state.mode });
    }
  }

  function enterAsGuest() { enter({ mode: "race" }); }

  function exit() {
    clearLoops();
    detachPointerListeners();
    state.dragging = false;
    state.activePointerId = null;
    state.canvas = null;
    state.ctx = null;
    state.active = false;
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "suika") return;
    if (data.eventType === "SUIKA_TICK") {
      state.oppScore = data.score || 0;
      state.oppMaxTier = data.maxTier || 0;
      state.oppOver = !!data.over;
      updateHud();
      return;
    }
    if (data.eventType === "SUIKA_ATTACK") {
      state.oppScore = data.score ?? state.oppScore;
      state.oppMaxTier = data.maxTier ?? state.oppMaxTier;
      if (!state.gameOver) {
        const dropX = SUIKA_JAR_L + 40 + Math.random() * (SUIKA_JAR_R - SUIKA_JAR_L - 80);
        spawnBall(2, dropX, SUIKA_DROP_Y + 6, { isGarbage: true });
        sound.playAlert();
        addBurst(dropX, SUIKA_DROP_Y + 22, "#ff5722", tShort("😈 捣蛋橘空投!", "😈 Quýt phá đám!"), 34, true);
        ui.showToast(t("😈 对方发来连击！给你空投了 1 颗捣蛋小橘子！", "😈 Đối phương combo! Ném 1 trái quýt vào hũ bạn!"));
      }
      updateHud();
      return;
    }
    if (data.eventType === "SUIKA_RESTART" || data.eventType === "SYNC_FULL") {
      if (data.eventType === "SUIKA_RESTART" || (data.mode && data.mode !== state.mode && state.balls.length === 0)) {
        resetRun(data.mode || "race");
        updateHud();
      }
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
    enter,
    enterAsGuest,
    exit,
    render: updateHud,
    syncFull: () => net.send({ gameType: "suika", eventType: "SYNC_FULL", mode: state.mode, score: state.score, maxTier: state.maxTier }),
    handleRemoteMessage,
  };
}
