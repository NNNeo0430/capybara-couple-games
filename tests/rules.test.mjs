import test from "node:test";
import assert from "node:assert/strict";
import {
  calcTileRent,
  calcBuyPrice,
  calcUpgradePrice,
  calcMortgageValue,
  calcRedeemCost,
  calcTotalAssets,
  hasRegionMonopoly,
  evaluateMonopolyWinner,
  isUnoCardPlayable,
  computeNextUnoTurn,
  evaluateUnoWinner,
  computeLudoValidTokens,
  computeLudoDestination,
  checkLudoWin,
  checkGomokuFive,
  calcMemoryMatchPoints,
  evaluateMemoryWinner,
} from "../js/core/rules.js";
import { MAPS } from "../js/data/maps.js";

// ======================== Monopoly Tests ========================

test("Monopoly: buy & upgrade prices with weather multipliers", () => {
  const city = { type: "city", zh: "上海", price: 1800, region: "east" };
  assert.equal(calcBuyPrice(city, 1.0), 1800);
  assert.equal(calcBuyPrice(city, 0.85), 1530);
  assert.equal(calcUpgradePrice(city, 1.0), 1080);
  assert.equal(calcUpgradePrice(city, 0.8), 864);
  assert.equal(calcBuyPrice({ type: "chance" }, 1.0), 0);
  assert.equal(calcUpgradePrice(null, 1.0), 0);
});

test("Monopoly: regional monopoly detection on real CN/VN maps & mortgage break", () => {
  const cnTiles = MAPS.cn.tiles;
  // CN "east" region consists of indices 1 (南京), 2 (苏州), 4 (上海)
  const partialOwn = {
    1: { owner: 0, level: 1, mortgaged: false },
    2: { owner: 0, level: 1, mortgaged: false },
  };
  assert.equal(hasRegionMonopoly(cnTiles, partialOwn, 0, 1), false);
  assert.equal(hasRegionMonopoly(cnTiles, partialOwn, 0, "east"), false);

  const fullOwn = {
    ...partialOwn,
    4: { owner: 0, level: 2, mortgaged: false },
  };
  assert.equal(hasRegionMonopoly(cnTiles, fullOwn, 0, 1), true);
  assert.equal(hasRegionMonopoly(cnTiles, fullOwn, 0, 4), true);
  assert.equal(hasRegionMonopoly(cnTiles, fullOwn, 0, "east"), true);
  assert.equal(hasRegionMonopoly(cnTiles, fullOwn, 1, "east"), false);

  // Mortgaging one tile breaks monopoly
  const mortgagedOwn = {
    ...fullOwn,
    2: { owner: 0, level: 1, mortgaged: true },
  };
  assert.equal(hasRegionMonopoly(cnTiles, mortgagedOwn, 0, 1), false);

  // Non-city tile never forms monopoly
  assert.equal(hasRegionMonopoly(cnTiles, fullOwn, 0, 0), false);
  assert.equal(hasRegionMonopoly(cnTiles, fullOwn, 0, 3), false);

  // VN "southvn" region: 36 (芹苴), 38 (富国岛), 39 (胡志明)
  const vnTiles = MAPS.vn.tiles;
  const vnSouth = {
    36: { owner: 1, level: 1, mortgaged: false },
    38: { owner: 1, level: 1, mortgaged: false },
    39: { owner: 1, level: 3, mortgaged: false },
  };
  assert.equal(hasRegionMonopoly(vnTiles, vnSouth, 1, 39), true);
  assert.equal(hasRegionMonopoly(vnTiles, vnSouth, 1, "southvn"), true);
});

test("Monopoly: rent calculation with levels, monopoly bonus, weather & mortgage", () => {
  const tile = { type: "city", price: 2000, region: "north" };
  assert.equal(calcTileRent(tile, { owner: 0, level: 1, mortgaged: false }), 700);
  assert.equal(calcTileRent(tile, { owner: 0, level: 2, mortgaged: false }), 1400);
  assert.equal(calcTileRent(tile, { owner: 0, level: 3, mortgaged: false }), 2100);
  assert.equal(calcTileRent(tile, { owner: 0, level: 2, mortgaged: false }, { hasMonopoly: true }), 2100);
  assert.equal(
    calcTileRent(tile, { owner: 0, level: 2, mortgaged: false }, { hasMonopoly: true, weatherRentMul: 1.25 }),
    2625
  );
  // Mortgaged property collects zero rent
  assert.equal(calcTileRent(tile, { owner: 0, level: 3, mortgaged: true }, { hasMonopoly: true }), 0);
  assert.equal(calcTileRent(tile, null), 0);
});

test("Monopoly: mortgage value, redeem cost, and total assets valuation", () => {
  const tiles = [
    { type: "start" },
    { type: "city", price: 1000, region: "east" },
    { type: "city", price: 2000, region: "north" },
  ];

  // Lv.1 invested = 1000 -> mortgage = 600 -> redeem = round(600 * 1.12) = 672
  assert.equal(calcMortgageValue(tiles[1], { owner: 0, level: 1 }), 600);
  assert.equal(calcRedeemCost(tiles[1], { owner: 0, level: 1 }), 672);

  // Lv.3 on 2000 -> invested = 2000 + 2 * 1200 = 4400 -> mortgage = 2640 -> redeem = round(2640 * 1.12) = 2957
  assert.equal(calcMortgageValue(tiles[2], { owner: 0, level: 3 }), 2640);
  assert.equal(calcRedeemCost(tiles[2], { owner: 0, level: 3 }), 2957);

  // Total assets: active counts 100% invested, mortgaged counts 40% invested
  const ownership = {
    1: { owner: 0, level: 2, mortgaged: false }, // 1000 + 600 = 1600
    2: { owner: 0, level: 1, mortgaged: true },  // round(2000 * 0.4) = 800
  };
  assert.equal(calcTotalAssets({ id: 0, money: 10000 }, tiles, ownership), 12400);
  assert.equal(calcTotalAssets({ id: 1, money: 5000 }, tiles, ownership), 5000);
});

test("Monopoly: win condition evaluation (bankrupt, target40k, rounds25)", () => {
  const tiles = MAPS.cn.tiles;
  const ownership = {
    10: { owner: 0, level: 3, mortgaged: false }, // 2000 + 2400 = 4400
  };

  // Bankruptcy immediately ends game
  const bankRes = evaluateMonopolyWinner({
    players: [{ id: 0, money: 5000 }, { id: 1, money: -200 }],
    tiles,
    ownership,
    winMode: "bankrupt",
    round: 3,
  });
  assert.equal(bankRes.finished, true);
  assert.equal(bankRes.reason, "bankrupt");
  assert.equal(bankRes.winnerId, 0);
  assert.equal(bankRes.loserId, 1);

  // target40k triggers when total assets >= 40,000
  const targetNotYet = evaluateMonopolyWinner({
    players: [{ id: 0, money: 35000 }, { id: 1, money: 20000 }],
    tiles,
    ownership,
    winMode: "target40k",
    round: 8,
  });
  assert.equal(targetNotYet.finished, false); // 35000 + 4400 = 39400 < 40000

  const targetHit = evaluateMonopolyWinner({
    players: [{ id: 0, money: 36000 }, { id: 1, money: 20000 }],
    tiles,
    ownership,
    winMode: "target40k",
    round: 8,
  });
  assert.equal(targetHit.finished, true);
  assert.equal(targetHit.reason, "target40k");
  assert.equal(targetHit.winnerId, 0);

  // rounds25 only triggers once round > 25
  const r25Active = evaluateMonopolyWinner({
    players: [{ id: 0, money: 18000 }, { id: 1, money: 25000 }],
    tiles,
    ownership,
    winMode: "rounds25",
    round: 25,
  });
  assert.equal(r25Active.finished, false);

  const r26Done = evaluateMonopolyWinner({
    players: [{ id: 0, money: 18000 }, { id: 1, money: 25000 }],
    tiles,
    ownership,
    winMode: "rounds25",
    round: 26,
  });
  assert.equal(r26Done.finished, true);
  assert.equal(r26Done.reason, "rounds25");
  assert.equal(r26Done.winnerId, 1);
  assert.equal(r26Done.loserId, 0);
});

// ======================== UNO Tests ========================

test("UNO: card playability rules (color, number, action symbol, wild)", () => {
  const topRed7 = { color: "red", kind: "number", value: 7 };
  assert.equal(isUnoCardPlayable({ color: "red", kind: "number", value: 2 }, topRed7, "red"), true);
  assert.equal(isUnoCardPlayable({ color: "blue", kind: "number", value: 7 }, topRed7, "red"), true);
  assert.equal(isUnoCardPlayable({ color: "wild", kind: "wild", value: "wild" }, topRed7, "red"), true);
  assert.equal(isUnoCardPlayable({ color: "wild", kind: "wild4", value: "wild4" }, topRed7, "red"), true);
  assert.equal(isUnoCardPlayable({ color: "green", kind: "number", value: 3 }, topRed7, "red"), false);

  // Action symbol match across colors
  const topBlueSkip = { color: "blue", kind: "skip", value: "skip" };
  assert.equal(isUnoCardPlayable({ color: "yellow", kind: "skip", value: "skip" }, topBlueSkip, "blue"), true);
  assert.equal(isUnoCardPlayable({ color: "yellow", kind: "reverse", value: "reverse" }, topBlueSkip, "blue"), false);

  // After wild recolor to green, green matches even though topCard.color is "wild"
  const topWild = { color: "wild", kind: "wild", value: "wild" };
  assert.equal(isUnoCardPlayable({ color: "green", kind: "number", value: 1 }, topWild, "green"), true);
  assert.equal(isUnoCardPlayable({ color: "red", kind: "number", value: 1 }, topWild, "green"), false);
  assert.equal(isUnoCardPlayable(null, topRed7, "red"), false);
});

test("UNO: turn transitions for 2P/3P/4P with skip, reverse, draw2, wild4", () => {
  // 2-player Reverse acts as Skip (same player goes again!)
  const rev2 = computeNextUnoTurn({ currentIdx: 0, direction: 1, playerCount: 2, cardKind: "reverse" });
  assert.equal(rev2.nextIdx, 0);
  assert.equal(rev2.actedAsSkip, true);
  assert.equal(rev2.direction, 1);

  // 4-player Reverse flips direction and advances 1 in new direction
  const rev4 = computeNextUnoTurn({ currentIdx: 0, direction: 1, playerCount: 4, cardKind: "reverse" });
  assert.equal(rev4.direction, -1);
  assert.equal(rev4.nextIdx, 3);
  assert.equal(rev4.actedAsSkip, false);

  // 3-player Skip from idx 2 clockwise skips 0 and lands on 1
  const skip3 = computeNextUnoTurn({ currentIdx: 2, direction: 1, playerCount: 3, cardKind: "skip" });
  assert.equal(skip3.skippedIdx, 0);
  assert.equal(skip3.nextIdx, 1);

  // 4-player Draw2 CCW from idx 1 penalizes 0 and advances to 3
  const d2 = computeNextUnoTurn({ currentIdx: 1, direction: -1, playerCount: 4, cardKind: "draw2" });
  assert.equal(d2.penaltyTargetIdx, 0);
  assert.equal(d2.penaltyCount, 2);
  assert.equal(d2.nextIdx, 3);

  // 2-player Wild4 from idx 0 penalizes 1 and returns turn to 0
  const w4 = computeNextUnoTurn({ currentIdx: 0, direction: 1, playerCount: 2, cardKind: "wild4" });
  assert.equal(w4.penaltyTargetIdx, 1);
  assert.equal(w4.penaltyCount, 4);
  assert.equal(w4.nextIdx, 0);

  // Winner check
  assert.equal(evaluateUnoWinner([{ hand: [1, 2] }, { hand: [3] }]), -1);
  assert.equal(evaluateUnoWinner([{ hand: [1] }, { hand: [] }]), 1);
});

// ======================== Ludo Tests ========================

test("Ludo: valid tokens, takeoff, bounce-back, shortcuts, and win detection", () => {
  // Yard tokens (-1) require 5 or 6; goal tokens (56) are never movable
  assert.deepEqual(computeLudoValidTokens([-1, -1, 10, 56], 3), [2]);
  assert.deepEqual(computeLudoValidTokens([-1, -1, 10, 56], 5), [0, 1, 2]);
  assert.deepEqual(computeLudoValidTokens([-1, -1, 10, 56], 6), [0, 1, 2]);
  assert.deepEqual(computeLudoValidTokens([-1, -1, -1, -1], 4), []);

  // Takeoff from yard
  const takeoffFail = computeLudoDestination(-1, 4);
  assert.equal(takeoffFail.valid, false);
  const takeoffOk = computeLudoDestination(-1, 5);
  assert.equal(takeoffOk.valid, true);
  assert.equal(takeoffOk.tookOff, true);
  assert.equal(takeoffOk.finalProg, 0);

  // Exact goal arrival (no bounce)
  const exactGoal = computeLudoDestination(54, 2);
  assert.equal(exactGoal.bounced, false);
  assert.equal(exactGoal.finalProg, 56);
  assert.deepEqual(exactGoal.steps, [55, 56]);

  // Bounce-back past 56: 54 + 5 => 55, 56, 55, 54, 53
  const bounced = computeLudoDestination(54, 5);
  assert.equal(bounced.bounced, true);
  assert.equal(bounced.finalProg, 53);
  assert.deepEqual(bounced.steps, [55, 56, 55, 54, 53]);

  // Super Flight shortcut (+12 from progress 16 -> 28)
  const flight = computeLudoDestination(12, 4, { startIdx: 0 });
  assert.equal(flight.landedProg, 16);
  assert.equal(flight.shortcut, "flight");
  assert.equal(flight.finalProg, 28);

  // Same-color boost (+4 on progress 4 when trackIdx 4 is not a safe tile)
  const boost = computeLudoDestination(1, 3, { startIdx: 0 });
  assert.equal(boost.landedProg, 4);
  assert.equal(boost.shortcut, "boost");
  assert.equal(boost.finalProg, 8);

  // Safe track tile (startIdx=0, prog=8 -> trackIdx=8 is in LUDO_SAFE_TRACK_SET) does NOT boost
  const safeNoBoost = computeLudoDestination(5, 3, { startIdx: 0 });
  assert.equal(safeNoBoost.landedProg, 8);
  assert.equal(safeNoBoost.shortcut, null);
  assert.equal(safeNoBoost.finalProg, 8);

  // Win detection
  assert.equal(checkLudoWin([56, 56, 56, 56]), true);
  assert.equal(checkLudoWin([56, 56, 55, 56]), false);
  assert.equal(checkLudoWin([]), false);
});

// ======================== Gomoku Tests ========================

function makeEmptyGomokuBoard(size = 15) {
  return Array.from({ length: size }, () => Array(size).fill(-1));
}

test("Gomoku: detects 5-in-a-row in all 4 directions, overlines, edges & non-wins", () => {
  // Horizontal along top edge (row 0)
  const bH = makeEmptyGomokuBoard();
  for (let c = 10; c <= 14; c++) bH[0][c] = 0;
  const winH = checkGomokuFive(bH, 0, 12, 0);
  assert.equal(winH?.length, 5);
  assert.deepEqual(winH[0], [0, 10]);
  assert.deepEqual(winH[4], [0, 14]);

  // Vertical along right edge (col 14)
  const bV = makeEmptyGomokuBoard();
  for (let r = 9; r <= 13; r++) bV[r][14] = 1;
  const winV = checkGomokuFive(bV, 13, 14, 1);
  assert.equal(winV?.length, 5);

  // Main diagonal (\) with 6 in a row (overline still wins!)
  const bD1 = makeEmptyGomokuBoard();
  for (let i = 0; i < 6; i++) bD1[2 + i][3 + i] = 0;
  const winD1 = checkGomokuFive(bD1, 5, 6, 0);
  assert.equal(winD1?.length, 6);

  // Anti-diagonal (/) touching bottom-left corner
  const bD2 = makeEmptyGomokuBoard();
  for (let i = 0; i < 5; i++) bD2[14 - i][i] = 1;
  const winD2 = checkGomokuFive(bD2, 12, 2, 1);
  assert.equal(winD2?.length, 5);

  // Only 4 in a row or blocked gap -> null
  const bNo = makeEmptyGomokuBoard();
  for (let c = 3; c < 7; c++) bNo[7][c] = 0;
  bNo[7][7] = 1;
  bNo[7][8] = 0;
  assert.equal(checkGomokuFive(bNo, 7, 5, 0), null);

  // Out-of-bounds or wrong player -> null
  assert.equal(checkGomokuFive(bH, -1, 0, 0), null);
  assert.equal(checkGomokuFive(bH, 0, 12, 1), null);

  // Full board alternating pattern (draw: no 5-in-a-row anywhere)
  const bDraw = makeEmptyGomokuBoard(5);
  const pattern = [
    [0, 0, 1, 1, 0],
    [1, 1, 0, 0, 1],
    [0, 0, 1, 1, 0],
    [1, 1, 0, 0, 1],
    [0, 0, 1, 1, 0],
  ];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      bDraw[r][c] = pattern[r][c];
    }
  }
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      assert.equal(checkGomokuFive(bDraw, r, c, bDraw[r][c]), null);
    }
  }
});

// ======================== Memory Tests ========================

test("Memory: streak scoring and winner evaluation", () => {
  assert.equal(calcMemoryMatchPoints(1), 100);
  assert.equal(calcMemoryMatchPoints(2), 150);
  assert.equal(calcMemoryMatchPoints(3), 200);
  assert.equal(calcMemoryMatchPoints(5), 300);
  assert.equal(calcMemoryMatchPoints(0), 100);

  assert.equal(evaluateMemoryWinner([550, 400]), 0);
  assert.equal(evaluateMemoryWinner([300, 650]), 1);
  assert.equal(evaluateMemoryWinner([400, 400]), -1);
});
