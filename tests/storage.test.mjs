import test from "node:test";
import assert from "node:assert/strict";
import { createSafeStorage } from "../js/core/rules.js";

function createMemoryBackend() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    _raw: map,
  };
}

test("SafeStorage: JSON & string save/load round-trip and key removal", () => {
  const backend = createMemoryBackend();
  const store = createSafeStorage(backend);

  assert.equal(store.writeJson("capy_skins_v90", { p0: "fox", p1: "bunny" }), true);
  assert.deepEqual(store.readJson("capy_skins_v90", null), { p0: "fox", p1: "bunny" });

  assert.equal(store.writeString("capy_first_turn_mode_v1", "random"), true);
  assert.equal(store.readString("capy_first_turn_mode_v1", "dice"), "random");

  assert.equal(store.writeString("capy_suika_best_v10", "2480"), true);
  assert.equal(Number(store.readString("capy_suika_best_v10", "0")), 2480);

  assert.equal(store.removeKey("capy_skins_v90"), true);
  assert.deepEqual(store.readJson("capy_skins_v90", { p0: "classic", p1: "classic" }), {
    p0: "classic",
    p1: "classic",
  });
});

test("SafeStorage: returns fallback for missing keys and recovers from corrupt JSON", () => {
  const backend = createMemoryBackend();
  const store = createSafeStorage(backend);

  assert.deepEqual(store.readJson("nonexistent", { bgmMuted: false }), { bgmMuted: false });
  assert.equal(store.readString("nonexistent", "dice"), "dice");

  // Inject corrupted JSON directly into backend
  backend._raw.set("capy_audio_prefs_v2", "{broken_json:::[[");
  assert.deepEqual(store.readJson("capy_audio_prefs_v2", { bgmMuted: false, sfxMuted: false }), {
    bgmMuted: false,
    sfxMuted: false,
  });

  // Empty string should also return fallback cleanly
  backend._raw.set("empty_key", "");
  assert.deepEqual(store.readJson("empty_key", { ok: true }), { ok: true });
});

test("SafeStorage: handles QuotaExceededError and SecurityError without throwing", () => {
  const quotaBackend = {
    getItem() {
      const err = new Error("SecurityError: blocked");
      err.name = "SecurityError";
      throw err;
    },
    setItem() {
      const err = new Error("QuotaExceededError: storage full");
      err.name = "QuotaExceededError";
      throw err;
    },
    removeItem() {
      throw new Error("Blocked");
    },
  };

  const store = createSafeStorage(quotaBackend);
  assert.equal(store.writeJson("k", { a: 1 }), false);
  assert.equal(store.writeString("k", "val"), false);
  assert.deepEqual(store.readJson("k", { fallback: true }), { fallback: true });
  assert.equal(store.readString("k", "default"), "default");
  assert.equal(store.removeKey("k"), false);
});

test("SafeStorage: handles missing/null localStorage gracefully", () => {
  const store = createSafeStorage(null);
  assert.equal(store.writeJson("k", { v: 1 }), false);
  assert.equal(store.writeString("k", "x"), false);
  assert.deepEqual(store.readJson("k", { safe: 1 }), { safe: 1 });
  assert.equal(store.readString("k", "fallback"), "fallback");
  assert.equal(store.removeKey("k"), false);

  // Undefined value cannot serialize to JSON string -> returns false safely
  const memStore = createSafeStorage(createMemoryBackend());
  assert.equal(memStore.writeJson("undef_key", undefined), false);
});
