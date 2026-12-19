// Bilingual localization & pure in-game quick chat phrases (no real-world tasks)
export const LANG_MODES = ["bilingual", "zh", "vi"];

export const i18nState = {
  langIndex: 0, // 0: bilingual, 1: zh, 2: vi
};

export function getLangMode() {
  return LANG_MODES[i18nState.langIndex];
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
  i18nState.langIndex = (i18nState.langIndex + 1) % LANG_MODES.length;
  return {
    mode: getLangMode(),
    label: ["中/Việt", "纯中文", "Tiếng Việt"][i18nState.langIndex],
  };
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
