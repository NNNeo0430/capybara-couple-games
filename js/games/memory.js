// CN-VN Gourmet Memory Match (中越美食翻翻乐 • Lật Thẻ Ẩm Thực Trung-Việt)
// Wave 2 High-Craft 3D Flip Cards, Starlight Bursts, Tiered Combo HUD, Pure-Visual Turn Pace & Non-Blocking Sync Queue
import { t, tShort, prefersReducedMotion } from "../i18n.js?v=23";
import { calcMemoryMatchPoints, evaluateMemoryWinner } from "../core/rules.js?v=23";
import { createAnimationSyncQueue } from "../core/sync_queue.js?v=23";
import { sound } from "../audio.js?v=23";
import { net } from "../network.js?v=23";
import { getSkinSrc, getArcadeImgSrc } from "../skins.js?v=23";
import {
  celebrateVictory,
  showUnifiedSettlement,
  dismissUnifiedSettlement,
  spawnFloatingBadge,
} from "../fx.js?v=23";

const MEM_DISHES = [
  { id: 0,  img: "food_0",  emoji: "🍜", zh: "牛肉河粉",   vi: "Phở Bò",          origin: "🇻🇳" },
  { id: 1,  img: "food_1",  emoji: "🥖", zh: "越式法棍",   vi: "Bánh Mì",         origin: "🇻🇳" },
  { id: 2,  img: "food_2",  emoji: "☕", zh: "滴漏冰奶咖", vi: "Cà Phê Sữa Đá",   origin: "🇻🇳" },
  { id: 3,  img: "food_3",  emoji: "🍤", zh: "水晶春卷",   vi: "Gỏi Cuốn",        origin: "🇻🇳" },
  { id: 4,  img: "food_4",  emoji: "🍲", zh: "重庆火锅",   vi: "Lẩu Trùng Khánh", origin: "🇨🇳" },
  { id: 5,  img: "food_5",  emoji: "🥟", zh: "爆汁小笼包", vi: "Tiểu Long Bao",   origin: "🇨🇳" },
  { id: 6,  img: "food_6",  emoji: "🧋", zh: "珍珠奶茶",   vi: "Trà Sữa",         origin: "🇨🇳" },
  { id: 7,  img: "food_7",  emoji: "🦆", zh: "北京烤鸭",   vi: "Vịt Quay",        origin: "🇨🇳" },
  { id: 8,  img: "food_8",  emoji: "🥭", zh: "芒果糯米饭", vi: "Xôi Xoài",        origin: "🇻🇳" },
  { id: 9,  img: "food_9",  emoji: "🍢", zh: "冰糖葫芦",   vi: "Kẹo Hồ Lô",       origin: "🇨🇳" },
  { id: 10, img: "food_10", emoji: "🍨", zh: "杨枝甘露",   vi: "Chè Xoài Bưởi",   origin: "🇨🇳" },
  { id: 11, img: "food_11", emoji: "🍊", zh: "水豚柚子茶", vi: "Trà Bưởi Capy",   origin: "✨" },
];

const TURN_PACE_MS = 10000;
const PACE_WARN_SEC = 4;
const PACE_URGENT_SEC = 2;
const ENDGAME_SPRINT_PAIRS = 2;
const MAX_FX_NODES = 42;

export function createMemoryEngine(ui) {
  const state = {
    active: false,
    gridMode: "4x4", // "4x4" (8 pairs) | "4x6" (12 pairs)
    vsAi: false,
    cards: [],       // [{ uid, dishId, flipped, matched, owner }]
    openIndices: [],
    turn: 0,         // 0 Lulu, 1 Lumei / Chef AI
    scores: [0, 0],
    pairs: [0, 0],
    streaks: [0, 0],
    maxStreaks: [0, 0],
    collected: [[], []], // dishIds collected by each player
    hintsLeft: [1, 1],
    hintedIndices: [],
    busy: false,
    winnerId: null,
    resultRecorded: false,
    dealAnim: false,
    sprintAnnounced: false,
    matchGen: 0,
    aiMemory: new Map(), // dishId -> Set(cardIdx)
    timers: [],
  };

  const syncQueue = createAnimationSyncQueue({ maxQueue: 24 });

  // Animation & visual pace runtime (pure presentation layer, cleaned on reset/destroy)
  let activeBusyPromise = null;
  let fastForwardBusy = null;
  let busyAbortResolvers = [];
  let bannerFlipToggle = false;
  let comboPopToggle = false;
  let comboFadeTimer = null;
  let activeComboView = { streak: 0, pts: 0 };

  let paceRafId = null;
  let paceStartMs = 0;
  let pacePaused = false;
  let lastPaceSec = -1;
  let lastPaceRatio = -1;
  let lastPaceStage = "";
  let lastTickedSec = -1;
  let remoteWaitingCount = 0;

  function isFastForwardRequested() {
    return prefersReducedMotion() || syncQueue.hasPending() || remoteWaitingCount > 0;
  }

  // Cached DOM references to avoid per-frame queries and redundant <img> rebuilds
  const dom = {
    stage: null,
    fxLayer: null,
    header: null,
    seats: [null, null],
    avatars: [null, null],
    names: [null, null],
    scores: [null, null],
    bentos: [null, null],
    bentoCounts: [0, 0],
    status: null,
    tempoStrip: null,
    tempoLabel: null,
    tempoSec: null,
    tempoFill: null,
    sprintBadge: null,
    comboBadge: null,
    tableWrap: null,
    banner: null,
    grid: null,
    hintBtn: null,
    modeBtn: null,
    restartBtn: null,
    chatBtn: null,
    cardEls: [],
  };

  syncQueue.onPendingChange((count) => {
    if (count > 0 && typeof fastForwardBusy === "function") {
      fastForwardBusy();
    }
  });

  function later(fn, ms) {
    const id = setTimeout(() => {
      state.timers = state.timers.filter((x) => x !== id);
      if (state.active) fn();
    }, ms);
    state.timers.push(id);
    return id;
  }

  function flushBusyWaiters() {
    fastForwardBusy = null;
    if (busyAbortResolvers.length > 0) {
      const list = busyAbortResolvers.splice(0, busyAbortResolvers.length);
      list.forEach((fn) => {
        try { fn(); } catch {}
      });
    }
    activeBusyPromise = null;
  }

  function stopPaceLoop() {
    if (paceRafId !== null) {
      cancelAnimationFrame(paceRafId);
      paceRafId = null;
    }
    pacePaused = false;
  }

  function clearComboFadeTimer() {
    if (comboFadeTimer !== null) {
      clearTimeout(comboFadeTimer);
      comboFadeTimer = null;
    }
  }

  function clearTransientEffects() {
    clearComboFadeTimer();
    if (dom.fxLayer) dom.fxLayer.innerHTML = "";
    if (dom.banner) {
      dom.banner.classList.remove("show", "show-a", "show-b", "tier-2", "tier-3", "tier-4");
    }
    if (dom.comboBadge) {
      dom.comboBadge.classList.remove(
        "show", "fade-out", "pop-a", "pop-b",
        "tier-1", "tier-2", "tier-3", "tier-4"
      );
      dom.comboBadge.setAttribute("aria-hidden", "true");
    }
    activeComboView = { streak: 0, pts: 0 };
    if (dom.tableWrap) {
      dom.tableWrap.classList.remove("mem-pace-urgent", "mem-sprint-active");
    }
    if (dom.tempoStrip) {
      dom.tempoStrip.classList.remove("pace-calm", "pace-warn", "pace-urgent", "pace-overtime", "sprint-active");
    }
    if (dom.sprintBadge) {
      dom.sprintBadge.classList.remove("show");
      dom.sprintBadge.setAttribute("aria-hidden", "true");
    }
  }

  function clearTimers() {
    stopPaceLoop();
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
    flushBusyWaiters();
    clearTransientEffects();
  }

  function waitAnim(ms, { canFastForward = false, minFastMs = 100 } = {}) {
    const myGen = state.matchGen;
    const effectiveMs = prefersReducedMotion() ? Math.min(ms, 70) : ms;
    if (effectiveMs <= 0) return Promise.resolve(state.active && state.matchGen === myGen);

    return new Promise((resolve) => {
      let done = false;
      let tid = null;
      const startedAt = performance.now();

      const finish = () => {
        if (done) return;
        done = true;
        if (tid !== null) {
          clearTimeout(tid);
          state.timers = state.timers.filter((x) => x !== tid);
          tid = null;
        }
        if (canFastForward && fastForwardBusy === accelerate) {
          fastForwardBusy = null;
        }
        const idx = busyAbortResolvers.indexOf(finish);
        if (idx !== -1) busyAbortResolvers.splice(idx, 1);
        resolve(state.active && state.matchGen === myGen);
      };

      const accelerate = () => {
        if (done) return;
        const elapsed = performance.now() - startedAt;
        const target = prefersReducedMotion() ? 40 : minFastMs;
        const remain = Math.max(20, target - elapsed);
        if (tid !== null) {
          clearTimeout(tid);
          state.timers = state.timers.filter((x) => x !== tid);
        }
        tid = setTimeout(finish, remain);
        state.timers.push(tid);
      };

      if (canFastForward) fastForwardBusy = accelerate;
      busyAbortResolvers.push(finish);
      tid = setTimeout(finish, effectiveMs);
      state.timers.push(tid);
    });
  }

  function playerLabel(pid) {
    if (pid === 0) return tShort("噜噜", "Lulu");
    return state.vsAi ? tShort("大厨 AI", "Chef AI") : tShort("噜妹", "Lumei");
  }

  function canLocalAct() {
    if (state.winnerId !== null || state.busy) return false;
    if (state.vsAi && state.turn === 1) return false;
    if (net.mode === "online" && net.role !== state.turn) return false;
    return true;
  }

  function getCardEl(idx) {
    return dom.cardEls[idx] || document.querySelector(`.mem-card[data-idx="${idx}"]`);
  }

  function createShuffledDeck(gridMode) {
    const pairCount = gridMode === "4x6" ? 12 : 8;
    const pool = [...MEM_DISHES];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const chosen = pool.slice(0, pairCount);
    const deck = [];
    chosen.forEach((dish) => {
      deck.push({ dishId: dish.id, flipped: false, matched: false, owner: -1 });
      deck.push({ dishId: dish.id, flipped: false, matched: false, owner: -1 });
    });
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck.map((c, idx) => ({ ...c, uid: idx }));
  }

  function resetMatch(
    gridMode = state.gridMode,
    vsAi = state.vsAi,
    customDeck = null,
    firstPlayer = 0,
    { fromRemoteSync = false, playDealAnim = true } = {}
  ) {
    state.matchGen += 1;
    dismissUnifiedSettlement();
    clearTimers();
    if (!fromRemoteSync) {
      syncQueue.reset();
    }
    state.gridMode = gridMode === "4x6" ? "4x6" : "4x4";
    state.vsAi = net.mode === "online" ? false : !!vsAi;
    state.cards = customDeck
      ? customDeck.map((c, idx) => ({ ...c, uid: idx }))
      : createShuffledDeck(state.gridMode);
    state.openIndices = [];
    state.turn = firstPlayer === 1 ? 1 : 0;
    state.scores = [0, 0];
    state.pairs = [0, 0];
    state.streaks = [0, 0];
    state.maxStreaks = [0, 0];
    state.collected = [[], []];
    state.hintsLeft = [1, 1];
    state.hintedIndices = [];
    state.busy = false;
    state.winnerId = null;
    state.resultRecorded = false;
    state.dealAnim = !!playDealAnim;
    state.sprintAnnounced = false;
    state.aiMemory = new Map();
    dom.bentoCounts = [0, 0];
  }

  function rememberCardForAi(idx) {
    const card = state.cards[idx];
    if (!card) return;
    if (!state.aiMemory.has(card.dishId)) state.aiMemory.set(card.dishId, new Set());
    state.aiMemory.get(card.dishId).add(idx);
  }

  // ==================== Pure-Visual Turn Focus Rhythm Bar ====================
  function getPaceStageLabel(stage) {
    if (stage === "warn") return tShort("⏳ 抓紧时间配对", "⏳ Nhanh tay ghép cặp");
    if (stage === "urgent") return tShort("💓 心跳加速中", "💓 Nhịp tim tăng tốc");
    if (stage === "overtime") return tShort("🔥 快翻下一张！", "🔥 Lật thẻ tiếp nào!");
    return tShort("⏱️ 回合专注节奏", "⏱️ Nhịp độ tập trung");
  }

  function applyPaceStageVisual(stage, secLeft) {
    if (!dom.tempoStrip) return;
    if (stage !== lastPaceStage) {
      dom.tempoStrip.classList.remove("pace-calm", "pace-warn", "pace-urgent", "pace-overtime");
      dom.tempoStrip.classList.add(`pace-${stage}`);
      if (dom.tableWrap) {
        const urgentOn = stage === "urgent" || stage === "overtime";
        dom.tableWrap.classList.toggle("mem-pace-urgent", urgentOn);
      }
      if (dom.tempoLabel) {
        dom.tempoLabel.textContent = getPaceStageLabel(stage);
      }
      lastPaceStage = stage;
    }

    if (secLeft !== lastPaceSec) {
      lastPaceSec = secLeft;
      if (dom.tempoSec) {
        dom.tempoSec.textContent = secLeft > 0 ? `${secLeft}s` : tShort("快翻!", "Nhanh!");
      }
      // Subtle audio cue only for active local human turn, never forcing rules or spamming
      const allowTickSound =
        state.active &&
        state.winnerId === null &&
        !state.busy &&
        !(state.vsAi && state.turn === 1) &&
        (net.mode !== "online" || net.role === state.turn);
      if (allowTickSound && secLeft !== lastTickedSec) {
        if (secLeft === 4 || secLeft === 3) {
          lastTickedSec = secLeft;
          sound.playMemoryUrgentTick(1);
        } else if (secLeft === 2 || secLeft === 1 || secLeft === 0) {
          lastTickedSec = secLeft;
          sound.playMemoryUrgentTick(2);
        }
      }
    }
  }

  function refreshPaceLabels() {
    if (!dom.tempoStrip) return;
    const stage = lastPaceStage || "calm";
    if (dom.tempoLabel) {
      dom.tempoLabel.textContent = getPaceStageLabel(stage);
    }
    if (dom.tempoSec && lastPaceSec <= 0 && lastPaceStage === "overtime") {
      dom.tempoSec.textContent = tShort("快翻!", "Nhanh!");
    }
  }

  function stepPaceBar(now) {
    if (!state.active || state.winnerId !== null) {
      paceRafId = null;
      return;
    }
    if (!pacePaused) {
      const elapsed = Math.max(0, now - paceStartMs);
      const remainMs = Math.max(0, TURN_PACE_MS - elapsed);
      const ratio = remainMs > 0 ? remainMs / TURN_PACE_MS : 0.08;
      const secLeft = remainMs > 0 ? Math.ceil(remainMs / 1000) : 0;

      let stage = "calm";
      if (remainMs <= 0) stage = "overtime";
      else if (secLeft <= PACE_URGENT_SEC) stage = "urgent";
      else if (secLeft <= PACE_WARN_SEC) stage = "warn";

      if (dom.tempoFill && Math.abs(ratio - lastPaceRatio) >= 0.002) {
        lastPaceRatio = ratio;
        dom.tempoFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
      }
      applyPaceStageVisual(stage, secLeft);
    }
    paceRafId = requestAnimationFrame(stepPaceBar);
  }

  function resetPaceTimer() {
    if (!state.active || state.winnerId !== null) return;
    paceStartMs = performance.now();
    pacePaused = false;
    lastPaceSec = -1;
    lastPaceRatio = -1;
    lastPaceStage = "";
    lastTickedSec = -1;

    if (dom.tempoFill) {
      dom.tempoFill.style.transform = "scaleX(1)";
      lastPaceRatio = 1;
    }
    applyPaceStageVisual("calm", Math.ceil(TURN_PACE_MS / 1000));

    if (paceRafId === null) {
      paceRafId = requestAnimationFrame(stepPaceBar);
    }
  }

  function pausePaceTimer() {
    pacePaused = true;
  }

  // ==================== Endgame Sprint Glow (<= 2 pairs left) ====================
  function checkEndgameSprint(silent = false) {
    const totalPairs = Math.floor(state.cards.length / 2);
    const donePairs = state.pairs[0] + state.pairs[1];
    const remainPairs = totalPairs - donePairs;
    const isSprint = state.winnerId === null && totalPairs > 0 && remainPairs > 0 && remainPairs <= ENDGAME_SPRINT_PAIRS;

    if (dom.tableWrap) dom.tableWrap.classList.toggle("mem-sprint-active", isSprint);
    if (dom.tempoStrip) dom.tempoStrip.classList.toggle("sprint-active", isSprint);
    if (dom.tempoLabel) dom.tempoLabel.classList.toggle("hidden", isSprint);

    if (dom.sprintBadge) {
      if (isSprint) {
        dom.sprintBadge.textContent = t("⚡ 终局冲刺", "⚡ Nước rút");
        dom.sprintBadge.classList.add("show");
        dom.sprintBadge.setAttribute("aria-hidden", "false");
      } else {
        dom.sprintBadge.classList.remove("show");
        dom.sprintBadge.setAttribute("aria-hidden", "true");
      }
    }

    if (isSprint && !state.sprintAnnounced) {
      state.sprintAnnounced = true;
      if (!silent) {
        sound.playMemoryUrgentTick(1);
        if (dom.tableWrap) {
          spawnFloatingBadge(dom.tableWrap, {
            x: "50%",
            y: "14%",
            text: t("⚡ 终局冲刺!", "⚡ Nước rút!"),
            color: "#f50057",
            scale: 1.08,
          });
        }
      }
    }
  }

  // ==================== Tiered Bilingual Combo HUD Badge ====================
  function formatComboContent(streak, pts) {
    const nextPts = calcMemoryMatchPoints(streak + 1);
    const mult = (pts / 100).toFixed(1);
    if (streak === 1) {
      return `${tShort("✨ 连对蓄力", "✨ Sẵn sàng chuỗi")} <span class="mem-combo-mult">+${nextPts}</span>`;
    }
    if (streak === 2) {
      return `${t("🔥 2连对!", "🔥 2 liên tiếp!")} <span class="mem-combo-mult">×${mult} · +${pts}</span>`;
    }
    if (streak === 3) {
      return `${t("⚡ 3连暴击!", "⚡ 3 liên kích!")} <span class="mem-combo-mult">×${mult} · +${pts}</span>`;
    }
    return `${t(`🌟 超级连对 ×${streak}!`, `🌟 Siêu liên tiếp ×${streak}!`)} <span class="mem-combo-mult">×${mult} · +${pts}</span>`;
  }

  function updateComboBadge(streak, pts = calcMemoryMatchPoints(streak), { animate = true } = {}) {
    clearComboFadeTimer();
    activeComboView = { streak, pts };
    const badge = dom.comboBadge;
    if (!badge) return;

    if (streak < 1) {
      badge.classList.remove("show", "fade-out", "pop-a", "pop-b", "tier-1", "tier-2", "tier-3", "tier-4");
      badge.setAttribute("aria-hidden", "true");
      return;
    }

    const tierCls = streak >= 4 ? "tier-4" : `tier-${streak}`;
    badge.innerHTML = formatComboContent(streak, pts);
    badge.classList.remove("fade-out", "tier-1", "tier-2", "tier-3", "tier-4");
    badge.classList.add("show", tierCls);
    badge.setAttribute("aria-hidden", "false");

    if (animate && !prefersReducedMotion()) {
      comboPopToggle = !comboPopToggle;
      badge.classList.remove("pop-a", "pop-b");
      badge.classList.add(comboPopToggle ? "pop-a" : "pop-b");
    }
  }

  function fadeOutComboBadge() {
    clearComboFadeTimer();
    activeComboView = { streak: 0, pts: 0 };
    const badge = dom.comboBadge;
    if (!badge || !badge.classList.contains("show")) return;

    if (prefersReducedMotion()) {
      badge.classList.remove("show", "fade-out", "pop-a", "pop-b", "tier-1", "tier-2", "tier-3", "tier-4");
      badge.setAttribute("aria-hidden", "true");
      return;
    }

    badge.classList.remove("pop-a", "pop-b");
    badge.classList.add("fade-out");
    comboFadeTimer = setTimeout(() => {
      comboFadeTimer = null;
      badge.classList.remove("show", "fade-out", "tier-1", "tier-2", "tier-3", "tier-4");
      badge.setAttribute("aria-hidden", "true");
    }, 350);
  }

  function syncComboBadgeFromState() {
    const s = state.streaks[state.turn] || 0;
    if (s >= 1 && state.winnerId === null) {
      updateComboBadge(s, calcMemoryMatchPoints(s), { animate: false });
    } else {
      updateComboBadge(0, 0, { animate: false });
    }
  }

  // ==================== Lightweight GPU Starlight & Score Capsule FX ====================
  function trimFxLayer(incomingCount = 8) {
    const fx = dom.fxLayer;
    if (!fx) return;
    while (fx.childElementCount + incomingCount > MAX_FX_NODES && fx.firstElementChild) {
      fx.firstElementChild.remove();
    }
  }

  function spawnStarBurstAt(cx, cy, accentColor = "#ffca28", count = 7) {
    if (prefersReducedMotion() || !dom.fxLayer) return;
    trimFxLayer(count);
    const palette = [accentColor, "#fff59d", "#ffd54f", "#ffffff"];
    const frag = document.createDocumentFragment();

    for (let i = 0; i < count; i++) {
      const sp = document.createElement("span");
      sp.className = "mem-star";
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
      const dist = 28 + Math.random() * 34;
      const dx = Math.cos(ang) * dist;
      const dy = Math.sin(ang) * dist;
      const rot = (i % 2 === 0 ? 1 : -1) * (95 + Math.round(Math.random() * 90));
      const sc = (0.95 + Math.random() * 0.45).toFixed(2);
      const delay = Math.round(Math.random() * 55);

      sp.style.left = `${cx}px`;
      sp.style.top = `${cy}px`;
      sp.style.setProperty("--dx", `${dx.toFixed(1)}px`);
      sp.style.setProperty("--dy", `${dy.toFixed(1)}px`);
      sp.style.setProperty("--rot", `${rot}deg`);
      sp.style.setProperty("--sc", sc);
      sp.style.setProperty("--delay", `${delay}ms`);
      sp.style.setProperty("--star-col", palette[i % palette.length]);
      frag.appendChild(sp);
      later(() => sp.remove(), 700 + delay);
    }

    dom.fxLayer.appendChild(frag);
  }

  function spawnCardSparkles(cardEl, color = "#ffca28", count = 7) {
    if (prefersReducedMotion() || !cardEl) return;
    const rect = cardEl.getBoundingClientRect();
    spawnStarBurstAt(rect.left + rect.width / 2, rect.top + rect.height / 2, color, count);
  }

  function captureMatchFxMetrics(el1, el2, actor) {
    const r1 = el1 ? el1.getBoundingClientRect() : null;
    const r2 = el2 ? el2.getBoundingClientRect() : null;
    const tw = dom.tableWrap ? dom.tableWrap.getBoundingClientRect() : null;
    const seatEl = dom.seats[actor];
    const sr = seatEl ? seatEl.getBoundingClientRect() : null;
    return { r1, r2, tw, sr };
  }

  function spawnFlyingOrb(fromX, fromY, toX, toY, color, arcDir = 1) {
    if (prefersReducedMotion() || !dom.fxLayer) return;
    trimFxLayer(1);
    const orb = document.createElement("span");
    orb.className = "mem-orb";
    orb.style.left = `${fromX}px`;
    orb.style.top = `${fromY}px`;
    orb.style.setProperty("--tx", `${(toX - fromX).toFixed(1)}px`);
    orb.style.setProperty("--ty", `${(toY - fromY).toFixed(1)}px`);
    orb.style.setProperty("--arc", `${arcDir * 16}px`);
    orb.style.setProperty("--orb-col", color);
    dom.fxLayer.appendChild(orb);
    later(() => orb.remove(), 540);
  }

  function triggerMatchStarlightFx(metrics, color, pts, streak, actor) {
    const { r1, r2, tw, sr } = metrics || {};
    const starCount = streak >= 3 ? 8 : 7;

    if (r1) spawnStarBurstAt(r1.left + r1.width / 2, r1.top + r1.height / 2, color, starCount);
    if (r2) spawnStarBurstAt(r2.left + r2.width / 2, r2.top + r2.height / 2, color, starCount);

    // Lightweight golden energy motes gliding from matched pair to player's seat
    if (sr && !prefersReducedMotion()) {
      const targetX = sr.left + 22;
      const targetY = sr.top + sr.height / 2;
      if (r1) spawnFlyingOrb(r1.left + r1.width / 2, r1.top + r1.height / 2, targetX, targetY, color, -1);
      if (r2) spawnFlyingOrb(r2.left + r2.width / 2, r2.top + r2.height / 2, targetX, targetY, color, 1);

      later(() => {
        const seatEl = dom.seats[actor];
        if (!seatEl) return;
        seatEl.classList.remove("seat-pop");
        seatEl.classList.add("seat-pop");
        later(() => seatEl.classList.remove("seat-pop"), 450);
      }, 390);
    }

    // Floating score capsule positioned near the matched pair inside tableWrap
    if (dom.tableWrap) {
      let badgeX = "50%";
      let badgeY = "40%";
      if (tw && r1 && r2) {
        const midX = (r1.left + r1.width / 2 + r2.left + r2.width / 2) / 2 - tw.left;
        const midY = (r1.top + r1.height / 2 + r2.top + r2.height / 2) / 2 - tw.top;
        badgeX = Math.max(46, Math.min(tw.width - 46, midX));
        badgeY = Math.max(28, Math.min(tw.height - 36, midY - 8));
      }
      const badgeText =
        streak >= 4
          ? `+${pts} 🌟×${streak}`
          : streak === 3
            ? `+${pts} ⚡×3`
            : streak === 2
              ? `+${pts} 🔥×2`
              : `+${pts}`;
      const badgeScale = streak >= 4 ? 1.24 : streak === 3 ? 1.16 : streak === 2 ? 1.08 : 1;
      spawnFloatingBadge(dom.tableWrap, {
        x: badgeX,
        y: badgeY,
        text: badgeText,
        color: streak >= 3 ? "#ffb300" : color,
        scale: badgeScale,
      });
    }
  }

  function showGourmetBanner(dish, pts, streak) {
    const el = dom.banner;
    if (!el || !dish) return;

    let streakTag = "";
    if (streak >= 4) {
      streakTag = `<span class="mem-streak-tag">${tShort(`🌟 超级连对 ×${streak}`, `🌟 Siêu ×${streak}`)}</span>`;
    } else if (streak === 3) {
      streakTag = `<span class="mem-streak-tag">${tShort("⚡ 3连暴击", "⚡ 3 liên kích")}</span>`;
    } else if (streak === 2) {
      streakTag = `<span class="mem-streak-tag">${tShort("🔥 2连对", "🔥 2 liên tiếp")}</span>`;
    }

    el.innerHTML = `
      <div class="mem-banner-main">${dish.origin} ${dish.emoji} ${t(dish.zh, dish.vi)}</div>
      <div class="mem-banner-sub">${streakTag} <b>+${pts} ${tShort("分", "điểm")}</b> • ${tShort("奖励连翻!", "Lật tiếp!")}</div>
    `;

    // Reflow-free CSS animation restart via show-a / show-b alternation (no forced layout read)
    bannerFlipToggle = !bannerFlipToggle;
    el.classList.remove("show", "show-a", "show-b", "tier-2", "tier-3", "tier-4");
    if (streak >= 4) el.classList.add("tier-4");
    else if (streak === 3) el.classList.add("tier-3");
    else if (streak === 2) el.classList.add("tier-2");
    el.classList.add(bannerFlipToggle ? "show-a" : "show-b");
  }

  function buildSnapshot(eventType, extra = {}) {
    return {
      gameType: "memory",
      eventType,
      extra,
      gridMode: state.gridMode,
      cards: state.cards.map((c) => ({ dishId: c.dishId, flipped: c.flipped, matched: c.matched, owner: c.owner })),
      turn: state.turn,
      scores: [...state.scores],
      pairs: [...state.pairs],
      streaks: [...state.streaks],
      collected: [state.collected[0].slice(), state.collected[1].slice()],
      hintsLeft: [...state.hintsLeft],
      winnerId: state.winnerId,
    };
  }

  function sendSync(eventType, extra = {}) {
    if (net.mode !== "online") return;
    net.send(buildSnapshot(eventType, extra));
  }

  // ==================== Endgame Coronation & Unified Settlement ====================
  function finishGame() {
    const [s0, s1] = state.scores;
    state.winnerId = evaluateMemoryWinner(state.scores);
    stopPaceLoop();
    checkEndgameSprint(true);
    if (dom.tableWrap) dom.tableWrap.classList.remove("mem-pace-urgent", "mem-sprint-active");
    sound.playWin();
    updateHud();

    if (!state.resultRecorded) {
      state.resultRecorded = true;
      const humanMaxStreak = state.vsAi
        ? state.maxStreaks[0]
        : Math.max(state.maxStreaks[0], state.maxStreaks[1]);
      ui.recordResult?.({
        game: "memory",
        winner: state.winnerId,
        scores: [s0, s1],
        isAi: state.vsAi && state.winnerId === 1,
        meta: {
          gridMode: state.gridMode,
          pairs: [...state.pairs],
          maxStreak: humanMaxStreak,
          summaryZh: `${state.gridMode} 美食翻翻乐 · ${s0}:${s1}${humanMaxStreak >= 2 ? ` (最高${humanMaxStreak}连击)` : ""}`,
          summaryVi: `Lật Thẻ ${state.gridMode} · ${s0}:${s1}${humanMaxStreak >= 2 ? ` (Combo ×${humanMaxStreak})` : ""}`,
        },
      });
    }

    const myGen = state.matchGen;
    const p1Name = playerLabel(1);
    const topStreak = Math.max(state.maxStreaks[0], state.maxStreaks[1]);
    const accentColor =
      state.winnerId === 0 ? "#ff8f00" : state.winnerId === 1 ? "#ec407a" : "#ffca28";
    const winnerAvatar =
      state.winnerId === 0 ? getSkinSrc(0) : state.winnerId === 1 ? getSkinSrc(1) : "";
    const winnerName =
      state.winnerId === -1
        ? t("双倍吃货平局", "Cặp đôi ngang tài")
        : playerLabel(state.winnerId);

    const title =
      state.winnerId === -1
        ? t("🤝 两位吃货旗鼓相当，平局！", "🤝 Hòa nhau rồi!")
        : t(`🏆 ${playerLabel(state.winnerId)} 成为中越美食大赢家！`, `🏆 ${playerLabel(state.winnerId)} chiến thắng!`);
    const subtitle = t(
      `${state.gridMode} 中越美食翻翻乐 · 满桌美味通关`,
      `Lật Thẻ Ẩm Thực ${state.gridMode} · Hoàn thành`
    );
    const desc = t(
      `最终比分：噜噜 ${s0} 分（${state.pairs[0]} 对） vs ${p1Name} ${s1} 分（${state.pairs[1]} 对）${topStreak >= 2 ? `\n本局最高连对：×${topStreak}` : ""}\n满桌中越招牌美味都被你们品尝完啦！`,
      `Tỷ số: Lulu ${s0} (${state.pairs[0]} cặp) - ${p1Name} ${s1} (${state.pairs[1]} cặp)${topStreak >= 2 ? `\nChuỗi cao nhất: ×${topStreak}` : ""}`
    );

    celebrateVictory({ title, color: accentColor, intensity: "grand" });

    const openResultModal = () => {
      if (!state.active || state.matchGen !== myGen) return;
      ui.openModal({
        ribbon: t("🍜 中越美食翻翻乐结算", "🍜 Kết quả Lật Thẻ Ẩm Thực"),
        icon: state.winnerId === -1 ? "🍽️" : "👑",
        title,
        desc,
        celebrate: { color: accentColor, intensity: "normal" },
        buttons: [
          {
            text: t("🔄 再开一桌", "🔄 Chơi lại"),
            cls: "m-btn-green",
            onClick: () => {
              ui.closeModal();
              restartWithFirstTurn(state.gridMode, t("🍜 新一桌中越美食已上齐！", "🍜 Bàn ăn mới đã sẵn sàng!"));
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

    later(() => {
      if (!state.active || state.matchGen !== myGen) return;
      showUnifiedSettlement({
        container: dom.stage || document.getElementById("arcade-stage"),
        badge: state.winnerId === -1 ? "🍽️" : "👑",
        title,
        subtitle,
        winnerAvatar,
        winnerName,
        accentColor,
        stats: [
          { label: t("最终比分", "Tỷ số cuối"), value: `${s0} : ${s1}`, highlight: true },
          {
            label: t("配对美食", "Số cặp ghép"),
            value: `${tShort("噜噜", "Lulu")} ${state.pairs[0]} · ${p1Name} ${state.pairs[1]}`,
          },
          { label: t("最高连对", "Chuỗi cao nhất"), value: `×${topStreak}` },
        ],
        autoCloseMs: 2400,
        skipHint: t("轻点跳过查看结算", "Chạm để bỏ qua"),
        onClose: openResultModal,
      });
    }, 320);
  }

  // ==================== Core Flip & Pair Evaluation (Async-Safe for syncQueue) ====================
  async function flipCardAsync(idx, fromRemote = false, isAiMove = false) {
    if (!state.active || state.winnerId !== null) return;
    if (!fromRemote && state.busy) return;
    if (!fromRemote && !isAiMove && !canLocalAct()) {
      ui.showToast(t("还没轮到你翻牌哦～", "Chưa tới lượt bạn lật thẻ!"));
      return;
    }
    const card = state.cards[idx];
    if (!card || card.flipped || card.matched) return;
    if (state.openIndices.includes(idx)) return;

    card.flipped = true;
    state.openIndices.push(idx);
    state.hintedIndices = state.hintedIndices.filter((i) => i !== idx);
    rememberCardForAi(idx);
    sound.playMemoryFlip();

    const cardEl = getCardEl(idx);
    if (cardEl) {
      cardEl.classList.remove("flipping-close", "hint-glow", "mismatch", "mem-card-shake");
      cardEl.classList.add("flipped");
      if (!prefersReducedMotion()) {
        cardEl.classList.add("flipping-open");
        later(() => cardEl.classList.remove("flipping-open"), 480);
      }
    }

    if (!fromRemote && !isAiMove) {
      net.send({ gameType: "memory", eventType: "MEM_FLIP", idx });
    }

    if (state.openIndices.length < 2) {
      updateHud();
      if (state.vsAi && state.turn === 1 && state.openIndices.length === 1) {
        later(aiPickSecondCard, 620);
      }
      if (fromRemote) {
        const brief = syncQueue.hasPending() ? 80 : 150;
        await waitAnim(brief, { canFastForward: true, minFastMs: 60 });
      }
      return;
    }

    // Two cards opened -> evaluate pair with cancellable/fast-forwardable timing
    state.busy = true;
    pausePaceTimer();
    const [i1, i2] = state.openIndices;
    const c1 = state.cards[i1];
    const c2 = state.cards[i2];
    const el1 = getCardEl(i1);
    const el2 = getCardEl(i2);
    const myGen = state.matchGen;

    const runPairResolution = async () => {
      try {
        const fastStart = isFastForwardRequested();

        if (c1.dishId === c2.dishId) {
          // MATCH!
          const ok = await waitAnim(fastStart ? 130 : 320, { canFastForward: true, minFastMs: 110 });
          if (!ok || !state.active || state.matchGen !== myGen) return;

          const actor = state.turn;
          c1.matched = true;
          c2.matched = true;
          c1.owner = actor;
          c2.owner = actor;
          state.streaks[actor] += 1;
          if (state.streaks[actor] > state.maxStreaks[actor]) {
            state.maxStreaks[actor] = state.streaks[actor];
          }
          state.pairs[actor] += 1;
          const pts = calcMemoryMatchPoints(state.streaks[actor]);
          state.scores[actor] += pts;
          state.collected[actor].push(c1.dishId);
          state.openIndices = [];

          const dish = MEM_DISHES[c1.dishId];
          const col = actor === 0 ? "#ff9800" : "#ec407a";
          sound.playMemoryMatch(state.streaks[actor]);

          // Read bounding rects BEFORE adding FX nodes to avoid read-after-write layout thrash
          const fxMetrics = captureMatchFxMetrics(el1, el2, actor);
          const ownCls = actor === 0 ? "own-p0" : "own-p1";

          if (el1) {
            el1.classList.remove("flipping-open");
            el1.classList.add("matched", ownCls, "just-matched");
            later(() => el1.classList.remove("just-matched"), 760);
          }
          if (el2) {
            el2.classList.remove("flipping-open");
            el2.classList.add("matched", ownCls, "just-matched");
            later(() => el2.classList.remove("just-matched"), 760);
          }

          triggerMatchStarlightFx(fxMetrics, col, pts, state.streaks[actor], actor);
          showGourmetBanner(dish, pts, state.streaks[actor]);
          updateComboBadge(state.streaks[actor], pts, { animate: true });
          checkEndgameSprint(false);
          updateHud();

          state.busy = false;
          if (state.cards.every((c) => c.matched)) {
            finishGame();
          } else {
            resetPaceTimer();
            if (state.vsAi && state.turn === 1) {
              later(aiTakeTurn, 780);
            }
          }
        } else {
          // MISMATCH -> brief peek, elastic head-shake, smooth 3D flip back & switch turn!
          const ok1 = await waitAnim(fastStart ? 120 : 340, { canFastForward: true, minFastMs: 100 });
          if (!ok1 || !state.active || state.matchGen !== myGen) return;

          if (el1) el1.classList.add("mismatch", "mem-card-shake");
          if (el2) el2.classList.add("mismatch", "mem-card-shake");
          sound.playMemoryMismatch();

          const fastMid = isFastForwardRequested();
          const ok2 = await waitAnim(fastMid ? 180 : 580, { canFastForward: true, minFastMs: 150 });
          if (!ok2 || !state.active || state.matchGen !== myGen) return;

          const prevStreak = state.streaks[state.turn] || 0;
          c1.flipped = false;
          c2.flipped = false;
          if (el1) {
            el1.classList.remove("flipped", "mismatch", "mem-card-shake", "flipping-open");
            if (!prefersReducedMotion()) {
              el1.classList.add("flipping-close");
              later(() => el1.classList.remove("flipping-close"), 400);
            }
          }
          if (el2) {
            el2.classList.remove("flipped", "mismatch", "mem-card-shake", "flipping-open");
            if (!prefersReducedMotion()) {
              el2.classList.add("flipping-close");
              later(() => el2.classList.remove("flipping-close"), 400);
            }
          }

          state.streaks[state.turn] = 0;
          state.openIndices = [];
          state.turn = 1 - state.turn;
          state.busy = false;
          if (prevStreak >= 1) {
            fadeOutComboBadge();
          }
          resetPaceTimer();
          updateHud();

          if (state.vsAi && state.turn === 1) {
            later(aiTakeTurn, 660);
          }
        }
      } finally {
        if (state.matchGen === myGen) {
          state.busy = false;
        }
      }
    };

    const p = runPairResolution();
    activeBusyPromise = p;
    p.finally(() => {
      if (activeBusyPromise === p) activeBusyPromise = null;
    });
    await p;
  }

  function flipCard(idx, fromRemote = false, isAiMove = false) {
    void flipCardAsync(idx, fromRemote, isAiMove);
  }

  function useHintAction(fromRemote = false) {
    if (!state.active || state.winnerId !== null || state.busy) return;
    if (!fromRemote && !canLocalAct()) {
      ui.showToast(t("轮到你时才能使用偷看道具哦～", "Chỉ dùng gợi ý vào lượt bạn!"));
      return;
    }
    const actor = state.turn;
    if ((state.hintsLeft[actor] || 0) <= 0) {
      ui.showToast(t("本局偷看次数已用完啦～", "Bạn đã hết lượt gợi ý!"));
      return;
    }

    const byDish = new Map();
    state.cards.forEach((c, idx) => {
      if (c.matched) return;
      if (!byDish.has(c.dishId)) byDish.set(c.dishId, []);
      byDish.get(c.dishId).push(idx);
    });
    const availPairs = [...byDish.values()].filter((arr) => arr.length >= 2);
    if (!availPairs.length) return;
    const chosen = availPairs[Math.floor(Math.random() * availPairs.length)];

    state.hintsLeft[actor] -= 1;
    state.hintedIndices = chosen;
    sound.playSweet();
    updateHud();

    if (!fromRemote) {
      net.send({ gameType: "memory", eventType: "MEM_HINT", indices: chosen, actor });
    }
    applyHintHighlight(chosen);
  }

  function applyHintHighlight(indices) {
    // Batch reads before DOM writes
    const targets = indices
      .map((i) => {
        const el = getCardEl(i);
        return el ? { el, rect: el.getBoundingClientRect() } : null;
      })
      .filter(Boolean);

    targets.forEach(({ el, rect }) => {
      el.classList.add("hint-glow");
      spawnStarBurstAt(rect.left + rect.width / 2, rect.top + rect.height / 2, "#ffeb3b", 6);
    });
    ui.showToast(t("✨ 金色微光已标出一对隐藏美食！快翻开它们～", "✨ Ánh vàng đã chỉ ra 1 cặp món ăn!"));
    later(() => {
      indices.forEach((i) => {
        const el = getCardEl(i);
        if (el) el.classList.remove("hint-glow");
      });
    }, 2400);
  }

  function aiFindKnownPair() {
    for (const [, set] of state.aiMemory.entries()) {
      const live = [...set].filter((i) => state.cards[i] && !state.cards[i].matched && !state.cards[i].flipped);
      if (live.length >= 2) return [live[0], live[1]];
    }
    return null;
  }

  function aiTakeTurn() {
    if (!state.active || state.winnerId !== null || state.turn !== 1 || state.busy) return;
    const known = aiFindKnownPair();
    if (known && Math.random() < 0.82) {
      flipCard(known[0], false, true);
      return;
    }
    const closed = state.cards.map((c, i) => (!c.matched && !c.flipped ? i : -1)).filter((i) => i >= 0);
    if (!closed.length) return;
    const pick = closed[Math.floor(Math.random() * closed.length)];
    flipCard(pick, false, true);
  }

  function aiPickSecondCard() {
    if (!state.active || state.winnerId !== null || state.turn !== 1 || state.busy) return;
    const firstIdx = state.openIndices[0];
    if (firstIdx === undefined) return;
    const firstDish = state.cards[firstIdx].dishId;
    const seen = state.aiMemory.get(firstDish);
    if (seen) {
      const matchIdx = [...seen].find(
        (i) => i !== firstIdx && state.cards[i] && !state.cards[i].matched && !state.cards[i].flipped
      );
      if (matchIdx !== undefined && Math.random() < 0.85) {
        flipCard(matchIdx, false, true);
        return;
      }
    }
    const closed = state.cards.map((c, i) => (!c.matched && !c.flipped ? i : -1)).filter((i) => i >= 0);
    if (!closed.length) return;
    const pick = closed[Math.floor(Math.random() * closed.length)];
    flipCard(pick, false, true);
  }

  // ==================== DOM Mounting & Incremental HUD ====================
  function mountDOM() {
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    stage.innerHTML = `
      <div id="mem-fx-layer" class="mem-fx-layer" aria-hidden="true"></div>
      <div id="mem-header" class="arc-header">
        <div id="mem-seat-0" class="arc-seat mem-seat">
          <img id="mem-avatar-0" src="${getSkinSrc(0)}" alt="${tShort("噜噜", "Lulu")}" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">🧡 <span id="mem-name-0">${tShort("噜噜", "Lulu")}</span> · <b id="mem-score-0">0</b></div>
            <div id="mem-bento-0" class="mem-bento-row"></div>
          </div>
        </div>
        <div id="mem-seat-1" class="arc-seat mem-seat">
          <img id="mem-avatar-1" src="${getSkinSrc(1)}" alt="${playerLabel(1)}" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">💖 <span id="mem-name-1">${playerLabel(1)}</span> · <b id="mem-score-1">0</b></div>
            <div id="mem-bento-1" class="mem-bento-row"></div>
          </div>
        </div>
      </div>
      <div id="mem-status" class="arc-status-pill" role="status" aria-live="polite"></div>
      <div id="mem-tempo-strip" class="mem-tempo-strip pace-calm">
        <div class="mem-tempo-top">
          <div class="mem-tempo-left">
            <span id="mem-tempo-label" class="mem-tempo-label">${tShort("⏱️ 回合专注节奏", "⏱️ Nhịp độ tập trung")}</span>
            <span id="mem-sprint-badge" class="mem-sprint-badge" aria-hidden="true"></span>
          </div>
          <div class="mem-tempo-right">
            <div id="mem-combo-badge" class="mem-combo-badge" aria-hidden="true"></div>
            <span id="mem-tempo-sec" class="mem-tempo-sec">10s</span>
          </div>
        </div>
        <div class="mem-tempo-track" aria-hidden="true">
          <div id="mem-tempo-fill" class="mem-tempo-fill"></div>
          <div class="mem-tempo-glint"></div>
        </div>
      </div>
      <div id="mem-table-wrap" class="mem-table-wrap">
        <div id="mem-banner" class="mem-banner" role="status" aria-live="polite"></div>
        <div id="mem-grid" class="mem-grid"></div>
      </div>
      <div class="arc-footer">
        <button type="button" id="mem-hint-btn" class="arc-btn m-btn-gold">${tShort("✨ 偷看(1)", "✨ Gợi ý(1)")}</button>
        <button type="button" id="mem-mode-btn" class="arc-btn m-btn-teal">${tShort("🍽️ 切 4×6", "🍽️ Bàn 4×6")}</button>
        <button type="button" id="mem-restart-btn" class="arc-btn arc-btn-sm m-btn-gray" aria-label="${t("重新洗牌开始", "Xáo bài chơi lại")}">🔄</button>
        <button type="button" id="mem-chat-btn" class="arc-btn arc-btn-sm m-btn-pink" aria-label="${t("双语快捷喊话", "Tin nhắn nhanh song ngữ")}">💬</button>
      </div>
    `;

    dom.stage = stage;
    dom.fxLayer = document.getElementById("mem-fx-layer");
    dom.header = document.getElementById("mem-header");
    dom.seats = [document.getElementById("mem-seat-0"), document.getElementById("mem-seat-1")];
    dom.avatars = [document.getElementById("mem-avatar-0"), document.getElementById("mem-avatar-1")];
    dom.names = [document.getElementById("mem-name-0"), document.getElementById("mem-name-1")];
    dom.scores = [document.getElementById("mem-score-0"), document.getElementById("mem-score-1")];
    dom.bentos = [document.getElementById("mem-bento-0"), document.getElementById("mem-bento-1")];
    dom.bentoCounts = [0, 0];
    dom.status = document.getElementById("mem-status");
    dom.tempoStrip = document.getElementById("mem-tempo-strip");
    dom.tempoLabel = document.getElementById("mem-tempo-label");
    dom.tempoSec = document.getElementById("mem-tempo-sec");
    dom.tempoFill = document.getElementById("mem-tempo-fill");
    dom.sprintBadge = document.getElementById("mem-sprint-badge");
    dom.comboBadge = document.getElementById("mem-combo-badge");
    dom.tableWrap = document.getElementById("mem-table-wrap");
    dom.banner = document.getElementById("mem-banner");
    dom.grid = document.getElementById("mem-grid");
    dom.hintBtn = document.getElementById("mem-hint-btn");
    dom.modeBtn = document.getElementById("mem-mode-btn");
    dom.restartBtn = document.getElementById("mem-restart-btn");
    dom.chatBtn = document.getElementById("mem-chat-btn");
    dom.cardEls = [];

    // Apply rich Colab night-market backdrop
    const bgSrc = getArcadeImgSrc("bg_memory");
    if (dom.tableWrap && bgSrc) {
      dom.tableWrap.style.backgroundImage = `linear-gradient(rgba(36, 16, 8, 0.28), rgba(36, 16, 8, 0.35)), url("${bgSrc}")`;
    }

    if (dom.hintBtn) dom.hintBtn.onclick = () => useHintAction(false);
    if (dom.modeBtn) {
      dom.modeBtn.onclick = () => {
        if (net.mode === "online" && net.role !== 0) {
          ui.showToast(t("请由房主噜噜切换棋盘大小哦～", "Chủ phòng Lulu mới đổi kích thước bàn được!"));
          return;
        }
        const nextMode = state.gridMode === "4x4" ? "4x6" : "4x4";
        restartWithFirstTurn(nextMode, t(`🍽️ 已切换为 ${nextMode} 美食盛宴！`, `🍽️ Đã đổi bàn ${nextMode}!`));
      };
    }
    if (dom.restartBtn) {
      dom.restartBtn.onclick = () => {
        if (net.mode === "online" && net.role !== 0) {
          ui.showToast(t("请由房主噜噜重开新一桌哦～", "Chủ phòng Lulu mới tạo bàn mới được!"));
          return;
        }
        restartWithFirstTurn(state.gridMode, t("🍜 重新洗牌上菜！", "🍜 Đã xáo bài mới!"));
      };
    }
    if (dom.chatBtn) dom.chatBtn.onclick = () => window.app?.openQuickChatModal();
  }

  function renderGrid() {
    const gridEl = dom.grid || document.getElementById("mem-grid");
    if (!gridEl) return;
    gridEl.className = `mem-grid ${state.gridMode === "4x6" ? "grid-4x6" : "grid-4x4"}`;
    const backSrc = getArcadeImgSrc("food_card_back");
    const doDeal = state.dealAnim && !prefersReducedMotion();
    state.dealAnim = false;

    gridEl.innerHTML = state.cards
      .map((c, idx) => {
        const dish = MEM_DISHES[c.dishId] || MEM_DISHES[0];
        const foodSrc = getArcadeImgSrc(dish.img);
        const cls =
          `mem-card${c.flipped || c.matched ? " flipped" : ""}` +
          `${c.matched ? ` matched ${c.owner === 0 ? "own-p0" : "own-p1"}` : ""}` +
          `${doDeal ? " deal-in" : ""}`;
        const dishLabel = tShort(dish.zh, dish.vi);
        const cardAria =
          c.flipped || c.matched
            ? dishLabel
            : tShort(`翻开第 ${idx + 1} 张美食卡`, `Lật thẻ số ${idx + 1}`);
        return `
          <button type="button" class="${cls}" data-idx="${idx}" aria-label="${cardAria}" style="--deal-delay:${idx * 28}ms">
            <div class="mem-card-inner">
              <div class="mem-face mem-back">
                <img src="${backSrc}" alt="${tShort("美食卡背面", "Mặt sau thẻ")}" draggable="false" />
                <span class="mem-back-shine" aria-hidden="true"></span>
              </div>
              <div class="mem-face mem-front">
                <img src="${foodSrc}" alt="${dishLabel}" draggable="false" />
                <span class="mem-card-sheen" aria-hidden="true"></span>
                <span class="mem-match-badge" aria-hidden="true">★</span>
                <div class="mem-dish-label">${dish.origin} ${dishLabel}</div>
              </div>
            </div>
          </button>
        `;
      })
      .join("");

    dom.cardEls = Array.from(gridEl.querySelectorAll(".mem-card"));
    dom.cardEls.forEach((btn) => {
      btn.onclick = () => flipCard(Number(btn.dataset.idx), false, false);
    });
  }

  function updateSeatHud(pid) {
    const seatEl = dom.seats[pid];
    const avatarEl = dom.avatars[pid];
    const nameEl = dom.names[pid];
    const scoreEl = dom.scores[pid];
    const bentoEl = dom.bentos[pid];
    if (!seatEl) return;

    const isActive = state.turn === pid && state.winnerId === null;
    seatEl.classList.toggle("active", isActive);

    const pName = playerLabel(pid);
    if (nameEl && nameEl.textContent !== pName) nameEl.textContent = pName;

    const skinSrc = getSkinSrc(pid);
    if (avatarEl) {
      if (avatarEl.getAttribute("src") !== skinSrc) avatarEl.setAttribute("src", skinSrc);
      if (avatarEl.alt !== pName) avatarEl.alt = pName;
    }

    const scoreStr = String(state.scores[pid]);
    if (scoreEl && scoreEl.textContent !== scoreStr) scoreEl.textContent = scoreStr;

    if (bentoEl) {
      const list = state.collected[pid];
      const items = list.slice(-5);
      if (!items.length) {
        const emptyTxt = tShort("等待开吃…", "Chưa có món");
        const existingEmpty = bentoEl.querySelector(".mem-bento-empty");
        if (!existingEmpty || existingEmpty.textContent !== emptyTxt) {
          bentoEl.innerHTML = `<span class="mem-bento-empty">${emptyTxt}</span>`;
        }
        dom.bentoCounts[pid] = 0;
      } else {
        const addedNew = list.length > dom.bentoCounts[pid];
        dom.bentoCounts[pid] = list.length;
        bentoEl.innerHTML = items
          .map((dId, i) => {
            const isNewest = addedNew && i === items.length - 1;
            return `<span class="mem-bento-ico${isNewest ? " bento-new" : ""}">${MEM_DISHES[dId]?.emoji || "🍜"}</span>`;
          })
          .join("");
      }
    }
  }

  function updateHud() {
    if (!state.active) return;

    if (dom.restartBtn) dom.restartBtn.setAttribute("aria-label", t("重新洗牌开始", "Xáo bài chơi lại"));
    if (dom.chatBtn) dom.chatBtn.setAttribute("aria-label", t("双语快捷喊话", "Tin nhắn nhanh song ngữ"));

    // Keep card labels & accessible names synchronized when language switches live
    dom.cardEls.forEach((btn, idx) => {
      const card = state.cards[idx];
      if (!card) return;
      const dish = MEM_DISHES[card.dishId] || MEM_DISHES[0];
      const dishLabel = tShort(dish.zh, dish.vi);
      const nextAria =
        card.flipped || card.matched
          ? dishLabel
          : tShort(`翻开第 ${idx + 1} 张美食卡`, `Lật thẻ số ${idx + 1}`);
      if (btn.getAttribute("aria-label") !== nextAria) btn.setAttribute("aria-label", nextAria);
      const lblEl = btn.querySelector(".mem-dish-label");
      const nextLbl = `${dish.origin} ${dishLabel}`;
      if (lblEl && lblEl.textContent !== nextLbl) lblEl.textContent = nextLbl;
      const frontImg = btn.querySelector(".mem-front img");
      if (frontImg && frontImg.alt !== dishLabel) frontImg.alt = dishLabel;
      const backImg = btn.querySelector(".mem-back img");
      const backAlt = tShort("美食卡背面", "Mặt sau thẻ");
      if (backImg && backImg.alt !== backAlt) backImg.alt = backAlt;
    });

    updateSeatHud(0);
    updateSeatHud(1);

    const totalPairs = state.cards.length / 2;
    const donePairs = state.pairs[0] + state.pairs[1];
    if (dom.status) {
      if (state.winnerId !== null) {
        dom.status.textContent =
          state.winnerId === -1
            ? t("🤝 平局！中越美食大满足！", "🤝 Hòa nhau!")
            : t(`🏆 ${playerLabel(state.winnerId)} 获胜！`, `🏆 ${playerLabel(state.winnerId)} chiến thắng!`);
      } else {
        const streakTxt = state.streaks[state.turn] >= 1 ? ` 🔥×${state.streaks[state.turn] + 1}` : "";
        dom.status.textContent = t(
          `🍜 轮到 ${playerLabel(state.turn)} 翻牌${streakTxt} · 进度 ${donePairs}/${totalPairs}`,
          `🍜 Lượt ${playerLabel(state.turn)}${streakTxt} · ${donePairs}/${totalPairs}`
        );
      }
    }

    // Keep live-language synchronized on combo badge, sprint badge & tempo label
    if (activeComboView.streak >= 1 && dom.comboBadge && dom.comboBadge.classList.contains("show")) {
      dom.comboBadge.innerHTML = formatComboContent(activeComboView.streak, activeComboView.pts);
    }
    if (dom.sprintBadge && dom.sprintBadge.classList.contains("show")) {
      dom.sprintBadge.textContent = t("⚡ 终局冲刺", "⚡ Nước rút");
    }
    refreshPaceLabels();

    const mySeat = net.mode === "online" && net.role >= 0 ? net.role : state.turn;
    if (dom.hintBtn) {
      const left = state.hintsLeft[mySeat] || 0;
      dom.hintBtn.disabled = left <= 0 || !canLocalAct();
      dom.hintBtn.textContent = tShort(`✨ 偷看(${left})`, `✨ Gợi ý(${left})`);
    }
    if (dom.modeBtn) {
      dom.modeBtn.textContent =
        state.gridMode === "4x4" ? tShort("🍽️ 切 4×6", "🍽️ Bàn 4×6") : tShort("🍽️ 切 4×4", "🍽️ Bàn 4×4");
    }
  }

  function setFirstTurn(pid, triggerAi = false) {
    state.turn = pid === 1 ? 1 : 0;
    updateHud();
    if (state.winnerId === null) resetPaceTimer();
    if (triggerAi && state.vsAi && state.turn === 1 && state.winnerId === null && state.openIndices.length === 0) {
      later(aiTakeTurn, 620);
    }
  }

  function restartWithFirstTurn(gridMode, toastMsg) {
    const pick = ui.pickFirstTurn ? ui.pickFirstTurn() : { mode: "lulu", winner: 0, duel: null };
    resetMatch(gridMode, state.vsAi, null, pick.winner);
    renderGrid();
    checkEndgameSprint(true);
    updateHud();
    resetPaceTimer();
    sendSync("MEM_INIT", { toast: toastMsg });
    if (ui.announceFirstTurn) {
      ui.announceFirstTurn(pick, {
        isAiSecond: state.vsAi,
        onApplyWinner: (w) => setFirstTurn(w, false),
        onConfirm: (w) => setFirstTurn(w, true),
      });
    } else if (state.vsAi && state.turn === 1) {
      later(aiTakeTurn, 720);
    }
  }

  function enter({ gridMode = "4x4", vsAi = false, firstPlayer = 0, deferAiStart = false } = {}) {
    state.active = true;
    resetMatch(gridMode, vsAi, null, firstPlayer);
    mountDOM();
    renderGrid();
    checkEndgameSprint(true);
    updateHud();
    resetPaceTimer();
    sound.playBgm("memory");
    sound.playMemoryFlip();
    if (net.mode === "online" && net.role === 0) sendSync("MEM_INIT");
    if (!deferAiStart && state.vsAi && state.turn === 1) {
      later(aiTakeTurn, 780);
    }
  }

  function enterAsGuest() {
    enter({ gridMode: "4x4", vsAi: false });
  }

  function exit() {
    state.active = false;
    state.matchGen += 1;
    dismissUnifiedSettlement();
    clearTimers();
    syncQueue.reset();
  }

  // ==================== Non-Blocking Online Message Queue ====================
  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "memory") return;
    const msgId = data._mid || null;

    if (data.eventType === "MEM_FLIP" && typeof data.idx === "number") {
      syncQueue.enqueue(
        async () => {
          if (!state.active) return;
          if (activeBusyPromise) {
            remoteWaitingCount += 1;
            try {
              if (typeof fastForwardBusy === "function") fastForwardBusy();
              await activeBusyPromise;
            } finally {
              remoteWaitingCount = Math.max(0, remoteWaitingCount - 1);
            }
          }
          if (!state.active) return;
          await flipCardAsync(data.idx, true, false);
        },
        { id: msgId }
      );
      return;
    }

    if (data.eventType === "MEM_HINT" && Array.isArray(data.indices)) {
      syncQueue.enqueue(
        async () => {
          if (!state.active) return;
          if (activeBusyPromise) {
            remoteWaitingCount += 1;
            try {
              if (typeof fastForwardBusy === "function") fastForwardBusy();
              await activeBusyPromise;
            } finally {
              remoteWaitingCount = Math.max(0, remoteWaitingCount - 1);
            }
          }
          if (!state.active) return;
          if (typeof data.actor === "number") {
            state.hintsLeft[data.actor] = Math.max(0, (state.hintsLeft[data.actor] || 1) - 1);
          }
          sound.playSweet();
          updateHud();
          applyHintHighlight(data.indices);
        },
        { id: msgId }
      );
      return;
    }

    if (
      data.eventType === "MEM_INIT" ||
      data.eventType === "SYNC_FULL" ||
      data.eventType === "MEM_SYNC"
    ) {
      const isCoalesce = data.eventType === "SYNC_FULL" || data.eventType === "MEM_SYNC";
      syncQueue.enqueue(
        async () => {
          if (!state.active) return;
          if (Array.isArray(data.cards)) {
            resetMatch(data.gridMode || "4x4", false, data.cards, data.turn || 0, {
              fromRemoteSync: true,
              playDealAnim: data.eventType === "MEM_INIT",
            });
            state.turn = data.turn || 0;
            if (Array.isArray(data.scores)) state.scores = [...data.scores];
            if (Array.isArray(data.pairs)) state.pairs = [...data.pairs];
            if (Array.isArray(data.streaks)) state.streaks = [...data.streaks];
            if (Array.isArray(data.collected)) {
              state.collected = [data.collected[0].slice(), data.collected[1].slice()];
            }
            if (Array.isArray(data.hintsLeft)) state.hintsLeft = [...data.hintsLeft];
            state.winnerId = typeof data.winnerId === "number" ? data.winnerId : null;
            state.openIndices = state.cards
              .map((c, idx) => (c.flipped && !c.matched ? idx : -1))
              .filter((idx) => idx >= 0);
            renderGrid();
            syncComboBadgeFromState();
            checkEndgameSprint(true);
            updateHud();
            if (state.winnerId === null) resetPaceTimer();
            else stopPaceLoop();
            if (data.extra?.toast) ui.showToast(data.extra.toast);
          }
        },
        {
          id: msgId,
          coalescingKey: isCoalesce ? "MEM_SYNC_FULL" : null,
        }
      );
    }
  }

  return {
    state,
    setFirstTurn,
    enter,
    enterAsGuest,
    exit,
    destroy: exit,
    render: updateHud,
    syncFull: () => sendSync("SYNC_FULL"),
    getSyncStats: () => syncQueue.getStats(),
    handleRemoteMessage,
  };
}
