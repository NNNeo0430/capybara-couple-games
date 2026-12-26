// Standalone High-Craft Capybara UNO Module — Full Flying Card, Flip, Draw Arc & Special Action Animations
// - Authentic glossy oval UNO cards + elastic fanned hand layout + realistic discard stack
// - Full flight animations: Hand -> Discard, Opponent Seat -> Discard (mid-air flip!), Deck -> Hand / Victim (+2/+4)
// - Wild color flood wave, Reverse orbital spin, Skip seat slam, +2/+4 screen shake & sparkles
// - Authoritative host WSS online sync with hand privacy isolation & remote move animation replay

import { t, tShort, getLangMode, prefersReducedMotion } from "../i18n.js?v=17";
import { isUnoCardPlayable, computeNextUnoTurn, evaluateUnoWinner } from "../core/rules.js?v=17";
import { sound } from "../audio.js?v=17";
import { net } from "../network.js?v=17";
import { getSkinSrc } from "../skins.js?v=17";

const UNO_COLORS = ["red", "yellow", "green", "blue"];
const UNO_COLOR_META = {
  red:    { zh: "红", vi: "Đỏ",         hex: "#e53935" },
  yellow: { zh: "黄", vi: "Vàng",       hex: "#f9a825" },
  green:  { zh: "绿", vi: "Xanh lá",    hex: "#2e7d32" },
  blue:   { zh: "蓝", vi: "Xanh dương", hex: "#1565c0" },
};

function unoBuildDeck() {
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

function unoCreatePlayers(count) {
  const roster = [
    { id: 0, nameZh: "噜噜", nameVi: "Lulu", isAI: false },
    { id: 1, nameZh: "噜妹", nameVi: "Lumei", isAI: false },
    { id: 2, nameZh: "水豚AI-3", nameVi: "Capy AI-3", isAI: true },
    { id: 3, nameZh: "水豚AI-4", nameVi: "Capy AI-4", isAI: true },
  ];
  return roster.slice(0, count).map((r) => ({ ...r, hand: [], calledUno: false }));
}

function unoCardMainSymbol(card) {
  if (!card) return "";
  if (card.kind === "number") return String(card.value);
  if (card.kind === "skip") return "🚫";
  if (card.kind === "reverse") return "🔁";
  if (card.kind === "draw2") return "+2";
  if (card.kind === "wild") return "🌈";
  if (card.kind === "wild4") return "+4";
  return "UNO";
}

function unoCardSubLabel(card) {
  if (!card) return "";
  const map = {
    skip:    tShort("跳过", "Bỏ lượt"),
    reverse: tShort("反转", "Đảo"),
    draw2:   tShort("罚抽2", "+2 lá"),
    wild:    tShort("变色", "Đổi màu"),
    wild4:   tShort("变色+4", "Đổi +4"),
  };
  if (map[card.kind]) return map[card.kind];
  const meta = UNO_COLOR_META[card.color];
  return meta ? (getLangMode() === "vi" ? meta.vi : meta.zh) : "";
}

function unoRenderCardInner(card) {
  const sym = unoCardMainSymbol(card);
  const sub = unoCardSubLabel(card);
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
    prevTopCard: null,
    deck: [],
    discard: [],
    players: [],
    winnerIdx: -1,
    drewThisTurn: false,
    privacyAuto: false,
    handHidden: false,
    lastEffectText: "",
    animBusy: false,
    justDrawnCardId: null,
    dealAnimPending: false,
    resultRecorded: false,
  };

  let aiTimer = null;
  let animTimers = [];
  let guestActionLock = false;
  let guestLockTimer = null;
  let pendingGuestActions = [];

  function unlockGuestAction() {
    if (guestLockTimer) { clearTimeout(guestLockTimer); guestLockTimer = null; }
    guestActionLock = false;
  }

  function lockGuestAction() {
    unlockGuestAction();
    guestActionLock = true;
    guestLockTimer = setTimeout(() => {
      guestLockTimer = null;
      guestActionLock = false;
    }, 700);
  }

  function clearFxLayer() {
    const layer = document.getElementById("uno-fx-layer");
    if (layer) layer.innerHTML = "";
  }

  function flushPendingGuestActions() {
    if (!state.active || state.animBusy || state.winnerIdx !== -1 || net.role !== 0) return;
    if (pendingGuestActions.length === 0) return;
    const nextAction = pendingGuestActions.shift();
    if (nextAction) handleGuestActionOnHost(nextAction);
  }

  function finishHostAnim(aiDelayMs = 0) {
    state.animBusy = false;
    if (pendingGuestActions.length > 0 && state.active && state.winnerIdx === -1 && net.role === 0) {
      later(() => flushPendingGuestActions(), 0);
      return;
    }
    if (aiDelayMs > 0) maybeRunAI(aiDelayMs);
  }

  function clearAllTimers() {
    if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
    animTimers.forEach((id) => clearTimeout(id));
    animTimers = [];
    unlockGuestAction();
    pendingGuestActions = [];
    clearFxLayer();
    state.animBusy = false;
  }

  function later(fn, ms) {
    const id = setTimeout(() => {
      animTimers = animTimers.filter((x) => x !== id);
      if (state.active) fn();
    }, ms);
    animTimers.push(id);
    return id;
  }

  function pName(p) {
    if (!p) return "";
    return getLangMode() === "vi" ? p.nameVi : p.nameZh;
  }

  function getViewerIdx() {
    return net.mode === "online" && net.role >= 0 ? net.role : state.currentIdx;
  }

  // ============== High-Craft Tabletop Animation Primitives ==============
  function triggerShockAndParticles(hexColor = "#ffca28", count = 14) {
    if (prefersReducedMotion()) return;
    const shock = document.getElementById("uno-discard-shock");
    if (shock) {
      shock.style.borderColor = hexColor;
      shock.classList.remove("pulse");
      void shock.offsetWidth;
      shock.classList.add("pulse");
    }
    const disc = document.getElementById("uno-discard-pile");
    const layer = document.getElementById("uno-fx-layer");
    if (!disc || !layer) return;
    const rect = disc.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    for (let i = 0; i < count; i++) {
      const dot = document.createElement("div");
      dot.className = "uno-fx-spark";
      dot.style.left = `${cx - 4}px`;
      dot.style.top = `${cy - 4}px`;
      dot.style.background = i % 2 === 0 ? hexColor : "#fff8e1";
      dot.style.boxShadow = `0 0 8px ${hexColor}`;
      layer.appendChild(dot);

      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const dist = 42 + Math.random() * 52;
      const tx = Math.cos(ang) * dist;
      const ty = Math.sin(ang) * dist;
      dot.animate(
        [
          { transform: "translate(0, 0) scale(1.2)", opacity: 1 },
          { transform: `translate(${tx}px, ${ty}px) scale(0.15)`, opacity: 0 },
        ],
        { duration: 480 + Math.random() * 200, easing: "cubic-bezier(0.16, 0.9, 0.3, 1)", fill: "forwards" }
      );
      later(() => dot.remove(), 750);
    }
  }

  function triggerColorWave(hexColor) {
    const wave = document.getElementById("uno-color-wave");
    if (!wave) return;
    wave.style.background = `radial-gradient(circle, ${hexColor} 0%, ${hexColor}aa 55%, transparent 72%)`;
    wave.classList.remove("ripple");
    void wave.offsetWidth;
    wave.classList.add("ripple");
  }

  function triggerTableShake() {
    const felt = document.getElementById("uno-table-felt");
    if (!felt) return;
    felt.classList.remove("table-shake");
    void felt.offsetWidth;
    felt.classList.add("table-shake");
  }

  function triggerDirectionBoost() {
    const ring = document.getElementById("uno-dir-ring");
    if (!ring) return;
    ring.classList.remove("spin-boost");
    void ring.offsetWidth;
    ring.classList.add("spin-boost");
    later(() => ring.classList.remove("spin-boost"), 680);
  }

  function shakeSeat(playerIdx) {
    const chip = document.querySelector(`.uno-seat-chip[data-seat="${playerIdx}"]`);
    if (!chip) return;
    chip.classList.remove("hit-shake");
    void chip.offsetWidth;
    chip.classList.add("hit-shake");
    later(() => chip.classList.remove("hit-shake"), 500);
  }

  function bounceDeck() {
    const deck = document.getElementById("uno-draw-pile");
    if (!deck) return;
    deck.classList.remove("deck-bounce");
    void deck.offsetWidth;
    deck.classList.add("deck-bounce");
  }

  function getSeatCenterRect(playerIdx) {
    const chip = document.querySelector(`.uno-seat-chip[data-seat="${playerIdx}"]`);
    if (chip) return chip.getBoundingClientRect();
    const hand = document.getElementById("uno-hand-panel");
    return hand ? hand.getBoundingClientRect() : null;
  }

  function spawnFlyingCard({ card, fromRect, toRect, duration = 340, faceDown = false, midFlip = false, delay = 0, onLand = null }) {
    const layer = document.getElementById("uno-fx-layer");
    if (prefersReducedMotion() || !layer || !fromRect || !toRect) {
      if (onLand) later(onLand, prefersReducedMotion() ? 10 : delay + 20);
      return;
    }

    const startCard = () => {
      const el = document.createElement("div");
      if (faceDown) {
        el.className = "uno-card-ui uno-card-back uno-fly-card";
        el.innerHTML = `<div class="uno-back-oval">UNO</div>`;
      } else {
        el.className = `uno-card-ui uno-c-${card.color} uno-fly-card`;
        el.innerHTML = unoRenderCardInner(card);
      }

      const w = 72;
      const h = 104;
      const sx = fromRect.left + fromRect.width / 2 - w / 2;
      const sy = fromRect.top + fromRect.height / 2 - h / 2;
      const ex = toRect.left + toRect.width / 2 - w / 2;
      const ey = toRect.top + toRect.height / 2 - h / 2;
      const dx = ex - sx;
      const dy = ey - sy;
      // Graceful curved arc offset
      const arcY = Math.min(dy * 0.4, 0) - 42;
      const tilt = dx >= 0 ? 12 : -12;

      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      layer.appendChild(el);

      const startScale = Math.min(1, Math.max(0.45, fromRect.width / w));
      const endScale = Math.min(1.06, Math.max(0.45, toRect.width / w));

      const keyframes = midFlip
        ? [
            { transform: `translate(0px, 0px) scale(${startScale}) rotateY(180deg) rotate(${-tilt}deg)`, opacity: 0.92 },
            { transform: `translate(${dx * 0.5}px, ${dy * 0.5 + arcY}px) scale(1.16) rotateY(45deg) rotate(${tilt * 0.4}deg)`, opacity: 1, offset: 0.52 },
            { transform: `translate(${dx}px, ${dy}px) scale(${endScale}) rotateY(0deg) rotate(${(Math.random() - 0.5) * 8}deg)`, opacity: 1 },
          ]
        : [
            { transform: `translate(0px, 0px) scale(${startScale}) rotate(${-tilt * 0.5}deg)`, opacity: 0.96 },
            { transform: `translate(${dx * 0.52}px, ${dy * 0.52 + arcY}px) scale(1.14) rotate(${tilt * 0.5}deg)`, opacity: 1, offset: 0.5 },
            { transform: `translate(${dx}px, ${dy}px) scale(${endScale}) rotate(0deg)`, opacity: 1 },
          ];

      const anim = el.animate(keyframes, {
        duration,
        easing: "cubic-bezier(0.22, 0.92, 0.28, 1.04)",
        fill: "forwards",
      });

      anim.onfinish = () => {
        el.remove();
        if (onLand) onLand();
      };
    };

    if (delay > 0) later(startCard, delay);
    else startCard();
  }

  function flyDrawPenalty(targetIdx, count, onAllLanded = null) {
    const deckEl = document.getElementById("uno-draw-pile");
    const viewerIdx = getViewerIdx();
    const isMe = targetIdx === viewerIdx && !(net.mode === "local" && state.handHidden);
    const targetRect = isMe
      ? document.getElementById("uno-hand-scroll")?.getBoundingClientRect()
      : getSeatCenterRect(targetIdx);
    const deckRect = deckEl ? deckEl.getBoundingClientRect() : null;

    if (!deckRect || !targetRect) {
      if (onAllLanded) onAllLanded();
      return;
    }

    for (let i = 0; i < count; i++) {
      const delay = i * 95;
      later(() => {
        bounceDeck();
        if (sound.playFlip) sound.playFlip();
        else sound.playCard();
      }, delay);
      spawnFlyingCard({
        faceDown: true,
        fromRect: deckRect,
        toRect: targetRect,
        duration: 310,
        delay,
        onLand: i === count - 1 ? () => {
          if (count >= 2) shakeSeat(targetIdx);
          if (onAllLanded) onAllLanded();
        } : null,
      });
    }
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
          state.deck = unoBuildDeck();
        }
      }
      if (state.deck.length > 0) out.push(state.deck.pop());
    }
    return out;
  }

  function isPlayable(card) {
    return isUnoCardPlayable(card, state.topCard, state.currentColor);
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
      prevTopCard: state.prevTopCard,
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
    triggerShockAndParticles("#ffca28", 24);
    if (!state.resultRecorded && winner) {
      state.resultRecorded = true;
      const winnerIdx = state.players.findIndex((p) => p.id === winner.id);
      const isAiWinner = !!winner.isAI || winnerIdx >= 2;
      ui.recordResult?.({
        game: "uno",
        winner: isAiWinner ? 1 : winnerIdx,
        scores: state.players.slice(0, 2).map((p) => (Array.isArray(p.hand) ? p.hand.length : 0)),
        isAi: isAiWinner,
        meta: {
          playerCount: state.playerCount,
          winnerNameZh: winner.nameZh,
          winnerNameVi: winner.nameVi,
          summaryZh: `${state.playerCount}人局 · ${winner.nameZh} 率先出完手牌`,
          summaryVi: `${state.playerCount} người · ${winner.nameVi} hết bài trước`,
        },
      });
    }
    ui.openModal({
      ribbon: t("🏆 水豚 UNO 决出胜负", "🏆 Kết thúc UNO"),
      icon: "👑",
      title: t(`${winner.nameZh} 率先出完手牌夺冠！`, `${winner.nameVi} thắng ván UNO!`),
      desc: t("精彩的一局！点击下方立刻再来一局，或切回大厅玩其他小游戏～", "Ván đấu quá đỉnh! Chơi tiếp hoặc quay về sảnh nhé!"),
      buttons: [
        {
          text: t("再来一局", "Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            if (net.mode === "online" && net.role === 1) sendGuestAction("restart");
            else restartWithFirstTurn();
          },
        },
        { text: t("回大厅", "Về sảnh"), cls: "m-btn-gray", onClick: () => { ui.closeModal(); ui.backToLobby(); } },
      ],
    });
  }

  function openColorPicker(playerIdx, handIdx, sourceRect) {
    const customEl = document.getElementById("modal-custom");
    customEl.innerHTML = "";
    const grid = document.createElement("div");
    grid.className = "uno-color-picker-grid";
    UNO_COLORS.forEach((col) => {
      const meta = UNO_COLOR_META[col];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "uno-color-pick-btn";
      btn.style.background = meta.hex;
      btn.textContent = t(meta.zh, meta.vi);
      btn.onclick = () => {
        ui.closeModal();
        playCardAt(playerIdx, handIdx, col, sourceRect);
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

  function playCardAt(playerIdx, handIdx, chosenWildColor = null, sourceRect = null) {
    if (!state.active || state.winnerIdx !== -1 || state.animBusy) return;
    if (playerIdx !== state.currentIdx) return;
    const p = state.players[playerIdx];
    if (!p) return;
    const card = p.hand[handIdx];
    if (!card || !isPlayable(card)) return;

    if (card.color === "wild" && !chosenWildColor) {
      openColorPicker(playerIdx, handIdx, sourceRect);
      return;
    }

    if (net.mode === "online" && net.role === 1) {
      if (guestActionLock) return;
      lockGuestAction();
      // Launch immediate tactile flight preview on Guest too while Host validates!
      const discRect = document.getElementById("uno-discard-pile")?.getBoundingClientRect();
      if (sourceRect && discRect) {
        sound.playCard();
        spawnFlyingCard({ card, fromRect: sourceRect, toRect: discRect, duration: 300 });
      }
      sendGuestAction("play", { cardId: card.id, wildColor: chosenWildColor });
      return;
    }

    // Determine starting rect for the flying card!
    const fromRect =
      sourceRect ||
      document.querySelector(`.uno-hand-card[data-card-id="${card.id}"]`)?.getBoundingClientRect() ||
      getSeatCenterRect(playerIdx);
    const discRect = document.getElementById("uno-discard-pile")?.getBoundingClientRect();
    const isFromOpponentSeat = !sourceRect && !document.querySelector(`.uno-hand-card[data-card-id="${card.id}"]`);

    // Remove from actor's hand right away so they visibly release the card
    p.hand.splice(handIdx, 1);
    const oldTop = state.topCard;
    state.animBusy = true;
    render(false);

    if (sound.playFlip) sound.playFlip();
    else sound.playCard();

    // Fly the played card onto the discard pile, THEN trigger impact + action effects!
    spawnFlyingCard({
      card,
      fromRect,
      toRect: discRect,
      duration: 330,
      midFlip: isFromOpponentSeat,
      onLand: () => {
        state.prevTopCard = oldTop;
        state.topCard = card;
        state.discard.push(card);
        state.currentColor = card.color === "wild" ? (chosenWildColor || "red") : card.color;
        state.drewThisTurn = false;
        state.justDrawnCardId = null;
        if (p.hand.length > 1) p.calledUno = false;

        const colMeta = UNO_COLOR_META[state.currentColor] || UNO_COLOR_META.red;
        sound.playCard();
        triggerShockAndParticles(colMeta.hex, card.color === "wild" ? 20 : 12);
        if (card.color === "wild" || (oldTop && oldTop.color !== state.currentColor)) {
          triggerColorWave(colMeta.hex);
        }

        const winIdx = evaluateUnoWinner(state.players);
        if (winIdx !== -1) {
          state.winnerIdx = winIdx;
          state.lastEffectText = tShort(`👑 ${p.nameZh} 获胜!`, `👑 ${p.nameVi} THẮNG!`);
          pendingGuestActions = [];
          state.animBusy = false;
          render(true);
          const winMsg = t(`🏆 ${p.nameZh} 赢得了水豚 UNO！`, `🏆 ${p.nameVi} thắng UNO!`);
          ui.showToast(winMsg);
          syncHostToGuest("UNO_WIN", { toast: winMsg, actorIdx: playerIdx, playedCard: card });
          later(() => openWinModal(p), 380);
          return;
        }

        const sym = unoCardMainSymbol(card);
        const wildZh = card.color === "wild" && colMeta ? ` → ${colMeta.zh}` : "";
        const wildVi = card.color === "wild" && colMeta ? ` → ${colMeta.vi}` : "";
        let extraZh = "";
        let extraVi = "";
        state.lastEffectText = "";

        const turnOutcome = computeNextUnoTurn({
          currentIdx: state.currentIdx,
          direction: state.direction,
          playerCount: state.playerCount,
          cardKind: card.kind,
        });
        const penaltyTargetIdx = turnOutcome.penaltyTargetIdx;
        const penaltyCount = turnOutcome.penaltyCount;

        if (card.kind === "skip") {
          state.lastEffectText = tShort("🚫 跳过!", "🚫 Bỏ lượt!");
          showTableBurst(tShort("🚫 跳过!", "🚫 Bỏ lượt!"), "#ff7043");
          shakeSeat(turnOutcome.skippedIdx);
          sound.playAlert();
          extraZh = "（跳过下家）";
          extraVi = " (Bỏ lượt)";
        } else if (card.kind === "reverse") {
          triggerDirectionBoost();
          if (turnOutcome.actedAsSkip) {
            state.lastEffectText = tShort("🔁 连打!", "🔁 Đánh tiếp!");
            showTableBurst(tShort("🔁 连打!", "🔁 Đánh tiếp!"), "#29b6f6");
            extraZh = "（2人反转=连打）";
            extraVi = " (Đảo = đánh tiếp)";
          } else {
            state.lastEffectText = tShort("🔁 反转方向!", "🔁 Đảo chiều!");
            showTableBurst(tShort("🔁 反转方向!", "🔁 Đảo chiều!"), "#29b6f6");
            extraZh = "（顺序反转）";
            extraVi = " (Đảo chiều)";
          }
        } else if (card.kind === "draw2") {
          const target = state.players[penaltyTargetIdx];
          target.hand.push(...drawCards(2));
          target.calledUno = false;
          state.lastEffectText = `+2 → ${pName(target)}`;
          showTableBurst(`💥 ${pName(target)} +2!`, "#ff5252");
          triggerTableShake();
          sound.playAlert();
          extraZh = `（${target.nameZh} 罚抽2张）`;
          extraVi = ` (${target.nameVi} +2)`;
        } else if (card.kind === "wild4") {
          const target = state.players[penaltyTargetIdx];
          target.hand.push(...drawCards(4));
          target.calledUno = false;
          state.lastEffectText = `+4 → ${pName(target)}`;
          showTableBurst(`🌈💥 ${pName(target)} +4!`, "#ffca28");
          triggerTableShake();
          sound.playAlert();
          extraZh = `（${target.nameZh} 罚抽4张）`;
          extraVi = ` (${target.nameVi} +4)`;
        }

        state.direction = turnOutcome.direction;
        state.currentIdx = turnOutcome.nextIdx;
        state.drewThisTurn = false;
        if (net.mode === "local" && state.privacyAuto && !state.players[state.currentIdx].isAI) {
          state.handHidden = true;
        }
        const toastMsg = t(
          `${p.nameZh} 出牌 ${sym}${wildZh}${extraZh}`,
          `${p.nameVi} đánh ${sym}${wildVi}${extraVi}`
        );

        ui.showToast(toastMsg);
        render(true);
        syncHostToGuest("UNO_PLAY", {
          toast: toastMsg,
          actorIdx: playerIdx,
          playedCard: card,
          penaltyTargetIdx,
          penaltyCount,
        });

        if (penaltyCount > 0 && penaltyTargetIdx >= 0) {
          flyDrawPenalty(penaltyTargetIdx, penaltyCount, () => {
            render(false);
            finishHostAnim(650);
          });
        } else {
          finishHostAnim(550);
        }
      },
    });
  }

  function drawCardAction() {
    if (!state.active || state.winnerIdx !== -1 || state.animBusy) return;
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
    if (net.mode === "online" && net.role === 1) {
      if (guestActionLock) return;
      lockGuestAction();
      sendGuestAction("draw");
      return;
    }

    state.animBusy = true;
    const actorIdx = state.currentIdx;
    const drawn = drawCards(1);
    const drawnCard = drawn[0];

    flyDrawPenalty(actorIdx, 1, () => {
      if (drawnCard) {
        cur.hand.push(drawnCard);
        state.justDrawnCardId = drawnCard.id;
      }
      cur.calledUno = false;

      if (drawnCard && isPlayable(drawnCard)) {
        state.drewThisTurn = true;
        const msg = t(`${cur.nameZh} 摸到可出的牌！可直接出牌或点「过牌」`, `${cur.nameVi} rút được lá đánh được!`);
        ui.showToast(msg);
        render(false);
        syncHostToGuest("UNO_DRAW", { toast: msg, actorIdx, drawCount: 1 });
        finishHostAnim(0);
      } else {
        const msg = t(`${cur.nameZh} 摸了 1 张牌`, `${cur.nameVi} rút 1 lá bài`);
        advanceTurn(1);
        ui.showToast(msg);
        render(false);
        syncHostToGuest("UNO_DRAW", { toast: msg, actorIdx, drawCount: 1 });
        finishHostAnim(550);
      }
    });
  }

  function passAfterDrawAction() {
    if (!state.active || state.winnerIdx !== -1 || !state.drewThisTurn || state.animBusy) return;
    if (net.mode === "online" && net.role >= 0 && net.role !== state.currentIdx) return;
    if (net.mode === "online" && net.role === 1) {
      if (guestActionLock) return;
      lockGuestAction();
      sendGuestAction("pass");
      return;
    }
    const cur = state.players[state.currentIdx];
    const msg = t(`${cur.nameZh} 选择过牌`, `${cur.nameVi} bỏ lượt`);
    state.justDrawnCardId = null;
    advanceTurn(1);
    ui.showToast(msg);
    render(false);
    syncHostToGuest("UNO_PASS", { toast: msg });
    maybeRunAI(500);
  }

  function callUnoAction() {
    if (!state.active || state.winnerIdx !== -1) return;
    if (net.mode === "online" && net.role === 1) { sendGuestAction("callUno"); return; }
    const viewerIdx = getViewerIdx();
    const p = state.players[viewerIdx];
    if (!p) return;
    if (p.hand.length <= 2) {
      p.calledUno = true;
      sound.playSweet();
      showTableBurst(`📣 ${pName(p)} UNO!`, "#ffeb3b");
      triggerShockAndParticles("#ffeb3b", 18);
      const msg = t(`📣 ${p.nameZh} 喊出了 UNO！`, `📣 ${p.nameVi} hô UNO!`);
      ui.showToast(msg);
      render(false);
      syncHostToGuest("UNO_CALL", { toast: msg });
    } else {
      ui.showToast(t("手牌剩 1~2 张时才能喊 UNO 哦！", "Chỉ hô UNO khi còn 1-2 lá!"));
    }
  }

  function catchPenaltyAction() {
    if (!state.active || state.winnerIdx !== -1 || state.animBusy) return;
    if (net.mode === "online" && net.role === 1) {
      if (guestActionLock) return;
      lockGuestAction();
      sendGuestAction("catchUno");
      return;
    }
    const viewerIdx = getViewerIdx();
    const offenderIdx = state.players.findIndex((p, idx) => idx !== viewerIdx && p.hand.length === 1 && !p.calledUno);
    if (offenderIdx === -1) {
      ui.showToast(t("目前没有忘喊 UNO 的对手可抓哦", "Không có đối thủ nào quên hô UNO!"));
      return;
    }
    const off = state.players[offenderIdx];
    state.animBusy = true;
    off.hand.push(...drawCards(2));
    off.calledUno = false;
    sound.playAlert();
    showTableBurst(tShort("🚨 抓包 +2!", "🚨 Phạt +2!"), "#ff5252");
    triggerTableShake();
    const msg = t(`🚨 抓包成功！${off.nameZh} 忘了喊 UNO，罚抽 2 张！`, `🚨 ${off.nameVi} quên hô UNO, phạt +2 lá!`);
    ui.showToast(msg);
    syncHostToGuest("UNO_CATCH", { toast: msg, penaltyTargetIdx: offenderIdx, penaltyCount: 2 });
    flyDrawPenalty(offenderIdx, 2, () => {
      render(false);
      finishHostAnim(0);
    });
  }

  function togglePrivacy() {
    if (net.mode === "online") {
      ui.showToast(t("联机模式已自动隔离手牌，无需手动遮罩～", "Online đã tự ẩn bài đối phương!"));
      return;
    }
    state.privacyAuto = !state.privacyAuto;
    state.handHidden = state.privacyAuto;
    render(false);
  }

  function chooseSmartAiColor(hand) {
    const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
    hand.forEach((c) => { if (counts[c.color] !== undefined) counts[c.color] += 1; });
    return UNO_COLORS.reduce((best, col) => (counts[col] > counts[best] ? col : best), "red");
  }

  function maybeRunAI(delayMs = 880) {
    if (!state.active || state.winnerIdx !== -1 || state.animBusy) return;
    if (net.mode === "online" && net.role === 1) return;
    const cur = state.players[state.currentIdx];
    if (!cur || !cur.isAI) return;
    if (aiTimer) clearTimeout(aiTimer);
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (!state.active || state.winnerIdx !== -1 || state.animBusy) return;
      const p = state.players[state.currentIdx];
      if (!p || !p.isAI) return;
      let idx = p.hand.findIndex((c) => c.color !== "wild" && isPlayable(c));
      if (idx === -1) idx = p.hand.findIndex((c) => isPlayable(c));
      if (idx !== -1) {
        if (p.hand.length === 2 && Math.random() < 0.8) {
          p.calledUno = true;
          showTableBurst(`📣 ${pName(p)} UNO!`, "#ffeb3b");
        }
        const card = p.hand[idx];
        const wildCol = card.color === "wild" ? chooseSmartAiColor(p.hand) : null;
        playCardAt(state.currentIdx, idx, wildCol);
      } else {
        state.animBusy = true;
        const actorIdx = state.currentIdx;
        const drawn = drawCards(1);
        flyDrawPenalty(actorIdx, 1, () => {
          p.hand.push(...drawn);
          p.calledUno = false;
          if (drawn[0] && isPlayable(drawn[0])) {
            state.animBusy = false;
            const wildCol = drawn[0].color === "wild" ? chooseSmartAiColor(p.hand) : null;
            render(false);
            later(() => playCardAt(actorIdx, p.hand.length - 1, wildCol), 340);
          } else {
            const msg = t(`${p.nameZh} 摸了 1 张牌`, `${p.nameVi} rút 1 lá bài`);
            advanceTurn(1);
            ui.showToast(msg);
            render(false);
            syncHostToGuest("UNO_AI_DRAW", { toast: msg, actorIdx, drawCount: 1 });
            finishHostAnim(720);
          }
        });
      }
    }, delayMs);
  }

  function render(animateDiscard = false) {
    if (!state.active) return;

    const seatsEl = document.getElementById("uno-seats-row");
    seatsEl.innerHTML = "";
    state.players.forEach((p, idx) => {
      const chip = document.createElement("div");
      chip.className = `uno-seat-chip${idx === state.currentIdx ? " active" : ""}`;
      chip.dataset.seat = String(idx);
      const avatarSrc = getSkinSrc(p.id % 2);
      const unoTag =
        p.hand.length === 1
          ? p.calledUno
            ? `<span class="uno-tag-safe">UNO!</span>`
            : `<span class="uno-tag-warn">${tShort("⚠️1张", "⚠️1 lá")}</span>`
          : "";
      chip.innerHTML = `
        <img class="uno-seat-avatar" src="${avatarSrc}" alt="${pName(p)}" />
        <div class="uno-seat-meta">
          <div class="uno-seat-name">${pName(p)}</div>
          <div class="uno-seat-count">🃏 ${p.hand.length} ${unoTag}</div>
        </div>
      `;
      seatsEl.appendChild(chip);
    });

    const cur = state.players[state.currentIdx] || state.players[0];
    const colMeta = UNO_COLOR_META[state.currentColor] || UNO_COLOR_META.red;
    const dirIcon = state.direction === 1 ? tShort("↻ 顺时针", "↻ Thuận chiều") : tShort("↺ 逆时针", "↺ Ngược chiều");

    const dirRing = document.getElementById("uno-dir-ring");
    if (dirRing) {
      dirRing.classList.toggle("ccw", state.direction === -1);
      dirRing.style.borderColor = `${colMeta.hex}66`;
    }

    const felt = document.getElementById("uno-table-felt");
    if (felt) {
      felt.style.boxShadow = `inset 0 0 34px rgba(0, 0, 0, 0.42), inset 0 0 24px ${colMeta.hex}33, 0 6px 0 #4a2511, 0 12px 24px rgba(0,0,0,0.45)`;
    }

    document.getElementById("uno-status-line").innerHTML = `
      <span class="uno-dir-badge">${dirIcon}</span>
      <span>${tShort("回合", "Lượt")}: <b>${cur ? pName(cur) : ""}</b></span>
      <span class="uno-active-color-pill" style="border-color:${colMeta.hex};">
        <span class="uno-color-dot" style="background:${colMeta.hex}"></span>
        <b>${getLangMode() === "vi" ? colMeta.vi : colMeta.zh}</b>
      </span>
    `;
    document.getElementById("uno-deck-count").textContent = `${state.deck.length}`;

    // Under-card for authentic physical discard pile feel
    const underEl = document.getElementById("uno-discard-under");
    if (underEl) {
      if (state.prevTopCard) {
        underEl.className = `uno-card-ui uno-discard-under uno-c-${state.prevTopCard.color}`;
        underEl.innerHTML = unoRenderCardInner(state.prevTopCard);
      } else {
        underEl.className = "uno-card-ui uno-discard-under hidden";
      }
    }

    const discEl = document.getElementById("uno-discard-pile");
    if (state.topCard && discEl) {
      discEl.className = `uno-card-ui uno-c-${state.topCard.color}${animateDiscard ? " pop-in" : ""}`;
      discEl.innerHTML = unoRenderCardInner(state.topCard);
      discEl.style.boxShadow = `0 5px 0 #4a2511, 0 0 0 3px ${colMeta.hex}, 0 0 18px ${colMeta.hex}99`;
    }

    const viewerIdx = getViewerIdx();
    const viewer = state.players[viewerIdx] || cur;
    const isMyTurn = viewerIdx === state.currentIdx && state.winnerIdx === -1 && viewer && !viewer.isAI;

    // Highlight draw deck gently when player has NO playable card!
    const drawEl = document.getElementById("uno-draw-pile");
    if (drawEl && viewer) {
      const hasAnyPlayable = viewer.hand.some((c) => isPlayable(c));
      drawEl.classList.toggle("draw-hint", isMyTurn && !state.drewThisTurn && !hasAnyPlayable);
    }

    const passBtn = document.getElementById("btn-uno-pass");
    if (passBtn) passBtn.style.display = isMyTurn && state.drewThisTurn ? "inline-flex" : "none";

    const hideToggle = document.getElementById("btn-uno-hide-toggle");
    if (hideToggle) {
      hideToggle.textContent = state.privacyAuto ? tShort("👁️ 遮罩:开", "👁️ Ẩn: Bật") : tShort("🙈 防偷看", "🙈 Ẩn bài");
      hideToggle.setAttribute("aria-pressed", String(state.privacyAuto));
    }

    document.getElementById("uno-hand-title").textContent = viewer
      ? `🃏 ${tShort(`${viewer.nameZh} 的手牌`, `Bài của ${viewer.nameVi}`)} (${viewer.hand.length})`
      : "";

    const handScroll = document.getElementById("uno-hand-scroll");
    handScroll.innerHTML = "";
    if (net.mode === "local" && state.handHidden) {
      const mask = document.createElement("div");
      mask.className = "uno-privacy-mask";
      mask.setAttribute("role", "button");
      mask.setAttribute("tabindex", "0");
      mask.textContent = t(`🙈 轮到 ${viewer.nameZh} • 点击翻开手牌`, `🙈 Lượt ${viewer.nameVi} • Chạm để xem bài`);
      mask.onclick = () => { state.handHidden = false; state.dealAnimPending = true; render(false); };
      handScroll.appendChild(mask);
      return;
    }

    if (!viewer) return;
    const indexedHand = viewer.hand.map((c, origIdx) => ({ c, origIdx }));
    const colOrder = { red: 0, yellow: 1, green: 2, blue: 3, wild: 4 };
    indexedHand.sort((a, b) => (colOrder[a.c.color] - colOrder[b.c.color]) || String(a.c.value).localeCompare(String(b.c.value)));

    const totalCards = indexedHand.length;
    const animateDeal = state.dealAnimPending;
    state.dealAnimPending = false;

    indexedHand.forEach(({ c, origIdx }, visualIdx) => {
      const canPlay = isMyTurn && isPlayable(c);
      const isJustDrawn = state.justDrawnCardId && c.id === state.justDrawnCardId;
      const cEl = document.createElement("button");
      cEl.type = "button";
      cEl.dataset.cardId = String(c.id);
      const cMeta = UNO_COLOR_META[c.color];
      const cColorLbl = cMeta ? tShort(cMeta.zh, cMeta.vi) : tShort("万能", "Đổi màu");
      cEl.setAttribute("aria-label", `${cColorLbl} ${unoCardMainSymbol(c)} ${unoCardSubLabel(c)}`.trim());
      cEl.className =
        `uno-card-ui uno-hand-card uno-c-${c.color} ${canPlay ? "playable" : "unplayable"}` +
        `${animateDeal ? " deal-in" : ""}` +
        `${isJustDrawn ? " just-drawn" : ""}`;
      const mid = (totalCards - 1) / 2;
      const deg = totalCards > 3 ? Math.max(-9, Math.min(9, (visualIdx - mid) * 1.8)) : 0;
      cEl.style.setProperty("--fan-rot", `${deg.toFixed(1)}deg`);
      if (animateDeal) cEl.style.setProperty("--deal-delay", `${visualIdx * 55}ms`);
      cEl.innerHTML = unoRenderCardInner(c);
      cEl.onclick = () => {
        if (state.animBusy) return;
        if (!isMyTurn) {
          cEl.classList.remove("nope-shake");
          void cEl.offsetWidth;
          cEl.classList.add("nope-shake");
          ui.showToast(t("还没轮到你出牌哦", "Chưa tới lượt bạn đánh!"));
          return;
        }
        if (!isPlayable(c)) {
          cEl.classList.remove("nope-shake");
          void cEl.offsetWidth;
          cEl.classList.add("nope-shake");
          ui.showToast(t("颜色/数字/符号不匹配哦", "Lá bài không hợp lệ!"));
          sound.playAlert();
          return;
        }
        const rect = cEl.getBoundingClientRect();
        playCardAt(viewerIdx, origIdx, null, rect);
      };
      handScroll.appendChild(cEl);
    });
    if (state.justDrawnCardId) {
      later(() => { state.justDrawnCardId = null; }, 520);
    }
  }

  function setFirstTurn(pid) {
    state.currentIdx = pid === 1 && state.players.length >= 2 ? 1 : 0;
    render(false);
  }

  function restartWithFirstTurn() {
    const pick = ui.pickFirstTurn ? ui.pickFirstTurn() : { mode: "lulu", winner: 0, duel: null };
    initGame(state.playerCount, pick.winner);
    if (ui.announceFirstTurn) ui.announceFirstTurn(pick, { onApplyWinner: setFirstTurn });
  }

  function initGame(playerCount = state.playerCount, firstPlayer = 0) {
    clearAllTimers();
    const n = Math.max(2, Math.min(4, Number(playerCount) || 2));
    state.active = true;
    state.playerCount = n;
    state.direction = 1;
    state.currentIdx = firstPlayer === 1 && n >= 2 ? 1 : 0;
    state.winnerIdx = -1;
    state.drewThisTurn = false;
    state.handHidden = false;
    state.lastEffectText = "";
    state.prevTopCard = null;
    state.justDrawnCardId = null;
    state.dealAnimPending = true;
    state.resultRecorded = false;
    state.players = unoCreatePlayers(n);

    const deck = unoBuildDeck();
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
    if (sound.playFlip) sound.playFlip();
    render(true);
    const colMeta = UNO_COLOR_META[state.currentColor] || UNO_COLOR_META.red;
    triggerColorWave(colMeta.hex);
    showTableBurst(tShort("🃏 发牌开局!", "🃏 Chia bài!"), "#ffca28");

    const startMsg = t(`🃏 水豚 UNO 开局（${n}人）！`, `🃏 Bắt đầu UNO (${n} người)!`);
    ui.showToast(startMsg);
    syncHostToGuest("UNO_INIT", { toast: startMsg });
    maybeRunAI(1100);
  }

  function handleGuestActionOnHost(data) {
    if (net.role !== 0 || !state.active) return;
    if (state.animBusy) {
      const last = pendingGuestActions[pendingGuestActions.length - 1];
      const isDuplicatePlay =
        data.action === "play" &&
        last &&
        last.action === "play" &&
        last.detail?.cardId === data.detail?.cardId;
      if (!isDuplicatePlay && pendingGuestActions.length < 2) {
        pendingGuestActions.push(data);
      }
      return;
    }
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
      state.animBusy = true;
      const drawn = drawCards(1);
      flyDrawPenalty(actorIdx, 1, () => {
        p.hand.push(...drawn);
        p.calledUno = false;
        if (drawn[0] && isPlayable(drawn[0])) {
          state.drewThisTurn = true;
          const msg = t(`${p.nameZh} 摸到可出的牌！`, `${p.nameVi} rút được lá đánh được!`);
          ui.showToast(msg);
          render(false);
          syncHostToGuest("UNO_DRAW", { toast: msg, actorIdx, drawCount: 1 });
          finishHostAnim(0);
        } else {
          const msg = t(`${p.nameZh} 摸了 1 张牌`, `${p.nameVi} rút 1 lá bài`);
          advanceTurn(1);
          ui.showToast(msg);
          render(false);
          syncHostToGuest("UNO_DRAW", { toast: msg, actorIdx, drawCount: 1 });
          finishHostAnim(650);
        }
      });
    } else if (action === "pass") {
      if (state.currentIdx !== actorIdx || !state.drewThisTurn) return;
      const p = state.players[actorIdx];
      const msg = t(`${p.nameZh} 选择过牌`, `${p.nameVi} bỏ lượt`);
      advanceTurn(1);
      ui.showToast(msg);
      render(false);
      syncHostToGuest("UNO_PASS", { toast: msg });
      maybeRunAI(600);
    } else if (action === "callUno") {
      const p = state.players[actorIdx];
      if (p && p.hand.length <= 2) {
        p.calledUno = true;
        sound.playSweet();
        showTableBurst(`📣 ${pName(p)} UNO!`, "#ffeb3b");
        const msg = t(`📣 ${p.nameZh} 喊出了 UNO！`, `📣 ${p.nameVi} hô UNO!`);
        ui.showToast(msg);
        render(false);
        syncHostToGuest("UNO_CALL", { toast: msg });
      }
    } else if (action === "catchUno") {
      const offenderIdx = state.players.findIndex((p, idx) => idx !== actorIdx && p.hand.length === 1 && !p.calledUno);
      if (offenderIdx !== -1) {
        const off = state.players[offenderIdx];
        state.animBusy = true;
        off.hand.push(...drawCards(2));
        off.calledUno = false;
        sound.playAlert();
        triggerTableShake();
        const msg = t(`🚨 ${state.players[actorIdx].nameZh} 抓包成功！${off.nameZh} 罚抽 2 张！`, `🚨 ${off.nameVi} phạt +2 lá!`);
        ui.showToast(msg);
        syncHostToGuest("UNO_CATCH", { toast: msg, penaltyTargetIdx: offenderIdx, penaltyCount: 2 });
        flyDrawPenalty(offenderIdx, 2, () => {
          render(false);
          finishHostAnim(0);
        });
      }
    } else if (action === "restart") {
      restartWithFirstTurn();
    }
  }

  function applyGuestState(u, eventType, extra) {
    unlockGuestAction();
    const prevColor = state.currentColor;
    state.active = !!u.active;
    state.playerCount = u.playerCount || 2;
    state.direction = u.direction || 1;
    state.currentIdx = u.currentIdx || 0;
    state.currentColor = u.currentColor || "red";
    state.topCard = u.topCard || null;
    state.prevTopCard = u.prevTopCard || null;
    state.winnerIdx = typeof u.winnerIdx === "number" ? u.winnerIdx : -1;
    state.drewThisTurn = !!u.drewThisTurn;
    state.deck = new Array(u.deckCount || 0).fill(null);
    if (eventType === "UNO_INIT") {
      state.dealAnimPending = true;
      state.resultRecorded = false;
    }

    if (Array.isArray(u.players)) {
      state.players = u.players.map((rp, idx) => ({
        id: rp.id, nameZh: rp.nameZh, nameVi: rp.nameVi, isAI: !!rp.isAI,
        calledUno: !!rp.calledUno,
        hand: idx === net.role && Array.isArray(rp.hand)
          ? rp.hand
          : new Array(rp.handCount || 0).fill({ id: -1, color: "wild", kind: "wild", value: "wild" }),
      }));
    }

    const colMeta = UNO_COLOR_META[state.currentColor] || UNO_COLOR_META.red;
    if (prevColor !== state.currentColor || eventType === "UNO_INIT") triggerColorWave(colMeta.hex);
    if (u.lastEffectText) showTableBurst(u.lastEffectText, "#ffca28");
    if (eventType === "UNO_PLAY" || eventType === "UNO_WIN") {
      triggerShockAndParticles(colMeta.hex, 12);
      if (extra?.penaltyCount >= 2) triggerTableShake();
    }
    render(eventType === "UNO_PLAY" || eventType === "UNO_INIT" || eventType === "UNO_WIN");
    if (extra && extra.toast) ui.showToast(extra.toast);
    if (extra?.penaltyTargetIdx >= 0 && extra?.penaltyCount > 0) {
      flyDrawPenalty(extra.penaltyTargetIdx, extra.penaltyCount);
    }
    if (state.winnerIdx !== -1 && state.players[state.winnerIdx]) {
      later(() => openWinModal(state.players[state.winnerIdx]), 360);
    }
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "uno") return;
    if (data.eventType === "UNO_GUEST_ACTION") {
      handleGuestActionOnHost(data);
      return;
    }
    if (net.role === 0 || !data.uno) return;

    const u = data.uno;
    const extra = data.extra || {};
    // Replay opponent flight animation smoothly on Guest before slamming discard!
    if (data.eventType === "UNO_PLAY" && extra.playedCard && extra.actorIdx !== net.role) {
      const fromRect = getSeatCenterRect(extra.actorIdx);
      const discRect = document.getElementById("uno-discard-pile")?.getBoundingClientRect();
      if (fromRect && discRect) {
        if (sound.playFlip) sound.playFlip();
        else sound.playCard();
        spawnFlyingCard({
          card: extra.playedCard,
          fromRect,
          toRect: discRect,
          duration: 310,
          midFlip: true,
          onLand: () => {
            sound.playCard();
            applyGuestState(u, data.eventType, extra);
          },
        });
        return;
      }
    }
    if ((data.eventType === "UNO_DRAW" || data.eventType === "UNO_AI_DRAW") && extra.actorIdx >= 0) {
      flyDrawPenalty(extra.actorIdx, extra.drawCount || 1, () => applyGuestState(u, data.eventType, extra));
      return;
    }
    sound.playCard();
    applyGuestState(u, data.eventType, extra);
  }

  return {
    state,
    setFirstTurn,
    enter(playerCount, firstPlayer = 0) { initGame(playerCount, firstPlayer); },
    enterAsGuest() { state.active = true; sound.playBgm("uno"); },
    exit() { clearAllTimers(); state.active = false; },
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
