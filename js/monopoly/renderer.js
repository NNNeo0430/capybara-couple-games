// Upgraded 2.5D Isometric Board Canvas Renderer:
// - Progressive 2.5D Buildings (Lv.1 Cozy Cottage -> Lv.2 Villa -> Lv.3 Golden Landmark Tower)
// - On-tile Price / Rent Badges (always legible without tapping!)
// - Floating Coin Popups (+1,500 / -800) & Flying Coin Arc Particles
// - Smooth Airplane Curved Flight Animation (no jarring teleport!)
// - Clean pinch-to-zoom, drag pan, auto-follow camera, weather ambience

import { MAPS, REGIONS } from "../data/maps.js?v=22";
import { getLangMode } from "../i18n.js?v=22";
import { mapImages, tileAtlasImages, getSkinSprite, activeSkins, ensureMapAssetsLoaded } from "../skins.js?v=22";

const TILE_ATLAS_META = {
  cn: { cols: 6, cell: 224 },
  vn: { cols: 7, cell: 224 },
};

const CITY_ATLAS_INDEX = {};
["cn", "vn"].forEach((mk) => {
  CITY_ATLAS_INDEX[mk] = {};
  let ord = 0;
  (MAPS[mk]?.tiles || []).forEach((tl, idx) => {
    if (tl.type === "city") {
      const cols = TILE_ATLAS_META[mk].cols;
      CITY_ATLAS_INDEX[mk][idx] = { col: ord % cols, row: Math.floor(ord / cols) };
      ord += 1;
    }
  });
});

function shadeHex(hex, pct) {
  const num = parseInt(hex.replace("#", ""), 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 255) + Math.round(255 * pct)));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 255) + Math.round(255 * pct)));
  const b = Math.min(255, Math.max(0, (num & 255) + Math.round(255 * pct)));
  return `rgb(${r},${g},${b})`;
}

// Compute exact reading-upright corners (tl, tr, bl, br) for a city tile body on ALL 4 diamond edges!
function getUprightBodyCorners(bodyPts, tilt, edgeAngle, toScreenX, toScreenY) {
  const pts = bodyPts.map((p) => ({ x: toScreenX(p.x), y: toScreenY(p.y) }));
  const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
  const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;
  const angle = tilt * edgeAngle;
  const rx = Math.cos(angle), ry = Math.sin(angle);
  const dx = -Math.sin(angle), dy = Math.cos(angle); // Always points visually downward!

  const scored = pts.map((pt) => ({
    pt,
    u: (pt.x - cx) * rx + (pt.y - cy) * ry,
    v: (pt.x - cx) * dx + (pt.y - cy) * dy,
  }));
  scored.sort((a, b) => a.v - b.v);
  const topPair = scored.slice(0, 2).sort((a, b) => a.u - b.u).map((s) => s.pt);
  const botPair = scored.slice(2, 4).sort((a, b) => a.u - b.u).map((s) => s.pt);
  return { tl: topPair[0], tr: topPair[1], bl: botPair[0], br: botPair[1] };
}

function drawAtlasCellOnParallelogram(ctx, atlas, sx, sy, sw, sh, tl, tr, bl) {
  if (!atlas || !atlas.complete || atlas.naturalWidth <= 0 || sw <= 0 || sh <= 0) return;
  if (sx < 0 || sy < 0 || sx + sw > atlas.naturalWidth || sy + sh > atlas.naturalHeight) return;
  const a = (tr.x - tl.x) / sw;
  const b = (tr.y - tl.y) / sw;
  const c = (bl.x - tl.x) / sh;
  const d = (bl.y - tl.y) / sh;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c) || !Number.isFinite(d)) return;
  if (Math.abs(a * d - b * c) < 1e-6) return;
  ctx.save();
  ctx.transform(a, b, c, d, tl.x, tl.y);
  ctx.drawImage(atlas, sx, sy, sw, sh, 0, 0, sw, sh);
  ctx.restore();
}

const SPECIAL_TILE_BG = {
  start:  "#ffe9a8",
  jail:   "#e3e8ee",
  park:   "#daf4e5",
  flight: "#d9f0ff",
  chance: "#ffe4ee",
  fate:   "#efe4ff",
  shop:   "#ffe4c4",
};

function tracePoly(ctx, pts, toScreenX, toScreenY, dyOffset = 0) {
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const sx = toScreenX(p.x);
    const sy = toScreenY(p.y) + dyOffset;
    if (idx === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
}

function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y;
    const xj = pts[j].x, yj = pts[j].y;
    const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function formatCompactPrice(n) {
  if (n >= 1000) {
    const k = n / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(n);
}

export class BoardRenderer {
  constructor(canvas, state, helpers) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.state = state;
    this.helpers = helpers; // { getMapKey, getWeather, hasMonopoly, getTileRent, getBuyPrice, onTileTap, onCameraChange }
    this.lastViewport = { drawX: 0, drawY: 0, drawW: 1, drawH: 1, labelScale: 1 };
    this.floatingTexts = []; // { nx, ny, text, color, life, offsetY }
    this.tileRipples = [];   // { tileIdx, t0, dur, color, isFinal }
    this.flightAnim = null;  // { playerId, fromX, fromY, toX, toY, t0, dur }
    this.buildPops = {};     // tileIdx -> t0 (bounce scale + golden beam animation when bought/upgraded)
    this.headStickerCache = {}; // "ownerId_skinId" -> offscreen die-cut head sticker canvas
    this.hoveredTile = -1;
    this.running = false;
    this.rafId = null;
    this._dpr = 1;
    this._orientTimer = null;
    this._boundHandlers = null;

    this.gesture = {
      mode: null, startX: 0, startY: 0, lastX: 0, lastY: 0,
      movedDist: 0, pinchDist: 0, pinchMidX: 0, pinchMidY: 0,
    };

    this._bindEvents();
    this.resize();
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      try {
        this.render();
      } catch (err) {
        console.error("[BoardRenderer]", err);
      }
      if (this.running) this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this._orientTimer) {
      clearTimeout(this._orientTimer);
      this._orientTimer = null;
    }
    this.gesture.mode = null;
    this.hoveredTile = -1;
    if (this.flightAnim) {
      const done = this.flightAnim.onDone;
      this.flightAnim = null;
      if (done) done();
    }
  }

  destroy() {
    this.stop();
    const h = this._boundHandlers;
    if (!h) return;
    window.removeEventListener("resize", h.onResize);
    window.removeEventListener("orientationchange", h.onOrientationChange);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener("resize", h.onResize);
    }
    this.canvas.removeEventListener("touchstart", h.onTouchStart);
    this.canvas.removeEventListener("touchmove", h.onTouchMove);
    this.canvas.removeEventListener("touchend", h.onTouchEnd);
    this.canvas.removeEventListener("wheel", h.onWheel);
    this.canvas.removeEventListener("mousedown", h.onMouseDown);
    window.removeEventListener("mousemove", h.onMouseMove);
    window.removeEventListener("mouseup", h.onMouseUp);
    this._boundHandlers = null;
  }

  _syncCanvasSize() {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : null;
    const w = Math.round((rect && rect.width) || this.canvas.clientWidth || window.innerWidth || 0);
    const h = Math.round((rect && rect.height) || this.canvas.clientHeight || window.innerHeight || 0);
    if (!w || !h) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH || this._dpr !== dpr) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this._dpr = dpr;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h, dpr };
  }

  resize() {
    this._syncCanvasSize();
  }

  triggerBuildPop(tileIdx) {
    this.buildPops[tileIdx] = performance.now();
  }

  triggerTileRipple(tileIdx, color = "#ffca28", { isFinal = false } = {}) {
    this.tileRipples.push({
      tileIdx,
      t0: performance.now(),
      dur: isFinal ? 720 : 420,
      color,
      isFinal,
    });
    if (this.tileRipples.length > 18) {
      this.tileRipples.splice(0, this.tileRipples.length - 18);
    }
  }

  tileToClientPos(tileIdx) {
    const mapObj = MAPS[this.helpers.getMapKey()];
    const c = mapObj && mapObj.coords[tileIdx];
    const rect = this.canvas.getBoundingClientRect();
    if (!c || !rect || rect.width <= 0) {
      return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    }
    const { drawX, drawY, drawW, drawH } = this.lastViewport;
    return {
      x: rect.left + drawX + c.x * drawW,
      y: rect.top + drawY + c.y * drawH,
    };
  }

  spawnFloatingText(nx, ny, text, color = "#ffeb3b") {
    this.floatingTexts.push({
      nx, ny, text, color, life: 1.0, offsetY: 0,
    });
  }

  spawnParticles(nx, ny, emoji = "💰", count = 14) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = 1.6 + Math.random() * 3.6;
      this.state.particles.push({
        x: nx, y: ny,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.8,
        life: 1.0,
        emoji,
      });
    }
  }

  playFlightAnimation(playerId, fromIdx, toIdx, duration = 900) {
    const coords = MAPS[this.helpers.getMapKey()].coords;
    const c0 = coords[fromIdx] || coords[0];
    const c1 = coords[toIdx] || coords[0];
    return new Promise((resolve) => {
      this.flightAnim = {
        playerId,
        fromX: c0.x, fromY: c0.y,
        toX: c1.x, toY: c1.y,
        t0: performance.now(),
        dur: duration,
        onDone: resolve,
      };
    });
  }

  getInterpolatedPos(player) {
    if (this.flightAnim && this.flightAnim.playerId === player.id) {
      const p = Math.min(1, (performance.now() - this.flightAnim.t0) / this.flightAnim.dur);
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const x = this.flightAnim.fromX + (this.flightAnim.toX - this.flightAnim.fromX) * ease;
      const y = this.flightAnim.fromY + (this.flightAnim.toY - this.flightAnim.fromY) * ease;
      const arcLift = Math.sin(p * Math.PI) * 95;
      if (p >= 1) {
        const done = this.flightAnim.onDone;
        this.flightAnim = null;
        if (done) done();
      }
      return { x, y, flightLift: arcLift, isFlying: true };
    }

    const coords = MAPS[this.helpers.getMapKey()].coords;
    const n = coords.length;
    const safePos = Number.isFinite(player.visualPos) ? player.visualPos : 0;
    const floored = Math.floor(safePos);
    const idx0 = ((floored % n) + n) % n;
    const idx1 = (idx0 + 1) % n;
    const frac = Math.max(0, Math.min(1, safePos - floored));
    const c0 = coords[idx0] || coords[0];
    const c1 = coords[idx1] || coords[0];
    return {
      x: c0.x + (c1.x - c0.x) * frac,
      y: c0.y + (c1.y - c0.y) * frac,
      flightLift: 0,
      isFlying: false,
    };
  }

  getFollowZoom(w = this.canvas.clientWidth, h = this.canvas.clientHeight) {
    if (!w || !h) return 2.0;
    return w / h < 0.78 ? 2.02 : 1.32;
  }

  resetCameraToFollow(customZoom = null) {
    this.state.camera.manualMode = false;
    this.state.camera.overviewMode = false;
    this.state.camera.targetZoom = customZoom ?? this.getFollowZoom();
    if (this.helpers.onCameraChange) this.helpers.onCameraChange();
  }

  toggleCameraView() {
    if (this.state.isAnimating) return;
    if (this.state.camera.manualMode || this.state.camera.overviewMode) {
      this.resetCameraToFollow();
    } else {
      const w = this.canvas.clientWidth;
      const h = this.canvas.clientHeight;
      const { overviewZoom } = this.getMapMetrics(w, h);
      this.state.camera.manualMode = false;
      this.state.camera.overviewMode = true;
      this.state.camera.targetZoom = overviewZoom;
      if (this.helpers.onCameraChange) this.helpers.onCameraChange();
    }
  }

  getMapMetrics(w, h) {
    if (!w || !h) {
      return { baseW: 1, baseH: 1, minZoom: 1.0, overviewZoom: 1.0, maxZoom: 3.4 };
    }
    const bg = mapImages[this.helpers.getMapKey()];
    const hasBg = !!(bg && bg.complete && bg.naturalWidth > 0 && bg.naturalHeight > 0);
    // Always preserve exact 9:16 map geometry even while map WebP is still loading on slow mobile networks!
    const imgRatio = hasBg ? bg.naturalWidth / bg.naturalHeight : 1080 / 1920;
    const viewRatio = w / h;
    let coverW, coverH;
    if (viewRatio > imgRatio) {
      coverW = w;
      coverH = coverW / imgRatio;
    } else {
      coverH = h;
      coverW = coverH * imgRatio;
    }
    const baseW = coverW;
    const baseH = coverH;
    const fitDiamondW = (w * 0.93) / (2 * 0.372 * baseW);
    const fitDiamondH = (h * 0.64) / (2 * 0.170 * baseH);
    if (viewRatio < 0.85) {
      // Portrait phones/tablets: lock full-viewport edge-to-edge bleed so zoom-out never exposes seams!
      const overviewZoom = Math.max(1.0, Math.min(1.18, Math.min(fitDiamondW, fitDiamondH)));
      return { baseW, baseH, minZoom: 1.0, overviewZoom, maxZoom: 3.4 };
    }
    const overviewZoom = Math.max(0.52, Math.min(1.0, Math.min(fitDiamondW, fitDiamondH)));
    const minZoom = Math.max(0.50, overviewZoom);
    return { baseW, baseH, minZoom, overviewZoom, maxZoom: 3.4 };
  }

  applyManualZoomAndPan(newZoom, pivotX, pivotY, deltaX = 0, deltaY = 0) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    const { baseW, baseH, minZoom, maxZoom } = this.getMapMetrics(w, h);
    const oldZoom = this.state.camera.zoom;
    const clampedZoom = Math.max(minZoom, Math.min(maxZoom, newZoom));
    const oldDrawW = baseW * oldZoom;
    const oldDrawH = baseH * oldZoom;
    const newDrawW = baseW * clampedZoom;
    const newDrawH = baseH * clampedZoom;

    const relX = (pivotX - (w / 2 + this.state.camera.x)) / oldDrawW;
    const relY = (pivotY - (h / 2 + this.state.camera.y)) / oldDrawH;

    const nextX = pivotX + deltaX - w / 2 - relX * newDrawW;
    const nextY = pivotY + deltaY - h / 2 - relY * newDrawH;

    const maxPanX = Math.max(0, (newDrawW - w) / 2);
    const maxPanY = Math.max(0, (newDrawH - h) / 2);

    this.state.camera.manualMode = true;
    this.state.camera.overviewMode = false;
    this.state.camera.zoom = clampedZoom;
    this.state.camera.targetZoom = clampedZoom;
    this.state.camera.x = Math.max(-maxPanX, Math.min(maxPanX, nextX));
    this.state.camera.y = Math.max(-maxPanY, Math.min(maxPanY, nextY));
    if (this.helpers.onCameraChange) this.helpers.onCameraChange();
  }

  findHitTile(screenX, screenY) {
    const coords = MAPS[this.helpers.getMapKey()].coords;
    const { drawX, drawY, drawW, drawH, labelScale } = this.lastViewport;
    const nx = (screenX - drawX) / drawW;
    const ny = (screenY - drawY) / drawH;

    for (let i = 0; i < coords.length; i++) {
      if (coords[i].pts && pointInPoly(nx, ny, coords[i].pts)) return i;
    }

    const hitRadius = Math.max(20, 24 * labelScale);
    let bestIdx = -1;
    let bestDist = hitRadius;
    coords.forEach((c, i) => {
      const d = Math.hypot(screenX - (drawX + c.x * drawW), screenY - (drawY + c.y * drawH));
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    });
    return bestIdx;
  }

  _getTouchInfo(t1, t2, rect) {
    const x1 = t1.clientX - rect.left;
    const y1 = t1.clientY - rect.top;
    const x2 = t2.clientX - rect.left;
    const y2 = t2.clientY - rect.top;
    return { dist: Math.hypot(x2 - x1, y2 - y1), midX: (x1 + x2) / 2, midY: (y1 + y2) / 2 };
  }

  _bindEvents() {
    const c = this.canvas;
    const g = this.gesture;

    const onResize = () => {
      if (!this.state.active) return;
      this.resize();
    };

    const onOrientationChange = () => {
      if (!this.state.active) return;
      if (this._orientTimer) clearTimeout(this._orientTimer);
      this._orientTimer = setTimeout(() => {
        this._orientTimer = null;
        if (this.state.active) this.resize();
      }, 180);
    };

    const onTouchStart = (e) => {
      if (!this.state.active || this.state.isAnimating) return;
      const rect = c.getBoundingClientRect();
      if (e.touches.length === 1) {
        const tx = e.touches[0].clientX - rect.left;
        const ty = e.touches[0].clientY - rect.top;
        g.mode = "pan"; g.startX = tx; g.startY = ty; g.lastX = tx; g.lastY = ty; g.movedDist = 0;
      } else if (e.touches.length >= 2) {
        const info = this._getTouchInfo(e.touches[0], e.touches[1], rect);
        g.mode = "pinch"; g.pinchDist = Math.max(10, info.dist);
        g.pinchMidX = info.midX; g.pinchMidY = info.midY; g.movedDist = 999;
      }
    };

    const onTouchMove = (e) => {
      if (!this.state.active || this.state.isAnimating || !g.mode) return;
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      if (g.mode === "pan" && e.touches.length === 1) {
        const cx = e.touches[0].clientX - rect.left;
        const cy = e.touches[0].clientY - rect.top;
        const dx = cx - g.lastX;
        const dy = cy - g.lastY;
        g.movedDist += Math.hypot(dx, dy);
        if (g.movedDist > 6) this.applyManualZoomAndPan(this.state.camera.zoom, cx, cy, dx, dy);
        g.lastX = cx; g.lastY = cy;
      } else if (e.touches.length >= 2) {
        const info = this._getTouchInfo(e.touches[0], e.touches[1], rect);
        if (g.mode !== "pinch") {
          g.mode = "pinch"; g.pinchDist = Math.max(10, info.dist);
          g.pinchMidX = info.midX; g.pinchMidY = info.midY; g.movedDist = 999;
          return;
        }
        const scaleFactor = info.dist / Math.max(10, g.pinchDist);
        this.applyManualZoomAndPan(
          this.state.camera.zoom * scaleFactor,
          g.pinchMidX, g.pinchMidY,
          info.midX - g.pinchMidX, info.midY - g.pinchMidY
        );
        g.pinchDist = Math.max(10, info.dist);
        g.pinchMidX = info.midX; g.pinchMidY = info.midY;
      }
    };

    const onTouchEnd = (e) => {
      if (!this.state.active) { g.mode = null; return; }
      const rect = c.getBoundingClientRect();
      if (e.touches.length === 0) {
        if (g.mode === "pan" && g.movedDist < 12) {
          const hit = this.findHitTile(g.lastX, g.lastY);
          if (hit !== -1 && this.helpers.onTileTap) this.helpers.onTileTap(hit);
        }
        g.mode = null;
      } else if (e.touches.length === 1) {
        g.mode = "pan";
        g.lastX = e.touches[0].clientX - rect.left;
        g.lastY = e.touches[0].clientY - rect.top;
        g.movedDist = 999;
      }
    };

    const onWheel = (e) => {
      if (!this.state.active || this.state.isAnimating) return;
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.applyManualZoomAndPan(this.state.camera.zoom * factor, e.clientX - rect.left, e.clientY - rect.top, 0, 0);
    };

    const onMouseDown = (e) => {
      if (!this.state.active || this.state.isAnimating) return;
      const rect = c.getBoundingClientRect();
      g.mode = "mousepan";
      g.startX = g.lastX = e.clientX - rect.left;
      g.startY = g.lastY = e.clientY - rect.top;
      g.movedDist = 0;
    };

    const onMouseMove = (e) => {
      if (!this.state.active) return;
      const rect = c.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      if (g.mode === "mousepan" && !this.state.isAnimating) {
        const dx = cx - g.lastX;
        const dy = cy - g.lastY;
        g.movedDist += Math.hypot(dx, dy);
        if (g.movedDist > 4) this.applyManualZoomAndPan(this.state.camera.zoom, cx, cy, dx, dy);
        g.lastX = cx; g.lastY = cy;
      } else if (!this.state.isAnimating && cx >= 0 && cy >= 0 && cx <= rect.width && cy <= rect.height) {
        this.hoveredTile = this.findHitTile(cx, cy);
      } else {
        this.hoveredTile = -1;
      }
    };

    const onMouseUp = (e) => {
      if (!this.state.active) { g.mode = null; return; }
      if (g.mode === "mousepan") {
        if (g.movedDist < 10) {
          const rect = c.getBoundingClientRect();
          const hit = this.findHitTile(e.clientX - rect.left, e.clientY - rect.top);
          if (hit !== -1 && this.helpers.onTileTap) this.helpers.onTileTap(hit);
        }
        g.mode = null;
      }
    };

    this._boundHandlers = {
      onResize,
      onOrientationChange,
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onWheel,
      onMouseDown,
      onMouseMove,
      onMouseUp,
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onOrientationChange);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", onResize);
    }
    c.addEventListener("touchstart", onTouchStart, { passive: false });
    c.addEventListener("touchmove", onTouchMove, { passive: false });
    c.addEventListener("touchend", onTouchEnd);
    c.addEventListener("wheel", onWheel, { passive: false });
    c.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  // ============== Refined Die-Cut Capybara Figurine Heads on 2.5D Blind-Box Pedestal ==============
  _getDieCutHeadCanvas(ownerId) {
    const skinId = activeSkins[ownerId] || "classic";
    const sp = getSkinSprite(ownerId);
    if (!sp || !sp.complete || sp.naturalWidth <= 0) return null;

    const cacheKey = `${ownerId}_${skinId}`;
    if (this.headStickerCache[cacheKey]) return this.headStickerCache[cacheKey];

    const sw = sp.naturalWidth;
    const sh = sp.naturalHeight;

    // Measured per-skin chin line in 360px sprite space so dress/shoulders are cleanly removed
    let chinYRatio = 208 / 360;
    if (skinId === "bunny") chinYRatio = 236 / 360;
    else if (skinId === "classic" && ownerId === 0) chinYRatio = 218 / 360;
    const chinY = Math.round(sh * chinYRatio);

    // 1. Cut head smoothly along a rounded chin curve (preserves ears, sprout & twin pigtails!)
    const cutH = Math.min(sh, chinY + 14);
    const raw = document.createElement("canvas");
    raw.width = sw;
    raw.height = cutH;
    const rctx = raw.getContext("2d");
    rctx.drawImage(sp, 0, 0);

    // Smooth single-path curved chin mask (preserves entire head, ears, sprout & pigtails!)
    rctx.globalCompositeOperation = "destination-in";
    rctx.fillStyle = "#000";
    const arcTop = Math.max(0, chinY - 22);
    rctx.beginPath();
    rctx.moveTo(0, 0);
    rctx.lineTo(sw, 0);
    rctx.lineTo(sw, arcTop);
    rctx.quadraticCurveTo(sw * 0.5, chinY + 20, 0, arcTop);
    rctx.closePath();
    rctx.fill();

    // 2. Build solid silhouettes for crisp die-cut acrylic white rim + delicate outer contour
    const pad = 20;
    const outW = 240;
    const scaleDown = (outW - pad * 2) / sw;
    const outH = Math.ceil(cutH * scaleDown + pad * 2);

    const makeTintedSilhouette = (color) => {
      const c = document.createElement("canvas");
      c.width = outW;
      c.height = outH;
      const g = c.getContext("2d");
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      g.drawImage(raw, pad, pad, sw * scaleDown, cutH * scaleDown);
      g.globalCompositeOperation = "source-in";
      g.fillStyle = color;
      g.fillRect(0, 0, outW, outH);
      return c;
    };

    const whiteSil = makeTintedSilhouette("#fffef9");
    const rimTint = ownerId === 0 ? "rgba(184, 84, 16, 0.58)" : "rgba(180, 44, 102, 0.58)";
    const outerSil = makeTintedSilhouette(rimTint);

    const out = document.createElement("canvas");
    out.width = outW;
    out.height = outH;
    const octx = out.getContext("2d");
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = "high";

    // Delicate 1.5px colored outer contour (keeps white die-cut crisp even against light tiles)
    const steps = 16;
    const outerR = 7.6;
    for (let i = 0; i < steps; i++) {
      const a = (Math.PI * 2 * i) / steps;
      octx.drawImage(outerSil, Math.cos(a) * outerR, Math.sin(a) * outerR);
    }
    // Crisp white vinyl/acrylic sticker outline
    const whiteR = 5.8;
    for (let i = 0; i < steps; i++) {
      const a = (Math.PI * 2 * i) / steps;
      octx.drawImage(whiteSil, Math.cos(a) * whiteR, Math.sin(a) * whiteR);
    }
    // High-res original Capybara head artwork on top
    octx.drawImage(raw, pad, pad, sw * scaleDown, cutH * scaleDown);

    this.headStickerCache[cacheKey] = out;
    return out;
  }

  _drawMiniaturePedestal(ctx, rx, ry, depth, lvl, ownerId, isMono, isMortgaged, scale) {
    const isP1 = ownerId === 0;
    ctx.save();
    if (isMortgaged) ctx.globalAlpha = 0.65;

    // Ground ambient contact shadow
    ctx.beginPath();
    ctx.ellipse(0, depth + 1.2 * scale, rx * 1.15, ry * 1.18, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(38, 16, 6, 0.30)";
    ctx.fill();

    // Plinth cylindrical side wall
    const sideGrad = ctx.createLinearGradient(-rx, 0, rx, 0);
    if (isMortgaged) {
      sideGrad.addColorStop(0, "#9e9e9e");
      sideGrad.addColorStop(0.5, "#757575");
      sideGrad.addColorStop(1, "#616161");
    } else if (lvl === 3) {
      sideGrad.addColorStop(0, "#ffe082");
      sideGrad.addColorStop(0.45, "#ffb300");
      sideGrad.addColorStop(1, "#c77800");
    } else if (isP1) {
      sideGrad.addColorStop(0, "#ffb74d");
      sideGrad.addColorStop(0.5, "#f57c00");
      sideGrad.addColorStop(1, "#bf360c");
    } else {
      sideGrad.addColorStop(0, "#f48fb1");
      sideGrad.addColorStop(0.5, "#ec407a");
      sideGrad.addColorStop(1, "#ad1457");
    }

    ctx.beginPath();
    ctx.ellipse(0, depth, rx, ry, 0, 0, Math.PI);
    ctx.lineTo(-rx, 0);
    ctx.ellipse(0, 0, rx, ry, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fillStyle = sideGrad;
    ctx.fill();
    ctx.lineWidth = Math.max(0.85, 1.05 * scale);
    ctx.strokeStyle = isMono && !isMortgaged ? "#ffd54f" : "rgba(92, 47, 20, 0.78)";
    ctx.stroke();

    // Glossy ceramic top disk
    const topGrad = ctx.createRadialGradient(-rx * 0.25, -ry * 0.3, 1, 0, 0, rx * 1.1);
    if (isMortgaged) {
      topGrad.addColorStop(0, "#f5f5f5");
      topGrad.addColorStop(1, "#cfcfcf");
    } else if (lvl === 3) {
      topGrad.addColorStop(0, "#fffef4");
      topGrad.addColorStop(0.65, "#ffecb3");
      topGrad.addColorStop(1, "#ffca28");
    } else if (isP1) {
      topGrad.addColorStop(0, "#fffdf8");
      topGrad.addColorStop(0.7, "#ffe9c4");
      topGrad.addColorStop(1, "#ffcc80");
    } else {
      topGrad.addColorStop(0, "#fffafc");
      topGrad.addColorStop(0.7, "#fce4ec");
      topGrad.addColorStop(1, "#f8bbd0");
    }

    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = topGrad;
    ctx.fill();
    ctx.lineWidth = Math.max(0.85, 1.05 * scale);
    ctx.strokeStyle = lvl === 3 && !isMortgaged ? "#d48806" : "rgba(92, 47, 20, 0.65)";
    ctx.stroke();

    // Tiny crisp star pips nestled cleanly on front plinth rim
    const starText = "★".repeat(lvl);
    ctx.font = `900 ${Math.max(5.5, 6.2 * scale).toFixed(1)}px "PingFang SC",sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(1.2, 1.6 * scale);
    ctx.strokeStyle = "rgba(74, 37, 17, 0.85)";
    const starY = depth + ry * 0.42;
    ctx.strokeText(starText, 0, starY);
    ctx.fillStyle = "#fff59d";
    ctx.fillText(starText, 0, starY);

    ctx.restore();
  }

  _drawVectorCrown(ctx, cx, cy, size, scale) {
    const w = size * scale;
    const h = size * 0.64 * scale;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.shadowColor = "rgba(92, 47, 20, 0.38)";
    ctx.shadowBlur = 3 * scale;
    ctx.shadowOffsetY = 1.2 * scale;

    const grad = ctx.createLinearGradient(0, -h, 0, 0);
    grad.addColorStop(0, "#fff59d");
    grad.addColorStop(0.45, "#ffca28");
    grad.addColorStop(1, "#f57f17");

    ctx.beginPath();
    ctx.moveTo(-w * 0.46, 0);
    ctx.lineTo(-w * 0.56, -h * 0.82);
    ctx.lineTo(-w * 0.2, -h * 0.38);
    ctx.lineTo(0, -h);
    ctx.lineTo(w * 0.2, -h * 0.38);
    ctx.lineTo(w * 0.56, -h * 0.82);
    ctx.lineTo(w * 0.46, 0);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineWidth = Math.max(0.9, 1.15 * scale);
    ctx.strokeStyle = "#7a3e00";
    ctx.stroke();

    // Little pearl tips & center ruby gem
    [[-w * 0.56, -h * 0.86], [0, -h * 1.05], [w * 0.56, -h * 0.86]].forEach(([px, py]) => {
      ctx.beginPath();
      ctx.arc(px, py, 1.35 * scale, 0, Math.PI * 2);
      ctx.fillStyle = "#fffde7";
      ctx.fill();
      ctx.strokeStyle = "#7a3e00";
      ctx.lineWidth = Math.max(0.6, 0.8 * scale);
      ctx.stroke();
    });

    ctx.beginPath();
    ctx.arc(0, -h * 0.26, 1.6 * scale, 0, Math.PI * 2);
    ctx.fillStyle = "#e91e63";
    ctx.fill();
    ctx.restore();
  }

  _drawSparkle(ctx, x, y, r, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#fff59d";
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      const a2 = a + Math.PI / 4;
      ctx.lineTo(Math.cos(a2) * r * 0.28, Math.sin(a2) * r * 0.28);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawHeadSprite(ctx, sticker, x, y, targetW, rotDeg, isMortgaged, scale) {
    const aspect = sticker.height / sticker.width;
    const w = targetW * scale;
    const h = w * aspect;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((rotDeg * Math.PI) / 180);
    if (isMortgaged) ctx.globalAlpha = 0.62;
    // Anchor bottom-center of head cleanly right on the pedestal surface (zero expensive shadowBlur)
    ctx.drawImage(sticker, -w / 2, -h + 3.2 * scale, w, h);
    ctx.restore();
  }

  // Progressive 2.5D architectural landmark silhouettes behind the Capybara crest:
  // Lv.1 Cozy Cottage -> Lv.2 Twin-Story Villa -> Lv.3 Golden Crown Grand Hotel
  _drawMiniArchitecture(ctx, lvl, ownerId, isMortgaged, scale) {
    const isP1 = ownerId === 0;
    const wallLight = isMortgaged ? "#e0dcd5" : isP1 ? "#fff8e7" : "#fff4f8";
    const wallShade = isMortgaged ? "#bcb4aa" : isP1 ? "#f2d6a6" : "#f2c6d8";
    const roofTop   = isMortgaged ? "#9e9e9e" : lvl === 3 ? "#ffd54f" : isP1 ? "#ff8a3d" : "#ec407a";
    const roofDark  = isMortgaged ? "#6d6d6d" : lvl === 3 ? "#d48806" : isP1 ? "#c44200" : "#9c104c";
    const outline   = "rgba(74, 37, 17, 0.84)";
    const winColor  = isMortgaged ? "#b0bec5" : "#ffe57f";

    ctx.save();
    if (isMortgaged) ctx.globalAlpha = 0.72;
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(0.8, 1.05 * scale);
    ctx.strokeStyle = outline;

    if (lvl === 1) {
      // Lv.1 Cozy Cottage: pitched gable house behind pedestal
      const w = 22 * scale, h = 13 * scale, baseY = -2 * scale;
      // Front & side shaded wall
      ctx.fillStyle = wallLight;
      ctx.fillRect(-w * 0.5, baseY - h, w * 0.65, h);
      ctx.fillStyle = wallShade;
      ctx.fillRect(w * 0.15, baseY - h, w * 0.35, h);
      ctx.strokeRect(-w * 0.5, baseY - h, w, h);
      // Chimney
      ctx.fillStyle = roofDark;
      ctx.fillRect(w * 0.18, baseY - h - 7.5 * scale, 4.2 * scale, 6 * scale);
      ctx.strokeRect(w * 0.18, baseY - h - 7.5 * scale, 4.2 * scale, 6 * scale);
      // Pitched roof
      ctx.beginPath();
      ctx.moveTo(-w * 0.64, baseY - h + 0.5 * scale);
      ctx.lineTo(0, baseY - h - 9.5 * scale);
      ctx.lineTo(w * 0.64, baseY - h + 0.5 * scale);
      ctx.closePath();
      ctx.fillStyle = roofTop;
      ctx.fill();
      ctx.stroke();
      // Warm little window
      ctx.fillStyle = winColor;
      ctx.fillRect(-w * 0.34, baseY - h * 0.68, 4.5 * scale, 4.5 * scale);
      ctx.strokeRect(-w * 0.34, baseY - h * 0.68, 4.5 * scale, 4.5 * scale);
    } else if (lvl === 2) {
      // Lv.2 Twin-Story Villa: two-floor wide house + balcony + dual roof eaves
      const w = 31 * scale, h = 21 * scale, baseY = -2 * scale;
      ctx.fillStyle = wallLight;
      ctx.fillRect(-w * 0.5, baseY - h, w * 0.66, h);
      ctx.fillStyle = wallShade;
      ctx.fillRect(w * 0.16, baseY - h, w * 0.34, h);
      ctx.strokeRect(-w * 0.5, baseY - h, w, h);
      // Mid-floor balcony ledge
      ctx.fillStyle = roofDark;
      ctx.fillRect(-w * 0.54, baseY - h * 0.52, w * 1.08, 2.4 * scale);
      // Dual pitched roof
      ctx.beginPath();
      ctx.moveTo(-w * 0.6, baseY - h + 0.5 * scale);
      ctx.lineTo(-w * 0.18, baseY - h - 10 * scale);
      ctx.lineTo(w * 0.28, baseY - h - 10 * scale);
      ctx.lineTo(w * 0.6, baseY - h + 0.5 * scale);
      ctx.closePath();
      ctx.fillStyle = roofTop;
      ctx.fill();
      ctx.stroke();
      // Four glowing villa windows (2x2)
      ctx.fillStyle = winColor;
      [-0.36, -0.06, 0.22].forEach((rx) => {
        ctx.fillRect(w * rx, baseY - h * 0.85, 4.2 * scale, 4.4 * scale);
        ctx.strokeRect(w * rx, baseY - h * 0.85, 4.2 * scale, 4.4 * scale);
      });
    } else {
      // Lv.3 Golden Crown Grand Hotel: 3-tier towering hotel with side wings & golden dome
      const wingW = 36 * scale, wingH = 18 * scale;
      const coreW = 24 * scale, coreH = 31 * scale;
      const baseY = -2 * scale;
      // Side wings
      ctx.fillStyle = wallShade;
      ctx.fillRect(-wingW * 0.5, baseY - wingH, wingW, wingH);
      ctx.strokeRect(-wingW * 0.5, baseY - wingH, wingW, wingH);
      // Central grand tower
      const towerGrad = ctx.createLinearGradient(-coreW * 0.5, baseY - coreH, coreW * 0.5, baseY);
      towerGrad.addColorStop(0, isMortgaged ? "#e0e0e0" : "#fffdf2");
      towerGrad.addColorStop(0.55, wallLight);
      towerGrad.addColorStop(1, wallShade);
      ctx.fillStyle = towerGrad;
      ctx.fillRect(-coreW * 0.5, baseY - coreH, coreW, coreH);
      ctx.strokeRect(-coreW * 0.5, baseY - coreH, coreW, coreH);
      // Golden stepped roof + dome
      ctx.beginPath();
      ctx.moveTo(-coreW * 0.58, baseY - coreH);
      ctx.lineTo(-coreW * 0.36, baseY - coreH - 7 * scale);
      ctx.lineTo(coreW * 0.36, baseY - coreH - 7 * scale);
      ctx.lineTo(coreW * 0.58, baseY - coreH);
      ctx.closePath();
      ctx.fillStyle = roofTop;
      ctx.fill();
      ctx.stroke();
      // Multi-story golden hotel window grid
      ctx.fillStyle = winColor;
      for (let row = 0; row < 3; row++) {
        const wy = baseY - coreH + (4 + row * 7.2) * scale;
        [-7.6, -2.0, 3.6].forEach((wx) => {
          ctx.fillRect(wx * scale, wy, 3.8 * scale, 4.4 * scale);
        });
      }
      // Wing roofs
      ctx.fillStyle = roofDark;
      ctx.fillRect(-wingW * 0.54, baseY - wingH - 2.4 * scale, wingW * 0.18, 2.6 * scale);
      ctx.fillRect(wingW * 0.36, baseY - wingH - 2.4 * scale, wingW * 0.18, 2.6 * scale);
    }
    ctx.restore();
  }

  _draw25DBuilding(ctx, px, py, own, isMono, scale, tileIdx) {
    const ownerId = own.owner;
    const lvl = Math.max(1, Math.min(3, own.level || 1));
    const isMortgaged = !!own.mortgaged;
    const now = performance.now();

    let popScale = 1;
    let beamAlpha = 0;
    if (this.buildPops[tileIdx]) {
      const elapsed = (now - this.buildPops[tileIdx]) / 560;
      if (elapsed < 1) {
        if (elapsed < 0.72) {
          const p = elapsed / 0.72;
          popScale = 0.36 + 0.64 * (1 + Math.sin(p * Math.PI * 1.45) * (1 - p) * 0.48);
        }
        beamAlpha = Math.sin(elapsed * Math.PI) * 0.78;
      } else {
        delete this.buildPops[tileIdx];
      }
    }

    const sticker = this._getDieCutHeadCanvas(ownerId);

    ctx.save();
    ctx.translate(px, py - 2 * scale);

    // Golden rising construction beam on purchase / upgrade!
    if (beamAlpha > 0.02) {
      const bw = (18 + lvl * 5) * scale;
      const bh = (52 + lvl * 12) * scale;
      const bg = ctx.createLinearGradient(0, 4 * scale, 0, -bh);
      bg.addColorStop(0, `rgba(255, 224, 102, ${beamAlpha})`);
      bg.addColorStop(0.65, `rgba(255, 245, 190, ${beamAlpha * 0.45})`);
      bg.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = bg;
      ctx.fillRect(-bw * 0.5, -bh, bw, bh + 4 * scale);
    }

    ctx.scale(popScale, popScale);
    ctx.lineJoin = "round";

    // Delicate rising golden stardust motes for regional monopolies
    if (isMono && !isMortgaged) {
      for (let m = 0; m < 3; m++) {
        const phase = ((now / 1900) + tileIdx * 0.27 + m * 0.33) % 1;
        const mx = Math.sin(phase * Math.PI * 2 + m * 2.1 + tileIdx) * (9 + m * 2.5) * scale;
        const my = (-5 - phase * 24) * scale;
        const mAlpha = Math.sin(phase * Math.PI) * 0.85;
        this._drawSparkle(ctx, mx, my, (2.1 + (m % 2) * 0.8) * scale, mAlpha);
      }
    }

    // 0. Distinct Progressive 2.5D Architecture (Cottage -> Villa -> Grand Hotel)
    this._drawMiniArchitecture(ctx, lvl, ownerId, isMortgaged, scale);

    // 1. Sculpted 2.5D miniature blind-box pedestal
    const pedRx = (lvl === 1 ? 11.5 : lvl === 2 ? 15.5 : 17.5) * scale;
    const pedRy = (lvl === 1 ? 5.2 : lvl === 2 ? 6.4 : 7.0) * scale;
    const pedDepth = (lvl === 3 ? 4.8 : 3.8) * scale;
    this._drawMiniaturePedestal(ctx, pedRx, pedRy, pedDepth, lvl, ownerId, isMono, isMortgaged, scale);

    // 2. Choreographed Die-Cut Capybara Figurine Heads (1 -> 2 -> 3)
    const gentleBob = Math.sin(now / 380 + tileIdx * 0.8) * 0.75 * scale;

    if (sticker) {
      if (lvl === 1) {
        this._drawHeadSprite(ctx, sticker, 0, 1.2 * scale + gentleBob, 25.5, 0, isMortgaged, scale);
      } else if (lvl === 2) {
        this._drawHeadSprite(ctx, sticker, -7.2 * scale, 0.2 * scale + gentleBob * 0.7, 22.5, -10, isMortgaged, scale);
        this._drawHeadSprite(ctx, sticker, 7.2 * scale, 1.4 * scale - gentleBob * 0.6, 23.0, 9, isMortgaged, scale);
      } else {
        this._drawHeadSprite(ctx, sticker, -9.2 * scale, 0.6 * scale + gentleBob * 0.5, 21.5, -14, isMortgaged, scale);
        this._drawHeadSprite(ctx, sticker, 9.2 * scale, 0.6 * scale - gentleBob * 0.5, 21.5, 14, isMortgaged, scale);
        this._drawHeadSprite(ctx, sticker, 0, -9.2 * scale + gentleBob, 24.5, 0, isMortgaged, scale);

        // Vector golden crown perched above the Grand Hotel dome
        const crownY = -39.5 * scale + gentleBob * 1.15;
        this._drawVectorCrown(ctx, 0, crownY, 13.5, scale);

        if (!isMortgaged) {
          const sp1 = 0.45 + 0.55 * Math.abs(Math.sin(now / 360 + tileIdx));
          const sp2 = 0.45 + 0.55 * Math.abs(Math.cos(now / 420 + tileIdx));
          this._drawSparkle(ctx, -14.5 * scale, -32 * scale, 3.8 * scale, sp1);
          this._drawSparkle(ctx, 14.8 * scale, -28 * scale, 3.2 * scale, sp2);
        }
      }
    } else {
      ctx.font = `${Math.round(14 * scale)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(ownerId === 0 ? "🍊" : "🎀", 0, -8 * scale);
    }

    // Crisp Level Tag Pill (Lv1 / Lv2 / 🏨Lv3) for instant readability even zoomed out
    const lvlText = lvl === 3 ? "🏨Lv3" : lvl === 2 ? "🏡Lv2" : "🏠Lv1";
    const tFs = Math.max(5.4, 6.2 * scale);
    ctx.font = `900 ${tFs.toFixed(1)}px "PingFang SC","Microsoft YaHei",sans-serif`;
    const tagW = ctx.measureText(lvlText).width + 6.5 * scale;
    const tagH = Math.max(8, tFs * 1.48);
    const tagY = pedDepth + pedRy + 4.2 * scale;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-tagW / 2, tagY - tagH / 2, tagW, tagH, tagH / 2);
    else ctx.rect(-tagW / 2, tagY - tagH / 2, tagW, tagH);
    ctx.fillStyle = isMortgaged ? "#757575" : lvl === 3 ? "#c77800" : ownerId === 0 ? "#d84315" : "#ad1457";
    ctx.fill();
    ctx.lineWidth = Math.max(0.7, 0.9 * scale);
    ctx.strokeStyle = "#fff8dc";
    ctx.stroke();
    ctx.fillStyle = "#fffef6";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(lvlText, 0, tagY + 0.3 * scale);

    // Mortgage small badge pill on right edge of pedestal
    if (isMortgaged) {
      const mx = pedRx * 0.85;
      const my = -1 * scale;
      ctx.beginPath();
      ctx.arc(mx, my, 5.8 * scale, 0, Math.PI * 2);
      ctx.fillStyle = "#fff8e1";
      ctx.fill();
      ctx.lineWidth = Math.max(0.9, 1.1 * scale);
      ctx.strokeStyle = "#5c2f14";
      ctx.stroke();
      ctx.font = `${Math.round(7.4 * scale)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("🏦", mx, my + 0.3 * scale);
    }

    ctx.restore();
  }

  _drawBoardBase(ctx, mapObj, toScreenX, toScreenY, scale) {
    const coords = mapObj.coords;
    const mapKey = this.helpers.getMapKey();
    const rimDepth = 12.5 * scale;
    const now = performance.now();
    const atlas = tileAtlasImages[mapKey];
    const atlasReady = !!(atlas && atlas.complete && atlas.naturalWidth > 0);
    const atlasMeta = TILE_ATLAS_META[mapKey] || { cols: 6, cell: 224 };
    const citySlots = CITY_ATLAS_INDEX[mapKey] || {};

    // 1. Sculpted 3-Tier 3D Mahogany-Amber-Gold Board Rim & Fast Layered Drop Shadow (zero expensive 40x shadowBlur!)
    ctx.save();
    coords.forEach((c) => {
      tracePoly(ctx, c.pts, toScreenX, toScreenY, rimDepth + 9 * scale);
      ctx.fillStyle = "rgba(22, 10, 3, 0.16)";
      ctx.fill();
    });
    coords.forEach((c) => {
      tracePoly(ctx, c.pts, toScreenX, toScreenY, rimDepth + 4.5 * scale);
      ctx.fillStyle = "rgba(22, 10, 3, 0.28)";
      ctx.fill();
    });
    coords.forEach((c) => {
      tracePoly(ctx, c.pts, toScreenX, toScreenY, rimDepth);
      ctx.fillStyle = "#5a2710";
      ctx.fill();
    });
    coords.forEach((c) => {
      tracePoly(ctx, c.pts, toScreenX, toScreenY, rimDepth * 0.56);
      ctx.fillStyle = "#9c4b22";
      ctx.fill();
    });
    coords.forEach((c) => {
      tracePoly(ctx, c.pts, toScreenX, toScreenY, rimDepth * 0.22);
      ctx.fillStyle = "#e6b85a";
      ctx.fill();
    });
    ctx.restore();

    // 2. Individual Luxury Illustrated Landmark & Jewel Special Tiles
    mapObj.tiles.forEach((tile, i) => {
      const c = coords[i];
      if (!c || !c.pts) return;
      const own = this.state.ownership[i];
      const isMono = own && !own.mortgaged ? this.helpers.hasMonopoly(own.owner, i) : false;
      const isHover = i === this.hoveredTile;
      const isRoadblockTarget = this.state.placingRoadblock;

      const xs = c.pts.map((p) => toScreenX(p.x));
      const ys = c.pts.map((p) => toScreenY(p.y));
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);

      ctx.save();
      tracePoly(ctx, c.pts, toScreenX, toScreenY, 0);

      // Luminous Porcelain / Jewel Special Base Gradient
      const bgGrad = ctx.createLinearGradient(minX, minY, maxX, maxY);
      if (tile.type === "city") {
        if (own && own.mortgaged) {
          bgGrad.addColorStop(0, "#f2eee8");
          bgGrad.addColorStop(1, "#dad2c6");
        } else if (own) {
          if (own.owner === 0) {
            bgGrad.addColorStop(0, "#fffdf2");
            bgGrad.addColorStop(1, "#f7d484");
          } else {
            bgGrad.addColorStop(0, "#fff9fb");
            bgGrad.addColorStop(1, "#f7bdd4");
          }
        } else if (isHover) {
          bgGrad.addColorStop(0, "#ffffff");
          bgGrad.addColorStop(1, "#fff1cc");
        } else {
          bgGrad.addColorStop(0, "#fffef9");
          bgGrad.addColorStop(1, "#edd7b4");
        }
      } else if (tile.type === "start") {
        bgGrad.addColorStop(0, "#fff5c8"); bgGrad.addColorStop(0.55, "#ffd45e"); bgGrad.addColorStop(1, "#ee9a1e");
      } else if (tile.type === "chance") {
        bgGrad.addColorStop(0, "#fff2f6"); bgGrad.addColorStop(0.55, "#ffd4e4"); bgGrad.addColorStop(1, "#f5a5c4");
      } else if (tile.type === "fate") {
        bgGrad.addColorStop(0, "#f8f0ff"); bgGrad.addColorStop(0.55, "#e0c4ff"); bgGrad.addColorStop(1, "#c499f2");
      } else if (tile.type === "shop") {
        bgGrad.addColorStop(0, "#fff4e3"); bgGrad.addColorStop(0.55, "#ffd6a0"); bgGrad.addColorStop(1, "#f0ab60");
      } else if (tile.type === "park") {
        bgGrad.addColorStop(0, "#effff6"); bgGrad.addColorStop(0.55, "#c5f0d9"); bgGrad.addColorStop(1, "#8bd9b2");
      } else if (tile.type === "flight") {
        bgGrad.addColorStop(0, "#eef9ff"); bgGrad.addColorStop(0.55, "#c2e6ff"); bgGrad.addColorStop(1, "#8bc7f5");
      } else {
        bgGrad.addColorStop(0, "#f2f5f8"); bgGrad.addColorStop(1, "#cfd9e3");
      }
      ctx.fillStyle = bgGrad;
      ctx.fill();

      // Clip interior for landmark painting, special sunbursts & glossy jewel region band
      ctx.save();
      ctx.clip();

      // 2A. City bespoke 3D miniature landmark artwork (upright on all 4 diamond sides!)
      if (tile.type === "city" && atlasReady && citySlots[i] && c.bodyPts) {
        const slot = citySlots[i];
        const cell = atlasMeta.cell;
        const { tl, tr, bl, br } = getUprightBodyCorners(c.bodyPts, c.tilt, mapObj.edgeAngle, toScreenX, toScreenY);
        const artBl = { x: tl.x + (bl.x - tl.x) * 0.80, y: tl.y + (bl.y - tl.y) * 0.80 };
        ctx.save();
        if (own && own.mortgaged) ctx.globalAlpha = 0.42;
        drawAtlasCellOnParallelogram(ctx, atlas, slot.col * cell, slot.row * cell, cell, cell, tl, tr, artBl);
        ctx.restore();

        // Smooth warm parchment nameplate veil over lower ~55% so Chinese + Vietnamese + Price pill stay ultra-legible!
        const midTop = { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 };
        const midBot = { x: (bl.x + br.x) / 2, y: (bl.y + br.y) / 2 };
        const veil = ctx.createLinearGradient(
          midTop.x + (midBot.x - midTop.x) * 0.34, midTop.y + (midBot.y - midTop.y) * 0.34,
          midTop.x + (midBot.x - midTop.x) * 0.82, midTop.y + (midBot.y - midTop.y) * 0.82
        );
        if (own && own.mortgaged) {
          veil.addColorStop(0, "rgba(236, 231, 223, 0.12)");
          veil.addColorStop(0.50, "rgba(236, 231, 223, 0.88)");
          veil.addColorStop(1, "rgba(222, 214, 202, 0.98)");
        } else if (own) {
          if (own.owner === 0) {
            veil.addColorStop(0, "rgba(255, 245, 212, 0)");
            veil.addColorStop(0.52, "rgba(255, 241, 198, 0.86)");
            veil.addColorStop(1, "rgba(252, 224, 152, 0.98)");
          } else {
            veil.addColorStop(0, "rgba(255, 236, 244, 0)");
            veil.addColorStop(0.52, "rgba(255, 228, 238, 0.86)");
            veil.addColorStop(1, "rgba(249, 198, 218, 0.98)");
          }
        } else {
          veil.addColorStop(0, "rgba(255, 251, 240, 0)");
          veil.addColorStop(0.50, "rgba(254, 247, 230, 0.86)");
          veil.addColorStop(1, "rgba(245, 230, 202, 0.98)");
        }
        ctx.fillStyle = veil;
        ctx.fillRect(minX - 2, minY - 2, maxX - minX + 4, maxY - minY + 4);
      }

      // 2B. Special tile festive sunburst rays + subtle inner gilded frame
      if (tile.type !== "city") {
        const cxP = toScreenX(c.x), cyP = toScreenY(c.y);
        ctx.save();
        ctx.translate(cxP, cyP);
        const rays = c.isCorner ? 12 : 8;
        ctx.fillStyle = tile.type === "start" ? "rgba(255, 252, 228, 0.36)" : "rgba(255, 255, 255, 0.32)";
        for (let r = 0; r < rays; r++) {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          const a1 = (r * Math.PI * 2) / rays;
          ctx.arc(0, 0, Math.max(maxX - minX, maxY - minY) * 0.85, a1, a1 + Math.PI / (rays * 1.42));
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        const cxT = (c.pts[0].x + c.pts[2].x) / 2;
        const cyT = (c.pts[0].y + c.pts[2].y) / 2;
        const insetPts = c.pts.map((p) => ({ x: cxT + (p.x - cxT) * 0.85, y: cyT + (p.y - cyT) * 0.85 }));
        tracePoly(ctx, insetPts, toScreenX, toScreenY, 0);
        ctx.lineWidth = Math.max(0.8, 1.05 * scale);
        ctx.strokeStyle = tile.type === "start" ? "rgba(255, 250, 218, 0.9)" : "rgba(186, 136, 76, 0.4)";
        ctx.stroke();
      }

      // 2C. Roadblock placement highlight pulse
      if (isRoadblockTarget && i !== 0) {
        const pulse = 0.16 + Math.sin(now / 180 + i * 0.4) * 0.1;
        ctx.fillStyle = `rgba(255, 111, 0, ${pulse})`;
        ctx.fillRect(minX, minY, maxX - minX, maxY - minY);
      }

      // 2D. Glossy Jeweled Region Header Band (upgrades to gilded diagonal silk brocade + traveling sheen on monopoly!)
      if (tile.type === "city" && tile.region && c.strip) {
        const reg = REGIONS[mapKey][tile.region];
        if (reg) {
          const sxs = c.strip.map((p) => toScreenX(p.x));
          const sys = c.strip.map((p) => toScreenY(p.y));
          const sMinX = Math.min(...sxs), sMaxX = Math.max(...sxs);
          const sMinY = Math.min(...sys), sMaxY = Math.max(...sys);

          ctx.save();
          tracePoly(ctx, c.strip, toScreenX, toScreenY, 0);
          if (own && own.mortgaged) {
            ctx.fillStyle = "#a1887f";
          } else {
            const sg = ctx.createLinearGradient(sMinX, sMinY, sMaxX, sMaxY);
            sg.addColorStop(0, shadeHex(reg.color, 0.22));
            sg.addColorStop(0.48, reg.color);
            sg.addColorStop(1, shadeHex(reg.color, -0.20));
            ctx.fillStyle = sg;
          }
          ctx.fill();
          ctx.clip();

          // Glossy enamel highlight reflection across strip
          const gl = ctx.createLinearGradient(sMinX, sMinY, sMinX, sMaxY);
          gl.addColorStop(0, "rgba(255, 255, 255, 0.50)");
          gl.addColorStop(0.5, "rgba(255, 255, 255, 0.08)");
          gl.addColorStop(1, "rgba(0, 0, 0, 0.12)");
          ctx.fillStyle = gl;
          ctx.fillRect(sMinX, sMinY, sMaxX - sMinX, sMaxY - sMinY);

          if (isMono) {
            // Delicate diagonal champagne-gold brocade lines
            ctx.strokeStyle = "rgba(255, 245, 195, 0.42)";
            ctx.lineWidth = Math.max(0.7, 1.0 * scale);
            const step = Math.max(4.5, 5.8 * scale);
            for (let d = sMinX - (sMaxY - sMinY); d < sMaxX + (sMaxY - sMinY); d += step) {
              ctx.beginPath();
              ctx.moveTo(d, sMinY);
              ctx.lineTo(d + (sMaxY - sMinY), sMaxY);
              ctx.stroke();
            }

            // Smooth slow golden sheen sweep across the district strip
            const sweepPhase = ((now / 2800) - i * 0.06) % 1;
            const normPhase = sweepPhase < 0 ? sweepPhase + 1 : sweepPhase;
            if (normPhase < 0.45) {
              const tSweep = normPhase / 0.45;
              const sx = sMinX - 20 * scale + tSweep * (sMaxX - sMinX + 40 * scale);
              const sheen = ctx.createLinearGradient(sx - 12 * scale, sMinY, sx + 12 * scale, sMaxY);
              sheen.addColorStop(0, "rgba(255, 250, 210, 0)");
              sheen.addColorStop(0.5, "rgba(255, 252, 224, 0.62)");
              sheen.addColorStop(1, "rgba(255, 250, 210, 0)");
              ctx.fillStyle = sheen;
              ctx.fillRect(sMinX, sMinY, sMaxX - sMinX, sMaxY - sMinY);
            }
          }
          ctx.restore();

          // Champagne-gold piping separating header strip from painted artwork
          tracePoly(ctx, c.strip, toScreenX, toScreenY, 0);
          ctx.lineWidth = Math.max(0.85, (isMono ? 1.55 : 1.15) * scale);
          ctx.strokeStyle = isMono ? "#f5c443" : "rgba(255, 236, 185, 0.9)";
          ctx.stroke();
        }
      }
      ctx.restore();

      // 2E. Outer Carved Tile Contour
      tracePoly(ctx, c.pts, toScreenX, toScreenY, 0);
      ctx.lineWidth = Math.max(1.2, (isHover ? 2.6 : isMono ? 2.35 : 1.8) * scale);
      ctx.strokeStyle = isHover
        ? "#ff6f00"
        : isMono
        ? "#d49b27"
        : own
        ? own.mortgaged
          ? "#8d6e63"
          : this.state.players[own.owner].color
        : "#7a4420";
      ctx.stroke();

      if (isMono) {
        ctx.lineWidth = Math.max(0.7, 0.95 * scale);
        ctx.strokeStyle = "rgba(255, 250, 220, 0.82)";
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  // ============== Exquisite Regional Monopoly Territory Ribbons & District Crest Plaques ==============
  _drawTerritoryCrest(ctx, cx, cy, reg, ownerId, langMode, scale, now) {
    const label = langMode === "vi" ? reg.vi : reg.zh;
    const text = `${label} ×1.5`;
    const bob = Math.sin(now / 520 + cx * 0.02) * 1.15 * scale;
    const py = cy + bob;

    ctx.save();
    const fontSize = Math.max(7.2, 8.8 * scale);
    ctx.font = `900 ${fontSize.toFixed(1)}px "PingFang SC","Microsoft YaHei",sans-serif`;
    const tw = ctx.measureText(text).width;
    const padX = 9.5 * scale;
    const iconW = 10.5 * scale;
    const pillW = tw + padX * 2 + iconW;
    const pillH = Math.max(14, 17.5 * scale);
    const rx = cx - pillW / 2;
    const ry = py - pillH / 2;

    // Soft elevated drop shadow
    ctx.shadowColor = "rgba(42, 18, 6, 0.42)";
    ctx.shadowBlur = 6 * scale;
    ctx.shadowOffsetY = 2.4 * scale;

    // Collector's luxury enamel pill background (deep espresso-gold or warm owner parchment)
    const bgGrad = ctx.createLinearGradient(rx, ry, rx, ry + pillH);
    if (ownerId === 0) {
      bgGrad.addColorStop(0, "#fff8e1");
      bgGrad.addColorStop(1, "#ffdf99");
    } else {
      bgGrad.addColorStop(0, "#fff5f8");
      bgGrad.addColorStop(1, "#ffd3e3");
    }

    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(rx, ry, pillW, pillH, pillH / 2);
    else ctx.rect(rx, ry, pillW, pillH);
    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.shadowColor = "transparent";

    // Double brass-gold rim
    ctx.lineWidth = Math.max(1.3, 1.8 * scale);
    ctx.strokeStyle = "#b87a14";
    ctx.stroke();

    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(rx + 1.2 * scale, ry + 1.2 * scale, pillW - 2.4 * scale, pillH - 2.4 * scale, (pillH - 2.4 * scale) / 2);
    else ctx.rect(rx + 1.2 * scale, ry + 1.2 * scale, pillW - 2.4 * scale, pillH - 2.4 * scale);
    ctx.lineWidth = Math.max(0.6, 0.8 * scale);
    ctx.strokeStyle = "rgba(255, 248, 210, 0.9)";
    ctx.stroke();

    // Small region-color enamel gem badge on the left
    const gemX = rx + padX * 0.85 + 3.2 * scale;
    ctx.beginPath();
    ctx.arc(gemX, py, 3.6 * scale, 0, Math.PI * 2);
    ctx.fillStyle = reg.color;
    ctx.fill();
    ctx.lineWidth = Math.max(0.8, 1.0 * scale);
    ctx.strokeStyle = "#ffd54f";
    ctx.stroke();

    // Crisp dark espresso gilded text
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = ownerId === 0 ? "#7a3600" : "#880e4f";
    ctx.fillText(text, gemX + 6.2 * scale, py + 0.4 * scale);

    // Mini vector crown perched subtly on top-left corner of the crest plaque
    this._drawVectorCrown(ctx, rx + 7 * scale, ry + 1.5 * scale, 8.2, scale);

    ctx.restore();
  }

  _drawMonopolyTerritories(ctx, mapObj, toScreenX, toScreenY, scale, langMode) {
    const mapKey = this.helpers.getMapKey();
    const regionDefs = REGIONS[mapKey] || {};
    const coords = mapObj.coords;
    const now = performance.now();
    const boardCx = toScreenX(0.50);
    const boardCy = toScreenY(0.495);

    const crestsToDraw = [];

    Object.entries(regionDefs).forEach(([regionKey, reg]) => {
      const tileIndices = [];
      mapObj.tiles.forEach((tl, idx) => {
        if (tl.type === "city" && tl.region === regionKey) tileIndices.push(idx);
      });
      if (tileIndices.length < 2) return;

      const firstOwn = this.state.ownership[tileIndices[0]];
      if (!firstOwn || firstOwn.mortgaged) return;
      const ownerId = firstOwn.owner;
      const allOwned = tileIndices.every((idx) => {
        const o = this.state.ownership[idx];
        return o && o.owner === ownerId && !o.mortgaged;
      });
      if (!allOwned) return;

      // Compute graceful inner-rim anchor points nudged cleanly inward toward board interior
      const anchors = tileIndices.map((idx) => {
        const c = coords[idx];
        const bx = toScreenX(c.buildX ?? c.x);
        const by = toScreenY(c.buildY ?? c.y);
        const dx = boardCx - bx;
        const dy = boardCy - by;
        const dist = Math.hypot(dx, dy) || 1;
        const push = 11.5 * scale;
        return {
          x: bx + (dx / dist) * push,
          y: by + (dy / dist) * push,
        };
      });

      // 1. Draw flowing golden silk ribbon linking all cities in this district
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      const traceRibbon = () => {
        ctx.beginPath();
        ctx.moveTo(anchors[0].x, anchors[0].y);
        for (let i = 1; i < anchors.length; i++) {
          const prev = anchors[i - 1];
          const curr = anchors[i];
          const midX = (prev.x + curr.x) / 2;
          const midY = (prev.y + curr.y) / 2;
          // Gentle curve bowing slightly inward toward board center
          const pull = 0.08;
          const ctrlX = midX + (boardCx - midX) * pull;
          const ctrlY = midY + (boardCy - midY) * pull;
          ctx.quadraticCurveTo(ctrlX, ctrlY, curr.x, curr.y);
        }
      };

      // Soft ambient golden glow beneath cord
      traceRibbon();
      ctx.strokeStyle = "rgba(255, 213, 79, 0.36)";
      ctx.lineWidth = 5.5 * scale;
      ctx.stroke();

      // Solid metallic champagne-gold silk base cord
      traceRibbon();
      ctx.strokeStyle = "#d99b18";
      ctx.lineWidth = 2.0 * scale;
      ctx.stroke();

      // Slowly flowing luminous pearl-gold dash shimmer along the cord
      traceRibbon();
      ctx.setLineDash([5.5 * scale, 8.5 * scale]);
      ctx.lineDashOffset = -(now / 38) * scale;
      ctx.strokeStyle = "rgba(255, 252, 220, 0.92)";
      ctx.lineWidth = 1.2 * scale;
      ctx.stroke();
      ctx.setLineDash([]);

      // Tiny enamel jewel pins anchoring each city along the golden silk cord
      anchors.forEach((pt) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3.4 * scale, 0, Math.PI * 2);
        ctx.fillStyle = reg.color;
        ctx.fill();
        ctx.lineWidth = Math.max(1.0, 1.3 * scale);
        ctx.strokeStyle = "#ffe082";
        ctx.stroke();
      });
      ctx.restore();

      // 2. Queue District Crest Plaque slightly further inward from the midpoint so it never hides heads!
      const midIdx = Math.floor(anchors.length / 2);
      const midPt = anchors.length % 2 === 1
        ? anchors[midIdx]
        : {
            x: (anchors[midIdx - 1].x + anchors[midIdx].x) / 2,
            y: (anchors[midIdx - 1].y + anchors[midIdx].y) / 2,
          };
      const dxC = boardCx - midPt.x;
      const dyC = boardCy - midPt.y;
      const distC = Math.hypot(dxC, dyC) || 1;
      const plaquePush = 16.5 * scale;
      crestsToDraw.push({
        cx: midPt.x + (dxC / distC) * plaquePush,
        cy: midPt.y + (dyC / distC) * plaquePush,
        reg,
        ownerId,
      });
    });

    return crestsToDraw;
  }

  _drawTileLabel(ctx, px, py, tile, tileIdx, langMode, tilt, edgeAngle, own, scale, isCorner, tileWidthPx, tileDepthPx) {
    const angle = tilt * edgeAngle;
    const safeW = Math.max(14, (tileWidthPx || 36 * scale) * (isCorner ? 0.66 : 0.85));
    const safeH = Math.max(17, (tileDepthPx || 44 * scale) * (isCorner ? 0.64 : 0.78));
    const sizeBoost = isCorner ? 1.06 : 0.94;
    const baseZhSize = Math.min(Math.max(5.5, (tile.type === "city" ? 10.6 : 11.4) * scale * sizeBoost), safeW * (isCorner ? 0.26 : 0.34), safeH * 0.28);
    const baseViSize = Math.min(Math.max(4.4, (tile.type === "city" ? 6.9 : 7.6) * scale * sizeBoost), safeW * (isCorner ? 0.18 : 0.23), safeH * 0.20);

    const zhFamily = '"PingFang SC","Microsoft YaHei",sans-serif';
    const viFamily = '"Be Vietnam Pro",system-ui,sans-serif';

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";

    const fitFont = (text, startSize, minSize, weight, family) => {
      let fs = startSize;
      ctx.font = `${weight} ${fs.toFixed(1)}px ${family}`;
      const measured = ctx.measureText(text).width;
      if (measured > safeW && measured > 0) fs = Math.max(minSize, fs * (safeW / measured));
      return { fs, font: `${weight} ${fs.toFixed(1)}px ${family}` };
    };

    const drawOutlinedText = (text, y, font, fs, fillColor) => {
      ctx.font = font;
      ctx.lineWidth = Math.max(1.5, Math.min(2.8, fs * 0.28));
      ctx.strokeStyle = own
        ? own.owner === 0 ? "rgba(255, 246, 216, 0.98)" : "rgba(255, 234, 243, 0.98)"
        : "rgba(255, 253, 245, 0.98)";
      ctx.strokeText(text, 0, y, safeW);
      ctx.fillStyle = fillColor;
      ctx.fillText(text, 0, y, safeW);
    };

    // Tuck city labels slightly lower so the painted 3D landmark shines cleanly in the upper window!
    let textOffsetY = tile.type === "city" ? safeH * 0.08 : 0;
    if (tile.type !== "city") {
      const iconSize = Math.min(Math.max(8, (isCorner ? 16.5 : 12.2) * scale), safeW * (isCorner ? 0.36 : 0.42), safeH * 0.34);
      const iconY = -(isCorner ? Math.min(13 * scale, safeH * 0.25) : Math.min(9.5 * scale, safeH * 0.25));
      const haloR = Math.max(5.5, (isCorner ? 13.0 : 9.6) * scale);
      ctx.beginPath();
      ctx.arc(0, iconY, Math.min(haloR, safeW * 0.34, safeH * 0.24), 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 252, 240, 0.88)";
      ctx.fill();
      ctx.lineWidth = Math.max(0.9, 1.25 * scale);
      ctx.strokeStyle = tile.type === "start" ? "#d97706" : "rgba(180, 120, 60, 0.58)";
      ctx.stroke();

      ctx.font = `${iconSize.toFixed(1)}px sans-serif`;
      ctx.fillText(tile.icon, 0, iconY + 0.4 * scale);
      textOffsetY = isCorner ? Math.min(8.5 * scale, safeH * 0.19) : Math.min(6.8 * scale, safeH * 0.19);
    }

    const mainColor = own
      ? own.mortgaged ? "#6d4c41" : (own.owner === 0 ? "#9c3900" : "#9c104c")
      : "#3e1c08";
    const subColor = own
      ? own.mortgaged ? "#8d6e63" : (own.owner === 0 ? "#7a2f00" : "#780b3b")
      : "#6b3c1e";
    const viText = tile.shortVi || tile.vi;

    if (langMode === "zh") {
      const zhFit = fitFont(tile.zh, baseZhSize * 1.08, 5.0, 900, zhFamily);
      drawOutlinedText(tile.zh, textOffsetY, zhFit.font, zhFit.fs, mainColor);
    } else if (langMode === "vi") {
      const viFit = fitFont(viText, baseViSize * 1.15, 4.6, 800, viFamily);
      drawOutlinedText(viText, textOffsetY, viFit.font, viFit.fs, mainColor);
    } else {
      const zhFit = fitFont(tile.zh, baseZhSize, 4.8, 900, zhFamily);
      const viFit = fitFont(viText, baseViSize, 4.2, 800, viFamily);
      const gap = Math.max(zhFit.fs * 0.46, viFit.fs * 0.56);
      drawOutlinedText(tile.zh, textOffsetY - gap * 0.54, zhFit.font, zhFit.fs, mainColor);
      drawOutlinedText(viText, textOffsetY + gap * 0.72, viFit.font, viFit.fs, subColor);
    }

    // Glossy sculpted Capsule Price / Rent Pill directly on city tiles!
    if (tile.type === "city") {
      const priceLabel = own
        ? own.mortgaged
          ? (langMode === "vi" ? "Cầm" : "押")
          : `${langMode === "vi" ? "T." : "租"}${formatCompactPrice(this.helpers.getTileRent(tileIdx, own))}`
        : `$${formatCompactPrice(this.helpers.getBuyPrice(tile))}`;
      const pFs = Math.max(4.4, Math.min(7.0 * scale, safeW * 0.23, safeH * 0.18));
      const pyBadge = safeH * 0.38;
      ctx.font = `900 ${pFs.toFixed(1)}px ${zhFamily}`;
      const pw = Math.min(safeW * 0.96, ctx.measureText(priceLabel).width + 8.5 * scale);
      const ph = Math.max(7.2, pFs * 1.46);
      const pillG = ctx.createLinearGradient(0, pyBadge - ph / 2, 0, pyBadge + ph / 2);
      if (own && own.mortgaged) {
        pillG.addColorStop(0, "#8d6e63"); pillG.addColorStop(1, "#5d4037");
      } else if (own) {
        if (own.owner === 0) { pillG.addColorStop(0, "#ff9800"); pillG.addColorStop(1, "#d84315"); }
        else { pillG.addColorStop(0, "#f06292"); pillG.addColorStop(1, "#c2185b"); }
      } else {
        pillG.addColorStop(0, "#43a047"); pillG.addColorStop(1, "#1b5e20");
      }
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-pw / 2, pyBadge - ph / 2, pw, ph, ph / 2);
      else ctx.rect(-pw / 2, pyBadge - ph / 2, pw, ph);
      ctx.fillStyle = pillG;
      ctx.fill();
      ctx.lineWidth = Math.max(0.65, 0.85 * scale);
      ctx.strokeStyle = "rgba(255, 248, 220, 0.9)";
      ctx.stroke();
      ctx.fillStyle = "#fffef8";
      ctx.fillText(priceLabel, 0, pyBadge + 0.3 * scale, pw - 3 * scale);
    }

    ctx.restore();
  }

  _drawAmbientWeather(ctx, w, h) {
    const wObj = this.helpers.getWeather();
    const type = wObj.particleType;
    const now = performance.now() / 1000;

    ctx.save();
    if (type === "sun") {
      const grad = ctx.createRadialGradient(w * 0.85, h * 0.12, 10, w * 0.85, h * 0.12, w * 0.65);
      grad.addColorStop(0, "rgba(255, 236, 153, 0.22)");
      grad.addColorStop(1, "rgba(255, 236, 153, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (type === "rain") {
      ctx.fillStyle = "rgba(30, 58, 95, 0.10)";
      ctx.fillRect(0, 0, w, h);
    }

    this.state.ambientParticles.forEach((ap) => {
      ap.y += type === "rain" ? ap.speedY * 4.5 : ap.speedY;
      ap.x += type === "rain" ? -0.0012 : Math.sin(now + ap.phase) * 0.0005 + ap.speedX;
      if (ap.y > 1.05) { ap.y = -0.05; ap.x = Math.random(); }
      if (ap.x < -0.05) ap.x = 1.05;
      if (ap.x > 1.05) ap.x = -0.05;

      const sx = ap.x * w;
      const sy = ap.y * h;
      if (type === "rain") {
        ctx.strokeStyle = "rgba(180, 225, 255, 0.45)";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - 4, sy + 14);
        ctx.stroke();
      } else if (type === "petal") {
        ctx.fillStyle = "rgba(255, 168, 198, 0.72)";
        ctx.beginPath();
        ctx.ellipse(sx, sy, ap.size * 0.7, ap.size * 0.42, now + ap.phase, 0, Math.PI * 2);
        ctx.fill();
      } else if (type === "leaf") {
        ctx.fillStyle = "rgba(235, 128, 35, 0.68)";
        ctx.beginPath();
        ctx.ellipse(sx, sy, ap.size * 0.85, ap.size * 0.42, now * 1.2 + ap.phase, 0, Math.PI * 2);
        ctx.fill();
      } else if (type === "confetti") {
        ctx.fillStyle = ap.phase > 3.1 ? "rgba(255, 202, 40, 0.75)" : "rgba(239, 83, 80, 0.72)";
        ctx.fillRect(sx, sy, ap.size * 0.8, ap.size * 0.55);
      }
    });
    ctx.restore();
  }

  render() {
    const ctx = this.ctx;
    const dims = this._syncCanvasSize();
    if (!dims) return;
    const { w, h } = dims;
    ctx.clearRect(0, 0, w, h);

    const mapKey = this.helpers.getMapKey();
    ensureMapAssetsLoaded(mapKey);
    const bg = mapImages[mapKey];
    const hasBg = !!(bg && bg.complete && bg.naturalWidth > 0 && bg.naturalHeight > 0);
    const mapObj = MAPS[mapKey];
    const coords = mapObj.coords;
    const activePlayer = this.state.players[this.state.turn] || this.state.players[0];
    const activePos = this.getInterpolatedPos(activePlayer);

    const { baseW, baseH, minZoom, overviewZoom, maxZoom } = this.getMapMetrics(w, h);
    const focusOffsetY = h * 0.025;

    let drawW, drawH;
    if (!this.state.camera.initialized) {
      const initZoom = Math.max(minZoom, Math.min(maxZoom, this.getFollowZoom(w, h)));
      this.state.camera.zoom = initZoom;
      this.state.camera.targetZoom = initZoom;
      this.state.camera.manualMode = false;
      this.state.camera.overviewMode = false;
      drawW = baseW * initZoom;
      drawH = baseH * initZoom;
      const initMaxPanX = Math.max(0, (drawW - w) / 2);
      const initMaxPanY = Math.max(0, (drawH - h) / 2);
      this.state.camera.x = Math.max(-initMaxPanX, Math.min(initMaxPanX, (0.5 - activePos.x) * drawW));
      this.state.camera.y = Math.max(-initMaxPanY, Math.min(initMaxPanY, (0.5 - activePos.y) * drawH + focusOffsetY));
      this.state.camera.initialized = true;
      if (this.helpers.onCameraChange) this.helpers.onCameraChange();
    } else if (!this.state.camera.manualMode) {
      if (this.state.camera.overviewMode) this.state.camera.targetZoom = overviewZoom;
      const zoomEase = this.state.isAnimating ? 0.16 : 0.13;
      this.state.camera.zoom += (this.state.camera.targetZoom - this.state.camera.zoom) * zoomEase;
      if (Math.abs(this.state.camera.zoom - this.state.camera.targetZoom) < 0.002) {
        this.state.camera.zoom = this.state.camera.targetZoom;
      }
    }
    this.state.camera.zoom = Math.max(minZoom, Math.min(maxZoom, this.state.camera.zoom));

    drawW = baseW * this.state.camera.zoom;
    drawH = baseH * this.state.camera.zoom;
    const maxPanX = Math.max(0, (drawW - w) / 2);
    const maxPanY = Math.max(0, (drawH - h) / 2);

    if (!this.state.camera.manualMode) {
      const rawTargetX = this.state.camera.overviewMode ? 0 : (0.5 - activePos.x) * drawW;
      const rawTargetY = this.state.camera.overviewMode ? focusOffsetY : (0.5 - activePos.y) * drawH + focusOffsetY;
      const ease = this.state.isAnimating ? 0.16 : 0.11;
      this.state.camera.x += (Math.max(-maxPanX, Math.min(maxPanX, rawTargetX)) - this.state.camera.x) * ease;
      this.state.camera.y += (Math.max(-maxPanY, Math.min(maxPanY, rawTargetY)) - this.state.camera.y) * ease;
    }
    this.state.camera.x = Math.max(-maxPanX, Math.min(maxPanX, this.state.camera.x));
    this.state.camera.y = Math.max(-maxPanY, Math.min(maxPanY, this.state.camera.y));

    const drawX = (w - drawW) / 2 + this.state.camera.x;
    const drawY = (h - drawH) / 2 + this.state.camera.y;

    if (!hasBg || drawW < w - 1 || drawH < h - 1) {
      // Luminous storybook lagoon-and-sky backdrop (shown while map loads or on ultrawide screens!)
      ctx.save();
      const amb = ctx.createLinearGradient(0, 0, 0, h);
      if (mapKey === "vn") {
        amb.addColorStop(0, "#f5d7a3");
        amb.addColorStop(0.42, "#5cb4b6");
        amb.addColorStop(1, "#2a7c87");
      } else {
        amb.addColorStop(0, "#f6d8ad");
        amb.addColorStop(0.42, "#63aba0");
        amb.addColorStop(1, "#33696d");
      }
      ctx.fillStyle = amb;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    if (hasBg) {
      ctx.drawImage(bg, drawX, drawY, drawW, drawH);

      if (drawW < w - 1) {
        // Feather left & right edges smoothly on ultrawide monitors
        const edgeW = Math.min(72, drawW * 0.12);
        const edgeCol = mapKey === "vn" ? "rgba(76, 158, 164, 0.92)" : "rgba(82, 146, 138, 0.92)";
        const edgeZero = mapKey === "vn" ? "rgba(76, 158, 164, 0)" : "rgba(82, 146, 138, 0)";
        const gl = ctx.createLinearGradient(drawX, 0, drawX + edgeW, 0);
        gl.addColorStop(0, edgeCol);
        gl.addColorStop(1, edgeZero);
        ctx.fillStyle = gl;
        ctx.fillRect(drawX - 1, drawY, edgeW + 2, drawH);
        const gr = ctx.createLinearGradient(drawX + drawW - edgeW, 0, drawX + drawW, 0);
        gr.addColorStop(0, edgeZero);
        gr.addColorStop(1, edgeCol);
        ctx.fillStyle = gr;
        ctx.fillRect(drawX + drawW - edgeW - 1, drawY, edgeW + 2, drawH);
      }
    }

    // Subtle living sunlit sparkle motes across the center lotus lagoon
    const nowSp = performance.now() / 1000;
    ctx.save();
    for (let s = 0; s < 10; s++) {
      const sx = drawX + (0.28 + ((s * 0.173) % 0.44)) * drawW;
      const sy = drawY + (0.41 + ((s * 0.119) % 0.21)) * drawH;
      const tw = Math.pow(Math.max(0, Math.sin(nowSp * 1.9 + s * 1.37)), 4);
      if (tw > 0.08) {
        const r = (1.6 + tw * 2.2) * Math.max(0.7, drawW / 540);
        ctx.globalAlpha = tw * 0.78;
        ctx.fillStyle = "#fff9d2";
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    const toScreenX = (nx) => drawX + nx * drawW;
    const toScreenY = (ny) => drawY + ny * drawH;
    const labelScale = Math.max(0.58, Math.min(2.6, (drawW * 0.744) / 636.5));
    const langMode = getLangMode();

    this.lastViewport = { drawX, drawY, drawW, drawH, labelScale };

    // 1. Base tiles
    this._drawBoardBase(ctx, mapObj, toScreenX, toScreenY, labelScale);

    // 1.25. Step-hop & Final-landing Tile Highlight Ripples
    const nowRip = performance.now();
    for (let i = this.tileRipples.length - 1; i >= 0; i--) {
      const rp = this.tileRipples[i];
      const p = (nowRip - rp.t0) / rp.dur;
      if (p >= 1) {
        this.tileRipples.splice(i, 1);
        continue;
      }
      const rc = coords[rp.tileIdx];
      if (!rc) continue;
      const alpha = (1 - p) * (rp.isFinal ? 0.72 : 0.45);
      ctx.save();
      if (rc.pts) {
        tracePoly(ctx, rc.pts, toScreenX, toScreenY, 0);
        ctx.fillStyle = rp.isFinal ? `rgba(255, 235, 110, ${alpha * 0.55})` : `rgba(255, 255, 255, ${alpha * 0.48})`;
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, (rp.isFinal ? 3.4 : 2.2) * labelScale);
        ctx.strokeStyle = rp.color;
        ctx.globalAlpha = Math.max(0, 1 - p);
        ctx.stroke();
      }
      const rx = toScreenX(rc.x);
      const ry = toScreenY(rc.y);
      const ringR = (10 + p * (rp.isFinal ? 44 : 24)) * labelScale;
      ctx.beginPath();
      ctx.ellipse(rx, ry, ringR, ringR * 0.52, 0, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.4, (rp.isFinal ? 3.2 : 2.0) * labelScale);
      ctx.strokeStyle = rp.isFinal ? "#ffd54f" : rp.color;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.stroke();
      if (rp.isFinal && p > 0.14) {
        const p2 = (p - 0.14) / 0.86;
        const ringR2 = (8 + p2 * 34) * labelScale;
        ctx.beginPath();
        ctx.ellipse(rx, ry, ringR2, ringR2 * 0.52, 0, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1.1, 2.1 * labelScale);
        ctx.strokeStyle = "#fffef2";
        ctx.globalAlpha = Math.max(0, (1 - p2) * 0.85);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 1.5. Exquisite regional monopoly golden silk territory ribbons
    const monopolyCrests = this._drawMonopolyTerritories(ctx, mapObj, toScreenX, toScreenY, labelScale, langMode);

    // 2. Tile labels & roadblocks
    const ownedBuildingQueue = [];
    mapObj.tiles.forEach((tile, i) => {
      const c = coords[i];
      if (!c) return;
      const px = toScreenX(c.x);
      const py = toScreenY(c.y);
      const own = this.state.ownership[i];
      const isMono = own && !own.mortgaged ? this.helpers.hasMonopoly(own.owner, i) : false;

      let tileWidthPx = 34 * labelScale;
      let tileDepthPx = 44 * labelScale;
      if (c.pts && c.pts.length >= 4) {
        if (c.isCorner) {
          tileWidthPx = Math.abs(toScreenX(c.pts[3].x) - toScreenX(c.pts[1].x));
          tileDepthPx = Math.abs(toScreenY(c.pts[0].y) - toScreenY(c.pts[2].y));
        } else {
          const e1 = Math.hypot(toScreenX(c.pts[1].x) - toScreenX(c.pts[0].x), toScreenY(c.pts[1].y) - toScreenY(c.pts[0].y));
          const e2 = Math.hypot(toScreenX(c.pts[2].x) - toScreenX(c.pts[1].x), toScreenY(c.pts[2].y) - toScreenY(c.pts[1].y));
          tileWidthPx = Math.min(e1, e2);
          tileDepthPx = Math.max(e1, e2);
        }
      }

      const labelPx = tile.type === "city" && c.labelX !== undefined ? toScreenX(c.labelX) : px;
      const labelPy = tile.type === "city" && c.labelY !== undefined ? toScreenY(c.labelY) : py;
      this._drawTileLabel(ctx, labelPx, labelPy, tile, i, langMode, c.tilt, mapObj.edgeAngle, own, labelScale, c.isCorner, tileWidthPx, tileDepthPx);

      if (own) {
        const bx = toScreenX(c.buildX ?? c.x);
        const by = toScreenY(c.buildY ?? c.y);
        ownedBuildingQueue.push({ tileIdx: i, bx, by, own, isMono });
      }

      if (this.state.roadblocks[i] !== undefined) {
        ctx.save();
        const bob = Math.sin(performance.now() / 180) * 2.2 * labelScale;
        ctx.beginPath();
        ctx.arc(px + 13 * labelScale, py - 7 * labelScale + bob, 9 * labelScale, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 243, 205, 0.96)";
        ctx.fill();
        ctx.lineWidth = Math.max(1.2, 1.6 * labelScale);
        ctx.strokeStyle = "#e65100";
        ctx.stroke();
        ctx.font = `${Math.round(12 * labelScale)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("🍊", px + 13 * labelScale, py - 6.5 * labelScale + bob);
        ctx.restore();
      }
    });

    // 3. Draw 2.5D Buildings & Players depth-sorted by screen Y!
    const drawables = [];
    ownedBuildingQueue.forEach((b) => {
      drawables.push({ sortY: b.by - 2, kind: "building", ...b });
    });

    const spriteW = Math.round(drawW * 0.073);
    this.state.players.forEach((p) => {
      const pos = this.getInterpolatedPos(p);
      const sameTile = this.state.players[0].pos === this.state.players[1].pos && !this.state.isAnimating && !pos.isFlying;
      const offsetX = sameTile ? (p.id === 0 ? -13 * labelScale : 13 * labelScale) : 0;
      const sx = toScreenX(pos.x) + offsetX;
      const baseSy = toScreenY(pos.y);
      drawables.push({ sortY: baseSy + 4, kind: "player", player: p, sx, baseSy, pos });
    });

    drawables.sort((a, b) => a.sortY - b.sortY);

    drawables.forEach((item) => {
      if (item.kind === "building") {
        this._draw25DBuilding(ctx, item.bx, item.by, item.own, item.isMono, labelScale, item.tileIdx);
      } else {
        const p = item.player;
        const lift = (p.hopHeight + item.pos.flightLift) * labelScale;
        const py = item.baseSy - lift;

        // Ground shadow
        ctx.save();
        const shadowScale = Math.max(0.35, 1 - lift / (110 * labelScale));
        ctx.beginPath();
        ctx.ellipse(item.sx, item.baseSy + 3.5 * labelScale, 16 * labelScale * shadowScale, 6.8 * labelScale * shadowScale, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(45, 20, 5, 0.35)";
        ctx.fill();
        ctx.restore();

        // Active turn ring under feet
        if (p.id === this.state.turn) {
          const pulse = 0.5 + Math.sin(performance.now() / 220) * 0.3;
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(item.sx, item.baseSy + 3 * labelScale, 19 * labelScale, 8.5 * labelScale, 0, 0, Math.PI * 2);
          ctx.strokeStyle = p.id === 0 ? `rgba(255, 152, 0, ${pulse})` : `rgba(236, 64, 122, ${pulse})`;
          ctx.lineWidth = 2.4 * labelScale;
          ctx.stroke();
          ctx.restore();
        }

        const sp = getSkinSprite(p.id);
        const natW = sp ? (sp.naturalWidth || sp.width || 1) : 1;
        const natH = sp ? (sp.naturalHeight || sp.height || 1) : 1;
        const spriteH = spriteW * (natH / natW);
        const stretchY = p.hopHeight > 0 ? 1.08 : 1 + Math.sin(performance.now() / 240 + p.id) * 0.025;
        const stretchX = 2 - stretchY;

        ctx.save();
        ctx.translate(item.sx, py + 5 * labelScale);
        ctx.scale(stretchX, stretchY);
        if (sp && sp.complete && natW > 0 && natH > 0) {
          ctx.drawImage(sp, -spriteW / 2, -spriteH + 5 * labelScale, spriteW, spriteH);
        } else {
          ctx.font = `${Math.round(36 * labelScale)}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillText(p.id === 0 ? "🍊" : "🎀", 0, 4);
        }
        if (item.pos.isFlying) {
          ctx.font = `${Math.round(24 * labelScale)}px sans-serif`;
          ctx.textAlign = "center";
          ctx.fillText("✈️", 0, -spriteH - 2 * labelScale);
        }
        ctx.restore();
      }
    });

    // 3.5. Draw regional monopoly gilded crest plaques cleanly above pedestals
    const nowCrest = performance.now();
    (monopolyCrests || []).forEach((cr) => {
      this._drawTerritoryCrest(ctx, cr.cx, cr.cy, cr.reg, cr.ownerId, langMode, labelScale, nowCrest);
    });

    // 4. Ambient weather
    this._drawAmbientWeather(ctx, w, h);

    // 5. Emoji particles
    for (let i = this.state.particles.length - 1; i >= 0; i--) {
      const pt = this.state.particles[i];
      pt.x += pt.vx / drawW;
      pt.y += pt.vy / drawH;
      pt.vy += 0.14;
      pt.life -= 0.022;
      if (pt.life <= 0) { this.state.particles.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.font = `${Math.round(18 * labelScale)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(pt.emoji, toScreenX(pt.x), toScreenY(pt.y));
      ctx.restore();
    }

    // 6. Floating Coin Popups (+1,500 / -800) with crisp pill badge & bounce scale
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.offsetY -= 0.95 * labelScale;
      ft.life -= 0.014;
      if (ft.life <= 0) { this.floatingTexts.splice(i, 1); continue; }
      const fx = toScreenX(ft.nx);
      const fy = toScreenY(ft.ny) - 36 * labelScale + ft.offsetY;
      const pop = ft.life > 0.86 ? 0.72 + ((1 - ft.life) / 0.14) * 0.42 : 1;
      const fontSize = Math.round(15 * labelScale);
      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(pop, pop);
      ctx.globalAlpha = Math.min(1, ft.life * 1.5);
      ctx.font = `900 ${fontSize}px "PingFang SC","Microsoft YaHei",sans-serif`;
      const tw = ctx.measureText(ft.text).width;
      const pw = tw + 14 * labelScale;
      const ph = fontSize * 1.48;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-pw / 2, -ph / 2, pw, ph, ph / 2);
      else ctx.rect(-pw / 2, -ph / 2, pw, ph);
      ctx.fillStyle = "rgba(48, 22, 8, 0.86)";
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, 1.8 * labelScale);
      ctx.strokeStyle = ft.color;
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0.5 * labelScale);
      ctx.restore();
    }
  }
}
