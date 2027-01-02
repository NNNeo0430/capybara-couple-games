// Upgraded Monopoly Engine:
// - 30 Pure In-Game Bilingual Event Cards (zero real-world prompts!)
// - Bargain Dice Duel (50% rent discount vs +15% risk — pure game mechanic!)
// - Property Mortgage / Redeem rescue before bankruptcy
// - True Curved Airplane Flight (with Start salary + arrival landing trigger)
// - Synchronized Online Lucky Wheel, Cuddle Rain, Emotes/Bilingual Chat, and Game Over Modal
// - Complete Dice settle timing (no premature hide)

import { MAPS, REGIONS } from "../data/maps.js?v=18";
import { ITEM_DEFS, ITEM_KEYS, WEATHER_EVENTS, WHEEL_SLICES, EVENT_CARDS } from "../data/events.js?v=18";
import {
  calcTileRent,
  calcBuyPrice,
  calcUpgradePrice,
  calcMortgageValue,
  calcRedeemCost,
  calcTotalAssets,
  hasRegionMonopoly,
  evaluateMonopolyWinner,
} from "../core/rules.js?v=18";
import { t, tShort, getLangMode, prefersReducedMotion } from "../i18n.js?v=18";
import { createAnimationSyncQueue } from "../core/sync_queue.js?v=18";
import { sound } from "../audio.js?v=18";
import { net } from "../network.js?v=18";
import { activeSkins, setSkin, getSkinSrc, ensureMapAssetsLoaded } from "../skins.js?v=18";
import { BoardRenderer } from "./renderer.js?v=18";

const DICE_ROTATIONS = {
  1: "rotateX(0deg) rotateY(0deg)",
  2: "rotateX(0deg) rotateY(-90deg)",
  3: "rotateX(0deg) rotateY(180deg)",
  4: "rotateX(0deg) rotateY(90deg)",
  5: "rotateX(-90deg) rotateY(0deg)",
  6: "rotateX(90deg) rotateY(0deg)",
};

export function createMonopolyEngine(ui) {
  const state = {
    active: false,
    mapKey: "cn",
    winMode: "bankrupt", // bankrupt | rounds25 | target40k
    firstTurn: 0,
    turn: 0,
    round: 1,
    hasMovedOnce: false,
    cuddleDoneThisTurn: false,
    extraTurnPending: false,
    isAnimating: false,
    placingRoadblock: false,
    resultRecorded: false,
    players: [
      { id: 0, nameZh: "噜噜", nameVi: "Lulu", color: "#ff8f00", money: 18000, pos: 0, visualPos: 0, hopHeight: 0, skipTurn: 0, items: [], doubleBuff: false, nextDiceForced: null },
      { id: 1, nameZh: "噜妹", nameVi: "Lumei", color: "#ec407a", money: 18000, pos: 0, visualPos: 0, hopHeight: 0, skipTurn: 0, items: [], doubleBuff: false, nextDiceForced: null },
    ],
    ownership: {},
    roadblocks: {},
    weatherIdx: 0,
    weatherTurnsLeft: 4,
    stats: { cuddles: 0, wheels: 0, itemsUsed: 0, duelsWon: 0 },
    particles: [],
    ambientParticles: [],
    camera: { x: 0, y: 0, zoom: 1.52, targetZoom: 1.52, manualMode: false, overviewMode: false, initialized: false },
  };

  const syncQueue = createAnimationSyncQueue({ maxQueue: 24 });
  let lastAnnouncedTurnKey = "";
  let diceSkipResolver = null;
  let settleSkipResolver = null;
  let wheelAngle = 0;
  let wheelSpinning = false;
  let wheelRafId = null;
  let cuddleSpawnTimer = null;
  let cuddleCountTimer = null;
  const cuddleRafs = new Set();
  const stepRafs = new Set();
  const pendingTimers = new Set();
  const pendingResolvers = new Set();
  let sessionGen = 0;
  let renderer = null;

  function scheduleTimer(fn, ms) {
    const gen = sessionGen;
    const id = setTimeout(() => {
      pendingTimers.delete(id);
      if (!state.active || gen !== sessionGen) return;
      fn();
    }, ms);
    pendingTimers.add(id);
    return id;
  }

  function waitMs(ms) {
    const gen = sessionGen;
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        pendingTimers.delete(id);
        pendingResolvers.delete(done);
        resolve(state.active && gen === sessionGen);
      };
      const id = setTimeout(done, ms);
      pendingTimers.add(id);
      pendingResolvers.add(done);
    });
  }

  function clearCuddleEffects() {
    if (cuddleSpawnTimer) { clearInterval(cuddleSpawnTimer); cuddleSpawnTimer = null; }
    if (cuddleCountTimer) { clearInterval(cuddleCountTimer); cuddleCountTimer = null; }
    cuddleRafs.forEach((rafId) => cancelAnimationFrame(rafId));
    cuddleRafs.clear();
    const overlay = document.getElementById("cuddle-overlay");
    if (overlay) overlay.classList.add("hidden");
    const arena = document.getElementById("cuddle-arena");
    if (arena) arena.innerHTML = "";
  }

  function hideDiceOverlay() {
    diceSkipResolver = null;
    const overlay = document.getElementById("dice-overlay");
    if (overlay) {
      overlay.classList.add("hidden");
      overlay.onclick = null;
    }
    const toss = document.getElementById("dice-toss-wrap");
    if (toss) toss.classList.remove("tossing");
    const ring = document.getElementById("dice-land-ring");
    if (ring) ring.classList.remove("burst");
    const pop = document.getElementById("dice-result-pop");
    if (pop) pop.classList.remove("show");
    const cube = document.getElementById("cube-dice");
    if (cube) cube.classList.remove("rolling", "landed");
  }

  function hideSettleOverlay() {
    if (settleSkipResolver) {
      const r = settleSkipResolver;
      settleSkipResolver = null;
      r();
    }
    const ov = document.getElementById("mono-settle-overlay");
    if (ov) {
      ov.classList.add("hidden");
      ov.classList.remove("bankrupt");
      ov.innerHTML = "";
      ov.onclick = null;
    }
  }

  function clearMonoFxLayer() {
    const layer = document.getElementById("mono-fx-layer");
    if (layer) layer.innerHTML = "";
    const tb = document.getElementById("mono-turn-banner");
    if (tb) { tb.classList.add("hidden"); tb.classList.remove("show", "p2"); }
  }

  function cancelAllPending() {
    sessionGen += 1;
    pendingTimers.forEach((id) => clearTimeout(id));
    pendingTimers.clear();
    if (wheelRafId) { cancelAnimationFrame(wheelRafId); wheelRafId = null; }
    wheelSpinning = false;
    stepRafs.forEach((rafId) => cancelAnimationFrame(rafId));
    stepRafs.clear();
    clearCuddleEffects();
    hideDiceOverlay();
    hideSettleOverlay();
    clearMonoFxLayer();
    const resolvers = Array.from(pendingResolvers);
    pendingResolvers.clear();
    resolvers.forEach((fn) => fn());
    syncQueue.reset();
  }

  function enqueueRemote(fn, meta = {}) {
    const gen = sessionGen;
    return syncQueue.enqueue(
      async () => {
        if (!state.active || gen !== sessionGen) return;
        await fn();
      },
      {
        id: meta.id || null,
        coalescingKey: meta.coalescingKey || null,
        onError: (e) => console.error("[RemoteQueue]", e),
      }
    );
  }

  function getMapObj() { return MAPS[state.mapKey]; }
  function getCoords() { return MAPS[state.mapKey].coords; }
  function getWeather() { return WEATHER_EVENTS[state.weatherIdx] || WEATHER_EVENTS[0]; }
  function pName(p) { return p ? (getLangMode() === "vi" ? p.nameVi : p.nameZh) : ""; }
  function tileShort(tile) { return tile ? (getLangMode() === "vi" ? tile.vi : tile.zh) : ""; }

  function getRegionTiles(regionKey) {
    const out = [];
    getMapObj().tiles.forEach((tl, idx) => {
      if (tl.type === "city" && tl.region === regionKey) out.push(idx);
    });
    return out;
  }

  function hasRegionalMonopoly(ownerId, tileIdx) {
    return hasRegionMonopoly(getMapObj().tiles, state.ownership, ownerId, tileIdx);
  }

  function countMonopolies(ownerId) {
    const tiles = getMapObj().tiles;
    return Object.keys(REGIONS[state.mapKey]).filter((rk) =>
      hasRegionMonopoly(tiles, state.ownership, ownerId, rk)
    ).length;
  }

  function getBuyPrice(tile) { return calcBuyPrice(tile, getWeather().buyMul); }
  function getUpgradePrice(tile) { return calcUpgradePrice(tile, getWeather().buyMul); }

  function getTileRent(tileIdx, own) {
    const tile = getMapObj().tiles[tileIdx];
    return calcTileRent(tile, own, {
      hasMonopoly: Boolean(own && !own.mortgaged && hasRegionalMonopoly(own.owner, tileIdx)),
      weatherRentMul: getWeather().rentMul,
    });
  }

  function getMortgageValue(tileIdx, own) {
    return calcMortgageValue(getMapObj().tiles[tileIdx], own);
  }

  function getRedeemCost(tileIdx, own) {
    return calcRedeemCost(getMapObj().tiles[tileIdx], own);
  }

  function getTotalAssets(playerId) {
    return calcTotalAssets(state.players[playerId], getMapObj().tiles, state.ownership);
  }

  function grantRandomItem(player) {
    if (player.items.length >= 4) return null;
    const key = ITEM_KEYS[Math.floor(Math.random() * ITEM_KEYS.length)];
    player.items.push(key);
    return ITEM_DEFS[key];
  }

  function seedAmbientParticles() {
    state.ambientParticles = [];
    for (let i = 0; i < 24; i++) {
      state.ambientParticles.push({
        x: Math.random(), y: Math.random(),
        size: 4 + Math.random() * 6,
        speedY: 0.001 + Math.random() * 0.0022,
        speedX: (Math.random() - 0.5) * 0.0012,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  function formatShortK(n) {
    if (Math.abs(n) >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    return String(n);
  }

  function floatDelta(tileIdx, delta) {
    if (!renderer || !delta) return;
    const c = getCoords()[tileIdx] || getCoords()[0];
    renderer.spawnFloatingText(c.x, c.y, delta > 0 ? `+${delta.toLocaleString()}` : `${delta.toLocaleString()}`, delta > 0 ? "#ffe066" : "#ff8a80");
  }

  function getPlayerCardPoint(playerId) {
    const card = document.getElementById(`card-p${playerId + 1}`);
    if (!card) return { x: window.innerWidth * (playerId === 0 ? 0.25 : 0.75), y: 74 };
    const r = card.getBoundingClientRect();
    return { x: r.left + r.width * 0.42, y: r.top + r.height * 0.52 };
  }

  function flashMoneyDelta(playerId, delta) {
    if (!delta) return;
    const moneyEl = document.getElementById(`money-p${playerId + 1}`)?.parentElement;
    if (moneyEl) {
      moneyEl.classList.remove("bump-gain", "bump-loss");
      void moneyEl.offsetWidth;
      moneyEl.classList.add(delta > 0 ? "bump-gain" : "bump-loss");
      scheduleTimer(() => moneyEl.classList.remove("bump-gain", "bump-loss"), 480);
    }
    const pill = document.getElementById(`delta-p${playerId + 1}`);
    if (pill) {
      pill.textContent = delta > 0 ? `+${delta.toLocaleString()}` : `${delta.toLocaleString()}`;
      pill.className = "money-delta-pill";
      void pill.offsetWidth;
      pill.classList.add(delta > 0 ? "show-gain" : "show-loss");
      scheduleTimer(() => { pill.className = "money-delta-pill"; }, 1300);
    }
  }

  function spawnCoinFlight({ from, to, count = 6, onArrive = null }) {
    if (!from || !to) {
      if (onArrive) onArrive();
      return;
    }
    const layer = document.getElementById("mono-fx-layer");
    if (!layer || prefersReducedMotion()) {
      if (onArrive) onArrive();
      return;
    }
    const n = Math.max(3, Math.min(9, count));
    for (let i = 0; i < n; i++) {
      const delay = i * 52;
      const coin = document.createElement("div");
      coin.className = "mono-coin-token";
      coin.textContent = "¥";
      const sx = from.x + (Math.random() - 0.5) * 18 - 12;
      const sy = from.y + (Math.random() - 0.5) * 14 - 12;
      const ex = to.x + (Math.random() - 0.5) * 18 - 12;
      const ey = to.y + (Math.random() - 0.5) * 14 - 12;
      const dx = ex - sx;
      const dy = ey - sy;
      const arcLift = -48 - Math.random() * 34;
      coin.style.left = `${sx}px`;
      coin.style.top = `${sy}px`;
      coin.style.opacity = "0";
      layer.appendChild(coin);

      const anim = coin.animate(
        [
          { transform: "translate(0px, 0px) scale(0.55) rotate(0deg)", opacity: 0.95 },
          { transform: `translate(${dx * 0.5}px, ${dy * 0.5 + arcLift}px) scale(1.12) rotate(220deg)`, opacity: 1, offset: 0.52 },
          { transform: `translate(${dx}px, ${dy}px) scale(0.7) rotate(420deg)`, opacity: 0.25 },
        ],
        { duration: 520, delay, easing: "cubic-bezier(0.22, 0.88, 0.36, 1)", fill: "forwards" }
      );
      anim.onfinish = () => {
        coin.remove();
        if (i === n - 1 && onArrive) onArrive();
      };
    }
  }

  function animateCashTransfer({ fromPlayerId = null, toPlayerId = null, tileIdx = 0, amount = 0 }) {
    if (!amount) return;
    const tilePt = renderer ? renderer.tileToClientPos(tileIdx) : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const absAmt = Math.abs(amount);
    const coins = absAmt >= 2000 ? 8 : absAmt >= 1000 ? 6 : 4;

    if (fromPlayerId !== null && toPlayerId !== null) {
      flashMoneyDelta(fromPlayerId, -absAmt);
      spawnCoinFlight({
        from: getPlayerCardPoint(fromPlayerId),
        to: getPlayerCardPoint(toPlayerId),
        count: coins,
        onArrive: () => flashMoneyDelta(toPlayerId, absAmt),
      });
    } else if (toPlayerId !== null) {
      spawnCoinFlight({
        from: tilePt,
        to: getPlayerCardPoint(toPlayerId),
        count: coins,
        onArrive: () => flashMoneyDelta(toPlayerId, absAmt),
      });
    } else if (fromPlayerId !== null) {
      flashMoneyDelta(fromPlayerId, -absAmt);
      spawnCoinFlight({
        from: getPlayerCardPoint(fromPlayerId),
        to: tilePt,
        count: coins,
      });
    }
  }

  function showTurnBanner(player) {
    if (!player || !state.active) return;
    const key = `${state.round}_${state.turn}`;
    if (key === lastAnnouncedTurnKey) return;
    lastAnnouncedTurnKey = key;
    const el = document.getElementById("mono-turn-banner");
    if (!el) return;
    el.textContent = t(
      `${player.id === 0 ? "🧡" : "💖"} 轮到 ${player.nameZh} 行动 · 第 ${state.round} 回合`,
      `${player.id === 0 ? "🧡" : "💖"} Lượt ${player.nameVi} · Vòng ${state.round}`
    );
    el.className = `mono-turn-banner${player.id === 1 ? " p2" : ""}`;
    void el.offsetWidth;
    el.classList.add("show");
    scheduleTimer(() => {
      el.classList.remove("show");
      el.classList.add("hidden");
    }, 880);
  }

  function initRenderer(canvas) {
    if (renderer) return renderer;
    renderer = new BoardRenderer(canvas, state, {
      getMapKey: () => state.mapKey,
      getWeather,
      hasMonopoly: hasRegionalMonopoly,
      getTileRent,
      getBuyPrice,
      onTileTap: (tileIdx) => {
        if (state.isAnimating) return;
        if (state.placingRoadblock) placeRoadblockOnTile(tileIdx);
        else openTileDeedModal(tileIdx);
      },
      onCameraChange: () => updateCameraButtonUI(),
    });
    return renderer;
  }

  function updateCameraButtonUI() {
    const btn = document.getElementById("btn-cam-toggle");
    if (!btn) return;
    const isFree = state.camera.manualMode || state.camera.overviewMode;
    btn.classList.toggle("follow-ready", isFree);
    btn.textContent = isFree ? tShort("🎯 跟随", "🎯 Theo") : tShort("🔍 全图", "🔍 Toàn");
  }

  function refreshHUD() {
    if (!state.active) return;
    const langMode = getLangMode();
    const badgeLabel = langMode === "vi" ? "Lượt" : "行动中";
    state.players.forEach((p, idx) => {
      const card = document.getElementById(`card-p${idx + 1}`);
      if (card) card.classList.toggle("active-turn", state.turn === idx);
      const b = document.getElementById(`badge-p${idx + 1}`);
      if (b) b.textContent = badgeLabel;
      const m = document.getElementById(`money-p${idx + 1}`);
      if (m) m.textContent = p.money.toLocaleString();
      const bf = document.getElementById(`buff-p${idx + 1}`);
      if (bf) bf.classList.toggle("show", !!p.doubleBuff);
      const count = Object.values(state.ownership).filter((o) => o.owner === idx).length;
      const monos = countMonopolies(idx);
      const pr = document.getElementById(`props-p${idx + 1}`);
      if (pr) pr.textContent = monos > 0 ? `${count}(✨${monos})` : `${count}${tShort("处", " ô")}`;
      const as = document.getElementById(`asset-p${idx + 1}`);
      if (as) as.textContent = formatShortK(getTotalAssets(idx));
    });

    const a0 = Math.max(1, getTotalAssets(0));
    const a1 = Math.max(1, getTotalAssets(1));
    const pct0 = Math.max(12, Math.min(88, Math.round((a0 / (a0 + a1)) * 100)));
    const bar0 = document.getElementById("asset-bar-p1");
    const bar1 = document.getElementById("asset-bar-p2");
    if (bar0 && bar1) {
      bar0.style.width = `${pct0}%`;
      bar1.style.width = `${100 - pct0}%`;
    }

    const wObj = getWeather();
    const wp = document.getElementById("weather-pill");
    if (wp) wp.textContent = `${wObj.icon} ${langMode === "vi" ? wObj.vi : wObj.zh} (${state.weatherTurnsLeft}${langMode === "vi" ? "L" : "轮"})`;
    updateCameraButtonUI();

    const rp = document.getElementById("round-pill");
    if (rp) {
      let roundText = langMode === "vi" ? `Vòng ${state.round}` : `第 ${state.round} 回合`;
      if (state.winMode === "rounds25") roundText = `⏱️ ${Math.min(state.round, 25)}/25 ${langMode === "vi" ? "vòng" : "轮"}`;
      else if (state.winMode === "target40k") roundText = `🏆 40k • R${state.round}`;
      rp.textContent = roundText;
    }

    const cur = state.players[state.turn];
    const isMyTurn = net.mode === "local" || net.role === state.turn;
    const bagPlayer = net.mode === "online" && net.role >= 0 ? state.players[net.role] : cur;
    const dot = document.getElementById("bag-count-dot");
    if (dot) dot.textContent = String(bagPlayer.items.length);

    const mainEl = document.getElementById("lbl-roll-main");
    const subEl = document.getElementById("lbl-roll-sub");
    if (mainEl && subEl) {
      if (cur.nextDiceForced && isMyTurn) {
        mainEl.textContent = tShort(`🎯 遥控 ${cur.nextDiceForced} 点`, `🎯 Khóa ${cur.nextDiceForced} nút`);
        subEl.textContent = t(`${cur.nameZh} 出发`, `${cur.nameVi} đi ngay`);
      } else if (langMode === "bilingual") {
        mainEl.textContent = isMyTurn ? `${cur.nameZh} 掷骰子` : `等待 ${cur.nameZh}`;
        subEl.textContent = isMyTurn ? `${cur.nameVi} • Tung xúc xắc` : `Chờ ${cur.nameVi}`;
      } else if (langMode === "zh") {
        mainEl.textContent = isMyTurn ? `${cur.nameZh} 掷骰子` : `等待 ${cur.nameZh}`;
        subEl.textContent = isMyTurn ? "点击掷骰子" : "对方思考中";
      } else {
        mainEl.textContent = isMyTurn ? `${cur.nameVi} Tung` : `Chờ ${cur.nameVi}`;
        subEl.textContent = isMyTurn ? "Bấm tung xúc xắc" : "Lượt đối phương";
      }
    }

    const btnRoll = document.getElementById("btn-roll");
    if (btnRoll) btnRoll.disabled = state.isAnimating || !isMyTurn || state.placingRoadblock;
    const btnBag = document.getElementById("btn-bag");
    if (btnBag) btnBag.disabled = state.isAnimating;

    const btnMap = document.getElementById("btn-map");
    if (btnMap) btnMap.textContent = state.mapKey === "cn" ? tShort("🇨🇳 中国图", "🇨🇳 TQ") : tShort("🇻🇳 越南图", "🇻🇳 VN");

    if (!state.hasMovedOnce && net.mode === "local") {
      const ticker = document.getElementById("log-ticker");
      if (ticker && cur) {
        ticker.textContent = t(
          `请${cur.nameZh}掷骰子 • 轻点城市查地契/抵押，双指自由缩放或点「🔍 全图」看全局！`,
          `Mời ${cur.nameVi} tung xúc xắc • Chạm ô xem đất, kéo 2 ngón phóng to!`
        );
      }
    }
    if (ui.onHudRefresh) ui.onHudRefresh();
  }

  function resetGameData({ mapKey = state.mapKey, winMode = state.winMode, firstPlayer = 0 } = {}) {
    cancelAllPending();
    state.mapKey = mapKey;
    state.winMode = winMode;
    state.ownership = {};
    state.roadblocks = {};
    state.firstTurn = firstPlayer === 1 ? 1 : 0;
    state.turn = state.firstTurn;
    lastAnnouncedTurnKey = "";
    state.round = 1;
    state.hasMovedOnce = false;
    state.cuddleDoneThisTurn = false;
    state.extraTurnPending = false;
    state.isAnimating = false;
    state.placingRoadblock = false;
    state.resultRecorded = false;
    state.weatherIdx = 0;
    state.weatherTurnsLeft = 4;
    state.stats = { cuddles: 0, wheels: 0, itemsUsed: 0, duelsWon: 0 };
    state.particles = [];
    state.camera.initialized = false;
    state.camera.manualMode = false;
    state.camera.overviewMode = false;
    const z = renderer ? renderer.getFollowZoom() : 1.52;
    state.camera.zoom = z;
    state.camera.targetZoom = z;
    const pb = document.getElementById("place-banner");
    if (pb) pb.classList.add("hidden");

    state.players.forEach((p) => {
      p.pos = 0; p.visualPos = 0; p.hopHeight = 0;
      p.money = 18000; p.skipTurn = 0;
      p.items = []; p.doubleBuff = false; p.nextDiceForced = null;
      grantRandomItem(p);
    });
    seedAmbientParticles();
  }

  function buildSnapshot(eventType, extra = {}) {
    return {
      gameType: "monopoly", eventType, extra,
      mapKey: state.mapKey, winMode: state.winMode,
      firstTurn: state.firstTurn,
      turn: state.turn, round: state.round,
      hasMovedOnce: state.hasMovedOnce,
      weatherIdx: state.weatherIdx, weatherTurnsLeft: state.weatherTurnsLeft,
      ownership: state.ownership, roadblocks: state.roadblocks, stats: state.stats,
      players: state.players.map((p) => ({
        id: p.id, money: p.money, pos: p.pos, skipTurn: p.skipTurn,
        skin: activeSkins[p.id], items: p.items,
        doubleBuff: p.doubleBuff, nextDiceForced: p.nextDiceForced,
      })),
    };
  }

  function syncOnline(eventType, extra = {}) {
    if (net.mode !== "online") return;
    net.send(buildSnapshot(eventType, extra));
  }

  function applySnapshotFields(data, { suppressToast = false } = {}) {
    if (data.mapKey && data.mapKey !== state.mapKey) {
      state.mapKey = data.mapKey;
      state.camera.initialized = false;
      sound.playBgm(state.mapKey);
    }
    if (data.winMode) state.winMode = data.winMode;
    if (typeof data.firstTurn === "number") state.firstTurn = data.firstTurn === 1 ? 1 : 0;
    if (typeof data.round === "number") state.round = data.round;
    if (typeof data.hasMovedOnce === "boolean") state.hasMovedOnce = data.hasMovedOnce;
    if (typeof data.weatherIdx === "number") state.weatherIdx = data.weatherIdx;
    if (typeof data.weatherTurnsLeft === "number") state.weatherTurnsLeft = data.weatherTurnsLeft;
    if (data.stats) state.stats = data.stats;
    if (typeof data.turn === "number") state.turn = data.turn;

    const prevOwn = state.ownership || {};
    state.ownership = data.ownership || {};
    Object.keys(state.ownership).forEach((idxStr) => {
      const idx = Number(idxStr);
      const cur = state.ownership[idx];
      const old = prevOwn[idx];
      if (!old || old.level !== cur.level || old.owner !== cur.owner) {
        if (renderer) renderer.triggerBuildPop(idx);
      }
    });
    state.roadblocks = data.roadblocks || {};

    let moved = false;
    (data.players || []).forEach((rp, idx) => {
      const lp = state.players[idx];
      if (!lp) return;
      if (lp.pos !== rp.pos) moved = true;
      const diff = rp.money - lp.money;
      lp.money = rp.money;
      lp.pos = rp.pos;
      lp.visualPos = rp.pos;
      lp.hopHeight = 0;
      lp.skipTurn = rp.skipTurn;
      lp.items = Array.isArray(rp.items) ? rp.items : [];
      lp.doubleBuff = !!rp.doubleBuff;
      lp.nextDiceForced = rp.nextDiceForced || null;
      if (diff !== 0 && data.eventType !== "SYNC_FULL") floatDelta(lp.pos, diff);
      if (rp.skin && rp.skin !== activeSkins[idx] && idx !== net.role) {
        setSkin(idx, rp.skin, { save: false });
      }
    });

    if (moved || data.eventType === "TURN_END") {
      if (renderer) renderer.resetCameraToFollow();
    }
    if (!suppressToast && data.extra && data.extra.toast) ui.showToast(data.extra.toast);
    refreshHUD();
  }

  async function animateStepBetween(actor, startIdx, nextIdx, totalTiles, stepIdx = 0, isFinal = false) {
    const gen = sessionGen;
    if (!state.active) return;
    sound.playMonopolyHop(stepIdx);
    const fast = prefersReducedMotion() || syncQueue.hasPending();
    const duration = fast ? 75 : 185;
    await new Promise((resolve) => {
      let t0 = null;
      let finished = false;
      let rafId = null;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(guard);
        pendingTimers.delete(guard);
        pendingResolvers.delete(done);
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          stepRafs.delete(rafId);
          rafId = null;
        }
        if (state.active && gen === sessionGen) {
          const landed = nextIdx % totalTiles;
          actor.pos = landed;
          actor.visualPos = landed;
          actor.hopHeight = 0;
          if (renderer) renderer.triggerTileRipple(landed, actor.color, { isFinal });
        }
        resolve();
      };
      const guard = setTimeout(done, duration + 180);
      pendingTimers.add(guard);
      pendingResolvers.add(done);
      function step(now) {
        if (rafId !== null) { stepRafs.delete(rafId); rafId = null; }
        if (finished || !state.active || gen !== sessionGen) { done(); return; }
        if (t0 === null) t0 = now;
        const p = Math.max(0, Math.min(1, (now - t0) / duration));
        actor.visualPos = startIdx + p;
        actor.hopHeight = Math.sin(p * Math.PI) * (isFinal ? 40 : 32);
        if (p < 1) {
          rafId = requestAnimationFrame(step);
          stepRafs.add(rafId);
        } else {
          done();
        }
      }
      rafId = requestAnimationFrame(step);
      stepRafs.add(rafId);
    });
  }

  async function showDiceAnimation(steps) {
    const gen = sessionGen;
    const overlay = document.getElementById("dice-overlay");
    const toss = document.getElementById("dice-toss-wrap");
    const ring = document.getElementById("dice-land-ring");
    const cube = document.getElementById("cube-dice");
    const pop = document.getElementById("dice-result-pop");
    if (!overlay || !cube || !pop || !state.active) return;

    const fast = prefersReducedMotion() || syncQueue.hasPending();
    let skipped = false;
    const waitSkippable = (ms) => {
      if (skipped || fast) return waitMs(Math.min(ms, 70));
      return new Promise((resolve) => {
        let settled = false;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          clearTimeout(tid);
          pendingTimers.delete(tid);
          pendingResolvers.delete(onCancel);
          if (diceSkipResolver === onSkip) diceSkipResolver = null;
          resolve(ok && state.active && gen === sessionGen);
        };
        const onSkip = () => { skipped = true; finish(true); };
        const onCancel = () => finish(false);
        diceSkipResolver = onSkip;
        const tid = setTimeout(() => finish(true), ms);
        pendingTimers.add(tid);
        pendingResolvers.add(onCancel);
      });
    };

    overlay.classList.remove("hidden");
    overlay.onclick = () => { if (diceSkipResolver) diceSkipResolver(); };
    pop.classList.remove("show");
    if (ring) ring.classList.remove("burst");
    if (toss) {
      toss.classList.remove("tossing");
      void toss.offsetWidth;
      if (!fast) toss.classList.add("tossing");
    }

    cube.style.transition = "none";
    cube.style.transform = "";
    cube.classList.remove("landed");
    cube.querySelectorAll(".cube-face.active-face").forEach((el) => el.classList.remove("active-face"));
    if (!fast) cube.classList.add("rolling");
    sound.playMonopolyDiceRoll();

    if (!(await waitSkippable(420)) || gen !== sessionGen) { hideDiceOverlay(); return; }
    cube.classList.remove("rolling");
    const winFace = cube.querySelector(`.face-${steps}`);
    if (winFace) winFace.classList.add("active-face");
    cube.style.transition = fast || skipped ? "transform 0.12s ease-out" : "transform 0.34s cubic-bezier(0.22, 1.28, 0.36, 1)";
    cube.style.transform = DICE_ROTATIONS[steps];

    if (!(await waitSkippable(240)) || gen !== sessionGen) { hideDiceOverlay(); return; }
    cube.classList.add("landed");
    if (ring && !fast) {
      ring.classList.remove("burst");
      void ring.offsetWidth;
      ring.classList.add("burst");
    }
    pop.textContent = `+${steps}`;
    pop.classList.add("show");
    sound.playMonopolyDiceLand(steps);

    if (!(await waitSkippable(340)) || gen !== sessionGen) { hideDiceOverlay(); return; }
    hideDiceOverlay();
  }

  async function handleRemoteMessage(data) {
    if (!data || data.gameType !== "monopoly") return;
    const msgId = data._mid || null;

    if (data.eventType === "DICE_ROLL" && data.extra) {
      const { actorId, steps, fromPos } = data.extra;
      enqueueRemote(async () => {
        const actor = state.players[actorId];
        if (!actor) return;
        state.isAnimating = true;
        state.hasMovedOnce = true;
        if (renderer) renderer.resetCameraToFollow();
        refreshHUD();
        if (typeof fromPos === "number") { actor.pos = fromPos; actor.visualPos = fromPos; }
        await showDiceAnimation(steps);
        const total = getCoords().length;
        for (let s = 0; s < steps; s++) {
          const sIdx = actor.pos;
          const nIdx = (sIdx + 1) % total;
          await animateStepBetween(actor, sIdx, nIdx, total, s, s === steps - 1);
          if (state.roadblocks[nIdx] !== undefined) {
            delete state.roadblocks[nIdx];
            if (renderer) renderer.spawnParticles(getCoords()[nIdx].x, getCoords()[nIdx].y, "🍊", 18);
            break;
          }
        }
        state.isAnimating = false;
        refreshHUD();
      }, { id: msgId });
      return;
    }

    if (data.eventType === "FLIGHT_ANIM" && data.extra) {
      const { actorId, fromIdx, toIdx } = data.extra;
      enqueueRemote(async () => {
        const actor = state.players[actorId];
        if (!actor || !renderer) return;
        sound.playPlane();
        await renderer.playFlightAnimation(actorId, fromIdx, toIdx, 820);
        actor.pos = toIdx; actor.visualPos = toIdx;
        renderer.triggerTileRipple(toIdx, actor.color, { isFinal: true });
        renderer.spawnParticles(getCoords()[toIdx].x, getCoords()[toIdx].y, "✈️", 16);
      }, { id: msgId });
      return;
    }

    if (data.eventType === "WHEEL_SPIN" && data.extra) {
      const { actorId, targetSliceIdx } = data.extra;
      enqueueRemote(async () => {
        const actor = state.players[actorId];
        if (actor) openLuckyWheelModal(actor, { readOnly: true, forcedSliceIdx: targetSliceIdx });
      }, { id: msgId });
      return;
    }

    if (data.eventType === "CUDDLE_START") {
      enqueueRemote(async () => { triggerCuddleEasterEgg(null, { isSpectatorSync: true }); }, { id: msgId });
      return;
    }

    if (data.eventType === "GAME_OVER") {
      enqueueRemote(async () => {
        applySnapshotFields(data, { suppressToast: false });
        const { winnerId, loserId, reasonZh, reasonVi, isBankrupt } = data.extra || {};
        if (typeof winnerId === "number" && typeof loserId === "number") {
          openWinnerVoucherModal(state.players[winnerId], state.players[loserId], reasonZh, reasonVi, { isBankrupt: !!isBankrupt });
        }
      }, { id: msgId });
      return;
    }

    if (data.eventType === "TURN_END") {
      enqueueRemote(async () => {
        const actorId = typeof data.turn === "number" ? 1 - data.turn : 0;
        const rp = (data.players || [])[actorId];
        const lp = state.players[actorId];
        if (rp && lp && lp.pos !== rp.pos) {
          const total = getCoords().length;
          const dist = (rp.pos - lp.pos + total) % total;
          if (dist > 0 && dist <= 6) {
            for (let k = 0; k < dist; k++) await animateStepBetween(lp, lp.pos, (lp.pos + 1) % total, total, k, k === dist - 1);
          }
        }
        applySnapshotFields(data, { suppressToast: false });
        showTurnBanner(state.players[state.turn]);
      }, { id: msgId });
      return;
    }

    enqueueRemote(
      async () => { applySnapshotFields(data, { suppressToast: false }); },
      { id: msgId, coalescingKey: data.eventType === "SYNC_FULL" ? "SYNC_FULL" : null }
    );
  }

  async function handleRollDice() {
    if (state.isAnimating || state.placingRoadblock || !state.active) return;
    if (net.mode === "online" && net.role !== state.turn) return;

    const player = state.players[state.turn];
    state.cuddleDoneThisTurn = false;
    state.extraTurnPending = false;

    if (player.skipTurn > 0) {
      player.skipTurn -= 1;
      const msg = t(`${player.nameZh} 在小黑屋休息一回合`, `${player.nameVi} nghỉ 1 lượt tại nhà tù`);
      ui.showToast(msg);
      endTurn(msg);
      return;
    }

    state.isAnimating = true;
    if (renderer) renderer.resetCameraToFollow();
    refreshHUD();

    let steps;
    if (player.nextDiceForced) { steps = player.nextDiceForced; player.nextDiceForced = null; }
    else steps = Math.floor(Math.random() * 6) + 1;

    const gen = sessionGen;
    if (net.mode === "online") syncOnline("DICE_ROLL", { actorId: state.turn, steps, fromPos: player.pos });

    await showDiceAnimation(steps);
    if (!state.active || gen !== sessionGen) return;
    await movePlayerSteps(player, steps);
  }

  async function movePlayerSteps(player, steps, { direction = 1 } = {}) {
    const gen = sessionGen;
    if (!state.active) return;
    if (renderer) renderer.resetCameraToFollow();
    state.hasMovedOnce = true;
    const coords = getCoords();
    const mapObj = getMapObj();
    const totalTiles = coords.length;

    for (let s = 0; s < steps; s++) {
      if (!state.active || gen !== sessionGen) return;
      const startIdx = player.pos;
      const nextIdx = (startIdx + direction + totalTiles) % totalTiles;

      if (direction === 1) {
        await animateStepBetween(player, startIdx, nextIdx, totalTiles, s, s === steps - 1);
      } else {
        sound.playMonopolyHop(s);
        await new Promise((resolve) => {
          let t0 = null;
          let finished = false;
          let rafId = null;
          const done = () => {
            if (finished) return;
            finished = true;
            clearTimeout(guard);
            pendingTimers.delete(guard);
            pendingResolvers.delete(done);
            if (rafId !== null) {
              cancelAnimationFrame(rafId);
              stepRafs.delete(rafId);
              rafId = null;
            }
            if (state.active && gen === sessionGen) {
              player.pos = nextIdx;
              player.visualPos = nextIdx;
              player.hopHeight = 0;
            }
            resolve();
          };
          const guard = setTimeout(done, 430);
          pendingTimers.add(guard);
          pendingResolvers.add(done);
          function backStep(now) {
            if (rafId !== null) { stepRafs.delete(rafId); rafId = null; }
            if (finished || !state.active || gen !== sessionGen) { done(); return; }
            if (t0 === null) t0 = now;
            const p = Math.max(0, Math.min(1, (now - t0) / 210));
            player.visualPos = startIdx - p;
            player.hopHeight = Math.sin(p * Math.PI) * 30;
            if (p < 1) {
              rafId = requestAnimationFrame(backStep);
              stepRafs.add(rafId);
            } else {
              done();
            }
          }
          rafId = requestAnimationFrame(backStep);
          stepRafs.add(rafId);
        });
      }

      if (!state.active || gen !== sessionGen) return;
      if (direction === 1 && nextIdx === 0) grantStartSalary(player);

      if (direction === 1 && state.roadblocks[nextIdx] !== undefined) {
        delete state.roadblocks[nextIdx];
        const tile = mapObj.tiles[nextIdx];
        if (renderer) renderer.spawnParticles(coords[nextIdx].x, coords[nextIdx].y, "🍊", 20);
        sound.playAlert();
        ui.showToast(t(`🍊 撞上橘子路障！${player.nameZh} 被拦停在【${tile.zh}】！`, `🍊 Dính rào chắn cam tại ${tile.vi}!`));
        if (!(await waitMs(380)) || gen !== sessionGen) return;
        break;
      }
    }

    if (!state.active || gen !== sessionGen) return;
    try { onLandTile(player); }
    catch (err) { console.error("onLandTile error:", err); finishTileResolution(player, "", 180); }
  }

  function grantStartSalary(player) {
    const wObj = getWeather();
    let salary = wObj.startSalary;
    if (player.doubleBuff) { salary *= 2; player.doubleBuff = false; }
    player.money += salary;
    let bonusZh = "";
    let bonusVi = "";
    if (wObj.id === "spring" || Math.random() < 0.5) {
      const gained = grantRandomItem(player);
      if (gained) {
        bonusZh = ` + 🎁${gained.zh}`;
        bonusVi = ` + 🎁${gained.vi}`;
      }
    }
    sound.playMonopolyCoin(true);
    const c = getCoords()[0];
    if (renderer) renderer.spawnParticles(c.x, c.y, "💰", 18);
    floatDelta(0, salary);
    animateCashTransfer({ toPlayerId: player.id, tileIdx: 0, amount: salary });
    ui.showToast(t(`${player.nameZh} 经过起点 +${salary.toLocaleString()}${bonusZh}！`, `${player.nameVi} qua Bắt đầu +${salary.toLocaleString()}${bonusVi}!`));
    refreshHUD();
  }

  async function flyPlayerToTile(player, targetIdx, { checkPassStart = true, triggerLanding = true } = {}) {
    const gen = sessionGen;
    if (!state.active) return;
    const fromIdx = player.pos;
    if (net.mode === "online") syncOnline("FLIGHT_ANIM", { actorId: player.id, fromIdx, toIdx: targetIdx });
    sound.playPlane();
    if (renderer) await renderer.playFlightAnimation(player.id, fromIdx, targetIdx, 920);
    if (!state.active || gen !== sessionGen) return;
    player.pos = targetIdx;
    player.visualPos = targetIdx;
    player.hopHeight = 0;
    if (renderer) {
      renderer.spawnParticles(getCoords()[targetIdx].x, getCoords()[targetIdx].y, "✈️", 18);
      renderer.resetCameraToFollow();
    }
    if (checkPassStart && targetIdx < fromIdx && targetIdx !== 0) grantStartSalary(player);
    refreshHUD();
    if (triggerLanding) {
      if (!(await waitMs(260)) || gen !== sessionGen) return;
      onLandTile(player);
    }
  }

  function finishTileResolution(player, toastMsg = "", delayMs = 0) {
    if (!state.active) return;
    const other = state.players[1 - player.id];
    if (state.hasMovedOnce && !state.cuddleDoneThisTurn && player.pos === other.pos) {
      state.cuddleDoneThisTurn = true;
      scheduleTimer(() => {
        if (net.mode === "online") syncOnline("CUDDLE_START");
        triggerCuddleEasterEgg(() => endTurn(toastMsg, 220));
      }, Math.max(180, delayMs));
      return;
    }
    endTurn(toastMsg, delayMs);
  }

  function openBargainDiceDuel(player, ownerPlayer, tile, baseRent, ownerDoubled) {
    const halfRent = Math.round(baseRent * 0.5);
    const highRent = Math.round(baseRent * 1.15);
    const pRoll = Math.floor(Math.random() * 6) + 1;
    const oRoll = Math.floor(Math.random() * 6) + 1;
    const won = pRoll >= oRoll;
    const finalRent = won ? halfRent : highRent;

    if (won) state.stats.duelsWon += 1;
    if (ownerDoubled) ownerPlayer.doubleBuff = false;

    const customEl = document.getElementById("modal-custom");
    customEl.innerHTML = `
      <div class="duel-arena">
        <div class="duel-box"><div class="duel-name">${pName(player)}</div><div class="duel-die ${won ? "win" : ""}">🎲 ${pRoll}</div></div>
        <div class="duel-vs">VS</div>
        <div class="duel-box"><div class="duel-name">${pName(ownerPlayer)}</div><div class="duel-die ${!won ? "win" : ""}">🎲 ${oRoll}</div></div>
      </div>
    `;
    sound.playDice();
    scheduleTimer(() => (won ? sound.playSweet() : sound.playAlert()), 250);

    ui.openModal({
      ribbon: t("🎲 租金砍价骰子对决", "🎲 Đấu Xúc Xắc Giảm Tiền Thuê"),
      icon: won ? "🎉" : "😅",
      title: won ? t("砍价成功！租金直接打 5 折！", "Thắng kèo! Giảm 50% tiền thuê!") : t("砍价失败，按 115% 支付租金", "Thua kèo, trả 115% tiền thuê"),
      desc: t(`你在【${tile.zh}】掷出 ${pRoll} 点，${ownerPlayer.nameZh} 掷出 ${oRoll} 点。`, `Bạn tung ${pRoll}, ${ownerPlayer.nameVi} tung ${oRoll} tại ${tile.vi}.`),
      price: `💸 ${baseRent.toLocaleString()} → ${finalRent.toLocaleString()}`,
      customHtmlReady: true,
      buttons: [{
        text: t("确认结算", "Xác nhận"),
        cls: won ? "m-btn-green" : "m-btn-gold",
        onClick: () => {
          player.money -= finalRent; ownerPlayer.money += finalRent;
          floatDelta(player.pos, -finalRent);
          sound.playMonopolyCoin(true);
          animateCashTransfer({ fromPlayerId: player.id, toPlayerId: ownerPlayer.id, tileIdx: player.pos, amount: finalRent });
          if (renderer) renderer.spawnParticles(getCoords()[player.pos].x, getCoords()[player.pos].y, won ? "🎉" : "💸", 16);
          const m = t(`🎲 砍价${won ? "成功(5折)" : "失败"}：${player.nameZh} 支付 ${finalRent.toLocaleString()} 金币`, `🎲 Đấu giảm giá ${won ? "thắng" : "thua"}: trả ${finalRent.toLocaleString()} xu`);
          ui.showToast(m); ui.closeModal();
          finishTileResolution(player, m, 200);
        },
      }],
    });
  }

  function onLandTile(player) {
    const mapObj = getMapObj();
    const coords = mapObj.coords;
    const tile = mapObj.tiles[player.pos];
    const coord = coords[player.pos];
    const wObj = getWeather();
    let lastMsg = "";

    if (tile.type === "city") {
      const own = state.ownership[player.pos];
      if (!own) {
        const buyCost = getBuyPrice(tile);
        const regInfo = REGIONS[state.mapKey][tile.region];
        if (player.money >= buyCost) {
          const discountTag = wObj.buyMul < 1 ? ` (${wObj.icon}${Math.round(wObj.buyMul * 100)}%)` : "";
          ui.openModal({
            ribbon: t(`发现新地标${regInfo ? ` • ${regInfo.zh}` : ""}`, `Khám phá địa danh${regInfo ? ` • ${regInfo.vi}` : ""}`),
            icon: tile.icon,
            title: t(tile.zh, tile.vi),
            desc: t(`属于【${regInfo ? regInfo.zh : ""}】区域！买下立刻插上你的水豚头像标记，集齐连片租金 ×1.5！`, `Thuộc khu ${regInfo ? regInfo.vi : ""}! Mua để gắn huy hiệu Capybara, đủ bộ khu tăng thuê ×1.5!`),
            price: `💰 ${buyCost.toLocaleString()}${discountTag}`,
            buttons: [
              {
                text: t("买下占地！", "Mua ngay"),
                cls: "m-btn-green",
                onClick: () => {
                  player.money -= buyCost;
                  state.ownership[player.pos] = { owner: player.id, level: 1, mortgaged: false };
                  sound.playMonopolyBuyBuild(1);
                  floatDelta(player.pos, -buyCost);
                  animateCashTransfer({ fromPlayerId: player.id, tileIdx: player.pos, amount: buyCost });
                  if (renderer) { renderer.triggerBuildPop(player.pos); renderer.triggerTileRipple(player.pos, player.color, { isFinal: true }); renderer.spawnParticles(coord.x, coord.y, player.id === 0 ? "🏠" : "🏡", 16); }
                  let m = t(`${player.nameZh} 买下并建起了【${tile.zh}】！`, `${player.nameVi} đã mua ${tile.vi}!`);
                  if (hasRegionalMonopoly(player.id, player.pos) && regInfo) {
                    sound.playSweet();
                    if (renderer) renderer.spawnParticles(coord.x, coord.y, "🌟", 22);
                    m = t(`✨ ${player.nameZh} 集齐【${regInfo.zh}】连片！该区租金 ×1.5！`, `✨ Đủ bộ khu ${regInfo.vi}! Tiền thuê ×1.5!`);
                  }
                  ui.showToast(m); ui.closeModal();
                  finishTileResolution(player, m, 180);
                },
              },
              { text: t("先不买", "Bỏ qua"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); finishTileResolution(player, "", 120); } },
            ],
          });
          return;
        }
        lastMsg = t(`金币不足，暂时买不起 ${tile.zh}`, `Không đủ xu mua ${tile.vi}`);
        ui.showToast(lastMsg);
      } else if (own.owner === player.id) {
        if (own.mortgaged) {
          const redeemCost = getRedeemCost(player.pos, own);
          if (player.money >= redeemCost) {
            ui.openModal({
              ribbon: t("🏦 赎回抵押地产", "🏦 Chuộc lại đất thế chấp"),
              icon: "🏦", title: t(tile.zh, tile.vi),
              desc: t("是否赎回这座城市恢复收租能力？", "Chuộc lại thành phố này để thu tiền thuê trở lại?"),
              price: `💰 ${redeemCost.toLocaleString()}`,
              buttons: [
                {
                  text: t("立刻赎回", "Chuộc lại"), cls: "m-btn-green",
                  onClick: () => {
                    player.money -= redeemCost; own.mortgaged = false;
                    sound.playMonopolyBuyBuild(own.level || 1); floatDelta(player.pos, -redeemCost);
                    animateCashTransfer({ fromPlayerId: player.id, tileIdx: player.pos, amount: redeemCost });
                    if (renderer) renderer.triggerBuildPop(player.pos);
                    const m = t(`${player.nameZh} 赎回了【${tile.zh}】！`, `${player.nameVi} đã chuộc lại ${tile.vi}!`);
                    ui.showToast(m); ui.closeModal();
                    finishTileResolution(player, m, 180);
                  },
                },
                { text: t("暂不赎回", "Để sau"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); finishTileResolution(player, "", 120); } },
              ],
            });
            return;
          }
        }
        const upCost = getUpgradePrice(tile);
        if (!own.mortgaged && own.level < 3 && player.money >= upCost) {
          const nextName = own.level === 1 ? t("Lv.2 双头徽章", "Cấp 2 (2 đầu)") : t("Lv.3 三头皇冠叠罗汉", "Cấp 3 (3 đầu Vương miện)");
          const discountTag = wObj.buyMul < 1 ? ` (${wObj.icon}${Math.round(wObj.buyMul * 100)}%)` : "";
          ui.openModal({
            ribbon: t(`升级加头 ★${own.level} → ★${own.level + 1}`, `Nâng cấp ★${own.level + 1}`),
            icon: own.level === 1 ? "✨" : "👑", title: t(tile.zh, tile.vi),
            desc: t(`回到自己的城市啦！升级为【${nextName}】，地图上多叠一个水豚头，过路费大幅飙升！`, `Nâng cấp thành ${nextName} để tăng mạnh tiền thuê!`),
            price: `🔨 ${upCost.toLocaleString()}${discountTag}`,
            buttons: [
              {
                text: t("升级加头！", "Nâng cấp"), cls: "m-btn-green",
                onClick: () => {
                  player.money -= upCost; own.level += 1;
                  sound.playMonopolyBuyBuild(own.level); floatDelta(player.pos, -upCost);
                  animateCashTransfer({ fromPlayerId: player.id, tileIdx: player.pos, amount: upCost });
                  if (renderer) { renderer.triggerBuildPop(player.pos); renderer.triggerTileRipple(player.pos, "#ffd54f", { isFinal: true }); renderer.spawnParticles(coord.x, coord.y, own.level === 3 ? "👑" : "✨", 20); }
                  const m = t(`${tile.zh} 建成 ${nextName}！`, `${tile.vi} lên cấp ★${own.level}!`);
                  ui.showToast(m); ui.closeModal();
                  finishTileResolution(player, m, 180);
                },
              },
              { text: t("下次再说", "Để sau"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); finishTileResolution(player, "", 120); } },
            ],
          });
          return;
        }
        lastMsg = t(`巡视自己的 ${tile.zh} (★${own.level})`, `Thăm ${tile.vi} (★${own.level})`);
        ui.showToast(lastMsg);
      } else if (own.mortgaged) {
        lastMsg = t(`${tile.zh} 处于银行抵押中，本次免过路费！`, `${tile.vi} đang thế chấp, miễn tiền thuê!`);
        ui.showToast(lastMsg);
      } else {
        const ownerPlayer = state.players[own.owner];
        let rent = getTileRent(player.pos, own);
        let ownerDoubled = false;
        if (ownerPlayer.doubleBuff) { rent *= 2; ownerDoubled = true; }

        const freeIdx = player.items.indexOf("freerent");
        const canDuel = rent >= 650;
        if (freeIdx !== -1 || canDuel) {
          const buttons = [];
          if (freeIdx !== -1) {
            buttons.push({
              text: t("🛡️ 免租护盾全免", "🛡️ Dùng khiên miễn thuê"), cls: "m-btn-green",
              onClick: () => {
                consumeItem(player, freeIdx);
                if (ownerDoubled) ownerPlayer.doubleBuff = false;
                sound.playSweet();
                if (renderer) renderer.spawnParticles(coord.x, coord.y, "🛡️", 18);
                const m = t(`${player.nameZh} 用免租护盾免除了 ${rent.toLocaleString()} 租金！`, `${player.nameVi} dùng Khiên miễn ${rent.toLocaleString()} xu!`);
                ui.showToast(m); ui.closeModal();
                finishTileResolution(player, m, 200);
              },
            });
          }
          if (canDuel) {
            buttons.push({
              text: t("🎲 骰子砍价(赢5折/输+15%)", "🎲 Đấu xúc xắc (Thắng -50%)"), cls: "m-btn-pink",
              onClick: () => { ui.closeModal(); openBargainDiceDuel(player, ownerPlayer, tile, rent, ownerDoubled); },
            });
          }
          buttons.push({
            text: t(`照常支付 ${rent.toLocaleString()}`, `Trả ${rent.toLocaleString()}`), cls: "m-btn-gray",
            onClick: () => {
              if (ownerDoubled) ownerPlayer.doubleBuff = false;
              player.money -= rent; ownerPlayer.money += rent;
              floatDelta(player.pos, -rent); sound.playMonopolyCoin(true);
              animateCashTransfer({ fromPlayerId: player.id, toPlayerId: ownerPlayer.id, tileIdx: player.pos, amount: rent });
              if (renderer) renderer.spawnParticles(coord.x, coord.y, "💸", 14);
              const m = t(`踩中 ${ownerPlayer.nameZh} 的 ${tile.zh}，付租 ${rent.toLocaleString()}`, `Trả ${rent.toLocaleString()} xu tại ${tile.vi}`);
              ui.showToast(m); ui.closeModal();
              finishTileResolution(player, m, 200);
            },
          });

          ui.openModal({
            ribbon: t("💸 踩中对方地标", "💸 Nộp tiền thuê"),
            icon: tile.icon,
            title: t(`${ownerPlayer.nameZh} 的 ${tile.zh} (★${own.level})`, `${tile.vi} của ${ownerPlayer.nameVi} (★${own.level})`),
            desc: t(`需支付过路费 ${rent.toLocaleString()} 金币${ownerDoubled ? "（含对方双倍卡）" : ""}。可以直接付款、用护盾，或发起【骰子砍价对决】！`, `Tiền thuê: ${rent.toLocaleString()} xu${ownerDoubled ? " (kèm Thẻ ×2)" : ""}. Trả ngay, dùng khiên hoặc đấu xúc xắc giảm 50%!`),
            price: `💸 ${rent.toLocaleString()}`,
            buttons,
          });
          return;
        }

        if (ownerDoubled) ownerPlayer.doubleBuff = false;
        player.money -= rent; ownerPlayer.money += rent;
        floatDelta(player.pos, -rent); sound.playMonopolyCoin(true);
        animateCashTransfer({ fromPlayerId: player.id, toPlayerId: ownerPlayer.id, tileIdx: player.pos, amount: rent });
        if (renderer) renderer.spawnParticles(coord.x, coord.y, "💸", 14);
        lastMsg = t(`踩中 ${ownerPlayer.nameZh} 的 ${tile.zh}，付租 ${rent.toLocaleString()}！`, `Trả ${rent.toLocaleString()} xu tại ${tile.vi}!`);
        ui.showToast(lastMsg);
      }
    } else if (tile.type === "fate") {
      openLuckyWheelModal(player); return;
    } else if (tile.type === "chance") {
      openEventCardModal(player, EVENT_CARDS[Math.floor(Math.random() * EVENT_CARDS.length)]); return;
    } else if (tile.type === "jail") {
      player.skipTurn = 1; sound.playAlert();
      lastMsg = t(`${player.nameZh} 误入小黑屋，下回合休息一次！`, `${player.nameVi} vào nhà tù, nghỉ 1 lượt!`);
      ui.showToast(lastMsg);
    } else if (tile.type === "shop") {
      openShopModal(player); return;
    } else if (tile.type === "flight") {
      const flyDist = Math.round(coords.length * 0.22);
      const target = (player.pos + flyDist) % coords.length;
      const targetTile = mapObj.tiles[target];
      ui.showToast(t(`✈️ 爱情航班起飞！直飞 ${flyDist} 格前往【${targetTile.zh}】！`, `✈️ Bay ${flyDist} ô tới ${targetTile.vi}!`));
      flyPlayerToTile(player, target, { checkPassStart: true, triggerLanding: true });
      return;
    } else if (tile.type === "park") {
      let bonus = wObj.parkBonus;
      if (player.doubleBuff) { bonus *= 2; player.doubleBuff = false; }
      player.money += bonus; floatDelta(player.pos, bonus); sound.playMonopolyCoin(true);
      animateCashTransfer({ toPlayerId: player.id, tileIdx: player.pos, amount: bonus });
      if (renderer) renderer.spawnParticles(coord.x, coord.y, "☕", 16);
      lastMsg = t(`在${tile.zh}放松休整，获得基金 +${bonus.toLocaleString()}！`, `Thư giãn tại ${tile.vi} +${bonus.toLocaleString()} xu!`);
      ui.showToast(lastMsg);
    }

    finishTileResolution(player, lastMsg, 520);
  }

  function openShopModal(player) {
    const coord = getCoords()[player.pos];
    const saleKey = ITEM_KEYS[Math.floor(Math.random() * ITEM_KEYS.length)];
    const saleItem = ITEM_DEFS[saleKey];
    const halfPrice = Math.round(saleItem.price * 0.5);
    const freeGained = grantRandomItem(player);
    const freeText = freeGained
      ? t(`🎁 进店免费获赠【${freeGained.icon}${freeGained.zh}】！`, `🎁 Tặng miễn phí ${freeGained.icon}${freeGained.vi}!`)
      : t(`💰 背包已满，贴心折现 +600 金币！`, `💰 Túi đầy, đổi thành +600 xu!`);
    if (!freeGained) { player.money += 600; floatDelta(player.pos, 600); }
    sound.playSweet();
    if (renderer) renderer.spawnParticles(coord.x, coord.y, "🛍️", 16);

    const canBuySale = player.items.length < 4 && player.money >= halfPrice;
    const buttons = [];
    if (canBuySale) {
      buttons.push({
        text: t(`5折抢购 ${saleItem.icon}${saleItem.zh} (${halfPrice})`, `Mua nửa giá ${saleItem.icon}${saleItem.vi} (${halfPrice})`),
        cls: "m-btn-gold",
        onClick: () => {
          player.money -= halfPrice; player.items.push(saleKey);
          floatDelta(player.pos, -halfPrice); sound.playCoin();
          const m = t(`${player.nameZh} 半价购入【${saleItem.zh}】！`, `${player.nameVi} mua nửa giá ${saleItem.vi}!`);
          ui.showToast(m); ui.closeModal();
          finishTileResolution(player, m, 200);
        },
      });
    }
    buttons.push({ text: t("收下离开", "Nhận ngay"), cls: "m-btn-green", onClick: () => { ui.closeModal(); finishTileResolution(player, freeText, 180); } });

    ui.openModal({
      ribbon: t("🛍️ 水豚道具铺", "🛍️ Tiệm Đạo Cụ"),
      icon: "🛍️", title: t("欢迎光临道具铺！", "Chào mừng đến Tiệm Thẻ!"),
      desc: freeText + (canBuySale ? `\n\n🔥 ${t(`今日 5 折特惠：${saleItem.icon}${saleItem.zh}（${saleItem.descZh}）`, `Giảm 50%: ${saleItem.icon}${saleItem.vi} (${saleItem.descVi})`)}` : ""),
      price: canBuySale ? tShort(`🔥 5折特惠 💰 ${halfPrice}`, `🔥 Giảm 50% 💰 ${halfPrice}`) : tShort("🎁 免费福利", "🎁 Quà miễn phí"),
      buttons,
    });
  }

  function openEventCardModal(player, card) {
    const coord = getCoords()[player.pos];
    let badgeText = tShort("✨ 惊喜事件", "✨ Sự kiện bất ngờ");
    let themeCls = "theme-special";
    if (card.moneyDelta) {
      badgeText = `${card.moneyDelta > 0 ? "+" : ""}${card.moneyDelta.toLocaleString()} 💰`;
      themeCls = card.moneyDelta > 0 ? "theme-good" : "theme-risk";
    } else if (card.transferFromOther) {
      badgeText = `+${card.transferFromOther.toLocaleString()} 🧧`;
      themeCls = "theme-good";
    } else if (card.bothMoneyDelta) {
      badgeText = tShort(`双方 +${card.bothMoneyDelta.toLocaleString()} 🎊`, `Cả hai +${card.bothMoneyDelta.toLocaleString()} 🎊`);
      themeCls = "theme-good";
    } else if (card.perOwnedTax) {
      badgeText = tShort("🏛️ 物业税收", "🏛️ Thuế đất");
      themeCls = "theme-risk";
    } else if (card.extraTurn) {
      badgeText = tShort("⚡ 额外连动", "⚡ Thêm 1 lượt");
      themeCls = "theme-good";
    } else if (card.moveForward) {
      badgeText = tShort(`🚄 前冲 +${card.moveForward} 格`, `🚄 Tiến +${card.moveForward} ô`);
      themeCls = "theme-good";
    } else if (card.moveBackward) {
      badgeText = tShort(`🦀 后退 ${card.moveBackward} 格`, `🦀 Lùi ${card.moveBackward} ô`);
      themeCls = "theme-risk";
    } else if (card.perOwnedBonus || card.tierDividend || card.underdogBonus || card.freeUpgradeOwned || card.giveItem || card.specificItem || card.activateDouble) {
      themeCls = "theme-good";
    }

    const langMode = getLangMode();
    const descText = langMode === "zh" ? card.descZh : langMode === "vi" ? card.descVi : `${card.descZh}\n🇻🇳 ${card.descVi}`;
    const cardTitle = t(card.titleZh, card.titleVi);
    const reduced = prefersReducedMotion();

    const customEl = document.getElementById("modal-custom");
    if (customEl) {
      customEl.innerHTML = `
        <div class="mono-flip-stage" id="mono-event-flip-stage" role="button" tabindex="0" aria-label="${t("点击翻转机会卡", "Chạm để lật thẻ cơ hội")}">
          <div class="mono-flip-card${reduced ? " flipped" : ""}" id="mono-event-flip-card">
            <div class="mono-card-face mono-card-back">
              <div class="mono-card-back-crest">💌</div>
              <div class="mono-card-back-label">${t("奇遇机会卡 • 翻开中…", "Thẻ Cơ Hội • Đang lật...")}</div>
            </div>
            <div class="mono-card-face mono-card-front ${themeCls}">
              <div class="mono-card-front-icon">${card.icon}</div>
              <div class="mono-card-front-title">${cardTitle}</div>
              <div class="mono-card-front-pill">${badgeText}</div>
              <div class="mono-card-front-desc">${descText}</div>
            </div>
          </div>
        </div>
      `;
    }

    sound.playMonopolyCardFlip();
    ui.openModal({
      ribbon: t("💌 奇遇事件卡", "💌 Thẻ Cơ Hội"),
      icon: "",
      title: "",
      desc: "",
      customHtmlReady: true,
      buttons: [{ text: t("执行效果", "Nhận ngay"), cls: "m-btn-pink", onClick: () => { ui.closeModal(); resolveEventCard(player, card, coord); } }],
    });

    const flipCard = () => {
      const el = document.getElementById("mono-event-flip-card");
      if (el && !el.classList.contains("flipped")) el.classList.add("flipped");
    };
    const stageEl = document.getElementById("mono-event-flip-stage");
    if (stageEl) stageEl.onclick = flipCard;
    if (!reduced) {
      scheduleTimer(flipCard, 200);
    }
  }

  function resolveEventCard(player, card, coord) {
    const other = state.players[1 - player.id];
    let msg = `${card.icon} ${tShort(card.titleZh, card.titleVi)}`;

    if (card.moneyDelta) {
      let delta = card.moneyDelta;
      if (delta > 0 && player.doubleBuff) { delta *= 2; player.doubleBuff = false; }
      player.money += delta; floatDelta(player.pos, delta);
      animateCashTransfer(delta > 0 ? { toPlayerId: player.id, tileIdx: player.pos, amount: delta } : { fromPlayerId: player.id, tileIdx: player.pos, amount: -delta });
    }
    if (card.bothMoneyDelta) {
      state.players[0].money += card.bothMoneyDelta; state.players[1].money += card.bothMoneyDelta;
      floatDelta(player.pos, card.bothMoneyDelta);
      animateCashTransfer({ toPlayerId: 0, tileIdx: player.pos, amount: card.bothMoneyDelta });
      animateCashTransfer({ toPlayerId: 1, tileIdx: player.pos, amount: card.bothMoneyDelta });
    }
    if (card.perOwnedBonus) {
      const ownedCnt = Object.values(state.ownership).filter((o) => o.owner === player.id && !o.mortgaged).length;
      let bonus = Math.max(card.minBonus || 0, ownedCnt * card.perOwnedBonus);
      if (player.doubleBuff) { bonus *= 2; player.doubleBuff = false; }
      player.money += bonus; floatDelta(player.pos, bonus); msg += ` (+${bonus.toLocaleString()})`;
    }
    if (card.tierDividend) {
      let sum = 0;
      Object.values(state.ownership).forEach((o) => { if (o.owner === player.id && !o.mortgaged) sum += o.level >= 3 ? card.tierDividend.lv3 : card.tierDividend.other; });
      const bonus = Math.max(card.tierDividend.min, sum);
      player.money += bonus; floatDelta(player.pos, bonus); msg += ` (+${bonus.toLocaleString()})`;
    }
    if (card.underdogBonus) {
      const behind = getTotalAssets(player.id) < getTotalAssets(other.id);
      const bonus = behind ? card.underdogBonus.behind : card.underdogBonus.ahead;
      player.money += bonus; floatDelta(player.pos, bonus); msg += ` (+${bonus.toLocaleString()})`;
    }
    if (card.transferFromOther) {
      other.money -= card.transferFromOther; player.money += card.transferFromOther;
      floatDelta(player.pos, card.transferFromOther);
      animateCashTransfer({ fromPlayerId: other.id, toPlayerId: player.id, tileIdx: player.pos, amount: card.transferFromOther });
    }
    if (card.oppCityTaxHalfToMe) {
      const oppCities = Object.values(state.ownership).filter((o) => o.owner === other.id).length;
      const tax = Math.min(card.oppCityTaxHalfToMe.cap, oppCities * card.oppCityTaxHalfToMe.perCity);
      if (tax > 0) {
        other.money -= tax; const share = Math.round(tax / 2);
        player.money += share; floatDelta(player.pos, share); msg += ` (+${share.toLocaleString()})`;
      }
    }
    if (card.perOwnedTax) {
      const cnt = Object.values(state.ownership).filter((o) => o.owner === player.id).length;
      const tax = Math.min(card.taxCap || 1400, cnt * card.perOwnedTax);
      if (tax > 0) { player.money -= tax; floatDelta(player.pos, -tax); msg += ` (-${tax.toLocaleString()})`; }
    }
    if (card.couplePoolRaffle) {
      const { entry, prize } = card.couplePoolRaffle;
      state.players[0].money -= entry; state.players[1].money -= entry;
      const luckyId = Math.random() < 0.5 ? 0 : 1;
      state.players[luckyId].money += prize;
      floatDelta(state.players[luckyId].pos, prize - entry);
      msg = t(`⚖️ 共享金库开奖！${state.players[luckyId].nameZh} 独中 ${prize.toLocaleString()}！`, `⚖️ ${state.players[luckyId].nameVi} trúng quỹ ${prize.toLocaleString()}!`);
    }
    if (card.giveItem) {
      let overflow = 0;
      for (let i = 0; i < card.giveItem; i++) if (!grantRandomItem(player)) overflow += card.overflowCash || 500;
      if (overflow > 0) { player.money += overflow; floatDelta(player.pos, overflow); }
    }
    if (card.specificItem) {
      if (player.items.length < 4) player.items.push(card.specificItem);
      else if (card.overflowCash) { player.money += card.overflowCash; floatDelta(player.pos, card.overflowCash); }
    }
    if (card.activateDouble) player.doubleBuff = true;
    if (card.extraTurn) state.extraTurnPending = true;

    if (card.freeUpgradeOwned) {
      const upgradable = Object.entries(state.ownership).filter(([, o]) => o.owner === player.id && !o.mortgaged && o.level < 3).map(([idx]) => Number(idx));
      if (upgradable.length > 0) {
        const pick = upgradable[Math.floor(Math.random() * upgradable.length)];
        state.ownership[pick].level += 1; sound.playBuild();
        if (renderer) renderer.triggerBuildPop(pick);
        msg = t(`🏗️ 奇迹施工！${getMapObj().tiles[pick].zh} 免费升至 ★${state.ownership[pick].level}！`, `🏗️ ${getMapObj().tiles[pick].vi} miễn phí lên ★${state.ownership[pick].level}!`);
      } else { player.money += card.fallbackCash || 1200; floatDelta(player.pos, card.fallbackCash || 1200); }
    }
    if (card.setWeatherId) {
      const idx = WEATHER_EVENTS.findIndex((w) => w.id === card.setWeatherId);
      if (idx !== -1) { state.weatherIdx = idx; state.weatherTurnsLeft = 4; }
    }

    sound.playMonopolyCoin((card.moneyDelta ?? 1) >= 0);
    if (renderer) renderer.spawnParticles(coord.x, coord.y, card.icon, 16);
    refreshHUD();

    if (card.openWheelNow) { openLuckyWheelModal(player); return; }
    if (card.moveToStart) {
      grantStartSalary(player);
      flyPlayerToTile(player, 0, { checkPassStart: false, triggerLanding: false }).then(() => finishTileResolution(player, msg, 180));
      return;
    }
    if (card.jumpNearestUnowned) {
      const tiles = getMapObj().tiles;
      let target = -1;
      for (let off = 1; off < tiles.length; off++) {
        const idx = (player.pos + off) % tiles.length;
        if (tiles[idx].type === "city" && !state.ownership[idx]) { target = idx; break; }
      }
      if (target !== -1) { flyPlayerToTile(player, target, { checkPassStart: true, triggerLanding: true }); return; }
      player.money += 1500; floatDelta(player.pos, 1500);
    }
    if (card.jumpTileType) {
      const tiles = getMapObj().tiles;
      let target = -1;
      for (let off = 1; off < tiles.length; off++) {
        const idx = (player.pos + off) % tiles.length;
        if (tiles[idx].type === card.jumpTileType) { target = idx; break; }
      }
      if (target !== -1) { flyPlayerToTile(player, target, { checkPassStart: true, triggerLanding: true }); return; }
    }
    if (card.moveForward) { movePlayerSteps(player, card.moveForward, { direction: 1 }); return; }
    if (card.moveBackward) { movePlayerSteps(player, card.moveBackward, { direction: -1 }); return; }

    ui.showToast(msg);
    finishTileResolution(player, msg, 200);
  }

  function drawLuckyWheel(angleRad) {
    const wc = document.getElementById("wheel-canvas");
    if (!wc) return;
    const wctx = wc.getContext("2d");
    const size = wc.width, cx = size / 2, cy = size / 2, radius = size / 2 - 4;
    const n = WHEEL_SLICES.length, arc = (Math.PI * 2) / n;
    wctx.clearRect(0, 0, size, size);
    wctx.save();
    wctx.translate(cx, cy);
    wctx.rotate(angleRad);
    for (let i = 0; i < n; i++) {
      const sl = WHEEL_SLICES[i];
      const a0 = i * arc - Math.PI / 2, a1 = a0 + arc;
      wctx.beginPath(); wctx.moveTo(0, 0); wctx.arc(0, 0, radius, a0, a1); wctx.closePath();
      wctx.fillStyle = sl.color; wctx.fill();
      wctx.lineWidth = 2.2; wctx.strokeStyle = "#fff8e1"; wctx.stroke();
      wctx.save(); wctx.rotate(a0 + arc / 2);
      wctx.textAlign = "right"; wctx.textBaseline = "middle"; wctx.fillStyle = sl.textColor;
      wctx.font = "900 13px 'PingFang SC','Microsoft YaHei',sans-serif";
      wctx.fillText(`${sl.icon} ${getLangMode() === "vi" ? sl.labelVi : sl.labelZh}`, radius - 12, 0);
      wctx.restore();
    }
    wctx.beginPath(); wctx.arc(0, 0, 22, 0, Math.PI * 2);
    wctx.fillStyle = "#fff8e1"; wctx.fill(); wctx.lineWidth = 3; wctx.strokeStyle = "#6d3b1e"; wctx.stroke();
    wctx.font = "20px sans-serif"; wctx.textAlign = "center"; wctx.textBaseline = "middle"; wctx.fillText("🍊", 0, 1);
    wctx.restore();
  }

  function openLuckyWheelModal(player, { readOnly = false, forcedSliceIdx = null } = {}) {
    if (!readOnly) state.stats.wheels += 1;
    wheelSpinning = false;
    document.getElementById("modal-custom").innerHTML = `
      <div class="wheel-wrap"><div class="wheel-pointer"></div><canvas id="wheel-canvas" width="256" height="256"></canvas></div>
      <div id="wheel-status" style="text-align:center;font-size:12.5px;font-weight:900;color:#d84315;">
        ${readOnly ? t(`${player.nameZh} 正在转动幸运大转盘！`, `${player.nameVi} đang quay Vòng Quay!`) : t("点击下方按钮转动幸运大转盘！", "Bấm nút để quay Vòng Quay May Mắn!")}
      </div>`;
    ui.openModal({
      ribbon: t("🎡 命运幸运大转盘", "🎡 Vòng Quay May Mắn"),
      icon: "", title: t(`${player.nameZh} 的好运时刻`, `Khoảnh khắc may mắn của ${player.nameVi}`), desc: "", customHtmlReady: true,
      buttons: readOnly ? [] : [{ text: t("🎰 开始转动！", "🎰 Quay ngay!"), cls: "m-btn-pink", preventEscape: true, onClick: () => spinLuckyWheel(player) }],
    });
    drawLuckyWheel(wheelAngle);
    if (readOnly && typeof forcedSliceIdx === "number") spinLuckyWheel(player, { readOnly: true, forcedSliceIdx });
  }

  function spinLuckyWheel(player, { readOnly = false, forcedSliceIdx = null } = {}) {
    if (wheelSpinning || !state.active) return;
    wheelSpinning = true;
    const gen = sessionGen;
    const btn = document.querySelector("#modal-actions button");
    if (btn) btn.disabled = true;

    const n = WHEEL_SLICES.length, arc = (Math.PI * 2) / n;
    const targetSliceIdx = typeof forcedSliceIdx === "number" ? forcedSliceIdx : Math.floor(Math.random() * n);
    if (!readOnly && net.mode === "online") syncOnline("WHEEL_SPIN", { actorId: player.id, targetSliceIdx });

    const desiredMod = (Math.PI * 2 - (targetSliceIdx + 0.5) * arc) % (Math.PI * 2);
    const startAngle = wheelAngle;
    const curMod = ((startAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const totalSpin = Math.PI * 2 * 5 + ((desiredMod - curMod + Math.PI * 2) % (Math.PI * 2));
    const duration = 2400, t0 = performance.now();
    let lastTickSlice = -1;

    function animateWheel(now) {
      wheelRafId = null;
      if (!state.active || gen !== sessionGen) {
        wheelSpinning = false;
        return;
      }
      const p = Math.min(1, (now - t0) / duration);
      wheelAngle = startAngle + totalSpin * (1 - Math.pow(1 - p, 3.3));
      drawLuckyWheel(wheelAngle);
      const curSlice = Math.floor((((Math.PI * 2 - (wheelAngle % (Math.PI * 2))) % (Math.PI * 2)) / arc)) % n;
      if (curSlice !== lastTickSlice) { lastTickSlice = curSlice; sound.playTone(620 + (curSlice % 2) * 140, "triangle", 0.035, 0, 0.08); }
      if (p < 1) {
        wheelRafId = requestAnimationFrame(animateWheel);
      } else {
        wheelSpinning = false;
        if (readOnly) {
          const sl = WHEEL_SLICES[targetSliceIdx];
          const stEl = document.getElementById("wheel-status");
          if (stEl) stEl.textContent = t(`${sl.icon} ${player.nameZh} 抽中【${sl.labelZh}】！`, `${sl.icon} ${player.nameVi} quay trúng [${sl.labelVi}]!`);
          sound.playSweet();
          scheduleTimer(() => ui.closeModal(), 1200);
        } else resolveLuckyWheelSlice(player, WHEEL_SLICES[targetSliceIdx]);
      }
    }
    wheelRafId = requestAnimationFrame(animateWheel);
  }

  function resolveLuckyWheelSlice(player, sl) {
    sound.playSweet();
    const coord = getCoords()[player.pos];
    const statusEl = document.getElementById("wheel-status");
    let msg = "", triggerFly = false;
    if (sl.id === "jackpot") {
      let amt = 2500; if (player.doubleBuff) { amt *= 2; player.doubleBuff = false; }
      player.money += amt; floatDelta(player.pos, amt);
      msg = t(`🎉 抽中暴富大奖 +${amt.toLocaleString()} 金币！`, `🎉 Trúng lớn +${amt.toLocaleString()} xu!`);
    } else if (sl.id === "item2") {
      const gained = [grantRandomItem(player), grantRandomItem(player)].filter(Boolean);
      const namesZh = gained.map((x) => x.icon + x.zh).join(" + ");
      const namesVi = gained.map((x) => x.icon + x.vi).join(" + ");
      if (gained.length > 0) msg = t(`🎁 抽中道具大礼包：${namesZh}！`, `🎁 Nhận đạo cụ: ${namesVi}!`);
      else { player.money += 1000; floatDelta(player.pos, 1000); msg = t("🎁 背包已满，折现 +1,000 金币！", "🎁 Túi đầy, +1,000 xu!"); }
    } else if (sl.id === "tea") {
      let amt = 1200; if (player.doubleBuff) { amt *= 2; player.doubleBuff = false; }
      player.money += amt; floatDelta(player.pos, amt);
      msg = t(`🧋 获得奶茶基金 +${amt.toLocaleString()} 金币！`, `🧋 Quỹ trà sữa +${amt.toLocaleString()} xu!`);
    } else if (sl.id === "double") {
      if (player.items.length < 4) { player.items.push("double"); msg = t("✨ 获得【双倍收益卡】！", "✨ Nhận Thẻ nhân đôi!"); }
      else { player.doubleBuff = true; msg = t("✨ 立刻激活【双倍收益】状态！", "✨ Kích hoạt ×2 ngay!"); }
    } else if (sl.id === "fly3") {
      triggerFly = true; msg = t("✈️ 顺风快车！立刻向前飞跃 3 格！", "✈️ Bay thẳng về phía trước 3 ô!");
    } else if (sl.id === "redpkt") {
      const other = state.players[1 - player.id];
      other.money -= 800; player.money += 800; floatDelta(player.pos, 800);
      msg = t(`🧧 抽中对方红包！从 ${other.nameZh} 账户转入 800 金币！`, `🧧 Lì xì +800 xu từ ${other.nameVi}!`);
    } else if (sl.id === "treat") {
      player.money -= 800; floatDelta(player.pos, -800); msg = t("🍜 抽中美食消费 -800 金币～", "🍜 Chi tiêu ẩm thực -800 xu!");
    } else if (sl.id === "remote") {
      if (player.items.length < 4) { player.items.push("remote"); msg = t("🎯 获得【遥控骰子】！", "🎯 Nhận Xúc xắc điều khiển!"); }
      else { player.money += 800; floatDelta(player.pos, 800); msg = t("🎯 背包已满，折现 +800 金币！", "🎯 Túi đầy, +800 xu!"); }
    }

    if (statusEl) statusEl.textContent = msg;
    if (renderer) renderer.spawnParticles(coord.x, coord.y, sl.icon, 20);
    refreshHUD();
    const actionsEl = document.getElementById("modal-actions");
    actionsEl.innerHTML = "";
    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "m-btn m-btn-green";
    okBtn.textContent = triggerFly ? t("✈️ 立刻起飞！", "✈️ Bay ngay!") : t("开心收下", "Nhận ngay");
    okBtn.onclick = () => {
      ui.closeModal(); ui.showToast(msg);
      if (triggerFly) movePlayerSteps(player, 3);
      else finishTileResolution(player, msg, 180);
    };
    actionsEl.appendChild(okBtn);
  }

  function triggerCuddleEasterEgg(onDone, { isSpectatorSync = false } = {}) {
    if (!state.active) return;
    clearCuddleEffects();
    const gen = sessionGen;
    if (!isSpectatorSync) state.stats.cuddles += 1;
    const overlay = document.getElementById("cuddle-overlay");
    const arena = document.getElementById("cuddle-arena");
    const scorePill = document.getElementById("cuddle-score-pill");
    if (!overlay || !arena || !scorePill) {
      if (!isSpectatorSync && onDone) onDone();
      return;
    }
    document.getElementById("cuddle-title").textContent = t("💖 水豚同格红包雨触发！", "💖 Kích hoạt Mưa Lì Xì Capybara!");
    document.getElementById("cuddle-sub").textContent = t("5 秒内狂点掉落的橘子和红包，双方共享收益！", "Chạm nhanh vào cam & lì xì trong 5 giây!");

    arena.innerHTML = ""; overlay.classList.remove("hidden"); sound.playSweet();
    const coord = getCoords()[state.players[state.turn].pos];
    if (renderer) renderer.spawnParticles(coord.x, coord.y, "💖", 24);

    let collected = 300, timeLeft = 5;
    scorePill.textContent = `⏱️ ${timeLeft}s • 💰 +${collected}`;
    const tokens = [{ emoji: "🍊", val: 150 }, { emoji: "🧋", val: 200 }, { emoji: "💖", val: 300 }, { emoji: "🧧", val: 250 }];

    const spawnDrop = () => {
      if (!state.active || gen !== sessionGen) return;
      const tk = tokens[Math.floor(Math.random() * tokens.length)];
      const el = document.createElement("div");
      el.className = "rain-drop"; el.textContent = tk.emoji;
      el.style.left = `${8 + Math.random() * 78}%`; el.style.top = "-48px";
      arena.appendChild(el);
      const dur = 1650 + Math.random() * 850, t0 = performance.now();
      let caught = false;
      let rafId = null;
      el.addEventListener("pointerdown", (ev) => {
        ev.stopPropagation();
        if (caught || !state.active || gen !== sessionGen) return;
        caught = true;
        if (rafId !== null) { cancelAnimationFrame(rafId); cuddleRafs.delete(rafId); rafId = null; }
        collected += tk.val;
        sound.playTone(880 + Math.random() * 260, "sine", 0.08, 0, 0.1);
        scorePill.textContent = `⏱️ ${timeLeft}s • 💰 +${collected}`;
        el.textContent = `+${tk.val}`; el.style.fontSize = "20px"; el.style.fontWeight = "900"; el.style.color = "#ffeb3b";
        scheduleTimer(() => el.remove(), 250);
      });
      function fall(now) {
        if (rafId !== null) { cuddleRafs.delete(rafId); rafId = null; }
        if (caught || !state.active || gen !== sessionGen || !el.parentElement) return;
        const p = (now - t0) / dur;
        if (p >= 1) { el.remove(); return; }
        el.style.top = `${-48 + p * (arena.clientHeight + 90)}px`;
        rafId = requestAnimationFrame(fall);
        cuddleRafs.add(rafId);
      }
      rafId = requestAnimationFrame(fall);
      cuddleRafs.add(rafId);
    };

    cuddleSpawnTimer = setInterval(spawnDrop, 250);
    spawnDrop();
    spawnDrop();
    cuddleCountTimer = setInterval(() => {
      if (!state.active || gen !== sessionGen) {
        clearCuddleEffects();
        return;
      }
      timeLeft -= 1;
      if (timeLeft <= 0) {
        clearCuddleEffects();
        if (!isSpectatorSync) {
          state.players[0].money += collected; state.players[1].money += collected;
          floatDelta(state.players[0].pos, collected); sound.playWin();
          ui.showToast(t(`💖 红包雨大丰收！双方各领 +${collected.toLocaleString()} 金币！`, `💖 Cả hai cùng nhận +${collected.toLocaleString()} xu!`));
          refreshHUD();
          if (onDone) onDone();
        }
      } else scorePill.textContent = `⏱️ ${timeLeft}s • 💰 +${collected}`;
    }, 1000);
  }

  function openMortgageRescueModal(debtor, onResolved) {
    const tiles = getMapObj().tiles;
    const mortgageable = Object.entries(state.ownership)
      .filter(([, o]) => o.owner === debtor.id && !o.mortgaged)
      .map(([idx, o]) => ({ idx: Number(idx), own: o, tile: tiles[idx], val: getMortgageValue(Number(idx), o) }));
    if (mortgageable.length === 0) { onResolved(false); return; }

    const customEl = document.getElementById("modal-custom");
    customEl.innerHTML = "";
    const list = document.createElement("div"); list.className = "asset-list";
    mortgageable.forEach((m) => {
      const row = document.createElement("div"); row.className = "asset-item";
      row.innerHTML = `<span>${m.tile.icon} ${tileShort(m.tile)} ★${m.own.level}</span>`;
      const btn = document.createElement("button"); btn.type = "button"; btn.className = "item-use-btn";
      btn.textContent = `🏦 +${m.val.toLocaleString()}`;
      btn.onclick = () => {
        m.own.mortgaged = true; debtor.money += m.val; floatDelta(m.idx, m.val);
        sound.playCoin(); refreshHUD(); ui.closeModal();
        if (debtor.money >= 0) {
          ui.showToast(t(`🏦 ${debtor.nameZh} 抵押【${m.tile.zh}】成功续命！`, `🏦 ${debtor.nameVi} thế chấp ${m.tile.vi} thành công!`));
          onResolved(true);
        } else openMortgageRescueModal(debtor, onResolved);
      };
      row.appendChild(btn); list.appendChild(row);
    });
    customEl.appendChild(list);

    ui.openModal({
      ribbon: t("🏦 资金告急 • 抵押房产自救", "🏦 Thế chấp cứu nguy"),
      icon: "🏦",
      title: t(`${debtor.nameZh} 当前负债 ${debtor.money.toLocaleString()}`, `${debtor.nameVi} đang âm ${debtor.money.toLocaleString()}`),
      desc: t("可抵押名下房产换取 60% 现金渡过危机（之后可随时赎回），避免直接破产！", "Thế chấp thành phố lấy 60% tiền mặt để tránh phá sản!"),
      customHtmlReady: true,
      buttons: [{ text: t("放弃并宣告破产", "Chấp nhận phá sản"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); onResolved(false); } }],
    });
  }

  function playSettlementCinematic({ isBankrupt = false, winner, loser, reasonZh, reasonVi }) {
    const ov = document.getElementById("mono-settle-overlay");
    if (!ov || !state.active) return Promise.resolve();
    const reduced = prefersReducedMotion();
    const dur = reduced ? 180 : 1050;
    const gen = sessionGen;

    if (isBankrupt) {
      sound.playMonopolyBankrupt();
    } else {
      sound.playMonopolyVictory();
    }

    const focusPlayer = isBankrupt ? loser : winner;
    const avatarSrc = getSkinSrc(focusPlayer ? focusPlayer.id : 0);
    const titleTxt = isBankrupt
      ? t(`💸 ${loser.nameZh} 破产啦！`, `💸 ${loser.nameVi} phá sản!`)
      : t(`👑 ${winner.nameZh} 荣登大富翁冠军！`, `👑 ${winner.nameVi} Vô Địch Cờ Tỷ Phú!`);
    const subTxt = t(reasonZh, reasonVi);

    ov.className = `mono-settle-overlay${isBankrupt ? " bankrupt" : ""}`;
    ov.innerHTML = `
      <div class="mono-settle-card">
        <div class="mono-settle-avatar-wrap">
          <div class="mono-settle-crown">${isBankrupt ? "💥" : "👑"}</div>
          <img class="mono-settle-avatar" src="${avatarSrc}" alt="${pName(focusPlayer)}" />
        </div>
        <div class="mono-settle-title">${titleTxt}</div>
        <div class="mono-settle-sub">${subTxt}</div>
        <div class="mono-settle-skip">${t("点击跳过 • Chạm để bỏ qua", "Chạm để bỏ qua")}</div>
      </div>
    `;

    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(tid);
        pendingTimers.delete(tid);
        pendingResolvers.delete(finish);
        settleSkipResolver = null;
        ov.classList.add("hidden");
        ov.classList.remove("bankrupt");
        ov.innerHTML = "";
        ov.onclick = null;
        resolve();
      };
      settleSkipResolver = finish;
      ov.onclick = finish;
      const tid = setTimeout(() => {
        if (gen === sessionGen) finish();
      }, dur);
      pendingTimers.add(tid);
      pendingResolvers.add(finish);
    });
  }

  async function openWinnerVoucherModal(winner, loser, reasonZh, reasonVi, { isBankrupt = false, skipCinematic = false } = {}) {
    const gen = sessionGen;
    if (!skipCinematic) {
      await playSettlementCinematic({ isBankrupt, winner, loser, reasonZh, reasonVi });
      if (!state.active || gen !== sessionGen) return;
    }
    sound.playMonopolyVictory();
    const p0 = state.players[0], p1 = state.players[1];
    const a0 = getTotalAssets(0), a1 = getTotalAssets(1);
    const pct0 = Math.max(10, Math.min(90, Math.round((Math.max(1, a0) / (Math.max(1, a0) + Math.max(1, a1))) * 100)));
    if (!state.resultRecorded && winner) {
      state.resultRecorded = true;
      const winAssets = getTotalAssets(winner.id);
      const mapObj = getMapObj();
      ui.recordResult?.({
        game: "monopoly",
        winner: winner.id,
        scores: [a0, a1],
        isAi: false,
        meta: {
          assets: winAssets,
          mapKey: state.mapKey,
          winMode: state.winMode,
          rounds: state.round,
          perfect: winAssets >= 40000,
          summaryZh: `${mapObj.nameZh} · 总资产 ${a0.toLocaleString()} : ${a1.toLocaleString()}`,
          summaryVi: `${mapObj.nameVi} · TS ${a0.toLocaleString()} : ${a1.toLocaleString()}`,
        },
      });
    }
    const p0Props = Object.values(state.ownership).filter((o) => o.owner === 0).length;
    const p1Props = Object.values(state.ownership).filter((o) => o.owner === 1).length;
    const langMode = getLangMode();
    const p0Label = langMode === "vi" ? "🧡 Lulu" : langMode === "zh" ? "🧡 噜噜" : "🧡 噜噜 Lulu";
    const p1Label = langMode === "vi" ? "💖 Lumei" : langMode === "zh" ? "💖 噜妹" : "💖 噜妹 Lumei";
    document.getElementById("modal-custom").innerHTML = `
      <div class="voucher-box">
        <div class="voucher-title">${t("🏆 水豚冠军荣誉奖状", "🏆 Cúp Vô Địch Capybara")}</div>
        <div style="font-size:12px;font-weight:800;color:#5c2f14;line-height:1.45;">
          ${t(
            `恭喜 <b>${winner.nameZh}</b> 在本场中越大富翁对决中荣获大赢家！`,
            `Chúc mừng <b>${winner.nameVi}</b> đã giành chiến thắng chung cuộc!`
          )}
        </div>
        <div style="font-size:10.5px;font-weight:700;color:#5e3a20;margin-top:4px;">
          💖 ${tShort("红包雨", "Lì xì")} ${state.stats.cuddles} • 🎡 ${tShort("转盘", "Quay")} ${state.stats.wheels} • 🎲 ${tShort("砍价胜", "Đấu thắng")} ${state.stats.duelsWon} • 🎒 ${tShort("用卡", "Thẻ")} ${state.stats.itemsUsed}
        </div>
        <div class="voucher-ratio-bar" aria-hidden="true">
          <div class="voucher-ratio-p1" style="width:${pct0}%"></div>
          <div class="voucher-ratio-p2" style="width:${100 - pct0}%"></div>
        </div>
      </div>
      <div class="voucher-stats">
        <div class="voucher-stat-card">
          <div style="color:#b83800;">${p0Label}</div>
          <div>${tShort("现金", "Tiền mặt")}: ${p0.money.toLocaleString()}</div>
          <div>${tShort("地产", "Đất")}: ${p0Props}${tShort("处", " ô")} (${countMonopolies(0)}✨)</div>
          <div>${tShort("总资产", "Tổng TS")}: <b>${a0.toLocaleString()}</b></div>
        </div>
        <div class="voucher-stat-card">
          <div style="color:#a8104a;">${p1Label}</div>
          <div>${tShort("现金", "Tiền mặt")}: ${p1.money.toLocaleString()}</div>
          <div>${tShort("地产", "Đất")}: ${p1Props}${tShort("处", " ô")} (${countMonopolies(1)}✨)</div>
          <div>${tShort("总资产", "Tổng TS")}: <b>${a1.toLocaleString()}</b></div>
        </div>
      </div>`;
    ui.openModal({
      ribbon: t("🏆 对局圆满结束", "🏆 Kết thúc ván chơi"),
      icon: "👑", title: t(`${winner.nameZh} 获胜！`, `${winner.nameVi} Chiến thắng!`),
      desc: t(reasonZh, reasonVi), price: `💎 ${getTotalAssets(winner.id).toLocaleString()}`,
      customHtmlReady: true,
      celebrate: true,
      buttons: [
        {
          text: t("再来一局", "Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            const pick = ui.pickFirstTurn ? ui.pickFirstTurn() : { mode: "lulu", winner: 0, duel: null };
            resetGameData({ firstPlayer: pick.winner });
            syncOnline("SYNC_FULL", { toast: t("新的一局开始啦！", "Ván mới bắt đầu!") });
            refreshHUD();
            if (ui.announceFirstTurn) ui.announceFirstTurn(pick, { onApplyWinner: setFirstTurn });
          },
        },
        { text: t("回大厅", "Về sảnh"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); ui.backToLobby(); } },
      ],
    });
  }

  function advanceWeatherIfNeeded() {
    state.weatherTurnsLeft -= 1;
    if (state.weatherTurnsLeft <= 0) {
      let nextIdx = Math.floor(Math.random() * WEATHER_EVENTS.length);
      if (nextIdx === state.weatherIdx) nextIdx = (nextIdx + 1) % WEATHER_EVENTS.length;
      state.weatherIdx = nextIdx; state.weatherTurnsLeft = 4;
      const wObj = getWeather();
      ui.showToast(t(`${wObj.icon} 节气更替【${wObj.zh}】：${wObj.effectZh}`, `${wObj.icon} Đổi tiết khí [${wObj.vi}]: ${wObj.effectVi}`));
    }
  }

  function endTurn(toastMsg = "", delayMs = 0) {
    const finish = () => {
      if (!state.active) return;
      state.isAnimating = false;
      const debtor = state.players.find((p) => p.money < 0);
      if (debtor) {
        const canControlDebtor = net.mode === "local" || net.role === debtor.id;
        if (canControlDebtor) {
          openMortgageRescueModal(debtor, (survived) => {
            if (survived) endTurn(toastMsg, 0);
            else {
              const winner = state.players[1 - debtor.id];
              const rZh = `${debtor.nameZh} 资金耗尽破产啦！`, rVi = `${debtor.nameVi} đã phá sản!`;
              syncOnline("GAME_OVER", { toast: toastMsg, winnerId: winner.id, loserId: debtor.id, reasonZh: rZh, reasonVi: rVi, isBankrupt: true });
              openWinnerVoucherModal(winner, debtor, rZh, rVi, { isBankrupt: true });
            }
          });
          return;
        }
        const winner = state.players[1 - debtor.id];
        const rZh = `${debtor.nameZh} 资金耗尽破产啦！`, rVi = `${debtor.nameVi} đã phá sản!`;
        syncOnline("GAME_OVER", { toast: toastMsg, winnerId: winner.id, loserId: debtor.id, reasonZh: rZh, reasonVi: rVi, isBankrupt: true });
        openWinnerVoucherModal(winner, debtor, rZh, rVi, { isBankrupt: true });
        return;
      }

      const targetEval = evaluateMonopolyWinner({
        players: state.players,
        tiles: getMapObj().tiles,
        ownership: state.ownership,
        winMode: state.winMode,
        round: state.round,
      });
      if (targetEval.finished && targetEval.reason === "target40k") {
        const winId = targetEval.winnerId;
        const rZh = "率先突破 40,000 总资产大关！", rVi = "Đầu tiên đạt mốc 40,000 tổng tài sản!";
        syncOnline("GAME_OVER", { toast: toastMsg, winnerId: winId, loserId: 1 - winId, reasonZh: rZh, reasonVi: rVi });
        openWinnerVoucherModal(state.players[winId], state.players[1 - winId], rZh, rVi);
        return;
      }

      if (state.extraTurnPending) {
        state.extraTurnPending = false;
        const msg = t(`⚡ ${state.players[state.turn].nameZh} 触发额外连动！再掷一次！`, `⚡ ${state.players[state.turn].nameVi} được đi thêm 1 lượt!`);
        syncOnline("TURN_END", { toast: msg }); ui.showToast(msg); refreshHUD();
        return;
      }

      const nextTurn = 1 - state.turn;
      if (nextTurn === state.firstTurn) {
        state.round += 1;
        const roundEval = evaluateMonopolyWinner({
          players: state.players,
          tiles: getMapObj().tiles,
          ownership: state.ownership,
          winMode: state.winMode,
          round: state.round,
        });
        if (roundEval.finished && roundEval.reason === "rounds25") {
          const winId = roundEval.winnerId;
          const rZh = "25 回合激战结束，以总资产优势夺冠！", rVi = "Kết thúc 25 lượt, thắng bằng tổng tài sản!";
          syncOnline("GAME_OVER", { toast: toastMsg, winnerId: winId, loserId: 1 - winId, reasonZh: rZh, reasonVi: rVi });
          openWinnerVoucherModal(state.players[winId], state.players[1 - winId], rZh, rVi);
          return;
        }
        advanceWeatherIfNeeded();
      }
      state.turn = nextTurn;
      syncOnline("TURN_END", { toast: toastMsg });
      refreshHUD();
      showTurnBanner(state.players[state.turn]);
    };
    if (delayMs > 0) scheduleTimer(finish, delayMs);
    else finish();
  }

  function consumeItem(player, idx) { player.items.splice(idx, 1); state.stats.itemsUsed += 1; }
  function cancelRoadblockPlacement() { state.placingRoadblock = false; const pb = document.getElementById("place-banner"); if (pb) pb.classList.add("hidden"); refreshHUD(); }

  function placeRoadblockOnTile(tileIdx) {
    const player = state.players[state.turn];
    const rbIdx = player.items.indexOf("roadblock");
    if (rbIdx === -1) { cancelRoadblockPlacement(); return; }
    if (tileIdx === 0) { ui.showToast(t("起点格不能放路障哦，请选其它格！", "Không thể đặt ở ô Bắt đầu!")); return; }
    consumeItem(player, rbIdx);
    state.roadblocks[tileIdx] = player.id;
    state.placingRoadblock = false;
    document.getElementById("place-banner").classList.add("hidden");
    sound.playBuild();
    if (renderer) renderer.spawnParticles(getCoords()[tileIdx].x, getCoords()[tileIdx].y, "🍊", 18);
    const tile = getMapObj().tiles[tileIdx];
    const msg = t(`${player.nameZh} 在【${tile.zh}】放下了橘子路障！`, `${player.nameVi} đặt Rào chắn cam tại ${tile.vi}!`);
    ui.showToast(msg); syncOnline("USE_ITEM", { toast: msg }); refreshHUD();
  }

  function openItemBagModal() {
    if (state.isAnimating) return;
    const isMyTurn = net.mode === "local" || net.role === state.turn;
    const ownerIdx = net.mode === "online" && net.role >= 0 ? net.role : state.turn;
    const player = state.players[ownerIdx];
    const customEl = document.getElementById("modal-custom");
    customEl.innerHTML = "";
    const langMode = getLangMode();
    if (player.items.length === 0) {
      customEl.innerHTML = `<div style="text-align:center;font-size:12.5px;font-weight:800;color:#5e3a20;padding:10px 0;">${t("背包空空如也～经过起点、道具铺或转盘都可以获得道具！", "Túi đang trống! Qua Tiệm Thẻ hoặc Vòng Quay để nhận đạo cụ!")}</div>`;
    } else {
      const list = document.createElement("div"); list.className = "item-list";
      player.items.forEach((key, idx) => {
        const def = ITEM_DEFS[key];
        const card = document.createElement("div"); card.className = "item-card";
        const itemTitle = langMode === "zh" ? def.zh : langMode === "vi" ? def.vi : `${def.zh} <small style="opacity:0.85;">${def.vi}</small>`;
        card.innerHTML = `<div class="item-card-left"><div class="item-card-ico" aria-hidden="true">${def.icon}</div><div><div class="item-card-name">${itemTitle}</div><div class="item-card-desc">${langMode === "vi" ? def.descVi : def.descZh}</div></div></div>`;
        const btn = document.createElement("button"); btn.type = "button"; btn.className = "item-use-btn";
        if (key === "freerent") { btn.textContent = t("被动", "Tự động"); btn.disabled = true; }
        else { btn.textContent = t("使用", "Dùng"); btn.disabled = !isMyTurn || ownerIdx !== state.turn; btn.onclick = () => useItemFromBag(player, idx, key); }
        card.appendChild(btn); list.appendChild(card);
      });
      customEl.appendChild(list);
    }
    ui.openModal({
      ribbon: t(`🎒 ${player.nameZh} 的道具背包 (${player.items.length}/4)`, `🎒 Túi đạo cụ ${player.nameVi} (${player.items.length}/4)`),
      icon: "🎒", title: t("战术道具卡", "Thẻ Đạo Cụ Chiến Thuật"),
      desc: !isMyTurn ? t("当前是对方回合，等轮到你时再使用哦～", "Chờ đến lượt bạn nhé!") : "",
      customHtmlReady: true,
      buttons: [{ text: t("关闭", "Đóng"), cls: "m-btn-gray", onClick: ui.closeModal }],
    });
  }

  function useItemFromBag(player, idx, key) {
    if (key === "remote") {
      const customEl = document.getElementById("modal-custom"); customEl.innerHTML = "";
      const grid = document.createElement("div"); grid.className = "dice-pick-grid";
      [1, 2, 3, 4, 5, 6].forEach((n) => {
        const b = document.createElement("button"); b.type = "button"; b.className = "dice-pick-btn"; b.textContent = `🎲 ${n}`;
        b.onclick = () => {
          consumeItem(player, idx); player.nextDiceForced = n; sound.playSweet();
          const m = t(`🎯 ${player.nameZh} 锁定下一次掷骰点数为 ${n}！`, `🎯 Khóa xúc xắc thành ${n} điểm!`);
          ui.showToast(m); syncOnline("USE_ITEM", { toast: m }); ui.closeModal(); refreshHUD();
        };
        grid.appendChild(b);
      });
      customEl.appendChild(grid);
      ui.openModal({ ribbon: t("🎯 遥控骰子", "🎯 Xúc xắc điều khiển"), icon: "🎯", title: t("选择本回合要走的点数", "Chọn số bước muốn đi"), desc: "", customHtmlReady: true, buttons: [{ text: t("返回", "Quay lại"), cls: "m-btn-gray", onClick: openItemBagModal }] });
      return;
    }
    if (key === "roadblock") {
      ui.closeModal(); state.placingRoadblock = true;
      document.getElementById("place-banner").classList.remove("hidden");
      if (renderer && !state.camera.overviewMode) renderer.toggleCameraView();
      refreshHUD(); return;
    }
    if (key === "double") {
      consumeItem(player, idx); player.doubleBuff = true; sound.playSweet();
      const m = t(`✨ ${player.nameZh} 激活【双倍收益 ×2】光环！`, `✨ Kích hoạt Nhân Đôi ×2!`);
      ui.showToast(m); syncOnline("USE_ITEM", { toast: m }); ui.closeModal(); refreshHUD(); return;
    }
    if (key === "demolish") {
      const oppId = 1 - player.id, tiles = getMapObj().tiles;
      const targets = Object.entries(state.ownership).filter(([, o]) => o.owner === oppId);
      if (targets.length === 0) { ui.showToast(t("对方还没有房产可以降级哦", "Đối phương chưa có đất!")); return; }
      const customEl = document.getElementById("modal-custom"); customEl.innerHTML = "";
      const list = document.createElement("div"); list.className = "asset-list";
      targets.forEach(([tIdx, o]) => {
        const ti = Number(tIdx); const row = document.createElement("div"); row.className = "asset-item";
        row.innerHTML = `<span>${tiles[ti].icon} ${tileShort(tiles[ti])} (★${o.level})</span>`;
        const btn = document.createElement("button"); btn.type = "button"; btn.className = "item-use-btn"; btn.textContent = tShort("🔨 降级", "🔨 Hạ cấp");
        btn.onclick = () => {
          consumeItem(player, idx);
          if (o.level > 1) { o.level -= 1; if (renderer) renderer.triggerBuildPop(ti); } else delete state.ownership[ti];
          sound.playAlert();
          if (renderer) renderer.spawnParticles(getCoords()[ti].x, getCoords()[ti].y, "🔨", 18);
          const m = t(`🔨 ${player.nameZh} 拆除了【${tiles[ti].zh}】1 级！`, `🔨 Hạ 1 cấp tại ${tiles[ti].vi}!`);
          ui.showToast(m); syncOnline("USE_ITEM", { toast: m }); ui.closeModal(); refreshHUD();
        };
        row.appendChild(btn); list.appendChild(row);
      });
      customEl.appendChild(list);
      ui.openModal({ ribbon: t("🔨 降级铁锤", "🔨 Búa hạ cấp"), icon: "🔨", title: t("选择要降级的对方城市", "Chọn thành phố đối phương"), desc: "", customHtmlReady: true, buttons: [{ text: t("取消", "Hủy"), cls: "m-btn-gray", onClick: ui.closeModal }] });
      return;
    }
    if (key === "swap") {
      const oppId = 1 - player.id;
      const myOwned = Object.entries(state.ownership).filter(([, o]) => o.owner === player.id);
      const oppOwned = Object.entries(state.ownership).filter(([, o]) => o.owner === oppId);
      if (myOwned.length === 0 || oppOwned.length === 0) { ui.showToast(t("需要双方都至少有 1 处房产才能互换", "Cả hai cần có ít nhất 1 mảnh đất!")); return; }
      openSwapPickStep1(player, idx, myOwned, oppOwned);
    }
  }

  function openSwapPickStep1(player, itemIdx, myOwned, oppOwned) {
    const tiles = getMapObj().tiles, customEl = document.getElementById("modal-custom"); customEl.innerHTML = "";
    const list = document.createElement("div"); list.className = "asset-list";
    myOwned.forEach(([tIdx, o]) => {
      const ti = Number(tIdx); const row = document.createElement("div"); row.className = "asset-item";
      row.innerHTML = `<span>${tiles[ti].icon} ${tileShort(tiles[ti])} ★${o.level}</span>`;
      const btn = document.createElement("button"); btn.type = "button"; btn.className = "item-use-btn"; btn.textContent = t("选这处", "Chọn");
      btn.onclick = () => openSwapPickStep2(player, itemIdx, ti, oppOwned);
      row.appendChild(btn); list.appendChild(row);
    });
    customEl.appendChild(list);
    ui.openModal({ ribbon: t("🔄 换地契约 (1/2)", "🔄 Đổi đất (1/2)"), icon: "🔄", title: t("先选出你的 1 处房产", "Chọn 1 mảnh đất của bạn"), desc: "", customHtmlReady: true, buttons: [{ text: t("取消", "Hủy"), cls: "m-btn-gray", onClick: ui.closeModal }] });
  }

  function openSwapPickStep2(player, itemIdx, myTileIdx, oppOwned) {
    const tiles = getMapObj().tiles, customEl = document.getElementById("modal-custom"); customEl.innerHTML = "";
    const list = document.createElement("div"); list.className = "asset-list";
    oppOwned.forEach(([tIdx, o]) => {
      const ti = Number(tIdx); const row = document.createElement("div"); row.className = "asset-item";
      row.innerHTML = `<span>${tiles[ti].icon} ${tileShort(tiles[ti])} ★${o.level}</span>`;
      const btn = document.createElement("button"); btn.type = "button"; btn.className = "item-use-btn"; btn.textContent = t("互换！", "Đổi!");
      btn.onclick = () => {
        consumeItem(player, itemIdx);
        const myO = state.ownership[myTileIdx], oppO = state.ownership[ti];
        const tmp = myO.owner; myO.owner = oppO.owner; oppO.owner = tmp;
        sound.playSweet();
        if (renderer) { renderer.triggerBuildPop(myTileIdx); renderer.triggerBuildPop(ti); }
        const m = t(`🔄 ${player.nameZh} 用【${tiles[myTileIdx].zh}】换走了【${tiles[ti].zh}】！`, `🔄 Hoán đổi ${tiles[myTileIdx].vi} ↔ ${tiles[ti].vi}!`);
        ui.showToast(m); syncOnline("USE_ITEM", { toast: m }); ui.closeModal(); refreshHUD();
      };
      row.appendChild(btn); list.appendChild(row);
    });
    customEl.appendChild(list);
    ui.openModal({ ribbon: t("🔄 换地契约 (2/2)", "🔄 Đổi đất (2/2)"), icon: "🔄", title: t(`用【${tiles[myTileIdx].zh}】换对方哪处？`, `Đổi ${tiles[myTileIdx].vi} lấy ô nào?`), desc: "", customHtmlReady: true, buttons: [{ text: t("取消", "Hủy"), cls: "m-btn-gray", onClick: ui.closeModal }] });
  }

  function openTileDeedModal(tileIdx) {
    const tile = getMapObj().tiles[tileIdx]; if (!tile) return;
    const own = state.ownership[tileIdx];
    if (tile.type !== "city") {
      ui.openModal({ ribbon: t("特殊功能格", "Ô Đặc Biệt"), icon: tile.icon, title: t(tile.zh, tile.vi), desc: t("踩到此格会触发专属特色事件，双指缩放可查看整张棋盘！", "Bước vào ô này sẽ kích hoạt sự kiện đặc biệt!"), buttons: [{ text: t("知道了", "Đã hiểu"), cls: "m-btn-gold", onClick: ui.closeModal }] });
      return;
    }
    const reg = REGIONS[state.mapKey][tile.region];
    const buyP = getBuyPrice(tile), upP = getUpgradePrice(tile);
    const rent = own ? getTileRent(tileIdx, own) : Math.round(tile.price * 0.35 * getWeather().rentMul);
    const ownerName = own
      ? `${tShort(state.players[own.owner].nameZh, state.players[own.owner].nameVi)} (★${own.level}${own.mortgaged ? t(" 🏦抵押中", " 🏦Đang thế chấp") : ""})`
      : t("无主空地", "Đất trống");
    const buttons = [];
    const isMyTurn = net.mode === "local" || net.role === state.turn;
    if (own && own.owner === state.turn && isMyTurn && !state.isAnimating) {
      if (own.mortgaged) {
        const rc = getRedeemCost(tileIdx, own);
        if (state.players[own.owner].money >= rc) {
          buttons.push({ text: t(`赎回 (${rc.toLocaleString()})`, `Chuộc (${rc.toLocaleString()})`), cls: "m-btn-green", onClick: () => { state.players[own.owner].money -= rc; own.mortgaged = false; sound.playBuild(); floatDelta(tileIdx, -rc); if (renderer) renderer.triggerBuildPop(tileIdx); syncOnline("MORTGAGE_UPDATE", { toast: t(`${tile.zh} 已赎回`, `${tile.vi} đã chuộc lại`) }); ui.closeModal(); refreshHUD(); } });
        }
      } else {
        const mv = getMortgageValue(tileIdx, own);
        buttons.push({ text: t(`🏦 抵押 (+${mv.toLocaleString()})`, `🏦 Thế chấp (+${mv.toLocaleString()})`), cls: "m-btn-gold", onClick: () => { own.mortgaged = true; state.players[own.owner].money += mv; sound.playCoin(); floatDelta(tileIdx, mv); syncOnline("MORTGAGE_UPDATE", { toast: t(`${tile.zh} 已抵押 +${mv.toLocaleString()}`, `${tile.vi} thế chấp +${mv.toLocaleString()}`) }); ui.closeModal(); refreshHUD(); } });
      }
    }
    buttons.push({ text: t("关闭", "Đóng"), cls: "m-btn-gray", onClick: ui.closeModal });
    const regName = reg ? t(reg.zh, reg.vi) : "";
    ui.openModal({
      ribbon: `${t("地契详情", "Chi tiết đất")}${regName ? ` • ${regName}` : ""}`, icon: tile.icon, title: t(tile.zh, tile.vi),
      desc: [
        `${t("归属", "Chủ sở hữu")}：${ownerName}`,
        `${t("买地", "Giá mua")}：${buyP.toLocaleString()} | ${t("升级", "Nâng cấp")}：${upP.toLocaleString()}`,
        `${t("当前租金", "Tiền thuê")}：${rent.toLocaleString()} (${t(`集齐【${reg ? reg.zh : ""}】×1.5`, `Đủ khu ${reg ? reg.vi : ""} ×1.5`)})`,
      ].join("\n"),
      price: own ? `💸 ${t("租金", "Thuê")} ${rent.toLocaleString()}` : `💰 ${t("地价", "Giá")} ${buyP.toLocaleString()}`, buttons,
    });
  }

  function openAssetsModal() {
    const tiles = getMapObj().tiles, customEl = document.getElementById("modal-custom"); customEl.innerHTML = "";
    const langMode = getLangMode();
    const wrap = document.createElement("div"); wrap.className = "asset-list";
    state.players.forEach((p) => {
      const owned = Object.entries(state.ownership).filter(([, o]) => o.owner === p.id);
      const secTitle = document.createElement("div");
      const pDisp = langMode === "vi" ? p.nameVi : langMode === "zh" ? p.nameZh : `${p.nameZh} ${p.nameVi}`;
      secTitle.style.cssText = `font-weight:900;font-size:12px;color:${p.id === 0 ? "#b83800" : "#a8104a"};margin:4px 0 2px;`;
      secTitle.textContent = `${p.id === 0 ? "🧡" : "💖"} ${pDisp} (${owned.length}${tShort("处", " ô")} • ${tShort("资产", "TS")} ${getTotalAssets(p.id).toLocaleString()})`;
      wrap.appendChild(secTitle);
      if (owned.length === 0) {
        const empty = document.createElement("div"); empty.style.cssText = "font-size:11px;color:#5e3a20;padding-left:6px;";
        empty.textContent = t("暂无房产", "Chưa có đất"); wrap.appendChild(empty);
      } else {
        owned.forEach(([idx, o]) => {
          const ti = Number(idx); const row = document.createElement("div"); row.className = "asset-item";
          const cityLbl = langMode === "vi" ? tiles[ti].vi : (langMode === "zh" ? tiles[ti].zh : `${tiles[ti].zh} ${tiles[ti].vi}`);
          const rentVal = getTileRent(ti, o);
          row.setAttribute("role", "button");
          row.setAttribute("tabindex", "0");
          row.setAttribute("aria-label", `${cityLbl} ★${o.level} ${tShort("租金", "Thuê")} ${rentVal}`);
          row.innerHTML = `<span>${tiles[ti].icon} ${cityLbl} ★${o.level}${o.mortgaged ? " 🏦" : ""}</span><span style="color:#b83800;">${tShort("租", "Thuê")} ${rentVal}</span>`;
          row.style.cursor = "pointer"; row.onclick = () => { ui.closeModal(); openTileDeedModal(ti); };
          wrap.appendChild(row);
        });
      }
    });
    customEl.appendChild(wrap);
    ui.openModal({ ribbon: t("🗺️ 双方房产总览", "🗺️ Tổng quan bất động sản"), icon: "🗺️", title: t(getMapObj().nameZh, getMapObj().nameVi), desc: t("点击任意房产可查看详情或快捷抵押/赎回", "Chạm vào thành phố để xem chi tiết hoặc thế chấp"), customHtmlReady: true, buttons: [{ text: t("关闭", "Đóng"), cls: "m-btn-gold", onClick: ui.closeModal }] });
  }

  function openWeatherModal() {
    const wObj = getWeather();
    const langMode = getLangMode();
    const lines = [];
    if (langMode !== "vi") lines.push(`🇨🇳 ${wObj.effectZh}`);
    if (langMode !== "zh") lines.push(`🇻🇳 ${wObj.effectVi}`);
    lines.push(t(`⏳ 距离下次节气更替还剩 ${state.weatherTurnsLeft} 轮`, `⏳ Còn ${state.weatherTurnsLeft} lượt nữa sẽ đổi tiết khí`));
    ui.openModal({ ribbon: t("当前节气与天气", "Sự kiện thời tiết"), icon: wObj.icon, title: t(wObj.zh, wObj.vi), desc: lines.join("\n\n"), buttons: [{ text: t("知道了", "Đã hiểu"), cls: "m-btn-gold", onClick: ui.closeModal }] });
  }

  function openRulesModal() {
    const langMode = getLangMode();
    const rules = [
      {
        icon: "🐾",
        zh: "水豚头像占地成长：买地插 1 个头像 → 升 1 级变 2 个头 → 升 2 级变 3 个头皇冠叠罗汉，集齐连片租金 ×1.5！",
        vi: "Nâng cấp đất Capybara: Mua đất gắn 1 đầu → Cấp 2 thành 2 đầu → Cấp 3 xếp tháp 3 đầu đội vương miện. Đủ bộ cùng khu tăng tiền thuê ×1.5!",
      },
      {
        icon: "🎲",
        zh: "租金砍价对决：踩中对方高价地时可发起纯游戏内骰子砍价，点数赢了直接半价！",
        vi: "Đấu xúc xắc mặc cả: Khi bước vào ô đắt tiền của đối phương, có thể tung xúc xắc đấu điểm — thắng được giảm 50% tiền thuê!",
      },
      {
        icon: "🏦",
        zh: "抵押自救与道具卡：资金不足可抵押地产筹钱续命，之后随时赎回；遥控骰子、免租护盾等道具助你翻盘！",
        vi: "Thế chấp & Thẻ đạo cụ: Thiếu tiền có thể thế chấp đất rồi chuộc lại sau; dùng Xúc xắc điều khiển, Khiên miễn thuê để lật kèo!",
      },
      {
        icon: "🎡",
        zh: "30张纯游戏内奇遇卡 + 同步幸运转盘 + 同格红包雨，全程纯游戏互动，无需现实惩罚！",
        vi: "30 thẻ Cơ Hội + Vòng Quay May Mắn đồng bộ + Mưa Lì Xì khi đứng cùng ô — 100% tương tác trong game, không phạt ngoài đời!",
      },
      {
        icon: "💬",
        zh: "底部快捷气泡自带中越双语互译，点右上角「中/Việt」随时切换语言，异地联机断线自动重连！",
        vi: "Bong bóng chat nhanh tự dịch song ngữ Trung-Việt, bấm nút đổi ngôn ngữ góc trên để chuyển chế độ, tự kết nối lại khi rớt mạng!",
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
      ribbon: t("📖 游戏指南", "📖 Hướng dẫn"),
      icon: "📖",
      title: t("水豚大富翁豪华版玩法", "Luật Chơi Cờ Tỷ Phú Capybara"),
      desc: "",
      customHtmlReady: true,
      buttons: [{ text: t("开始畅玩！", "Bắt đầu!"), cls: "m-btn-green", onClick: ui.closeModal }],
    });
  }

  function setFirstTurn(pid) {
    state.firstTurn = pid === 1 ? 1 : 0;
    state.turn = state.firstTurn;
    state.camera.initialized = false;
    const starter = state.players[state.turn];
    const ticker = document.getElementById("log-ticker");
    if (ticker && starter) {
      ticker.textContent = t(
        `请${starter.nameZh}掷骰子 • 轻点城市查地契/抵押，双指自由缩放或点「🔍 全图」看全局！`,
        `Mời ${starter.nameVi} tung xúc xắc • Chạm ô xem đất, kéo 2 ngón phóng to!`
      );
    }
    refreshHUD();
  }

  return {
    state, initRenderer, getRenderer: () => renderer,
    setFirstTurn,
    enter({ mapKey, winMode, firstPlayer = 0 }) {
      state.active = true;
      resetGameData({ mapKey, winMode, firstPlayer });
      ensureMapAssetsLoaded(state.mapKey);
      if (renderer) { renderer.resize(); renderer.start(); }
      sound.playBgm(state.mapKey);
      const starter = state.players[state.turn];
      const ticker = document.getElementById("log-ticker");
      if (ticker && starter) {
        ticker.textContent = t(
          `请${starter.nameZh}掷骰子 • 轻点城市查地契/抵押，双指自由缩放或点「🔍 全图」看全局！`,
          `Mời ${starter.nameVi} tung xúc xắc • Chạm ô xem đất, kéo 2 ngón phóng to!`
        );
      }
      refreshHUD();
    },
    exit() {
      state.active = false;
      cancelAllPending();
      cancelRoadblockPlacement();
      if (renderer) renderer.stop();
    },
    switchMapWithConfirm() {
      const nextKey = state.mapKey === "cn" ? "vn" : "cn";
      const nextMap = MAPS[nextKey];
      ui.openModal({
        ribbon: t("🗺️ 切换地图确认", "🗺️ Xác nhận đổi bản đồ"),
        icon: nextKey === "cn" ? "🇨🇳" : "🇻🇳",
        title: t(`切换到 ${nextMap.nameZh}？`, `Chuyển sang ${nextMap.nameVi}?`),
        desc: t("切换地图将重新开启一局新游戏，确定继续吗？", "Đổi bản đồ sẽ bắt đầu ván mới. Bạn chắc chắn chứ?"),
        buttons: [
          {
            text: t("确认切换", "Chuyển ngay"), cls: "m-btn-green",
            onClick: () => {
              ui.closeModal();
              const pick = ui.pickFirstTurn ? ui.pickFirstTurn() : { mode: "lulu", winner: 0, duel: null };
              ensureMapAssetsLoaded(nextKey);
              resetGameData({ mapKey: nextKey, firstPlayer: pick.winner });
              sound.playBgm(nextKey);
              const msg = t(`已切换至：${nextMap.nameZh}`, `Đã chuyển sang: ${nextMap.nameVi}`);
              syncOnline("MAP_SWITCH", { toast: msg }); ui.showToast(msg); refreshHUD();
              if (ui.announceFirstTurn) ui.announceFirstTurn(pick, { onApplyWinner: setFirstTurn });
            },
          },
          { text: t("取消", "Hủy"), cls: "m-btn-gray", onClick: ui.closeModal },
        ],
      });
    },
    syncFull() { syncOnline("SYNC_FULL"); },
    getSyncStats: () => syncQueue.getStats(),
    handleRemoteMessage, handleRollDice,
    openEventCardModal, openWinnerVoucherModal,
    openItemBagModal, openAssetsModal, openWeatherModal, openRulesModal,
    cancelRoadblockPlacement,
    toggleCameraView: () => renderer && renderer.toggleCameraView(),
    refreshHUD,
  };
}
