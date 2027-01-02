import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAnimationSyncQueue } from "../js/core/sync_queue.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("AnimationSyncQueue: remote messages arriving mid-animation queue in order without dropping steps", async () => {
  const q = createAnimationSyncQueue();
  const applied = [];
  let releaseFirstAnim;
  const firstGate = new Promise((r) => { releaseFirstAnim = r; });

  // Simulate an active Monopoly dice/hop or UNO card flight animation in progress
  q.enqueue(async () => {
    applied.push("start:DICE_ROLL_1");
    await firstGate;
    applied.push("end:DICE_ROLL_1");
  }, { id: "m1" });

  // While animation #1 is still running, 3 more sync messages arrive rapidly over WebSocket
  assert.equal(q.getStats().processing, true);
  assert.equal(q.enqueue(async () => { applied.push("TURN_END_1"); }, { id: "m2" }), true);
  assert.equal(q.enqueue(async () => { applied.push("DICE_ROLL_2"); }, { id: "m3" }), true);
  assert.equal(q.enqueue(async () => { applied.push("TURN_END_2"); }, { id: "m4" }), true);

  // hasPending() immediately notifies the active animation to fast-forward!
  assert.equal(q.hasPending(), true);
  assert.equal(q.getStats().pendingCount, 3);

  releaseFirstAnim();
  await q.waitForIdle();

  assert.deepEqual(applied, [
    "start:DICE_ROLL_1",
    "end:DICE_ROLL_1",
    "TURN_END_1",
    "DICE_ROLL_2",
    "TURN_END_2",
  ]);
  assert.equal(q.hasPending(), false);
  assert.equal(q.getStats().processedCount, 4);
  assert.equal(q.getStats().droppedDuplicates, 0);
});

test("AnimationSyncQueue: deduplicates multi-relay redeliveries so animations never replay", async () => {
  const q = createAnimationSyncQueue();
  const applied = [];

  assert.equal(q.enqueue(async () => { await wait(15); applied.push("UNO_PLAY_A"); }, { id: "pkt_101" }), true);
  // Same message id arriving again from a second MQTT relay / BroadcastChannel
  assert.equal(q.enqueue(async () => { applied.push("UNO_PLAY_A_DUP"); }, { id: "pkt_101" }), false);
  assert.equal(q.enqueue(async () => { applied.push("UNO_PLAY_B"); }, { id: "pkt_102" }), true);
  assert.equal(q.enqueue(async () => { applied.push("UNO_PLAY_B_DUP"); }, { id: "pkt_102" }), false);

  await q.waitForIdle();
  assert.deepEqual(applied, ["UNO_PLAY_A", "UNO_PLAY_B"]);
  assert.equal(q.getStats().droppedDuplicates, 2);
});

test("AnimationSyncQueue: coalesces redundant SYNC_FULL snapshots while keeping ordered moves", async () => {
  const q = createAnimationSyncQueue();
  const applied = [];
  let releaseGate;
  const gate = new Promise((r) => { releaseGate = r; });

  q.enqueue(async () => { await gate; applied.push("ANIM_0"); }, { id: "e0" });
  q.enqueue(async () => { applied.push("SYNC_FULL_OLD"); }, { id: "e1", coalescingKey: "SYNC_FULL" });
  q.enqueue(async () => { applied.push("MOVE_1"); }, { id: "e2" });
  q.enqueue(async () => { applied.push("SYNC_FULL_NEW"); }, { id: "e3", coalescingKey: "SYNC_FULL" });

  releaseGate();
  await q.waitForIdle();

  assert.deepEqual(applied, ["ANIM_0", "MOVE_1", "SYNC_FULL_NEW"]);
});

test("AnimationSyncQueue: reset discards stale queued tasks and error in one task does not wedge queue", async () => {
  const q = createAnimationSyncQueue();
  const applied = [];
  const errors = [];

  q.enqueue(async () => {
    throw new Error("simulated DOM transient error");
  }, { id: "err1", onError: (e) => errors.push(e.message) });
  q.enqueue(async () => {
    applied.push("RECOVERED_STEP");
  }, { id: "ok2" });

  await q.waitForIdle();
  assert.equal(errors.length, 1);
  assert.deepEqual(applied, ["RECOVERED_STEP"]);

  // Now verify reset discards unstarted tasks on exit/restart
  let releaseSlow;
  const slowGate = new Promise((r) => { releaseSlow = r; });
  q.enqueue(async () => { await slowGate; applied.push("STALE_RUNNING"); }, { id: "r1" });
  q.enqueue(async () => { applied.push("STALE_QUEUED"); }, { id: "r2" });
  q.reset();
  releaseSlow();
  await wait(20);

  assert.equal(applied.includes("STALE_QUEUED"), false);
  assert.equal(q.getStats().pendingCount, 0);
});

test("Monopoly & UNO engines wire sync_queue and audio exposes all 14 layered SFX hooks", () => {
  const monoSrc = fs.readFileSync(path.join(ROOT, "js/monopoly/engine.js"), "utf-8");
  const unoSrc = fs.readFileSync(path.join(ROOT, "js/uno/uno.js"), "utf-8");
  const audioSrc = fs.readFileSync(path.join(ROOT, "js/audio.js"), "utf-8");

  assert.match(monoSrc, /createAnimationSyncQueue/, "Monopoly engine must wire createAnimationSyncQueue");
  assert.match(unoSrc, /createAnimationSyncQueue/, "UNO engine must wire createAnimationSyncQueue");

  const requiredAudioHooks = [
    "playMonopolyDiceRoll",
    "playMonopolyDiceLand",
    "playMonopolyHop",
    "playMonopolyCoin",
    "playMonopolyCardFlip",
    "playMonopolyBuyBuild",
    "playMonopolyBankrupt",
    "playMonopolyVictory",
    "playUnoPlay",
    "playUnoDraw",
    "playUnoPenalty",
    "playUnoWild",
    "playUnoCall",
    "playUnoAction",
    "playUnoVictory",
  ];
  for (const fnName of requiredAudioHooks) {
    assert.ok(audioSrc.includes(`${fnName}(`), `Missing layered SFX hook in js/audio.js: ${fnName}`);
  }
});
