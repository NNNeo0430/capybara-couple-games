import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { sound, WAVE2_SFX_HOOKS } from "../js/audio.js?v=23";
import {
  playStageTransition,
  celebrateVictory,
  showUnifiedSettlement,
  dismissUnifiedSettlement,
  attachButtonFeedback,
  spawnFloatingBadge,
} from "../js/fx.js?v=23";
import { net } from "../js/network.js?v=23";
import { createLudoEngine } from "../js/games/ludo.js";
import { createMemoryEngine } from "../js/games/memory.js";
import { createGomokuEngine } from "../js/games/gomoku.js";
import { createSuikaEngine } from "../js/games/suika.js";
import { createReactionEngine } from "../js/games/reaction.js";
import { createRhythmEngine } from "../js/games/rhythm.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const WAVE2_GAMES = [
  { key: "ludo", file: "js/games/ludo.js", factory: createLudoEngine },
  { key: "memory", file: "js/games/memory.js", factory: createMemoryEngine },
  { key: "gomoku", file: "js/games/gomoku.js", factory: createGomokuEngine },
  { key: "suika", file: "js/games/suika.js", factory: createSuikaEngine },
  { key: "reaction", file: "js/games/reaction.js", factory: createReactionEngine },
  { key: "rhythm", file: "js/games/rhythm.js", factory: createRhythmEngine },
];

function stripJsComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
}

function createMockUi() {
  const toasts = [];
  const modals = [];
  const records = [];
  return {
    toasts,
    modals,
    records,
    showToast: (msg) => toasts.push(String(msg || "")),
    openModal: (cfg) => modals.push(cfg),
    closeModal: () => {},
    openQuickChatModal: () => {},
    backToLobby: () => {},
    recordResult: (r) => records.push(r),
  };
}

function installHeadlessEnv({ reducedMotion = true } = {}) {
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };

  const listeners = new Map();
  const addListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
  };
  const removeListener = (type, fn) => {
    listeners.get(type)?.delete(fn);
  };

  let rafSeq = 1;
  const rafTimers = new Map();
  globalThis.requestAnimationFrame = (cb) => {
    const id = rafSeq++;
    const tid = setTimeout(() => {
      rafTimers.delete(id);
      try { cb(performance.now()); } catch {}
    }, 8);
    rafTimers.set(id, tid);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    const tid = rafTimers.get(id);
    if (tid) {
      clearTimeout(tid);
      rafTimers.delete(id);
    }
  };

  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener: addListener,
    removeEventListener: removeListener,
    matchMedia: () => ({ matches: reducedMotion }),
    visualViewport: {
      addEventListener: (t, fn) => addListener(`vv:${t}`, fn),
      removeEventListener: (t, fn) => removeListener(`vv:${t}`, fn),
    },
    getComputedStyle: () => ({ position: "relative" }),
  };

  globalThis.document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => addListener(`doc:${t}`, fn),
    removeEventListener: (t, fn) => removeListener(`doc:${t}`, fn),
    body: null,
  };

  return {
    listeners,
    restore() {
      for (const tid of rafTimers.values()) clearTimeout(tid);
      rafTimers.clear();
      if (saved.window === undefined) delete globalThis.window;
      else globalThis.window = saved.window;
      if (saved.document === undefined) delete globalThis.document;
      else globalThis.document = saved.document;
      if (saved.requestAnimationFrame === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = saved.requestAnimationFrame;
      if (saved.cancelAnimationFrame === undefined) delete globalThis.cancelAnimationFrame;
      else globalThis.cancelAnimationFrame = saved.cancelAnimationFrame;
    },
  };
}

function withOnlineNet(role, fn) {
  const prevMode = net.mode;
  const prevRole = net.role;
  const prevSend = net.send;
  const sent = [];
  net.mode = "online";
  net.role = role;
  net.send = (payload) => sent.push(payload);
  return Promise.resolve()
    .then(() => fn(sent))
    .finally(() => {
      net.mode = prevMode;
      net.role = prevRole;
      net.send = prevSend;
    });
}

async function waitUntil(predicate, timeoutMs = 2000, stepMs = 15) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await wait(stepMs);
  }
  return predicate();
}

// ==================== 1. Source-Level Static Contracts ====================

test("Wave-2 static guard: all 6 game engines wire sync_queue, expose getSyncStats/destroy, have zero shadowBlur/offset reflows & strict ?v=23 imports", () => {
  for (const g of WAVE2_GAMES) {
    const raw = fs.readFileSync(path.join(ROOT, g.file), "utf-8");
    const code = stripJsComments(raw);

    assert.match(code, /createAnimationSyncQueue/, `${g.file} must wire createAnimationSyncQueue`);
    assert.match(code, /getSyncStats/, `${g.file} must expose getSyncStats()`);
    assert.match(code, /\bdestroy\b/, `${g.file} must expose destroy()`);

    // Zero canvas shadowBlur (heavy GPU/CPU blur kills headless/mobile FPS)
    assert.equal(/\bshadowBlur\b/.test(code), false, `${g.file} must not use shadowBlur`);

    // Zero hot-path forced reflow reads via offsetWidth / offsetHeight
    assert.equal(
      /\.(offsetWidth|offsetHeight)\b/.test(code),
      false,
      `${g.file} must not read offsetWidth/offsetHeight`
    );

    // Every relative ESM import specifier must carry ?v=23 cache-buster
    const importMatches = [...code.matchAll(/\bfrom\s+["'](\.[^"']+)["']/g)];
    assert.ok(importMatches.length >= 4, `${g.file} should have relative ESM imports`);
    for (const m of importMatches) {
      const spec = m[1];
      assert.match(
        spec,
        /\.js\?v=23$/,
        `${g.file} has illegal non-?v=23 relative import: ${spec}`
      );
    }
  }
});

// ==================== 2. Audio & FX No-Browser Safety ====================

test("js/audio.js: all 22 WAVE2_SFX_HOOKS and 15 Monopoly/UNO hooks exist and run safely without browser globals", () => {
  assert.equal(typeof globalThis.window, "undefined", "Expected pure Node env (no window)");
  assert.equal(typeof globalThis.document, "undefined", "Expected pure Node env (no document)");

  assert.equal(WAVE2_SFX_HOOKS.length, 22, "WAVE2_SFX_HOOKS must contain exactly 22 hooks");
  assert.equal(new Set(WAVE2_SFX_HOOKS).size, 22, "WAVE2_SFX_HOOKS must contain 22 unique names");

  const wave2SampleArgs = {
    playLudoDiceRoll: [],
    playLudoDiceLand: [6],
    playLudoFly: ["shortcut"],
    playLudoKick: [],
    playLudoGoal: [true],
    playLudoVictory: [],
    playMemoryFlip: [],
    playMemoryMatch: [3],
    playMemoryMismatch: [],
    playMemoryUrgentTick: [2],
    playGomokuPlace: [true],
    playGomokuUndo: [],
    playGomokuWin: [],
    playSuikaDrop: [2],
    playSuikaMerge: [4, 2],
    playSuikaEvolve: [7],
    playSuikaDanger: [],
    playReactionSignal: [false],
    playReactionJudge: ["S"],
    playReactionStreak: [3],
    playRhythmJudge: ["perfect", 12, 1],
    playRhythmFever: [true],
  };

  for (const hookName of WAVE2_SFX_HOOKS) {
    assert.equal(typeof sound[hookName], "function", `Missing Wave-2 SFX hook on sound: ${hookName}`);
    assert.doesNotThrow(
      () => sound[hookName](...(wave2SampleArgs[hookName] || [])),
      `Wave-2 SFX hook threw in Node env: ${hookName}`
    );
  }

  const legacyMonoUnoHooks = [
    ["playMonopolyDiceRoll", []],
    ["playMonopolyDiceLand", [5]],
    ["playMonopolyHop", [2]],
    ["playMonopolyCoin", [true]],
    ["playMonopolyCardFlip", []],
    ["playMonopolyBuyBuild", [2]],
    ["playMonopolyBankrupt", []],
    ["playMonopolyVictory", []],
    ["playUnoPlay", []],
    ["playUnoDraw", []],
    ["playUnoPenalty", [4]],
    ["playUnoWild", []],
    ["playUnoCall", []],
    ["playUnoAction", ["skip"]],
    ["playUnoVictory", []],
  ];
  assert.ok(legacyMonoUnoHooks.length >= 14);
  for (const [hookName, args] of legacyMonoUnoHooks) {
    assert.equal(typeof sound[hookName], "function", `Missing Monopoly/UNO SFX hook: ${hookName}`);
    assert.doesNotThrow(
      () => sound[hookName](...args),
      `Monopoly/UNO SFX hook threw in Node env: ${hookName}`
    );
  }
});

test("js/fx.js: all shared FX exports are safely callable in pure Node environment", async () => {
  assert.equal(typeof globalThis.window, "undefined");
  assert.equal(typeof globalThis.document, "undefined");

  assert.equal(typeof playStageTransition, "function");
  assert.equal(typeof celebrateVictory, "function");
  assert.equal(typeof showUnifiedSettlement, "function");
  assert.equal(typeof dismissUnifiedSettlement, "function");
  assert.equal(typeof attachButtonFeedback, "function");
  assert.equal(typeof spawnFloatingBadge, "function");

  assert.doesNotThrow(() => playStageTransition(null, { direction: "enter" }));
  assert.doesNotThrow(() => celebrateVictory({ title: "Victory", color: "#ffca28", intensity: "high" }));
  assert.doesNotThrow(() => dismissUnifiedSettlement());
  assert.doesNotThrow(() => attachButtonFeedback());
  assert.equal(spawnFloatingBadge(null, { text: "+100", color: "#ff8f00" }), null);

  let closed = false;
  await assert.doesNotReject(async () => {
    await showUnifiedSettlement({
      title: "QA Check",
      winnerName: "Lulu",
      autoCloseMs: 500,
      onClose: () => { closed = true; },
    });
  });
  assert.equal(closed, true, "showUnifiedSettlement should invoke onClose cleanly without DOM");
});

// ==================== 3. Per-Game Runtime Sync Queue, Dedup & Destroy Tests ====================

test("Ludo runtime: queues LUDO_ROLL & LUDO_MOVE mid-animation, deduplicates _mid, and destroys cleanly", async (t) => {
  const env = installHeadlessEnv({ reducedMotion: true });
  let eng = null;
  t.after(() => { try { eng?.destroy(); } finally { env.restore(); } });

  await withOnlineNet(1, async () => {
    eng = createLudoEngine(createMockUi());
    assert.equal(typeof eng.getSyncStats, "function");
    assert.equal(typeof eng.destroy, "function");

    eng.enter({ playerCount: 2, firstPlayer: 0 });
    assert.equal(eng.state.active, true);
    assert.deepEqual(eng.state.players[0].tokens, [0, -1, -1, -1]);

    // Burst remote LUDO_ROLL (6) + duplicate _mid + LUDO_MOVE (takeoff token 1) + duplicate _mid
    // followed by another LUDO_ROLL (4) while the previous animation/move is running
    eng.handleRemoteMessage({
      gameType: "ludo",
      eventType: "LUDO_ROLL",
      _mid: "ludo_m1",
      turnIdx: 0,
      extra: { roll: 6 },
    });
    eng.handleRemoteMessage({
      gameType: "ludo",
      eventType: "LUDO_ROLL",
      _mid: "ludo_m1", // duplicate redelivery
      turnIdx: 0,
      extra: { roll: 6 },
    });
    eng.handleRemoteMessage({
      gameType: "ludo",
      eventType: "LUDO_MOVE",
      _mid: "ludo_m2",
      turnIdx: 0,
      extra: { tokenIdx: 1, roll: 6 },
    });
    eng.handleRemoteMessage({
      gameType: "ludo",
      eventType: "LUDO_MOVE",
      _mid: "ludo_m2", // duplicate redelivery
      turnIdx: 0,
      extra: { tokenIdx: 1, roll: 6 },
    });
    eng.handleRemoteMessage({
      gameType: "ludo",
      eventType: "LUDO_ROLL",
      _mid: "ludo_m3",
      turnIdx: 0,
      extra: { roll: 4 },
    });

    // Wait for activeMove to start and complete it deterministically (since headless canvas ctx is null)
    const movedStarted = await waitUntil(() => Boolean(eng.state.activeMove), 1500);
    assert.equal(movedStarted, true, "LUDO_MOVE should start activeMove animation");
    // While moving, the queued follow-up LUDO_ROLL (m3) must still be pending and not dropped!
    assert.ok(eng.getSyncStats().pendingCount >= 1, "Follow-up LUDO_ROLL must queue while activeMove runs");
    eng.state.activeMove.onComplete();

    const drained = await waitUntil(
      () => !eng.getSyncStats().processing && eng.getSyncStats().pendingCount === 0 && eng.getSyncStats().processedCount >= 3,
      2000
    );
    assert.equal(drained, true, "Ludo syncQueue should drain all 3 unique messages");

    const stats = eng.getSyncStats();
    assert.equal(stats.processedCount, 3);
    assert.equal(stats.droppedDuplicates, 2);
    assert.equal(eng.state.players[0].tokens[1], 0, "Token 1 must have taken off to track progress 0");
    assert.equal(eng.state.diceVal, 4, "Queued follow-up LUDO_ROLL(4) must have applied after move finished");

    assert.doesNotThrow(() => eng.destroy());
    assert.doesNotThrow(() => eng.destroy());
    assert.equal(eng.state.active, false);
    assert.equal(eng.getSyncStats().pendingCount, 0);
  });
});

test("Memory runtime: queues remote MEM_FLIP during busy resolution, deduplicates _mid, and destroys cleanly", async (t) => {
  const env = installHeadlessEnv({ reducedMotion: true });
  let eng = null;
  t.after(() => { try { eng?.destroy(); } finally { env.restore(); } });

  await withOnlineNet(1, async () => {
    eng = createMemoryEngine(createMockUi());
    assert.equal(typeof eng.getSyncStats, "function");
    assert.equal(typeof eng.destroy, "function");

    eng.enter({ gridMode: "4x4", vsAi: false, firstPlayer: 0 });
    // Arrange deterministic board: [0,1] mismatch (dish 0 vs 1), [2,3] match (dish 2 vs 2)
    eng.state.cards[0].dishId = 0;
    eng.state.cards[1].dishId = 1;
    eng.state.cards[2].dishId = 2;
    eng.state.cards[3].dishId = 2;
    eng.state.turn = 0;

    // Open mismatched pair (0, 1) via remote MEM_FLIP -> triggers busy window!
    eng.handleRemoteMessage({ gameType: "memory", eventType: "MEM_FLIP", idx: 0, _mid: "mem_1" });
    eng.handleRemoteMessage({ gameType: "memory", eventType: "MEM_FLIP", idx: 1, _mid: "mem_2" });

    const enteredBusy = await waitUntil(() => eng.state.busy === true, 1000, 5);
    assert.equal(enteredBusy, true, "Memory should enter busy resolution state after opening 2 cards");

    // While busy === true, queue matching pair (2, 3) + duplicate _mid
    eng.handleRemoteMessage({ gameType: "memory", eventType: "MEM_FLIP", idx: 2, _mid: "mem_3" });
    eng.handleRemoteMessage({ gameType: "memory", eventType: "MEM_FLIP", idx: 2, _mid: "mem_3" }); // dup
    eng.handleRemoteMessage({ gameType: "memory", eventType: "MEM_FLIP", idx: 3, _mid: "mem_4" });

    assert.ok(eng.getSyncStats().pendingCount >= 1 || eng.getSyncStats().processing, "Remote flips during busy must queue");

    const drained = await waitUntil(
      () => !eng.state.busy && !eng.getSyncStats().processing && eng.getSyncStats().pendingCount === 0 && eng.getSyncStats().processedCount >= 4,
      2500
    );
    assert.equal(drained, true, "Memory syncQueue should drain cleanly after busy resolves");

    const stats = eng.getSyncStats();
    assert.equal(stats.processedCount, 4);
    assert.equal(stats.droppedDuplicates, 1);
    assert.equal(eng.state.cards[0].flipped, false, "Mismatched card 0 should have flipped back");
    assert.equal(eng.state.cards[1].flipped, false, "Mismatched card 1 should have flipped back");
    assert.equal(eng.state.cards[2].matched, true, "Queued match card 2 should be matched");
    assert.equal(eng.state.cards[3].matched, true, "Queued match card 3 should be matched");
    assert.equal(eng.state.pairs[1], 1, "Turn switched to player 1 who then scored the queued pair");

    assert.doesNotThrow(() => eng.destroy());
    assert.equal(eng.state.active, false);
    assert.equal(eng.getSyncStats().pendingCount, 0);
  });
});

test("Gomoku runtime: queues GMK_MOVE & GMK_UNDO in order, deduplicates _mid, and destroys cleanly", async (t) => {
  const env = installHeadlessEnv({ reducedMotion: true });
  let eng = null;
  t.after(() => { try { eng?.destroy(); } finally { env.restore(); } });

  await withOnlineNet(1, async () => {
    eng = createGomokuEngine(createMockUi());
    assert.equal(typeof eng.getSyncStats, "function");
    assert.equal(typeof eng.destroy, "function");

    eng.enter({ vsAi: false, firstPlayer: 0 });
    eng.handleRemoteMessage({ gameType: "gomoku", eventType: "GMK_MOVE", r: 7, c: 7, player: 0, _mid: "gmk_1" });
    eng.handleRemoteMessage({ gameType: "gomoku", eventType: "GMK_MOVE", r: 7, c: 7, player: 0, _mid: "gmk_1" }); // dup
    eng.handleRemoteMessage({ gameType: "gomoku", eventType: "GMK_MOVE", r: 7, c: 8, player: 1, _mid: "gmk_2" });
    eng.handleRemoteMessage({ gameType: "gomoku", eventType: "GMK_UNDO", _mid: "gmk_3" });
    eng.handleRemoteMessage({ gameType: "gomoku", eventType: "GMK_UNDO", _mid: "gmk_3" }); // dup

    const drained = await waitUntil(
      () => !eng.getSyncStats().processing && eng.getSyncStats().pendingCount === 0 && eng.getSyncStats().processedCount >= 3,
      1500
    );
    assert.equal(drained, true);

    const stats = eng.getSyncStats();
    assert.equal(stats.processedCount, 3);
    assert.equal(stats.droppedDuplicates, 2);
    assert.equal(eng.state.history.length, 1);
    assert.equal(eng.state.board[7][7], 0);
    assert.equal(eng.state.board[7][8], -1, "Second stone must have been undone cleanly");
    assert.equal(eng.state.undoGhostAnims.length, 1, "Undo ghost animation should be spawned");

    assert.doesNotThrow(() => eng.destroy());
    assert.equal(eng.state.active, false);
    assert.equal(eng.getSyncStats().pendingCount, 0);
  });
});

test("Suika runtime: coalesces SUIKA_TICK, deduplicates SUIKA_ATTACK, and destroys cleanly", async (t) => {
  const env = installHeadlessEnv({ reducedMotion: true });
  let eng = null;
  t.after(() => { try { eng?.destroy(); } finally { env.restore(); } });

  await withOnlineNet(1, async () => {
    const mockUi = createMockUi();
    eng = createSuikaEngine(mockUi);
    assert.equal(typeof eng.getSyncStats, "function");
    assert.equal(typeof eng.destroy, "function");

    eng.enter({ mode: "race" });
    const initialBalls = eng.state.balls.length;

    // Fire 3 rapid SUIKA_TICK updates (coalescingKey: "SUIKA_TICK") + duplicate SUIKA_ATTACK
    eng.handleRemoteMessage({ gameType: "suika", eventType: "SUIKA_TICK", score: 120, maxTier: 2, _mid: "sk_t1" });
    eng.handleRemoteMessage({ gameType: "suika", eventType: "SUIKA_TICK", score: 260, maxTier: 3, _mid: "sk_t2" });
    eng.handleRemoteMessage({ gameType: "suika", eventType: "SUIKA_TICK", score: 480, maxTier: 5, _mid: "sk_t3" });
    eng.handleRemoteMessage({ gameType: "suika", eventType: "SUIKA_ATTACK", score: 480, maxTier: 5, _mid: "sk_a1" });
    eng.handleRemoteMessage({ gameType: "suika", eventType: "SUIKA_ATTACK", score: 480, maxTier: 5, _mid: "sk_a1" }); // dup
    eng.handleRemoteMessage({ gameType: "suika", eventType: "SUIKA_ATTACK", score: 520, maxTier: 5, _mid: "sk_a2" });

    const drained = await waitUntil(
      () => !eng.getSyncStats().processing && eng.getSyncStats().pendingCount === 0 && eng.state.oppScore === 520,
      1500
    );
    assert.equal(drained, true);

    const stats = eng.getSyncStats();
    assert.equal(stats.droppedDuplicates, 1, "Duplicate SUIKA_ATTACK _mid must be dropped");
    assert.equal(eng.state.oppScore, 520);
    assert.equal(eng.state.oppMaxTier, 5);
    assert.equal(mockUi.toasts.length, 2, "Exactly 2 unique SUIKA_ATTACKs must execute (duplicate suppressed)");
    // Two tier-2 garbage balls spawn (and may immediately merge into 1 tier-3 ball if dropX overlaps)
    const spawnedCount = eng.state.balls.length - initialBalls;
    assert.ok(
      spawnedCount === 2 || (spawnedCount === 1 && eng.state.balls[0]?.tier === 3),
      `Expected 2 garbage balls (or 1 merged tier-3), got count=${spawnedCount}`
    );
    // Because ticks 2 and 3 coalesced while tick 1 was running, processedCount < total unique sent (5)
    assert.ok(stats.processedCount <= 4, `Expected SUIKA_TICK coalescing, got processedCount=${stats.processedCount}`);

    assert.doesNotThrow(() => eng.destroy());
    assert.equal(eng.state.active, false);
    assert.equal(eng.getSyncStats().pendingCount, 0);
  });
});

test("Reaction runtime: zero-latency direct passthrough + _mid dedup for RX_SIGNAL/RX_TAP, queued RX_RESULT/SYNC_FULL, and clean destroy", async (t) => {
  const env = installHeadlessEnv({ reducedMotion: true });
  let guest = null;
  let host = null;
  t.after(() => {
    try { guest?.destroy(); } catch {}
    try { host?.destroy(); } catch {}
    env.restore();
  });

  // Guest side: RX_SIGNAL direct passthrough, RX_RESULT & SYNC_FULL queued
  await withOnlineNet(1, async () => {
    guest = createReactionEngine(createMockUi());
    assert.equal(typeof guest.getSyncStats, "function");
    assert.equal(typeof guest.destroy, "function");

    guest.enter({ targetWins: 3, vsAi: false });
    guest.state.phase = "waiting";

    // RX_SIGNAL must apply SYNCHRONOUSLY (zero queue hop!)
    guest.handleRemoteMessage({
      gameType: "reaction",
      eventType: "RX_SIGNAL",
      signalType: "good",
      seq: 7,
      _mid: "rx_sig_7",
    });
    assert.equal(guest.state.phase, "signal_good", "RX_SIGNAL must passthrough synchronously");
    assert.equal(guest.state.signalSeq, 7);
    assert.equal(guest.getSyncStats().directProcessed, 1);
    assert.equal(guest.getSyncStats().processedCount, 0, "RX_SIGNAL must bypass syncQueue");

    // Duplicate RX_SIGNAL _mid must be dropped by direct dedup table
    guest.handleRemoteMessage({
      gameType: "reaction",
      eventType: "RX_SIGNAL",
      signalType: "trap",
      seq: 8,
      _mid: "rx_sig_7",
    });
    assert.equal(guest.state.phase, "signal_good", "Duplicate RX_SIGNAL must be ignored");
    assert.equal(guest.getSyncStats().directDroppedDuplicates, 1);

    // RX_RESULT and SYNC_FULL must enqueue in syncQueue with dedup & coalescing
    guest.handleRemoteMessage({
      gameType: "reaction",
      eventType: "RX_RESULT",
      roundNum: 1,
      winnerPid: 1,
      scores: [0, 1],
      reason: "good_hit",
      ms: 178,
      _mid: "rx_res_1",
    });
    guest.handleRemoteMessage({
      gameType: "reaction",
      eventType: "RX_RESULT",
      roundNum: 1,
      winnerPid: 1,
      scores: [0, 1],
      reason: "good_hit",
      ms: 178,
      _mid: "rx_res_1", // dup
    });
    guest.handleRemoteMessage({
      gameType: "reaction",
      eventType: "SYNC_FULL",
      targetWins: 4,
      scores: [1, 2],
      roundNum: 4,
      bestMs: 164,
      _mid: "rx_sf_1",
    });
    guest.handleRemoteMessage({
      gameType: "reaction",
      eventType: "SYNC_FULL",
      targetWins: 4,
      scores: [2, 2],
      roundNum: 5,
      bestMs: 155,
      _mid: "rx_sf_2",
    });

    const drained = await waitUntil(
      () => !guest.getSyncStats().processing && guest.getSyncStats().pendingCount === 0 && guest.state.roundNum === 5,
      1500
    );
    assert.equal(drained, true);
    const gStats = guest.getSyncStats();
    assert.equal(gStats.droppedDuplicates, 1, "Duplicate RX_RESULT _mid must drop in syncQueue");
    assert.ok(gStats.processedCount >= 2, "RX_RESULT and SYNC_FULL must process via syncQueue");
    assert.deepEqual(guest.state.scores, [2, 2]);
    assert.equal(guest.state.targetWins, 4);

    assert.doesNotThrow(() => guest.destroy());
    assert.equal(guest.state.active, false);
    assert.equal(guest.getSyncStats().pendingCount, 0);
  });

  // Host side: RX_TAP direct passthrough + _mid dedup
  await withOnlineNet(0, async () => {
    host = createReactionEngine(createMockUi());
    host.enter({ targetWins: 3, vsAi: false });
    host.state.phase = "signal_good";
    host.state.signalSeq = 11;
    host.state.pendingOnlineHits = {};

    host.handleRemoteMessage({
      gameType: "reaction",
      eventType: "RX_TAP",
      pid: 1,
      kind: "good_hit",
      seq: 11,
      ms: 192,
      _mid: "rx_tap_11",
    });
    assert.equal(host.state.pendingOnlineHits[1], 192, "RX_TAP must register synchronously on Host");
    assert.equal(host.getSyncStats().directProcessed, 1);

    host.handleRemoteMessage({
      gameType: "reaction",
      eventType: "RX_TAP",
      pid: 1,
      kind: "good_hit",
      seq: 11,
      ms: 99,
      _mid: "rx_tap_11", // dup must not overwrite!
    });
    assert.equal(host.state.pendingOnlineHits[1], 192, "Duplicate RX_TAP must not overwrite ms");
    assert.equal(host.getSyncStats().directDroppedDuplicates, 1);

    assert.doesNotThrow(() => host.destroy());
    assert.equal(host.state.active, false);
  });
});

test("Rhythm runtime: coalesces RHY_TICK, queues RHY_FINISH with _mid dedup, and destroys cleanly", async (t) => {
  const env = installHeadlessEnv({ reducedMotion: true });
  let eng = null;
  t.after(() => { try { eng?.destroy(); } finally { env.restore(); } });

  await withOnlineNet(0, async () => {
    eng = createRhythmEngine(createMockUi());
    assert.equal(typeof eng.getSyncStats, "function");
    assert.equal(typeof eng.destroy, "function");

    eng.enter({ track: "chill", vsAi: false });
    assert.equal(eng.state.active, true);

    eng.handleRemoteMessage({
      gameType: "rhythm",
      eventType: "RHY_TICK",
      role: 1,
      score: 350,
      stats: { combo: 4, maxCombo: 4, perfect: 3, great: 1, good: 0, miss: 0 },
      _mid: "rhy_t1",
    });
    eng.handleRemoteMessage({
      gameType: "rhythm",
      eventType: "RHY_TICK",
      role: 1,
      score: 780,
      stats: { combo: 9, maxCombo: 9, perfect: 7, great: 2, good: 0, miss: 0 },
      _mid: "rhy_t2",
    });
    eng.handleRemoteMessage({
      gameType: "rhythm",
      eventType: "RHY_TICK",
      role: 1,
      score: 1250,
      stats: { combo: 14, maxCombo: 14, perfect: 12, great: 2, good: 0, miss: 0 },
      _mid: "rhy_t3",
    });
    eng.handleRemoteMessage({
      gameType: "rhythm",
      eventType: "RHY_TICK",
      role: 1,
      score: 9999,
      stats: { combo: 99, maxCombo: 99, perfect: 99, great: 0, good: 0, miss: 0 },
      _mid: "rhy_t3", // dup must be dropped
    });
    eng.handleRemoteMessage({
      gameType: "rhythm",
      eventType: "RHY_FINISH",
      role: 1,
      score: 1620,
      stats: { combo: 18, maxCombo: 18, perfect: 15, great: 3, good: 0, miss: 0 },
      _mid: "rhy_fin_1",
    });
    eng.handleRemoteMessage({
      gameType: "rhythm",
      eventType: "RHY_FINISH",
      role: 1,
      score: 100,
      stats: { combo: 1, maxCombo: 1, perfect: 1, great: 0, good: 0, miss: 0 },
      _mid: "rhy_fin_1", // dup must be dropped
    });

    const drained = await waitUntil(
      () => !eng.getSyncStats().processing && eng.getSyncStats().pendingCount === 0 && eng.state.oppFinished === true,
      1500
    );
    assert.equal(drained, true);

    const stats = eng.getSyncStats();
    assert.equal(stats.droppedDuplicates, 2, "Duplicate RHY_TICK & RHY_FINISH _mid must be dropped");
    assert.equal(eng.state.scores[1], 1620);
    assert.equal(eng.state.stats[1].maxCombo, 18);
    assert.equal(eng.state.oppFinished, true);
    assert.ok(stats.processedCount <= 3, `Expected RHY_TICK coalescing, got processedCount=${stats.processedCount}`);

    assert.doesNotThrow(() => eng.destroy());
    assert.equal(eng.state.active, false);
    assert.equal(eng.getSyncStats().pendingCount, 0);
  });
});
