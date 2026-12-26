// Unified Motion & Celebration FX: Lightweight Confetti Victory Burst + Tactile Spring/Ripple Button Feedback
import { sound } from "./audio.js?v=17";

const FEEDBACK_SELECTOR =
  ".lobby-btn-big, .m-btn, .dock-btn, .arc-btn, .game-switch-btn, .map-opt, .glossy-chip";

const DEFAULT_CONFETTI_COLORS = [
  "#ffca28", // warm gold
  "#ff7043", // yuzu orange
  "#f06292", // lotus pink
  "#26a69a", // teal jade
  "#66bb6a", // sprout green
  "#fff59d", // butter cream
  "#42a5f5", // sky blue
];

let feedbackAttached = false;
let activeConfettiRaf = null;
let activeConfettiCanvas = null;

function prefersReducedMotion() {
  try {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (e) {
    return false;
  }
}

/**
 * Trigger a festive lightweight canvas confetti burst across the viewport.
 * Automatically adds a celebratory shimmer to any open victory modal.
 */
export function celebrateVictory({ title = "", color = "" } = {}) {
  const modalCard = document.getElementById("modal-card");
  const modalBackdrop = document.getElementById("modal-backdrop");
  const modalVisible = modalBackdrop && !modalBackdrop.classList.contains("hidden");

  if (modalCard && modalVisible) {
    modalCard.classList.remove("fx-victory-glow");
    void modalCard.offsetWidth;
    modalCard.classList.add("fx-victory-glow");
    setTimeout(() => modalCard.classList.remove("fx-victory-glow"), 2400);
  } else if (title) {
    const badge = document.createElement("div");
    badge.className = "fx-victory-toast";
    badge.textContent = title;
    if (color) badge.style.borderColor = color;
    document.body.appendChild(badge);
    setTimeout(() => badge.remove(), 2400);
  }

  if (prefersReducedMotion()) return;

  // Clean up any previous unfinished burst
  if (activeConfettiRaf) {
    cancelAnimationFrame(activeConfettiRaf);
    activeConfettiRaf = null;
  }
  if (activeConfettiCanvas) {
    activeConfettiCanvas.remove();
    activeConfettiCanvas = null;
  }

  const canvas = document.createElement("canvas");
  canvas.className = "fx-confetti-canvas";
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

  const palette = color ? [color, color, ...DEFAULT_CONFETTI_COLORS] : DEFAULT_CONFETTI_COLORS;
  const count = w >= 768 ? 96 : 72;
  const particles = [];

  for (let i = 0; i < count; i++) {
    // Launch from left cannon, right cannon, and upper center fan
    const lane = i % 3;
    const x = lane === 0 ? w * 0.14 : lane === 1 ? w * 0.86 : w * (0.25 + Math.random() * 0.5);
    const y = lane === 2 ? h * 0.18 : h * 0.52;
    const baseAngle =
      lane === 0
        ? -Math.PI * (0.28 + Math.random() * 0.24)
        : lane === 1
          ? -Math.PI * (0.48 + Math.random() * 0.24)
          : -Math.PI * (0.18 + Math.random() * 0.64);
    const speed = (lane === 2 ? 4.2 : 6.8) + Math.random() * 6.5;
    particles.push({
      x,
      y,
      vx: Math.cos(baseAngle) * speed,
      vy: Math.sin(baseAngle) * speed - 1.5,
      size: 6 + Math.random() * 6,
      aspect: 0.45 + Math.random() * 0.5,
      color: palette[i % palette.length],
      shape: i % 5 === 0 ? "circle" : i % 7 === 0 ? "star" : "ribbon",
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.24,
      wobble: Math.random() * Math.PI * 2,
      wobbleSpeed: 0.08 + Math.random() * 0.08,
      life: 1950 + Math.random() * 750,
    });
  }

  const tStart = performance.now();
  const maxLife = 2750;

  const drawStar = (cx, cy, r) => {
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a1 = (k * 2 * Math.PI) / 5 - Math.PI / 2;
      const a2 = a1 + Math.PI / 5;
      ctx.lineTo(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);
      ctx.lineTo(cx + Math.cos(a2) * (r * 0.45), cy + Math.sin(a2) * (r * 0.45));
    }
    ctx.closePath();
    ctx.fill();
  };

  const tick = (now) => {
    const elapsed = now - tStart;
    if (elapsed >= maxLife) {
      canvas.remove();
      if (activeConfettiCanvas === canvas) activeConfettiCanvas = null;
      activeConfettiRaf = null;
      return;
    }

    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (elapsed > p.life) continue;
      p.vx *= 0.985;
      p.vy = p.vy * 0.99 + 0.22;
      p.wobble += p.wobbleSpeed;
      p.x += p.vx + Math.sin(p.wobble) * 0.6;
      p.y += p.vy;
      p.rot += p.vRot;

      const remain = 1 - elapsed / p.life;
      const alpha = remain < 0.28 ? remain / 0.28 : 1;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;

      if (p.shape === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === "star") {
        drawStar(0, 0, p.size * 0.58);
      } else {
        const flipScale = Math.cos(p.wobble * 1.4);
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
 * Attach delegated spring & ripple tactile feedback to primary action buttons
 * without clipping protruding badges (like #bag-count-dot).
 */
export function attachButtonFeedback() {
  if (feedbackAttached) return;
  feedbackAttached = true;

  document.addEventListener(
    "pointerdown",
    (ev) => {
      const target = ev.target && ev.target.closest ? ev.target.closest(FEEDBACK_SELECTOR) : null;
      if (!target || target.disabled) return;

      // Unlock & gentle click tactile cue (skips disabled or explicitly silent buttons)
      if (!target.hasAttribute("data-silent-click")) {
        sound.unlock();
        sound.playClick();
      }

      if (prefersReducedMotion()) return;

      // Keep ripple strictly inside an inner rounded clip wrapper so external badge dots never clip
      let clip = target.querySelector(":scope > .fx-ripple-clip");
      if (!clip) {
        clip = document.createElement("span");
        clip.className = "fx-ripple-clip";
        clip.setAttribute("aria-hidden", "true");
        target.appendChild(clip);
      }

      const rect = target.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 1.35;
      const x = (ev.clientX || rect.left + rect.width / 2) - rect.left - size / 2;
      const y = (ev.clientY || rect.top + rect.height / 2) - rect.top - size / 2;

      const wave = document.createElement("span");
      wave.className = "fx-ripple";
      wave.style.width = `${size}px`;
      wave.style.height = `${size}px`;
      wave.style.left = `${x}px`;
      wave.style.top = `${y}px`;
      clip.appendChild(wave);
      setTimeout(() => wave.remove(), 460);

      target.classList.remove("fx-spring-tap");
      void target.offsetWidth;
      target.classList.add("fx-spring-tap");
      setTimeout(() => target.classList.remove("fx-spring-tap"), 240);
    },
    { passive: true }
  );
}
