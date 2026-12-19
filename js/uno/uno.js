// Standalone High-Craft Capybara UNO Module
// - Authentic glossy oval UNO cards + elastic fanned hand layout
// - Action burst effects (+2, +4, Skip, Reverse, UNO!)
// - Smart AI for 3-4 player seats (prefers color match, picks strongest color on wild)
// - Authoritative host PeerJS online sync with hand privacy isolation

import { t, tShort, getLangMode } from "../i18n.js";
import { sound } from "../audio.js";
import { net } from "../network.js";
import { getSkinSrc } from "../skins.js";

const UNO_COLORS = ["red", "yellow", "green", "blue"];
const COLOR_META = {
  red:    { zh: "红", vi: "Đỏ",         hex: "#e53935" },
  yellow: { zh: "黄", vi: "Vàng",       hex: "#f9a825" },
  green:  { zh: "绿", vi: "Xanh lá",    hex: "#2e7d32" },
  blue:   { zh: "蓝", vi: "Xanh dương", hex: "#1565c0" },
};

function buildDeck() {
  const cards = [];
  let uid = 1;
  for (const color of UNO_COLORS) {
    cards.push({ id: uid++, color, kind: "number", value: 0 });
    for (let v = 1; v <= 9; v++) {
      cards.push({ id: uid++, color, kind: "number", value: v });
      cards.push({ id: uid++, color, kind: "number", value: v });
    }
    for (const act of ["skip", "reverse", "draw2"]) {
      cards.push({ id: uid++, color, kind: act, value: act });
      cards.push({ id: uid++, color, kind: act, value: act });
    }
  }
  for (let i = 0; i < 4; i++) {
    cards.push({ id: uid++, color: "wild", kind: "wild", value: "wild" });
    cards.push({ id: uid++, color: "wild", kind: "wild4", value: "wild4" });
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function createPlayers(count) {
  const roster = [
    { id: 0, nameZh: "噜噜", nameVi: "Lulu", isAI: false },
    { id: 1, nameZh: "噜妹", nameVi: "Lumei", isAI: false },
    { id: 2, nameZh: "水豚AI-3", nameVi: "Capy AI-3", isAI: true },
    { id: 3, nameZh: "水豚AI-4", nameVi: "Capy AI-4", isAI: true },
  ];
  return roster.slice(0, count).map((r) => ({ ...r, hand: [], calledUno: false }));
}

function cardMainSymbol(card) {
  if (!card) return "";
  if (card.kind === "number") return String(card.value);
  if (card.kind === "skip") return "🚫";
  if (card.kind === "reverse") return "🔁";
  if (card.kind === "draw2") return "+2";
  if (card.kind === "wild") return "🌈";
  if (card.kind === "wild4") return "+4";
  return "UNO";
}

function cardSubLabel(card) {
  if (!card) return "";
  const map = {
    skip:    tShort("跳过", "Bỏ lượt"),
    reverse: tShort("反转", "Đảo"),
    draw2:   tShort("罚抽2", "+2 lá"),
    wild:    tShort("变色", "Đổi màu"),
    wild4:   tShort("变色+4", "Đổi +4"),
  };
  if (map[card.kind]) return map[card.kind];
  const meta = COLOR_META[card.color];
  return meta ? (getLangMode() === "vi" ? meta.vi : meta.zh) : "";
}

function renderUnoCardInner(card) {
  const sym = cardMainSymbol(card);
  const sub = cardSubLabel(card);
  const needsLine = card && card.kind === "number" && (card.value === 6 || card.value === 9);
  const symHtml = needsLine ? `<span class="uno-underline">${sym}</span>` : sym;
  return `
    <span class="uno-corner tl">${symHtml}</span>
    <div class="uno-oval">
      <div class="uno-center-sym">${symHtml}</div>
      <div class="uno-center-sub">${sub}</div>
    </div>
    <span class="uno-corner br">${symHtml}</span>
  `;
}

export function createUnoEngine(ui) {
  const state = {
    active: false,
    playerCount: 2,
    direction: 1,
    currentIdx: 0,
    currentColor: "red",
    topCard: null,
    deck: [],
    discard: [],
    players: [],
    winnerIdx: -1,
    drewThisTurn: false,
    privacyAuto: false,
    handHidden: false,
    lastEffectText: "",
  };

  let aiTimer = null;

  function clearAiTimer() {
    if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
  }

  function showTableBurst(text, color = "#ffca28") {
    const stage = document.getElementById("uno-table-burst");
    if (!stage) return;
    stage.textContent = text;
    stage.style.color = color;
    stage.classList.remove("show");
    void stage.offsetWidth;
    stage.classList.add("show");
  }

  function drawCards(count = 1) {
    const out = [];
    for (let i = 0; i < count; i++) {
      if (state.deck.length === 0) {
        if (state.discard.length > 1) {
          const keep = state.discard.pop();
          state.deck = state.discard;
          state.discard = [keep];
          for (let x = state.deck.length - 1; x > 0; x--) {
            const y = Math.floor(Math.random() * (x + 1));
            [state.deck[x], state.deck[y]] = [state.deck[y], state.deck[x]];
          }
        } else {
          state.deck = buildDeck();
        }
      }
      if (state.deck.length > 0) out.push(state.deck.pop());
    }
    return out;
  }

  function isPlayable(card) {
    if (!card || !state.topCard) return false;
    if (card.color === "wild") return true;
    if (card.color === state.currentColor) return true;
    if (card.kind === "number" && state.topCard.kind === "number" && card.value === state.topCard.value) return true;
    if (card.kind !== "number" && card.kind === state.topCard.kind) return true;
    return false;
  }

  function advanceTurn(steps = 1) {
    const n = state.playerCount;
    state.currentIdx = (((state.currentIdx + state.direction * steps) % n) + n) % n;
    state.drewThisTurn = false;
    if (net.mode === "local" && state.privacyAuto && !state.players[state.currentIdx].isAI) {
      state.handHidden = true;
    }
  }

  function sanitizeForGuest() {
    return {
      active: state.active,
      playerCount: state.playerCount,
      direction: state.direction,
      currentIdx: state.currentIdx,
      currentColor: state.currentColor,
      topCard: state.topCard,
      deckCount: state.deck.length,
      winnerIdx: state.winnerIdx,
      drewThisTurn: state.drewThisTurn,
      lastEffectText: state.lastEffectText,
      players: state.players.map((p, idx) => ({
        id: p.id, nameZh: p.nameZh, nameVi: p.nameVi, isAI: p.isAI,
        calledUno: p.calledUno,
        handCount: p.hand.length,
        hand: idx === 1 ? p.hand : [],
      })),
    };
  }

  function syncHostToGuest(eventType, extra = {}) {
    if (net.mode !== "online" || net.role !== 0 || !state.active) return;
    net.send({
      gameType: "uno",
      eventType,
      extra,
      uno: sanitizeForGuest(),
    });
  }

  function sendGuestAction(action, detail = {}) {
    if (net.mode !== "online" || net.role !== 1) return;
    net.send({ gameType: "uno", eventType: "UNO_GUEST_ACTION", action, detail });
  }

  function openWinModal(winner) {
    sound.playWin();
    ui.openModal({
      ribbon: t("🏆 水豚 UNO 决出胜负", "🏆 Kết thúc UNO"),
      icon: "👑",
      title: t(`${winner.nameZh} 率先出完手牌夺冠！`, `${winner.nameVi} thắng ván UNO!`),
      desc: t("精彩的一局！点击下方立刻再来一局，或切回大厅玩大富翁～", "Ván đấu quá đỉnh! Chơi tiếp hoặc quay về sảnh nhé!"),
      buttons: [
        {
          text: t("再来一局", "Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            if (net.mode === "online" && net.role === 1) sendGuestAction("restart");
            else initGame(state.playerCount);
          },
        },
        { text: t("回大厅", "Về sảnh"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); ui.backToLobby(); } },
      ],
    });
  }

  function openColorPicker(playerIdx, handIdx) {
    const customEl = document.getElementById("modal-custom");
    customEl.innerHTML = "";
    const grid = document.createElement("div");
    grid.className = "uno-color-picker-grid";
    UNO_COLORS.forEach((col) => {
      const meta = COLOR_META[col];
      const btn = document.createElement("button");
      btn.className = "uno-color-pick-btn";
      btn.style.background = meta.hex;
      btn.textContent = `${meta.zh} • ${meta.vi}`;
      btn.onclick = () => {
        ui.closeModal();
        playCardAt(playerIdx, handIdx, col);
      };
      grid.appendChild(btn);
    });
    customEl.appendChild(grid);
    ui.openModal({
      ribbon: t("🌈 万能变色", "🌈 Chọn màu"),
      icon: "🌈",
      title: t("选择接下来生效的颜色", "Chọn màu tiếp theo"),
      desc: "",
      customHtmlReady: true,
      buttons: [{ text: t("取消", "Hủy"), cls: "m-btn-gray", onClick: ui.closeModal }],
    });
  }

  function playCardAt(playerIdx, handIdx, chosenWildColor = null) {
    if (!state.active || state.winnerIdx !== -1) return;
    if (playerIdx !== state.currentIdx) return;
    const p = state.players[playerIdx];
    if (!p) return;
    const card = p.hand[handIdx];
    if (!card || !isPlayable(card)) return;

    if (card.color === "wild" && !chosenWildColor) {
      openColorPicker(playerIdx, handIdx);
      return;
    }

    if (net.mode === "online" && net.role === 1) {
      sendGuestAction("play", { cardId: card.id, wildColor: chosenWildColor });
      return;
    }

    p.hand.splice(handIdx, 1);
    state.topCard = card;
    state.discard.push(card);
    state.currentColor = card.color === "wild" ? (chosenWildColor || "red") : card.color;
    state.drewThisTurn = false;
    if (p.hand.length > 1) p.calledUno = false;

    sound.playCard();

    if (p.hand.length === 0) {
      state.winnerIdx = playerIdx;
      state.lastEffectText = `👑 ${p.nameZh} WIN!`;
      render();
      const winMsg = t(`🏆 ${p.nameZh} 赢得了水豚 UNO！`, `🏆 ${p.nameVi} thắng UNO!`);
      ui.showToast(winMsg);
      syncHostToGuest("UNO_WIN", { toast: winMsg });
      openWinModal(p);
      return;
    }

    let toastMsg = `${p.nameZh} 出牌 ${cardMainSymbol(card)}`;
    const colMeta = COLOR_META[state.currentColor];
    if (card.color === "wild" && colMeta) toastMsg += ` → ${colMeta.zh}`;
    state.lastEffectText = "";

    if (card.kind === "skip") {
      advanceTurn(2);
      state.lastEffectText = "🚫 SKIP!";
      showTableBurst("🚫 跳过!", "#ff7043");
      sound.playAlert();
      toastMsg += t("（跳过下家）", " (Bỏ lượt)");
    } else if (card.kind === "reverse") {
      if (state.playerCount === 2) {
        advanceTurn(2);
        state.lastEffectText = "🔁 连打!";
        showTableBurst("🔁 连打!", "#29b6f6");
        toastMsg += t("（2人反转=连打）", " (Đảo = đánh tiếp)");
      } else {
        state.direction *= -1;
        advanceTurn(1);
        state.lastEffectText = "🔁 反转!";
        showTableBurst("🔁 反转方向!", "#29b6f6");
        toastMsg += t("（顺序反转）", " (Đảo chiều)");
      }
    } else if (card.kind === "draw2") {
      advanceTurn(1);
      const target = state.players[state.currentIdx];
      target.hand.push(...drawCards(2));
      target.calledUno = false;
      state.lastEffectText = `+2 → ${target.nameZh}`;
      showTableBurst(`💥 ${target.nameZh} +2!`, "#ff5252");
      sound.playAlert();
      toastMsg += t(`（${target.nameZh} 罚抽2张）`, ` (${target.nameVi} +2)`);
      advanceTurn(1);
    } else if (card.kind === "wild4") {
      advanceTurn(1);
      const target = state.players[state.currentIdx];
      target.hand.push(...drawCards(4));
      target.calledUno = false;
      state.lastEffectText = `+4 → ${target.nameZh}`;
      showTableBurst(`🌈💥 ${target.nameZh} +4!`, "#ffca28");
      sound.playAlert();
      toastMsg += t(`（${target.nameZh} 罚抽4张）`, ` (${target.nameVi} +4)`);
      advanceTurn(1);
    } else {
      advanceTurn(1);
    }

    ui.showToast(toastMsg);
    render(true);
    syncHostToGuest("UNO_PLAY", { toast: toastMsg });
    maybeRunAI();
  }

  function drawCardAction() {
    if (!state.active || state.winnerIdx !== -1) return;
    const cur = state.players[state.currentIdx];
    if (!cur || cur.isAI) return;
    if (net.mode === "online" && net.role >= 0 && net.role !== state.currentIdx) {
      ui.showToast(t("还没轮到你摸牌哦", "Chưa tới lượt bạn rút bài!"));
      return;
    }
    if (state.drewThisTurn) {
      ui.showToast(t("本回合已摸过牌，可以直接打出或点「过牌」", "Đã rút 1 lá, hãy đánh hoặc bấm Bỏ qua!"));
      return;
    }
    if (net.mode === "online" && net.role === 1) { sendGuestAction("draw"); return; }

    const drawn = drawCards(1);
    cur.hand.push(...drawn);
    cur.calledUno = false;
    sound.playCard();

    if (drawn[0] && isPlayable(drawn[0])) {
      state.drewThisTurn = true;
      const msg = t(`${cur.nameZh} 摸到可出的牌！可直接出牌或点「过牌」`, `${cur.nameVi} rút được lá đánh được!`);
      ui.showToast(msg); render(); syncHostToGuest("UNO_DRAW", { toast: msg });
    } else {
      const msg = t(`${cur.nameZh} 摸了 1 张牌`, `${cur.nameVi} rút 1 lá bài`);
      advanceTurn(1);
      ui.showToast(msg); render(); syncHostToGuest("UNO_DRAW", { toast: msg });
      maybeRunAI();
    }
  }

  function passAfterDrawAction() {
    if (!state.active || state.winnerIdx !== -1 || !state.drewThisTurn) return;
    if (net.mode === "online" && net.role >= 0 && net.role !== state.currentIdx) return;
    if (net.mode === "online" && net.role === 1) { sendGuestAction("pass"); return; }
    const cur = state.players[state.currentIdx];
    const msg = t(`${cur.nameZh} 选择过牌`, `${cur.nameVi} bỏ lượt`);
    advanceTurn(1);
    ui.showToast(msg); render(); syncHostToGuest("UNO_PASS", { toast: msg });
    maybeRunAI();
  }

  function callUnoAction() {
    if (!state.active || state.winnerIdx !== -1) return;
    if (net.mode === "online" && net.role === 1) { sendGuestAction("callUno"); return; }
    const viewerIdx = net.mode === "online" && net.role >= 0 ? net.role : state.currentIdx;
    const p = state.players[viewerIdx];
    if (!p) return;
    if (p.hand.length <= 2) {
      p.calledUno = true;
      sound.playSweet();
      showTableBurst(`📣 ${p.nameZh} UNO!`, "#ffeb3b");
      const msg = t(`📣 ${p.nameZh} 喊出了 UNO！`, `📣 ${p.nameVi} hô UNO!`);
      ui.showToast(msg); render(); syncHostToGuest("UNO_CALL", { toast: msg });
    } else {
      ui.showToast(t("手牌剩 1~2 张时才能喊 UNO 哦！", "Chỉ hô UNO khi còn 1-2 lá!"));
    }
  }

  function catchPenaltyAction() {
    if (!state.active || state.winnerIdx !== -1) return;
    if (net.mode === "online" && net.role === 1) { sendGuestAction("catchUno"); return; }
    const viewerIdx = net.mode === "online" && net.role >= 0 ? net.role : state.currentIdx;
    const offenderIdx = state.players.findIndex((p, idx) => idx !== viewerIdx && p.hand.length === 1 && !p.calledUno);
    if (offenderIdx === -1) {
      ui.showToast(t("目前没有忘喊 UNO 的对手可抓哦", "Không có đối thủ nào quên hô UNO!"));
      return;
    }
    const off = state.players[offenderIdx];
    off.hand.push(...drawCards(2));
    off.calledUno = false;
    sound.playAlert();
    showTableBurst(`🚨 抓包 +2!`, "#ff5252");
    const msg = t(`🚨 抓包成功！${off.nameZh} 忘了喊 UNO，罚抽 2 张！`, `🚨 ${off.nameVi} quên hô UNO, phạt +2 lá!`);
    ui.showToast(msg); render(); syncHostToGuest("UNO_CATCH", { toast: msg });
  }

  function togglePrivacy() {
    if (net.mode === "online") {
      ui.showToast(t("联机模式已自动隔离手牌，无需手动遮罩～", "Online đã tự ẩn bài đối phương!"));
      return;
    }
    state.privacyAuto = !state.privacyAuto;
    state.handHidden = state.privacyAuto;
    render();
  }

  function chooseSmartAiColor(hand) {
    const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
    hand.forEach((c) => { if (counts[c.color] !== undefined) counts[c.color] += 1; });
    return UNO_COLORS.reduce((best, col) => (counts[col] > counts[best] ? col : best), "red");
  }

  function maybeRunAI() {
    if (!state.active || state.winnerIdx !== -1) return;
    if (net.mode === "online" && net.role === 1) return;
    const cur = state.players[state.currentIdx];
    if (!cur || !cur.isAI) return;
    clearAiTimer();
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (!state.active || state.winnerIdx !== -1) return;
      const p = state.players[state.currentIdx];
      if (!p || !p.isAI) return;
      // Prefer non-wild playable cards first so AI saves wilds smartly
      let idx = p.hand.findIndex((c) => c.color !== "wild" && isPlayable(c));
      if (idx === -1) idx = p.hand.findIndex((c) => isPlayable(c));
      if (idx !== -1) {
        if (p.hand.length === 2 && Math.random() < 0.8) p.calledUno = true;
        const card = p.hand[idx];
        const wildCol = card.color === "wild" ? chooseSmartAiColor(p.hand) : null;
        playCardAt(state.currentIdx, idx, wildCol);
      } else {
        const drawn = drawCards(1);
        p.hand.push(...drawn);
        p.calledUno = false;
        sound.playCard();
        if (drawn[0] && isPlayable(drawn[0])) {
          const wildCol = drawn[0].color === "wild" ? chooseSmartAiColor(p.hand) : null;
          playCardAt(state.currentIdx, p.hand.length - 1, wildCol);
        } else {
          const msg = t(`${p.nameZh} 摸了 1 张牌`, `${p.nameVi} rút 1 lá bài`);
          advanceTurn(1);
          ui.showToast(msg); render(); syncHostToGuest("UNO_AI_DRAW", { toast: msg });
          maybeRunAI();
        }
      }
    }, 760);
  }

  function render(animateDiscard = false) {
    if (!state.active) return;

    const seatsEl = document.getElementById("uno-seats-row");
    seatsEl.innerHTML = "";
    state.players.forEach((p, idx) => {
      const chip = document.createElement("div");
      chip.className = `uno-seat-chip${idx === state.currentIdx ? " active" : ""}`;
      const avatarSrc = getSkinSrc(p.id % 2);
      const unoTag = p.hand.length === 1 ? (p.calledUno ? `<span class="uno-tag-safe">UNO!</span>` : `<span class="uno-tag-warn">⚠️1张</span>`) : "";
      chip.innerHTML = `
        <img class="uno-seat-avatar" src="${avatarSrc}" alt="${p.nameZh}" />
        <div class="uno-seat-meta">
          <div class="uno-seat-name">${p.nameZh}</div>
          <div class="uno-seat-count">🃏 ${p.hand.length} ${unoTag}</div>
        </div>
      `;
      seatsEl.appendChild(chip);
    });

    const cur = state.players[state.currentIdx] || state.players[0];
    const colMeta = COLOR_META[state.currentColor] || COLOR_META.red;
    const dirIcon = state.direction === 1 ? "↻ 顺时针" : "↺ 逆时针";
    document.getElementById("uno-status-line").innerHTML = `
      <span class="uno-dir-badge">${dirIcon}</span>
      <span>${tShort("回合", "Lượt")}: <b>${cur ? cur.nameZh : ""}</b></span>
      <span class="uno-active-color-pill" style="border-color:${colMeta.hex};">
        <span class="uno-color-dot" style="background:${colMeta.hex}"></span>
        <b>${getLangMode() === "vi" ? colMeta.vi : colMeta.zh}</b>
      </span>
    `;
    document.getElementById("uno-deck-count").textContent = `${state.deck.length}`;

    const discEl = document.getElementById("uno-discard-pile");
    if (state.topCard) {
      discEl.className = `uno-card-ui uno-c-${state.topCard.color}${animateDiscard ? " pop-in" : ""}`;
      discEl.innerHTML = renderUnoCardInner(state.topCard);
      // Tint ring around discard pile to show chosen wild color clearly!
      discEl.style.boxShadow = `0 5px 0 #4a2511, 0 0 0 3px ${colMeta.hex}, 0 0 18px ${colMeta.hex}88`;
    }

    const viewerIdx = net.mode === "online" && net.role >= 0 ? net.role : state.currentIdx;
    const viewer = state.players[viewerIdx] || cur;
    const isMyTurn = viewerIdx === state.currentIdx && state.winnerIdx === -1 && viewer && !viewer.isAI;

    const passBtn = document.getElementById("btn-uno-pass");
    if (passBtn) passBtn.style.display = isMyTurn && state.drewThisTurn ? "inline-flex" : "none";

    const hideToggle = document.getElementById("btn-uno-hide-toggle");
    if (hideToggle) {
      hideToggle.textContent = state.privacyAuto ? tShort("👁️ 遮罩:开", "👁️ Ẩn: Bật") : tShort("🙈 防偷看", "🙈 Ẩn bài");
    }

    document.getElementById("uno-hand-title").textContent = viewer
      ? `🃏 ${viewer.nameZh}${tShort(" 的手牌", " cầm")} (${viewer.hand.length})`
      : "";

    const handScroll = document.getElementById("uno-hand-scroll");
    handScroll.innerHTML = "";
    if (net.mode === "local" && state.handHidden) {
      const mask = document.createElement("div");
      mask.className = "uno-privacy-mask";
      mask.textContent = t(`🙈 轮到 ${viewer.nameZh} • 点击翻开手牌`, `🙈 Lượt ${viewer.nameVi} • Chạm để xem bài`);
      mask.onclick = () => { state.handHidden = false; render(); };
      handScroll.appendChild(mask);
      return;
    }

    if (!viewer) return;
    // Sort hand visually by color then value for super crisp readability!
    const indexedHand = viewer.hand.map((c, origIdx) => ({ c, origIdx }));
    const colOrder = { red: 0, yellow: 1, green: 2, blue: 3, wild: 4 };
    indexedHand.sort((a, b) => (colOrder[a.c.color] - colOrder[b.c.color]) || String(a.c.value).localeCompare(String(b.c.value)));

    const totalCards = indexedHand.length;
    indexedHand.forEach(({ c, origIdx }, visualIdx) => {
      const canPlay = isMyTurn && isPlayable(c);
      const cEl = document.createElement("button");
      cEl.type = "button";
      cEl.className = `uno-card-ui uno-hand-card uno-c-${c.color} ${canPlay ? "playable" : "unplayable"}`;
      // Subtle fan angle
      const mid = (totalCards - 1) / 2;
      const deg = totalCards > 3 ? Math.max(-9, Math.min(9, (visualIdx - mid) * 1.8)) : 0;
      cEl.style.setProperty("--fan-rot", `${deg.toFixed(1)}deg`);
      cEl.innerHTML = renderUnoCardInner(c);
      cEl.onclick = () => {
        if (!isMyTurn) { ui.showToast(t("还没轮到你出牌哦", "Chưa tới lượt bạn đánh!")); return; }
        if (!isPlayable(c)) { ui.showToast(t("颜色/数字/符号不匹配哦", "Lá bài không hợp lệ!")); sound.playAlert(); return; }
        playCardAt(viewerIdx, origIdx);
      };
      handScroll.appendChild(cEl);
    });
  }

  function initGame(playerCount = state.playerCount) {
    clearAiTimer();
    const n = Math.max(2, Math.min(4, Number(playerCount) || 2));
    state.active = true;
    state.playerCount = n;
    state.direction = 1;
    state.currentIdx = 0;
    state.winnerIdx = -1;
    state.drewThisTurn = false;
    state.handHidden = false;
    state.lastEffectText = "";
    state.players = createPlayers(n);
    const deck = buildDeck();
    for (let c = 0; c < 7; c++) {
      for (let p = 0; p < n; p++) state.players[p].hand.push(deck.pop());
    }
    let startCard = deck.pop();
    let guard = 0;
    while (startCard && startCard.kind !== "number" && guard < 40) {
      deck.unshift(startCard);
      startCard = deck.pop();
      guard++;
    }
    state.topCard = startCard || { id: 999, color: "red", kind: "number", value: 5 };
    state.currentColor = state.topCard.color;
    state.discard = [state.topCard];
    state.deck = deck;

    sound.playBgm("uno");
    render(true);
    const startMsg = t(`🃏 水豚 UNO 开局（${n}人）！`, `🃏 Bắt đầu UNO (${n} người)!`);
    ui.showToast(startMsg);
    syncHostToGuest("UNO_INIT", { toast: startMsg });
    maybeRunAI();
  }

  function handleGuestActionOnHost(data) {
    if (net.role !== 0 || !state.active) return;
    const actorIdx = 1;
    const { action, detail = {} } = data;
    if (action === "play") {
      if (state.currentIdx !== actorIdx) return;
      const p = state.players[actorIdx];
      const hIdx = p.hand.findIndex((c) => c.id === detail.cardId);
      if (hIdx !== -1) playCardAt(actorIdx, hIdx, detail.wildColor || null);
    } else if (action === "draw") {
      if (state.currentIdx !== actorIdx || state.drewThisTurn) return;
      const p = state.players[actorIdx];
      const drawn = drawCards(1);
      p.hand.push(...drawn); p.calledUno = false; sound.playCard();
      if (drawn[0] && isPlayable(drawn[0])) {
        state.drewThisTurn = true;
        const msg = t(`${p.nameZh} 摸到可出的牌！`, `${p.nameVi} rút được lá đánh được!`);
        ui.showToast(msg); render(); syncHostToGuest("UNO_DRAW", { toast: msg });
      } else {
        const msg = t(`${p.nameZh} 摸了 1 张牌`, `${p.nameVi} rút 1 lá bài`);
        advanceTurn(1); ui.showToast(msg); render(); syncHostToGuest("UNO_DRAW", { toast: msg });
        maybeRunAI();
      }
    } else if (action === "pass") {
      if (state.currentIdx !== actorIdx || !state.drewThisTurn) return;
      const p = state.players[actorIdx];
      const msg = t(`${p.nameZh} 选择过牌`, `${p.nameVi} bỏ lượt`);
      advanceTurn(1); ui.showToast(msg); render(); syncHostToGuest("UNO_PASS", { toast: msg });
      maybeRunAI();
    } else if (action === "callUno") {
      const p = state.players[actorIdx];
      if (p && p.hand.length <= 2) {
        p.calledUno = true; sound.playSweet(); showTableBurst(`📣 ${p.nameZh} UNO!`, "#ffeb3b");
        const msg = t(`📣 ${p.nameZh} 喊出了 UNO！`, `📣 ${p.nameVi} hô UNO!`);
        ui.showToast(msg); render(); syncHostToGuest("UNO_CALL", { toast: msg });
      }
    } else if (action === "catchUno") {
      const offenderIdx = state.players.findIndex((p, idx) => idx !== actorIdx && p.hand.length === 1 && !p.calledUno);
      if (offenderIdx !== -1) {
        const off = state.players[offenderIdx];
        off.hand.push(...drawCards(2)); off.calledUno = false; sound.playAlert();
        const msg = t(`🚨 ${state.players[actorIdx].nameZh} 抓包成功！${off.nameZh} 罚抽 2 张！`, `🚨 ${off.nameVi} phạt +2 lá!`);
        ui.showToast(msg); render(); syncHostToGuest("UNO_CATCH", { toast: msg });
      }
    } else if (action === "restart") {
      initGame(state.playerCount);
    }
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "uno") return;
    if (data.eventType === "UNO_GUEST_ACTION") {
      handleGuestActionOnHost(data);
      return;
    }
    if (net.role === 0) return;
    if (!data.uno) return;
    const u = data.uno;
    state.active = !!u.active;
    state.playerCount = u.playerCount || 2;
    state.direction = u.direction || 1;
    state.currentIdx = u.currentIdx || 0;
    state.currentColor = u.currentColor || "red";
    state.topCard = u.topCard || null;
    state.winnerIdx = typeof u.winnerIdx === "number" ? u.winnerIdx : -1;
    state.drewThisTurn = !!u.drewThisTurn;
    state.deck = new Array(u.deckCount || 0).fill(null);
    if (Array.isArray(u.players)) {
      state.players = u.players.map((rp, idx) => ({
        id: rp.id, nameZh: rp.nameZh, nameVi: rp.nameVi, isAI: !!rp.isAI,
        calledUno: !!rp.calledUno,
        hand: idx === net.role && Array.isArray(rp.hand)
          ? rp.hand
          : new Array(rp.handCount || 0).fill({ id: -1, color: "wild", kind: "wild", value: "wild" }),
      }));
    }
    sound.playCard();
    if (u.lastEffectText) showTableBurst(u.lastEffectText, "#ffca28");
    render(true);
    if (data.extra && data.extra.toast) ui.showToast(data.extra.toast);
    if (state.winnerIdx !== -1 && state.players[state.winnerIdx]) {
      openWinModal(state.players[state.winnerIdx]);
    }
  }

  return {
    state,
    enter(playerCount) { initGame(playerCount); },
    enterAsGuest() { state.active = true; sound.playBgm("uno"); },
    exit() { clearAiTimer(); state.active = false; },
    syncFull() { syncHostToGuest("UNO_SYNC_FULL"); },
    handleRemoteMessage,
    drawCardAction,
    passAfterDrawAction,
    callUnoAction,
    catchPenaltyAction,
    togglePrivacy,
    render,
  };
}
