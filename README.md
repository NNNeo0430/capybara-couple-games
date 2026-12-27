# 🐾 水豚情侣游乐园 • Capybara 8-in-1 Couple Arcade

中越双语八合一情侣同屏 / 异地联机小游戏合集 PWA（支持桌面端、手机竖屏与横屏畅玩，支持 iOS Safari & Android Chrome 一键安装与完全离线游玩）。

🔗 **在线畅玩网址（GitHub Pages）**：https://nnneo0430.github.io/capybara-couple-games/

---

## 🎮 内置 8 款小游戏

| # | 游戏名称 | 玩法亮点 | 支持模式 |
| :-: | :--- | :--- | :--- |
| 1 | **🎲 水豚大富翁（Cờ Tỷ Phú）** | 中国 36 格 / 越南 40 格 2.5D 立体地图、1→3 级盲盒手办底座、连片领地勋章、30 张局内双语奇遇卡、骰子砍价对决、抵押自救、同格红包雨 | 双人同屏 / 异地联机 |
| 2 | **🃏 水豚 UNO** | 绿毡高颜值牌桌、飞牌/翻牌/色波/+2/+4 震动特效、防偷看遮罩、抓未喊 UNO | 2–4 人（含 AI）/ 联机 |
| 3 | **✈️ 水豚飞行棋（Cờ Cá Ngựa）** | 3D 翻滚骰子、抛物线逐格跳、同色跳 +4、超级航线 +12、撞飞回城 | 2 人 / 4 人（含 AI）/ 联机 |
| 4 | **🍜 中越美食翻翻乐（Lật Thẻ Ẩm Thực）** | 12 道中越招牌菜 3D 翻牌、连击加倍、便当收藏、4×4 / 4×6 棋盘与偷看提示 | 情侣对战 / 大厨 AI / 联机 |
| 5 | **⚫⚪ 水豚五子棋（Cờ Caro）** | 15×15 桧木棋盘、落子回弹涟漪、防误触预览、撒娇悔棋与智能水豚 AI | 情侣对战 / 智能 AI / 联机 |
| 6 | **🍉 合成大水豚（Ghép Capybara）** | 10 阶盲盒球物理合成、3D 玻璃展示罐、连击爆星与联机空投捣蛋橘子 | 3 分钟竞速 / 无限冲分 / 联机 |
| 7 | **⚡ 闪电水豚反应对决（Đấu Phản Xạ）** *(NEW)* | BO5 / BO7 毫秒级同屏分屏抢橘 PK、25% 辣味炸弹假动作陷阱、抢跑罚分与最快毫秒纪录 | 情侣同屏（触屏/鼠标/键盘 `A`/`Space` & `L`/`Enter`）/ 水豚 AI / 联机 |
| 8 | **🥁 橘子节拍大作战（Đập Nhịp Quýt）** *(NEW)* | 4 轨双人同屏音游（温泉慢摇 105 BPM / 夜市狂欢 132 BPM）、WebAudio 实时节拍合成、PERFECT/GREAT/GOOD/MISS 判定、10+ 连击 Fever 狂热光效 | 双人同屏（触屏/鼠标/键盘 `A`/`S` & `K`/`L`）/ 伴奏战 AI / 联机竞速 |

---

## ✨ v18 → v21 核心升级亮点

- **🎨 v21 三波高配素材全量落地（保留既定 6 套水豚手办原图）**：
  - **第一波视觉（12 项 WebP）**：新增 UNO 牌桌 / 闪电反应对决 / 橘子节拍战 3 张主题背景、UNO 专属牌背及大厅 8 款游戏入口封面（44.94 MB 超分母图压至 384.8 KB）。
  - **第二波徽章与专属音乐（12 徽章 + 8 首 BGM）**：12 枚透明底珐琅成就徽章全面替换成就墙/详情弹窗/解锁吐司 Emoji；新增大厅、飞行棋、美食翻翻乐、五子棋、合成大水豚、闪电反应及橘子节拍（`chill` 105 BPM / `party` 132 BPM 双轨）共 8 首 48kHz 母带无缝循环 BGM（`.ogg` + `.mp3` 双格式），保留大富翁与 UNO 既有原曲。
  - **第三波音效（6 组 SFX）**：新增按钮点击、失败提示、得分、倒计时滴答、倒计时 GO 与成就解锁 6 组双格式音效（`.ogg` 优先、`.mp3` 降级、WebAudio 合成兜底），Service Worker 升级至 `v21-0` 全量离线预热。
- **🏆 战绩统计与 12 枚成就徽章系统**：基于 `localStorage` 持久化（自动迁移旧版合成大水豚最高分），记录双方总胜场、胜率 PK、连胜、8 款游戏各自最高纪录/最快毫秒数与最近 30 场对局；达成成就时触发金色闪耀队列弹窗动画。
- **📲 完整 PWA 离线体验与版本更新提醒**：补齐 `maskable` 192/512 全套图标与 1200×630 社交分享图（OG image）；核心壳 + 媒体分层缓存支持真断网畅玩；新版本发布时通过受控 `SKIP_WAITING` 弹出双语刷新提醒；按需懒加载大富翁地图，冷启动首屏流量降低 **72.5%**（`-1.69 MB`）。
- **🌏 完整中越双语与 WCAG AA 无障碍**：支持 `中/Việt → 纯中文 → Tiếng Việt` 三态实时切换并持久化；纯越南语模式全站 0 汉字漏翻；全站图标按钮补齐双语 `aria-label`、弹窗键盘焦点锁与 `Escape` 关闭、高可见度 `:focus-visible` 焦点环及 `prefers-reduced-motion` 支持。
- **🎧 双格式音频控制与横竖屏动效打磨**：支持 `.ogg` / `.mp3` 双格式自适应回退、独立 BGM/SFX 音量滑块与静音开关持久化、严格遵循首次交互后播放策略；统一舞台转场、按钮涟漪反馈、胜利彩带与手机竖屏/横屏/桌面宽屏全响应适配。
- **🎨 Google Colab A100/L4 高配开源素材管线**：[`colab/`](colab/README.md) 目录内置可一键运行的视觉生成笔记本（`generate_design.ipynb`）、音乐与音效生成笔记本（`generate_music.ipynb`）及本地压缩/转码/一键接入脚本（`import_assets.py`），全部选用允许商用的开源模型。

---

## 🛠️ 本地运行、测试与单文件打包

### 1. 本地启动开发预览
```bash
python -m http.server 8080
# 浏览器打开 http://127.0.0.1:8080
```

### 2. 运行单元测试（Node.js 22+ 零依赖）
```bash
node --test tests/rules.test.mjs tests/storage.test.mjs tests/stats.test.mjs tests/singlefile.test.mjs
```

### 3. 打包单文件离线版
```bash
python build_singlefile.py
# 输出：dist/capybara_arcade_singlefile.html（自动发现全部 CSS/JS 模块并采用防命名冲突注册表打包，完整内联图片/图标/音频）
```

### 4. 在 Google Colab 上生成高配视觉与音乐素材
详见 [colab/README.md](colab/README.md)：
1. 将 `colab/generate_design.ipynb` 与 `colab/generate_music.ipynb` 上传至 Google Colab（优先选择 **A100 GPU + 高内存**，其次 **L4 GPU + 高内存**）；
2. 从上到下运行全部单元格，通过生成的 `preview_design.html` / `preview_audio.html` 挑选满意候选并下载压缩包；
3. 本地运行一键导入脚本（保留原图备份并自动压缩为 WebP / 双格式 OGG+MP3）：
   ```bash
   python colab/import_assets.py --design-dir <精选设计目录> --music-dir <精选音频目录>
   ```

---

## 📡 联机 & 桌面安装
- **零外链三线路云端中继**：并联 EMQX + EMQX-CN + HiveMQ WSS 中继 + 同设备 `BroadcastChannel`，跨安卓/苹果/5G 漫游直连。
- **PWA 桌面图标**：
  - iPhone (Safari)：点击底部 **分享 ⬆️ → 添加到主屏幕**
  - Android (Chrome / Edge)：点击 **安装应用 / 添加到主屏幕**
