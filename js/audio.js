// Hybrid Audio Engine: Colab GPU custom MP3 BGM & SFX with seamless WebAudio fallback
import { createSafeStorage } from "./core/rules.js?v=17";

const STORAGE_KEY = "capy_audio_prefs_v2";
const audioStorage = createSafeStorage();

const AUDIO_VER = "17";

function resolveAsset(relPath) {
  if (window.__INLINE_ASSETS__ && window.__INLINE_ASSETS__[relPath]) {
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
  cn:     "assets/audio/bgm_cn.mp3",
  vn:     "assets/audio/bgm_vn.mp3",
  uno:    "assets/audio/bgm_uno.mp3",
  arcade: "assets/audio/bgm_arcade.mp3",
};

const SFX_PATHS = {
  dice:   "assets/audio/sfx_dice.mp3",
  build:  "assets/audio/sfx_build.mp3",
  coin:   "assets/audio/sfx_coin.mp3",
  card:   "assets/audio/sfx_card.mp3",
  plane:  "assets/audio/sfx_plane.mp3",
  win:    "assets/audio/sfx_win.mp3",
  splash: "assets/audio/sfx_splash.mp3",
  boom:   "assets/audio/sfx_boom.mp3",
  stone:  "assets/audio/sfx_stone.mp3",
  pop:    "assets/audio/sfx_pop.mp3",
  flip:   "assets/audio/sfx_flip.mp3",
  match:  "assets/audio/sfx_match.mp3",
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
    this.sfxPreloaded = false;
    this.unlocked = false;

    const saved = audioStorage.readJson(STORAGE_KEY, {});
    if (saved && typeof saved.bgmMuted === "boolean") this.bgmMuted = saved.bgmMuted;
    if (saved && typeof saved.sfxMuted === "boolean") this.sfxMuted = saved.sfxMuted;
  }

  _savePrefs() {
    audioStorage.writeJson(STORAGE_KEY, { bgmMuted: this.bgmMuted, sfxMuted: this.sfxMuted });
  }

  _ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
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

  _preloadSfx() {
    if (this.sfxPreloaded) return;
    this.sfxPreloaded = true;
    const entries = Object.entries(SFX_PATHS);
    entries.forEach(([key, rel], idx) => {
      // Stagger SFX fetches slightly so iOS Safari never starves priority image downloads
      const tid = setTimeout(() => {
        this._preloadTimers.delete(tid);
        const src = resolveAsset(rel);
        this._fetchRawSfx(key, src);
      }, idx * 80);
      this._preloadTimers.add(tid);
    });
  }

  _fetchRawSfx(key, src) {
    if (this.sfxRawBuffers[key] || this.sfxLoading[key]) return;
    if (typeof src === "string" && src.startsWith("data:")) {
      try {
        const ab = dataUrlToArrayBuffer(src);
        if (ab) this.sfxRawBuffers[key] = ab;
      } catch (e) {}
      return;
    }
    this.sfxLoading[key] = true;
    fetch(src)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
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
        (decoded) => { this.sfxBuffers[key] = decoded; },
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
          this._fetchRawSfx(key, resolveAsset(SFX_PATHS[key]));
        }
      }
    });
  }

  unlock() {
    this.unlocked = true;
    this._ensureCtx();
    this._preloadSfx();
    this._decodeAllSfx();
    if (this.currentBgmKey && !this.bgmMuted) {
      this.playBgm(this.currentBgmKey);
    }
  }

  playBgm(key) {
    if (!BGM_PATHS[key]) return;
    if (this.currentBgmKey && this.currentBgmKey !== key) {
      const prev = this.bgmAudios[this.currentBgmKey];
      if (prev) {
        prev.pause();
        prev.currentTime = 0;
      }
    }
    this.currentBgmKey = key;
    if (this.bgmMuted || !this.unlocked) return;

    let audio = this.bgmAudios[key];
    if (!audio) {
      audio = new Audio(resolveAsset(BGM_PATHS[key]));
      audio.loop = true;
      audio.volume = this.bgmVolume;
      this.bgmAudios[key] = audio;
    }
    audio.volume = this.bgmVolume;
    if (audio.paused) {
      audio.play().catch(() => {});
    }
  }

  stopBgm() {
    Object.values(this.bgmAudios).forEach((a) => {
      try {
        a.pause();
      } catch (e) {}
    });
  }

  toggleBgm() {
    this.bgmMuted = !this.bgmMuted;
    this._savePrefs();
    if (this.bgmMuted) {
      this.stopBgm();
    } else {
      this.unlock();
      if (this.currentBgmKey) this.playBgm(this.currentBgmKey);
    }
    return !this.bgmMuted;
  }

  toggleSfx() {
    this.sfxMuted = !this.sfxMuted;
    this._savePrefs();
    return !this.sfxMuted;
  }

  playTone(freq, type = "sine", duration = 0.12, delay = 0, vol = 0.12) {
    if (this.sfxMuted) return;
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration);
    } catch (e) {}
  }

  _playSample(key, volumeMul = 1.0, { rateJitter = 0 } = {}) {
    if (this.sfxMuted) return false;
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

    const rel = SFX_PATHS[key];
    if (!rel) return false;
    try {
      let base = this.sfxFallbackNodes[key];
      if (!base) {
        base = new Audio(resolveAsset(rel));
        base.preload = "auto";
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
      gain.gain.setValueAtTime(vol, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      noise.start(t0);
    } catch (e) {}
  }

  playHop() {
    if (this.sfxMuted) return;
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(420, t0);
      osc.frequency.exponentialRampToValueAtTime(590, t0 + 0.055);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.068, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.072);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.078);
    } catch (e) {}
  }

  playDiceDone() {
    if (this.sfxMuted) return;
    this.playTone(880, "sine", 0.11, 0, 0.055);
  }

  playDice() {
    if (!this._playSample("dice", 1.0, { rateJitter: 0.05 })) {
      // Realistic woody tabletop dice bounce fallback (never cartoon tones)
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
}

export const sound = new SoundManager();

window.addEventListener("pointerdown", () => sound.unlock(), { once: true });
window.addEventListener("keydown", () => sound.unlock(), { once: true });
