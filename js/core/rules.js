// Pure, dependency-free core game rules and safe storage helpers
// Shared between runtime game engines and Node unit test suites.

export const LUDO_GOAL_PROGRESS = 56;
export const LUDO_SAFE_TRACK_SET = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

// ======================== Monopoly Rules ========================

export function getRegionTileIndices(tiles, regionKey) {
  if (!Array.isArray(tiles) || !regionKey) return [];
  const out = [];
  tiles.forEach((tl, idx) => {
    if (tl && tl.type === "city" && tl.region === regionKey) out.push(idx);
  });
  return out;
}

export function hasRegionMonopoly(tiles, ownership, ownerId, tileIdxOrRegion) {
  if (!Array.isArray(tiles) || !ownership) return false;
  let regionKey = null;
  if (typeof tileIdxOrRegion === "string") {
    regionKey = tileIdxOrRegion;
  } else if (typeof tileIdxOrRegion === "number") {
    const tile = tiles[tileIdxOrRegion];
    if (!tile || tile.type !== "city" || !tile.region) return false;
    regionKey = tile.region;
  } else {
    return false;
  }
  const group = getRegionTileIndices(tiles, regionKey);
  return (
    group.length > 0 &&
    group.every((idx) => {
      const o = ownership[idx];
      return Boolean(o && o.owner === ownerId && !o.mortgaged);
    })
  );
}

export function calcBuyPrice(tile, weatherBuyMul = 1) {
  if (!tile || typeof tile.price !== "number") return 0;
  return Math.round(tile.price * weatherBuyMul);
}

export function calcUpgradePrice(tile, weatherBuyMul = 1) {
  if (!tile || typeof tile.price !== "number") return 0;
  return Math.round(tile.price * 0.6 * weatherBuyMul);
}

export function calcTileRent(tile, own, { hasMonopoly = false, weatherRentMul = 1 } = {}) {
  if (!tile || typeof tile.price !== "number" || !own || own.mortgaged) return 0;
  const level = Math.max(1, Number(own.level) || 1);
  let rent = tile.price * 0.35 * level;
  if (hasMonopoly) rent *= 1.5;
  rent *= weatherRentMul;
  return Math.round(rent);
}

export function calcMortgageValue(tile, own) {
  if (!tile || typeof tile.price !== "number" || !own) return 0;
  const level = Math.max(1, Number(own.level) || 1);
  const invested = tile.price + (level - 1) * Math.round(tile.price * 0.6);
  return Math.round(invested * 0.6);
}

export function calcRedeemCost(tile, own) {
  return Math.round(calcMortgageValue(tile, own) * 1.12);
}

export function calcTotalAssets(player, tiles, ownership) {
  if (!player) return 0;
  let total = Number(player.money) || 0;
  if (!Array.isArray(tiles) || !ownership) return total;
  Object.entries(ownership).forEach(([idx, o]) => {
    const tile = tiles[idx];
    if (o && o.owner === player.id && tile && typeof tile.price === "number") {
      const level = Math.max(1, Number(o.level) || 1);
      const base = tile.price + (level - 1) * Math.round(tile.price * 0.6);
      total += o.mortgaged ? Math.round(base * 0.4) : base;
    }
  });
  return total;
}

export function evaluateMonopolyWinner({ players, tiles, ownership, winMode = "bankrupt", round = 1 }) {
  if (!Array.isArray(players) || players.length < 2) {
    return { finished: false, reason: null, winnerId: null, loserId: null };
  }
  const debtor = players.find((p) => p.money < 0);
  if (debtor) {
    const winner = players.find((p) => p.id !== debtor.id);
    return {
      finished: true,
      reason: "bankrupt",
      winnerId: winner ? winner.id : 1 - debtor.id,
      loserId: debtor.id,
    };
  }

  if (winMode === "target40k") {
    const a0 = calcTotalAssets(players[0], tiles, ownership);
    const a1 = calcTotalAssets(players[1], tiles, ownership);
    if (a0 >= 40000 || a1 >= 40000) {
      const winnerId = a0 >= a1 ? players[0].id : players[1].id;
      const loserId = winnerId === players[0].id ? players[1].id : players[0].id;
      return { finished: true, reason: "target40k", winnerId, loserId, assets: [a0, a1] };
    }
  }

  if (winMode === "rounds25" && round > 25) {
    const a0 = calcTotalAssets(players[0], tiles, ownership);
    const a1 = calcTotalAssets(players[1], tiles, ownership);
    const winnerId = a0 >= a1 ? players[0].id : players[1].id;
    const loserId = winnerId === players[0].id ? players[1].id : players[0].id;
    return { finished: true, reason: "rounds25", winnerId, loserId, assets: [a0, a1] };
  }

  return { finished: false, reason: null, winnerId: null, loserId: null };
}

// ======================== UNO Rules ========================

export function isUnoCardPlayable(card, topCard, currentColor) {
  if (!card || !topCard) return false;
  if (card.color === "wild") return true;
  if (card.color === currentColor) return true;
  if (card.kind === "number" && topCard.kind === "number" && card.value === topCard.value) return true;
  if (card.kind !== "number" && card.kind === topCard.kind) return true;
  return false;
}

export function computeNextUnoTurn({ currentIdx, direction = 1, playerCount = 2, cardKind = "number" }) {
  const n = Math.max(2, Number(playerCount) || 2);
  const dir = direction === -1 ? -1 : 1;
  const step = (idx, d, count) => (((idx + d * count) % n) + n) % n;

  if (cardKind === "skip") {
    const skippedIdx = step(currentIdx, dir, 1);
    return {
      nextIdx: step(currentIdx, dir, 2),
      direction: dir,
      skippedIdx,
      penaltyTargetIdx: -1,
      penaltyCount: 0,
      actedAsSkip: false,
    };
  }

  if (cardKind === "reverse") {
    if (n === 2) {
      return {
        nextIdx: step(currentIdx, dir, 2),
        direction: dir,
        skippedIdx: -1,
        penaltyTargetIdx: -1,
        penaltyCount: 0,
        actedAsSkip: true,
      };
    }
    const nextDir = dir * -1;
    return {
      nextIdx: step(currentIdx, nextDir, 1),
      direction: nextDir,
      skippedIdx: -1,
      penaltyTargetIdx: -1,
      penaltyCount: 0,
      actedAsSkip: false,
    };
  }

  if (cardKind === "draw2" || cardKind === "wild4") {
    const targetIdx = step(currentIdx, dir, 1);
    return {
      nextIdx: step(targetIdx, dir, 1),
      direction: dir,
      skippedIdx: targetIdx,
      penaltyTargetIdx: targetIdx,
      penaltyCount: cardKind === "wild4" ? 4 : 2,
      actedAsSkip: false,
    };
  }

  return {
    nextIdx: step(currentIdx, dir, 1),
    direction: dir,
    skippedIdx: -1,
    penaltyTargetIdx: -1,
    penaltyCount: 0,
    actedAsSkip: false,
  };
}

export function evaluateUnoWinner(players) {
  if (!Array.isArray(players)) return -1;
  return players.findIndex((p) => p && Array.isArray(p.hand) && p.hand.length === 0);
}

// ======================== Ludo Rules ========================

export function computeLudoValidTokens(tokens, roll) {
  if (!Array.isArray(tokens)) return [];
  const r = Number(roll) || 0;
  if (r < 1 || r > 6) return [];
  const valid = [];
  tokens.forEach((prog, idx) => {
    if (prog >= LUDO_GOAL_PROGRESS) return;
    if (prog < 0) {
      if (r === 5 || r === 6) valid.push(idx);
    } else {
      valid.push(idx);
    }
  });
  return valid;
}

export function computeLudoDestination(
  oldProg,
  roll,
  { startIdx = 0, applyShortcuts = true, safeTrackSet = LUDO_SAFE_TRACK_SET } = {}
) {
  const r = Number(roll) || 0;
  if (r < 1 || r > 6 || oldProg >= LUDO_GOAL_PROGRESS) {
    return {
      valid: false,
      landedProg: oldProg,
      finalProg: oldProg,
      steps: [],
      tookOff: false,
      bounced: false,
      shortcut: null,
    };
  }

  if (oldProg < 0) {
    if (r === 5 || r === 6) {
      return {
        valid: true,
        landedProg: 0,
        finalProg: 0,
        steps: [0],
        tookOff: true,
        bounced: false,
        shortcut: null,
      };
    }
    return {
      valid: false,
      landedProg: oldProg,
      finalProg: oldProg,
      steps: [],
      tookOff: false,
      bounced: false,
      shortcut: null,
    };
  }

  let cursor = oldProg;
  let dir = 1;
  let bounced = false;
  const steps = [];
  for (let s = 0; s < r; s++) {
    let next = cursor + dir;
    if (next > LUDO_GOAL_PROGRESS) {
      dir = -1;
      next = LUDO_GOAL_PROGRESS - 1;
      bounced = true;
    }
    steps.push(next);
    cursor = next;
  }

  const landedProg = cursor;
  let finalProg = landedProg;
  let shortcut = null;

  if (applyShortcuts) {
    if (finalProg === 16) {
      finalProg = 28;
      shortcut = "flight";
    } else if (finalProg > 0 && finalProg <= 46 && finalProg % 4 === 0) {
      const trackIdx = (startIdx + finalProg) % 52;
      if (!safeTrackSet.has(trackIdx)) {
        finalProg += 4;
        shortcut = "boost";
      }
    }
  }

  return {
    valid: true,
    landedProg,
    finalProg,
    steps,
    tookOff: false,
    bounced,
    shortcut,
  };
}

export function checkLudoWin(tokens) {
  return Array.isArray(tokens) && tokens.length > 0 && tokens.every((p) => p >= LUDO_GOAL_PROGRESS);
}

// ======================== Gomoku Rules ========================

export function checkGomokuFive(board, r, c, pid) {
  if (!Array.isArray(board) || board.length === 0) return null;
  const rows = board.length;
  const cols = Array.isArray(board[0]) ? board[0].length : 0;
  if (r < 0 || r >= rows || c < 0 || c >= cols) return null;
  if (board[r][c] !== pid) return null;

  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (const [dr, dc] of dirs) {
    const cells = [[r, c]];
    for (const sign of [-1, 1]) {
      let nr = r + dr * sign;
      let nc = c + dc * sign;
      while (nr >= 0 && nr < rows && nc >= 0 && nc < cols && board[nr][nc] === pid) {
        cells.push([nr, nc]);
        nr += dr * sign;
        nc += dc * sign;
      }
    }
    if (cells.length >= 5) {
      cells.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      return cells;
    }
  }
  return null;
}

// ======================== Memory Rules ========================

export function calcMemoryMatchPoints(streak = 1) {
  const s = Math.max(1, Math.floor(Number(streak) || 1));
  return 100 + (s - 1) * 50;
}

export function evaluateMemoryWinner(scores) {
  const s0 = Number(scores?.[0] ?? 0);
  const s1 = Number(scores?.[1] ?? 0);
  if (s0 > s1) return 0;
  if (s1 > s0) return 1;
  return -1;
}

// ======================== Safe Storage ========================

export function createSafeStorage(backend = typeof localStorage !== "undefined" ? localStorage : null) {
  function hasBackend() {
    return Boolean(backend && typeof backend.getItem === "function" && typeof backend.setItem === "function");
  }

  function readString(key, fallback = null) {
    if (!hasBackend()) return fallback;
    try {
      const raw = backend.getItem(key);
      return raw === null || raw === undefined ? fallback : String(raw);
    } catch {
      return fallback;
    }
  }

  function writeString(key, value) {
    if (!hasBackend()) return false;
    try {
      backend.setItem(key, String(value));
      return true;
    } catch {
      return false;
    }
  }

  function readJson(key, fallback = null) {
    if (!hasBackend()) return fallback;
    try {
      const raw = backend.getItem(key);
      if (raw === null || raw === undefined || raw === "") return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    if (!hasBackend()) return false;
    try {
      const serialized = JSON.stringify(value);
      if (serialized === undefined) return false;
      backend.setItem(key, serialized);
      return true;
    } catch {
      return false;
    }
  }

  function removeKey(key) {
    if (!backend || typeof backend.removeItem !== "function") return false;
    try {
      backend.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  return {
    readString,
    writeString,
    readJson,
    writeJson,
    removeKey,
  };
}
