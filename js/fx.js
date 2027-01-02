// Unified Motion, Transitions, Settlement Coronation & Celebration FX (8-Game Shared Layer)
import { sound } from "./audio.js?v=22";
import { t } from "./i18n.js?v=22";

export const FEEDBACK_SELECTOR = [
  ".lobby-btn-big",
  ".m-btn",
  ".dock-btn",
  ".arc-btn",
  ".game-switch-btn",
  ".map-opt",
  ".glossy-chip",
  ".brand-pill",
  ".cam-pill",
  ".weather-pill",
  ".place-cancel-btn",
  ".lobby-stats-btn",
  ".hero-preview",
  ".ludo-dice-badge",
  ".pwa-install-btn",
  ".pwa-update-btn",
  ".quick-em-btn",
  ".quick-chat-btn",
  ".skin-preset-btn",
  ".skin-item-card",
  ".audio-mute-btn",
  ".item-use-btn",
  ".stats-back-btn",
  ".stats-more-btn",
  ".stats-reset-btn",
  ".stats-tab-btn",
  ".stats-close-btn",
  ".ludo-btn",
  ".mem-btn",
  ".gmk-btn",
  ".suika-btn",
  ".rx-btn",
  ".rhy-btn",
  ".chip-btn",
  ".mode-btn",
  ".seg-btn",
  ".arcade-btn",
  'button[class*="ludo-"]',
  '[role="button"][class*="ludo-"]',
  'button[class*="mem-"]',
  '[role="button"][class*="mem-"]',
  'button[class*="gmk-"]',
  '[role="button"][class*="gmk-"]',
  'button[class*="suika-"]',
  '[role="button"][class*="suika-"]',
  'button[class*="rx-"]',
  '[role="button"][class*="rx-"]',
  'button[class*="rhy-"]',
  '[role="button"][class*="rhy-"]',
  'button[class*="btn-"]',
  ".lobby-card button",
  '.lobby-card [role="button"]',
].join(", ");

// High-frequency zero-latency competitive or custom 3D controls keep their own instant feedback & audio
const HIGH_FREQ_EXCLUDE_SELECTOR =
  ".rhy-pad, .rx-zone, .mem-card, .uno-hand-card, .uno-card-back, [data-no-fx]";

const DEFAULT_CONFETTI_COLORS = [
  "#ffca28", // warm gold
  "#ff7043", // yuzu orange
  "#f06292", // lotus pink
  "#26a69a", // teal jade
  "#66bb6a", // sprout green
  "#fff59d", // butter cream
  "#42a5f5", // sky blue
];

const STAGE_TRANSITION_CLASSES = ["fx-stage-enter", "fx-stage-back", "fx-stage-forward"];

let feedbackAttached = false;
let activeConfettiRaf = null;
let activeConfettiCanvas = null;
let activeConfettiWaveTimer = null;
let activeReducedHaloEl = null;
let activeReducedHaloTimer = null;
let activeSettlementClose = null;

const stageTransitionState = new WeakMap();
const springTapTimers = new WeakMap();
const victoryGlowTimers = new WeakMap();

function prefersReducedMotion() {
  try {
    return typeof window !== "undefined" && !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch (e) {
    return false;
  }
}

function ensureRippleClip(el, needsPosCheck = true) {
  if (needsPosCheck && !el.classList.contains("fx-ripple-host")) {
    try {
      if (window.getComputedStyle(el).position === "static") {
        el.classList.add("fx-ripple-host");
      }
    } catch (e) {}
  }
  let clip = el.querySelector(":scope > .fx-ripple-clip");
  if (!clip) {
    clip = document.createElement("span");
    clip.className = "fx-ripple-clip";
    clip.setAttribute("aria-hidden", "true");
    el.appendChild(clip);
  }
  return clip;
}

function triggerSpringRelease(target) {
  if (!target || !target.classList) return;
  const prev = springTapTimers.get(target);
  if (prev) {
    if (prev.raf) cancelAnimationFrame(prev.raf);
    if (prev.tid) clearTimeout(prev.tid);
  }
  target.classList.remove("fx-pressing");
  const hadSpring = target.classList.contains("fx-spring-tap");
  if (hadSpring) target.classList.remove("fx-spring-tap");

  const start = () => {
    target.classList.add("fx-spring-tap");
    const tid = setTimeout(() => {
      target.classList.remove("fx-spring-tap");
      springTapTimers.delete(target);
    }, 240);
    springTapTimers.set(target, { raf: 0, tid });
  };

  if (hadSpring) {
    const raf = requestAnimationFrame(start);
    springTapTimers.set(target, { raf, tid: 0 });
  } else {
    start();
  }
}

/**
 * Play a GPU-composited stage/view entrance transition (opacity + translate3d, 220ms).
 * Auto-cleans class on animationend + safety timer, instant under prefers-reduced-motion,
 * and never leaves an element stuck at opacity: 0.
 */
export function playStageTransition(targetEl, { direction = "enter" } = {}) {
  if (typeof window === "undefined" || !targetEl || !targetEl.classList) return;

  const prev = stageTransitionState.get(targetEl);
  if (prev) {
    if (prev.raf) cancelAnimationFrame(prev.raf);
    if (prev.tid) clearTimeout(prev.tid);
    if (prev.onEnd) targetEl.removeEventListener("animationend", prev.onEnd);
    stageTransitionState.delete(targetEl);
  }

  const wasAnimating = STAGE_TRANSITION_CLASSES.some((c) => targetEl.classList.contains(c));
  targetEl.classList.remove(...STAGE_TRANSITION_CLASSES);

  if (prefersReducedMotion()) return;

  const dir = String(direction || "enter").toLowerCase();
  const cls =
    dir === "back" || dir === "exit" || dir === "lobby"
      ? "fx-stage-back"
      : dir === "forward"
        ? "fx-stage-forward"
        : "fx-stage-enter";

  const activate = () => {
    if (!targetEl.isConnected) {
      stageTransitionState.delete(targetEl);
      return;
    }
    const cleanup = () => {
      const cur = stageTransitionState.get(targetEl);
      if (cur && cur.tid) clearTimeout(cur.tid);
      if (cur && cur.onEnd) targetEl.removeEventListener("animationend", cur.onEnd);
      targetEl.classList.remove(cls);
      stageTransitionState.delete(targetEl);
    };
    const onEnd = (ev) => {
      if (ev.target === targetEl) cleanup();
    };
    targetEl.classList.add(cls);
    targetEl.addEventListener("animationend", onEnd);
    const tid = setTimeout(cleanup, 280);
    stageTransitionState.set(targetEl, { raf: 0, tid, onEnd });
  };

  if (wasAnimating) {
    const raf = requestAnimationFrame(activate);
    stageTransitionState.set(targetEl, { raf, tid: 0, onEnd: null });
  } else {
    activate();
  }
}

/**
 * Trigger a festive lightweight canvas confetti + silk ribbon + star burst across the viewport.
 * Backward compatible with Monopoly/UNO calls; supports intensity ("light" | "normal" | "grand")
 * and static golden halo fallback under prefers-reduced-motion.
 */
export function celebrateVictory({ title = "", color = "", intensity = "normal" } = {}) {
  if (typeof document === "undefined" || typeof window === "undefined") return;

  const modalCard = document.getElementById("modal-card");
  const modalBackdrop = document.getElementById("modal-backdrop");
  const modalVisible = Boolean(modalBackdrop && !modalBackdrop.classList.contains("hidden"));

  if (modalCard && modalVisible) {
    const prev = victoryGlowTimers.get(modalCard);
    if (prev) {
      if (prev.raf) cancelAnimationFrame(prev.raf);
      if (prev.tid) clearTimeout(prev.tid);
    }
    const hadGlow = modalCard.classList.contains("fx-victory-glow");
    if (hadGlow) modalCard.classList.remove("fx-victory-glow");
    const applyGlow = () => {
      modalCard.classList.add("fx-victory-glow");
      const tid = setTimeout(() => {
        modalCard.classList.remove("fx-victory-glow");
        victoryGlowTimers.delete(modalCard);
      }, 2400);
      victoryGlowTimers.set(modalCard, { raf: 0, tid });
    };
    if (hadGlow) {
      const raf = requestAnimationFrame(applyGlow);
      victoryGlowTimers.set(modalCard, { raf, tid: 0 });
    } else {
      applyGlow();
    }
  } else if (title) {
    const badge = document.createElement("div");
    badge.className = "fx-victory-toast";
    badge.textContent = title;
    if (color) badge.style.borderColor = color;
    document.body.appendChild(badge);
    setTimeout(() => badge.remove(), 2400);
  }

  // Graceful static golden aura fallback for reduced motion
  if (prefersReducedMotion()) {
    if (activeReducedHaloTimer) {
      clearTimeout(activeReducedHaloTimer);
      activeReducedHaloTimer = null;
    }
    if (activeReducedHaloEl) {
      activeReducedHaloEl.remove();
      activeReducedHaloEl = null;
    }
    if (!modalVisible) {
      const halo = document.createElement("div");
      halo.className = "fx-victory-halo-static";
      halo.setAttribute("aria-hidden", "true");
      if (color) halo.style.setProperty("--fx-accent", color);
      document.body.appendChild(halo);
      activeReducedHaloEl = halo;
      activeReducedHaloTimer = setTimeout(() => {
        halo.remove();
        if (activeReducedHaloEl === halo) activeReducedHaloEl = null;
        activeReducedHaloTimer = null;
      }, 1700);
    }
    return;
  }

  // Clean up any previous unfinished burst
  if (activeConfettiRaf) {
    cancelAnimationFrame(activeConfettiRaf);
    activeConfettiRaf = null;
  }
  if (activeConfettiWaveTimer) {
    clearTimeout(activeConfettiWaveTimer);
    activeConfettiWaveTimer = null;
  }
  if (activeConfettiCanvas) {
    activeConfettiCanvas.remove();
    activeConfettiCanvas = null;
  }

  const canvas = document.createElement("canvas");
  canvas.className = "fx-confetti-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth || 390;
  const h = window.innerHeight || 844;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  document.body.appendChild(canvas);
  activeConfettiCanvas = canvas;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    activeConfettiCanvas = null;
    return;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const mode = String(intensity || "normal").toLowerCase();
  const palette = color ? [color, color, "#ffd54f", ...DEFAULT_CONFETTI_COLORS] : DEFAULT_CONFETTI_COLORS;
  const wave1Count =
    mode === "light"
      ? (w >= 768 ? 50 : 36)
      : mode === "grand"
        ? (w >= 768 ? 92 : 68)
        : (w >= 768 ? 84 : 62);
  const MAX_PARTICLES = 136;
  const particles = [];

  const spawnWave = (count, bornAt, isSecondWave = false) => {
    const budget = Math.max(0, Math.min(count, MAX_PARTICLES - particles.length));
    for (let i = 0; i < budget; i++) {
      const lane = isSecondWave ? (i % 2 === 0 ? 2 : i % 3) : i % 3;
      const x =
        lane === 0
          ? w * (0.1 + Math.random() * 0.08)
          : lane === 1
            ? w * (0.82 + Math.random() * 0.08)
            : w * (0.2 + Math.random() * 0.6);
      const y = lane === 2 ? h * (isSecondWave ? 0.14 : 0.18) : h * (isSecondWave ? 0.44 : 0.54);
      const baseAngle =
        lane === 0
          ? -Math.PI * (0.26 + Math.random() * 0.26)
          : lane === 1
            ? -Math.PI * (0.48 + Math.random() * 0.26)
            : -Math.PI * (0.16 + Math.random() * 0.68);
      const speed = (lane === 2 ? 4.1 : 6.9) + Math.random() * 6.2;
      const shapeRoll = i % 10;
      const shape =
        shapeRoll === 0 || shapeRoll === 5
          ? "star"
          : shapeRoll === 2
            ? "sparkle"
            : shapeRoll === 4
              ? "circle"
              : shapeRoll === 1 || shapeRoll === 6 || shapeRoll === 8
                ? "ribbon"
                : "confetti";
      particles.push({
        x,
        y,
        vx: Math.cos(baseAngle) * speed,
        vy: Math.sin(baseAngle) * speed - (isSecondWave ? 1.8 : 1.4),
        size: shape === "ribbon" ? 8 + Math.random() * 7 : 5.5 + Math.random() * 5.5,
        aspect: shape === "ribbon" ? 0.34 + Math.random() * 0.22 : 0.55 + Math.random() * 0.35,
        color: palette[i % palette.length],
        shape,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.22,
        wobble: Math.random() * Math.PI * 2,
        wobbleSpeed: 0.08 + Math.random() * 0.08,
        bornAt,
        life: (isSecondWave ? 1750 : 1950) + Math.random() * 680,
      });
    }
  };

  const tStart = performance.now();
  let lastTime = tStart;
  const maxLife = mode === "grand" ? 3050 : mode === "light" ? 2350 : 2650;

  spawnWave(wave1Count, tStart, false);

  if (mode === "grand") {
    activeConfettiWaveTimer = setTimeout(() => {
      activeConfettiWaveTimer = null;
      if (activeConfettiCanvas === canvas) {
        spawnWave(w >= 768 ? 44 : 32, performance.now(), true);
      }
    }, 380);
  }

  const drawStar = (r) => {
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a1 = (k * 2 * Math.PI) / 5 - Math.PI / 2;
      const a2 = a1 + Math.PI / 5;
      ctx.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
      ctx.lineTo(Math.cos(a2) * (r * 0.44), Math.sin(a2) * (r * 0.44));
    }
    ctx.closePath();
    ctx.fill();
  };

  const drawSparkle = (r) => {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0);
    ctx.quadraticCurveTo(r * 0.16, r * 0.16, 0, r);
    ctx.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0);
    ctx.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r);
    ctx.closePath();
    ctx.fill();
  };

  const tick = (now) => {
    const totalElapsed = now - tStart;
    if (totalElapsed >= maxLife) {
      if (activeConfettiWaveTimer) {
        clearTimeout(activeConfettiWaveTimer);
        activeConfettiWaveTimer = null;
      }
      canvas.remove();
      if (activeConfettiCanvas === canvas) activeConfettiCanvas = null;
      activeConfettiRaf = null;
      return;
    }

    const dt = Math.min(32, Math.max(4, now - lastTime)) / 16.6667;
    lastTime = now;

    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const age = now - p.bornAt;
      if (age < 0 || age > p.life) continue;

      const dragX = Math.pow(0.985, dt);
      const dragY = Math.pow(0.99, dt);
      p.vx *= dragX;
      p.vy = p.vy * dragY + 0.21 * dt;
      p.wobble += p.wobbleSpeed * dt;
      p.x += (p.vx + Math.sin(p.wobble) * 0.62) * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;

      const remain = 1 - age / p.life;
      const alpha = remain < 0.28 ? remain / 0.28 : 1;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;

      if (p.shape === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === "star") {
        drawStar(p.size * 0.56);
      } else if (p.shape === "sparkle") {
        drawSparkle(p.size * 0.64);
      } else if (p.shape === "ribbon") {
        const twist = Math.cos(p.wobble * 1.65);
        ctx.scale(1, Math.max(0.24, Math.abs(twist)));
        const rw = p.size * 1.25;
        const rh = p.size * p.aspect;
        ctx.beginPath();
        ctx.moveTo(-rw * 0.5, -rh * 0.5);
        ctx.quadraticCurveTo(0, -rh * 1.25, rw * 0.5, -rh * 0.4);
        ctx.lineTo(rw * 0.5, rh * 0.5);
        ctx.quadraticCurveTo(0, -rh * 0.25, -rw * 0.5, rh * 0.5);
        ctx.closePath();
        ctx.fill();
      } else {
        const flipScale = Math.cos(p.wobble * 1.35);
        ctx.scale(1, Math.max(0.22, Math.abs(flipScale)));
        ctx.fillRect(-p.size * 0.5, -p.size * p.aspect * 0.5, p.size, p.size * p.aspect);
      }
      ctx.restore();
    }

    activeConfettiRaf = requestAnimationFrame(tick);
  };

  activeConfettiRaf = requestAnimationFrame(tick);
}

/**
 * Dismiss any currently open unified settlement coronation overlay immediately.
 */
export function dismissUnifiedSettlement() {
  if (typeof activeSettlementClose === "function") {
    const fn = activeSettlementClose;
    activeSettlementClose = null;
    fn();
  }
}

/**
 * Unified skippable victory coronation overlay matching Monopoly & UNO visual specification.
 * Supports tap-to-skip, Escape key dismissal, optional autoCloseMs, bilingual stats rows,
 * original avatar halo, and automatic cleanup on unmount/exit.
 */
export function showUnifiedSettlement({
  container = null,
  badge = "👑",
  title = "",
  subtitle = "",
  winnerAvatar = "",
  winnerName = "",
  accentColor = "#ffca28",
  stats = [],
  autoCloseMs = 0,
  onClose = null,
  isAlert = false,
  skipHint = "",
} = {}) {
  if (typeof document === "undefined" || typeof window === "undefined") {
    if (typeof onClose === "function") onClose();
    return Promise.resolve();
  }

  // Ensure only one unified settlement overlay exists at a time
  dismissUnifiedSettlement();

  const mountTarget = container && container.appendChild ? container : document.body;
  const isScoped = mountTarget !== document.body;

  if (isScoped && !mountTarget.classList.contains("fx-settle-host")) {
    try {
      if (window.getComputedStyle(mountTarget).position === "static") {
        mountTarget.classList.add("fx-settle-host");
      }
    } catch (e) {}
  }

  const overlay = document.createElement("div");
  overlay.className = `fx-settle-overlay${isScoped ? " scoped" : ""}${isAlert ? " is-alert" : ""}`;
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("tabindex", "-1");
  if (title) overlay.setAttribute("aria-label", title);
  overlay.style.setProperty("--fx-accent", accentColor || "#ffca28");

  const card = document.createElement("div");
  card.className = "fx-settle-card";

  if (winnerAvatar || badge) {
    const avatarWrap = document.createElement("div");
    avatarWrap.className = "fx-settle-avatar-wrap";

    const halo = document.createElement("div");
    halo.className = "fx-settle-halo";
    halo.setAttribute("aria-hidden", "true");
    avatarWrap.appendChild(halo);

    if (winnerAvatar) {
      if (badge) {
        const badgeEl = document.createElement("div");
        badgeEl.className = "fx-settle-badge";
        badgeEl.setAttribute("aria-hidden", "true");
        badgeEl.textContent = badge;
        avatarWrap.appendChild(badgeEl);
      }
      const img = document.createElement("img");
      img.className = "fx-settle-avatar";
      img.src = winnerAvatar;
      img.alt = winnerName || title || "Winner";
      img.decoding = "async";
      avatarWrap.appendChild(img);
    } else {
      const emblem = document.createElement("div");
      emblem.className = "fx-settle-emblem";
      emblem.setAttribute("aria-hidden", "true");
      emblem.textContent = badge || "🏆";
      avatarWrap.appendChild(emblem);
    }

    card.appendChild(avatarWrap);
  }

  if (winnerName) {
    const nameEl = document.createElement("div");
    nameEl.className = "fx-settle-name";
    nameEl.textContent = winnerName;
    card.appendChild(nameEl);
  }

  if (title) {
    const titleEl = document.createElement("div");
    titleEl.className = "fx-settle-title";
    titleEl.textContent = title;
    card.appendChild(titleEl);
  }

  if (subtitle) {
    const subEl = document.createElement("div");
    subEl.className = "fx-settle-sub";
    subEl.textContent = subtitle;
    card.appendChild(subEl);
  }

  if (Array.isArray(stats) && stats.length > 0) {
    const listEl = document.createElement("div");
    listEl.className = "fx-settle-stats";
    stats.forEach((item) => {
      if (item == null) return;
      const row = document.createElement("div");
      row.className = "fx-settle-stat-row";
      if (typeof item === "string") {
        row.classList.add("single");
        row.textContent = item;
      } else {
        if (item.highlight) row.classList.add("highlight");
        const left = document.createElement("span");
        left.className = "fx-settle-stat-label";
        left.textContent =
          item.label != null
            ? String(item.label)
            : item.labelZh || item.labelVi
              ? t(item.labelZh || "", item.labelVi || "")
              : "";
        const right = document.createElement("span");
        right.className = "fx-settle-stat-val";
        right.textContent = item.value != null ? String(item.value) : "";
        row.appendChild(left);
        row.appendChild(right);
      }
      listEl.appendChild(row);
    });
    card.appendChild(listEl);
  }

  const skipEl = document.createElement("div");
  skipEl.className = "fx-settle-skip";
  skipEl.textContent = skipHint || t("轻点跳过", "Chạm để bỏ qua");
  card.appendChild(skipEl);

  overlay.appendChild(card);
  mountTarget.appendChild(overlay);

  return new Promise((resolve) => {
    let closed = false;
    let tid = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (tid) {
        clearTimeout(tid);
        tid = null;
      }
      document.removeEventListener("keydown", onKeyDown, true);
      overlay.removeEventListener("click", cleanup);
      if (activeSettlementClose === cleanup) activeSettlementClose = null;
      overlay.remove();
      if (typeof onClose === "function") {
        try {
          onClose();
        } catch (e) {}
      }
      resolve();
    };

    const onKeyDown = (ev) => {
      if (ev.key === "Escape" || ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        ev.stopPropagation();
        cleanup();
      }
    };

    activeSettlementClose = cleanup;
    overlay.addEventListener("click", cleanup);
    document.addEventListener("keydown", onKeyDown, true);

    const ms = Number(autoCloseMs) || 0;
    if (ms > 0) {
      const effectiveMs = prefersReducedMotion() ? Math.min(ms, 260) : ms;
      tid = setTimeout(cleanup, effectiveMs);
    }
  });
}

/**
 * Compatibility alias matching Phase-A report signature; delegates to showUnifiedSettlement.
 */
export function showVictoryCinematic({
  container = null,
  avatarSrc = "",
  crown = "👑",
  title = "",
  subtitle = "",
  winnerName = "",
  accentColor = "#ffca28",
  stats = [],
  isAlert = false,
  durationMs = 1150,
  onClose = null,
} = {}) {
  return showUnifiedSettlement({
    container,
    badge: crown,
    title,
    subtitle,
    winnerAvatar: avatarSrc,
    winnerName,
    accentColor,
    stats,
    autoCloseMs: durationMs,
    onClose,
    isAlert,
  });
}

/**
 * Trigger a soft radial highlight pulse inside any element without clipping badges or forcing reflow.
 */
export function triggerRipplePulse(el, color = "rgba(255, 213, 79, 0.58)") {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (!el || !el.classList || prefersReducedMotion()) return;

  const clip = ensureRippleClip(el, true);
  const pulse = document.createElement("span");
  pulse.className = "fx-ripple-pulse";
  if (color) pulse.style.setProperty("--fx-ripple-color", color);
  clip.appendChild(pulse);
  setTimeout(() => pulse.remove(), 480);
}

/**
 * Spawn a lightweight GPU-animated floating badge/callout inside container; auto-recycles cleanly.
 */
export function spawnFloatingBadge(
  container,
  { x = null, y = null, text = "", color = "#ff8f00", scale = 1 } = {}
) {
  if (typeof document === "undefined" || typeof window === "undefined") return null;
  const label = text == null ? "" : String(text).trim();
  if (!label) return null;

  const host = container && container.appendChild ? container : document.body;
  const isBody = host === document.body;

  if (!isBody && !host.classList.contains("fx-badge-host")) {
    try {
      if (window.getComputedStyle(host).position === "static") {
        host.classList.add("fx-badge-host");
      }
    } catch (e) {}
  }

  // Cap active floating badges per host so rapid combo spam never bloats the DOM
  const existing = host.querySelectorAll(":scope > .fx-float-badge");
  if (existing.length >= 12) {
    existing[0].remove();
  }

  const badge = document.createElement("div");
  badge.className = `fx-float-badge${isBody ? " fixed" : ""}`;
  badge.setAttribute("aria-hidden", "true");
  badge.textContent = label;
  badge.style.left = typeof x === "number" ? `${x}px` : x || "50%";
  badge.style.top = typeof y === "number" ? `${y}px` : y || "42%";
  badge.style.setProperty("--fx-badge-color", color || "#ff8f00");
  const numScale = Number.isFinite(Number(scale)) ? Math.max(0.6, Math.min(2.2, Number(scale))) : 1;
  badge.style.setProperty("--fx-badge-scale", String(numScale));

  host.appendChild(badge);
  const ttl = prefersReducedMotion() ? 550 : 860;
  setTimeout(() => badge.remove(), ttl);
  return badge;
}

/**
 * Attach delegated GPU-composited spring & ripple tactile feedback across all 8 games,
 * lobby, stats, and settings modals without clipping badges or causing synchronous reflow.
 */
export function attachButtonFeedback() {
  if (feedbackAttached || typeof document === "undefined" || typeof window === "undefined") return;
  feedbackAttached = true;

  const findTarget = (raw) => {
    if (!raw || !raw.closest) return null;
    const target = raw.closest(FEEDBACK_SELECTOR);
    if (!target || target.disabled || target.getAttribute("aria-disabled") === "true") return null;
    if (target.matches(HIGH_FREQ_EXCLUDE_SELECTOR) || target.closest("[data-no-fx]")) return null;
    return target;
  };

  document.addEventListener(
    "pointerdown",
    (ev) => {
      const target = findTarget(ev.target);
      if (!target) return;

      // Unlock & gentle click tactile cue (skips explicitly silent buttons)
      if (!target.hasAttribute("data-silent-click")) {
        sound.unlock();
        sound.playClick();
      }

      if (prefersReducedMotion()) return;

      // Read geometry & style BEFORE mutating DOM to guarantee zero forced synchronous reflow
      const rect = target.getBoundingClientRect();
      const needsHostPos =
        !target.classList.contains("fx-ripple-host") &&
        window.getComputedStyle(target).position === "static";

      // DOM writes
      if (needsHostPos) target.classList.add("fx-ripple-host");
      const clip = ensureRippleClip(target, false);
      const size = Math.max(rect.width, rect.height) * 1.35;
      const cx = ev.clientX ? ev.clientX - rect.left : rect.width / 2;
      const cy = ev.clientY ? ev.clientY - rect.top : rect.height / 2;

      const wave = document.createElement("span");
      wave.className = "fx-ripple";
      wave.style.width = `${size}px`;
      wave.style.height = `${size}px`;
      wave.style.left = `${cx - size / 2}px`;
      wave.style.top = `${cy - size / 2}px`;
      clip.appendChild(wave);
      setTimeout(() => wave.remove(), 460);

      target.classList.add("fx-pressing");

      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        clearTimeout(fallbackTid);
        window.removeEventListener("pointerup", release);
        window.removeEventListener("pointercancel", release);
        triggerSpringRelease(target);
      };
      const fallbackTid = setTimeout(release, 210);
      window.addEventListener("pointerup", release, { once: true, passive: true });
      window.addEventListener("pointercancel", release, { once: true, passive: true });
    },
    { passive: true }
  );

  // Keyboard activation tactile feedback (Enter / Space) while preserving :focus-visible
  document.addEventListener(
    "keydown",
    (ev) => {
      if (ev.repeat || (ev.key !== "Enter" && ev.key !== " ")) return;
      const target = findTarget(ev.target);
      if (!target || prefersReducedMotion()) return;
      triggerRipplePulse(target, "rgba(255, 255, 255, 0.45)");
      triggerSpringRelease(target);
    },
    { passive: true }
  );
}
