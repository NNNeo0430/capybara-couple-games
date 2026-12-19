// Hybrid Audio Engine: Colab GPU custom MP3 BGM & SFX with seamless WebAudio fallback
const STORAGE_KEY = "capy_audio_prefs_v2";

function resolveAsset(relPath) {
  if (window.__INLINE_ASSETS__ && window.__INLINE_ASSETS__[relPath]) {
    return window.__INLINE_ASSETS__[relPath];
  }
  return `./${relPath}`;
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
    this.sfxPools = {};
    this.sfxReady = {};
    this.unlocked = false;

    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      if (typeof saved.bgmMuted === "boolean") this.bgmMuted = saved.bgmMuted;
      if (typeof saved.sfxMuted === "boolean") this.sfxMuted = saved.sfxMuted;
    } catch (e) {}

    this._preloadSfx();
  }

  _savePrefs() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ bgmMuted: this.bgmMuted, sfxMuted: this.sfxMuted })
      );
    } catch (e) {}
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

  _preloadSfx() {
    Object.entries(SFX_PATHS).forEach(([key, rel]) => {
      const src = resolveAsset(rel);
      const a = new Audio();
      a.preload = "auto";
      a.src = src;
      a.addEventListener("canplaythrough", () => {
        this.sfxReady[key] = true;
      }, { once: true });
      a.addEventListener("error", () => {
        this.sfxReady[key] = false;
      }, { once: true });
      this.sfxPools[key] = a;
    });
  }

  unlock() {
    this.unlocked = true;
    this._ensureCtx();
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

  _playSample(key, volumeMul = 1.0) {
    if (this.sfxMuted) return false;
    const base = this.sfxPools[key];
    if (!base || !this.sfxReady[key]) return false;
    try {
      const node = base.cloneNode(true);
      node.volume = Math.min(1, this.sfxVolume * volumeMul);
      node.play().catch(() => {});
      return true;
    } catch (e) {
      return false;
    }
  }

  playHop() {
    this.playTone(520, "triangle", 0.08, 0, 0.11);
    this.playTone(720, "sine", 0.07, 0.035, 0.09);
  }

  playDice() {
    if (!this._playSample("dice", 0.9)) {
      [260, 340, 290, 420, 360].forEach((f, idx) =>
        this.playTone(f, "triangle", 0.06, idx * 0.06, 0.1)
      );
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
