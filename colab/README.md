# 🍊 水豚情侣游乐园 • Google Colab A100/L4 高规格素材生产线

本目录提供一套**100% 原创 IP、全商用合规开源模型、可复现种子记录**的 Google Colab 离线生成与本地一键导入流水线，用于在 Colab Pro（优先 **A100 40/80GB**，其次 **L4 24GB** + High-RAM）上批量产出高质感美术设计图与母带级音乐/音效候选，并交由你亲自筛选后导入到 PWA 项目。

---

## 📁 文件清单

| 文件 | 用途 |
| :--- | :--- |
| `generate_design.ipynb` | **美术与视觉生产线**：先生成原创水豚情侣主角色设定表（噜噜 & 噜妹），锁风格批量产出主视觉、9 张游戏主题背景、8 张入口封面、12 枚透明底珐琅成就徽章、10 枚透明底表情贴纸、全套 PWA 图标与 1200×630 OG 分享图（每项 >= 4 候选，全员超分至 >= 2048px，附对比画廊 `preview_design.html`）。 |
| `generate_music.ipynb` | **原声音乐与拟音生产线**：批量生成大厅 BGM、10 首游戏专属 BGM（60–90 秒无缝等功率交叉淡化循环）与 12 组统一质感 UI/游戏音效（每项 >= 3 候选，48kHz 母带 + EBU R128 响度归一化 `-16/-14 LUFS` + `-1.5 dBTP` 峰值限制 + `.ogg`/`.mp3` 双格式导出，附试听画廊 `preview_audio.html`）。 |
| `generate_sfx_monopoly_uno.ipynb` | **大富翁 & UNO 专属分层 SFX 生产线**：优先 A100 / L4 + 高内存，采用免门禁 `OpenMOSS-Team/MOSS-SoundEffect-v2.0`（Apache-2.0，备选 `OpenSound/EzAudio` MIT）批量产出 14 项专属分层 SFX × 3 候选 = 42 条 48kHz 母带音效（`-14 LUFS` / `-1.5 dBTP` + `.ogg`/`.mp3` 双格式 + 试听画廊 `preview_sfx_monopoly_uno.html` + 一键 ZIP 打包）。 |
| `import_assets.py` | **本地后处理与一键导入脚本**：备份 2048px+ 原图与 WAV 母带至 `assets/originals_backup/`，自动压缩 WebP、生成含 20% 安全边距的 Maskable PWA 图标套装及 `.ogg`/`.mp3` 双格式音频，支持 `--dry-run` 预演与体积预算预警。 |

---

## ✅ 商用合规开源模型清单（零 CC-BY-NC、零版权角色）

> 严格排除非商用模型（如 `FLUX.1-dev`、Meta `MusicGen`、`AudioLDM2`）及含学术数据集限制的模型；所有提示词均为 **100% 原创角色设定**（焦糖橘柚围巾「噜噜 Lulu」与奶油粉荷蝴蝶结「噜妹 Lumei」），绝不包含任何第三方动漫/电影版权角色或品牌。

### 1. 美术生产线 (`generate_design.ipynb`)

| 模块 | HuggingFace / 官方模型 | 开源协议 | 商用合规 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **主生图模型（默认）** | `black-forest-labs/FLUX.1-schnell` | **Apache-2.0** | ✅ 免费商用 | 12B Rectified Flow DiT，4 步高质感出图，支持 `FluxImg2ImgPipeline` 锚定角色设定表。 |
| **可选切换模型** | `Tongyi-MAI/Z-Image-Turbo` | **Apache-2.0** | ✅ 免费商用 | 阿里通义开源高速高审美文生图/图生图模型（8 步），参数单元格一键切换。 |
| **超分放大（>= 2048px）** | `xinntao/Real-ESRGAN` (`RealESRGAN_x4plus_anime_6B` / `RealESRGAN_x2plus`, via `spandrel`) | **BSD-3-Clause** + **MIT** | ✅ 免费商用 | 分块瓦片超分防显存溢出，自动将原图放大至 >= 2048px 清晰画质。 |
| **超分备选** | `caidas/swin2SR-realworld-sr-x4-64-bsrgan-psnr` | **Apache-2.0** | ✅ 免费商用 | HuggingFace `transformers` 原生超分模型兜底。 |
| **透明抠图** | `ZhengPeng7/BiRefNet` | **MIT** | ✅ 免费商用 | 1024px 高精前景抠图，用于 12 枚徽章与 10 枚水豚贴纸透明底 PNG。 |

### 2. 音频生产线 (`generate_music.ipynb`)

| 模块 | HuggingFace / 官方模型 | 开源协议 | 商用合规 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **BGM 生成（默认）** | `ACE-Step/ACE-Step-v1-3.5B` | **Apache-2.0** | ✅ 免费商用（无门槛） | 3.5B 音乐基础模型，原生 48kHz 立体声，60–90 秒完整纯器乐编曲。 |
| **SFX 生成（默认）** | `OpenMOSS-Team/MOSS-SoundEffect-v2.0` | **Apache-2.0** | ✅ 免费商用（无门槛） | 48kHz 清脆游戏拟音与 UI 音效生成，纯 Apache-2.0 无学术数据集限制。 |
| **BGM/SFX 备选** | `stabilityai/stable-audio-open-1.0` | **Stability AI Community License** | ✅ 年营收 < \$1M 免费商用 | 原生 `diffusers` `StableAudioPipeline`（44.1kHz 立体声，需填写 HF Token 并同意条款）。 |

---

## 🚀 使用步骤（零改代码，从上到下运行）

### 第一步：在 Google Colab 运行 Notebook
1. 打开 [Google Colab](https://colab.research.google.com/)，上传 `colab/generate_design.ipynb`（或 `colab/generate_music.ipynb`）。
2. 在顶部菜单点击 **代码执行程序 (Runtime) → 更改运行时类型 (Change runtime type)**：
   - 硬件加速器：**优先选 `A100 GPU`**（40GB/80GB 速度最快），其次选 **`L4 GPU`**（24GB 性价比极高）。
   - 勾选 **高 RAM (High-RAM)**。
3. 从上到下依次运行所有单元格：
   - 在 `generate_design.ipynb` 中，Step 3 会先产出 **4 张原创主角色设定表**；预览满意后，只需修改 `MASTER_SHEET_CANDIDATE_IDX`（默认 `0`），后续所有素材将自动以你选中的设定表为风格与角色锚点！
   - 若担心 Colab 断连，可在最后一步开启 Google Drive 自动同步；所有批次支持断点续跑（`SKIP_EXISTING = True`）。

### 第二步：在本地可视化画廊挑选最满意候选
1. 下载 Colab 导出的压缩包：`capybara_design_candidates.zip` 与 `capybara_music_candidates.zip`，分别解压到本地目录（例如 `picked_design/`、`picked_music/`）。
2. 双击打开解压目录内的 **`preview_design.html`** 与 **`preview_audio.html`**：
   - 美术画廊：并排对比 4 张候选图（透明素材自带棋盘格底纹），点击选中每项最满意的编号，点击右上角 **导出筛选配置 `picked_design.json`** 并放入解压目录。
   - 音频画廊：在线试听每条音轨的 3 个候选，**支持开启无缝循环试听**核查首尾接缝，选好后点击 **导出筛选配置 `picked_audio.json`** 并放入解压目录。

### 第三步：本地一键后处理与导入项目

先安装本机轻依赖（如已安装可跳过）：

```bash
pip install Pillow
# 音频双格式转码需要 ffmpeg：Windows 可运行 winget install Gyan.FFmpeg
```

**先执行 `--dry-run` 预演检查清单（不改项目文件）：**

```bash
python colab/import_assets.py \
  --design-dir D:/Downloads/capybara_design_candidates \
  --music-dir D:/Downloads/capybara_music_candidates \
  --dry-run
```

**确认无误后正式导入：**

```bash
python colab/import_assets.py \
  --design-dir D:/Downloads/capybara_design_candidates \
  --music-dir D:/Downloads/capybara_music_candidates
```

导入完成后：
- 原版 2048px+ 图片与 48kHz WAV 母带会自动归档到 `assets/originals_backup/`（建议不提交至公开轻量分支或纳入 `.gitignore`）。
- 压缩后的 WebP 图片、透明底徽章/贴纸、全套 PWA 图标及 `.ogg`/`.mp3` 双格式音频会自动就位，并在终端输出前后体积对比与预算预警。
- 如导入了新的 `.ogg` 音轨，按终端提示把对应路径加入 `js/audio.js` 的 `OGG_AVAILABLE` 集合，即可在支持的浏览器中自动优先加载高压缩比 OGG！
