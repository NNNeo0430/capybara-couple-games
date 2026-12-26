// Persistent Scoring, Stats & 12-Badge Achievement Engine (Pure & Node-Testable)
// Storage Key: capy_stats_v1 (auto-migrates legacy capy_suika_best_v10)

export const STATS_STORAGE_KEY = "capy_stats_v1";
export const STATS_LEGACY_SUIKA_KEY = "capy_suika_best_v10";
export const STATS_SCHEMA_VERSION = 1;
export const STATS_MAX_RECENT = 30;

export const STATS_GAME_IDS = [
  "monopoly",
  "uno",
  "ludo",
  "memory",
  "gomoku",
  "suika",
  "reaction",
  "rhythm",
];

export const STATS_GAME_META = {
  monopoly: { id: "monopoly", icon: "🎲", zh: "水豚大富翁", vi: "Cờ Tỷ Phú", accent: "#f57c00" },
  uno:      { id: "uno",      icon: "🃏", zh: "水豚 UNO",   vi: "UNO Capybara", accent: "#e53935" },
  ludo:     { id: "ludo",     icon: "✈️", zh: "水豚飞行棋", vi: "Cờ Cá Ngựa", accent: "#1e88e5" },
  memory:   { id: "memory",   icon: "🍜", zh: "美食翻翻乐", vi: "Lật Thẻ Ẩm Thực", accent: "#43a047" },
  gomoku:   { id: "gomoku",   icon: "⚫", zh: "水豚五子棋", vi: "Cờ Caro", accent: "#6d4c41" },
  suika:    { id: "suika",    icon: "🍉", zh: "合成大水豚", vi: "Ghép Capybara", accent: "#fb8c00" },
  reaction: { id: "reaction", icon: "⚡", zh: "闪电反应对决", vi: "Đấu Phản Xạ", accent: "#8e24aa" },
  rhythm:   { id: "rhythm",   icon: "🥁", zh: "橘子节拍战",   vi: "Đập Nhịp Quýt", accent: "#d81b60" },
};

const statsMemoryFallbackMap = new Map();
const statsMemoryFallbackStorage = {
  getItem(k) {
    return statsMemoryFallbackMap.has(k) ? statsMemoryFallbackMap.get(k) : null;
  },
  setItem(k, v) {
    statsMemoryFallbackMap.set(k, String(v));
  },
  removeItem(k) {
    statsMemoryFallbackMap.delete(k);
  },
};

function statsResolveStorage(storage) {
  if (storage && typeof storage.getItem === "function" && typeof storage.setItem === "function") {
    return storage;
  }
  try {
    if (typeof globalThis !== "undefined" && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch (e) {}
  return statsMemoryFallbackStorage;
}

function statsSafeNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function statsPositiveMs(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function statsExtractScore(match) {
  if (!match) return 0;
  const candidates = [];
  if (match.meta && match.meta.score != null) candidates.push(statsSafeNum(match.meta.score, 0));
  if (Array.isArray(match.scores)) {
    match.scores.forEach((s) => candidates.push(statsSafeNum(s, 0)));
  } else if (typeof match.scores === "number") {
    candidates.push(statsSafeNum(match.scores, 0));
  }
  return candidates.length ? Math.max(0, ...candidates) : 0;
}

function statsExtractMonopolyAssets(match) {
  if (!match) return 0;
  const vals = [];
  if (match.meta) {
    if (match.meta.assets != null) vals.push(statsSafeNum(match.meta.assets, 0));
    if (match.meta.winnerAssets != null) vals.push(statsSafeNum(match.meta.winnerAssets, 0));
  }
  if (Array.isArray(match.scores)) {
    match.scores.forEach((s) => vals.push(statsSafeNum(s, 0)));
  } else if (typeof match.scores === "number") {
    vals.push(statsSafeNum(match.scores, 0));
  }
  return vals.length ? Math.max(0, ...vals) : 0;
}

function statsExtractMatchMs(match) {
  if (!match || !match.meta) return 0;
  return statsPositiveMs(match.meta.bestMs);
}

function statsCountDistinctGamesPlayed(stats) {
  if (!stats || !stats.games) return 0;
  return STATS_GAME_IDS.reduce((acc, id) => acc + ((stats.games[id]?.plays || 0) > 0 ? 1 : 0), 0);
}

function statsIsHumanWin(match) {
  if (!match) return false;
  return match.winner === 0 || (match.winner === 1 && !match.isAi);
}

export const ACHIEVEMENTS = [
  {
    id: "first_win",
    icon: "🏅",
    zh: "首胜开张",
    vi: "Chiến Thắng Đầu Tiên",
    descZh: "在任意游戏中赢得第 1 场胜利",
    descVi: "Giành chiến thắng đầu tiên ở bất kỳ trò chơi nào",
    tier: "bronze",
    check: (stats) => (stats.totals.luluWins + stats.totals.lumeiWins) >= 1,
  },
  {
    id: "streak_3",
    icon: "🔥",
    zh: "三连霸主",
    vi: "Chuỗi 3 Thắng",
    descZh: "任意一方达成 3 连胜",
    descVi: "Một trong hai đạt chuỗi 3 trận thắng liên tiếp",
    tier: "bronze",
    check: (stats) => stats.totals.bestStreak >= 3,
  },
  {
    id: "streak_5",
    icon: "⚡",
    zh: "势不可挡",
    vi: "Bất Khả Chiến Bại",
    descZh: "任意一方达成 5 连胜",
    descVi: "Một trong hai đạt chuỗi 5 trận thắng liên tiếp",
    tier: "gold",
    check: (stats) => stats.totals.bestStreak >= 5,
  },
  {
    id: "couple_5",
    icon: "💞",
    zh: "甜蜜五局",
    vi: "5 Ván Ngọt Ngào",
    descZh: "累计完成 5 场游乐园对局",
    descVi: "Hoàn thành tổng cộng 5 ván chơi cùng nhau",
    tier: "bronze",
    check: (stats) => stats.totals.matches >= 5,
  },
  {
    id: "veteran_10",
    icon: "🎡",
    zh: "游乐园常客",
    vi: "Khách Quen Công Viên",
    descZh: "累计完成 10 场游乐园对局",
    descVi: "Hoàn thành tổng cộng 10 ván chơi tại công viên",
    tier: "silver",
    check: (stats) => stats.totals.matches >= 10,
  },
  {
    id: "explorer_4",
    icon: "🧭",
    zh: "四项全能",
    vi: "Đa Tài 4 Môn",
    descZh: "游玩至少 4 款不同的小游戏",
    descVi: "Trải nghiệm ít nhất 4 trò chơi khác nhau",
    tier: "silver",
    check: (stats) => statsCountDistinctGamesPlayed(stats) >= 4,
  },
  {
    id: "grand_tour_8",
    icon: "👑",
    zh: "八合一大师",
    vi: "Bậc Thầy 8 Trò Chơi",
    descZh: "打卡全部 8 款情侣游乐园小游戏",
    descVi: "Chơi đủ cả 8 trò chơi trong công viên Capybara",
    tier: "gold",
    check: (stats) => statsCountDistinctGamesPlayed(stats) >= 8,
  },
  {
    id: "perfect_legend",
    icon: "🌟",
    zh: "满分传奇",
    vi: "Huyền Thoại Hoàn Hảo",
    descZh: "任意项目达成大师级表现（如翻牌4连击、合成1500分、反应≤220ms、音游95%、大富翁4万资产）",
    descVi: "Đạt thành tích bậc thầy (Combo ×4, Ghép ≥1500đ, Phản xạ ≤220ms, Nhịp điệu ≥95%, Tỷ phú ≥40k)",
    tier: "gold",
    check: (stats, match) => {
      if (match?.meta?.perfect === true) return true;
      if (match?.game === "memory" && statsSafeNum(match?.meta?.maxStreak, 0) >= 4) return true;
      if (match?.game === "suika" && statsExtractScore(match) >= 1500) return true;
      if ((stats.games.suika?.bestScore || 0) >= 1500) return true;
      const ms = match?.game === "reaction" ? statsExtractMatchMs(match) : 0;
      if (ms > 0 && ms <= 220) return true;
      if ((stats.games.reaction?.bestMs || 0) > 0 && stats.games.reaction.bestMs <= 220) return true;
      if (match?.game === "rhythm" && statsSafeNum(match?.meta?.accuracy, 0) >= 95) return true;
      if (match?.game === "monopoly" && statsExtractMonopolyAssets(match) >= 40000) return true;
      if ((stats.games.monopoly?.bestScore || 0) >= 40000) return true;
      return false;
    },
  },
  {
    id: "monopoly_tycoon",
    icon: "💰",
    zh: "水豚大富豪",
    vi: "Tỷ Phú Capybara",
    descZh: "赢得 1 局水豚大富翁，或单局总资产达到 35,000",
    descVi: "Thắng 1 ván Cờ Tỷ Phú hoặc đạt tổng tài sản ≥ 35,000",
    tier: "silver",
    check: (stats, match) => {
      const m = stats.games.monopoly || {};
      if ((m.luluWins || 0) + (m.lumeiWins || 0) >= 1) return true;
      if ((m.bestScore || 0) >= 35000) return true;
      if (match?.game === "monopoly" && statsExtractMonopolyAssets(match) >= 35000) return true;
      return false;
    },
  },
  {
    id: "uno_ace",
    icon: "🃏",
    zh: "UNO 王牌",
    vi: "Át Chủ Bài UNO",
    descZh: "赢得 1 场水豚 UNO 对战",
    descVi: "Giành chiến thắng 1 ván UNO Capybara",
    tier: "silver",
    check: (stats) => {
      const u = stats.games.uno || {};
      return (u.luluWins || 0) + (u.lumeiWins || 0) >= 1;
    },
  },
  {
    id: "suika_king",
    icon: "🍉",
    zh: "合成豚王",
    vi: "Vua Ghép Capybara",
    descZh: "合成大水豚达到 1,000 分或合成 8 阶以上温泉水豚",
    descVi: "Đạt ≥ 1,000 điểm Ghép Capybara hoặc ghép tới bậc 8+",
    tier: "silver",
    check: (stats, match) => {
      if ((stats.games.suika?.bestScore || 0) >= 1000) return true;
      if (match?.game === "suika") {
        if (statsExtractScore(match) >= 1000) return true;
        if (statsSafeNum(match?.meta?.maxTier, 0) >= 8) return true;
      }
      return false;
    },
  },
  {
    id: "arcade_speedster",
    icon: "🚀",
    zh: "闪电节拍手",
    vi: "Tốc Độ & Nhịp Điệu",
    descZh: "闪电抢橘子 ≤260ms 获胜，或节拍大作战达成 20 连击 / 90% 精准度",
    descVi: "Thắng Đấu Phản Xạ ≤260ms hoặc đạt 20 combo / 90% chuẩn xác ở Nhịp Điệu",
    tier: "gold",
    check: (stats, match) => {
      if (match?.game === "reaction") {
        const ms = statsExtractMatchMs(match);
        const okWinner = statsIsHumanWin(match) || match.winner === null;
        if (okWinner && ms > 0 && ms <= 260) return true;
      }
      if (match?.game === "rhythm") {
        const combo = statsSafeNum(match?.meta?.maxCombo, 0);
        const acc = statsSafeNum(match?.meta?.accuracy, 0);
        if (combo >= 20 || acc >= 90) return true;
      }
      return false;
    },
  },
];

export function getAchievementById(id) {
  return ACHIEVEMENTS.find((a) => a.id === id) || null;
}

function statsCreateEmptyGame() {
  return {
    plays: 0,
    luluWins: 0,
    lumeiWins: 0,
    aiWins: 0,
    draws: 0,
    bestScore: 0,
    bestLabelZh: "",
    bestLabelVi: "",
    bestMs: 0,
  };
}

function statsCreateDefaultData(legacyImported = false) {
  const games = {};
  STATS_GAME_IDS.forEach((id) => {
    games[id] = statsCreateEmptyGame();
  });
  return {
    version: STATS_SCHEMA_VERSION,
    legacyImported: !!legacyImported,
    totals: {
      luluWins: 0,
      lumeiWins: 0,
      aiWins: 0,
      draws: 0,
      matches: 0,
      currentStreakOwner: null,
      currentStreak: 0,
      bestStreak: 0,
    },
    games,
    achievements: {},
    recentMatches: [],
  };
}

function statsNormalizeData(raw) {
  const base = statsCreateDefaultData(false);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }

  base.version = STATS_SCHEMA_VERSION;
  base.legacyImported = Boolean(raw.legacyImported);

  if (raw.totals && typeof raw.totals === "object") {
    const t0 = raw.totals;
    base.totals.luluWins = Math.max(0, Math.floor(statsSafeNum(t0.luluWins, 0)));
    base.totals.lumeiWins = Math.max(0, Math.floor(statsSafeNum(t0.lumeiWins, 0)));
    base.totals.aiWins = Math.max(0, Math.floor(statsSafeNum(t0.aiWins, 0)));
    base.totals.draws = Math.max(0, Math.floor(statsSafeNum(t0.draws, 0)));
    base.totals.matches = Math.max(0, Math.floor(statsSafeNum(t0.matches, 0)));
    base.totals.currentStreakOwner =
      t0.currentStreakOwner === 0 || t0.currentStreakOwner === 1 ? t0.currentStreakOwner : null;
    base.totals.currentStreak = Math.max(0, Math.floor(statsSafeNum(t0.currentStreak, 0)));
    base.totals.bestStreak = Math.max(
      base.totals.currentStreak,
      Math.floor(statsSafeNum(t0.bestStreak, 0))
    );
  }

  if (raw.games && typeof raw.games === "object") {
    STATS_GAME_IDS.forEach((id) => {
      const g = raw.games[id];
      if (!g || typeof g !== "object") return;
      base.games[id] = {
        plays: Math.max(0, Math.floor(statsSafeNum(g.plays, 0))),
        luluWins: Math.max(0, Math.floor(statsSafeNum(g.luluWins, 0))),
        lumeiWins: Math.max(0, Math.floor(statsSafeNum(g.lumeiWins, 0))),
        aiWins: Math.max(0, Math.floor(statsSafeNum(g.aiWins, 0))),
        draws: Math.max(0, Math.floor(statsSafeNum(g.draws, 0))),
        bestScore: Math.max(0, statsSafeNum(g.bestScore, 0)),
        bestLabelZh: typeof g.bestLabelZh === "string" ? g.bestLabelZh : "",
        bestLabelVi: typeof g.bestLabelVi === "string" ? g.bestLabelVi : "",
        bestMs: statsPositiveMs(g.bestMs),
      };
    });
  }

  if (raw.achievements && typeof raw.achievements === "object" && !Array.isArray(raw.achievements)) {
    const validIds = new Set(ACHIEVEMENTS.map((a) => a.id));
    Object.entries(raw.achievements).forEach(([k, v]) => {
      if (validIds.has(k) && statsSafeNum(v, 0) > 0) {
        base.achievements[k] = Math.floor(statsSafeNum(v, 0));
      }
    });
  }

  if (Array.isArray(raw.recentMatches)) {
    base.recentMatches = raw.recentMatches
      .filter((m) => m && typeof m === "object" && STATS_GAME_IDS.includes(m.game))
      .slice(0, STATS_MAX_RECENT)
      .map((m) => ({
        id: typeof m.id === "string" ? m.id : `m_${statsSafeNum(m.ts, Date.now())}`,
        ts: Math.floor(statsSafeNum(m.ts, Date.now())),
        game: m.game,
        winner: m.winner === null || m.winner === undefined ? null : statsSafeNum(m.winner, -1),
        scores: Array.isArray(m.scores) ? m.scores.map((n) => statsSafeNum(n, 0)) : null,
        isAi: Boolean(m.isAi),
        summaryZh: typeof m.summaryZh === "string" ? m.summaryZh : "",
        summaryVi: typeof m.summaryVi === "string" ? m.summaryVi : "",
      }));
  }

  return base;
}

export function saveStats(data, storage) {
  const store = statsResolveStorage(storage);
  const normalized = statsNormalizeData(data);
  try {
    store.setItem(STATS_STORAGE_KEY, JSON.stringify(normalized));
  } catch (e) {}
  return normalized;
}

export function loadStats(storage) {
  const store = statsResolveStorage(storage);
  let parsed = null;
  let hadSavedRecord = false;

  try {
    const rawStr = store.getItem(STATS_STORAGE_KEY);
    if (rawStr) {
      hadSavedRecord = true;
      parsed = JSON.parse(rawStr);
    }
  } catch (e) {
    parsed = null;
  }

  const data = statsNormalizeData(parsed);

  // Auto-import legacy Suika high score (capy_suika_best_v10) if not yet imported
  if (!data.legacyImported) {
    let legacySuika = 0;
    try {
      legacySuika = Math.max(0, Math.floor(statsSafeNum(store.getItem(STATS_LEGACY_SUIKA_KEY), 0)));
    } catch (e) {
      legacySuika = 0;
    }

    if (legacySuika > 0 && legacySuika > data.games.suika.bestScore) {
      data.games.suika.bestScore = legacySuika;
      data.games.suika.bestLabelZh = `最高 ${legacySuika.toLocaleString()} 分`;
      data.games.suika.bestLabelVi = `Cao nhất ${legacySuika.toLocaleString()} đ`;
      data.legacyImported = true;
      saveStats(data, store);
    } else if (hadSavedRecord) {
      data.legacyImported = true;
      saveStats(data, store);
    }
  }

  return data;
}

export function resetStats(storage) {
  const store = statsResolveStorage(storage);
  const fresh = statsCreateDefaultData(true);
  try {
    store.setItem(STATS_STORAGE_KEY, JSON.stringify(fresh));
  } catch (e) {}
  return fresh;
}

function statsFormatScorePair(scores) {
  if (Array.isArray(scores) && scores.length >= 2) {
    return `${statsSafeNum(scores[0], 0).toLocaleString()} : ${statsSafeNum(scores[1], 0).toLocaleString()}`;
  }
  if (Array.isArray(scores) && scores.length === 1) {
    return statsSafeNum(scores[0], 0).toLocaleString();
  }
  return "";
}

function statsBuildDefaultSummary(game, winner, scores, isAi, meta) {
  if (meta && typeof meta.summaryZh === "string" && meta.summaryZh) {
    return {
      summaryZh: meta.summaryZh,
      summaryVi: typeof meta.summaryVi === "string" && meta.summaryVi ? meta.summaryVi : meta.summaryZh,
    };
  }

  const pair = statsFormatScorePair(scores);
  if (game === "monopoly") {
    const assets = statsExtractMonopolyAssets({ scores, meta });
    if (pair) {
      return {
        summaryZh: `总资产 ${pair}`,
        summaryVi: `Tổng TS ${pair}`,
      };
    }
    return {
      summaryZh: assets > 0 ? `冠军资产 ${assets.toLocaleString()}` : "大富翁对决完成",
      summaryVi: assets > 0 ? `Tài sản ${assets.toLocaleString()}` : "Hoàn thành Cờ Tỷ Phú",
    };
  }
  if (game === "uno") {
    const cnt = statsSafeNum(meta?.playerCount, 2);
    return {
      summaryZh: `${cnt}人局 · 率先出完手牌`,
      summaryVi: `${cnt} người · Hết bài đầu tiên`,
    };
  }
  if (game === "ludo") {
    const cnt = statsSafeNum(meta?.playerCount, 2);
    return {
      summaryZh: `${cnt}人飞行棋 · 4只水豚抵终点`,
      summaryVi: `Cờ Cá Ngựa ${cnt}P · Về đích`,
    };
  }
  if (game === "memory") {
    const streak = statsSafeNum(meta?.maxStreak, 0);
    const tailZh = streak >= 2 ? ` · ${streak}连击` : "";
    const tailVi = streak >= 2 ? ` · Combo ×${streak}` : "";
    return {
      summaryZh: pair ? `比分 ${pair}${tailZh}` : `美食翻翻乐完成${tailZh}`,
      summaryVi: pair ? `Tỷ số ${pair}${tailVi}` : `Xong Lật Thẻ${tailVi}`,
    };
  }
  if (game === "gomoku") {
    const moves = statsSafeNum(meta?.moves, 0);
    if (winner === -1) {
      return { summaryZh: "棋逢对手 · 平局", summaryVi: "Hòa cờ" };
    }
    return {
      summaryZh: moves > 0 ? `第 ${moves} 手五子连珠` : "五子连珠获胜",
      summaryVi: moves > 0 ? `Thắng ở nước ${moves}` : "Thắng Cờ Caro",
    };
  }
  if (game === "suika") {
    const sc = statsExtractScore({ scores, meta });
    return {
      summaryZh: `得分 ${sc.toLocaleString()} 分`,
      summaryVi: `Điểm ${sc.toLocaleString()}`,
    };
  }
  if (game === "reaction") {
    const ms = statsPositiveMs(meta?.bestMs);
    const msPart = ms > 0 ? `${ms}ms` : "";
    return {
      summaryZh: [msPart ? `最快 ${msPart}` : "", pair].filter(Boolean).join(" · ") || "闪电反应对决",
      summaryVi: [msPart ? `Nhanh nhất ${msPart}` : "", pair].filter(Boolean).join(" · ") || "Đấu Phản Xạ",
    };
  }
  if (game === "rhythm") {
    const sc = statsExtractScore({ scores, meta });
    const acc = statsSafeNum(meta?.accuracy, 0);
    const combo = statsSafeNum(meta?.maxCombo, 0);
    const partsZh = [];
    const partsVi = [];
    if (sc > 0) {
      partsZh.push(`${sc.toLocaleString()}分`);
      partsVi.push(`${sc.toLocaleString()}đ`);
    }
    if (acc > 0) {
      partsZh.push(`精准${Math.round(acc)}%`);
      partsVi.push(`${Math.round(acc)}%`);
    }
    if (combo > 0) {
      partsZh.push(`${combo}连击`);
      partsVi.push(`${combo} combo`);
    }
    return {
      summaryZh: partsZh.join(" · ") || "节拍大作战完成",
      summaryVi: partsVi.join(" · ") || "Hoàn thành Nhịp Điệu",
    };
  }
  return {
    summaryZh: pair || (isAi ? "AI 对局完成" : "对局完成"),
    summaryVi: pair || (isAi ? "Hoàn thành với AI" : "Hoàn thành"),
  };
}

function statsUpdateGameRecords(gameStats, game, match) {
  const { meta } = match;
  const numScore = game === "monopoly" ? statsExtractMonopolyAssets(match) : statsExtractScore(match);
  const ms = statsExtractMatchMs(match);

  if (game === "reaction") {
    if (ms > 0 && (!gameStats.bestMs || ms < gameStats.bestMs)) {
      gameStats.bestMs = ms;
      gameStats.bestLabelZh = `最快 ${ms}ms`;
      gameStats.bestLabelVi = `Nhanh nhất ${ms}ms`;
    }
    if (numScore > gameStats.bestScore) {
      gameStats.bestScore = numScore;
      if (!gameStats.bestLabelZh) {
        gameStats.bestLabelZh = `最高 ${numScore} 胜`;
        gameStats.bestLabelVi = `Cao nhất ${numScore}`;
      }
    }
    return;
  }

  if (game === "monopoly") {
    if (numScore > gameStats.bestScore) {
      gameStats.bestScore = numScore;
      gameStats.bestLabelZh = `最高资产 ${numScore.toLocaleString()}`;
      gameStats.bestLabelVi = `Tài sản ${numScore.toLocaleString()}`;
    }
    return;
  }

  if (game === "suika" || game === "memory" || game === "rhythm") {
    if (numScore > gameStats.bestScore) {
      gameStats.bestScore = numScore;
      const acc = game === "rhythm" ? statsSafeNum(meta?.accuracy, 0) : 0;
      const accSuffix = acc > 0 ? ` · ${Math.round(acc)}%` : "";
      gameStats.bestLabelZh = `最高 ${numScore.toLocaleString()} 分${accSuffix}`;
      gameStats.bestLabelVi = `Cao nhất ${numScore.toLocaleString()} đ${accSuffix}`;
    }
    return;
  }

  // Win-focused board games (uno, ludo, gomoku)
  if (numScore > gameStats.bestScore) {
    gameStats.bestScore = numScore;
  }
  const humanWins = gameStats.luluWins + gameStats.lumeiWins;
  if (game === "gomoku") {
    const moves = statsSafeNum(meta?.moves, 0);
    if (statsIsHumanWin(match) && moves > 0 && (!gameStats.bestMs || moves < gameStats.bestMs)) {
      // Store fastest win move count neatly in label
      gameStats.bestLabelZh = `最快 ${moves} 手胜`;
      gameStats.bestLabelVi = `Thắng nhanh ${moves} nước`;
      gameStats.bestMs = moves;
    } else if (!gameStats.bestLabelZh && humanWins > 0) {
      gameStats.bestLabelZh = `累计 ${humanWins} 胜`;
      gameStats.bestLabelVi = `${humanWins} trận thắng`;
    }
    return;
  }

  if (humanWins > 0) {
    gameStats.bestLabelZh = `累计 ${humanWins} 胜`;
    gameStats.bestLabelVi = `${humanWins} trận thắng`;
  }
}

export function recordGameResult(
  { game, winner = null, scores = null, isAi = false, meta = {} } = {},
  storage
) {
  const store = statsResolveStorage(storage);
  const data = loadStats(store);

  if (!STATS_GAME_IDS.includes(game)) {
    return { stats: data, newlyUnlocked: [] };
  }

  const normalizedScores = Array.isArray(scores)
    ? scores.map((n) => statsSafeNum(n, 0))
    : typeof scores === "number" && Number.isFinite(scores)
      ? [scores]
      : null;

  const safeMeta = meta && typeof meta === "object" ? meta : {};
  const ts = Date.now();
  const isAiBool = Boolean(isAi);
  const gameStats = data.games[game] || statsCreateEmptyGame();
  data.games[game] = gameStats;

  data.totals.matches += 1;
  gameStats.plays += 1;

  let normalizedWinner = winner;
  if (winner === 0) {
    data.totals.luluWins += 1;
    gameStats.luluWins += 1;
    if (data.totals.currentStreakOwner === 0) {
      data.totals.currentStreak += 1;
    } else {
      data.totals.currentStreakOwner = 0;
      data.totals.currentStreak = 1;
    }
    if (data.totals.currentStreak > data.totals.bestStreak) {
      data.totals.bestStreak = data.totals.currentStreak;
    }
  } else if (winner === 1 && !isAiBool) {
    data.totals.lumeiWins += 1;
    gameStats.lumeiWins += 1;
    if (data.totals.currentStreakOwner === 1) {
      data.totals.currentStreak += 1;
    } else {
      data.totals.currentStreakOwner = 1;
      data.totals.currentStreak = 1;
    }
    if (data.totals.currentStreak > data.totals.bestStreak) {
      data.totals.bestStreak = data.totals.currentStreak;
    }
  } else if ((winner === 1 && isAiBool) || (typeof winner === "number" && winner >= 2)) {
    data.totals.aiWins += 1;
    gameStats.aiWins += 1;
    data.totals.currentStreakOwner = null;
    data.totals.currentStreak = 0;
    normalizedWinner = 1;
  } else if (winner === -1) {
    data.totals.draws += 1;
    gameStats.draws += 1;
    data.totals.currentStreakOwner = null;
    data.totals.currentStreak = 0;
  } else {
    // Solo score run (winner === null / undefined): does not reset couple win streak
    normalizedWinner = null;
  }

  const matchObj = {
    game,
    winner: normalizedWinner,
    scores: normalizedScores,
    isAi: isAiBool || (typeof winner === "number" && winner >= 2),
    meta: safeMeta,
  };

  statsUpdateGameRecords(gameStats, game, matchObj);

  const { summaryZh, summaryVi } = statsBuildDefaultSummary(
    game,
    normalizedWinner,
    normalizedScores,
    matchObj.isAi,
    safeMeta
  );

  const matchEntry = {
    id: `m_${ts}_${Math.random().toString(36).slice(2, 6)}`,
    ts,
    game,
    winner: normalizedWinner,
    scores: normalizedScores,
    isAi: matchObj.isAi,
    summaryZh,
    summaryVi,
  };

  data.recentMatches.unshift(matchEntry);
  if (data.recentMatches.length > STATS_MAX_RECENT) {
    data.recentMatches = data.recentMatches.slice(0, STATS_MAX_RECENT);
  }

  // Evaluate all 12 achievements
  const newlyUnlocked = [];
  ACHIEVEMENTS.forEach((ach) => {
    if (data.achievements[ach.id]) return;
    let passed = false;
    try {
      passed = Boolean(ach.check(data, matchObj));
    } catch (e) {
      passed = false;
    }
    if (passed) {
      data.achievements[ach.id] = ts;
      newlyUnlocked.push({
        id: ach.id,
        icon: ach.icon,
        zh: ach.zh,
        vi: ach.vi,
        descZh: ach.descZh,
        descVi: ach.descVi,
        tier: ach.tier,
        unlockedAt: ts,
      });
    }
  });

  data.legacyImported = true;
  const saved = saveStats(data, store);
  return { stats: saved, newlyUnlocked };
}

export function getStatsSummary(storage) {
  const data = loadStats(storage);
  const humanWins = data.totals.luluWins + data.totals.lumeiWins;
  const luluRate = humanWins > 0 ? Math.round((data.totals.luluWins / humanWins) * 100) : 50;
  const lumeiRate = humanWins > 0 ? 100 - luluRate : 50;
  const gamesPlayedCount = statsCountDistinctGamesPlayed(data);

  const games = STATS_GAME_IDS.map((id) => ({
    ...STATS_GAME_META[id],
    ...data.games[id],
  }));

  const achievements = ACHIEVEMENTS.map((a) => ({
    id: a.id,
    icon: a.icon,
    zh: a.zh,
    vi: a.vi,
    descZh: a.descZh,
    descVi: a.descVi,
    tier: a.tier,
    unlocked: Boolean(data.achievements[a.id]),
    unlockedAt: data.achievements[a.id] || null,
  }));

  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  return {
    totals: {
      ...data.totals,
      humanWins,
      luluRate,
      lumeiRate,
      gamesPlayedCount,
    },
    games,
    achievements,
    unlockedCount,
    totalAchievements: ACHIEVEMENTS.length,
    recentMatches: data.recentMatches,
  };
}
