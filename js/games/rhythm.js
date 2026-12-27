// Capybara Orange Rhythm Tap (🥁 橘子节拍大作战 • Đập Nhịp Quýt)
// Same-screen 2P 4-lane rhythm battle (2 lanes Lulu P1 + 2 lanes Lumei P2), AI Rival, Online Race & Live WebAudio Pentatonic Synth!
import { t, tShort } from "../i18n.js?v=18";
import { sound } from "../audio.js?v=18";
import { net } from "../network.js?v=18";
import { getSkinSrc, getArcadeImg } from "../skins.js?v=18";

const RHY_WIN_PERFECT = 0.07;  // ±70ms -> +100
const RHY_WIN_GREAT   = 0.135; // ±135ms -> +65
const RHY_WIN_GOOD    = 0.2;   // ±200ms -> +35
const RHY_TRAVEL_SEC  = 1.65;  // Note visibility window before hit line
const RHY_LEAD_IN_SEC = 1.8;   // Brief lead-in before first beat arrives

const RHY_LANE_COLORS = ["#ff8f00", "#ffb300", "#ec407a", "#ab47bc"];
const RHY_LANE_KEYS   = ["A", "S", "K", "L"];
const RHY_NOTE_STYLE  = {
  orange: { icon: "🍊", ring: "#ffca28", bonus: 1.0 },
  boba:   { icon: "🧋", ring: "#f48fb1", bonus: 1.0 },
  star:   { icon: "⭐", ring: "#fff176", bonus: 1.2 },
};

// Pentatonic frequencies (Hz)
const RHY_FREQ = {
  C3: 130.81, D3: 146.83, E3: 164.81, G3: 196.0,  A3: 220.0,  B3: 246.94,
  C4: 261.63, D4: 293.66, E4: 329.63, G4: 392.0,  A4: 440.0,  B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0,
};

const RHY_TRACKS = {
  chill: {
    id: "chill",
    bpm: 105,
    totalBeats: 58, // ~35.0s including lead-in
    zh: "♨️ 温泉慢摇",
    vi: "♨️ Onsen Chill",
    accent: "#ffb74d",
    // 16-beat pentatonic melody loop (C major pentatonic)
    melody: [
      "C5", "E5", "G5", "E5", "A4", "C5", "D5", "E5",
      "G5", "E5", "D5", "C5", "A4", "G4", "A4", "C5",
    ],
    bass: ["C3", "C3", "G3", "G3", "A3", "A3", "E3", "G3"],
  },
  party: {
    id: "party",
    bpm: 132,
    totalBeats: 84, // ~40.0s including lead-in
    zh: "🏮 夜市狂欢",
    vi: "🏮 Chợ Đêm Sôi Động",
    accent: "#f06292",
    // 16-beat upbeat pentatonic melody loop (G major pentatonic)
    melody: [
      "G4", "B4", "D5", "E5", "G5", "E5", "D5", "B4",
      "A4", "B4", "D5", "G5", "A5", "G5", "E5", "D5",
    ],
    bass: ["G3", "D3", "E3", "B3", "C3", "G3", "D3", "D3"],
  },
};

function rhyBuildChart(trackKey) {
  const spec = RHY_TRACKS[trackKey] || RHY_TRACKS.chill;
  const beatSec = 60 / spec.bpm;
  const basePattern = []; // [{ beat, subLane: 0|1, kind: 'orange'|'boba'|'star' }]

  if (spec.id === "chill") {
    // Cozy, musical 4-beat phrases with gentle syncopation and star accents
    for (let bar = 0; bar < 14; bar++) {
      const b0 = bar * 4;
      const phrase = bar % 4;
      if (phrase === 0) {
        basePattern.push({ beat: b0 + 0, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 1, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 2, subLane: 0, kind: "boba" });
        basePattern.push({ beat: b0 + 3, subLane: 1, kind: "orange" });
      } else if (phrase === 1) {
        basePattern.push({ beat: b0 + 0, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 1, subLane: 0, kind: "boba" });
        basePattern.push({ beat: b0 + 2, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 2.5, subLane: 0, kind: "boba" });
        basePattern.push({ beat: b0 + 3.5, subLane: 1, kind: "star" });
      } else if (phrase === 2) {
        basePattern.push({ beat: b0 + 0, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 0.5, subLane: 1, kind: "boba" });
        basePattern.push({ beat: b0 + 1.5, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 2.5, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 3, subLane: 0, kind: "star" });
      } else {
        basePattern.push({ beat: b0 + 0, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 1, subLane: 1, kind: "boba" });
        basePattern.push({ beat: b0 + 2, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 2.5, subLane: 1, kind: "boba" });
        basePattern.push({ beat: b0 + 3, subLane: 0, kind: "star" });
        basePattern.push({ beat: b0 + 3, subLane: 1, kind: "star" });
      }
    }
    basePattern.push({ beat: 56, subLane: 0, kind: "star" });
    basePattern.push({ beat: 56, subLane: 1, kind: "star" });
  } else {
    // Party 132 BPM: lively night-market drum groove with 8th-note rolls & double climaxes
    for (let bar = 0; bar < 20; bar++) {
      const b0 = bar * 4;
      const phrase = bar % 4;
      if (phrase === 0) {
        basePattern.push({ beat: b0 + 0, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 0.5, subLane: 1, kind: "boba" });
        basePattern.push({ beat: b0 + 1, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 2, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 2.5, subLane: 0, kind: "boba" });
        basePattern.push({ beat: b0 + 3, subLane: 1, kind: "star" });
      } else if (phrase === 1) {
        basePattern.push({ beat: b0 + 0, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 0.5, subLane: 0, kind: "boba" });
        basePattern.push({ beat: b0 + 1, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 1.5, subLane: 0, kind: "boba" });
        basePattern.push({ beat: b0 + 2.5, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 3, subLane: 0, kind: "star" });
        basePattern.push({ beat: b0 + 3.5, subLane: 1, kind: "boba" });
      } else if (phrase === 2) {
        basePattern.push({ beat: b0 + 0, subLane: 0, kind: "star" });
        basePattern.push({ beat: b0 + 0, subLane: 1, kind: "star" });
        basePattern.push({ beat: b0 + 1, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 1.5, subLane: 1, kind: "boba" });
        basePattern.push({ beat: b0 + 2, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 2.5, subLane: 1, kind: "boba" });
        basePattern.push({ beat: b0 + 3, subLane: 0, kind: "orange" });
        basePattern.push({ beat: b0 + 3.5, subLane: 1, kind: "star" });
      } else {
        basePattern.push({ beat: b0 + 0, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 0.5, subLane: 0, kind: "boba" });
        basePattern.push({ beat: b0 + 1, subLane: 1, kind: "orange" });
        basePattern.push({ beat: b0 + 2, subLane: 0, kind: "star" });
        basePattern.push({ beat: b0 + 2.5, subLane: 1, kind: "boba" });
        basePattern.push({ beat: b0 + 3, subLane: 0, kind: "star" });
        basePattern.push({ beat: b0 + 3, subLane: 1, kind: "star" });
      }
    }
    basePattern.push({ beat: 80, subLane: 0, kind: "orange" });
    basePattern.push({ beat: 80.5, subLane: 1, kind: "boba" });
    basePattern.push({ beat: 81, subLane: 0, kind: "orange" });
    basePattern.push({ beat: 81.5, subLane: 1, kind: "boba" });
    basePattern.push({ beat: 82, subLane: 0, kind: "star" });
    basePattern.push({ beat: 82, subLane: 1, kind: "star" });
  }

  // Mirror chart symmetrically to P1 (lanes 0,1) and P2 (lanes 2,3)
  const notes = [];
  let nid = 1;
  basePattern.forEach((p) => {
    const timeSec = RHY_LEAD_IN_SEC + p.beat * beatSec;
    notes.push({
      id: nid++,
      player: 0,
      lane: p.subLane,
      beat: p.beat,
      timeSec,
      kind: p.kind,
      judged: false,
      grade: null,
      aiOffset: 0,
    });
    // Deterministic slight musical jitter for AI on P2
    const aiHash = ((nid * 73 + Math.round(p.beat * 17)) % 100) / 100;
    const aiOffset = aiHash < 0.62 ? (aiHash - 0.31) * 0.08 : aiHash < 0.88 ? 0.095 : aiHash < 0.96 ? 0.16 : 99;
    notes.push({
      id: nid++,
      player: 1,
      lane: 2 + p.subLane,
      beat: p.beat,
      timeSec,
      kind: p.kind,
      judged: false,
      grade: null,
      aiOffset,
    });
  });

  const durationSec = RHY_LEAD_IN_SEC + spec.totalBeats * beatSec;
  return { spec, beatSec, durationSec, notes };
}

function rhyComboMultiplier(combo) {
  if (combo >= 20) return 1.6;
  if (combo >= 10) return 1.35;
  if (combo >= 5) return 1.15;
  return 1.0;
}

function rhyCalcAccuracy(ps) {
  const total = ps.perfect + ps.great + ps.good + ps.miss;
  if (total === 0) return 100;
  const weighted = ps.perfect * 1.0 + ps.great * 0.7 + ps.good * 0.4;
  return Math.round((weighted / total) * 100);
}

function rhyOpenRulesModal(ui) {
  const rows = [
    {
      ico: "🥁",
      zh: "左侧 2 条轨道属于噜噜（按键 A / S），右侧 2 条轨道属于噜妹（按键 K / L），手机平板可直接双人同屏点鼓面！",
      vi: "2 làn trái của Lulu (phím A / S), 2 làn phải của Lumei (phím K / L), chạm trực tiếp mặt trống trên điện thoại!",
    },
    {
      ico: "🍊",
      zh: "当橘子 🍊 / 奶茶 🧋 / 星星 ⭐ 落到发光判定环时精准拍击：PERFECT +100、GREAT +65、GOOD +35！",
      vi: "Đập chuẩn khi Quýt 🍊 / Trà sữa 🧋 / Sao ⭐ chạm vòng sáng: PERFECT +100, GREAT +65, GOOD +35!",
    },
    {
      ico: "🔥",
      zh: "连击达到 10+ 触发 Fever 狂热光环与最高 1.6× 分数倍率！星星音符还有额外 20% 加分！",
      vi: "Đạt 10+ Combo kích hoạt hào quang Fever nhân điểm tối đa 1.6×! Nốt Sao cộng thêm 20% điểm!",
    },
    {
      ico: "🎵",
      zh: "提供「♨️ 温泉慢摇 105 BPM」与「🏮 夜市狂欢 132 BPM」双曲目，实时合成五声音阶电音节拍！",
      vi: "Có 2 bản nhạc: Onsen Chill 105 BPM & Chợ Đêm 132 BPM với bộ tổng hợp âm thanh ngũ cung trực tiếp!",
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
    ribbon: t("🥁 橘子节拍大作战规则", "🥁 Luật Đập Nhịp Quýt"),
    icon: "",
    title: t("跟着水豚鼓点一起摇摆！", "Đập nhịp cùng Capybara!"),
    desc: "",
    customHtmlReady: true,
    buttons: [{ text: t("开打！", "Chơi thôi!"), cls: "m-btn-green", onClick: ui.closeModal }],
  });
}

export function createRhythmEngine(ui) {
  const state = {
    active: false,
    trackKey: "chill",
    vsAi: false,
    spec: RHY_TRACKS.chill,
    beatSec: 60 / 105,
    durationSec: 35,
    notes: [],
    songStartPerf: 0,
    songTimeSec: 0,
    finished: false,
    nextSynthStep: 0, // eighth-note synth sequencer index

    scores: [0, 0],
    stats: [
      { combo: 0, maxCombo: 0, perfect: 0, great: 0, good: 0, miss: 0 },
      { combo: 0, maxCombo: 0, perfect: 0, great: 0, good: 0, miss: 0 },
    ],
    oppFinished: false,

    // Visual FX
    laneFlash: [0, 0, 0, 0],
    hitRings: [],
    popups: [],
    sparks: [],

    // Audio & loops
    activeNodes: new Set(),
    padTimers: [],
    canvas: null,
    ctx: null,
    rafId: null,
    synthTimer: null,
    syncTimer: null,
    endTimer: null,
    boundKeyDown: null,
    boundResize: null,
    boundOrientation: null,
  };

  function resetStats() {
    state.scores = [0, 0];
    state.stats = [
      { combo: 0, maxCombo: 0, perfect: 0, great: 0, good: 0, miss: 0 },
      { combo: 0, maxCombo: 0, perfect: 0, great: 0, good: 0, miss: 0 },
    ];
    state.oppFinished = false;
    state.laneFlash = [0, 0, 0, 0];
    state.hitRings = [];
    state.popups = [];
    state.sparks = [];
  }

  function stopSynthNodes() {
    state.activeNodes.forEach((node) => {
      try {
        if (typeof node.stop === "function") node.stop();
      } catch (e) {}
      try {
        if (typeof node.disconnect === "function") node.disconnect();
      } catch (e) {}
    });
    state.activeNodes.clear();
  }

  function clearLoops() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.synthTimer) {
      clearInterval(state.synthTimer);
      state.synthTimer = null;
    }
    if (state.syncTimer) {
      clearInterval(state.syncTimer);
      state.syncTimer = null;
    }
    if (state.endTimer) {
      clearTimeout(state.endTimer);
      state.endTimer = null;
    }
    state.padTimers.forEach((id) => clearTimeout(id));
    state.padTimers = [];
    stopSynthNodes();
  }

  function trackAudioNode(node) {
    state.activeNodes.add(node);
    node.onended = () => {
      state.activeNodes.delete(node);
      try {
        node.disconnect();
      } catch (e) {}
    };
  }

  // Schedule upbeat pentatonic synth drums + marimba/pluck melody synced to song clock!
  function scheduleSynthStep(stepIdx, audioTime) {
    if (sound.bgmMuted || !state.active) return;
    // Let the dedicated Wave 2 chill/party BGM track carry the groove without dissonant synth clash
    if (typeof sound.isBgmPlaying === "function" && sound.isBgmPlaying()) return;
    const ctx = sound._ensureCtx ? sound._ensureCtx() : sound.ctx;
    if (!ctx || ctx.state !== "running") return;

    const isParty = state.spec.id === "party";
    const stepInBar = stepIdx % 8; // 8th-note grid per 4-beat bar
    const beatInBar = Math.floor(stepInBar / 2);

    try {
      // 1. Kick drum on beats 0 & 2 (and syncopated extra kick in party)
      if (stepInBar === 0 || stepInBar === 4 || (isParty && stepInBar === 6)) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(isParty ? 148 : 122, audioTime);
        osc.frequency.exponentialRampToValueAtTime(44, audioTime + 0.11);
        g.gain.setValueAtTime(0.001, audioTime);
        g.gain.linearRampToValueAtTime(isParty ? 0.22 : 0.17, audioTime + 0.006);
        g.gain.exponentialRampToValueAtTime(0.001, audioTime + 0.13);
        osc.connect(g);
        g.connect(ctx.destination);
        trackAudioNode(osc);
        osc.start(audioTime);
        osc.stop(audioTime + 0.14);
      }

      // 2. Crisp woodblock / clap accent on beats 1 & 3
      if (stepInBar === 2 || stepInBar === 6) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(isParty ? 980 : 760, audioTime);
        osc.frequency.exponentialRampToValueAtTime(340, audioTime + 0.05);
        g.gain.setValueAtTime(0.08, audioTime);
        g.gain.exponentialRampToValueAtTime(0.001, audioTime + 0.06);
        osc.connect(g);
        g.connect(ctx.destination);
        trackAudioNode(osc);
        osc.start(audioTime);
        osc.stop(audioTime + 0.065);
      }

      // 3. Soft hi-hat tick on off-beats
      if (stepInBar % 2 === 1) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(isParty ? 3800 : 2900, audioTime);
        g.gain.setValueAtTime(0.018, audioTime);
        g.gain.exponentialRampToValueAtTime(0.001, audioTime + 0.025);
        osc.connect(g);
        g.connect(ctx.destination);
        trackAudioNode(osc);
        osc.start(audioTime);
        osc.stop(audioTime + 0.03);
      }

      // 4. Warm pentatonic bass on quarter beats
      if (stepInBar % 2 === 0) {
        const bassNote = state.spec.bass[(Math.floor(stepIdx / 2)) % state.spec.bass.length];
        const bFreq = RHY_FREQ[bassNote];
        if (bFreq) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(bFreq, audioTime);
          g.gain.setValueAtTime(0.001, audioTime);
          g.gain.linearRampToValueAtTime(0.085, audioTime + 0.01);
          g.gain.exponentialRampToValueAtTime(0.001, audioTime + state.beatSec * 0.78);
          osc.connect(g);
          g.connect(ctx.destination);
          trackAudioNode(osc);
          osc.start(audioTime);
          osc.stop(audioTime + state.beatSec * 0.8);
        }
      }

      // 5. Cute pentatonic marimba / pluck lead melody
      const playLead = isParty ? (stepInBar % 2 === 0 || stepInBar === 5) : (stepInBar % 2 === 0);
      if (playLead) {
        const melIdx = (Math.floor(stepIdx / 2) + (beatInBar === 3 && stepInBar === 5 ? 1 : 0)) % state.spec.melody.length;
        const mFreq = RHY_FREQ[state.spec.melody[melIdx]];
        if (mFreq) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = isParty ? "triangle" : "sine";
          osc.frequency.setValueAtTime(mFreq, audioTime);
          g.gain.setValueAtTime(0.001, audioTime);
          g.gain.linearRampToValueAtTime(isParty ? 0.095 : 0.08, audioTime + 0.008);
          g.gain.exponentialRampToValueAtTime(0.001, audioTime + 0.22);
          osc.connect(g);
          g.connect(ctx.destination);
          trackAudioNode(osc);
          osc.start(audioTime);
          osc.stop(audioTime + 0.24);
        }
      }
    } catch (e) {}
  }

  function pumpSynthScheduler() {
    if (!state.active || state.finished) return;
    const ctx = sound._ensureCtx ? sound._ensureCtx() : sound.ctx;
    if (!ctx || ctx.state !== "running") return;

    const nowSongSec = (performance.now() - state.songStartPerf) / 1000;
    const stepSec = state.beatSec / 2; // 8th-note steps
    const lookaheadSec = 0.16;
    const maxSteps = state.spec.totalBeats * 2;

    // Catch up if AudioContext resumed mid-song
    while (state.nextSynthStep < maxSteps) {
      const targetSongSec = RHY_LEAD_IN_SEC + state.nextSynthStep * stepSec;
      if (targetSongSec < nowSongSec - 0.05) {
        state.nextSynthStep += 1;
        continue;
      }
      if (targetSongSec > nowSongSec + lookaheadSec) break;
      const audioAt = ctx.currentTime + Math.max(0.005, targetSongSec - nowSongSec);
      scheduleSynthStep(state.nextSynthStep, audioAt);
      state.nextSynthStep += 1;
    }
  }

  function playHitFeedbackSfx(grade, lane) {
    if (sound.sfxMuted) return;
    if (grade === "MISS") {
      if (typeof sound.playLose === "function") sound.playLose();
      else sound.playTone(190, "sawtooth", 0.08, 0, 0.06);
      return;
    }
    const baseFreqs = [523.25, 659.25, 587.33, 783.99];
    const freq = baseFreqs[lane] || 523.25;
    if (grade === "PERFECT") {
      if (typeof sound.playScore === "function") sound.playScore();
      else {
        sound.playTone(freq, "sine", 0.09, 0, 0.11);
        sound.playTone(freq * 1.5, "triangle", 0.08, 0.02, 0.07);
      }
    } else if (grade === "GREAT") {
      if (typeof sound.playClick === "function") sound.playClick();
      else sound.playTone(freq, "triangle", 0.07, 0, 0.09);
    } else {
      sound.playTone(freq * 0.85, "sine", 0.06, 0, 0.07);
    }
  }

  function playerName(pid) {
    if (pid === 0) return tShort("噜噜", "Lulu");
    return state.vsAi ? tShort("水豚 AI", "Capy AI") : tShort("噜妹", "Lumei");
  }

  function canLocalHitLane(lane) {
    if (!state.active || state.finished) return false;
    const pid = lane < 2 ? 0 : 1;
    if (net.mode === "online") return net.role === pid;
    if (state.vsAi && pid === 1) return false;
    return true;
  }

  function getLaneGeometry(w, h) {
    const padX = 12;
    const centerGap = 14;
    const usableW = Math.max(120, w - padX * 2 - centerGap);
    const laneW = usableW / 4;
    const laneX = [
      padX + laneW * 0.5,
      padX + laneW * 1.5,
      padX + laneW * 2.5 + centerGap,
      padX + laneW * 3.5 + centerGap,
    ];
    const hitY = h - Math.max(38, Math.min(54, h * 0.14));
    const spawnY = 26;
    return { padX, centerGap, laneW, laneX, hitY, spawnY };
  }

  function spawnHitVisual(lane, grade, combo) {
    const now = performance.now();
    const colorMap = {
      PERFECT: "#ffca28",
      GREAT: "#66bb6a",
      GOOD: "#4fc3f7",
      MISS: "#ef5350",
    };
    const col = colorMap[grade] || "#ffca28";
    state.hitRings.push({ lane, col, born: now, dur: 380 });
    const label = grade === "PERFECT" && combo >= 10 ? `🔥 PERFECT ×${combo}` : grade === "MISS" ? "MISS" : `${grade}!`;
    state.popups.push({ lane, text: label, col, big: grade === "PERFECT", born: now, dur: 640 });

    if (grade !== "MISS") {
      const cnt = grade === "PERFECT" ? 12 : 7;
      for (let i = 0; i < cnt; i++) {
        const ang = (i / cnt) * Math.PI * 2 + Math.random() * 0.4;
        const spd = 1.6 + Math.random() * 2.8;
        state.sparks.push({
          lane,
          dx: 0,
          dy: 0,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.2,
          r: 2.5 + Math.random() * 3,
          col: i % 2 === 0 ? "#fffdf8" : col,
          born: now,
          life: 440 + Math.random() * 200,
        });
      }
    }
  }

  function flashPadDom(lane) {
    const pad = document.getElementById(`rhy-pad-${lane}`);
    if (!pad) return;
    pad.classList.add("rhy-hit");
    const tid = setTimeout(() => {
      state.padTimers = state.padTimers.filter((x) => x !== tid);
      const el = document.getElementById(`rhy-pad-${lane}`);
      if (el) el.classList.remove("rhy-hit");
    }, 110);
    state.padTimers.push(tid);
  }

  function applyJudgment(pid, lane, grade, noteKind = "orange", playAudio = true) {
    const ps = state.stats[pid];
    let basePts = 0;
    if (grade === "PERFECT") {
      ps.perfect += 1;
      ps.combo += 1;
      basePts = 100;
    } else if (grade === "GREAT") {
      ps.great += 1;
      ps.combo += 1;
      basePts = 65;
    } else if (grade === "GOOD") {
      ps.good += 1;
      ps.combo += 1;
      basePts = 35;
    } else {
      ps.miss += 1;
      ps.combo = 0;
      basePts = 0;
    }
    if (ps.combo > ps.maxCombo) ps.maxCombo = ps.combo;

    if (basePts > 0) {
      const mult = rhyComboMultiplier(ps.combo);
      const kindBonus = (RHY_NOTE_STYLE[noteKind] || RHY_NOTE_STYLE.orange).bonus;
      state.scores[pid] += Math.round(basePts * mult * kindBonus);
    }

    spawnHitVisual(lane, grade, ps.combo);
    if (playAudio) playHitFeedbackSfx(grade, lane);
    updateHud();
  }

  function handleLaneTap(lane, fromAuto = false) {
    if (!state.active || state.finished) return;
    if (!fromAuto && !canLocalHitLane(lane)) return;

    const pid = lane < 2 ? 0 : 1;
    state.laneFlash[lane] = performance.now();
    flashPadDom(lane);

    // Find closest unjudged note in this lane within ±200ms
    let bestNote = null;
    let bestAbs = Infinity;
    for (let i = 0; i < state.notes.length; i++) {
      const n = state.notes[i];
      if (n.judged || n.lane !== lane) continue;
      const diff = Math.abs(n.timeSec - state.songTimeSec);
      if (diff <= RHY_WIN_GOOD && diff < bestAbs) {
        bestAbs = diff;
        bestNote = n;
      }
      if (n.timeSec > state.songTimeSec + RHY_WIN_GOOD + 0.1) break;
    }

    if (!bestNote) {
      // Gentle dry drum click without penalizing score
      if (!fromAuto && !sound.sfxMuted) {
        sound.playTone(280 + lane * 45, "sine", 0.04, 0, 0.045);
      }
      return;
    }

    bestNote.judged = true;
    let grade = "GOOD";
    if (bestAbs <= RHY_WIN_PERFECT) grade = "PERFECT";
    else if (bestAbs <= RHY_WIN_GREAT) grade = "GREAT";
    bestNote.grade = grade;

    applyJudgment(pid, lane, grade, bestNote.kind, !fromAuto || pid === 0);
  }

  function stepGame(now) {
    if (!state.active || state.finished) return;
    state.songTimeSec = (now - state.songStartPerf) / 1000;

    for (let i = 0; i < state.notes.length; i++) {
      const n = state.notes[i];
      if (n.judged) continue;

      // Online opponent's lanes: auto-clear visually as notes cross hit line (actual score synced via telemetry)
      if (net.mode === "online" && n.player !== net.role) {
        if (state.songTimeSec >= n.timeSec) {
          n.judged = true;
          n.grade = "REMOTE";
          state.laneFlash[n.lane] = now;
          flashPadDom(n.lane);
        }
        continue;
      }

      // Local AI Rival for P2
      if (net.mode === "local" && state.vsAi && n.player === 1) {
        if (n.aiOffset < 1 && state.songTimeSec >= n.timeSec + n.aiOffset) {
          n.judged = true;
          const absOff = Math.abs(n.aiOffset);
          const grade = absOff <= RHY_WIN_PERFECT ? "PERFECT" : absOff <= RHY_WIN_GREAT ? "GREAT" : "GOOD";
          n.grade = grade;
          state.laneFlash[n.lane] = now;
          flashPadDom(n.lane);
          applyJudgment(1, n.lane, grade, n.kind, false);
          continue;
        }
      }

      // Missed past +200ms window
      if (state.songTimeSec > n.timeSec + RHY_WIN_GOOD) {
        n.judged = true;
        n.grade = "MISS";
        applyJudgment(n.player, n.lane, "MISS", n.kind, !(state.vsAi && n.player === 1));
      }
    }

    if (state.songTimeSec >= state.durationSec + 0.65) {
      finishSong();
    }
  }

  function drawScene(now) {
    if (!state.canvas || !state.ctx) return;
    const ctx = state.ctx;
    const w = state.canvas.clientWidth || 360;
    const h = state.canvas.clientHeight || 360;
    const { padX, centerGap, laneW, laneX, hitY, spawnY } = getLaneGeometry(w, h);
    const travelPx = hitY - spawnY;

    ctx.clearRect(0, 0, w, h);

    // 1. Warm Storybook Stage Backdrop + First-Wave bg_rhythm.webp + Fever Glows
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, "#381b0d");
    bgGrad.addColorStop(0.55, "#261108");
    bgGrad.addColorStop(1, "#190a04");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const bgRhy = getArcadeImg("bg_rhythm");
    if (bgRhy && bgRhy.complete && bgRhy.naturalWidth > 0) {
      const scale = Math.max(w / bgRhy.naturalWidth, h / bgRhy.naturalHeight);
      const dw = bgRhy.naturalWidth * scale;
      const dh = bgRhy.naturalHeight * scale;
      ctx.save();
      ctx.globalAlpha = 0.56;
      ctx.drawImage(bgRhy, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
      ctx.restore();
      const scrim = ctx.createLinearGradient(0, 0, 0, h);
      scrim.addColorStop(0, "rgba(30, 12, 5, 0.36)");
      scrim.addColorStop(0.65, "rgba(24, 10, 4, 0.48)");
      scrim.addColorStop(1, "rgba(18, 7, 3, 0.62)");
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, w, h);
    }

    // Per-player Fever Glow when combo >= 10
    [0, 1].forEach((pid) => {
      if (state.stats[pid].combo >= 10) {
        const halfX = pid === 0 ? padX : padX + laneW * 2 + centerGap;
        const halfW = laneW * 2;
        const pulse = 0.2 + 0.1 * Math.sin(now * 0.01);
        const fg = ctx.createLinearGradient(0, h, 0, 0);
        fg.addColorStop(0, pid === 0 ? `rgba(255, 179, 0, ${pulse + 0.18})` : `rgba(236, 64, 122, ${pulse + 0.18})`);
        fg.addColorStop(1, "rgba(255, 235, 59, 0)");
        ctx.fillStyle = fg;
        ctx.fillRect(halfX, 0, halfW, h);
      }
    });

    // 2. 4 Lane Tracks & Flash Columns
    for (let l = 0; l < 4; l++) {
      const lx = laneX[l] - laneW * 0.5;
      ctx.fillStyle = l % 2 === 0 ? "rgba(255, 248, 225, 0.045)" : "rgba(255, 248, 225, 0.085)";
      ctx.fillRect(lx + 2, 0, laneW - 4, h);

      // Subtle lane press light beam
      const flashAge = now - state.laneFlash[l];
      if (flashAge >= 0 && flashAge < 180) {
        const a = (1 - flashAge / 180) * 0.34;
        const beam = ctx.createLinearGradient(0, hitY + 20, 0, spawnY);
        beam.addColorStop(0, RHY_LANE_COLORS[l]);
        beam.addColorStop(1, "rgba(255,255,255,0)");
        ctx.save();
        ctx.globalAlpha = a;
        ctx.fillStyle = beam;
        ctx.fillRect(lx + 2, spawnY, laneW - 4, hitY - spawnY + 20);
        ctx.restore();
      }

      // Lane vertical separator lines
      ctx.strokeStyle = "rgba(255, 224, 178, 0.16)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, h);
      ctx.stroke();
    }

    // Center golden wooden divider separating P1 Lulu and P2 Lumei
    const midX = padX + laneW * 2 + centerGap * 0.5;
    ctx.strokeStyle = "rgba(255, 202, 40, 0.72)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(midX, 10);
    ctx.lineTo(midX, h - 8);
    ctx.stroke();

    // 3. Scrolling Beat Gridlines synchronized to BPM
    const firstVisibleBeat = Math.max(0, Math.floor((state.songTimeSec - RHY_LEAD_IN_SEC - 0.3) / state.beatSec));
    const lastVisibleBeat = Math.min(
      state.spec.totalBeats,
      Math.ceil((state.songTimeSec - RHY_LEAD_IN_SEC + RHY_TRAVEL_SEC) / state.beatSec)
    );
    for (let b = firstVisibleBeat; b <= lastVisibleBeat; b++) {
      const bTime = RHY_LEAD_IN_SEC + b * state.beatSec;
      const prog = 1 - (bTime - state.songTimeSec) / RHY_TRAVEL_SEC;
      if (prog < 0 || prog > 1.12) continue;
      const y = spawnY + prog * travelPx;
      ctx.strokeStyle = b % 4 === 0 ? "rgba(255, 213, 79, 0.3)" : "rgba(255, 248, 225, 0.1)";
      ctx.lineWidth = b % 4 === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + laneW * 2, y);
      ctx.moveTo(padX + laneW * 2 + centerGap, y);
      ctx.lineTo(w - padX, y);
      ctx.stroke();
    }

    // 4. Song Progress Bar at very top of highway
    const pct = Math.max(0, Math.min(1, state.songTimeSec / state.durationSec));
    ctx.fillStyle = "rgba(255, 248, 225, 0.16)";
    ctx.fillRect(padX, 7, w - padX * 2, 5);
    const progGrad = ctx.createLinearGradient(padX, 0, w - padX, 0);
    progGrad.addColorStop(0, "#ff8f00");
    progGrad.addColorStop(1, "#ec407a");
    ctx.fillStyle = progGrad;
    ctx.fillRect(padX, 7, (w - padX * 2) * pct, 5);

    // 5. Hit Zone Line & 4 Luminous Target Rings
    ctx.strokeStyle = "rgba(255, 235, 160, 0.62)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(padX, hitY);
    ctx.lineTo(padX + laneW * 2, hitY);
    ctx.moveTo(padX + laneW * 2 + centerGap, hitY);
    ctx.lineTo(w - padX, hitY);
    ctx.stroke();

    const beatPhase = Math.max(0, (state.songTimeSec - RHY_LEAD_IN_SEC) / state.beatSec) % 1;
    const beatPulse = Math.pow(1 - beatPhase, 3) * 3.5;
    const ringR = Math.max(13, Math.min(24, laneW * 0.34, h * 0.095));

    for (let l = 0; l < 4; l++) {
      const x = laneX[l];
      const pressed = now - state.laneFlash[l] < 110;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, hitY, ringR + (pressed ? 4 : beatPulse), 0, Math.PI * 2);
      ctx.fillStyle = pressed ? "rgba(255, 238, 170, 0.32)" : "rgba(42, 18, 5, 0.65)";
      ctx.fill();
      ctx.lineWidth = pressed ? 4 : 3;
      ctx.strokeStyle = RHY_LANE_COLORS[l];
      ctx.stroke();
      ctx.restore();
    }

    // 6. Falling Cute Citrus / Boba / Star Notes
    const noteR = Math.max(12, Math.min(21, laneW * 0.31, h * 0.088));
    for (let i = 0; i < state.notes.length; i++) {
      const n = state.notes[i];
      if (n.judged) continue;
      const dt = n.timeSec - state.songTimeSec;
      if (dt > RHY_TRAVEL_SEC) break;
      if (dt < -RHY_WIN_GOOD - 0.05) continue;

      const prog = 1 - dt / RHY_TRAVEL_SEC;
      const y = spawnY + prog * travelPx;
      const x = laneX[n.lane];
      const style = RHY_NOTE_STYLE[n.kind] || RHY_NOTE_STYLE.orange;
      const laneCol = RHY_LANE_COLORS[n.lane];

      ctx.save();
      if (dt < 0) {
        ctx.globalAlpha = Math.max(0, 1 + dt / (RHY_WIN_GOOD + 0.05));
      }
      // Glowing note disc
      const ng = ctx.createRadialGradient(x - noteR * 0.25, y - noteR * 0.25, 2, x, y, noteR);
      ng.addColorStop(0, "#fffdf8");
      ng.addColorStop(0.65, style.ring);
      ng.addColorStop(1, laneCol);
      ctx.beginPath();
      ctx.arc(x, y, noteR, 0, Math.PI * 2);
      ctx.fillStyle = ng;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#5c2e12";
      ctx.stroke();

      // Crisp Emoji Icon
      ctx.font = `${Math.round(noteR * 1.15)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(style.icon, x, y + 1);
      ctx.restore();
    }

    // 7. Expanding Hit Rings
    state.hitRings = state.hitRings.filter((r) => now - r.born < r.dur);
    for (const r of state.hitRings) {
      const p = (now - r.born) / r.dur;
      const curR = ringR + p * (ringR * 1.5);
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.9;
      ctx.strokeStyle = r.col;
      ctx.lineWidth = 4 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(laneX[r.lane], hitY, curR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 8. Hit Sparks
    state.sparks = state.sparks.filter((s) => now - s.born < s.life);
    for (const s of state.sparks) {
      s.dx += s.vx;
      s.dy += s.vy;
      s.vy += 0.1;
      const a = Math.max(0, 1 - (now - s.born) / s.life);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = s.col;
      ctx.beginPath();
      ctx.arc(laneX[s.lane] + s.dx, hitY + s.dy, s.r * a, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 9. Floating Judgment Popups
    state.popups = state.popups.filter((p) => now - p.born < p.dur);
    for (const p of state.popups) {
      const prog = (now - p.born) / p.dur;
      const popSc = prog < 0.18 ? 0.65 + (prog / 0.18) * 0.5 : 1.05;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(prog, 1.8));
      ctx.translate(laneX[p.lane], hitY - 24 - prog * 34);
      ctx.scale(popSc, popSc);
      ctx.font = p.big ? "900 13.5px sans-serif" : "900 12px sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#2b1306";
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.col;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }

    // 10. Big Combo Watermark on each player's half when combo >= 3
    [0, 1].forEach((pid) => {
      const c = state.stats[pid].combo;
      if (c >= 3) {
        const cx = pid === 0 ? padX + laneW : padX + laneW * 3 + centerGap;
        const cy = Math.max(54, h * 0.28);
        ctx.save();
        ctx.textAlign = "center";
        ctx.font = c >= 10 ? "900 26px sans-serif" : "900 20px sans-serif";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(42, 18, 5, 0.85)";
        const label = c >= 10 ? `🔥 ${c}` : `${c}`;
        ctx.strokeText(label, cx, cy);
        ctx.fillStyle = c >= 10 ? "#ffeb3b" : "#fff8e1";
        ctx.fillText(label, cx, cy);
        ctx.font = "900 10px sans-serif";
        ctx.fillStyle = c >= 10 ? "#ffca28" : "rgba(255, 248, 225, 0.8)";
        ctx.fillText(c >= 10 ? `FEVER ×${rhyComboMultiplier(c)}` : "COMBO", cx, cy + 14);
        ctx.restore();
      }
    });
  }

  function updateHud() {
    if (!state.active) return;
    [0, 1].forEach((pid) => {
      const card = document.getElementById(`rhy-card-${pid}`);
      if (!card) return;
      const ps = state.stats[pid];
      const acc = rhyCalcAccuracy(ps);
      card.classList.toggle("rhy-fever", ps.combo >= 10);
      card.querySelector("img").src = getSkinSrc(pid);
      card.querySelector(".rhy-p-name").textContent =
        pid === 0 ? `🧡 ${playerName(0)}` : `${state.vsAi ? "🤖" : "💖"} ${playerName(1)}`;
      card.querySelector(".rhy-p-score").textContent = String(state.scores[pid]);
      card.querySelector(".rhy-p-sub").textContent =
        `${ps.combo >= 10 ? "🔥" : "⚡"}${ps.combo} · ${acc}%`;
    });

    const remain = Math.max(0, Math.ceil(state.durationSec - state.songTimeSec));
    const mm = Math.floor(remain / 60);
    const ss = String(remain % 60).padStart(2, "0");
    const tName = document.getElementById("rhy-track-name");
    const tTime = document.getElementById("rhy-track-time");
    if (tName) tName.textContent = `${tShort(state.spec.zh, state.spec.vi)}`;
    if (tTime) tTime.textContent = `🎵 ${state.spec.bpm} BPM · ${mm}:${ss}`;

    const btnRestart = document.getElementById("rhy-btn-restart");
    const btnRules = document.getElementById("rhy-btn-rules");
    if (btnRestart) btnRestart.textContent = `🔄 ${t("重打本曲", "Chơi lại")}`;
    if (btnRules) btnRules.textContent = `📖 ${tShort("规则", "Luật")}`;
  }

  function sendTelemetry(final = false) {
    if (net.mode !== "online" || !state.active) return;
    const me = net.role === 1 ? 1 : 0;
    const ps = state.stats[me];
    net.send({
      gameType: "rhythm",
      eventType: final ? "RHY_FINISH" : "RHY_TICK",
      trackKey: state.trackKey,
      role: me,
      score: state.scores[me],
      stats: { ...ps },
    });
  }

  function finishSong() {
    if (state.finished) return;
    state.finished = true;
    clearLoops();
    sendTelemetry(true);
    updateHud();

    const s0 = state.scores[0];
    const s1 = state.scores[1];
    const winnerId = s0 > s1 ? 0 : s1 > s0 ? 1 : -1;
    const focusPid = net.mode === "online" ? (net.role === 1 ? 1 : 0) : winnerId >= 0 ? winnerId : 0;
    const focusStats = state.stats[focusPid];
    const maxCombo = Math.max(state.stats[0].maxCombo, state.stats[1].maxCombo);
    const accuracy = rhyCalcAccuracy(focusStats);
    const perfectCount = state.stats[0].perfect + state.stats[1].perfect;

    sound.playWin();

    ui.recordResult?.({
      game: "rhythm",
      winner: winnerId,
      scores: [...state.scores],
      isAi: state.vsAi,
      meta: {
        maxCombo,
        accuracy,
        perfectCount,
      },
    });

    const acc0 = rhyCalcAccuracy(state.stats[0]);
    const acc1 = rhyCalcAccuracy(state.stats[1]);
    const title =
      winnerId === -1
        ? t("🤝 默契满分！同分平局！", "🤝 Hòa điểm siêu ăn ý!")
        : t(`🏆 ${playerName(winnerId)} 赢得橘子节拍王！`, `🏆 ${playerName(winnerId)} thắng Đập Nhịp Quýt!`);

    const customEl = document.getElementById("modal-custom");
    if (customEl) {
      customEl.innerHTML = `
        <div class="duel-arena">
          <div class="duel-box">
            <img class="duel-avatar p0${winnerId === 0 ? " win" : ""}" src="${getSkinSrc(0)}" alt="Lulu" />
            <div class="duel-name">🧡 ${playerName(0)}</div>
            <div class="duel-die${winnerId === 0 ? " win" : ""}" style="font-size:20px;">${s0}</div>
            <div style="font-size:10px;font-weight:800;color:#8d4e2a;">🔥 ${state.stats[0].maxCombo} · 🎯 ${acc0}%</div>
            <div style="font-size:9.5px;font-weight:700;color:#6d4c41;">P:${state.stats[0].perfect} G:${state.stats[0].great} M:${state.stats[0].miss}</div>
          </div>
          <div class="duel-vs">🥁</div>
          <div class="duel-box">
            <img class="duel-avatar p1${winnerId === 1 ? " win" : ""}" src="${getSkinSrc(1)}" alt="Lumei" />
            <div class="duel-name">${state.vsAi ? "🤖" : "💖"} ${playerName(1)}</div>
            <div class="duel-die${winnerId === 1 ? " win" : ""}" style="font-size:20px;">${s1}</div>
            <div style="font-size:10px;font-weight:800;color:#8d4e2a;">🔥 ${state.stats[1].maxCombo} · 🎯 ${acc1}%</div>
            <div style="font-size:9.5px;font-weight:700;color:#6d4c41;">P:${state.stats[1].perfect} G:${state.stats[1].great} M:${state.stats[1].miss}</div>
          </div>
        </div>
        <div class="duel-result-banner">${t(state.spec.zh, state.spec.vi)} · ${state.spec.bpm} BPM</div>
      `;
    }

    ui.openModal({
      ribbon: t("🥁 橘子节拍大作战结算", "🥁 Kết Quả Đập Nhịp Quýt"),
      icon: "",
      title,
      desc: "",
      customHtmlReady: true,
      buttons: [
        {
          text: t("🔄 再打一遍", "🔄 Chơi lại"),
          cls: "m-btn-green",
          onClick: () => {
            ui.closeModal();
            startRun(state.trackKey, true);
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

  function resizeCanvas() {
    const wrap = document.getElementById("rhy-canvas-wrap");
    if (!wrap || !state.canvas || !state.ctx) return;
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(200, Math.floor(rect.width));
    const cssH = Math.max(120, Math.floor(rect.height));
    state.canvas.width = Math.round(cssW * dpr);
    state.canvas.height = Math.round(cssH * dpr);
    state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function mountDOM() {
    const stage = document.getElementById("arcade-stage");
    if (!stage) return;

    const p0Locked = net.mode === "online" && net.role !== 0;
    const p1Locked = (net.mode === "online" && net.role !== 1) || (net.mode === "local" && state.vsAi);

    stage.innerHTML = `
      <div class="rhy-header">
        <div id="rhy-card-0" class="rhy-player-card rhy-p0">
          <img src="${getSkinSrc(0)}" alt="Lulu" />
          <div class="rhy-p-info">
            <div class="rhy-p-top">
              <span class="rhy-p-name">🧡 ${playerName(0)}</span>
              <span class="rhy-p-score">0</span>
            </div>
            <div class="rhy-p-sub">⚡0 · 100%</div>
          </div>
        </div>

        <div class="rhy-track-pill">
          <div id="rhy-track-name" class="rhy-track-name">♨️ 温泉慢摇</div>
          <div id="rhy-track-time" class="rhy-track-time">🎵 105 BPM · 0:35</div>
        </div>

        <div id="rhy-card-1" class="rhy-player-card rhy-p1">
          <img src="${getSkinSrc(1)}" alt="Lumei" />
          <div class="rhy-p-info">
            <div class="rhy-p-top">
              <span class="rhy-p-name">💖 ${playerName(1)}</span>
              <span class="rhy-p-score">0</span>
            </div>
            <div class="rhy-p-sub">⚡0 · 100%</div>
          </div>
        </div>
      </div>

      <div class="rhy-stage-card">
        <div id="rhy-canvas-wrap" class="rhy-canvas-wrap">
          <canvas id="rhy-canvas" class="rhy-canvas"></canvas>
        </div>

        <div class="rhy-pads-row">
          <button type="button" id="rhy-pad-0" class="rhy-pad lane-0${p0Locked ? " rhy-pad-disabled" : ""}">
            <span class="rhy-pad-ico">🍊</span>
            <span class="rhy-pad-key">${RHY_LANE_KEYS[0]}</span>
            <span class="rhy-pad-role">🧡 P1</span>
          </button>
          <button type="button" id="rhy-pad-1" class="rhy-pad lane-1${p0Locked ? " rhy-pad-disabled" : ""}">
            <span class="rhy-pad-ico">🧋</span>
            <span class="rhy-pad-key">${RHY_LANE_KEYS[1]}</span>
            <span class="rhy-pad-role">🧡 P1</span>
          </button>

          <div class="rhy-pad-divider"></div>

          <button type="button" id="rhy-pad-2" class="rhy-pad lane-2${p1Locked ? " rhy-pad-disabled" : ""}">
            <span class="rhy-pad-ico">🍊</span>
            <span class="rhy-pad-key">${state.vsAi ? "AI" : RHY_LANE_KEYS[2]}</span>
            <span class="rhy-pad-role">${state.vsAi ? "🤖 AI" : "💖 P2"}</span>
          </button>
          <button type="button" id="rhy-pad-3" class="rhy-pad lane-3${p1Locked ? " rhy-pad-disabled" : ""}">
            <span class="rhy-pad-ico">🧋</span>
            <span class="rhy-pad-key">${state.vsAi ? "AI" : RHY_LANE_KEYS[3]}</span>
            <span class="rhy-pad-role">${state.vsAi ? "🤖 AI" : "💖 P2"}</span>
          </button>
        </div>
      </div>

      <div class="arc-footer">
        <button type="button" id="rhy-btn-restart" class="arc-btn m-btn-teal">🔄 重打本曲</button>
        <button type="button" id="rhy-btn-rules" class="arc-btn arc-btn-sm m-btn-gold">📖 规则</button>
        <button type="button" id="rhy-btn-chat" class="arc-btn arc-btn-sm m-btn-pink" aria-label="${t("双语快捷喊话", "Tin nhắn nhanh song ngữ")}">💬</button>
      </div>
    `;

    state.canvas = document.getElementById("rhy-canvas");
    state.ctx = state.canvas ? state.canvas.getContext("2d") : null;

    // Bind 4 drum pads (supports multi-touch simultaneous 2P tapping!)
    for (let l = 0; l < 4; l++) {
      const pad = document.getElementById(`rhy-pad-${l}`);
      if (!pad) continue;
      pad.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        sound.unlock();
        handleLaneTap(l, false);
      });
    }

    // Also allow tapping lower highway directly on canvas
    if (state.canvas) {
      state.canvas.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        sound.unlock();
        const rect = state.canvas.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        const { padX, centerGap, laneW } = getLaneGeometry(rect.width, rect.height);
        let lane = -1;
        if (x < padX + laneW) lane = 0;
        else if (x < padX + laneW * 2 + centerGap * 0.5) lane = 1;
        else if (x < padX + laneW * 3 + centerGap) lane = 2;
        else lane = 3;
        if (lane >= 0) handleLaneTap(lane, false);
      });
    }

    document.getElementById("rhy-btn-restart").onclick = () => {
      sound.unlock();
      startRun(state.trackKey, true);
    };
    document.getElementById("rhy-btn-rules").onclick = () => rhyOpenRulesModal(ui);
    document.getElementById("rhy-btn-chat").onclick = () => window.app?.openQuickChatModal();

    resizeCanvas();
    requestAnimationFrame(resizeCanvas);
  }

  function bindGlobalListeners() {
    unbindGlobalListeners();
    state.boundKeyDown = (ev) => {
      if (!state.active || state.finished || ev.repeat) return;
      const modal = document.getElementById("modal-backdrop");
      if (modal && !modal.classList.contains("hidden")) return;
      if (ev.code === "KeyA") {
        ev.preventDefault();
        sound.unlock();
        handleLaneTap(0, false);
      } else if (ev.code === "KeyS") {
        ev.preventDefault();
        sound.unlock();
        handleLaneTap(1, false);
      } else if (ev.code === "KeyK") {
        ev.preventDefault();
        sound.unlock();
        handleLaneTap(2, false);
      } else if (ev.code === "KeyL") {
        ev.preventDefault();
        sound.unlock();
        handleLaneTap(3, false);
      }
    };
    state.boundResize = () => {
      if (state.active) resizeCanvas();
    };
    state.boundOrientation = () => {
      if (state.active) {
        const tid = setTimeout(() => {
          state.padTimers = state.padTimers.filter((x) => x !== tid);
          if (state.active) resizeCanvas();
        }, 160);
        state.padTimers.push(tid);
      }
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

  function startRun(trackKey = state.trackKey, broadcast = false) {
    clearLoops();
    state.trackKey = trackKey === "party" ? "party" : "chill";
    const built = rhyBuildChart(state.trackKey);
    state.spec = built.spec;
    state.beatSec = built.beatSec;
    state.durationSec = built.durationSec;
    state.notes = built.notes;
    state.finished = false;
    state.nextSynthStep = 0;
    state.songTimeSec = 0;
    resetStats();

    // Switch dedicated chill (105 BPM) / party (132 BPM) BGM track on run start & track switch
    sound.playBgm(state.trackKey === "party" ? "rhythm_party" : "rhythm_chill");

    state.songStartPerf = performance.now();
    updateHud();

    if (broadcast && net.mode === "online") {
      net.send({
        gameType: "rhythm",
        eventType: "RHY_RESTART",
        trackKey: state.trackKey,
      });
    }

    let hudAccum = 0;
    let lastFrame = performance.now();
    const tick = (now) => {
      if (!state.active) return;
      const dt = Math.min(0.05, Math.max(0.004, (now - lastFrame) / 1000));
      lastFrame = now;
      stepGame(now);
      drawScene(now);
      hudAccum += dt;
      if (hudAccum >= 0.25) {
        hudAccum = 0;
        updateHud();
      }
      if (state.active && !state.finished) {
        state.rafId = requestAnimationFrame(tick);
      }
    };
    state.rafId = requestAnimationFrame(tick);
    state.synthTimer = setInterval(pumpSynthScheduler, 35);
    if (net.mode === "online") {
      state.syncTimer = setInterval(() => sendTelemetry(false), 380);
    }
  }

  function enter({ track = "chill", vsAi = false } = {}) {
    clearLoops();
    state.active = true;
    state.trackKey = track === "party" ? "party" : "chill";
    state.vsAi = net.mode === "online" ? false : !!vsAi;

    mountDOM();
    bindGlobalListeners();
    startRun(state.trackKey, false);

    if (net.mode === "online" && net.role === 0) {
      syncFull();
    }
  }

  function enterAsGuest() {
    enter({ track: "chill", vsAi: false });
  }

  function exit() {
    clearLoops();
    unbindGlobalListeners();
    state.active = false;
  }

  function syncFull() {
    if (net.mode !== "online" || !state.active) return;
    net.send({
      gameType: "rhythm",
      eventType: "SYNC_FULL",
      trackKey: state.trackKey,
    });
  }

  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "rhythm") return;

    if (data.eventType === "SYNC_FULL" || data.eventType === "RHY_RESTART") {
      ui.closeModal();
      const targetTrack = data.trackKey === "party" ? "party" : "chill";
      if (data.eventType === "RHY_RESTART" || targetTrack !== state.trackKey || state.songTimeSec > 1.5) {
        startRun(targetTrack, false);
      }
      return;
    }

    if (data.eventType === "RHY_TICK" || data.eventType === "RHY_FINISH") {
      const oppRole = data.role === 1 ? 1 : 0;
      if (oppRole === net.role) return;
      state.scores[oppRole] = Number(data.score) || 0;
      if (data.stats) {
        state.stats[oppRole] = {
          combo: Number(data.stats.combo) || 0,
          maxCombo: Number(data.stats.maxCombo) || 0,
          perfect: Number(data.stats.perfect) || 0,
          great: Number(data.stats.great) || 0,
          good: Number(data.stats.good) || 0,
          miss: Number(data.stats.miss) || 0,
        };
      }
      if (data.eventType === "RHY_FINISH") {
        state.oppFinished = true;
      }
      updateHud();
    }
  }

  return {
    state,
    enter,
    enterAsGuest,
    exit,
    render: updateHud,
    syncFull,
    handleRemoteMessage,
  };
}
