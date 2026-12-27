// Capybara Lightning Reaction Duel (⚡ 闪电水豚反应对决 • Đấu Phản Xạ)
// Same-screen 2P split arena (Portrait top/bottom, Landscape left/right), Keyboard, AI Rival & Online WSS Sync
import { t, tShort } from "../i18n.js?v=18";
import { sound } from "../audio.js?v=18";
import { net } from "../network.js?v=18";
import { getSkinSrc } from "../skins.js?v=18";

const RX_WAIT_MIN_MS = 1500;
const RX_WAIT_MAX_MS = 4200;
const RX_TRAP_HOLD_MS = 1200;
const RX_TRAP_PROB = 0.25;
const RX_ROUND_PAUSE_MS = 1650;
const RX_ONLINE_GRACE_MS = 220;

function rxPlaySfx(kind) {
  if (kind === "click") {
    if (typeof sound.playClick === "function") sound.playClick();
    else sound.playHop();
  } else if (kind === "countdown") {
    if (typeof sound.playCountdown === "function") sound.playCountdown(false);
    else sound.playTone(640, "sine", 0.08, 0, 0.09);
  } else if (kind === "go") {
    if (typeof sound.playCountdown === "function") sound.playCountdown(true);
    else sound.playClick();
  } else if (kind === "score") {
    if (typeof sound.playScore === "function") sound.playScore();
    else sound.playCoin();
  } else if (kind === "lose") {
    if (typeof sound.playLose === "function") sound.playLose();
    else sound.playAlert();
  } else if (kind === "boom") {
    sound.playBoom();
  } else if (kind === "sweet") {
    sound.playSweet();
  } else if (kind === "win") {
    sound.playWin();
  }
}

function rxSpeedGrade(ms) {
  if (ms < 190) return tShort("⚡ 神速", "⚡ Siêu tốc");
  if (ms < 280) return tShort("🔥 闪电", "🔥 Tia chớp");
  if (ms < 400) return tShort("🍊 敏捷", "🍊 Nhanh nhẹn");
  return tShort("🐾 稳健", "🐾 Ổn định");
}

function rxOpenRulesModal(ui) {
  const rows = [
    {
      ico: "👀",
      zh: "双方屏息等待中间水晶球出现信号，千万不要提前抢跑！",
      vi: "Chờ tín hiệu xuất hiện ở giữa, tuyệt đối không nhấn sớm!",
    },
    {
      ico: "🍊",
      zh: "75% 概率出现「金橘水豚 🍊」：谁反应最快（显示毫秒 ms）就赢下本回合！",
      vi: "75% ra Quýt Vàng 🍊: ai bấm nhanh hơn (tính bằng ms) sẽ thắng vòng!",
    },
    {
      ico: "💣",
      zh: "25% 概率出现「辛辣炸弹 💣」陷阱：千万别点！误点直接送对手 1 分；双方稳住 1.2 秒后将刷新真信号！",
      vi: "25% ra Bom Cay 💣 bẫy: ĐỪNG NHẤN! Bấm nhầm tặng đối thủ 1 điểm; giữ yên 1.2 giây sẽ đổi sang tín hiệu thật!",
    },
    {
      ico: "⌨️",
      zh: "操作方式：支持触屏/鼠标直接点击各自区域，或键盘 Lulu（A / 空格）vs Lumei（L / 回车）。",
      vi: "Điều khiển: chạm/click vùng của bạn hoặc phím Lulu (A / Space) vs Lumei (L / Enter).",
    },
  ];
  const customEl = document.getElementById("modal-custom");
  if (customEl) {
    customEl.innerHTML = `<div class="rules-list">${rows
      .map(
        (r) => `
      <div class="rule-item">
        <div class="rule-badge">${r.ico}</div>
        <div class="rule-body">
          <div class="rule-zh">${r.zh}</div>
          <div class="rule-vi">${r.vi}</div>
        </div>
      </div>`
      )
      .join("")}</div>`;
  }
  ui.openModal({
    ribbon: t("⚡ 闪电反应对决规则", "⚡ Luật Đấu Phản Xạ"),
    icon: "",
    title: t("毫秒级水豚反应 PK！", "Thi phản xạ Capybara từng mili-giây!"),
    desc: "",
    customHtmlReady: true,
    buttons: [{ text: t("明白啦！", "Đã hiểu!"), cls: "m-btn-green", onClick: ui.closeModal }],
  });
}

export function createReactionEngine(ui) {
  const state = {
    active: false,
    targetWins: 3, // 3 = BO5, 4 = BO7
    vsAi: false,
    scores: [0, 0],
    roundNum: 1,
    signalSeq: 0,
    phase: "waiting", // waiting | signal_good | signal_trap | round_result | match_over
    signalAt: 0,
    bestMs: Infinity,
    playerBestMs: [Infinity, Infinity],
    lastMsText: ["", ""],
    lastMsFoul: [false, false],
    lastRoundWinner: -1,
    lastRoundReason: "",
    bannerText: "",
    tappedThisSignal: [false, false],
    pendingOnlineHits: {}, // { 0: ms, 1: ms }
    trapDodgedOnce: false,

    // FX Canvas state
    canvas: null,
    ctx: null,
    particles: [],
    rings: [],
    rafId: null,

    // Timers & listeners
    timers: [],
    boundKeyDown: null,
    boundResize: null,
    boundOrientation: null,
  };

  function addTimer(fn, ms) {
    const id = setTimeout(() => {
      state.timers = state.timers.filter((x) => x !== id);
      if (state.active) fn();
    }, ms);
    state.timers.push(id);
    return id;
  }

  function clearAllTimers() {
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
  }

  function clearLoops() {
    clearAllTimers();
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
  }

  function playerName(pid) {
    if (pid === 0) return tShort("噜噜", "Lulu");
    return state.vsAi ? tShort("水豚 AI", "Capy AI") : tShort("噜妹", "Lumei");
  }

  function canLocalControl(pid) {
    if (!state.active || state.phase === "match_over" || state.phase === "round_result") return false;
    if (net.mode === "online") {
      return net.role === pid;
    }
    if (state.vsAi && pid === 1) return false;
    return true;
  }

  function spawnFxBurst(pid, color, isBomb = false) {
    if (!state.canvas) return;
    const w = state.canvas.clientWidth || 360;
    const h = state.canvas.clientHeight || 360;
    const isLand = w > h;
    let cx = w * 0.5;
    let cy = h * 0.5;
    if (pid === 0) {
      cx = isLand ? w * 0.25 : w * 0.5;
      cy = isLand ? h * 0.5 : h * 0.75;
    } else if (pid === 1) {
      cx = isLand ? w * 0.75 : w * 0.5;
      cy = isLand ? h * 0.5 : h * 0.25;
    }
    const now = performance.now();
    state.rings.push({ x: cx, y: cy, r0: 14, r1: Math.min(w, h) * 0.42, col: color, born: now, dur: 520 });
    const count = isBomb ? 26 : 22;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.35;
      const spd = (isBomb ? 2.6 : 2.1) + Math.random() * 3.6;
      state.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 3 + Math.random() * 4.5,
        col: i % 3 === 0 ? "#fffdf8" : color,
        born: now,
        life: 520 + Math.random() * 280,
      });
    }
  }

  function triggerArenaShake() {
    const arena = document.getElementById("rx-arena-wrap");
    if (!arena) return;
    arena.classList.remove("rx-shake");
    void arena.offsetWidth;
    arena.classList.add("rx-shake");
  }

  function flashZonePress(pid) {
    const el = document.getElementById(`rx-zone-${pid}`);
    if (!el) return;
    el.classList.add("rx-pressed");
    addTimer(() => {
      const z = document.getElementById(`rx-zone-${pid}`);
      if (z) z.classList.remove("rx-pressed");
    }, 140);
  }

  function startRound(roundNum = state.roundNum, { forceGoodAfterTrap = false } = {}) {
    clearAllTimers();
    state.roundNum = roundNum;
    state.phase = "waiting";
    state.signalAt = 0;
    state.tappedThisSignal = [false, false];
    state.pendingOnlineHits = {};
    if (!forceGoodAfterTrap) {
      state.trapDodgedOnce = false;
      state.lastMsText = ["", ""];
      state.lastMsFoul = [false, false];
      state.lastRoundWinner = -1;
      state.lastRoundReason = "";
      state.bannerText = `👀 ${t("屏息等待金橘信号… 别抢跑！", "Chờ tín hiệu Quýt Vàng... Đừng bấm sớm!")}`;
    } else {
      state.bannerText = `😎 ${t("识破炸弹！真信号随时出现…", "Né bẫy thành công! Tín hiệu thật sắp ra...")}`;
    }

    rxPlaySfx("countdown");
    render();

    // Online guest waits for host signal
    if (net.mode === "online" && net.role === 1) return;

    if (net.mode === "online" && net.role === 0) {
      net.send({
        gameType: "reaction",
        eventType: "RX_WAIT",
        roundNum: state.roundNum,
        forceGoodAfterTrap,
      });
    }

    const waitMs = forceGoodAfterTrap
      ? 900 + Math.floor(Math.random() * 1400)
      : RX_WAIT_MIN_MS + Math.floor(Math.random() * (RX_WAIT_MAX_MS - RX_WAIT_MIN_MS));

    addTimer(() => {
      if (state.phase !== "waiting") return;
      const isTrap = !forceGoodAfterTrap && !state.trapDodgedOnce && Math.random() < RX_TRAP_PROB;
      state.signalSeq += 1;
      const signalType = isTrap ? "trap" : "good";

      if (net.mode === "online" && net.role === 0) {
        net.send({
          gameType: "reaction",
          eventType: "RX_SIGNAL",
          roundNum: state.roundNum,
          seq: state.signalSeq,
          signalType,
        });
      }
      activateSignal(signalType, state.signalSeq);
    }, waitMs);
  }

  function activateSignal(signalType, seq) {
    state.signalSeq = seq;
    state.tappedThisSignal = [false, false];
    state.pendingOnlineHits = {};
    state.signalAt = performance.now();

    if (signalType === "trap") {
      state.phase = "signal_trap";
      state.bannerText = `💣 ${t("辣味炸弹陷阱！千万别点！", "BOM CAY BẪY! ĐỪNG NHẤN!")}`;
      rxPlaySfx("lose");
      spawnFxBurst(-1, "#ef5350", true);
      render();

      // Local AI occasionally falls for trap (12%) for comedic couple fun
      if (net.mode === "local" && state.vsAi && Math.random() < 0.12) {
        const aiMistakeMs = 290 + Math.floor(Math.random() * 260);
        addTimer(() => {
          if (state.phase === "signal_trap" && state.signalSeq === seq) {
            handlePlayerTap(1, true);
          }
        }, aiMistakeMs);
      }

      // Host or local manages 1.2s steady hold -> fresh real signal
      if (net.mode === "local" || net.role === 0) {
        addTimer(() => {
          if (state.phase !== "signal_trap" || state.signalSeq !== seq) return;
          state.trapDodgedOnce = true;
          rxPlaySfx("sweet");
          spawnFxBurst(-1, "#66bb6a", false);
          startRound(state.roundNum, { forceGoodAfterTrap: true });
        }, RX_TRAP_HOLD_MS);
      }
      return;
    }

    // Good golden orange signal!
    state.phase = "signal_good";
    state.bannerText = `🍊 ${t("金橘水豚出现！立刻抢点！", "QUÝT VÀNG XUẤT HIỆN! BẤM NGAY!")}`;
    rxPlaySfx("go");
    spawnFxBurst(-1, "#ffca28", false);
    render();

    if (net.mode === "local" && state.vsAi) {
      const aiReactMs = 265 + Math.floor(Math.random() * 235);
      addTimer(() => {
        if (state.phase === "signal_good" && state.signalSeq === seq) {
          handlePlayerTap(1, true);
        }
      }, aiReactMs);
    }
  }

  function applyRoundResult({ winnerPid, reason, ms = null, offenderPid = null }) {
    if (state.phase === "round_result" || state.phase === "match_over") return;
    clearAllTimers();
    state.phase = "round_result";
    state.lastRoundWinner = winnerPid;
    state.lastRoundReason = reason;
    state.scores[winnerPid] += 1;

    if (reason === "good_hit" && typeof ms === "number") {
      if (ms < state.bestMs) state.bestMs = ms;
      if (ms < state.playerBestMs[winnerPid]) state.playerBestMs[winnerPid] = ms;
      state.lastMsText[winnerPid] = `⚡ ${ms} ms · ${rxSpeedGrade(ms)}`;
      state.lastMsFoul[winnerPid] = false;
      state.lastMsText[1 - winnerPid] = tShort("慢了一步", "Chậm hơn chút");
      state.lastMsFoul[1 - winnerPid] = false;
      state.bannerText = t(
        `🎉 ${playerName(winnerPid)} ${ms} ms 极速抢橘 +1 分！`,
        `🎉 ${playerName(winnerPid)} ${ms} ms giật quýt +1 điểm!`
      );
      rxPlaySfx("score");
      spawnFxBurst(winnerPid, winnerPid === 0 ? "#ff8f00" : "#ec407a", false);
    } else if (reason === "false_start") {
      const foulPid = offenderPid !== null ? offenderPid : 1 - winnerPid;
      state.lastMsText[foulPid] = tShort("🚫 抢跑犯规!", "🚫 Nhấn sớm!");
      state.lastMsFoul[foulPid] = true;
      state.lastMsText[winnerPid] = tShort("🎁 获赠 +1 分", "🎁 Nhận +1 điểm");
      state.lastMsFoul[winnerPid] = false;
      state.bannerText = t(
        `🚫 ${playerName(foulPid)} 抢跑犯规！${playerName(winnerPid)} +1 分`,
        `🚫 ${playerName(foulPid)} nhấn sớm! ${playerName(winnerPid)} +1 điểm`
      );
      triggerArenaShake();
      rxPlaySfx("lose");
      spawnFxBurst(foulPid, "#ef5350", true);
    } else if (reason === "trap_hit") {
      const foulPid = offenderPid !== null ? offenderPid : 1 - winnerPid;
      state.lastMsText[foulPid] = tShort("💥 踩中炸弹!", "💥 Trúng bom!");
      state.lastMsFoul[foulPid] = true;
      state.lastMsText[winnerPid] = tShort("😎 冷静得分 +1", "😎 Bình tĩnh +1");
      state.lastMsFoul[winnerPid] = false;
      state.bannerText = t(
        `💥 ${playerName(foulPid)} 误点炸弹！${playerName(winnerPid)} +1 分`,
        `💥 ${playerName(foulPid)} bấm trúng bom! ${playerName(winnerPid)} +1 điểm`
      );
      triggerArenaShake();
      rxPlaySfx("boom");
      spawnFxBurst(foulPid, "#e53935", true);
    }

    const matchOver = state.scores[winnerPid] >= state.targetWins;

    if (net.mode === "online" && net.role === 0) {
      net.send({
        gameType: "reaction",
        eventType: "RX_ROUND_END",
        roundNum: state.roundNum,
        winnerPid,
        reason,
        ms,
        offenderPid,
        scores: [...state.scores],
        bestMs: Number.isFinite(state.bestMs) ? state.bestMs : null,
        playerBestMs: state.playerBestMs.map((v) => (Number.isFinite(v) ? v : null)),
        matchOver,
      });
    }

    render();

    if (matchOver) {
      addTimer(() => finishMatch(winnerPid), 950);
    } else if (net.mode === "local" || net.role === 0) {
      addTimer(() => {
        startRound(state.roundNum + 1);
      }, RX_ROUND_PAUSE_MS);
    }
  }

  function finishMatch(winnerId) {
    if (state.phase === "match_over") return;
    clearAllTimers();
    state.phase = "match_over";
    const loserScore = state.scores[1 - winnerId];
    const bestMsOut = Number.isFinite(state.bestMs) ? state.bestMs : null;

    rxPlaySfx("win");
    spawnFxBurst(winnerId, winnerId === 0 ? "#ffca28" : "#f48fb1", false);

    ui.recordResult?.({
      game: "reaction",
      winner: winnerId,
      scores: [...state.scores],
      isAi: state.vsAi,
      meta: {
        bestMs: bestMsOut,
        perfectWin: loserScore === 0,
      },
    });

    const boLabel = state.targetWins === 4 ? "BO7" : "BO5";
    const p0Best = Number.isFinite(state.playerBestMs[0]) ? `${state.playerBestMs[0]} ms` : "--";
    const p1Best = Number.isFinite(state.playerBestMs[1]) ? `${state.playerBestMs[1]} ms` : "--";
    const perfectTag =
      loserScore === 0 ? t("✨ 零封完胜！", "✨ Chiến thắng tuyệt đối!") : "";

    const customEl = document.getElementById("modal-custom");
    if (customEl) {
      customEl.innerHTML = `
        <div class="duel-arena">
          <div class="duel-box">
            <img class="duel-avatar p0${winnerId === 0 ? " win" : ""}" src="${getSkinSrc(0)}" alt="Lulu" />
            <div class="duel-name">🧡 ${playerName(0)}</div>
            <div class="duel-die${winnerId === 0 ? " win" : ""}">${state.scores[0]}</div>
            <div style="font-size:10.5px;font-weight:800;color:#8d4e2a;">⚡ ${p0Best}</div>
          </div>
          <div class="duel-vs">${boLabel}</div>
          <div class="duel-box">
            <img class="duel-avatar p1${winnerId === 1 ? " win" : ""}" src="${getSkinSrc(1)}" alt="Lumei" />
            <div class="duel-name">${state.vsAi ? "🤖" : "💖"} ${playerName(1)}</div>
            <div class="duel-die${winnerId === 1 ? " win" : ""}">${state.scores[1]}</div>
            <div style="font-size:10.5px;font-weight:800;color:#8d4e2a;">⚡ ${p1Best}</div>
          </div>
        </div>
        ${
          bestMsOut !== null
            ? `<div class="duel-result-banner">${t(`⚡ 全场最快反应：${bestMsOut} ms`, `⚡ Phản xạ nhanh nhất: ${bestMsOut} ms`)}${perfectTag ? " · " + perfectTag : ""}</div>`
            : ""
        }
      `;
    }

    render();
    ui.openModal({
      ribbon: t("⚡ 闪电反应对决结算", "⚡ Kết Quả Đấu Phản Xạ"),
      icon: "",
      title: t(`🏆 ${playerName(winnerId)} 夺得闪电冠军！`, `🏆 ${playerName(winnerId)} vô địch phản xạ!`),
      desc: "",
      customHtmlReady: true,
      buttons: [
        {
          text: t("🔄 再来一局", "🔄 Đấu lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            restartMatch(true);
          },
        },
        {
          text: t("🏠 返回大厅", "🏠 Về sảnh"),
          cls: "m-btn-gray",
          onClick: () => {
            ui.closeModal();
            ui.backToLobby();
          },
        },
      ],
    });
  }

  function resolveOnlineGoodHits(seq) {
    if (state.phase !== "signal_good" || state.signalSeq !== seq) return;
    const h0 = state.pendingOnlineHits[0];
    const h1 = state.pendingOnlineHits[1];
    if (typeof h0 === "number" && typeof h1 === "number") {
      const winnerPid = h0 <= h1 ? 0 : 1;
      applyRoundResult({ winnerPid, reason: "good_hit", ms: winnerPid === 0 ? h0 : h1 });
    } else if (typeof h0 === "number") {
      applyRoundResult({ winnerPid: 0, reason: "good_hit", ms: h0 });
    } else if (typeof h1 === "number") {
      applyRoundResult({ winnerPid: 1, reason: "good_hit", ms: h1 });
    }
  }

  function handlePlayerTap(pid, fromAi = false) {
    if (!state.active) return;
    if (!fromAi && !canLocalControl(pid)) return;
    if (state.phase === "round_result" || state.phase === "match_over") return;

    flashZonePress(pid);

    // 1. False start during waiting
    if (state.phase === "waiting") {
      if (net.mode === "online" && net.role === 1) {
        net.send({
          gameType: "reaction",
          eventType: "RX_TAP",
          roundNum: state.roundNum,
          seq: state.signalSeq,
          kind: "false_start",
          pid,
        });
        state.lastMsText[pid] = tShort("🚫 抢跑！", "🚫 Nhấn sớm!");
        state.lastMsFoul[pid] = true;
        triggerArenaShake();
        rxPlaySfx("lose");
        render();
        return;
      }
      applyRoundResult({ winnerPid: 1 - pid, reason: "false_start", offenderPid: pid });
      return;
    }

    // 2. Hit decoy bomb trap
    if (state.phase === "signal_trap") {
      if (state.tappedThisSignal[pid]) return;
      state.tappedThisSignal[pid] = true;
      if (net.mode === "online" && net.role === 1) {
        net.send({
          gameType: "reaction",
          eventType: "RX_TAP",
          roundNum: state.roundNum,
          seq: state.signalSeq,
          kind: "trap_hit",
          pid,
        });
        state.lastMsText[pid] = tShort("💥 踩中炸弹!", "💥 Trúng bom!");
        state.lastMsFoul[pid] = true;
        triggerArenaShake();
        rxPlaySfx("boom");
        render();
        return;
      }
      applyRoundResult({ winnerPid: 1 - pid, reason: "trap_hit", offenderPid: pid });
      return;
    }

    // 3. Valid tap on Gold Capybara Orange!
    if (state.phase === "signal_good") {
      if (state.tappedThisSignal[pid]) return;
      state.tappedThisSignal[pid] = true;
      const ms = Math.max(1, Math.round(performance.now() - state.signalAt));

      if (net.mode === "online") {
        if (net.role === 1) {
          state.lastMsText[pid] = `⚡ ${ms} ms`;
          state.lastMsFoul[pid] = false;
          rxPlaySfx("click");
          render();
          net.send({
            gameType: "reaction",
            eventType: "RX_TAP",
            roundNum: state.roundNum,
            seq: state.signalSeq,
            kind: "good_hit",
            pid,
            ms,
          });
          return;
        }
        // Host records its own ms and grants brief grace window for P2 in-flight packet
        state.pendingOnlineHits[pid] = ms;
        state.lastMsText[pid] = `⚡ ${ms} ms`;
        state.lastMsFoul[pid] = false;
        render();
        const curSeq = state.signalSeq;
        if (typeof state.pendingOnlineHits[1 - pid] === "number") {
          resolveOnlineGoodHits(curSeq);
        } else {
          addTimer(() => resolveOnlineGoodHits(curSeq), RX_ONLINE_GRACE_MS);
        }
        return;
      }

      // Local 2P or vsAi: instant win!
      applyRoundResult({ winnerPid: pid, reason: "good_hit", ms });
    }
  }

  function restartMatch(broadcast = false) {
    clearAllTimers();
    state.scores = [0, 0];
    state.roundNum = 1;
    state.signalSeq = 0;
    state.bestMs = Infinity;
    state.playerBestMs = [Infinity, Infinity];
    state.lastMsText = ["", ""];
    state.lastMsFoul = [false, false];
    state.lastRoundWinner = -1;
    state.lastRoundReason = "";
    state.trapDodgedOnce = false;
    state.particles = [];
    state.rings = [];
    if (broadcast && net.mode === "online") {
      net.send({
        gameType: "reaction",
        eventType: "RX_RESTART",
        targetWins: state.targetWins,
      });
    }
    startRound(1);
  }

  function resizeFxCanvas() {
    const wrap = document.getElementById("rx-arena-wrap");
    if (!wrap || !state.canvas || !state.ctx) return;
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(100, Math.floor(rect.width));
    const cssH = Math.max(100, Math.floor(rect.height));
    state.canvas.width = Math.round(cssW * dpr);
    state.canvas.height = Math.round(cssH * dpr);
    state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function startFxLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const draw = (now) => {
      if (!state.active) return;
      if (state.canvas && state.ctx) {
        const ctx = state.ctx;
        const w = state.canvas.clientWidth || 360;
        const h = state.canvas.clientHeight || 360;
        ctx.clearRect(0, 0, w, h);

        state.rings = state.rings.filter((r) => now - r.born < r.dur);
        for (const r of state.rings) {
          const p = (now - r.born) / r.dur;
          const curR = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - p, 2));
          ctx.save();
          ctx.globalAlpha = (1 - p) * 0.85;
          ctx.strokeStyle = r.col;
          ctx.lineWidth = 5 * (1 - p) + 1;
          ctx.beginPath();
          ctx.arc(r.x, r.y, curR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        state.particles = state.particles.filter((pt) => now - pt.born < pt.life);
        for (const pt of state.particles) {
          pt.x += pt.vx;
          pt.y += pt.vy;
          pt.vy += 0.08;
          const alpha = Math.max(0, 1 - (now - pt.born) / pt.life);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = pt.col;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.r * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      if (state.active) state.rafId = requestAnimationFrame(draw);
    };
    state.rafId = requestAnimationFrame(draw);
  }

  function renderPipsHtml(pid) {
    let html = "";
    for (let i = 0; i < state.targetWins; i++) {
      const won = i < state.scores[pid];
      html += `<span class="rx-pip${won ? ` won-p${pid}` : ""}"></span>`;
    }
    return html;
  }

  function render() {
    if (!state.active) return;
    const boText = state.targetWins === 4 ? "BO7" : "BO5";
    const bestTxt = Number.isFinite(state.bestMs) ? `⚡ ${state.bestMs} ms` : "⚡ -- ms";

    const p0Pill = document.getElementById("rx-pill-0");
    const p1Pill = document.getElementById("rx-pill-1");
    if (p0Pill) {
      p0Pill.classList.toggle("rx-lead", state.scores[0] > state.scores[1]);
      p0Pill.querySelector("img").src = getSkinSrc(0);
      p0Pill.querySelector(".rx-player-name").textContent = `🧡 ${playerName(0)}`;
      p0Pill.querySelector(".rx-pips").innerHTML = renderPipsHtml(0);
    }
    if (p1Pill) {
      p1Pill.classList.toggle("rx-lead", state.scores[1] > state.scores[0]);
      p1Pill.querySelector("img").src = getSkinSrc(1);
      p1Pill.querySelector(".rx-player-name").textContent = `${state.vsAi ? "🤖" : "💖"} ${playerName(1)}`;
      p1Pill.querySelector(".rx-pips").innerHTML = renderPipsHtml(1);
    }

    const roundBadge = document.getElementById("rx-round-badge");
    if (roundBadge) roundBadge.textContent = `R${state.roundNum} · ${boText}`;
    const bestBadge = document.getElementById("rx-best-badge");
    if (bestBadge) bestBadge.textContent = bestTxt;

    // Update Center Signal Orb
    const hub = document.getElementById("rx-signal-hub");
    const orbIcon = document.getElementById("rx-orb-icon");
    const orbLabel = document.getElementById("rx-orb-label");
    const bannerEl = document.getElementById("rx-result-banner");

    if (hub) {
      hub.className = `rx-signal-hub phase-${state.phase}`;
    }
    if (orbIcon && orbLabel) {
      if (state.phase === "waiting") {
        orbIcon.textContent = "👀";
        orbLabel.textContent = tShort("准备中…", "Sẵn sàng...");
      } else if (state.phase === "signal_good") {
        orbIcon.textContent = "🍊";
        orbLabel.textContent = tShort("快抢！", "BẤM NGAY!");
      } else if (state.phase === "signal_trap") {
        orbIcon.textContent = "💣";
        orbLabel.textContent = tShort("别点！陷阱", "ĐỪNG BẤM!");
      } else if (state.phase === "round_result") {
        orbIcon.textContent = state.lastRoundReason === "good_hit" ? "⚡" : state.lastRoundReason === "trap_hit" ? "💥" : "🚫";
        orbLabel.textContent = state.lastRoundWinner >= 0 ? `${playerName(state.lastRoundWinner)} +1` : "OK";
      } else {
        orbIcon.textContent = "🏆";
        orbLabel.textContent = tShort("比赛结束", "Kết thúc");
      }
    }
    if (bannerEl) bannerEl.textContent = state.bannerText;

    // Update both player zones
    [0, 1].forEach((pid) => {
      const zone = document.getElementById(`rx-zone-${pid}`);
      if (!zone) return;
      const locked =
        (net.mode === "online" && net.role !== pid) ||
        (net.mode === "local" && state.vsAi && pid === 1);

      zone.classList.toggle("rx-locked", locked);
      zone.classList.toggle("rx-go-good", state.phase === "signal_good");
      zone.classList.toggle("rx-go-trap", state.phase === "signal_trap");
      zone.classList.toggle("rx-win-flash", state.phase === "round_result" && state.lastRoundWinner === pid);
      zone.classList.toggle("rx-foul-flash", state.phase === "round_result" && state.lastMsFoul[pid]);

      const av = zone.querySelector(".rx-zone-avatar");
      if (av) av.src = getSkinSrc(pid);

      const titleEl = zone.querySelector(".rx-zone-title");
      if (titleEl) {
        titleEl.textContent =
          pid === 0
            ? `🧡 ${playerName(0)}`
            : `${state.vsAi ? "🤖" : "💖"} ${playerName(1)}`;
      }

      const ctaEl = zone.querySelector(".rx-zone-cta");
      if (ctaEl) {
        if (locked) {
          ctaEl.textContent = state.vsAi ? tShort("🤖 AI 自动应战", "🤖 AI tự đấu") : tShort("🔒 对方区域", "🔒 Khu đối thủ");
        } else if (state.phase === "signal_good") {
          ctaEl.textContent = `🍊 ${t("立刻抢点！", "BẤM NGAY!")}`;
        } else if (state.phase === "signal_trap") {
          ctaEl.textContent = `✋ ${t("忍住别点！", "GIỮ TAY!")}`;
        } else {
          ctaEl.textContent = `👆 ${t("见橘再点", "Thấy quýt mới bấm")}`;
        }
      }

      const kbdEl = zone.querySelector(".rx-zone-kbd");
      if (kbdEl) {
        kbdEl.textContent =
          pid === 0
            ? tShort("⌨️ A / 空格 抢拍", "⌨️ Phím A / Space")
            : state.vsAi
              ? tShort("🤖 智能水豚陪练", "🤖 Capy AI")
              : tShort("⌨️ L / 回车 抢拍", "⌨️ Phím L / Enter");
      }

      const msEl = zone.querySelector(".rx-ms-badge");
      if (msEl) {
        const txt = state.lastMsText[pid];
        msEl.textContent = txt || " ";
        msEl.classList.toggle("show", !!txt);
        msEl.classList.toggle("foul", !!state.lastMsFoul[pid]);
      }
    });

    const btnRestart = document.getElementById("rx-btn-restart");
    const btnRules = document.getElementById("rx-btn-rules");
    if (btnRestart) btnRestart.textContent = `🔄 ${t("重新开始", "Chơi lại")}`;
    if (btnRules) btnRules.textContent = `📖 ${tShort("规则", "Luật")}`;
  }

  function mountDOM() {
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;
    stage.innerHTML = `
      <div class="rx-header">
        <div id="rx-pill-0" class="rx-player-pill rx-p0">
          <img src="${getSkinSrc(0)}" alt="Lulu" />
          <div class="rx-player-meta">
            <div class="rx-player-name">🧡 ${playerName(0)}</div>
            <div class="rx-pips"></div>
          </div>
        </div>
        <div class="rx-center-meta">
          <div id="rx-round-badge" class="rx-round-badge">R1 · BO5</div>
          <div id="rx-best-badge" class="rx-best-badge">⚡ -- ms</div>
        </div>
        <div id="rx-pill-1" class="rx-player-pill rx-p1">
          <img src="${getSkinSrc(1)}" alt="Lumei" />
          <div class="rx-player-meta">
            <div class="rx-player-name">💖 ${playerName(1)}</div>
            <div class="rx-pips"></div>
          </div>
        </div>
      </div>

      <div id="rx-result-banner" class="arc-status-pill rx-status-bar"></div>

      <div id="rx-arena-wrap" class="rx-arena-wrap">
        <canvas id="rx-fx-canvas" class="rx-fx-canvas"></canvas>

        <button type="button" id="rx-zone-1" class="rx-zone rx-zone-p1">
          <img class="rx-zone-avatar" src="${getSkinSrc(1)}" alt="Lumei" />
          <div class="rx-zone-title"></div>
          <div class="rx-zone-cta"></div>
          <div class="rx-ms-badge"></div>
          <div class="rx-zone-kbd"></div>
        </button>

        <button type="button" id="rx-zone-0" class="rx-zone rx-zone-p0">
          <img class="rx-zone-avatar" src="${getSkinSrc(0)}" alt="Lulu" />
          <div class="rx-zone-title"></div>
          <div class="rx-zone-cta"></div>
          <div class="rx-ms-badge"></div>
          <div class="rx-zone-kbd"></div>
        </button>

        <div id="rx-signal-hub" class="rx-signal-hub phase-waiting">
          <div class="rx-orb-ring"></div>
          <div class="rx-orb">
            <div id="rx-orb-icon" class="rx-orb-icon">👀</div>
            <div id="rx-orb-label" class="rx-orb-label">准备中…</div>
          </div>
        </div>
      </div>

      <div class="arc-footer">
        <button type="button" id="rx-btn-restart" class="arc-btn m-btn-teal">🔄 重新开始</button>
        <button type="button" id="rx-btn-rules" class="arc-btn arc-btn-sm m-btn-gold">📖 规则</button>
        <button type="button" id="rx-btn-chat" class="arc-btn arc-btn-sm m-btn-pink" aria-label="${t("双语快捷喊话", "Tin nhắn nhanh song ngữ")}">💬</button>
      </div>
    `;

    state.canvas = document.getElementById("rx-fx-canvas");
    state.ctx = state.canvas ? state.canvas.getContext("2d") : null;

    [0, 1].forEach((pid) => {
      const z = document.getElementById(`rx-zone-${pid}`);
      if (!z) return;
      z.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        sound.unlock();
        handlePlayerTap(pid, false);
      });
    });

    document.getElementById("rx-btn-restart").onclick = () => {
      rxPlaySfx("click");
      restartMatch(true);
    };
    document.getElementById("rx-btn-rules").onclick = () => rxOpenRulesModal(ui);
    document.getElementById("rx-btn-chat").onclick = () => window.app?.openQuickChatModal();

    resizeFxCanvas();
    requestAnimationFrame(resizeFxCanvas);
  }

  function bindGlobalListeners() {
    unbindGlobalListeners();
    state.boundKeyDown = (ev) => {
      if (!state.active || ev.repeat) return;
      const modal = document.getElementById("modal-backdrop");
      if (modal && !modal.classList.contains("hidden")) return;
      if (ev.code === "KeyA" || ev.code === "Space") {
        ev.preventDefault();
        sound.unlock();
        handlePlayerTap(0, false);
      } else if (ev.code === "KeyL" || ev.code === "Enter") {
        ev.preventDefault();
        sound.unlock();
        handlePlayerTap(1, false);
      }
    };
    state.boundResize = () => {
      if (state.active) resizeFxCanvas();
    };
    state.boundOrientation = () => {
      if (state.active) addTimer(resizeFxCanvas, 160);
    };
    window.addEventListener("keydown", state.boundKeyDown);
    window.addEventListener("resize", state.boundResize);
    window.addEventListener("orientationchange", state.boundOrientation);
  }

  function unbindGlobalListeners() {
    if (state.boundKeyDown) {
      window.removeEventListener("keydown", state.boundKeyDown);
      state.boundKeyDown = null;
    }
    if (state.boundResize) {
      window.removeEventListener("resize", state.boundResize);
      state.boundResize = null;
    }
    if (state.boundOrientation) {
      window.removeEventListener("orientationchange", state.boundOrientation);
      state.boundOrientation = null;
    }
  }

  function enter({ targetWins = 3, vsAi = false } = {}) {
    clearLoops();
    state.active = true;
    state.targetWins = Number(targetWins) === 4 ? 4 : 3;
    state.vsAi = net.mode === "online" ? false : !!vsAi;
    state.scores = [0, 0];
    state.roundNum = 1;
    state.signalSeq = 0;
    state.bestMs = Infinity;
    state.playerBestMs = [Infinity, Infinity];
    state.lastMsText = ["", ""];
    state.lastMsFoul = [false, false];
    state.lastRoundWinner = -1;
    state.lastRoundReason = "";
    state.particles = [];
    state.rings = [];

    mountDOM();
    bindGlobalListeners();
    startFxLoop();

    sound.playBgm("reaction");
    if (sound.currentBgmKey !== "reaction") sound.playBgm("arcade");

    if (net.mode === "online" && net.role === 0) {
      syncFull();
    }
    startRound(1);
  }

  function enterAsGuest() {
    enter({ targetWins: 3, vsAi: false });
  }

  function exit() {
    clearLoops();
    unbindGlobalListeners();
    state.active = false;
  }

  function syncFull() {
    if (net.mode !== "online" || !state.active) return;
    net.send({
      gameType: "reaction",
      eventType: "SYNC_FULL",
      targetWins: state.targetWins,
      scores: [...state.scores],
      roundNum: state.roundNum,
      bestMs: Number.isFinite(state.bestMs) ? state.bestMs : null,
      playerBestMs: state.playerBestMs.map((v) => (Number.isFinite(v) ? v : null)),
    });
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "reaction") return;

    if (data.eventType === "SYNC_FULL") {
      state.targetWins = Number(data.targetWins) === 4 ? 4 : 3;
      if (Array.isArray(data.scores) && data.scores.length === 2) {
        state.scores = [Number(data.scores[0]) || 0, Number(data.scores[1]) || 0];
      }
      if (typeof data.roundNum === "number") state.roundNum = data.roundNum;
      if (typeof data.bestMs === "number") state.bestMs = data.bestMs;
      if (Array.isArray(data.playerBestMs)) {
        state.playerBestMs = data.playerBestMs.map((v) => (typeof v === "number" ? v : Infinity));
      }
      render();
      return;
    }

    if (data.eventType === "RX_RESTART") {
      ui.closeModal();
      state.targetWins = Number(data.targetWins) === 4 ? 4 : state.targetWins;
      restartMatch(false);
      return;
    }

    if (data.eventType === "RX_WAIT") {
      clearAllTimers();
      state.roundNum = data.roundNum || state.roundNum;
      state.phase = "waiting";
      state.signalAt = 0;
      state.tappedThisSignal = [false, false];
      if (!data.forceGoodAfterTrap) {
        state.lastMsText = ["", ""];
        state.lastMsFoul = [false, false];
        state.lastRoundWinner = -1;
        state.bannerText = `👀 ${t("屏息等待金橘信号… 别抢跑！", "Chờ tín hiệu Quýt Vàng... Đừng bấm sớm!")}`;
      } else {
        state.bannerText = `😎 ${t("识破炸弹！真信号随时出现…", "Né bẫy thành công! Tín hiệu thật sắp ra...")}`;
      }
      rxPlaySfx("countdown");
      render();
      return;
    }

    if (data.eventType === "RX_SIGNAL") {
      if (net.role === 1) {
        activateSignal(data.signalType === "trap" ? "trap" : "good", data.seq || state.signalSeq + 1);
      }
      return;
    }

    if (data.eventType === "RX_TAP" && net.role === 0) {
      const pid = data.pid === 1 ? 1 : 0;
      if (data.kind === "false_start" && state.phase === "waiting") {
        applyRoundResult({ winnerPid: 1 - pid, reason: "false_start", offenderPid: pid });
      } else if (data.kind === "trap_hit" && state.phase === "signal_trap") {
        applyRoundResult({ winnerPid: 1 - pid, reason: "trap_hit", offenderPid: pid });
      } else if (data.kind === "good_hit" && state.phase === "signal_good" && data.seq === state.signalSeq) {
        const ms = Math.max(1, Number(data.ms) || 300);
        state.pendingOnlineHits[pid] = ms;
        const curSeq = state.signalSeq;
        if (typeof state.pendingOnlineHits[1 - pid] === "number") {
          resolveOnlineGoodHits(curSeq);
        } else {
          addTimer(() => resolveOnlineGoodHits(curSeq), RX_ONLINE_GRACE_MS);
        }
      }
      return;
    }

    if (data.eventType === "RX_ROUND_END" && net.role === 1) {
      clearAllTimers();
      state.phase = "round_result";
      state.lastRoundWinner = data.winnerPid;
      state.lastRoundReason = data.reason || "good_hit";
      if (Array.isArray(data.scores)) state.scores = [...data.scores];
      if (typeof data.bestMs === "number") state.bestMs = data.bestMs;
      if (Array.isArray(data.playerBestMs)) {
        state.playerBestMs = data.playerBestMs.map((v) => (typeof v === "number" ? v : Infinity));
      }
      if (data.reason === "good_hit" && typeof data.ms === "number") {
        state.lastMsText[data.winnerPid] = `⚡ ${data.ms} ms · ${rxSpeedGrade(data.ms)}`;
        state.lastMsFoul[data.winnerPid] = false;
        state.bannerText = t(
          `🎉 ${playerName(data.winnerPid)} ${data.ms} ms 极速抢橘 +1 分！`,
          `🎉 ${playerName(data.winnerPid)} ${data.ms} ms giật quýt +1 điểm!`
        );
        rxPlaySfx("score");
        spawnFxBurst(data.winnerPid, data.winnerPid === 0 ? "#ff8f00" : "#ec407a", false);
      } else if (data.reason === "false_start") {
        const foulPid = typeof data.offenderPid === "number" ? data.offenderPid : 1 - data.winnerPid;
        state.lastMsText[foulPid] = tShort("🚫 抢跑犯规!", "🚫 Nhấn sớm!");
        state.lastMsFoul[foulPid] = true;
        state.bannerText = t(
          `🚫 ${playerName(foulPid)} 抢跑犯规！${playerName(data.winnerPid)} +1 分`,
          `🚫 ${playerName(foulPid)} nhấn sớm! ${playerName(data.winnerPid)} +1 điểm`
        );
        triggerArenaShake();
        rxPlaySfx("lose");
      } else if (data.reason === "trap_hit") {
        const foulPid = typeof data.offenderPid === "number" ? data.offenderPid : 1 - data.winnerPid;
        state.lastMsText[foulPid] = tShort("💥 踩中炸弹!", "💥 Trúng bom!");
        state.lastMsFoul[foulPid] = true;
        state.bannerText = t(
          `💥 ${playerName(foulPid)} 误点炸弹！${playerName(data.winnerPid)} +1 分`,
          `💥 ${playerName(foulPid)} bấm trúng bom! ${playerName(data.winnerPid)} +1 điểm`
        );
        triggerArenaShake();
        rxPlaySfx("boom");
      }
      render();
      if (data.matchOver) {
        addTimer(() => finishMatch(data.winnerPid), 900);
      }
    }
  }

  return {
    state,
    enter,
    enterAsGuest,
    exit,
    render,
    syncFull,
    handleRemoteMessage,
  };
}
