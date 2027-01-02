// Capybara Orange Rhythm Tap (🥁 橘子节拍大作战 • Đập Nhịp Quýt — Wave 2 FX + Offscreen Sprite Engine)
// Same-screen 2P 4-lane rhythm battle (2 lanes Lulu P1 + 2 lanes Lumei P2), AI Rival, Online Race,
// Pre-baked Offscreen Note Sprites & Stage Cache, BPM Beat Pulse, 4-Tier Judge FX, Fever Flame & Non-Blocking Sync Queue!
import { t, tShort, prefersReducedMotion } from "../i18n.js?v=22";
import { createAnimationSyncQueue } from "../core/sync_queue.js?v=22";
import { sound } from "../audio.js?v=22";
import { net } from "../network.js?v=22";
import { getSkinSrc, getArcadeImg } from "../skins.js?v=22";
import {
  celebrateVictory,
  showUnifiedSettlement,
  dismissUnifiedSettlement,
  spawnFloatingBadge,
} from "../fx.js?v=22";

const RHY_WIN_PERFECT = 0.07;  // ±70ms -> +100
const RHY_WIN_GREAT   = 0.135; // ±135ms -> +65
const RHY_WIN_GOOD    = 0.2;   // ±200ms -> +35
const RHY_TRAVEL_SEC  = 1.65;  // Note visibility window before hit line
const RHY_LEAD_IN_SEC = 1.8;   // Brief lead-in before first beat arrives

const RHY_LANE_COLORS = ["#ff8f00", "#ffb300", "#ec407a", "#ab47bc"];
const RHY_LANE_KEYS   = ["A", "S", "K", "L"];
const RHY_NOTE_KINDS  = ["orange", "boba", "star"];
const RHY_NOTE_STYLE  = {
  orange: { icon: "🍊", ring: "#ffca28", bonus: 1.0 },
  boba:   { icon: "🧋", ring: "#f48fb1", bonus: 1.0 },
  star:   { icon: "⭐", ring: "#fff176", bonus: 1.2 },
};

const RHY_MAX_RINGS    = 24;
const RHY_MAX_SPARKS   = 72;
const RHY_MAX_POPUPS   = 16;
const RHY_MAX_SLASHES  = 12;
const RHY_MAX_EMBERS   = 28;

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

function rhyCalcGrade(ps, acc = rhyCalcAccuracy(ps)) {
  if (acc >= 93) return "S";
  if (acc >= 82) return "A";
  if (acc >= 68) return "B";
  return "C";
}

function rhyComboTier(combo) {
  if (combo >= 20) return 3;
  if (combo >= 10) return 2;
  if (combo >= 5) return 1;
  return 0;
}

function rhyCompactInPlace(arr, now, isAlive) {
  let write = 0;
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (isAlive(item, now)) arr[write++] = item;
  }
  arr.length = write;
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
  const syncQueue = createAnimationSyncQueue({ maxQueue: 24, maxSeen: 200 });

  const state = {
    active: false,
    sessionGen: 0,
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

    // Visual FX state
    laneFlash: [0, 0, 0, 0],
    laneShake: [0, 0, 0, 0],
    feverTier: [0, 0],
    feverAlpha: [0, 0],
    comboBumpAt: [0, 0],
    hitRings: [],
    popups: [],
    sparks: [],
    missSlashes: [],
    feverEmbers: [],
    emberAccum: [0, 0],

    // Viewport geometry cached on resize (no layout reads inside rAF)
    viewW: 360,
    viewH: 320,
    dpr: 1,
    geom: null,

    // Audio & loops
    activeNodes: new Set(),
    padTimerIds: [null, null, null, null],
    miscTimers: new Set(),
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

  // Offscreen Pre-baked Caches (eliminate per-frame gradients, bg rescaling & emoji rasterization)
  let stageBgCache = null; // { w, h, dpr, hasImg, canvas }
  let gradCache = null;    // { w, h, progGrad, beatFloorGrad, laneBeamGrads, laneCoreGrad, feverGrads, maxFeverGrads }
  const noteSpriteCache = {
    key: "",
    drawSize: 0,
    halfSize: 0,
    sprites: Object.create(null),
  };
  const starSpriteCache = {
    dpr: 0,
    size: 20,
    sprites: Object.create(null),
  };
  const emojiIconCache = {
    dpr: 0,
    size: 28,
    sprites: Object.create(null),
  };
  const popupSpriteCache = {
    dpr: 0,
    sprites: Object.create(null),
    count: 0,
  };

  // Cached DOM references & incremental HUD diff snapshot (zero unconditional img.src / DOM thrashing)
  const dom = {
    stage: null,
    stageCard: null,
    canvasWrap: null,
    canvas: null,
    cards: [null, null],
    imgs: [null, null],
    names: [null, null],
    scores: [null, null],
    subs: [null, null],
    pads: [null, null, null, null],
    trackName: null,
    trackTime: null,
    beatDots: [],
    btnRestart: null,
    btnRules: null,
    btnChat: null,
  };

  const hudCache = {
    src: ["", ""],
    name: ["", ""],
    score: ["", ""],
    sub: ["", ""],
    tier: [-1, -1],
    stageTier: -1,
    trackName: "",
    trackTime: "",
    beat4: -1,
    btnRestart: "",
    btnRules: "",
    btnChatAria: "",
  };

  function resetHudCache() {
    hudCache.src[0] = "";
    hudCache.src[1] = "";
    hudCache.name[0] = "";
    hudCache.name[1] = "";
    hudCache.score[0] = "";
    hudCache.score[1] = "";
    hudCache.sub[0] = "";
    hudCache.sub[1] = "";
    hudCache.tier[0] = -1;
    hudCache.tier[1] = -1;
    hudCache.stageTier = -1;
    hudCache.trackName = "";
    hudCache.trackTime = "";
    hudCache.beat4 = -1;
    hudCache.btnRestart = "";
    hudCache.btnRules = "";
    hudCache.btnChatAria = "";
  }

  function resetDomCache() {
    dom.stage = null;
    dom.stageCard = null;
    dom.canvasWrap = null;
    dom.canvas = null;
    dom.cards[0] = null;
    dom.cards[1] = null;
    dom.imgs[0] = null;
    dom.imgs[1] = null;
    dom.names[0] = null;
    dom.names[1] = null;
    dom.scores[0] = null;
    dom.scores[1] = null;
    dom.subs[0] = null;
    dom.subs[1] = null;
    for (let l = 0; l < 4; l++) dom.pads[l] = null;
    dom.trackName = null;
    dom.trackTime = null;
    dom.beatDots = [];
    dom.btnRestart = null;
    dom.btnRules = null;
    dom.btnChat = null;
    resetHudCache();
  }

  function clearOffscreenCaches() {
    stageBgCache = null;
    gradCache = null;
    noteSpriteCache.key = "";
    noteSpriteCache.sprites = Object.create(null);
    starSpriteCache.dpr = 0;
    starSpriteCache.sprites = Object.create(null);
    emojiIconCache.dpr = 0;
    emojiIconCache.sprites = Object.create(null);
    popupSpriteCache.dpr = 0;
    popupSpriteCache.sprites = Object.create(null);
    popupSpriteCache.count = 0;
  }

  function scheduleMiscTimer(fn, ms) {
    const tid = setTimeout(() => {
      state.miscTimers.delete(tid);
      fn();
    }, ms);
    state.miscTimers.add(tid);
    return tid;
  }

  function resetStats() {
    state.scores = [0, 0];
    state.stats = [
      { combo: 0, maxCombo: 0, perfect: 0, great: 0, good: 0, miss: 0 },
      { combo: 0, maxCombo: 0, perfect: 0, great: 0, good: 0, miss: 0 },
    ];
    state.oppFinished = false;
    state.laneFlash = [0, 0, 0, 0];
    state.laneShake = [0, 0, 0, 0];
    state.feverTier = [0, 0];
    state.feverAlpha = [0, 0];
    state.comboBumpAt = [0, 0];
    state.hitRings = [];
    state.popups = [];
    state.sparks = [];
    state.missSlashes = [];
    state.feverEmbers = [];
    state.emberAccum = [0, 0];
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
    for (let l = 0; l < 4; l++) {
      if (state.padTimerIds[l]) {
        clearTimeout(state.padTimerIds[l]);
        state.padTimerIds[l] = null;
      }
    }
    state.miscTimers.forEach((id) => clearTimeout(id));
    state.miscTimers.clear();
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

  function playHitFeedbackSfx(grade, lane, combo = 1) {
    if (sound.sfxMuted || sound.sfxOn === false) return;
    const gLower = String(grade || "miss").toLowerCase();
    if (typeof sound.playRhythmJudge === "function") {
      sound.playRhythmJudge(gLower, Math.max(1, combo || 1), lane);
      return;
    }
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
    const ringR = Math.max(13, Math.min(24, laneW * 0.34, h * 0.095));
    const noteR = Math.max(12, Math.min(21, laneW * 0.31, h * 0.088));
    return { padX, centerGap, laneW, laneX, hitY, spawnY, ringR, noteR };
  }

  // Pre-bake 12 offscreen note sprites (4 lanes x 3 note kinds) so hot loop uses drawImage only
  function ensureNoteSpriteCache(noteR, dpr) {
    const rInt = Math.max(10, Math.round(noteR));
    const key = `${rInt}@${dpr}`;
    if (noteSpriteCache.key === key) return noteSpriteCache;

    const pad = 6;
    const drawSize = (rInt + pad) * 2;
    const half = drawSize * 0.5;
    const sprites = Object.create(null);

    if (typeof document !== "undefined") {
      for (let l = 0; l < 4; l++) {
        const laneCol = RHY_LANE_COLORS[l];
        for (let k = 0; k < RHY_NOTE_KINDS.length; k++) {
          const kind = RHY_NOTE_KINDS[k];
          const style = RHY_NOTE_STYLE[kind];
          const off = document.createElement("canvas");
          off.width = Math.ceil(drawSize * dpr);
          off.height = Math.ceil(drawSize * dpr);
          const octx = off.getContext("2d");
          if (octx) {
            octx.setTransform(dpr, 0, 0, dpr, 0, 0);

            // Soft layered outer halo (no blur filter needed)
            octx.save();
            octx.globalAlpha = kind === "star" ? 0.32 : 0.2;
            octx.fillStyle = style.ring;
            octx.beginPath();
            octx.arc(half, half, rInt + 4.2, 0, Math.PI * 2);
            octx.fill();
            octx.globalAlpha = kind === "star" ? 0.42 : 0.26;
            octx.beginPath();
            octx.arc(half, half, rInt + 2, 0, Math.PI * 2);
            octx.fill();
            octx.restore();

            // Glossy radial disc baked once
            const ng = octx.createRadialGradient(
              half - rInt * 0.25,
              half - rInt * 0.25,
              2,
              half,
              half,
              rInt
            );
            ng.addColorStop(0, "#fffdf8");
            ng.addColorStop(0.65, style.ring);
            ng.addColorStop(1, laneCol);
            octx.beginPath();
            octx.arc(half, half, rInt, 0, Math.PI * 2);
            octx.fillStyle = ng;
            octx.fill();

            // Upper-left glossy specular crescent
            octx.save();
            octx.globalAlpha = 0.42;
            octx.fillStyle = "#ffffff";
            octx.beginPath();
            octx.ellipse(
              half - rInt * 0.28,
              half - rInt * 0.34,
              rInt * 0.34,
              rInt * 0.18,
              -0.55,
              0,
              Math.PI * 2
            );
            octx.fill();
            octx.restore();

            // Crisp warm rim & star accent ring
            octx.lineWidth = 2.4;
            octx.strokeStyle = "#5c2e12";
            octx.beginPath();
            octx.arc(half, half, rInt, 0, Math.PI * 2);
            octx.stroke();

            if (kind === "star") {
              octx.lineWidth = 1.4;
              octx.strokeStyle = "rgba(255, 253, 231, 0.85)";
              octx.beginPath();
              octx.arc(half, half, rInt - 2.4, 0, Math.PI * 2);
              octx.stroke();
            }

            // Crisp Emoji baked once into offscreen bitmap
            octx.font = `${Math.round(rInt * 1.15)}px sans-serif`;
            octx.textAlign = "center";
            octx.textBaseline = "middle";
            octx.fillText(style.icon, half, half + 1);
          }
          sprites[`${l}_${kind}`] = off;
        }
      }
    }

    noteSpriteCache.key = key;
    noteSpriteCache.drawSize = drawSize;
    noteSpriteCache.halfSize = half;
    noteSpriteCache.sprites = sprites;
    return noteSpriteCache;
  }

  // Pre-bake 4-point star sprites for fast radiant particle rendering
  function ensureStarSpriteCache(dpr) {
    if (starSpriteCache.dpr === dpr) return starSpriteCache;
    const size = 20;
    const half = size * 0.5;
    const palette = {
      gold: ["#fffef2", "#ffca28"],
      iris: ["#fff5fd", "#f48fb1"],
      cyan: ["#f0fdff", "#80deea"],
      emerald: ["#f0fff4", "#69f0ae"],
      sky: ["#f0faff", "#4fc3f7"],
      ember: ["#fffde7", "#ff9100"],
      violet: ["#fdf4ff", "#ce93d8"],
    };
    const sprites = Object.create(null);

    if (typeof document !== "undefined") {
      Object.keys(palette).forEach((name) => {
        const [coreCol, outerCol] = palette[name];
        const off = document.createElement("canvas");
        off.width = Math.ceil(size * dpr);
        off.height = Math.ceil(size * dpr);
        const octx = off.getContext("2d");
        if (octx) {
          octx.setTransform(dpr, 0, 0, dpr, 0, 0);
          // Outer soft halo
          octx.globalAlpha = 0.28;
          octx.fillStyle = outerCol;
          octx.beginPath();
          octx.arc(half, half, 7.5, 0, Math.PI * 2);
          octx.fill();

          // 4-point star rays
          octx.globalAlpha = 1;
          octx.fillStyle = outerCol;
          octx.beginPath();
          const outerR = 8.5;
          const innerR = 2.4;
          for (let i = 0; i < 8; i++) {
            const ang = (i * Math.PI) / 4;
            const rr = i % 2 === 0 ? outerR : innerR;
            const px = half + Math.cos(ang) * rr;
            const py = half + Math.sin(ang) * rr;
            if (i === 0) octx.moveTo(px, py);
            else octx.lineTo(px, py);
          }
          octx.closePath();
          octx.fill();

          // Bright center core
          octx.fillStyle = coreCol;
          octx.beginPath();
          octx.arc(half, half, 2.3, 0, Math.PI * 2);
          octx.fill();
        }
        sprites[name] = off;
      });
    }

    starSpriteCache.dpr = dpr;
    starSpriteCache.size = size;
    starSpriteCache.sprites = sprites;
    return starSpriteCache;
  }

  // Pre-bake 🔥 & ⚡ emoji icons once so combo HUD never triggers per-frame DirectWrite emoji rasterization
  function ensureEmojiIconCache(dpr) {
    if (emojiIconCache.dpr === dpr) return emojiIconCache;
    const size = 28;
    const half = size * 0.5;
    const icons = { fire: "🔥", bolt: "⚡" };
    const sprites = Object.create(null);

    if (typeof document !== "undefined") {
      Object.keys(icons).forEach((name) => {
        const off = document.createElement("canvas");
        off.width = Math.ceil(size * dpr);
        off.height = Math.ceil(size * dpr);
        const octx = off.getContext("2d");
        if (octx) {
          octx.setTransform(dpr, 0, 0, dpr, 0, 0);
          octx.font = "900 20px sans-serif";
          octx.textAlign = "center";
          octx.textBaseline = "middle";
          octx.fillText(icons[name], half, half + 1);
        }
        sprites[name] = off;
      });
    }

    emojiIconCache.dpr = dpr;
    emojiIconCache.size = size;
    emojiIconCache.sprites = sprites;
    return emojiIconCache;
  }

  // Pre-bake bilingual judgment popup labels (with emoji + stroke + fill) once per DPR so drawScene uses drawImage only
  function getPopupSprite(text, col, strokeCol, big, dpr) {
    if (popupSpriteCache.dpr !== dpr) {
      popupSpriteCache.dpr = dpr;
      popupSpriteCache.sprites = Object.create(null);
      popupSpriteCache.count = 0;
    }
    const key = `${text}|${col}|${strokeCol}|${big ? 1 : 0}`;
    if (popupSpriteCache.sprites[key]) return popupSpriteCache.sprites[key];
    if (typeof document === "undefined") return null;

    if (popupSpriteCache.count >= 24) {
      popupSpriteCache.sprites = Object.create(null);
      popupSpriteCache.count = 0;
    }

    const font = big ? "900 13.5px sans-serif" : "900 12px sans-serif";
    const off = document.createElement("canvas");
    const tmpCtx = off.getContext("2d");
    let textW = 96;
    if (tmpCtx) {
      tmpCtx.font = font;
      textW = Math.ceil(tmpCtx.measureText(text).width);
    }
    const cssW = Math.max(56, textW + 16);
    const cssH = big ? 28 : 24;
    off.width = Math.ceil(cssW * dpr);
    off.height = Math.ceil(cssH * dpr);
    const octx = off.getContext("2d");
    if (octx) {
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.font = font;
      octx.textAlign = "center";
      octx.textBaseline = "middle";
      octx.lineJoin = "round";
      octx.lineWidth = 3.6;
      octx.strokeStyle = strokeCol || "#2b1306";
      octx.strokeText(text, cssW * 0.5, cssH * 0.5);
      octx.fillStyle = col;
      octx.fillText(text, cssW * 0.5, cssH * 0.5);
    }

    const entry = { canvas: off, w: cssW, h: cssH, halfW: cssW * 0.5, halfH: cssH * 0.5 };
    popupSpriteCache.sprites[key] = entry;
    popupSpriteCache.count += 1;
    return entry;
  }

  function prewarmPopupSprites(dpr) {
    getPopupSprite(tShort("✨ PERFECT", "✨ HOÀN HẢO"), "#ffe066", "#341404", true, dpr);
    getPopupSprite(tShort("🌟 GREAT", "🌟 TUYỆT VỜI"), "#69f0ae", "#0c3318", false, dpr);
    getPopupSprite(tShort("👍 GOOD", "👍 TỐT"), "#81d4fa", "#0a2a42", false, dpr);
    getPopupSprite(tShort("💨 MISS", "💨 TRƯỢT"), "#ff8a80", "#3b1111", false, dpr);
  }

  // Pre-bake static stage backdrop + bg_rhythm + scrim + lane rails + center divider
  function ensureStageBgCache(w, h, dpr, geom) {
    const bgRhy = getArcadeImg("bg_rhythm");
    const bgReady = !!(bgRhy && bgRhy.complete && bgRhy.naturalWidth > 0);
    if (
      stageBgCache &&
      stageBgCache.w === w &&
      stageBgCache.h === h &&
      stageBgCache.dpr === dpr &&
      stageBgCache.hasImg === bgReady
    ) {
      return stageBgCache;
    }

    if (typeof document === "undefined") return null;
    const off = document.createElement("canvas");
    off.width = Math.ceil(w * dpr);
    off.height = Math.ceil(h * dpr);
    const bctx = off.getContext("2d");
    if (bctx) {
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const bgGrad = bctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, "#381b0d");
      bgGrad.addColorStop(0.55, "#261108");
      bgGrad.addColorStop(1, "#190a04");
      bctx.fillStyle = bgGrad;
      bctx.fillRect(0, 0, w, h);

      if (bgReady) {
        const scale = Math.max(w / bgRhy.naturalWidth, h / bgRhy.naturalHeight);
        const dw = bgRhy.naturalWidth * scale;
        const dh = bgRhy.naturalHeight * scale;
        bctx.save();
        bctx.globalAlpha = 0.56;
        bctx.drawImage(bgRhy, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
        bctx.restore();
        const scrim = bctx.createLinearGradient(0, 0, 0, h);
        scrim.addColorStop(0, "rgba(30, 12, 5, 0.36)");
        scrim.addColorStop(0.65, "rgba(24, 10, 4, 0.48)");
        scrim.addColorStop(1, "rgba(18, 7, 3, 0.62)");
        bctx.fillStyle = scrim;
        bctx.fillRect(0, 0, w, h);
      }

      const { padX, centerGap, laneW, laneX } = geom;
      for (let l = 0; l < 4; l++) {
        const lx = laneX[l] - laneW * 0.5;
        bctx.fillStyle = l % 2 === 0 ? "rgba(255, 248, 225, 0.045)" : "rgba(255, 248, 225, 0.085)";
        bctx.fillRect(lx + 2, 0, laneW - 4, h);
        bctx.strokeStyle = "rgba(255, 224, 178, 0.16)";
        bctx.lineWidth = 1;
        bctx.beginPath();
        bctx.moveTo(lx, 0);
        bctx.lineTo(lx, h);
        bctx.stroke();
      }

      // Center golden wooden divider separating P1 Lulu and P2 Lumei
      const midX = padX + laneW * 2 + centerGap * 0.5;
      bctx.strokeStyle = "rgba(255, 202, 40, 0.72)";
      bctx.lineWidth = 3;
      bctx.beginPath();
      bctx.moveTo(midX, 10);
      bctx.lineTo(midX, h - 8);
      bctx.stroke();
    }

    stageBgCache = { w, h, dpr, hasImg: bgReady, canvas: off };
    return stageBgCache;
  }

  // Pre-build dynamic linear gradients on resize so drawScene creates 0 gradients per frame
  function ensureGradCache(ctx, w, h, geom) {
    if (gradCache && gradCache.w === w && gradCache.h === h) return gradCache;
    const { padX, hitY, spawnY } = geom;

    const progGrad = ctx.createLinearGradient(padX, 0, w - padX, 0);
    progGrad.addColorStop(0, "#ff8f00");
    progGrad.addColorStop(0.5, "#ffca28");
    progGrad.addColorStop(1, "#ec407a");

    const beatFloorGrad = ctx.createLinearGradient(0, h, 0, Math.max(0, hitY - 90));
    beatFloorGrad.addColorStop(0, "rgba(255, 202, 40, 0.55)");
    beatFloorGrad.addColorStop(0.45, "rgba(255, 167, 38, 0.22)");
    beatFloorGrad.addColorStop(1, "rgba(255, 202, 40, 0)");

    const laneBeamGrads = RHY_LANE_COLORS.map((col) => {
      const g = ctx.createLinearGradient(0, hitY + 20, 0, spawnY);
      g.addColorStop(0, col);
      g.addColorStop(0.45, col);
      g.addColorStop(1, "rgba(255, 255, 255, 0)");
      return g;
    });

    const laneCoreGrad = ctx.createLinearGradient(0, hitY + 14, 0, spawnY + 20);
    laneCoreGrad.addColorStop(0, "rgba(255, 253, 231, 0.92)");
    laneCoreGrad.addColorStop(0.4, "rgba(255, 245, 157, 0.35)");
    laneCoreGrad.addColorStop(1, "rgba(255, 255, 255, 0)");

    const fever0 = ctx.createLinearGradient(0, h, 0, 0);
    fever0.addColorStop(0, "rgba(255, 152, 0, 0.52)");
    fever0.addColorStop(0.5, "rgba(255, 202, 40, 0.22)");
    fever0.addColorStop(1, "rgba(255, 235, 59, 0)");

    const fever1 = ctx.createLinearGradient(0, h, 0, 0);
    fever1.addColorStop(0, "rgba(236, 64, 122, 0.52)");
    fever1.addColorStop(0.5, "rgba(255, 167, 38, 0.22)");
    fever1.addColorStop(1, "rgba(255, 235, 59, 0)");

    const maxFever0 = ctx.createLinearGradient(0, h, 0, 0);
    maxFever0.addColorStop(0, "rgba(171, 71, 188, 0.56)");
    maxFever0.addColorStop(0.45, "rgba(255, 193, 7, 0.34)");
    maxFever0.addColorStop(1, "rgba(128, 222, 234, 0)");

    const maxFever1 = ctx.createLinearGradient(0, h, 0, 0);
    maxFever1.addColorStop(0, "rgba(186, 104, 200, 0.56)");
    maxFever1.addColorStop(0.45, "rgba(255, 179, 0, 0.34)");
    maxFever1.addColorStop(1, "rgba(244, 143, 177, 0)");

    gradCache = {
      w,
      h,
      progGrad,
      beatFloorGrad,
      laneBeamGrads,
      laneCoreGrad,
      feverGrads: [fever0, fever1],
      maxFeverGrads: [maxFever0, maxFever1],
    };
    return gradCache;
  }

  function handleFeverTransition(pid, prevTier, nextTier, playAudio) {
    state.feverTier[pid] = nextTier;
    if (nextTier === prevTier) return;

    const host = dom.canvasWrap || dom.stageCard || dom.stage;
    const xPct = pid === 0 ? "26%" : "74%";

    if (prevTier < 2 && nextTier === 2) {
      if (playAudio && typeof sound.playRhythmFever === "function") {
        sound.playRhythmFever(true);
      }
      if (host) {
        spawnFloatingBadge(host, {
          x: xPct,
          y: "26%",
          text: t("🔥 FEVER 狂热!", "🔥 BÙNG CHÁY!"),
          color: "#ff8f00",
          scale: 1.06,
        });
      }
    } else if (prevTier < 3 && nextTier === 3) {
      if (playAudio && typeof sound.playRhythmFever === "function") {
        sound.playRhythmFever(true);
      }
      if (host) {
        const mult = rhyComboMultiplier(state.stats[pid].combo);
        spawnFloatingBadge(host, {
          x: xPct,
          y: "23%",
          text: t(`⚡ MAX FEVER ×${mult}!`, `⚡ MAX FEVER ×${mult}!`),
          color: "#ab47bc",
          scale: 1.12,
        });
      }
    } else if (prevTier >= 2 && nextTier < 2) {
      if (playAudio && typeof sound.playRhythmFever === "function") {
        sound.playRhythmFever(false);
      }
    }
  }

  function spawnHitVisual(lane, grade, combo) {
    const now = performance.now();
    const reduced = prefersReducedMotion();

    // Grade-specific rings, particles & bilingual labels
    if (grade === "PERFECT") {
      // Double iridescent golden shockwave rings
      if (state.hitRings.length >= RHY_MAX_RINGS - 1) state.hitRings.splice(0, 2);
      state.hitRings.push(
        { lane, col: "#ffca28", born: now, delay: 0, dur: 410, maxScale: 2.75, width: 4.5, innerFlash: true },
        { lane, col: "#f48fb1", altCol: "#80deea", born: now, delay: 45, dur: 440, maxScale: 2.35, width: 3.2, innerFlash: false }
      );

      const label = tShort("✨ PERFECT", "✨ HOÀN HẢO");
      if (state.popups.length >= RHY_MAX_POPUPS) state.popups.shift();
      state.popups.push({
        lane,
        text: label,
        comboTag: combo >= 10 ? `×${combo}` : "",
        col: "#ffe066",
        strokeCol: "#341404",
        grade: "PERFECT",
        big: true,
        born: now,
        dur: 680,
      });

      const sparkCap = reduced ? 20 : RHY_MAX_SPARKS;
      const cnt = reduced ? 4 : 12;
      const starKinds = ["gold", "iris", "cyan", "gold"];
      for (let i = 0; i < cnt; i++) {
        if (state.sparks.length >= sparkCap) state.sparks.shift();
        const ang = (i / cnt) * Math.PI * 2 + Math.random() * 0.32;
        const spd = 2.0 + Math.random() * 3.1;
        state.sparks.push({
          lane,
          dx: 0,
          dy: 0,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.5,
          size: 7.5 + Math.random() * 5.5,
          kind: starKinds[i % starKinds.length],
          shape: "star",
          born: now,
          life: 470 + Math.random() * 200,
        });
      }
      return;
    }

    if (grade === "GREAT") {
      if (state.hitRings.length >= RHY_MAX_RINGS) state.hitRings.shift();
      state.hitRings.push({
        lane,
        col: "#69f0ae",
        born: now,
        delay: 0,
        dur: 360,
        maxScale: 2.2,
        width: 3.8,
        innerFlash: false,
      });

      if (state.popups.length >= RHY_MAX_POPUPS) state.popups.shift();
      state.popups.push({
        lane,
        text: tShort("🌟 GREAT", "🌟 TUYỆT VỜI"),
        col: "#69f0ae",
        strokeCol: "#0c3318",
        grade: "GREAT",
        big: false,
        born: now,
        dur: 620,
      });

      const sparkCap = reduced ? 20 : RHY_MAX_SPARKS;
      const cnt = reduced ? 3 : 8;
      for (let i = 0; i < cnt; i++) {
        if (state.sparks.length >= sparkCap) state.sparks.shift();
        const ang = (i / cnt) * Math.PI * 2 + Math.random() * 0.4;
        const spd = 1.5 + Math.random() * 2.4;
        state.sparks.push({
          lane,
          dx: 0,
          dy: 0,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.1,
          size: i % 2 === 0 ? 6.5 : 3.2,
          kind: "emerald",
          col: i % 2 === 0 ? "#b9f6ca" : "#66bb6a",
          shape: i % 2 === 0 ? "star" : "dot",
          born: now,
          life: 400 + Math.random() * 170,
        });
      }
      return;
    }

    if (grade === "GOOD") {
      if (state.hitRings.length >= RHY_MAX_RINGS) state.hitRings.shift();
      state.hitRings.push({
        lane,
        col: "#4fc3f7",
        born: now,
        delay: 0,
        dur: 320,
        maxScale: 1.82,
        width: 2.8,
        innerFlash: false,
      });

      if (state.popups.length >= RHY_MAX_POPUPS) state.popups.shift();
      state.popups.push({
        lane,
        text: tShort("👍 GOOD", "👍 TỐT"),
        col: "#81d4fa",
        strokeCol: "#0a2a42",
        grade: "GOOD",
        big: false,
        born: now,
        dur: 560,
      });

      if (!reduced) {
        for (let i = 0; i < 4; i++) {
          if (state.sparks.length >= RHY_MAX_SPARKS) state.sparks.shift();
          const ang = (i / 4) * Math.PI * 2 + 0.4;
          const spd = 1.1 + Math.random() * 1.4;
          state.sparks.push({
            lane,
            dx: 0,
            dy: 0,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 0.7,
            size: 2.8,
            kind: "sky",
            col: "#81d4fa",
            shape: "dot",
            born: now,
            life: 320 + Math.random() * 120,
          });
        }
      }
      return;
    }

    // MISS: gray-red micro-shake + diagonal broken slash flash
    if (!reduced) state.laneShake[lane] = now;
    if (state.missSlashes.length >= RHY_MAX_SLASHES) state.missSlashes.shift();
    state.missSlashes.push({ lane, born: now, dur: 320 });

    if (state.popups.length >= RHY_MAX_POPUPS) state.popups.shift();
    state.popups.push({
      lane,
      text: tShort("💨 MISS", "💨 TRƯỢT"),
      col: "#ff8a80",
      strokeCol: "#3b1111",
      grade: "MISS",
      big: false,
      born: now,
      dur: 560,
    });
  }

  function flashPadDom(lane, grade = "") {
    const pad = dom.pads[lane];
    if (!pad) return;
    if (state.padTimerIds[lane]) {
      clearTimeout(state.padTimerIds[lane]);
      state.padTimerIds[lane] = null;
    }
    pad.classList.remove("rhy-hit-perfect", "rhy-hit-great", "rhy-hit-miss");
    pad.classList.add("rhy-hit");
    if (grade === "PERFECT") pad.classList.add("rhy-hit-perfect");
    else if (grade === "GREAT") pad.classList.add("rhy-hit-great");
    else if (grade === "MISS") pad.classList.add("rhy-hit-miss");

    state.padTimerIds[lane] = setTimeout(() => {
      state.padTimerIds[lane] = null;
      const el = dom.pads[lane];
      if (el) el.classList.remove("rhy-hit", "rhy-hit-perfect", "rhy-hit-great", "rhy-hit-miss");
    }, 105);
  }

  function applyJudgment(pid, lane, grade, noteKind = "orange", playAudio = true) {
    const ps = state.stats[pid];
    const prevTier = state.feverTier[pid];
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
    if (ps.combo > 0) state.comboBumpAt[pid] = performance.now();

    if (basePts > 0) {
      const mult = rhyComboMultiplier(ps.combo);
      const kindBonus = (RHY_NOTE_STYLE[noteKind] || RHY_NOTE_STYLE.orange).bonus;
      state.scores[pid] += Math.round(basePts * mult * kindBonus);
    }

    const nextTier = rhyComboTier(ps.combo);
    handleFeverTransition(pid, prevTier, nextTier, playAudio);
    flashPadDom(lane, grade);
    spawnHitVisual(lane, grade, ps.combo);
    if (playAudio) playHitFeedbackSfx(grade, lane, ps.combo);
    updateHud(false);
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
      if (!fromAuto && !sound.sfxMuted && sound.sfxOn !== false) {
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

  function updateBeatDots(beatStep4) {
    if (hudCache.beat4 === beatStep4) return;
    hudCache.beat4 = beatStep4;
    for (let i = 0; i < dom.beatDots.length; i++) {
      const dot = dom.beatDots[i];
      if (!dot) continue;
      const isActive = i === beatStep4;
      dot.classList.toggle("is-active", isActive);
      dot.classList.toggle("is-downbeat", isActive && i === 0);
    }
  }

  function drawScene(now, dt = 0.0167) {
    if (!state.canvas || !state.ctx) return;
    const ctx = state.ctx;
    if (state.viewW <= 0 || state.viewH <= 0 || !state.geom) {
      resizeCanvas();
    }
    const w = state.viewW;
    const h = state.viewH;
    const dpr = state.dpr;
    const geom = state.geom || getLaneGeometry(w, h);
    const { padX, centerGap, laneW, laneX, hitY, spawnY, ringR, noteR } = geom;
    const travelPx = hitY - spawnY;
    const reduced = prefersReducedMotion();
    const dtScale = Math.min(2.4, Math.max(0.25, dt * 60));

    // Real-time BPM beat phase (0..1)
    const rawBeats = (state.songTimeSec - RHY_LEAD_IN_SEC) / state.beatSec;
    const beatPhase = ((rawBeats % 1) + 1) % 1;
    const beatIdx = Math.floor(rawBeats);
    const beatStep4 = ((beatIdx % 4) + 4) % 4;
    const isDownbeat = beatStep4 === 0;
    const rawPulse = Math.pow(1 - beatPhase, 3.2);
    const beatPulse = reduced ? rawPulse * 0.25 : rawPulse;
    const strongMul = isDownbeat ? 1.35 : 1.0;

    updateBeatDots(beatStep4);

    // Ensure pre-baked offscreen caches (no per-frame gradient or emoji creation)
    const bgCache = ensureStageBgCache(w, h, dpr, geom);
    const grads = ensureGradCache(ctx, w, h, geom);
    const noteCache = ensureNoteSpriteCache(noteR, dpr);
    const starCache = ensureStarSpriteCache(dpr);
    const emojiCache = ensureEmojiIconCache(dpr);

    // 1. Pre-baked Opaque Stage Backdrop (replaces clearRect + bgGrad + scaled bg_rhythm + lane rails)
    if (bgCache && bgCache.canvas) {
      ctx.drawImage(bgCache.canvas, 0, 0, w, h);
    } else {
      ctx.fillStyle = "#261108";
      ctx.fillRect(0, 0, w, h);
    }

    // 1b. BPM Beat Floor Pulse Glow across track floor
    if (beatPulse > 0.025) {
      ctx.globalAlpha = beatPulse * (isDownbeat ? 0.42 : 0.24);
      ctx.fillStyle = grads.beatFloorGrad;
      ctx.fillRect(padX, Math.max(0, hitY - 90), w - padX * 2, h - Math.max(0, hitY - 90));
      ctx.globalAlpha = 1;
    }

    // 1c. Per-player Fever (10-19) & Max Fever (20+) Smooth Flame Backdrop + Rising Embers
    for (let pid = 0; pid < 2; pid++) {
      const tier = state.feverTier[pid];
      const targetAlpha = tier >= 2 ? 1 : 0;
      const lerpRate = targetAlpha > state.feverAlpha[pid] ? 8.5 : 4.2;
      state.feverAlpha[pid] += (targetAlpha - state.feverAlpha[pid]) * Math.min(1, dt * lerpRate);
      if (state.feverAlpha[pid] < 0.01) state.feverAlpha[pid] = 0;

      if (state.feverAlpha[pid] > 0.01) {
        const halfX = pid === 0 ? padX : padX + laneW * 2 + centerGap;
        const halfW = laneW * 2;
        const shimmer = reduced ? 0.78 : 0.72 + 0.24 * Math.sin(now * 0.011 + pid * 1.4);
        ctx.globalAlpha = state.feverAlpha[pid] * shimmer;
        ctx.fillStyle = tier >= 3 ? grads.maxFeverGrads[pid] : grads.feverGrads[pid];
        ctx.fillRect(halfX, 0, halfW, h);

        // Edge flame vertical trim bar on player's outer rim
        const edgeX = pid === 0 ? padX + 1 : w - padX - 5;
        ctx.globalAlpha = state.feverAlpha[pid] * (0.45 + beatPulse * 0.4);
        ctx.fillStyle = tier >= 3 ? "#ce93d8" : pid === 0 ? "#ffb300" : "#f06292";
        ctx.fillRect(edgeX, spawnY, 4, h - spawnY - 6);
        ctx.globalAlpha = 1;

        // Spawn lightweight edge fever embers (strictly capped, disabled under reduced motion)
        if (!reduced && tier >= 2) {
          state.emberAccum[pid] += dt;
          const interval = tier >= 3 ? 0.042 : 0.064;
          if (state.emberAccum[pid] >= interval) {
            state.emberAccum[pid] = 0;
            if (state.feverEmbers.length < RHY_MAX_EMBERS) {
              const sideX = pid === 0 ? padX + 6 + Math.random() * 14 : w - padX - 6 - Math.random() * 14;
              state.feverEmbers.push({
                x: sideX,
                y: h - 14 - Math.random() * 24,
                vy: -(0.9 + Math.random() * 1.4),
                phase: Math.random() * Math.PI * 2,
                size: 5 + Math.random() * 4.5,
                kind: tier >= 3 ? (Math.random() < 0.5 ? "violet" : "gold") : "ember",
                born: now,
                life: 720 + Math.random() * 420,
              });
            }
          }
        }
      }
    }

    // 2. Lane Tap Light Beams (upward expanding lane-colored columns + luminous core)
    for (let l = 0; l < 4; l++) {
      const flashAge = now - state.laneFlash[l];
      if (flashAge >= 0 && flashAge < 230) {
        const lx = laneX[l] - laneW * 0.5;
        const tNorm = flashAge / 230;
        const reach = Math.min(1, flashAge / 72);
        const beamH = (hitY - spawnY + 20) * reach;
        const beamTop = hitY + 20 - beamH;
        const alpha = Math.pow(1 - tNorm, 1.35) * (reduced ? 0.28 : 0.52);

        ctx.globalAlpha = alpha;
        ctx.fillStyle = grads.laneBeamGrads[l];
        ctx.fillRect(lx + 2, beamTop, laneW - 4, beamH);

        // Bright narrow inner light shaft
        const coreW = Math.max(8, laneW * 0.42);
        ctx.globalAlpha = alpha * 0.72;
        ctx.fillStyle = grads.laneCoreGrad;
        ctx.fillRect(laneX[l] - coreW * 0.5, beamTop + beamH * 0.12, coreW, beamH * 0.88);
        ctx.globalAlpha = 1;
      }
    }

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
      ctx.strokeStyle = b % 4 === 0 ? "rgba(255, 213, 79, 0.34)" : "rgba(255, 248, 225, 0.11)";
      ctx.lineWidth = b % 4 === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + laneW * 2, y);
      ctx.moveTo(padX + laneW * 2 + centerGap, y);
      ctx.lineTo(w - padX, y);
      ctx.stroke();
    }

    // 4. Song Progress Bar & Beat-pulsing Playhead at top of highway
    const pct = Math.max(0, Math.min(1, state.songTimeSec / state.durationSec));
    const barW = w - padX * 2;
    ctx.fillStyle = "rgba(255, 248, 225, 0.16)";
    ctx.fillRect(padX, 7, barW, 5);
    ctx.fillStyle = grads.progGrad;
    ctx.fillRect(padX, 7, barW * pct, 5);
    const beadX = padX + barW * pct;
    ctx.fillStyle = "#fff9c4";
    ctx.beginPath();
    ctx.arc(beadX, 9.5, 3.2 + beatPulse * 1.6, 0, Math.PI * 2);
    ctx.fill();

    // 5. Golden Breathing Hit Line (3 layered translucent strokes, zero blur cost)
    const drawHitSegments = () => {
      ctx.beginPath();
      ctx.moveTo(padX, hitY);
      ctx.lineTo(padX + laneW * 2, hitY);
      ctx.moveTo(padX + laneW * 2 + centerGap, hitY);
      ctx.lineTo(w - padX, hitY);
      ctx.stroke();
    };
    ctx.lineCap = "round";
    ctx.strokeStyle = `rgba(255, 213, 79, ${(0.14 + beatPulse * 0.24 * strongMul).toFixed(3)})`;
    ctx.lineWidth = 10 + beatPulse * 6.5 * strongMul;
    drawHitSegments();

    ctx.strokeStyle = `rgba(255, 224, 130, ${(0.34 + beatPulse * 0.28).toFixed(3)})`;
    ctx.lineWidth = 4.8 + beatPulse * 2.4;
    drawHitSegments();

    ctx.strokeStyle = "rgba(255, 249, 196, 0.88)";
    ctx.lineWidth = 2.2;
    drawHitSegments();

    // 5b. 4 Luminous Target Rings + Micro-EQ Beat Bars under hit line
    const eqBaseY = Math.min(h - 4, hitY + ringR + 12);
    for (let l = 0; l < 4; l++) {
      const shakeAge = now - state.laneShake[l];
      let shakeX = 0;
      if (!reduced && shakeAge >= 0 && shakeAge < 180) {
        const decay = 1 - shakeAge / 180;
        shakeX = Math.sin(shakeAge * 0.085) * 4 * decay;
      }
      const x = laneX[l] + shakeX;
      const flashAge = now - state.laneFlash[l];
      const pressed = flashAge >= 0 && flashAge < 115;
      const tapBoost = flashAge >= 0 && flashAge < 220 ? 1 - flashAge / 220 : 0;

      // Outer beat-breathing translucent halo ring
      ctx.globalAlpha = 0.22 + beatPulse * 0.28 + tapBoost * 0.25;
      ctx.strokeStyle = RHY_LANE_COLORS[l];
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(x, hitY, ringR + 4.5 + beatPulse * 4.5 * strongMul, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Main frosted target ring
      const curRingR = ringR + (pressed ? 4 : beatPulse * 3.4);
      ctx.beginPath();
      ctx.arc(x, hitY, curRingR, 0, Math.PI * 2);
      ctx.fillStyle = pressed ? "rgba(255, 242, 184, 0.36)" : "rgba(42, 18, 5, 0.66)";
      ctx.fill();
      ctx.lineWidth = pressed ? 4 : 3;
      ctx.strokeStyle = RHY_LANE_COLORS[l];
      ctx.stroke();

      // Inner bright core glint on tap
      if (pressed) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = "#fffde7";
        ctx.beginPath();
        ctx.arc(x, hitY, curRingR * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Subtle BPM + tap mini beat equalizer bar beneath target ring
      const eqH = 3 + beatPulse * 5.5 + tapBoost * 6;
      const eqW = Math.min(laneW * 0.52, 42);
      ctx.globalAlpha = 0.42 + beatPulse * 0.35 + tapBoost * 0.23;
      ctx.fillStyle = RHY_LANE_COLORS[l];
      ctx.fillRect(x - eqW * 0.5, eqBaseY - eqH, eqW, eqH);
      ctx.globalAlpha = 1;
    }

    // 6. Falling Notes via Pre-baked Offscreen Sprite Cache (single drawImage per note!)
    const drawSize = noteCache.drawSize;
    const halfSize = noteCache.halfSize;
    for (let i = 0; i < state.notes.length; i++) {
      const n = state.notes[i];
      if (n.judged) continue;
      const dtNote = n.timeSec - state.songTimeSec;
      if (dtNote > RHY_TRAVEL_SEC) break;
      if (dtNote < -RHY_WIN_GOOD - 0.05) continue;

      const prog = 1 - dtNote / RHY_TRAVEL_SEC;
      const y = spawnY + prog * travelPx;
      const x = laneX[n.lane];
      const sprite = noteCache.sprites[`${n.lane}_${n.kind}`] || noteCache.sprites[`${n.lane}_orange`];
      if (!sprite) continue;

      if (dtNote < 0) {
        ctx.globalAlpha = Math.max(0, 1 + dtNote / (RHY_WIN_GOOD + 0.05));
        ctx.drawImage(sprite, x - halfSize, y - halfSize, drawSize, drawSize);
        ctx.globalAlpha = 1;
      } else {
        ctx.drawImage(sprite, x - halfSize, y - halfSize, drawSize, drawSize);
      }
    }

    // 7. Expanding Hit Rings (Double iridescent for PERFECT, emerald for GREAT, sky for GOOD)
    rhyCompactInPlace(state.hitRings, now, (r, tNow) => tNow - r.born < r.dur + (r.delay || 0));
    for (let i = 0; i < state.hitRings.length; i++) {
      const r = state.hitRings[i];
      const age = now - r.born - (r.delay || 0);
      if (age < 0) continue;
      const p = age / r.dur;
      const curR = ringR * (0.92 + p * (r.maxScale - 0.92));
      const x = laneX[r.lane];

      if (r.innerFlash && p < 0.34) {
        ctx.globalAlpha = (1 - p / 0.34) * 0.45;
        ctx.fillStyle = "#fff9c4";
        ctx.beginPath();
        ctx.arc(x, hitY, ringR * (1 + p * 0.9), 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = (1 - p) * 0.92;
      ctx.strokeStyle = r.altCol && p > 0.42 ? r.altCol : r.col;
      ctx.lineWidth = r.width * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(x, hitY, curR, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 7b. MISS Diagonal Broken Slashes
    rhyCompactInPlace(state.missSlashes, now, (m, tNow) => tNow - m.born < m.dur);
    for (let i = 0; i < state.missSlashes.length; i++) {
      const m = state.missSlashes[i];
      const p = (now - m.born) / m.dur;
      const x = laneX[m.lane];
      const span = ringR * (0.95 + p * 0.35);
      ctx.globalAlpha = (1 - p) * 0.88;
      ctx.lineCap = "round";
      // Broken crimson-gray diagonal X flash
      ctx.strokeStyle = "#ef5350";
      ctx.lineWidth = 3.6 * (1 - p * 0.45);
      ctx.beginPath();
      ctx.moveTo(x - span, hitY - span * 0.72);
      ctx.lineTo(x - span * 0.16, hitY - span * 0.1);
      ctx.moveTo(x + span * 0.16, hitY + span * 0.1);
      ctx.lineTo(x + span, hitY + span * 0.72);
      ctx.stroke();

      ctx.strokeStyle = "#cfd8dc";
      ctx.lineWidth = 2.4 * (1 - p * 0.45);
      ctx.beginPath();
      ctx.moveTo(x + span * 0.85, hitY - span * 0.65);
      ctx.lineTo(x + span * 0.14, hitY - span * 0.08);
      ctx.moveTo(x - span * 0.14, hitY + span * 0.08);
      ctx.lineTo(x - span * 0.85, hitY + span * 0.65);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 8. Radiant Star & Sparkle Particles (pre-baked star sprites + crisp dots)
    rhyCompactInPlace(state.sparks, now, (s, tNow) => tNow - s.born < s.life);
    for (let i = 0; i < state.sparks.length; i++) {
      const s = state.sparks[i];
      s.dx += s.vx * dtScale;
      s.dy += s.vy * dtScale;
      s.vy += 0.11 * dtScale;
      const a = Math.max(0, 1 - (now - s.born) / s.life);
      const sx = laneX[s.lane] + s.dx;
      const sy = hitY + s.dy;

      ctx.globalAlpha = a;
      if (s.shape === "star") {
        const starImg = starCache.sprites[s.kind] || starCache.sprites.gold;
        if (starImg) {
          const drawS = s.size * (0.65 + a * 0.75);
          ctx.drawImage(starImg, sx - drawS, sy - drawS, drawS * 2, drawS * 2);
          continue;
        }
      }
      ctx.fillStyle = s.col || "#fffdf8";
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(1, s.size * a), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 8b. Rising Fever Embers along outer stage edges
    if (state.feverEmbers.length > 0) {
      rhyCompactInPlace(state.feverEmbers, now, (e, tNow) => tNow - e.born < e.life);
      for (let i = 0; i < state.feverEmbers.length; i++) {
        const e = state.feverEmbers[i];
        e.y += e.vy * dtScale;
        const p = (now - e.born) / e.life;
        const swayX = Math.sin(p * 7.5 + e.phase) * 4.5;
        const a = Math.sin(p * Math.PI) * 0.85;
        const emberImg = starCache.sprites[e.kind] || starCache.sprites.ember;
        ctx.globalAlpha = Math.max(0, a);
        if (emberImg) {
          const sz = e.size * (0.75 + (1 - p) * 0.4);
          ctx.drawImage(emberImg, e.x + swayX - sz, e.y - sz, sz * 2, sz * 2);
        } else {
          ctx.fillStyle = "#ffca28";
          ctx.beginPath();
          ctx.arc(e.x + swayX, e.y, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    // 9. Bouncing Bilingual Judgment Popups (pre-baked offscreen sprites -> zero per-frame emoji rasterization!)
    rhyCompactInPlace(state.popups, now, (p, tNow) => tNow - p.born < p.dur);
    for (let i = 0; i < state.popups.length; i++) {
      const p = state.popups[i];
      const prog = (now - p.born) / p.dur;
      let popSc = 1;
      if (!reduced) {
        if (p.grade === "PERFECT") {
          popSc = prog < 0.16 ? 0.56 + (prog / 0.16) * 0.68 : prog < 0.34 ? 1.24 - ((prog - 0.16) / 0.18) * 0.2 : 1.04;
        } else if (p.grade === "MISS") {
          popSc = 0.96;
        } else {
          popSc = prog < 0.18 ? 0.68 + (prog / 0.18) * 0.44 : 1.02;
        }
      }
      const yOff = p.grade === "MISS" ? -18 + prog * 14 : -26 - prog * 36;
      const xWobble = !reduced && p.grade === "MISS" ? Math.sin(prog * 18) * 3 * (1 - prog) : 0;
      const spr = getPopupSprite(p.text, p.col, p.strokeCol, p.big, dpr);

      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(prog, 1.75));
      ctx.translate(laneX[p.lane] + xWobble, hitY + yOff);
      ctx.scale(popSc, popSc);
      if (spr && spr.canvas) {
        ctx.drawImage(spr.canvas, -spr.halfW, -spr.halfH, spr.w, spr.h);
      }
      if (p.comboTag) {
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = "900 10.5px sans-serif";
        ctx.lineWidth = 2.8;
        ctx.strokeStyle = "#341404";
        ctx.strokeText(p.comboTag, 0, 13);
        ctx.fillStyle = "#fff59d";
        ctx.fillText(p.comboTag, 0, 13);
      }
      ctx.restore();
    }

    // 10. Dynamic Tiered Combo Watermark & Warm/Fever/Max-Fever Halo (pre-baked 🔥/⚡ sprites + crisp digits)
    for (let pid = 0; pid < 2; pid++) {
      const c = state.stats[pid].combo;
      if (c < 3) continue;
      const tier = rhyComboTier(c);
      const cx = pid === 0 ? padX + laneW : padX + laneW * 3 + centerGap;
      const cy = Math.max(58, h * 0.27);
      const bumpAge = now - state.comboBumpAt[pid];
      const bumpSc = !reduced && bumpAge >= 0 && bumpAge < 170 ? 1 + (1 - bumpAge / 170) * 0.22 : 1;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(bumpSc, bumpSc);

      // Tier 1+ translucent flame halo behind combo number (zero blur)
      if (tier >= 1) {
        const haloR = tier >= 3 ? 34 : tier === 2 ? 30 : 24;
        ctx.globalAlpha = tier >= 3 ? 0.26 : tier === 2 ? 0.22 : 0.16;
        ctx.fillStyle = tier >= 3 ? "#ab47bc" : "#ff8f00";
        ctx.beginPath();
        ctx.arc(0, -2, haloR + beatPulse * 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = tier >= 3 ? 0.34 : 0.26;
        ctx.fillStyle = tier >= 3 ? "#ffd54f" : "#ffca28";
        ctx.beginPath();
        ctx.arc(0, -2, haloR * 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = tier >= 3 ? "rgba(56, 12, 74, 0.9)" : "rgba(42, 18, 5, 0.88)";

      const numStr = String(c);
      let mainCol = "#fff8e1";
      let subLabel = "COMBO";
      let subCol = "rgba(255, 248, 225, 0.84)";
      let iconKey = "";
      const mult = rhyComboMultiplier(c);

      if (tier === 1) {
        iconKey = "fire";
        mainCol = "#ffcc80";
        subLabel = `COMBO ×${mult}`;
        subCol = "#ffb74d";
      } else if (tier === 2) {
        iconKey = "fire";
        mainCol = "#ffeb3b";
        subLabel = `${tShort("FEVER 狂热", "FEVER")} ×${mult}`;
        subCol = "#ffca28";
      } else if (tier >= 3) {
        iconKey = "bolt";
        mainCol = "#fff59d";
        subLabel = `MAX FEVER ×${mult}`;
        subCol = "#f3e5f5";
      }

      ctx.font = tier >= 2 ? "900 26px sans-serif" : tier === 1 ? "900 22px sans-serif" : "900 20px sans-serif";
      const iconImg = iconKey ? emojiCache.sprites[iconKey] : null;
      if (iconImg) {
        const icSz = tier >= 2 ? 26 : 22;
        const textShift = icSz * 0.42;
        const iconX = -icSz * 0.5 - (numStr.length >= 2 ? 17 : 11);
        ctx.drawImage(iconImg, iconX - icSz * 0.45, -4 - icSz * 0.52, icSz, icSz);
        ctx.strokeText(numStr, textShift, -4);
        ctx.fillStyle = mainCol;
        ctx.fillText(numStr, textShift, -4);
      } else {
        ctx.strokeText(numStr, 0, -4);
        ctx.fillStyle = mainCol;
        ctx.fillText(numStr, 0, -4);
      }

      ctx.font = "900 10.5px sans-serif";
      ctx.lineWidth = 2.8;
      ctx.strokeText(subLabel, 0, 15);
      ctx.fillStyle = subCol;
      ctx.fillText(subLabel, 0, 15);
      ctx.restore();
    }
  }

  // Incremental HUD update: cached DOM nodes + diff guards (zero unconditional img.src or innerHTML)
  function updateHud(force = false) {
    if (!state.active) return;

    for (let pid = 0; pid < 2; pid++) {
      const card = dom.cards[pid];
      if (!card) continue;
      const ps = state.stats[pid];
      const acc = rhyCalcAccuracy(ps);
      const tier = rhyComboTier(ps.combo);

      if (force || hudCache.tier[pid] !== tier) {
        hudCache.tier[pid] = tier;
        card.classList.toggle("rhy-warm", tier === 1);
        card.classList.toggle("rhy-fever", tier === 2);
        card.classList.toggle("rhy-max-fever", tier >= 3);
      }

      const skinSrc = getSkinSrc(pid);
      if (dom.imgs[pid] && (force || hudCache.src[pid] !== skinSrc)) {
        hudCache.src[pid] = skinSrc;
        dom.imgs[pid].src = skinSrc;
      }

      const nameStr =
        pid === 0 ? `🧡 ${playerName(0)}` : `${state.vsAi ? "🤖" : "💖"} ${playerName(1)}`;
      if (dom.names[pid] && (force || hudCache.name[pid] !== nameStr)) {
        hudCache.name[pid] = nameStr;
        dom.names[pid].textContent = nameStr;
      }

      const scoreStr = String(state.scores[pid]);
      if (dom.scores[pid] && (force || hudCache.score[pid] !== scoreStr)) {
        hudCache.score[pid] = scoreStr;
        dom.scores[pid].textContent = scoreStr;
      }

      const icon = tier >= 3 ? "⚡" : tier >= 1 ? "🔥" : "⚡";
      const subStr = `${icon}${ps.combo} · ${acc}%`;
      if (dom.subs[pid] && (force || hudCache.sub[pid] !== subStr)) {
        hudCache.sub[pid] = subStr;
        dom.subs[pid].textContent = subStr;
      }
    }

    const stageTier = Math.max(state.feverTier[0], state.feverTier[1]);
    if (dom.stageCard && (force || hudCache.stageTier !== stageTier)) {
      hudCache.stageTier = stageTier;
      dom.stageCard.classList.toggle("rhy-stage-fever", stageTier === 2);
      dom.stageCard.classList.toggle("rhy-stage-max-fever", stageTier >= 3);
    }

    const remain = Math.max(0, Math.ceil(state.durationSec - state.songTimeSec));
    const mm = Math.floor(remain / 60);
    const ss = String(remain % 60).padStart(2, "0");

    const tNameStr = `${tShort(state.spec.zh, state.spec.vi)}`;
    if (dom.trackName && (force || hudCache.trackName !== tNameStr)) {
      hudCache.trackName = tNameStr;
      dom.trackName.textContent = tNameStr;
    }

    const tTimeStr = `🎵 ${state.spec.bpm} BPM · ${mm}:${ss}`;
    if (dom.trackTime && (force || hudCache.trackTime !== tTimeStr)) {
      hudCache.trackTime = tTimeStr;
      dom.trackTime.textContent = tTimeStr;
    }

    const restartStr = `🔄 ${t("重打本曲", "Chơi lại")}`;
    if (dom.btnRestart && (force || hudCache.btnRestart !== restartStr)) {
      hudCache.btnRestart = restartStr;
      dom.btnRestart.textContent = restartStr;
    }

    const rulesStr = `📖 ${tShort("规则", "Luật")}`;
    if (dom.btnRules && (force || hudCache.btnRules !== rulesStr)) {
      hudCache.btnRules = rulesStr;
      dom.btnRules.textContent = rulesStr;
    }

    const chatAria = t("双语快捷喊话", "Tin nhắn nhanh song ngữ");
    if (dom.btnChat && (force || hudCache.btnChatAria !== chatAria)) {
      hudCache.btnChatAria = chatAria;
      dom.btnChat.setAttribute("aria-label", chatAria);
    }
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

  function buildJudgeBarHtml(ps) {
    const total = Math.max(1, ps.perfect + ps.great + ps.good + ps.miss);
    const pPct = (ps.perfect / total) * 100;
    const gPct = (ps.great / total) * 100;
    const gdPct = (ps.good / total) * 100;
    const mPct = (ps.miss / total) * 100;
    return `
      <div class="rhy-judge-bar" aria-hidden="true">
        <span class="rhy-judge-seg-p" style="width:${pPct.toFixed(1)}%"></span>
        <span class="rhy-judge-seg-g" style="width:${gPct.toFixed(1)}%"></span>
        <span class="rhy-judge-seg-gd" style="width:${gdPct.toFixed(1)}%"></span>
        <span class="rhy-judge-seg-m" style="width:${mPct.toFixed(1)}%"></span>
      </div>`;
  }

  function finishSong() {
    if (state.finished) return;
    state.finished = true;
    const gen = state.sessionGen;
    clearLoops();
    sendTelemetry(true);
    updateHud(false);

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
    const grade0 = rhyCalcGrade(state.stats[0], acc0);
    const grade1 = rhyCalcGrade(state.stats[1], acc1);
    const focusGrade = rhyCalcGrade(focusStats, accuracy);
    const focusTotal = focusStats.perfect + focusStats.great + focusStats.good + focusStats.miss;
    const isFocusFc = focusTotal > 0 && focusStats.miss === 0;
    const accentColor = winnerId === 0 ? "#ff8f00" : winnerId === 1 ? "#ec407a" : "#ffca28";

    const title =
      winnerId === -1
        ? t("🤝 默契满分！同分平局！", "🤝 Hòa điểm siêu ăn ý!")
        : t(`🏆 ${playerName(winnerId)} 赢得橘子节拍王！`, `🏆 ${playerName(winnerId)} thắng Đập Nhịp Quýt!`);

    const openResultModal = () => {
      if (!state.active || gen !== state.sessionGen || !state.finished) return;
      const customEl = document.getElementById("modal-custom");
      if (customEl) {
        customEl.innerHTML = `
          <div class="rhy-grade-row">
            <span class="rhy-grade-stamp rhy-grade-${focusGrade.toLowerCase()}">${focusGrade}</span>
            ${isFocusFc ? `<span class="rhy-fc-tag">${t("✨ 全连 FC", "✨ FULL COMBO")}</span>` : ""}
          </div>
          <div class="duel-arena">
            <div class="duel-box">
              <img class="duel-avatar p0${winnerId === 0 ? " win" : ""}" src="${getSkinSrc(0)}" alt="Lulu" />
              <div class="duel-name">🧡 ${playerName(0)} · ${grade0}</div>
              <div class="duel-die${winnerId === 0 ? " win" : ""}" style="font-size:20px;">${s0}</div>
              <div style="font-size:10px;font-weight:800;color:#8d4e2a;">🔥 ${state.stats[0].maxCombo} · 🎯 ${acc0}%</div>
              <div style="font-size:9.5px;font-weight:700;color:#6d4c41;">P:${state.stats[0].perfect} G:${state.stats[0].great} Gd:${state.stats[0].good} M:${state.stats[0].miss}</div>
              ${buildJudgeBarHtml(state.stats[0])}
            </div>
            <div class="duel-vs">🥁</div>
            <div class="duel-box">
              <img class="duel-avatar p1${winnerId === 1 ? " win" : ""}" src="${getSkinSrc(1)}" alt="Lumei" />
              <div class="duel-name">${state.vsAi ? "🤖" : "💖"} ${playerName(1)} · ${grade1}</div>
              <div class="duel-die${winnerId === 1 ? " win" : ""}" style="font-size:20px;">${s1}</div>
              <div style="font-size:10px;font-weight:800;color:#8d4e2a;">🔥 ${state.stats[1].maxCombo} · 🎯 ${acc1}%</div>
              <div style="font-size:9.5px;font-weight:700;color:#6d4c41;">P:${state.stats[1].perfect} G:${state.stats[1].great} Gd:${state.stats[1].good} M:${state.stats[1].miss}</div>
              ${buildJudgeBarHtml(state.stats[1])}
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
        celebrate: true,
        celebrateColor: accentColor,
        celebrateIntensity: "normal",
        buttons: [
          {
            text: t("🔄 再打一遍", "🔄 Chơi lại"),
            cls: "m-btn-green",
            onClick: () => {
              dismissUnifiedSettlement();
              ui.closeModal();
              startRun(state.trackKey, true);
            },
          },
          {
            text: t("🏠 返回大厅", "🏠 Về sảnh"),
            cls: "m-btn-gray",
            onClick: () => {
              dismissUnifiedSettlement();
              ui.closeModal();
              ui.backToLobby();
            },
          },
        ],
      });
    };

    celebrateVictory({
      title,
      color: accentColor,
      intensity: "grand",
    });

    const settleStats = [
      {
        label: t("🏅 综合评级", "🏅 Xếp hạng"),
        value: isFocusFc
          ? `${focusGrade} · ${tShort("✨全连 FC", "✨FULL COMBO")}`
          : `${focusGrade}`,
        highlight: true,
      },
      {
        label: t("🎵 总分", "🎵 Tổng điểm"),
        value:
          winnerId >= 0
            ? `${state.scores[winnerId].toLocaleString()} (${s0} vs ${s1})`
            : `${s0.toLocaleString()} : ${s1.toLocaleString()}`,
      },
      {
        label: t("🎯 精准度", "🎯 Độ chính xác"),
        value: `${accuracy}%`,
      },
      {
        label: t("🔥 最大连击", "🔥 Combo tối đa"),
        value: `${focusStats.maxCombo}`,
      },
      {
        label: t("✨ 判定分布", "✨ Phân bố"),
        value: `P:${focusStats.perfect} · G:${focusStats.great} · Gd:${focusStats.good} · M:${focusStats.miss}`,
      },
    ];

    void showUnifiedSettlement({
      container: dom.stage || document.getElementById("arcade-stage"),
      badge: winnerId === -1 ? "🤝" : "👑",
      title,
      subtitle: `${t(state.spec.zh, state.spec.vi)} · ${state.spec.bpm} BPM`,
      winnerAvatar: getSkinSrc(winnerId >= 0 ? winnerId : focusPid),
      winnerName: winnerId >= 0 ? playerName(winnerId) : t("双人平局", "Hòa điểm"),
      accentColor,
      stats: settleStats,
      autoCloseMs: 3600,
      skipHint: t("轻点跳过查看结算", "Chạm để bỏ qua xem kết quả"),
      onClose: openResultModal,
    });
  }

  function resizeCanvas() {
    const wrap = dom.canvasWrap || document.getElementById("rhy-canvas-wrap");
    if (!wrap || !state.canvas || !state.ctx) return;
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(200, Math.floor(rect.width) || 360);
    const cssH = Math.max(120, Math.floor(rect.height) || 320);
    state.viewW = cssW;
    state.viewH = cssH;
    state.dpr = dpr;
    state.geom = getLaneGeometry(cssW, cssH);
    state.canvas.width = Math.round(cssW * dpr);
    state.canvas.height = Math.round(cssH * dpr);
    state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Pre-warm offscreen caches on size/DPR change
    ensureStageBgCache(cssW, cssH, dpr, state.geom);
    ensureGradCache(state.ctx, cssW, cssH, state.geom);
    ensureNoteSpriteCache(state.geom.noteR, dpr);
    ensureStarSpriteCache(dpr);
    ensureEmojiIconCache(dpr);
    prewarmPopupSprites(dpr);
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
          <div id="rhy-beat-dots" class="rhy-beat-dots" aria-hidden="true">
            <span class="rhy-beat-dot"></span>
            <span class="rhy-beat-dot"></span>
            <span class="rhy-beat-dot"></span>
            <span class="rhy-beat-dot"></span>
          </div>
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

      <div id="rhy-stage-card" class="rhy-stage-card">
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

    // Populate DOM cache once per mount
    resetDomCache();
    dom.stage = stage;
    dom.stageCard = document.getElementById("rhy-stage-card");
    dom.canvasWrap = document.getElementById("rhy-canvas-wrap");
    dom.canvas = document.getElementById("rhy-canvas");
    for (let pid = 0; pid < 2; pid++) {
      const card = document.getElementById(`rhy-card-${pid}`);
      dom.cards[pid] = card;
      dom.imgs[pid] = card ? card.querySelector("img") : null;
      dom.names[pid] = card ? card.querySelector(".rhy-p-name") : null;
      dom.scores[pid] = card ? card.querySelector(".rhy-p-score") : null;
      dom.subs[pid] = card ? card.querySelector(".rhy-p-sub") : null;
      hudCache.src[pid] = getSkinSrc(pid);
    }
    for (let l = 0; l < 4; l++) {
      dom.pads[l] = document.getElementById(`rhy-pad-${l}`);
    }
    dom.trackName = document.getElementById("rhy-track-name");
    dom.trackTime = document.getElementById("rhy-track-time");
    const dotsHost = document.getElementById("rhy-beat-dots");
    dom.beatDots = dotsHost ? Array.from(dotsHost.querySelectorAll(".rhy-beat-dot")) : [];
    dom.btnRestart = document.getElementById("rhy-btn-restart");
    dom.btnRules = document.getElementById("rhy-btn-rules");
    dom.btnChat = document.getElementById("rhy-btn-chat");

    state.canvas = dom.canvas;
    state.ctx = state.canvas ? state.canvas.getContext("2d") : null;

    // Bind 4 drum pads (supports multi-touch simultaneous 2P tapping!)
    for (let l = 0; l < 4; l++) {
      const pad = dom.pads[l];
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

    if (dom.btnRestart) {
      dom.btnRestart.onclick = () => {
        sound.unlock();
        startRun(state.trackKey, true);
      };
    }
    if (dom.btnRules) dom.btnRules.onclick = () => rhyOpenRulesModal(ui);
    if (dom.btnChat) dom.btnChat.onclick = () => window.app?.openQuickChatModal();

    resizeCanvas();
    requestAnimationFrame(() => {
      if (state.active) resizeCanvas();
    });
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
        scheduleMiscTimer(() => {
          if (state.active) resizeCanvas();
        }, 160);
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

  function startRun(trackKey = state.trackKey, broadcast = false, { resetQueue = true } = {}) {
    state.sessionGen += 1;
    dismissUnifiedSettlement();
    clearLoops();
    if (resetQueue) syncQueue.reset();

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
    resetHudCache();

    // Switch dedicated chill (105 BPM) / party (132 BPM) BGM track on run start & track switch
    sound.playBgm(state.trackKey === "party" ? "rhythm_party" : "rhythm_chill");

    state.songStartPerf = performance.now();
    updateHud(true);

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
      drawScene(now, dt);
      hudAccum += dt;
      if (hudAccum >= 0.25) {
        hudAccum = 0;
        updateHud(false);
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
    dismissUnifiedSettlement();
    clearLoops();
    syncQueue.reset();
    state.active = true;
    state.trackKey = track === "party" ? "party" : "chill";
    state.vsAi = net.mode === "online" ? false : !!vsAi;

    mountDOM();
    bindGlobalListeners();
    startRun(state.trackKey, false, { resetQueue: false });

    if (net.mode === "online" && net.role === 0) {
      syncFull();
    }
  }

  function enterAsGuest() {
    enter({ track: "chill", vsAi: false });
  }

  function exit() {
    state.sessionGen += 1;
    dismissUnifiedSettlement();
    clearLoops();
    syncQueue.reset();
    unbindGlobalListeners();
    clearOffscreenCaches();
    resetDomCache();
    state.canvas = null;
    state.ctx = null;
    state.active = false;
  }

  function destroy() {
    exit();
  }

  function syncFull() {
    if (net.mode !== "online" || !state.active) return;
    net.send({
      gameType: "rhythm",
      eventType: "SYNC_FULL",
      trackKey: state.trackKey,
    });
  }

  function applyRemoteScoreSnapshot(oppRole, data, isFinish) {
    if (!state.active) return;
    const prevTier = state.feverTier[oppRole];
    state.scores[oppRole] = Number(data.score) || 0;
    if (data.stats) {
      const nextCombo = Number(data.stats.combo) || 0;
      const prevCombo = state.stats[oppRole].combo;
      state.stats[oppRole] = {
        combo: nextCombo,
        maxCombo: Number(data.stats.maxCombo) || 0,
        perfect: Number(data.stats.perfect) || 0,
        great: Number(data.stats.great) || 0,
        good: Number(data.stats.good) || 0,
        miss: Number(data.stats.miss) || 0,
      };
      if (nextCombo > prevCombo) state.comboBumpAt[oppRole] = performance.now();
      const nextTier = rhyComboTier(nextCombo);
      handleFeverTransition(oppRole, prevTier, nextTier, false);
    }
    if (isFinish) {
      state.oppFinished = true;
    }
    updateHud(false);
  }

  // Non-blocking ordered/deduplicated/coalesced online sync queue (never blocks 60fps local tap loop)
  function handleRemoteMessage(data) {
    if (!data || data.gameType !== "rhythm") return;
    const msgId = data._mid || null;
    const evType = data.eventType;

    if (evType === "SYNC_FULL") {
      syncQueue.enqueue(
        () => {
          if (!state.active) return;
          const targetTrack = data.trackKey === "party" ? "party" : "chill";
          if (targetTrack !== state.trackKey || state.songTimeSec > 1.5) {
            dismissUnifiedSettlement();
            ui.closeModal?.();
            startRun(targetTrack, false, { resetQueue: false });
          }
        },
        { id: msgId, coalescingKey: "SYNC_FULL" }
      );
      return;
    }

    if (evType === "RHY_RESTART" || evType === "RHY_START" || evType === "RHY_REMATCH") {
      syncQueue.enqueue(
        () => {
          if (!state.active) return;
          dismissUnifiedSettlement();
          ui.closeModal?.();
          const targetTrack = data.trackKey === "party" ? "party" : "chill";
          startRun(targetTrack, false, { resetQueue: false });
        },
        { id: msgId, coalescingKey: "RHY_RESTART" }
      );
      return;
    }

    if (evType === "RHY_TICK" || evType === "RHY_SCORE") {
      const oppRole = data.role === 1 ? 1 : 0;
      if (oppRole === net.role) return;
      syncQueue.enqueue(
        () => applyRemoteScoreSnapshot(oppRole, data, false),
        { id: msgId, coalescingKey: `RHY_TICK_${oppRole}` }
      );
      return;
    }

    if (evType === "RHY_FINISH") {
      const oppRole = data.role === 1 ? 1 : 0;
      if (oppRole === net.role) return;
      syncQueue.enqueue(
        () => applyRemoteScoreSnapshot(oppRole, data, true),
        { id: msgId, coalescingKey: `RHY_FINISH_${oppRole}` }
      );
    }
  }

  return {
    state,
    enter,
    enterAsGuest,
    exit,
    destroy,
    render: () => updateHud(true),
    syncFull,
    getSyncStats: () => syncQueue.getStats(),
    handleRemoteMessage,
  };
}
