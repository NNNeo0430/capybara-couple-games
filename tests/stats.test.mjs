import test from "node:test";
import assert from "node:assert/strict";
import {
  STATS_STORAGE_KEY,
  STATS_LEGACY_SUIKA_KEY,
  STATS_GAME_IDS,
  ACHIEVEMENTS,
  loadStats,
  saveStats,
  resetStats,
  recordGameResult,
  getStatsSummary,
} from "../js/stats.js";

function makeMemStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    _dump() { return Object.fromEntries(map.entries()); },
  };
}

test("stats engine covers all 8 games and at least 12 achievements", () => {
  assert.deepEqual(STATS_GAME_IDS, [
    "monopoly", "uno", "ludo", "memory", "gomoku", "suika", "reaction", "rhythm",
  ]);
  assert.ok(ACHIEVEMENTS.length >= 12);
});

test("legacy Suika best score auto-migrates and corrupt JSON recovers safely", () => {
  const s1 = makeMemStorage({ [STATS_LEGACY_SUIKA_KEY]: "1280" });
  const loaded = loadStats(s1);
  assert.equal(loaded.games.suika.bestScore, 1280);

  const s2 = makeMemStorage({ [STATS_STORAGE_KEY]: "{broken-json" });
  const recovered = loadStats(s2);
  assert.equal(recovered.totals.matches, 0);
  assert.equal(recovered.totals.luluWins, 0);
});

test("recording matches tracks wins, streaks, high scores, 30-entry history cap, and unlocks achievements", () => {
  const store = makeMemStorage();

  const r1 = recordGameResult({ game: "uno", winner: 0, scores: [0, 3] }, store);
  assert.ok(r1.newlyUnlocked.some((a) => a.id === "first_win"));
  assert.ok(r1.newlyUnlocked.some((a) => a.id === "uno_ace"));
  assert.equal(r1.stats.totals.luluWins, 1);
  assert.equal(r1.stats.totals.currentStreak, 1);

  recordGameResult({ game: "monopoly", winner: 0, scores: [42000, 15000], meta: { assets: 42000 } }, store);
  const r3 = recordGameResult({ game: "reaction", winner: 0, scores: [3, 0], meta: { bestMs: 195, perfectWin: true } }, store);
  assert.ok(r3.newlyUnlocked.some((a) => a.id === "streak_3"));
  assert.ok(r3.newlyUnlocked.some((a) => a.id === "arcade_speedster"));
  assert.equal(r3.stats.games.reaction.bestMs, 195);

  const r4 = recordGameResult({ game: "rhythm", winner: 1, scores: [1800, 2450], meta: { maxCombo: 26, accuracy: 96 } }, store);
  assert.equal(r4.stats.totals.lumeiWins, 1);
  assert.equal(r4.stats.totals.currentStreakOwner, 1);
  assert.equal(r4.stats.totals.currentStreak, 1);
  assert.ok(r4.stats.achievements.explorer_4);
  assert.ok(r4.stats.achievements.perfect_legend);

  // Fill remaining games to hit grand_tour_8 & suika_king
  recordGameResult({ game: "ludo", winner: 0, scores: [4, 2] }, store);
  recordGameResult({ game: "memory", winner: 1, scores: [500, 750], meta: { maxStreak: 4 } }, store);
  recordGameResult({ game: "gomoku", winner: -1, scores: [0, 0] }, store);
  const r8 = recordGameResult({ game: "suika", winner: null, scores: [1350, 0], meta: { maxTier: 8 } }, store);
  assert.ok(r8.stats.achievements.grand_tour_8);
  assert.ok(r8.stats.achievements.suika_king);

  // Recent match history stays capped at 30
  for (let i = 0; i < 35; i++) {
    recordGameResult({ game: "gomoku", winner: 0, scores: [1, 0] }, store);
  }
  const summary = getStatsSummary(store);
  assert.equal(summary.recentMatches.length, 30);
  assert.ok(summary.totals.bestStreak >= 5);
  assert.ok(summary.achievements.find((a) => a.id === "streak_5")?.unlocked);
  assert.ok(summary.achievements.find((a) => a.id === "veteran_10")?.unlocked);
  assert.equal(summary.unlockedCount, 12);

  // Reset clears everything cleanly
  const cleared = resetStats(store);
  assert.equal(cleared.totals.matches, 0);
  assert.equal(Object.keys(cleared.achievements).length, 0);
  assert.equal(cleared.recentMatches.length, 0);
});
