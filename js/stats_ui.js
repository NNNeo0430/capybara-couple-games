// Stats & Achievements Storybook UI + Gold-Rimmed Achievement Unlock Toast Queue
import { t, tShort, getLangMode } from "./i18n.js?v=23";
import { sound } from "./audio.js?v=23";
import { getSkinSrc, getBadgeImgSrc } from "./skins.js?v=23";
import {
  STATS_GAME_META,
  getStatsSummary,
  resetStats,
  getAchievementById,
} from "./stats.js?v=23";

const statsUiDeps = {
  openModal: null,
  closeModal: null,
  showToast: null,
};

let statsUiIsOpen = false;
let statsUiShowAllRecent = false;
let statsUiToastQueue = [];
let statsUiToastRunning = false;
let statsUiToastHideTimer = null;
let statsUiToastNextTimer = null;

function statsUiEscapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function statsUiLangText(zh, vi) {
  const mode = getLangMode();
  if (mode === "vi") return vi;
  if (mode === "zh") return zh;
  return `${zh} • ${vi}`;
}

function statsUiTierMeta(tier) {
  if (tier === "gold") {
    return { cls: "tier-gold", zh: "金牌成就", vi: "Huy Hiệu Vàng", star: "★★★" };
  }
  if (tier === "silver") {
    return { cls: "tier-silver", zh: "银牌成就", vi: "Huy Hiệu Bạc", star: "★★" };
  }
  return { cls: "tier-bronze", zh: "铜牌成就", vi: "Huy Hiệu Đồng", star: "★" };
}

function statsUiFormatDate(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}/${dd} ${hh}:${mi}`;
}

function statsUiFormatRelative(ts) {
  if (!ts) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return tShort("刚刚", "Vừa xong");
  if (diffSec < 3600) {
    const mins = Math.floor(diffSec / 60);
    return tShort(`${mins}分钟前`, `${mins}p trước`);
  }
  if (diffSec < 86400) {
    const hrs = Math.floor(diffSec / 3600);
    return tShort(`${hrs}小时前`, `${hrs}g trước`);
  }
  return statsUiFormatDate(ts);
}

function statsUiEnsureDom() {
  const appEl = document.getElementById("app") || document.body;

  let screen = document.getElementById("stats-screen");
  if (!screen) {
    screen = document.createElement("section");
    screen.id = "stats-screen";
    screen.className = "stats-screen hidden";
    screen.setAttribute("aria-hidden", "true");
    appEl.appendChild(screen);
  }

  let toastLayer = document.getElementById("achievement-toast-layer");
  if (!toastLayer) {
    toastLayer = document.createElement("div");
    toastLayer.id = "achievement-toast-layer";
    toastLayer.className = "ach-toast-layer";
    toastLayer.setAttribute("aria-live", "polite");
    appEl.appendChild(toastLayer);
  }

  return { screen, toastLayer };
}

function statsUiPlayAchievementSfx() {
  try {
    if (typeof sound.playAchievement === "function") {
      sound.playAchievement();
    } else if (typeof sound.playWin === "function") {
      sound.playWin();
    }
  } catch (e) {}
}

function statsUiUpdateEntryButtons(summary) {
  const mode = getLangMode();
  const lobbyBtn = document.getElementById("btn-lobby-stats");
  if (lobbyBtn) {
    const zh = lobbyBtn.getAttribute("data-stats-zh") || lobbyBtn.getAttribute("data-i18n-zh") || "🏆 战绩成就";
    const vi = lobbyBtn.getAttribute("data-stats-vi") || lobbyBtn.getAttribute("data-i18n-vi") || "🏆 Thành Tích";
    const viPlain = vi.replace(/^🏆\s*/, "");
    const label = mode === "vi" ? vi : mode === "zh" ? zh : `${zh} • ${viPlain}`;
    const labelEl = lobbyBtn.querySelector(".lobby-stats-label");
    const countEl = lobbyBtn.querySelector(".lobby-stats-count");
    if (labelEl) {
      labelEl.textContent = label;
    } else {
      lobbyBtn.textContent = label;
    }
    if (countEl && summary) {
      const mTxt = tShort(`${summary.totals.matches}局`, `${summary.totals.matches} ván`);
      countEl.textContent = `🏅 ${summary.unlockedCount}/${summary.totalAchievements} · ${mTxt}`;
    }
  }

  const hudBtn = document.getElementById("btn-stats-hud");
  if (hudBtn) {
    const zh = hudBtn.getAttribute("data-i18n-zh") || "🏆 战绩";
    const vi = hudBtn.getAttribute("data-i18n-vi") || "🏆 Thành Tích";
    hudBtn.textContent = mode === "vi" ? vi : zh;
  }
}

function statsUiOpenBadgeDetail(badgeId) {
  const summary = getStatsSummary();
  const item = summary.achievements.find((a) => a.id === badgeId) || getAchievementById(badgeId);
  if (!item || !statsUiDeps.openModal) return;

  const tm = statsUiTierMeta(item.tier);
  const unlocked = Boolean(item.unlocked);
  const statusLine = unlocked
    ? `✅ ${t(`已于 ${statsUiFormatDate(item.unlockedAt)} 解锁`, `Mở khóa lúc ${statsUiFormatDate(item.unlockedAt)}`)}`
    : `🔒 ${t("尚未解锁 — 继续游玩达成条件即可点亮！", "Chưa mở khóa — Hãy chơi tiếp để mở huy hiệu!")}`;

  const badgeSrc = getBadgeImgSrc(item.id);
  const badgeVisual = badgeSrc
    ? `<img class="ach-badge-img" src="${badgeSrc}" alt="${statsUiEscapeHtml(item.zh)}" decoding="async" />`
    : `<span>${item.icon}</span>`;

  const customEl = document.getElementById("modal-custom");
  if (customEl) {
    customEl.innerHTML = `
      <div class="ach-detail-box ${unlocked ? `unlocked ${tm.cls}` : "locked"}">
        <div class="ach-detail-medal${badgeSrc ? " has-img" : ""}">
          ${badgeVisual}
        </div>
        <div class="ach-detail-tier ${tm.cls}">${tm.star} ${statsUiLangText(tm.zh, tm.vi)}</div>
        <div class="ach-detail-cond">
          <div>🇨🇳 ${statsUiEscapeHtml(item.descZh)}</div>
          <div>🇻🇳 ${statsUiEscapeHtml(item.descVi)}</div>
        </div>
        <div class="ach-detail-status">${statsUiEscapeHtml(statusLine)}</div>
      </div>
    `;
  }

  statsUiDeps.openModal({
    ribbon: `🏅 ${t("成就徽章详情", "Chi Tiết Huy Hiệu")}`,
    icon: "",
    title: statsUiLangText(item.zh, item.vi),
    desc: "",
    customHtmlReady: true,
    buttons: [
      {
        text: t("知道了", "Đã hiểu"),
        cls: unlocked ? "m-btn-gold" : "m-btn-gray",
        onClick: () => statsUiDeps.closeModal?.(),
      },
    ],
  });
}

function statsUiOpenResetStep1() {
  if (!statsUiDeps.openModal) return;
  statsUiDeps.openModal({
    ribbon: `⚠️ ${t("清空战绩确认 (1/2)", "Xóa Thành Tích (1/2)")}`,
    icon: "🗑️",
    title: t("确定要清空所有战绩吗？", "Bạn muốn xóa toàn bộ thành tích?"),
    desc: t(
      "此操作将清除双方胜场、连胜纪录、8 款游戏最高分、最近对局记录及全部 12 枚成就徽章。",
      "Toàn bộ số trận thắng, chuỗi thắng, kỷ lục 8 trò chơi, lịch sử đấu và 12 huy hiệu sẽ bị đặt lại về 0."
    ),
    buttons: [
      {
        text: t("继续清空 →", "Tiếp tục xóa →"),
        cls: "m-btn-pink",
        onClick: () => statsUiOpenResetStep2(),
      },
      {
        text: t("先不清空", "Hủy"),
        cls: "m-btn-gray",
        onClick: () => statsUiDeps.closeModal?.(),
      },
    ],
  });
}

function statsUiOpenResetStep2() {
  if (!statsUiDeps.openModal) return;
  statsUiDeps.openModal({
    ribbon: `🚨 ${t("最终确认 (2/2)", "Xác Nhận Lần Cuối (2/2)")}`,
    icon: "💥",
    title: t("最后一次确认：彻底重置！", "Xác nhận xóa vĩnh viễn!"),
    desc: t(
      "清空后无法恢复历史战绩和已点亮的成就徽章，真的要重新开始记录吗？",
      "Dữ liệu sau khi xóa không thể khôi phục. Bạn chắc chắn muốn bắt đầu lại từ đầu?"
    ),
    buttons: [
      {
        text: `🗑️ ${t("确认彻底清空", "Xác nhận xóa hết")}`,
        cls: "m-btn-pink",
        onClick: () => {
          resetStats();
          statsUiShowAllRecent = false;
          statsUiDeps.closeModal?.();
          refreshStatsUI();
          statsUiDeps.showToast?.(`✨ ${t("战绩与成就已重置为全新档案！", "Đã đặt lại toàn bộ thành tích!")}`);
        },
      },
      {
        text: t("我再想想", "Quay lại"),
        cls: "m-btn-green",
        onClick: () => statsUiDeps.closeModal?.(),
      },
    ],
  });
}

function statsUiWinnerBadgeHtml(m) {
  if (m.winner === 0) {
    return `<span class="stats-win-pill win-lulu">🧡 ${tShort("噜噜胜", "Lulu thắng")}</span>`;
  }
  if (m.winner === 1 && !m.isAi) {
    return `<span class="stats-win-pill win-lumei">💖 ${tShort("噜妹胜", "Lumei thắng")}</span>`;
  }
  if (m.winner === 1 && m.isAi) {
    return `<span class="stats-win-pill win-ai">🤖 ${tShort("AI 胜", "AI thắng")}</span>`;
  }
  if (m.winner === -1) {
    return `<span class="stats-win-pill win-draw">🤝 ${tShort("平局", "Hòa")}</span>`;
  }
  return `<span class="stats-win-pill win-solo">🎯 ${tShort("冲分局", "Ghi điểm")}</span>`;
}

function statsUiRender() {
  const { screen } = statsUiEnsureDom();
  const summary = getStatsSummary();
  statsUiUpdateEntryButtons(summary);

  if (!statsUiIsOpen) return;

  const mode = getLangMode();
  const { totals, games, achievements, unlockedCount, totalAchievements, recentMatches } = summary;
  const achPct = totalAchievements > 0 ? Math.round((unlockedCount / totalAchievements) * 100) : 0;
  const streakOwnerBadge =
    totals.currentStreak > 0
      ? totals.currentStreakOwner === 0
        ? "🧡"
        : "💖"
      : "";

  const langBtnLabel = mode === "zh" ? "纯中文" : mode === "vi" ? "Tiếng Việt" : "中/Việt";
  const luluSrc = getSkinSrc(0);
  const lumeiSrc = getSkinSrc(1);

  const visibleRecent = statsUiShowAllRecent ? recentMatches : recentMatches.slice(0, 8);

  screen.innerHTML = `
    <div class="stats-topbar">
      <button type="button" id="stats-btn-close" class="stats-back-btn">
        ← ${tShort("返回", "Quay lại")}
      </button>
      <div class="stats-topbar-title">🏆 ${statsUiLangText("情侣战绩与成就馆", "Thành Tích & Huy Hiệu")}</div>
      <button type="button" id="stats-btn-lang" class="glossy-chip chip-gold">${langBtnLabel}</button>
    </div>

    <div class="stats-scroll-body">
      <div class="stats-container">
        <!-- 1. 双方总战绩 PK 卡 -->
        <section class="stats-card stats-pk-card">
          <div class="stats-card-head">
            <span class="stats-section-title">⚔️ ${statsUiLangText("双方总战绩 PK", "Đối Đầu Tổng")}</span>
            <span class="stats-head-pill">🏅 ${unlockedCount}/${totalAchievements}</span>
          </div>

          <div class="stats-pk-heroes">
            <div class="stats-pk-side side-lulu">
              <div class="stats-pk-avatar-wrap lulu">
                <img src="${luluSrc}" alt="Lulu" />
              </div>
              <div class="stats-pk-name">🧡 ${tShort("噜噜 Lulu", "Lulu")}</div>
              <div class="stats-pk-wins">${totals.luluWins} <small>${tShort("胜", "thắng")}</small></div>
              <div class="stats-pk-rate">${totals.luluRate}%</div>
            </div>

            <div class="stats-pk-center">
              <div class="stats-vs-crest">VS</div>
              <div class="stats-pk-sub">${tShort(`共 ${totals.matches} 局`, `${totals.matches} ván`)}</div>
              ${totals.draws > 0 ? `<div class="stats-pk-sub">🤝 ${tShort(`平 ${totals.draws}`, `Hòa ${totals.draws}`)}</div>` : ""}
              ${totals.aiWins > 0 ? `<div class="stats-pk-sub">🤖 ${tShort(`AI ${totals.aiWins}胜`, `AI ${totals.aiWins}`)}</div>` : ""}
            </div>

            <div class="stats-pk-side side-lumei">
              <div class="stats-pk-avatar-wrap lumei">
                <img src="${lumeiSrc}" alt="Lumei" />
              </div>
              <div class="stats-pk-name">💖 ${tShort("噜妹 Lumei", "Lumei")}</div>
              <div class="stats-pk-wins">${totals.lumeiWins} <small>${tShort("胜", "thắng")}</small></div>
              <div class="stats-pk-rate">${totals.lumeiRate}%</div>
            </div>
          </div>

          <div class="stats-rate-bar-wrap" aria-label="Win rate bar">
            <div class="stats-rate-lulu" style="width:${totals.luluRate}%;"></div>
            <div class="stats-rate-lumei" style="width:${totals.lumeiRate}%;"></div>
          </div>

          <div class="stats-kpi-grid">
            <div class="stats-kpi-box">
              <div class="stats-kpi-val">🎮 ${totals.matches}</div>
              <div class="stats-kpi-lbl">${tShort("总对局", "Tổng ván")}</div>
            </div>
            <div class="stats-kpi-box">
              <div class="stats-kpi-val">🔥 ${streakOwnerBadge}${totals.currentStreak}</div>
              <div class="stats-kpi-lbl">${tShort("当前连胜", "Chuỗi hiện tại")}</div>
            </div>
            <div class="stats-kpi-box">
              <div class="stats-kpi-val">⚡ ${totals.bestStreak}</div>
              <div class="stats-kpi-lbl">${tShort("最高连胜", "Chuỗi kỷ lục")}</div>
            </div>
            <div class="stats-kpi-box">
              <div class="stats-kpi-val">🏅 ${unlockedCount}/${totalAchievements}</div>
              <div class="stats-kpi-lbl">${tShort("已解锁成就", "Huy hiệu")}</div>
            </div>
          </div>
        </section>

        <!-- 2. 各游戏最高纪录网格 (8 款游戏) -->
        <section class="stats-card">
          <div class="stats-card-head">
            <span class="stats-section-title">🕹️ ${statsUiLangText("各游戏最高纪录", "Kỷ Lục 8 Trò Chơi")}</span>
            <span class="stats-head-pill">${totals.gamesPlayedCount}/8 ${tShort("已打卡", "đã chơi")}</span>
          </div>
          <div class="stats-games-grid">
            ${games
              .map((g) => {
                const name = mode === "vi" ? g.vi : mode === "zh" ? g.zh : `${g.zh}`;
                const sub = mode === "bilingual" ? `<div class="stats-game-sub">${statsUiEscapeHtml(g.vi)}</div>` : "";
                const playedCls = g.plays > 0 || g.bestScore > 0 ? "is-played" : "is-unplayed";
                const bestTxt =
                  mode === "vi"
                    ? g.bestLabelVi || g.bestLabelZh
                    : g.bestLabelZh || g.bestLabelVi;
                const bestDisplay = bestTxt
                  ? `🏆 ${statsUiEscapeHtml(bestTxt)}`
                  : tShort("✨ 待创造纪录", "✨ Chưa có kỷ lục");
                return `
                  <div class="stats-game-tile ${playedCls}" style="--game-accent:${g.accent};">
                    <div class="stats-game-top">
                      <span class="stats-game-ico">${g.icon}</span>
                      <span class="stats-game-plays">${g.plays}${tShort("局", " ván")}</span>
                    </div>
                    <div class="stats-game-name">${statsUiEscapeHtml(name)}</div>
                    ${sub}
                    <div class="stats-game-pk">
                      <span>🧡 ${g.luluWins}</span>
                      <span class="stats-game-sep">:</span>
                      <span>💖 ${g.lumeiWins}</span>
                    </div>
                    <div class="stats-game-best">${bestDisplay}</div>
                  </div>
                `;
              })
              .join("")}
          </div>
        </section>

        <!-- 3. 成就徽章墙 (12 枚徽章) -->
        <section class="stats-card">
          <div class="stats-card-head">
            <span class="stats-section-title">🏅 ${statsUiLangText("成就徽章墙", "Tường Huy Hiệu")}</span>
            <span class="stats-head-pill">${unlockedCount}/${totalAchievements} (${achPct}%)</span>
          </div>
          <div class="stats-ach-progress-track">
            <div class="stats-ach-progress-fill" style="width:${achPct}%;"></div>
          </div>
          <div class="stats-ach-grid">
            ${achievements
              .map((a) => {
                const tm = statsUiTierMeta(a.tier);
                const title = mode === "vi" ? a.vi : a.zh;
                const cond = mode === "vi" ? a.descVi : a.descZh;
                const foot = a.unlocked
                  ? `✨ ${statsUiFormatDate(a.unlockedAt)}`
                  : `🔒 ${statsUiEscapeHtml(cond)}`;
                const badgeSrc = getBadgeImgSrc(a.id);
                const medalInner = badgeSrc
                  ? `<img class="ach-badge-img" src="${badgeSrc}" alt="${statsUiEscapeHtml(title)}" loading="lazy" decoding="async" />`
                  : `<span>${a.icon}</span>`;
                return `
                  <button type="button" class="stats-ach-badge ${a.unlocked ? `unlocked ${tm.cls}` : "locked"}" data-ach-id="${a.id}">
                    <span class="stats-ach-tier-dot ${tm.cls}">${tm.star}</span>
                    <div class="stats-ach-medal${badgeSrc ? " has-img" : ""}">
                      ${medalInner}
                    </div>
                    <div class="stats-ach-name">${statsUiEscapeHtml(title)}</div>
                    ${mode === "bilingual" ? `<div class="stats-ach-sub">${statsUiEscapeHtml(a.vi)}</div>` : ""}
                    <div class="stats-ach-foot">${foot}</div>
                  </button>
                `;
              })
              .join("")}
          </div>
        </section>

        <!-- 4. 最近对局记录 -->
        <section class="stats-card">
          <div class="stats-card-head">
            <span class="stats-section-title">📜 ${statsUiLangText("最近对局记录", "Lịch Sử Gần Đây")}</span>
            <span class="stats-head-pill">${recentMatches.length} ${tShort("条", "trận")}</span>
          </div>
          ${
            recentMatches.length === 0
              ? `<div class="stats-empty-box">
                   <div class="stats-empty-ico">🧸</div>
                   <div class="stats-empty-txt">${statsUiLangText("还没有对局记录，快去游乐园开一局吧！", "Chưa có ván đấu nào, vào chơi ngay thôi!")}</div>
                 </div>`
              : `<div class="stats-recent-list">
                   ${visibleRecent
                     .map((m) => {
                       const gm = STATS_GAME_META[m.game] || { icon: "🎮", zh: m.game, vi: m.game };
                       const gName = mode === "vi" ? gm.vi : gm.zh;
                       const sumTxt = mode === "vi" ? m.summaryVi || m.summaryZh : m.summaryZh || m.summaryVi;
                       return `
                         <div class="stats-recent-item">
                           <div class="stats-recent-ico">${gm.icon}</div>
                           <div class="stats-recent-mid">
                             <div class="stats-recent-row1">
                               <span class="stats-recent-game">${statsUiEscapeHtml(gName)}</span>
                               ${statsUiWinnerBadgeHtml(m)}
                             </div>
                             <div class="stats-recent-sum">${statsUiEscapeHtml(sumTxt)}</div>
                           </div>
                           <div class="stats-recent-time">${statsUiEscapeHtml(statsUiFormatRelative(m.ts))}</div>
                         </div>
                       `;
                     })
                     .join("")}
                 </div>
                 ${
                   recentMatches.length > 8
                     ? `<button type="button" id="stats-btn-toggle-recent" class="stats-more-btn">
                          ${
                            statsUiShowAllRecent
                              ? t("收起记录 ▲", "Thu gọn ▲")
                              : t(`展开全部 ${recentMatches.length} 条记录 ▼`, `Xem tất cả ${recentMatches.length} trận ▼`)
                          }
                        </button>`
                     : ""
                 }`
          }
        </section>

        <!-- 5. 底部管理区 -->
        <div class="stats-footer-actions">
          <button type="button" id="stats-btn-reset" class="stats-reset-btn">
            🗑️ ${statsUiLangText("清空战绩", "Xóa Thành Tích")}
          </button>
        </div>
      </div>
    </div>
  `;

  // Bind interactive controls
  const closeBtn = document.getElementById("stats-btn-close");
  if (closeBtn) closeBtn.onclick = closeStatsPage;

  const langBtn = document.getElementById("stats-btn-lang");
  if (langBtn) {
    langBtn.onclick = () => {
      if (window.app && typeof window.app.cycleLang === "function") {
        window.app.cycleLang();
      }
    };
  }

  const resetBtn = document.getElementById("stats-btn-reset");
  if (resetBtn) resetBtn.onclick = statsUiOpenResetStep1;

  const toggleBtn = document.getElementById("stats-btn-toggle-recent");
  if (toggleBtn) {
    toggleBtn.onclick = () => {
      statsUiShowAllRecent = !statsUiShowAllRecent;
      statsUiRender();
    };
  }

  screen.querySelectorAll(".stats-ach-badge").forEach((el) => {
    el.onclick = () => {
      const id = el.getAttribute("data-ach-id");
      if (id) statsUiOpenBadgeDetail(id);
    };
  });
}

function statsUiPumpToasts() {
  if (statsUiToastRunning) return;
  if (statsUiToastQueue.length === 0) return;

  statsUiToastRunning = true;
  const ach = statsUiToastQueue.shift();
  const { toastLayer } = statsUiEnsureDom();
  const tm = statsUiTierMeta(ach.tier);
  const mode = getLangMode();
  const titleTxt = mode === "vi" ? ach.vi : mode === "zh" ? ach.zh : `${ach.zh} • ${ach.vi}`;
  const descTxt = mode === "vi" ? ach.descVi : ach.descZh;

  const toastBadgeSrc = getBadgeImgSrc(ach.id);
  const toastMedalInner = toastBadgeSrc
    ? `<img class="ach-badge-img" src="${toastBadgeSrc}" alt="${statsUiEscapeHtml(titleTxt)}" decoding="async" />`
    : `<span>${ach.icon}</span>`;

  toastLayer.innerHTML = `
    <div id="achievement-toast" class="ach-toast ${tm.cls}" role="status">
      <div class="ach-toast-shimmer"></div>
      <div class="ach-toast-sparkles" aria-hidden="true">
        <span class="sp s1">✨</span>
        <span class="sp s2">⭐</span>
        <span class="sp s3">✨</span>
        <span class="sp s4">🌟</span>
      </div>
      <div class="ach-toast-medal${toastBadgeSrc ? " has-img" : ""}">
        ${toastMedalInner}
      </div>
      <div class="ach-toast-body">
        <div class="ach-toast-ribbon">🏆 ${statsUiLangText("成就解锁！", "Mở Khóa Huy Hiệu!")}</div>
        <div class="ach-toast-title">${statsUiEscapeHtml(titleTxt)}</div>
        <div class="ach-toast-desc">${statsUiEscapeHtml(descTxt)}</div>
      </div>
    </div>
  `;

  statsUiPlayAchievementSfx();

  const toastEl = document.getElementById("achievement-toast");
  const finishCurrent = () => {
    clearTimeout(statsUiToastHideTimer);
    clearTimeout(statsUiToastNextTimer);
    if (toastEl) toastEl.classList.add("leaving");
    statsUiToastNextTimer = setTimeout(() => {
      toastLayer.innerHTML = "";
      statsUiToastRunning = false;
      statsUiPumpToasts();
    }, 280);
  };

  if (toastEl) {
    toastEl.onclick = () => {
      finishCurrent();
      openStatsPage();
    };
  }

  statsUiToastHideTimer = setTimeout(finishCurrent, 3400);
}

export function initStatsUI({ openModal, closeModal, showToast } = {}) {
  statsUiDeps.openModal = openModal || null;
  statsUiDeps.closeModal = closeModal || null;
  statsUiDeps.showToast = showToast || null;
  statsUiEnsureDom();
  refreshStatsUI();
}

export function openStatsPage() {
  const { screen } = statsUiEnsureDom();
  statsUiIsOpen = true;
  screen.classList.remove("hidden");
  screen.setAttribute("aria-hidden", "false");
  statsUiRender();
}

export function closeStatsPage() {
  const screen = document.getElementById("stats-screen");
  statsUiIsOpen = false;
  if (screen) {
    screen.classList.add("hidden");
    screen.setAttribute("aria-hidden", "true");
  }
}

export function showAchievementToasts(list) {
  if (!Array.isArray(list) || list.length === 0) return;
  list.forEach((item) => {
    if (item && item.id) statsUiToastQueue.push(item);
  });
  statsUiPumpToasts();
}

export function refreshStatsUI() {
  const summary = getStatsSummary();
  statsUiUpdateEntryButtons(summary);
  if (statsUiIsOpen) {
    statsUiRender();
  }
}
