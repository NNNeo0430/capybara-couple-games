// Character Figurine Skins Manager (Lulu & Lumei) — Priority Loading + Auto-Retry for iOS Safari
import { t, tShort, getLangMode } from "./i18n.js?v=22";
import { createSafeStorage } from "./core/rules.js?v=22";

const SKIN_STORAGE_KEY = "capy_skins_v90";
const skinStorage = createSafeStorage();
const ASSET_VER = "20";

export function resolveImageAsset(relPath) {
  if (window.__INLINE_ASSETS__ && window.__INLINE_ASSETS__[relPath]) {
    return window.__INLINE_ASSETS__[relPath];
  }
  return `./${relPath}?v=${ASSET_VER}`;
}

function loadImageWithRetry(relPath, maxRetries = 3) {
  const img = new Image();
  img.decoding = "async";
  const baseSrc = resolveImageAsset(relPath);
  const isData = typeof baseSrc === "string" && baseSrc.startsWith("data:");
  let attempt = 0;
  if (!isData) {
    img.addEventListener("error", () => {
      if (attempt >= maxRetries) return;
      attempt += 1;
      const delay = attempt === 1 ? 1000 : attempt === 2 ? 2400 : 4500;
      setTimeout(() => {
        const sep = baseSrc.includes("?") ? "&" : "?";
        img.src = `${baseSrc}${sep}rt=${attempt}`;
      }, delay);
    });
  }
  img.src = baseSrc;
  return img;
}

export const SKIN_CATALOG = {
  0: [
    { id: "classic", zh: "经典手办", vi: "Cổ điển", tagZh: "磨砂原版", tagVi: "Bản gốc", file: "assets/images/lulu_classic.webp" },
    { id: "bag",     zh: "黑袋蒙面", vi: "Túi đen",  tagZh: "青蛙挎包", tagVi: "Túi ếch", file: "assets/images/lulu_bag.webp" },
    { id: "fox",     zh: "狐狸尼克", vi: "Cáo Nick", tagZh: "动物城",   tagVi: "Zootopia", file: "assets/images/lulu_fox.webp" },
  ],
  1: [
    { id: "classic", zh: "经典手办",   vi: "Cổ điển",   tagZh: "粉嫩原版", tagVi: "Bản gốc",  file: "assets/images/lumei_classic.webp" },
    { id: "bag",     zh: "黑袋双马尾", vi: "Túi 2 bím", tagZh: "彩虹波点", tagVi: "Chấm bi",  file: "assets/images/lumei_bag.webp" },
    { id: "bunny",   zh: "兔警官朱迪", vi: "Thỏ Judy",  tagZh: "动物城",   tagVi: "Zootopia", file: "assets/images/lumei_bunny.webp" },
  ],
};

export const MAP_IMAGE_FILES = {
  cn: "assets/images/map_cn.webp",
  vn: "assets/images/map_vn.webp",
};

export const TILE_ATLAS_FILES = {
  cn: "assets/images/tiles_cn.webp",
  vn: "assets/images/tiles_vn.webp",
};

export const ARCADE_IMAGE_FILES = {
  bg_ludo:        "assets/images/bg_ludo.webp",
  bg_memory:      "assets/images/bg_memory.webp",
  bg_gomoku:      "assets/images/bg_gomoku.webp",
  bg_suika:       "assets/images/bg_suika.webp",
  bg_uno:         "assets/images/bg_uno.webp",
  bg_reaction:    "assets/images/bg_reaction.webp",
  bg_rhythm:      "assets/images/bg_rhythm.webp",
  uno_card_back:  "assets/images/uno_card_back.webp",
  card_monopoly:  "assets/images/card_monopoly.webp",
  card_uno:       "assets/images/card_uno.webp",
  card_ludo:      "assets/images/card_ludo.webp",
  card_memory:    "assets/images/card_memory.webp",
  card_gomoku:    "assets/images/card_gomoku.webp",
  card_suika:     "assets/images/card_suika.webp",
  card_reaction:  "assets/images/card_reaction.webp",
  card_rhythm:    "assets/images/card_rhythm.webp",
  ludo_ai_kiwi:   "assets/images/ludo_ai_kiwi.webp",
  ludo_ai_taro:   "assets/images/ludo_ai_taro.webp",
  food_card_back: "assets/images/food_card_back.webp",
  food_0:         "assets/images/food_0.webp",
  food_1:         "assets/images/food_1.webp",
  food_2:         "assets/images/food_2.webp",
  food_3:         "assets/images/food_3.webp",
  food_4:         "assets/images/food_4.webp",
  food_5:         "assets/images/food_5.webp",
  food_6:         "assets/images/food_6.webp",
  food_7:         "assets/images/food_7.webp",
  food_8:         "assets/images/food_8.webp",
  food_9:         "assets/images/food_9.webp",
  food_10:        "assets/images/food_10.webp",
  food_11:        "assets/images/food_11.webp",
  suika_0:        "assets/images/suika_0.webp",
  suika_1:        "assets/images/suika_1.webp",
  suika_2:        "assets/images/suika_2.webp",
  suika_3:        "assets/images/suika_3.webp",
  suika_4:        "assets/images/suika_4.webp",
  suika_5:        "assets/images/suika_5.webp",
  suika_6:        "assets/images/suika_6.webp",
  suika_7:        "assets/images/suika_7.webp",
  suika_8:        "assets/images/suika_8.webp",
  suika_9:        "assets/images/suika_9.webp",
};

export const BADGE_IMAGE_FILES = {
  first_win:        "assets/badges/badge_first_win.webp",
  streak_3:         "assets/badges/badge_streak_3.webp",
  streak_5:         "assets/badges/badge_streak_5.webp",
  couple_5:         "assets/badges/badge_couple_5.webp",
  veteran_10:       "assets/badges/badge_veteran_10.webp",
  explorer_4:       "assets/badges/badge_explorer_4.webp",
  grand_tour_8:     "assets/badges/badge_grand_tour_8.webp",
  perfect_legend:   "assets/badges/badge_perfect_legend.webp",
  monopoly_tycoon:  "assets/badges/badge_monopoly_tycoon.webp",
  uno_ace:          "assets/badges/badge_uno_ace.webp",
  suika_king:       "assets/badges/badge_suika_king.webp",
  arcade_speedster: "assets/badges/badge_arcade_speedster.webp",
};

export function getBadgeImgSrc(achievementId) {
  const file = BADGE_IMAGE_FILES[achievementId];
  return file ? resolveImageAsset(file) : "";
}

export const skinImages = { 0: {}, 1: {} };
export const mapImages = {};
export const tileAtlasImages = {};
export const arcadeImages = {};
export const activeSkins = { 0: "classic", 1: "classic" };

export function ensureMapAssetsLoaded(mapKey) {
  const k = mapKey === "vn" ? "vn" : "cn";
  if (!mapImages[k] && MAP_IMAGE_FILES[k]) {
    mapImages[k] = loadImageWithRetry(MAP_IMAGE_FILES[k], 4);
  }
  if (!tileAtlasImages[k] && TILE_ATLAS_FILES[k]) {
    tileAtlasImages[k] = loadImageWithRetry(TILE_ATLAS_FILES[k], 4);
  }
}

export function preloadMapIfIdle(mapKey) {
  const k = mapKey === "vn" ? "vn" : "cn";
  if (mapImages[k] && tileAtlasImages[k]) return;
  const run = () => ensureMapAssetsLoaded(k);
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(run, { timeout: 3000 });
  } else {
    setTimeout(run, 600);
  }
}

export function getArcadeImg(key) {
  if (!arcadeImages[key] && ARCADE_IMAGE_FILES[key]) {
    arcadeImages[key] = loadImageWithRetry(ARCADE_IMAGE_FILES[key], 3);
  }
  return arcadeImages[key] || null;
}

export function getArcadeImgSrc(key) {
  const file = ARCADE_IMAGE_FILES[key];
  return file ? resolveImageAsset(file) : "";
}

export function getSkinMeta(playerId, skinId) {
  const list = SKIN_CATALOG[playerId] || SKIN_CATALOG[0];
  return list.find((s) => s.id === skinId) || list[0];
}

export function getSkinSrc(playerId, skinId = activeSkins[playerId]) {
  const meta = getSkinMeta(playerId, skinId);
  return resolveImageAsset(meta.file);
}

export function getSkinSprite(playerId) {
  const sid = activeSkins[playerId] || "classic";
  if (!skinImages[playerId][sid]) {
    const meta = getSkinMeta(playerId, sid);
    skinImages[playerId][sid] = loadImageWithRetry(meta.file, 4);
  }
  return (skinImages[playerId] && skinImages[playerId][sid]) || null;
}

export function saveSkinsLocal() {
  skinStorage.writeJson(SKIN_STORAGE_KEY, { p0: activeSkins[0], p1: activeSkins[1] });
}

export function initAllVisualAssets(onSkinUpdated) {
  const saved = skinStorage.readJson(SKIN_STORAGE_KEY, null);
  if (saved) {
    if (SKIN_CATALOG[0].some((s) => s.id === saved.p0)) activeSkins[0] = saved.p0;
    if (SKIN_CATALOG[1].some((s) => s.id === saved.p1)) activeSkins[1] = saved.p1;
  }

  // Priority 1 (first screen): ONLY active hero sprites (2 small WebPs, ~26 KB total!).
  // Monopoly maps/atlases load lazily when Monopoly is entered (ensureMapAssetsLoaded),
  // and extra skins load lazily when the skin picker opens — saving ~1.66 MB on Lobby boot!
  [0, 1].forEach((pid) => {
    const meta = getSkinMeta(pid, activeSkins[pid]);
    skinImages[pid][meta.id] = loadImageWithRetry(meta.file, 4);
  });

  refreshSkinDOM();
  if (onSkinUpdated) onSkinUpdated();
}

export function refreshSkinDOM() {
  const mode = getLangMode();
  [0, 1].forEach((pid) => {
    const meta = getSkinMeta(pid, activeSkins[pid]);
    const src = resolveImageAsset(meta.file);
    const altLabel = pid === 0 ? tShort("噜噜", "Lulu") : tShort("噜妹", "Lumei");
    const ids =
      pid === 0
        ? ["lobby-img-lulu", "avatar-p1", "cuddle-img-lulu"]
        : ["lobby-img-lumei", "avatar-p2", "cuddle-img-lumei"];
    ids.forEach((elId) => {
      const el = document.getElementById(elId);
      if (el) {
        el.src = src;
        el.alt = altLabel;
      }
    });
    const tagEl = document.getElementById(pid === 0 ? "lobby-skin-lulu" : "lobby-skin-lumei");
    if (tagEl) tagEl.textContent = `👗 ${mode === "vi" ? meta.vi : meta.zh}`;
  });
}

export function setSkin(playerId, skinId, { save = true, onSync = null } = {}) {
  const meta = getSkinMeta(playerId, skinId);
  activeSkins[playerId] = meta.id;
  if (save) saveSkinsLocal();
  refreshSkinDOM();
  if (onSync) onSync(playerId, meta.id, meta);
  return meta;
}

export function buildSkinModalContent({ focusPlayerId, mode, myRole, onPickSkin, onPickCoupleSet }) {
  const wrap = document.createElement("div");
  wrap.className = "skin-modal-wrap";

  const presetRow = document.createElement("div");
  presetRow.className = "skin-preset-row";
  [
    { key: "classic", label: t("✨ 经典情侣套", "✨ Cổ điển CP") },
    { key: "bag",     label: t("🛍️ 黑袋蒙面CP", "🛍️ Túi đen CP") },
    { key: "zoo",     label: t("🦊 动物城警官CP", "🦊 Zootopia CP") },
  ].forEach((ps) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "skin-preset-btn";
    btn.textContent = ps.label;
    btn.onclick = () => onPickCoupleSet(ps.key);
    presetRow.appendChild(btn);
  });
  wrap.appendChild(presetRow);

  const roles = focusPlayerId === 1 ? [1, 0] : [0, 1];
  const langMode = getLangMode();
  const roleLabel = (pid) =>
    pid === 0
      ? (langMode === "vi" ? "🧡 Lulu" : langMode === "zh" ? "🧡 噜噜" : "🧡 噜噜 Lulu")
      : (langMode === "vi" ? "💖 Lumei" : langMode === "zh" ? "💖 噜妹" : "💖 噜妹 Lumei");

  roles.forEach((pid) => {
    const sec = document.createElement("div");
    sec.className = "skin-section";
    const isPartnerLocked = mode === "online" && myRole >= 0 && pid !== myRole;

    const head = document.createElement("div");
    head.className = "skin-section-head";
    head.innerHTML = `<span>${roleLabel(pid)}</span><small>${isPartnerLocked ? t("对方形象", "Nhân vật đối phương") : t("点击切换", "Chạm để đổi")}</small>`;
    sec.appendChild(head);

    const grid = document.createElement("div");
    grid.className = "skin-grid";
    SKIN_CATALOG[pid].forEach((item) => {
      const isSelected = activeSkins[pid] === item.id;
      const itemName = langMode === "vi" ? item.vi : item.zh;
      const itemSub = langMode === "vi" ? item.tagVi : item.tagZh;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `skin-item-card${isSelected ? " active" : ""}`;
      card.setAttribute("aria-pressed", String(isSelected));
      card.setAttribute("aria-label", `${roleLabel(pid)} - ${itemName} (${itemSub})`);
      if (isPartnerLocked) card.disabled = true;
      card.innerHTML = `
        <img src="${resolveImageAsset(item.file)}" alt="${itemName}" loading="lazy" decoding="async" />
        <div class="skin-item-name">${itemName}</div>
        <div class="skin-item-sub">${itemSub}</div>
      `;
      card.onclick = () => onPickSkin(pid, item.id);
      grid.appendChild(card);
    });
    sec.appendChild(grid);
    wrap.appendChild(sec);
  });

  return wrap;
}
