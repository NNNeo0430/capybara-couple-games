// Hybrid Audio Engine: Dual .ogg/.mp3 preference, persistent volume controls, strict autoplay compliance & WebAudio fallback
import { createSafeStorage } from "./core/rules.js?v=22";

const STORAGE_KEY = "capy_audio_prefs_v2";
const audioStorage = createSafeStorage();
const AUDIO_VER = "21";

// Detect browser Ogg Vorbis support once
const SUPPORTS_OGG = (() => {
  try {
    const a = document.createElement("audio");
    return !!(a && a.canPlayType && a.canPlayType('audio/ogg; codecs="vorbis"').replace(/^no$/i, ""));
  } catch (e) {
    return false;
  }
})();

// Dual .ogg/.mp3 tracks imported in Wave 2 (BGM) & Wave 3 (SFX): prefer lighter Ogg Vorbis when supported, else .mp3
export const OGG_AVAILABLE = new Set([
  "assets/audio/bgm_lobby.mp3",
  "assets/audio/bgm_ludo.mp3",
  "assets/audio/bgm_memory.mp3",
  "assets/audio/bgm_gomoku.mp3",
  "assets/audio/bgm_suika.mp3",
  "assets/audio/bgm_reaction.mp3",
  "assets/audio/bgm_rhythm_chill.mp3",
  "assets/audio/bgm_rhythm_party.mp3",
  "assets/audio/sfx_click.mp3",
  "assets/audio/sfx_lose.mp3",
  "assets/audio/sfx_score.mp3",
  "assets/audio/sfx_countdown_tick.mp3",
  "assets/audio/sfx_countdown_go.mp3",
  "assets/audio/sfx_achievement.mp3",
]);

// Canonical list of all 22 Wave-2 layered SFX hooks across the 6 arcade games (exported for tests & verification)
export const WAVE2_SFX_HOOKS = Object.freeze([
  // Ludo (6)
  "playLudoDiceRoll",
  "playLudoDiceLand",
  "playLudoFly",
  "playLudoKick",
  "playLudoGoal",
  "playLudoVictory",
  // Memory (4)
  "playMemoryFlip",
  "playMemoryMatch",
  "playMemoryMismatch",
  "playMemoryUrgentTick",
  // Gomoku (3)
  "playGomokuPlace",
  "playGomokuUndo",
  "playGomokuWin",
  // Suika (4)
  "playSuikaDrop",
  "playSuikaMerge",
  "playSuikaEvolve",
  "playSuikaDanger",
  // Reaction (3)
  "playReactionSignal",
  "playReactionJudge",
  "playReactionStreak",
  // Rhythm (2)
  "playRhythmJudge",
  "playRhythmFever",
]);

function clamp01(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function preferOggRel(mp3Rel) {
  if (SUPPORTS_OGG && OGG_AVAILABLE.has(mp3Rel) && mp3Rel.endsWith(".mp3")) {
    return mp3Rel.slice(0, -4) + ".ogg";
  }
  return mp3Rel;
}

function resolveAsset(relPath) {
  if (typeof window !== "undefined" && window.__INLINE_ASSETS__ && window.__INLINE_ASSETS__[relPath]) {
    return window.__INLINE_ASSETS__[relPath];
  }
  return `./${relPath}?v=${AUDIO_VER}`;
}

function dataUrlToArrayBuffer(dataUrl) {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) return null;
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

const BGM_PATHS = {
  lobby:        "assets/audio/bgm_lobby.mp3",
  cn:           "assets/audio/bgm_cn.mp3",
  vn:           "assets/audio/bgm_vn.mp3",
  uno:          "assets/audio/bgm_uno.mp3",
  arcade:       "assets/audio/bgm_arcade.mp3",
  ludo:         "assets/audio/bgm_ludo.mp3",
  memory:       "assets/audio/bgm_memory.mp3",
  gomoku:       "assets/audio/bgm_gomoku.mp3",
  suika:        "assets/audio/bgm_suika.mp3",
  reaction:     "assets/audio/bgm_reaction.mp3",
  rhythm:       "assets/audio/bgm_rhythm_chill.mp3",
  rhythm_chill: "assets/audio/bgm_rhythm_chill.mp3",
  rhythm_party: "assets/audio/bgm_rhythm_party.mp3",
};

const SFX_PATHS = {
  dice:           "assets/audio/sfx_dice.mp3",
  build:          "assets/audio/sfx_build.mp3",
  coin:           "assets/audio/sfx_coin.mp3",
  card:           "assets/audio/sfx_card.mp3",
  plane:          "assets/audio/sfx_plane.mp3",
  win:            "assets/audio/sfx_win.mp3",
  splash:         "assets/audio/sfx_splash.mp3",
  boom:           "assets/audio/sfx_boom.mp3",
  stone:          "assets/audio/sfx_stone.mp3",
  pop:            "assets/audio/sfx_pop.mp3",
  flip:           "assets/audio/sfx_flip.mp3",
  match:          "assets/audio/sfx_match.mp3",
  click:          "assets/audio/sfx_click.mp3",
  lose:           "assets/audio/sfx_lose.mp3",
  score:          "assets/audio/sfx_score.mp3",
  countdown_tick: "assets/audio/sfx_countdown_tick.mp3",
  countdown_go:   "assets/audio/sfx_countdown_go.mp3",
  achievement:    "assets/audio/sfx_achievement.mp3",
  // Future Colab Wave-2 SFX replacement slots (leave unset until audio files ship to avoid HTTP 404):
  // ludo_dice_roll, ludo_dice_land, ludo_fly, ludo_kick, ludo_goal, ludo_victory,
  // memory_flip, memory_match, memory_mismatch, memory_urgent_tick,
  // gomoku_place, gomoku_undo, gomoku_win,
  // suika_drop, suika_merge, suika_evolve, suika_danger,
  // reaction_signal, reaction_judge, reaction_streak,
  // rhythm_judge, rhythm_fever
};

class SoundManager {
  constructor() {
    this.ctx = null;
    this.bgmMuted = false;
    this.sfxMuted = false;
    this.bgmVolume = 0.28;
    this.sfxVolume = 0.65;
    this.currentBgmKey = null;
    this.bgmAudios = {};
    this.sfxBuffers = {};
    this.sfxRawBuffers = {};
    this.sfxLoading = {};
    this.sfxFallbackNodes = {};
    this._preloadTimers = new Set();
    this._lastSuikaDangerAt = 0;
    this.sfxPreloaded = false;
    this.unlocked = false;

    const saved = audioStorage.readJson(STORAGE_KEY, {});
    if (saved && typeof saved.bgmMuted === "boolean") this.bgmMuted = saved.bgmMuted;
    if (saved && typeof saved.sfxMuted === "boolean") this.sfxMuted = saved.sfxMuted;
    if (saved && saved.bgmVolume !== undefined) this.bgmVolume = clamp01(saved.bgmVolume, 0.28);
    if (saved && saved.sfxVolume !== undefined) this.sfxVolume = clamp01(saved.sfxVolume, 0.65);
  }

  _savePrefs() {
    audioStorage.writeJson(STORAGE_KEY, {
      bgmMuted: this.bgmMuted,
      sfxMuted: this.sfxMuted,
      bgmVolume: Number(this.bgmVolume.toFixed(3)),
      sfxVolume: Number(this.sfxVolume.toFixed(3)),
    });
  }

  get sfxOn() {
    return !this.sfxMuted && this.unlocked && this.sfxVolume > 0;
  }

  _ensureCtx() {
    if (!this.unlocked) return null;
    if (!this.ctx) {
      const g = typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : null);
      const AC = g && (g.AudioContext || g.webkitAudioContext);
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  clearPreloadTimers() {
    this._preloadTimers.forEach((id) => clearTimeout(id));
    this._preloadTimers.clear();
  }

  _sfxScale() {
    return clamp01(this.sfxVolume / 0.65, 1.0) * (this.sfxVolume > 0 ? 1 : 0);
  }

  _preloadSfx() {
    if (this.sfxPreloaded || !this.unlocked || typeof window === "undefined" || typeof document === "undefined") return;
    this.sfxPreloaded = true;
    const entries = Object.entries(SFX_PATHS);
    entries.forEach(([key, mp3Rel], idx) => {
      // Stagger SFX fetches slightly so iOS Safari never starves priority image downloads
      const tid = setTimeout(() => {
        this._preloadTimers.delete(tid);
        this._fetchRawSfx(key, mp3Rel);
      }, idx * 80);
      this._preloadTimers.add(tid);
    });
  }

  _fetchRawSfx(key, mp3Rel) {
    if (this.sfxRawBuffers[key] || this.sfxLoading[key]) return;
    const preferredRel = preferOggRel(mp3Rel);
    const src = resolveAsset(preferredRel);

    if (typeof src === "string" && src.startsWith("data:")) {
      try {
        const ab = dataUrlToArrayBuffer(src);
        if (ab) this.sfxRawBuffers[key] = ab;
      } catch (e) {}
      return;
    }

    this.sfxLoading[key] = true;
    fetch(src)
      .then((res) => {
        if (res.ok) return res.arrayBuffer();
        if (preferredRel !== mp3Rel) {
          return fetch(resolveAsset(mp3Rel)).then((r2) => (r2.ok ? r2.arrayBuffer() : null));
        }
        return null;
      })
      .then((ab) => {
        if (ab) {
          this.sfxRawBuffers[key] = ab;
          if (this.ctx) this._decodeSfxKey(key);
        }
      })
      .catch(() => {})
      .finally(() => {
        this.sfxLoading[key] = false;
      });
  }

  _decodeSfxKey(key) {
    if (this.sfxBuffers[key] || !this.ctx) return;
    const raw = this.sfxRawBuffers[key];
    if (!raw) return;
    try {
      const copy = raw.slice(0);
      this.ctx.decodeAudioData(
        copy,
        (decoded) => {
          this.sfxBuffers[key] = decoded;
        },
        () => {}
      );
    } catch (e) {}
  }

  _decodeAllSfx() {
    if (!this.ctx) return;
    Object.keys(SFX_PATHS).forEach((key) => {
      if (!this.sfxBuffers[key]) {
        if (this.sfxRawBuffers[key]) {
          this._decodeSfxKey(key);
        } else {
          this._fetchRawSfx(key, SFX_PATHS[key]);
        }
      }
    });
  }

  unlock() {
    this.unlocked = true;
    this._ensureCtx();
    this._preloadSfx();
    this._decodeAllSfx();
    if (this.currentBgmKey && !this.bgmMuted && this.bgmVolume > 0) {
      this.playBgm(this.currentBgmKey);
    }
  }

  _createBgmAudio(mp3Rel) {
    const preferredRel = preferOggRel(mp3Rel);
    const audio = new Audio(resolveAsset(preferredRel));
    audio.loop = true;
    audio.volume = this.bgmVolume;
    if (preferredRel !== mp3Rel) {
      audio.addEventListener(
        "error",
        () => {
          if (audio._fellBackMp3) return;
          audio._fellBackMp3 = true;
          audio.src = resolveAsset(mp3Rel);
          if (!this.bgmMuted && this.unlocked && this.bgmVolume > 0) {
            audio.play().catch(() => {});
          }
        },
        { once: true }
      );
    }
    return audio;
  }

  playBgm(key) {
    const mp3Rel = BGM_PATHS[key] || BGM_PATHS.arcade;
    if (!mp3Rel) return;

    const prevKey = this.currentBgmKey;
    const prevRel = prevKey ? BGM_PATHS[prevKey] : null;
    if (prevKey && prevRel && prevRel !== mp3Rel) {
      const prev = this.bgmAudios[prevRel];
      if (prev) {
        prev.pause();
        prev.currentTime = 0;
      }
    }
    this.currentBgmKey = key;
    if (this.bgmMuted || !this.unlocked || this.bgmVolume <= 0) return;

    let audio = this.bgmAudios[mp3Rel];
    if (!audio) {
      audio = this._createBgmAudio(mp3Rel);
      this.bgmAudios[mp3Rel] = audio;
    }
    audio.volume = this.bgmVolume;
    if (audio.paused) {
      audio.play().catch(() => {});
    }
  }

  isBgmPlaying() {
    if (this.bgmMuted || !this.unlocked || this.bgmVolume <= 0 || !this.currentBgmKey) return false;
    const mp3Rel = BGM_PATHS[this.currentBgmKey] || BGM_PATHS.arcade;
    const audio = mp3Rel ? this.bgmAudios[mp3Rel] : null;
    return Boolean(audio && !audio.paused && !audio.ended);
  }

  getBgmResolvedPath(key = this.currentBgmKey) {
    const mp3Rel = BGM_PATHS[key] || BGM_PATHS.arcade;
    return mp3Rel ? preferOggRel(mp3Rel) : "";
  }

  stopBgm() {
    Object.values(this.bgmAudios).forEach((a) => {
      try {
        a.pause();
      } catch (e) {}
    });
  }

  setBgmVolume(v) {
    const next = clamp01(v, this.bgmVolume);
    this.bgmVolume = next;
    this._savePrefs();
    Object.values(this.bgmAudios).forEach((a) => {
      try {
        a.volume = next;
      } catch (e) {}
    });
    if (next <= 0) {
      this.stopBgm();
    } else if (!this.bgmMuted && this.unlocked && this.currentBgmKey) {
      this.playBgm(this.currentBgmKey);
    }
    return this.bgmVolume;
  }

  setSfxVolume(v) {
    this.sfxVolume = clamp01(v, this.sfxVolume);
    this._savePrefs();
    return this.sfxVolume;
  }

  toggleBgm() {
    this.bgmMuted = !this.bgmMuted;
    this._savePrefs();
    if (this.bgmMuted) {
      this.stopBgm();
    } else {
      this.unlock();
      if (this.bgmVolume <= 0) this.setBgmVolume(0.28);
      if (this.currentBgmKey) this.playBgm(this.currentBgmKey);
    }
    return !this.bgmMuted;
  }

  toggleSfx() {
    this.sfxMuted = !this.sfxMuted;
    this._savePrefs();
    if (!this.sfxMuted && this.sfxVolume <= 0) {
      this.setSfxVolume(0.65);
    }
    return !this.sfxMuted;
  }

  playTone(freq, type = "sine", duration = 0.12, delay = 0, vol = 0.12) {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    const effVol = Math.min(0.6, Math.max(0.002, vol * this._sfxScale()));
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(effVol, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration);
    } catch (e) {}
  }

  _playSample(key, volumeMul = 1.0, { rateJitter = 0 } = {}) {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return false;
    const ctx = this._ensureCtx();
    const buf = this.sfxBuffers[key];
    if (ctx && buf) {
      try {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = buf;
        if (rateJitter > 0) {
          src.playbackRate.value = 1 + (Math.random() * 2 - 1) * rateJitter;
        }
        gain.gain.value = Math.min(1, this.sfxVolume * volumeMul);
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(0);
        return true;
      } catch (e) {}
    }
    if (ctx && !buf) this._decodeSfxKey(key);

    const mp3Rel = SFX_PATHS[key];
    if (!mp3Rel || typeof Audio === "undefined") return false;
    try {
      let base = this.sfxFallbackNodes[key];
      if (!base) {
        const preferredRel = preferOggRel(mp3Rel);
        base = new Audio(resolveAsset(preferredRel));
        base.preload = "auto";
        if (preferredRel !== mp3Rel) {
          base.addEventListener(
            "error",
            () => {
              if (base._fellBackMp3) return;
              base._fellBackMp3 = true;
              base.src = resolveAsset(mp3Rel);
            },
            { once: true }
          );
        }
        this.sfxFallbackNodes[key] = base;
      }
      const node = base.paused || base.ended ? base : base.readyState >= 2 ? base.cloneNode(false) : base;
      try { node.currentTime = 0; } catch (e) {}
      node.volume = Math.min(1, this.sfxVolume * volumeMul);
      const p = node.play();
      if (p && p.catch) p.catch(() => {});
      return true;
    } catch (e) {
      return false;
    }
  }

  _playWoodClick(delay = 0, freq = 1650, vol = 0.22) {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    const effVol = Math.min(0.65, Math.max(0.002, vol * this._sfxScale()));
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime + delay;
      const dur = 0.026;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.exp(-i / (ctx.sampleRate * 0.0045));
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(freq, t0);
      bp.Q.setValueAtTime(3.2, t0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(effVol, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      noise.start(t0);
    } catch (e) {}
  }

  _playSweep({ startFreq, endFreq, type = "sine", duration = 0.12, delay = 0, vol = 0.1, attack = 0.008 } = {}) {
    if (!this.sfxOn) return;
    const effVol = Math.min(0.55, Math.max(0.002, vol * this._sfxScale()));
    const f0 = Math.max(24, Number(startFreq) || 440);
    const f1 = Math.max(24, Number(endFreq) || f0);
    const dur = Math.max(0.025, Number(duration) || 0.12);
    const atk = Math.min(dur * 0.4, Math.max(0.003, Number(attack) || 0.008));
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime + Math.max(0, Number(delay) || 0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t0);
      osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(effVol, t0 + atk);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.008);
    } catch (e) {}
  }

  _playSoftNoise({ delay = 0, duration = 0.045, freq = 1500, q = 2.4, vol = 0.14, decay = 0.012 } = {}) {
    if (!this.sfxOn) return;
    const effVol = Math.min(0.55, Math.max(0.002, vol * this._sfxScale()));
    const dur = Math.max(0.018, Number(duration) || 0.045);
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime + Math.max(0, Number(delay) || 0);
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      const tau = Math.max(0.002, Number(decay) || 0.012);
      for (let i = 0; i < len; i++) {
        const env = Math.exp(-i / (ctx.sampleRate * tau));
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(Math.max(120, Number(freq) || 1500), t0);
      bp.Q.setValueAtTime(Math.max(0.5, Number(q) || 2.4), t0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(effVol, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      noise.start(t0);
    } catch (e) {}
  }

  // ============== New Unified UI & Mini-Game SFX Methods ==============
  playClick() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.click && this._playSample("click", 0.72, { rateJitter: 0.04 })) return;
    this._playWoodClick(0, 1520, 0.13);
    this.playTone(760, "triangle", 0.032, 0, 0.042);
  }

  playLose() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.lose && this._playSample("lose", 0.9)) return;
    [440, 392, 349.23, 293.66].forEach((f, i) => {
      this.playTone(f, "triangle", 0.2, i * 0.095, 0.11);
    });
  }

  playScore() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.score && this._playSample("score", 0.88)) return;
    this.playTone(783.99, "sine", 0.1, 0, 0.11);
    this.playTone(1174.66, "sine", 0.18, 0.055, 0.12);
  }

  playCountdown(isGo = false) {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    const key = isGo ? "countdown_go" : "countdown_tick";
    if (SFX_PATHS[key] && this._playSample(key, 0.92)) return;
    if (isGo) {
      this._playWoodClick(0, 1950, 0.14);
      [880, 1108.73, 1318.51].forEach((f, i) => {
        this.playTone(f, "triangle", 0.22, i * 0.025, 0.11);
      });
    } else {
      this._playWoodClick(0, 1350, 0.18);
      this.playTone(660, "triangle", 0.065, 0, 0.09);
    }
  }

  playAchievement() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.achievement && this._playSample("achievement", 0.95)) return;
    [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51].forEach((f, i) => {
      this.playTone(f, i % 2 === 0 ? "sine" : "triangle", 0.24, i * 0.065, 0.115);
    });
  }

  // ============== Core Game SFX Methods ==============
  playHop() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const peak = Math.min(0.4, 0.068 * this._sfxScale());
      osc.type = "sine";
      osc.frequency.setValueAtTime(420, t0);
      osc.frequency.exponentialRampToValueAtTime(590, t0 + 0.055);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.072);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.078);
    } catch (e) {}
  }

  playDiceDone() {
    this.playTone(880, "sine", 0.11, 0, 0.055);
  }

  playDice() {
    if (!this._playSample("dice", 1.0, { rateJitter: 0.05 })) {
      [
        [0.00, 2100, 0.14],
        [0.06, 1850, 0.16],
        [0.14, 1550, 0.26],
        [0.27, 1750, 0.22],
        [0.41, 1950, 0.17],
        [0.57, 2150, 0.12],
        [0.74, 2350, 0.08],
      ].forEach(([d, f, v]) => this._playWoodClick(d, f, v));
    }
  }

  playBuild() {
    if (!this._playSample("build", 0.95)) {
      this.playTone(330, "triangle", 0.1, 0, 0.14);
      this.playTone(494, "triangle", 0.12, 0.07, 0.14);
      this.playTone(659, "sine", 0.18, 0.14, 0.14);
    }
  }

  playCoin() {
    if (!this._playSample("coin", 0.85)) {
      this.playTone(987, "sine", 0.11, 0, 0.12);
      this.playTone(1318, "sine", 0.22, 0.08, 0.12);
    }
  }

  playCard() {
    if (!this._playSample("card", 0.95)) {
      this.playTone(460, "triangle", 0.07, 0, 0.11);
      this.playTone(680, "sine", 0.06, 0.03, 0.08);
    }
  }

  playPlane() {
    if (!this._playSample("plane", 0.9)) {
      this.playTone(392, "sine", 0.18, 0, 0.1);
      this.playTone(587, "sine", 0.22, 0.12, 0.1);
      this.playTone(880, "sine", 0.28, 0.24, 0.11);
    }
  }

  playWin() {
    if (!this._playSample("win", 0.95)) {
      [523, 659, 784, 1046, 1318].forEach((f, i) =>
        this.playTone(f, "sine", 0.24, i * 0.08, 0.13)
      );
    }
  }

  playAlert() {
    this.playTone(310, "sawtooth", 0.12, 0, 0.08);
    this.playTone(240, "sawtooth", 0.16, 0.1, 0.08);
  }

  playSweet() {
    this.playTone(523, "sine", 0.18, 0, 0.11);
    this.playTone(659, "sine", 0.18, 0.07, 0.11);
    this.playTone(784, "sine", 0.22, 0.14, 0.11);
    this.playTone(1046, "sine", 0.28, 0.21, 0.12);
  }

  playSplash() {
    if (!this._playSample("splash", 0.9)) {
      this.playTone(420, "sine", 0.1, 0, 0.1);
      this.playTone(290, "triangle", 0.14, 0.05, 0.08);
    }
  }

  playBoom() {
    if (!this._playSample("boom", 0.95)) {
      this.playTone(170, "sawtooth", 0.18, 0, 0.14);
      this.playTone(95, "triangle", 0.24, 0.06, 0.14);
    }
  }

  playStone() {
    if (!this._playSample("stone", 0.95)) {
      this.playTone(920, "triangle", 0.045, 0, 0.16);
      this.playTone(460, "sine", 0.055, 0.015, 0.11);
    }
  }

  playPop(tier = 0) {
    if (tier <= 3 && this._playSample("pop", 0.88)) return;
    const base = 380 + Math.min(9, tier) * 72;
    this.playTone(base, "sine", 0.11, 0, 0.13);
    this.playTone(base * 1.35, "triangle", 0.14, 0.045, 0.11);
  }

  playFlip() {
    if (!this._playSample("flip", 0.92)) {
      this.playTone(580, "triangle", 0.055, 0, 0.11);
      this.playTone(860, "sine", 0.05, 0.025, 0.08);
    }
  }

  playMatch(streak = 1) {
    if (streak <= 1 && this._playSample("match", 0.92)) return;
    const shift = Math.pow(1.06, Math.min(6, Math.max(0, streak - 1)));
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.playTone(f * shift, "sine", 0.18, i * 0.055, 0.12);
    });
  }

  // ============== Layered Monopoly & UNO Dedicated SFX Hooks (Wave D Ready) ==============
  // Automatically prefer Colab-generated dedicated SFX once imported into SFX_PATHS;
  // until then, deliver crisp, warm, volume-balanced multi-layered tactile audio that never masks BGM.

  playMonopolyDiceRoll() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.mono_dice_roll && this._playSample("mono_dice_roll", 0.92, { rateJitter: 0.04 })) return;
    this._playSample("dice", 0.85, { rateJitter: 0.06 });
    // Subtle wooden cup rattle layer for tactile depth
    [
      [0.02, 1950, 0.11],
      [0.10, 1680, 0.15],
      [0.21, 1480, 0.14],
      [0.33, 1820, 0.10],
    ].forEach(([d, f, v]) => this._playWoodClick(d, f, v));
  }

  playMonopolyDiceLand(steps = 1) {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.mono_dice_land && this._playSample("mono_dice_land", 0.9)) return;
    this._playWoodClick(0, 1180, 0.19);
    const root = steps >= 5 ? 783.99 : 659.25;
    this.playTone(root, "triangle", 0.09, 0.015, 0.085);
    this.playTone(root * 1.25, "sine", 0.14, 0.055, 0.075);
  }

  playMonopolyHop(stepIdx = 0) {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.mono_hop && this._playSample("mono_hop", 0.78, { rateJitter: 0.05 })) return;
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime;
      const scaleNotes = [392, 440, 493.88, 523.25, 587.33, 659.25];
      const base = scaleNotes[Math.max(0, stepIdx) % scaleNotes.length];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const peak = Math.min(0.32, 0.064 * this._sfxScale());
      osc.type = "triangle";
      osc.frequency.setValueAtTime(base * 0.88, t0);
      osc.frequency.exponentialRampToValueAtTime(base * 1.26, t0 + 0.06);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.009);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.078);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.085);
      this._playWoodClick(0.045, 1420 + (stepIdx % 4) * 90, 0.075);
    } catch (e) {}
  }

  playMonopolyCoin(isGain = true) {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.mono_coin_fly && this._playSample("mono_coin_fly", 0.84, { rateJitter: 0.04 })) return;
    if (isGain) {
      this._playSample("coin", 0.78, { rateJitter: 0.03 });
      this.playTone(1046.5, "sine", 0.09, 0.03, 0.065);
      this.playTone(1567.98, "sine", 0.16, 0.085, 0.07);
    } else {
      this._playWoodClick(0, 1240, 0.12);
      this.playTone(587.33, "triangle", 0.09, 0, 0.07);
      this.playTone(440, "triangle", 0.13, 0.055, 0.065);
    }
  }

  playMonopolyCardFlip() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.mono_card_flip && this._playSample("mono_card_flip", 0.88)) return;
    this._playSample("flip", 0.82);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.playTone(f, "sine", 0.13, 0.04 + i * 0.045, 0.06);
    });
  }

  playMonopolyBuyBuild(level = 1) {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.mono_buy_build && this._playSample("mono_buy_build", 0.9)) return;
    this._playSample("build", 0.85);
    const notes = level >= 3
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
      : level === 2
        ? [440, 554.37, 659.25, 880]
        : [392, 493.88, 587.33];
    notes.forEach((f, i) => this.playTone(f, "triangle", 0.16, 0.03 + i * 0.055, 0.075));
  }

  playMonopolyBankrupt() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.mono_bankrupt && this._playSample("mono_bankrupt", 0.92)) return;
    this._playSample("lose", 0.85);
    [329.63, 293.66, 246.94, 196.0].forEach((f, i) => {
      this.playTone(f, "triangle", 0.24, i * 0.11, 0.095);
    });
  }

  playMonopolyVictory() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.mono_victory && this._playSample("mono_victory", 0.94)) return;
    this._playSample("win", 0.9);
    [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((f, i) => {
      this.playTone(f, i % 2 === 0 ? "triangle" : "sine", 0.26, 0.04 + i * 0.068, 0.085);
    });
  }

  playUnoPlay() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.uno_play && this._playSample("uno_play", 0.88, { rateJitter: 0.05 })) return;
    this._playSample("card", 0.88, { rateJitter: 0.05 });
    this._playWoodClick(0.012, 1380, 0.11);
  }

  playUnoDraw() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.uno_draw && this._playSample("uno_draw", 0.84, { rateJitter: 0.06 })) return;
    this._playSample("flip", 0.86, { rateJitter: 0.06 });
  }

  playUnoPenalty(count = 2) {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.uno_penalty && this._playSample("uno_penalty", 0.92)) return;
    const hits = count >= 4 ? [311.13, 277.18, 233.08, 185.0] : [349.23, 277.18, 220.0];
    this._playWoodClick(0, 880, 0.2);
    hits.forEach((f, i) => {
      this.playTone(f, "triangle", 0.16, i * 0.075, 0.105);
    });
  }

  playUnoWild() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.uno_wild && this._playSample("uno_wild", 0.9)) return;
    [523.25, 659.25, 783.99, 987.77, 1174.66].forEach((f, i) => {
      this.playTone(f, "sine", 0.19, i * 0.045, 0.085);
    });
  }

  playUnoCall() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.uno_call && this._playSample("uno_call", 0.94)) return;
    this._playSample("achievement", 0.72);
    [659.25, 880, 1046.5, 1318.51].forEach((f, i) => {
      this.playTone(f, "triangle", 0.18, i * 0.05, 0.095);
    });
  }

  playUnoAction(kind = "skip") {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.uno_action && this._playSample("uno_action", 0.9)) return;
    if (kind === "reverse") {
      [523.25, 698.46, 587.33, 880].forEach((f, i) => this.playTone(f, "sine", 0.11, i * 0.045, 0.085));
    } else {
      this._playWoodClick(0, 1040, 0.18);
      this.playTone(440, "triangle", 0.1, 0, 0.09);
      this.playTone(311.13, "triangle", 0.15, 0.07, 0.085);
    }
  }

  playUnoVictory() {
    if (this.sfxMuted || !this.unlocked || this.sfxVolume <= 0) return;
    if (SFX_PATHS.uno_victory && this._playSample("uno_victory", 0.94)) return;
    this._playSample("win", 0.9);
    [587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => {
      this.playTone(f, "triangle", 0.24, 0.03 + i * 0.065, 0.085);
    });
  }

  // ============== Wave-2 Layered 6-Game Dedicated SFX Hooks (22 Channels, Colab-Ready) ==============
  // Each hook first checks _playSample("<key>") so dropping generated audio into SFX_PATHS / OGG_AVAILABLE
  // seamlessly upgrades to sampled SFX with zero gameplay code changes and zero HTTP 404s until shipped.

  // --- 1. Ludo / 飞行棋 (6) ---
  playLudoDiceRoll() {
    if (!this.sfxOn) return;
    if (this._playSample("ludo_dice_roll", 0.92, { rateJitter: 0.04 })) return;
    this._playSample("dice", 0.72, { rateJitter: 0.06 });
    [
      [0.01, 1880, 0.11],
      [0.08, 1620, 0.14],
      [0.17, 1450, 0.14],
      [0.27, 1740, 0.11],
      [0.38, 1980, 0.08],
    ].forEach(([d, f, v]) => this._playWoodClick(d, f, v));
  }

  playLudoDiceLand(steps = 1) {
    if (!this.sfxOn) return;
    if (this._playSample("ludo_dice_land", 0.9)) return;
    const s = Math.max(1, Math.min(6, Number(steps) || 1));
    this._playWoodClick(0, 1280, 0.18);
    if (s >= 6) {
      [783.99, 987.77, 1174.66].forEach((f, i) => {
        this.playTone(f, i === 0 ? "triangle" : "sine", 0.14, 0.012 + i * 0.042, 0.085);
      });
    } else {
      const root = 523.25 + (s - 1) * 34;
      this.playTone(root, "triangle", 0.085, 0.012, 0.08);
      this.playTone(root * 1.25, "sine", 0.12, 0.05, 0.07);
    }
  }

  playLudoFly(isShortcut = false) {
    if (!this.sfxOn) return;
    if (this._playSample("ludo_fly", 0.88, { rateJitter: 0.04 })) return;
    const mode = typeof isShortcut === "string" ? isShortcut.toLowerCase() : (isShortcut ? "shortcut" : "hop");
    if (mode === "shortcut" || mode === "super" || mode === "fly") {
      this._playSoftNoise({ delay: 0, duration: 0.17, freq: 1950, q: 1.4, vol: 0.11, decay: 0.055 });
      this._playSweep({ startFreq: 440, endFreq: 940, type: "sine", duration: 0.19, delay: 0.01, vol: 0.095 });
      [659.25, 880, 1318.51].forEach((f, i) => {
        this.playTone(f, "triangle", 0.15, 0.04 + i * 0.05, 0.075);
      });
    } else if (mode === "takeoff") {
      this._playWoodClick(0, 1580, 0.12);
      this._playSweep({ startFreq: 340, endFreq: 740, type: "triangle", duration: 0.15, delay: 0.01, vol: 0.09 });
      this.playTone(880, "sine", 0.12, 0.09, 0.07);
    } else if (mode === "jump" || mode === "boost") {
      this._playSweep({ startFreq: 480, endFreq: 784, type: "triangle", duration: 0.09, delay: 0, vol: 0.085 });
      this._playSweep({ startFreq: 659, endFreq: 1046.5, type: "sine", duration: 0.11, delay: 0.065, vol: 0.085 });
    } else {
      this._playSweep({ startFreq: 430, endFreq: 640, type: "sine", duration: 0.068, delay: 0, vol: 0.075 });
      this._playWoodClick(0.036, 1520, 0.075);
    }
  }

  playLudoKick() {
    if (!this.sfxOn) return;
    if (this._playSample("ludo_kick", 0.92)) return;
    this._playSweep({ startFreq: 270, endFreq: 98, type: "triangle", duration: 0.11, delay: 0, vol: 0.13 });
    this._playSoftNoise({ delay: 0.005, duration: 0.05, freq: 1120, q: 1.8, vol: 0.16, decay: 0.014 });
    this._playSweep({ startFreq: 760, endFreq: 280, type: "sine", duration: 0.2, delay: 0.055, vol: 0.09 });
  }

  playLudoGoal(isFinish = false) {
    if (!this.sfxOn) return;
    if (this._playSample("ludo_goal", 0.94)) return;
    this._playSoftNoise({ delay: 0.02, duration: 0.09, freq: 2600, q: 1.6, vol: 0.08, decay: 0.03 });
    const notes = isFinish
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0]
      : [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, i) => {
      this.playTone(f, i % 2 === 0 ? "triangle" : "sine", 0.2, i * 0.055, 0.088);
    });
  }

  playLudoVictory() {
    if (!this.sfxOn) return;
    if (this._playSample("ludo_victory", 0.95)) return;
    this._playSample("win", 0.85);
    this.playTone(261.63, "triangle", 0.42, 0, 0.075);
    [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((f, i) => {
      this.playTone(f, i % 2 === 0 ? "triangle" : "sine", 0.25, 0.03 + i * 0.065, 0.085);
    });
  }

  // --- 2. Memory / 翻翻乐 (4) ---
  playMemoryFlip() {
    if (!this.sfxOn) return;
    if (this._playSample("memory_flip", 0.88, { rateJitter: 0.05 })) return;
    this._playSoftNoise({ delay: 0, duration: 0.042, freq: 2200, q: 1.8, vol: 0.12, decay: 0.011 });
    this._playSweep({ startFreq: 480, endFreq: 790, type: "triangle", duration: 0.062, delay: 0.008, vol: 0.075 });
  }

  playMemoryMatch(streak = 1) {
    if (!this.sfxOn) return;
    if (this._playSample("memory_match", 0.9)) return;
    const s = Math.max(1, Math.min(7, Number(streak) || 1));
    const lift = Math.pow(1.06, s - 1);
    const triad = s >= 3 ? [523.25, 659.25, 783.99, 1046.5, 1318.51] : [523.25, 659.25, 783.99, 1046.5];
    triad.forEach((f, i) => {
      this.playTone(f * lift, i % 2 === 0 ? "sine" : "triangle", 0.19, i * 0.048, 0.092);
    });
  }

  playMemoryMismatch() {
    if (!this.sfxOn) return;
    if (this._playSample("memory_mismatch", 0.84)) return;
    this._playWoodClick(0, 960, 0.1);
    this.playTone(392.0, "triangle", 0.11, 0.01, 0.082);
    this.playTone(329.63, "triangle", 0.15, 0.09, 0.078);
  }

  playMemoryUrgentTick(level = 1) {
    if (!this.sfxOn) return;
    if (this._playSample("memory_urgent_tick", 0.78)) return;
    const lvl = Math.max(1, Math.min(3, Number(level) || 1));
    const pitch = lvl >= 2 ? 960 : 820;
    const vol = lvl >= 2 ? 0.082 : 0.062;
    this._playWoodClick(0, 1480 + lvl * 140, 0.095);
    this.playTone(pitch, "sine", 0.055, 0, vol);
    if (lvl >= 2) {
      this.playTone(pitch * 1.15, "sine", 0.05, 0.095, vol * 0.78);
    }
  }

  // --- 3. Gomoku / 五子棋 (3) ---
  playGomokuPlace(isBlack = true) {
    if (!this.sfxOn) return;
    if (this._playSample("gomoku_place", 0.92, { rateJitter: 0.04 })) return;
    if (isBlack) {
      this._playWoodClick(0, 1460, 0.2);
      this.playTone(340, "sine", 0.055, 0, 0.088);
      this.playTone(960, "triangle", 0.028, 0, 0.082);
    } else {
      this._playWoodClick(0, 1780, 0.19);
      this.playTone(410, "sine", 0.05, 0, 0.082);
      this.playTone(1140, "triangle", 0.026, 0, 0.078);
    }
  }

  playGomokuUndo() {
    if (!this.sfxOn) return;
    if (this._playSample("gomoku_undo", 0.86)) return;
    this._playSoftNoise({ delay: 0, duration: 0.036, freq: 1620, q: 2.0, vol: 0.1, decay: 0.01 });
    this._playSweep({ startFreq: 680, endFreq: 440, type: "sine", duration: 0.095, delay: 0.005, vol: 0.08 });
    this.playTone(523.25, "triangle", 0.08, 0.055, 0.058);
  }

  playGomokuWin() {
    if (!this.sfxOn) return;
    if (this._playSample("gomoku_win", 0.94)) return;
    this._playSample("win", 0.78);
    // Warm pentatonic koto/guzheng victory sweep
    [523.25, 587.33, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
      this.playTone(f, i % 2 === 0 ? "triangle" : "sine", 0.26, i * 0.052, 0.092);
    });
  }

  // --- 4. Suika / 合成大水豚 (4) ---
  playSuikaDrop(tier = 0) {
    if (!this.sfxOn) return;
    if (this._playSample("suika_drop", 0.86, { rateJitter: 0.05 })) return;
    const t = Math.max(0, Math.min(9, Number(tier) || 0));
    this._playSweep({
      startFreq: 360 - t * 15,
      endFreq: 210 - t * 8,
      type: "sine",
      duration: 0.072,
      delay: 0,
      vol: 0.088,
    });
    this._playSweep({
      startFreq: 235 - t * 7,
      endFreq: 335 - t * 11,
      type: "triangle",
      duration: 0.062,
      delay: 0.044,
      vol: 0.068,
    });
  }

  playSuikaMerge(tier = 1, combo = 1) {
    if (!this.sfxOn) return;
    if (this._playSample("suika_merge", 0.9, { rateJitter: 0.04 })) return;
    const t = Math.max(0, Math.min(9, Number(tier) || 1));
    const c = Math.max(1, Math.min(6, Number(combo) || 1));
    const comboLift = Math.pow(1.05, c - 1);
    const base = (310 + t * 42) * comboLift;
    this._playSweep({ startFreq: base * 0.82, endFreq: base * 1.62, type: "sine", duration: 0.082, delay: 0, vol: 0.1 });
    this.playTone(base * 1.25, "triangle", 0.11, 0.028, 0.085);
    this.playTone(base * 1.5, "sine", 0.14, 0.06, 0.078);
    this._playWoodClick(0.008, 1950 + t * 90, 0.075);
  }

  playSuikaEvolve(tier = 6) {
    if (!this.sfxOn) return;
    if (this._playSample("suika_evolve", 0.94)) return;
    const t = Math.max(5, Math.min(9, Number(tier) || 6));
    const shift = Math.pow(1.045, t - 6);
    this._playSoftNoise({ delay: 0.02, duration: 0.11, freq: 2900, q: 1.5, vol: 0.085, decay: 0.036 });
    [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => {
      this.playTone(f * shift, i % 2 === 0 ? "triangle" : "sine", 0.22, i * 0.046, 0.092);
    });
  }

  playSuikaDanger() {
    if (!this.sfxOn) return;
    const now = Date.now();
    if (now - this._lastSuikaDangerAt < 650) return;
    this._lastSuikaDangerAt = now;
    if (this._playSample("suika_danger", 0.84)) return;
    this.playTone(523.25, "triangle", 0.095, 0, 0.078);
    this.playTone(440.0, "triangle", 0.12, 0.105, 0.072);
  }

  // --- 5. Reaction / 闪电反应对决 (3) ---
  playReactionSignal(isFake = false) {
    if (!this.sfxOn) return;
    if (this._playSample("reaction_signal", 0.9)) return;
    if (isFake) {
      this._playSweep({ startFreq: 290, endFreq: 190, type: "triangle", duration: 0.13, delay: 0, vol: 0.105, attack: 0.005 });
      this._playSoftNoise({ delay: 0.01, duration: 0.055, freq: 760, q: 2.0, vol: 0.12, decay: 0.016 });
    } else {
      this._playWoodClick(0, 2250, 0.11);
      this.playTone(1046.5, "sine", 0.11, 0, 0.105);
      this.playTone(1567.98, "triangle", 0.14, 0.02, 0.085);
    }
  }

  playReactionJudge(grade = "good") {
    if (!this.sfxOn) return;
    if (this._playSample("reaction_judge", 0.9)) return;
    const g = String(grade || "good").trim().toLowerCase();
    if (g === "s" || g === "god" || g === "godlike" || g === "lightning" || g === "perfect") {
      this._playWoodClick(0, 2350, 0.13);
      [880, 1108.73, 1318.51, 1760].forEach((f, i) => {
        this.playTone(f, i % 2 === 0 ? "triangle" : "sine", 0.16, i * 0.032, 0.095);
      });
    } else if (g === "a" || g === "fast" || g === "flash" || g === "great") {
      [783.99, 1174.66, 1567.98].forEach((f, i) => {
        this.playTone(f, "sine", 0.15, i * 0.038, 0.09);
      });
    } else if (g === "b" || g === "agile" || g === "good") {
      this.playTone(659.25, "sine", 0.11, 0, 0.088);
      this.playTone(987.77, "sine", 0.14, 0.045, 0.085);
    } else if (g === "c" || g === "steady" || g === "ok" || g === "slow") {
      this.playTone(523.25, "triangle", 0.1, 0, 0.082);
      this.playTone(659.25, "sine", 0.12, 0.055, 0.075);
    } else {
      // foul / miss / trap / false_start
      this._playWoodClick(0, 820, 0.16);
      this._playSweep({ startFreq: 265, endFreq: 145, type: "triangle", duration: 0.17, delay: 0.01, vol: 0.105 });
    }
  }

  playReactionStreak(streak = 2) {
    if (!this.sfxOn) return;
    if (this._playSample("reaction_streak", 0.9)) return;
    const s = Math.max(2, Math.min(6, Number(streak) || 2));
    const lift = Math.pow(1.06, s - 2);
    this._playSoftNoise({ delay: 0, duration: 0.095, freq: 1850, q: 1.5, vol: 0.1, decay: 0.032 });
    [587.33, 739.99, 880, 1174.66].forEach((f, i) => {
      this.playTone(f * lift, "triangle", 0.16, 0.02 + i * 0.042, 0.085);
    });
  }

  // --- 6. Rhythm / 橘子节拍战 (2) ---
  playRhythmJudge(grade = "perfect", combo = 1, lane = null) {
    if (!this.sfxOn) return;
    if (this._playSample("rhythm_judge", 0.88, { rateJitter: 0.03 })) return;
    const g = String(grade || "perfect").trim().toLowerCase();
    const c = Math.max(1, Math.min(25, Number(combo) || 1));
    const comboLift = 1 + Math.min(0.18, (c - 1) * 0.008);
    const laneSteps = [1.0, 1.059, 1.122, 1.189];
    const laneMul = lane !== null && Number.isFinite(Number(lane)) ? laneSteps[Math.abs(Math.trunc(Number(lane))) % 4] : 1.0;

    if (g === "perfect" || g === "p") {
      this._playWoodClick(0, 2120, 0.14);
      this.playTone(1046.5 * comboLift * laneMul, "sine", 0.095, 0, 0.095);
      this.playTone(1567.98 * comboLift, "triangle", 0.11, 0.018, 0.072);
    } else if (g === "great" || g === "gr") {
      this._playWoodClick(0, 1680, 0.12);
      this.playTone(880 * laneMul, "sine", 0.088, 0, 0.088);
    } else if (g === "good" || g === "gd") {
      this._playWoodClick(0, 1280, 0.1);
      this.playTone(659.25 * laneMul, "triangle", 0.078, 0, 0.076);
    } else {
      // miss
      this._playSweep({ startFreq: 215, endFreq: 138, type: "triangle", duration: 0.095, delay: 0, vol: 0.075 });
    }
  }

  playRhythmFever(active = true) {
    if (!this.sfxOn) return;
    if (this._playSample("rhythm_fever", 0.92)) return;
    if (active) {
      this._playSoftNoise({ delay: 0, duration: 0.12, freq: 2450, q: 1.5, vol: 0.1, decay: 0.04 });
      [587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => {
        this.playTone(f, i % 2 === 0 ? "triangle" : "sine", 0.2, i * 0.045, 0.09);
      });
    } else {
      this._playSweep({ startFreq: 880, endFreq: 523.25, type: "sine", duration: 0.16, delay: 0, vol: 0.068 });
    }
  }
}

export const sound = new SoundManager();

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("pointerdown", () => sound.unlock(), { once: true, passive: true });
  window.addEventListener("keydown", () => sound.unlock(), { once: true, passive: true });
}
