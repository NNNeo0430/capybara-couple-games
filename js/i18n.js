// Bilingual Chinese (zh) + Vietnamese (vi) localization & accessibility helpers
export const LANG_MODES = ["bilingual", "zh", "vi"];
export const LANG_LABELS = ["中/Việt", "纯中文", "Tiếng Việt"];

const LANG_STORAGE_KEY = "capy_lang_mode_v1";

function loadInitialLangIndex() {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY);
    if (raw === null || raw === "") return 0;
    const byName = LANG_MODES.indexOf(raw);
    if (byName !== -1) return byName;
    const num = Number(raw);
    if (Number.isInteger(num) && num >= 0 && num < LANG_MODES.length) return num;
  } catch (e) {}
  return 0;
}

export const i18nState = {
  langIndex: loadInitialLangIndex(), // 0: bilingual, 1: zh, 2: vi
};

export function getLangMode() {
  return LANG_MODES[i18nState.langIndex] || "bilingual";
}

export function getLangLabel() {
  return LANG_LABELS[i18nState.langIndex] || LANG_LABELS[0];
}

export function setLangMode(idxOrMode) {
  let nextIdx = 0;
  if (typeof idxOrMode === "string") {
    const found = LANG_MODES.indexOf(idxOrMode);
    nextIdx = found !== -1 ? found : 0;
  } else {
    const n = Number(idxOrMode);
    if (Number.isFinite(n)) {
      nextIdx = ((Math.trunc(n) % LANG_MODES.length) + LANG_MODES.length) % LANG_MODES.length;
    }
  }
  i18nState.langIndex = nextIdx;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, String(nextIdx));
  } catch (e) {}
  return {
    index: nextIdx,
    mode: getLangMode(),
    label: getLangLabel(),
  };
}

export function t(zh, vi) {
  const mode = getLangMode();
  if (mode === "zh") return zh;
  if (mode === "vi") return vi;
  return `${zh} • ${vi}`;
}

export function tShort(zh, vi) {
  const mode = getLangMode();
  if (mode === "vi") return vi;
  return zh;
}

export function cycleLangMode() {
  return setLangMode((i18nState.langIndex + 1) % LANG_MODES.length);
}

export function prefersReducedMotion() {
  try {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch (e) {
    return false;
  }
}

export function applyDomTranslations(root = document) {
  const mode = getLangMode();
  if (typeof document !== "undefined") {
    document.documentElement.lang = mode === "vi" ? "vi" : "zh-CN";
    document.title =
      mode === "zh"
        ? "水豚情侣游乐园 • 六合一"
        : mode === "vi"
          ? "Khu Vui Chơi Capybara • 6-trong-1"
          : "水豚情侣游乐园 • Khu Vui Chơi Capybara 6-in-1";
  }

  if (!root || !root.querySelectorAll) return;

  root.querySelectorAll("[data-i18n-zh][data-i18n-vi]").forEach((el) => {
    const zh = el.getAttribute("data-i18n-zh") || "";
    const vi = el.getAttribute("data-i18n-vi") || "";
    const bi = el.getAttribute("data-i18n-bi");
    const isShort = el.getAttribute("data-i18n-mode") === "short";
    const isHtml = el.getAttribute("data-i18n-html") === "1";

    let value;
    if (mode === "vi") value = vi;
    else if (mode === "zh") value = zh;
    else value = bi !== null ? bi : isShort ? zh : `${zh} • ${vi}`;

    if (isHtml) el.innerHTML = value;
    else el.textContent = value;
  });

  root.querySelectorAll("[data-i18n-placeholder-zh][data-i18n-placeholder-vi]").forEach((el) => {
    const zh = el.getAttribute("data-i18n-placeholder-zh") || "";
    const vi = el.getAttribute("data-i18n-placeholder-vi") || "";
    const bi = el.getAttribute("data-i18n-placeholder-bi");
    const val = mode === "vi" ? vi : mode === "zh" ? zh : bi !== null ? bi : `${zh} • ${vi}`;
    el.setAttribute("placeholder", val);
  });

  root.querySelectorAll("[data-i18n-aria-zh][data-i18n-aria-vi]").forEach((el) => {
    const zh = el.getAttribute("data-i18n-aria-zh") || "";
    const vi = el.getAttribute("data-i18n-aria-vi") || "";
    el.setAttribute("aria-label", t(zh, vi));
  });

  root.querySelectorAll("[data-i18n-title-zh][data-i18n-title-vi]").forEach((el) => {
    const zh = el.getAttribute("data-i18n-title-zh") || "";
    const vi = el.getAttribute("data-i18n-title-vi") || "";
    el.setAttribute("title", t(zh, vi));
  });

  root.querySelectorAll("[data-i18n-alt-zh][data-i18n-alt-vi]").forEach((el) => {
    const zh = el.getAttribute("data-i18n-alt-zh") || "";
    const vi = el.getAttribute("data-i18n-alt-vi") || "";
    el.setAttribute("alt", tShort(zh, vi));
  });
}

// Pure in-game bilingual battle reactions (tap in your own language, partner sees bilingual!)
export const QUICK_CHATS = [
  { id: "rent",  icon: "💸", zh: "哈哈收租啦！",   vi: "Haha thu tiền thuê!" },
  { id: "mercy", icon: "🙏", zh: "手下留情呀！",   vi: "Nhẹ tay thôi nhé!" },
  { id: "lucky", icon: "🍀", zh: "太欧皇了吧！",   vi: "Quá may mắn rồi!" },
  { id: "dodge", icon: "😱", zh: "好险躲过一劫！", vi: "Hú hồn thoát nạn!" },
  { id: "comeb", icon: "🔥", zh: "这局我要翻盘！", vi: "Ván này lật kèo!" },
  { id: "hurry", icon: "⚡", zh: "快点出招呀！",   vi: "Nhanh tay lên nào!" },
];

export const QUICK_EMOTES = ["❤️", "🧋", "😂", "😭", "🎉", "🔥"];
