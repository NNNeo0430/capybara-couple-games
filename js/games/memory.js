// CN-VN Gourmet Memory Match (中越美食翻翻乐 • Lật Thẻ Ẩm Thực Trung-Việt)
// High-Craft 3D Flip Cards, Dealing Cascade, Combo Multiplier, Sparkle Explosions, Bento Collection & Online Sync
import { t, tShort, prefersReducedMotion } from "../i18n.js?v=22";
import { calcMemoryMatchPoints, evaluateMemoryWinner } from "../core/rules.js?v=22";
import { sound } from "../audio.js?v=22";
import { net } from "../network.js?v=22";
import { getSkinSrc, getArcadeImgSrc } from "../skins.js?v=22";

const MEM_DISHES = [
  { id: 0,  img: "food_0",  emoji: "🍜", zh: "牛肉河粉",   vi: "Phở Bò",         origin: "🇻🇳" },
  { id: 1,  img: "food_1",  emoji: "🥖", zh: "越式法棍",   vi: "Bánh Mì",        origin: "🇻🇳" },
  { id: 2,  img: "food_2",  emoji: "☕", zh: "滴漏冰奶咖", vi: "Cà Phê Sữa Đá",  origin: "🇻🇳" },
  { id: 3,  img: "food_3",  emoji: "🍤", zh: "水晶春卷",   vi: "Gỏi Cuốn",       origin: "🇻🇳" },
  { id: 4,  img: "food_4",  emoji: "🍲", zh: "重庆火锅",   vi: "Lẩu Trùng Khánh", origin: "🇨🇳" },
  { id: 5,  img: "food_5",  emoji: "🥟", zh: "爆汁小笼包", vi: "Tiểu Long Bao",  origin: "🇨🇳" },
  { id: 6,  img: "food_6",  emoji: "🧋", zh: "珍珠奶茶",   vi: "Trà Sữa",        origin: "🇨🇳" },
  { id: 7,  img: "food_7",  emoji: "🦆", zh: "北京烤鸭",   vi: "Vịt Quay",       origin: "🇨🇳" },
  { id: 8,  img: "food_8",  emoji: "🥭", zh: "芒果糯米饭", vi: "Xôi Xoài",       origin: "🇻🇳" },
  { id: 9,  img: "food_9",  emoji: "🍢", zh: "冰糖葫芦",   vi: "Kẹo Hồ Lô",      origin: "🇨🇳" },
  { id: 10, img: "food_10", emoji: "🍨", zh: "杨枝甘露",   vi: "Chè Xoài Bưởi",  origin: "🇨🇳" },
  { id: 11, img: "food_11", emoji: "🍊", zh: "水豚柚子茶", vi: "Trà Bưởi Capy",  origin: "✨" },
];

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
    aiMemory: new Map(), // dishId -> Set(cardIdx)
    timers: [],
  };

  function later(fn, ms) {
    const id = setTimeout(() => {
      state.timers = state.timers.filter((x) => x !== id);
      if (state.active) fn();
    }, ms);
    state.timers.push(id);
    return id;
  }

  function clearTransientEffects() {
    const fx = document.getElementById("mem-fx-layer");
    if (fx) fx.innerHTML = "";
    const banner = document.getElementById("mem-banner");
    if (banner) banner.classList.remove("show");
  }

  function clearTimers() {
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
    clearTransientEffects();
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

  function resetMatch(gridMode = state.gridMode, vsAi = state.vsAi, customDeck = null, firstPlayer = 0) {
    clearTimers();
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
    state.dealAnim = true;
    state.aiMemory = new Map();
  }

  function rememberCardForAi(idx) {
    const card = state.cards[idx];
    if (!card) return;
    if (!state.aiMemory.has(card.dishId)) state.aiMemory.set(card.dishId, new Set());
    state.aiMemory.get(card.dishId).add(idx);
  }

  function spawnCardSparkles(cardEl, color = "#ffca28") {
    if (prefersReducedMotion()) return;
    const stage = document.getElementById("mem-fx-layer");
    if (!stage || !cardEl) return;
    const rect = cardEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    for (let i = 0; i < 12; i++) {
      const sp = document.createElement("div");
      sp.className = "mem-spark";
      sp.style.left = `${cx - 4}px`;
      sp.style.top = `${cy - 4}px`;
      sp.style.background = i % 2 === 0 ? color : "#fff59d";
      stage.appendChild(sp);
      const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.35;
      const dist = 30 + Math.random() * 44;
      sp.animate(
        [
          { transform: "translate(0,0) scale(1.25)", opacity: 1 },
          { transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist}px) scale(0.1)`, opacity: 0 },
        ],
        { duration: 520 + Math.random() * 180, easing: "cubic-bezier(0.16, 0.9, 0.3, 1)", fill: "forwards" }
      );
      later(() => sp.remove(), 750);
    }
  }

  function showGourmetBanner(dish, pts, streak) {
    const el = document.getElementById("mem-banner");
    if (!el || !dish) return;
    const streakTag = streak >= 2 ? `<span class="mem-streak-tag">${tShort(`🔥 连击 ×${streak}`, `🔥 Combo ×${streak}`)}</span>` : "";
    el.innerHTML = `
      <div class="mem-banner-main">${dish.origin} ${dish.emoji} ${t(dish.zh, dish.vi)}</div>
      <div class="mem-banner-sub">${streakTag} <b>+${pts} ${tShort("分", "điểm")}</b> • ${tShort("奖励连翻!", "Lật tiếp!")}</div>
    `;
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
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

  function finishGame() {
    const [s0, s1] = state.scores;
    state.winnerId = evaluateMemoryWinner(state.scores);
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

    const p1Name = playerLabel(1);
    const title =
      state.winnerId === -1
        ? t("🤝 两位吃货旗鼓相当，平局！", "🤝 Hòa nhau rồi!")
        : t(`🏆 ${playerLabel(state.winnerId)} 成为中越美食大赢家！`, `🏆 ${playerLabel(state.winnerId)} chiến thắng!`);
    const desc = t(
      `最终比分：噜噜 ${s0} 分（${state.pairs[0]} 对） vs ${p1Name} ${s1} 分（${state.pairs[1]} 对）\n满桌中越招牌美味都被你们品尝完啦！`,
      `Tỷ số: Lulu ${s0} (${state.pairs[0]} cặp) - ${p1Name} ${s1} (${state.pairs[1]} cặp)`
    );

    later(() => {
      ui.openModal({
        ribbon: t("🍜 中越美食翻翻乐结算", "🍜 Kết quả Lật Thẻ Ẩm Thực"),
        icon: state.winnerId === -1 ? "🍽️" : "👑",
        title,
        desc,
        buttons: [
          {
            text: t("🔄 再开一桌", "🔄 Chơi lại"),
            cls: "m-btn-green",
            onClick: () => {
              ui.closeModal();
              restartWithFirstTurn(state.gridMode, t("🍜 新一桌中越美食已上齐！", "🍜 Bàn ăn mới đã sẵn sàng!"));
            },
          },
          { text: t("🏠 返回大厅", "🏠 Về sảnh"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); ui.backToLobby(); } },
        ],
      });
    }, 520);
  }

  function flipCard(idx, fromRemote = false, isAiMove = false) {
    if (!state.active || state.winnerId !== null || state.busy) return;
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
    sound.playFlip();

    const cardEl = document.querySelector(`.mem-card[data-idx="${idx}"]`);
    if (cardEl) {
      cardEl.classList.add("flipped");
      cardEl.classList.remove("hint-glow");
    }

    if (!fromRemote && !isAiMove) {
      net.send({ gameType: "memory", eventType: "MEM_FLIP", idx });
    }

    if (state.openIndices.length < 2) {
      updateHud();
      if (state.vsAi && state.turn === 1 && state.openIndices.length === 1) {
        later(aiPickSecondCard, 620);
      }
      return;
    }

    // Two cards opened -> evaluate pair!
    state.busy = true;
    const [i1, i2] = state.openIndices;
    const c1 = state.cards[i1];
    const c2 = state.cards[i2];
    const el1 = document.querySelector(`.mem-card[data-idx="${i1}"]`);
    const el2 = document.querySelector(`.mem-card[data-idx="${i2}"]`);

    if (c1.dishId === c2.dishId) {
      // MATCH!!
      later(() => {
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
        sound.playMatch(state.streaks[actor]);

        if (el1) {
          el1.classList.add("matched", actor === 0 ? "own-p0" : "own-p1");
          spawnCardSparkles(el1, col);
        }
        if (el2) {
          el2.classList.add("matched", actor === 0 ? "own-p0" : "own-p1");
          spawnCardSparkles(el2, col);
        }
        showGourmetBanner(dish, pts, state.streaks[actor]);
        updateHud();

        state.busy = false;
        if (state.cards.every((c) => c.matched)) {
          finishGame();
        } else if (state.vsAi && state.turn === 1) {
          later(aiTakeTurn, 780);
        }
      }, 340);
    } else {
      // MISMATCH -> brief peek, cute shake, flip back & switch turn!
      later(() => {
        if (el1) el1.classList.add("mismatch");
        if (el2) el2.classList.add("mismatch");
        sound.playAlert();
      }, 360);

      later(() => {
        c1.flipped = false;
        c2.flipped = false;
        if (el1) el1.classList.remove("flipped", "mismatch");
        if (el2) el2.classList.remove("flipped", "mismatch");
        state.streaks[state.turn] = 0;
        state.openIndices = [];
        state.turn = 1 - state.turn;
        state.busy = false;
        updateHud();
        if (state.vsAi && state.turn === 1) {
          later(aiTakeTurn, 660);
        }
      }, 940);
    }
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

    // Find an unmatched pair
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
    indices.forEach((i) => {
      const el = document.querySelector(`.mem-card[data-idx="${i}"]`);
      if (el) {
        el.classList.add("hint-glow");
        spawnCardSparkles(el, "#ffeb3b");
      }
    });
    ui.showToast(t("✨ 金色微光已标出一对隐藏美食！快翻开它们～", "✨ Ánh vàng đã chỉ ra 1 cặp món ăn!"));
    later(() => {
      indices.forEach((i) => {
        const el = document.querySelector(`.mem-card[data-idx="${i}"]`);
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
      const matchIdx = [...seen].find((i) => i !== firstIdx && state.cards[i] && !state.cards[i].matched && !state.cards[i].flipped);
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

  function mountDOM() {
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    stage.innerHTML = `
      <div id="mem-fx-layer" class="mem-fx-layer" aria-hidden="true"></div>
      <div id="mem-header" class="arc-header"></div>
      <div id="mem-status" class="arc-status-pill" role="status" aria-live="polite"></div>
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

    // Apply rich Colab night-market backdrop!
    const tableWrap = document.getElementById("mem-table-wrap");
    const bgSrc = getArcadeImgSrc("bg_memory");
    if (tableWrap && bgSrc) {
      tableWrap.style.backgroundImage = `linear-gradient(rgba(36, 16, 8, 0.28), rgba(36, 16, 8, 0.35)), url("${bgSrc}")`;
    }

    document.getElementById("mem-hint-btn").onclick = () => useHintAction(false);
    document.getElementById("mem-mode-btn").onclick = () => {
      if (net.mode === "online" && net.role !== 0) {
        ui.showToast(t("请由房主噜噜切换棋盘大小哦～", "Chủ phòng Lulu mới đổi kích thước bàn được!"));
        return;
      }
      const nextMode = state.gridMode === "4x4" ? "4x6" : "4x4";
      restartWithFirstTurn(nextMode, t(`🍽️ 已切换为 ${nextMode} 美食盛宴！`, `🍽️ Đã đổi bàn ${nextMode}!`));
    };
    document.getElementById("mem-restart-btn").onclick = () => {
      if (net.mode === "online" && net.role !== 0) {
        ui.showToast(t("请由房主噜噜重开新一桌哦～", "Chủ phòng Lulu mới tạo bàn mới được!"));
        return;
      }
      restartWithFirstTurn(state.gridMode, t("🍜 重新洗牌上菜！", "🍜 Đã xáo bài mới!"));
    };
    document.getElementById("mem-chat-btn").onclick = () => window.app?.openQuickChatModal();
  }

  function renderGrid() {
    const gridEl = document.getElementById("mem-grid");
    if (!gridEl) return;
    gridEl.className = `mem-grid ${state.gridMode === "4x6" ? "grid-4x6" : "grid-4x4"}`;
    const backSrc = getArcadeImgSrc("food_card_back");
    const doDeal = state.dealAnim;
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
        const cardAria = c.flipped || c.matched ? dishLabel : tShort(`翻开第 ${idx + 1} 张美食卡`, `Lật thẻ số ${idx + 1}`);
        return `
          <button type="button" class="${cls}" data-idx="${idx}" aria-label="${cardAria}" style="--deal-delay:${idx * 32}ms">
            <div class="mem-card-inner">
              <div class="mem-face mem-back">
                <img src="${backSrc}" alt="${tShort("美食卡背面", "Mặt sau thẻ")}" draggable="false" />
                <span class="mem-back-shine"></span>
              </div>
              <div class="mem-face mem-front">
                <img src="${foodSrc}" alt="${dishLabel}" draggable="false" />
                <div class="mem-dish-label">${dish.origin} ${dishLabel}</div>
              </div>
            </div>
          </button>
        `;
      })
      .join("");

    gridEl.querySelectorAll(".mem-card").forEach((btn) => {
      btn.onclick = () => flipCard(Number(btn.dataset.idx), false, false);
    });
  }

  function updateHud() {
    if (!state.active) return;
    const header = document.getElementById("mem-header");
    const statusEl = document.getElementById("mem-status");
    const hintBtn = document.getElementById("mem-hint-btn");
    const modeBtn = document.getElementById("mem-mode-btn");
    const restartBtn = document.getElementById("mem-restart-btn");
    const chatBtn = document.getElementById("mem-chat-btn");

    if (restartBtn) restartBtn.setAttribute("aria-label", t("重新洗牌开始", "Xáo bài chơi lại"));
    if (chatBtn) chatBtn.setAttribute("aria-label", t("双语快捷喊话", "Tin nhắn nhanh song ngữ"));

    // Keep card labels & accessible names synchronized when language switches live
    const gridEl = document.getElementById("mem-grid");
    if (gridEl) {
      gridEl.querySelectorAll(".mem-card").forEach((btn) => {
        const idx = Number(btn.dataset.idx);
        const card = state.cards[idx];
        if (!card) return;
        const dish = MEM_DISHES[card.dishId] || MEM_DISHES[0];
        const dishLabel = tShort(dish.zh, dish.vi);
        btn.setAttribute("aria-label", card.flipped || card.matched ? dishLabel : tShort(`翻开第 ${idx + 1} 张美食卡`, `Lật thẻ số ${idx + 1}`));
        const lblEl = btn.querySelector(".mem-dish-label");
        if (lblEl) lblEl.textContent = `${dish.origin} ${dishLabel}`;
        const frontImg = btn.querySelector(".mem-front img");
        if (frontImg) frontImg.alt = dishLabel;
        const backImg = btn.querySelector(".mem-back img");
        if (backImg) backImg.alt = tShort("美食卡背面", "Mặt sau thẻ");
      });
    }

    if (header) {
      const renderBento = (pid) => {
        const items = state.collected[pid].slice(-5);
        if (!items.length) return `<span class="mem-bento-empty">${tShort("等待开吃…", "Chưa có món")}</span>`;
        return items.map((dId) => `<span class="mem-bento-ico">${MEM_DISHES[dId]?.emoji || "🍜"}</span>`).join("");
      };
      header.innerHTML = `
        <div class="arc-seat mem-seat${state.turn === 0 && state.winnerId === null ? " active" : ""}">
          <img src="${getSkinSrc(0)}" alt="${tShort("噜噜", "Lulu")}" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">🧡 ${tShort("噜噜", "Lulu")} · <b>${state.scores[0]}</b></div>
            <div class="mem-bento-row">${renderBento(0)}</div>
          </div>
        </div>
        <div class="arc-seat mem-seat${state.turn === 1 && state.winnerId === null ? " active" : ""}">
          <img src="${getSkinSrc(1)}" alt="${playerLabel(1)}" />
          <div class="arc-seat-info">
            <div class="arc-seat-name">💖 ${playerLabel(1)} · <b>${state.scores[1]}</b></div>
            <div class="mem-bento-row">${renderBento(1)}</div>
          </div>
        </div>
      `;
    }

    const totalPairs = state.cards.length / 2;
    const donePairs = state.pairs[0] + state.pairs[1];
    if (statusEl) {
      if (state.winnerId !== null) {
        statusEl.textContent =
          state.winnerId === -1
            ? t("🤝 平局！中越美食大满足！", "🤝 Hòa nhau!")
            : t(`🏆 ${playerLabel(state.winnerId)} 获胜！`, `🏆 ${playerLabel(state.winnerId)} chiến thắng!`);
      } else {
        const streakTxt = state.streaks[state.turn] >= 1 ? ` 🔥×${state.streaks[state.turn] + 1}` : "";
        statusEl.textContent = t(
          `🍜 轮到 ${playerLabel(state.turn)} 翻牌${streakTxt} · 进度 ${donePairs}/${totalPairs}`,
          `🍜 Lượt ${playerLabel(state.turn)}${streakTxt} · ${donePairs}/${totalPairs}`
        );
      }
    }

    const mySeat = net.mode === "online" && net.role >= 0 ? net.role : state.turn;
    if (hintBtn) {
      const left = state.hintsLeft[mySeat] || 0;
      hintBtn.disabled = left <= 0 || !canLocalAct();
      hintBtn.textContent = tShort(`✨ 偷看(${left})`, `✨ Gợi ý(${left})`);
    }
    if (modeBtn) {
      modeBtn.textContent = state.gridMode === "4x4" ? tShort("🍽️ 切 4×6", "🍽️ Bàn 4×6") : tShort("🍽️ 切 4×4", "🍽️ Bàn 4×4");
    }
  }

  function setFirstTurn(pid, triggerAi = false) {
    state.turn = pid === 1 ? 1 : 0;
    updateHud();
    if (triggerAi && state.vsAi && state.turn === 1 && state.winnerId === null && state.openIndices.length === 0) {
      later(aiTakeTurn, 620);
    }
  }

  function restartWithFirstTurn(gridMode, toastMsg) {
    const pick = ui.pickFirstTurn ? ui.pickFirstTurn() : { mode: "lulu", winner: 0, duel: null };
    resetMatch(gridMode, state.vsAi, null, pick.winner);
    renderGrid();
    updateHud();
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
    clearTimers();
    state.active = true;
    resetMatch(gridMode, vsAi, null, firstPlayer);
    mountDOM();
    renderGrid();
    updateHud();
    sound.playBgm("memory");
    if (sound.playFlip) sound.playFlip();
    if (net.mode === "online" && net.role === 0) sendSync("MEM_INIT");
    if (!deferAiStart && state.vsAi && state.turn === 1) {
      later(aiTakeTurn, 780);
    }
  }

  function enterAsGuest() {
    enter({ gridMode: "4x4", vsAi: false });
  }

  function exit() {
    clearTimers();
    state.active = false;
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "memory") return;
    if (data.eventType === "MEM_FLIP" && typeof data.idx === "number") {
      flipCard(data.idx, true, false);
      return;
    }
    if (data.eventType === "MEM_HINT" && Array.isArray(data.indices)) {
      if (typeof data.actor === "number") state.hintsLeft[data.actor] = Math.max(0, (state.hintsLeft[data.actor] || 1) - 1);
      sound.playSweet();
      updateHud();
      applyHintHighlight(data.indices);
      return;
    }
    if (data.eventType === "MEM_INIT" || data.eventType === "SYNC_FULL") {
      if (Array.isArray(data.cards)) {
        resetMatch(data.gridMode || "4x4", false, data.cards);
        state.turn = data.turn || 0;
        if (Array.isArray(data.scores)) state.scores = [...data.scores];
        if (Array.isArray(data.pairs)) state.pairs = [...data.pairs];
        if (Array.isArray(data.streaks)) state.streaks = [...data.streaks];
        if (Array.isArray(data.collected)) state.collected = [data.collected[0].slice(), data.collected[1].slice()];
        if (Array.isArray(data.hintsLeft)) state.hintsLeft = [...data.hintsLeft];
        state.winnerId = typeof data.winnerId === "number" ? data.winnerId : null;
        renderGrid();
        updateHud();
        if (data.extra?.toast) ui.showToast(data.extra.toast);
      }
    }
  }

  return {
    state,
    setFirstTurn,
    enter,
    enterAsGuest,
    exit,
    render: updateHud,
    syncFull: () => sendSync("SYNC_FULL"),
    handleRemoteMessage,
  };
}
