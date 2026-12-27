#!/usr/bin/env python3
"""
Capybara Couple Arcade — Local Post-Processing & Asset Import Pipeline
======================================================================
将 Google Colab A100/L4 生成并筛选后的高规格设计图（>=2048px）与母带音频（>=44.1kHz WAV）
安全导入到本项目中：
1. 无损备份所有 2048px+ 原图与 WAV 母带到 assets/originals_backup/
2. 将设计素材压缩裁切为高清 WebP（assets/images/, assets/badges/, assets/stickers/）
3. 自动导出全套 PWA 图标（192/512/maskable-192/maskable-512/apple-touch-icon-180/favicon-32/favicon.ico）及 1200x630 OG 分享图
4. 将母带音频转码为双格式 .ogg (Vorbis 96kbps) + .mp3 (128kbps) 并输出体积预算预警报告

用法示例：
  python colab/import_assets.py --design-dir ./picked_design --music-dir ./picked_music --dry-run
  python colab/import_assets.py --design-dir ./picked_design --music-dir ./picked_music
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

try:
    from PIL import Image, ImageOps
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
AUDIO_EXTS = {".wav", ".flac", ".ogg", ".mp3", ".m4a"}

# Size budget thresholds (bytes) for PWA mobile loading speed
BUDGET_IMAGE_WARN = 350 * 1024       # 350 KB
BUDGET_ICON_WARN = 180 * 1024        # 180 KB
BUDGET_BGM_WARN = 1400 * 1024        # 1.4 MB
BUDGET_SFX_WARN = 120 * 1024         # 120 KB

# Routing rules for design asset stems
DESIGN_GROUPS: Dict[str, Tuple[str, Tuple[int, int], bool]] = {
    # prefix -> (target_subdir, max_size (w, h), preserve_alpha)
    "hero_": ("assets/images", (1280, 1280), False),
    "char_sheet_": ("assets/images", (1600, 1600), False),
    "bg_": ("assets/images", (1600, 1000), False),
    "map_": ("assets/images", (1600, 1600), False),
    "card_": ("assets/images", (768, 768), False),
    "badge_": ("assets/badges", (512, 512), True),
    "sticker_": ("assets/stickers", (512, 512), True),
}

# Audio stem mapping from Colab canonical names to app runtime filenames
AUDIO_NAME_MAP: Dict[str, str] = {
    "bgm_monopoly_cn": "bgm_cn",
    "bgm_monopoly_vn": "bgm_vn",
    "bgm_lobby": "bgm_lobby",
    "bgm_uno": "bgm_uno",
    "bgm_ludo": "bgm_ludo",
    "bgm_memory": "bgm_memory",
    "bgm_gomoku": "bgm_gomoku",
    "bgm_suika": "bgm_suika",
    "bgm_reaction": "bgm_reaction",
    "bgm_rhythm_chill": "bgm_rhythm_chill",
    "bgm_rhythm_party": "bgm_rhythm_party",
    "bgm_arcade": "bgm_arcade",
}


@dataclass
class ImportRecord:
    category: str
    asset_key: str
    source: str
    outputs: List[str] = field(default_factory=list)
    backup: Optional[str] = None
    src_bytes: int = 0
    out_bytes: int = 0
    warnings: List[str] = field(default_factory=list)
    notes: str = ""


def fmt_size(num_bytes: int) -> str:
    if num_bytes < 1024:
        return f"{num_bytes} B"
    if num_bytes < 1024 * 1024:
        return f"{num_bytes / 1024:.1f} KB"
    return f"{num_bytes / (1024 * 1024):.2f} MB"


def find_ffmpeg() -> Optional[str]:
    return shutil.which("ffmpeg")


def load_picked_json(path: Optional[Path]) -> Dict[str, int]:
    if not path or not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {str(k): int(v) for k, v in data.items() if isinstance(v, (int, float, str)) and str(v).isdigit()}
    except Exception as exc:
        print(f"[WARN] 无法解析筛选文件 {path}: {exc}", file=sys.stderr)
    return {}


def discover_assets(root: Path, allowed_exts: set, picked_map: Dict[str, int]) -> Dict[str, Path]:
    """
    支持两种输入目录结构：
    1) 平铺目录：bg_uno.png, badge_01.png, bgm_lobby.wav ...
    2) Colab 候选包结构：<asset_key>/cand_0.png 或 <asset_key>/<asset_key>_cand0.png
       会根据 picked_map[asset_key] 选取对应候选索引（默认 0）。
    """
    found: Dict[str, Path] = {}
    if not root.exists():
        return found

    # Pass 1: direct files at root or inside category folders (images/badges/stickers/bgm/sfx)
    grouped_candidates: Dict[str, List[Tuple[int, Path]]] = {}
    for p in sorted(root.rglob("*")):
        if not p.is_file():
            continue
        if p.suffix.lower() not in allowed_exts:
            continue
        if any(part.startswith(".") or part == "__MACOSX" for part in p.parts):
            continue

        stem = p.stem
        # Detect candidate naming like "bg_uno_cand2" or "cand_2" inside folder "bg_uno"
        cand_idx = None
        asset_key = stem
        lower_stem = stem.lower()

        if "_cand" in lower_stem:
            base, tail = stem.rsplit("_cand", 1)
            tail_digits = tail.lstrip("_")
            if tail_digits.isdigit():
                asset_key = base
                cand_idx = int(tail_digits)
        elif lower_stem.startswith("cand_") or lower_stem.startswith("candidate_"):
            tail_digits = lower_stem.split("_", 1)[1]
            if tail_digits.isdigit():
                asset_key = p.parent.name
                cand_idx = int(tail_digits)

        if cand_idx is not None:
            grouped_candidates.setdefault(asset_key, []).append((cand_idx, p))
        else:
            # Prefer WAV/PNG master over compressed duplicates if both exist
            prev = found.get(asset_key)
            if prev is None or (p.suffix.lower() in {".png", ".wav", ".flac"} and prev.suffix.lower() not in {".png", ".wav", ".flac"}):
                found[asset_key] = p

    # Resolve candidate groups using picked_map (default to lowest index, usually 0)
    for key, cands in grouped_candidates.items():
        if key in found:
            continue
        cands.sort(key=lambda x: x[0])
        want_idx = picked_map.get(key, cands[0][0])
        chosen = next((p for idx, p in cands if idx == want_idx), cands[0][1])
        found[key] = chosen

    return found


def backup_original(src: Path, backup_dir: Path, dry_run: bool, skip_backup: bool) -> Optional[Path]:
    if skip_backup:
        return None
    dst = backup_dir / src.name
    if not dry_run:
        backup_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
    return dst


def generate_pwa_icons(src: Path, project_root: Path, dry_run: bool) -> Tuple[List[str], int, List[str]]:
    """从高分辨率主图标（>=2048px）生成全套 PWA 图标与多尺寸 favicon.ico。"""
    icons_dir = project_root / "assets" / "icons"
    outputs: List[str] = []
    warnings: List[str] = []
    total_out = 0

    targets = [
        (icons_dir / "icon-512.png", 512, False),
        (icons_dir / "icon-192.png", 192, False),
        (icons_dir / "icon-maskable-512.png", 512, True),
        (icons_dir / "icon-maskable-192.png", 192, True),
        (icons_dir / "apple-touch-icon.png", 180, False),
        (icons_dir / "favicon-32.png", 32, False),
    ]
    ico_path = project_root / "favicon.ico"

    if dry_run:
        for t_path, sz, is_mask in targets:
            outputs.append(str(t_path.relative_to(project_root)))
        outputs.append(str(ico_path.relative_to(project_root)))
        return outputs, 0, warnings

    if not HAS_PIL:
        warnings.append("未安装 Pillow，跳过图标裁切（请运行 pip install Pillow）")
        return outputs, 0, warnings

    icons_dir.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im).convert("RGBA")
        if min(im.size) < 1024:
            warnings.append(f"主图标分辨率 {im.size[0]}x{im.size[1]} 低于推荐 1024px/2048px")

        # Extract corner warm backdrop color for maskable safe-zone padding
        px = im.getpixel((4, 4))
        bg_rgba = (px[0], px[1], px[2], 255) if px[3] > 200 else (255, 243, 214, 255)

        for t_path, sz, is_mask in targets:
            if is_mask:
                # Maskable icons require 20% safe margin (artwork occupies inner 80% centered)
                canvas = Image.new("RGBA", (sz, sz), bg_rgba)
                inner = int(round(sz * 0.80))
                resized = ImageOps.fit(im, (inner, inner), method=Image.Resampling.LANCZOS)
                offset = (sz - inner) // 2
                canvas.paste(resized, (offset, offset), resized)
                out_im = canvas
            else:
                out_im = ImageOps.fit(im, (sz, sz), method=Image.Resampling.LANCZOS)

            out_im.save(t_path, format="PNG", optimize=True)
            sz_bytes = t_path.stat().st_size
            total_out += sz_bytes
            outputs.append(str(t_path.relative_to(project_root)))
            if sz_bytes > BUDGET_ICON_WARN:
                warnings.append(f"{t_path.name} 体积 {fmt_size(sz_bytes)} 超出建议值 {fmt_size(BUDGET_ICON_WARN)}")

        # Multi-size favicon.ico
        ico_base = ImageOps.fit(im, (64, 64), method=Image.Resampling.LANCZOS)
        ico_base.save(ico_path, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
        total_out += ico_path.stat().st_size
        outputs.append(str(ico_path.relative_to(project_root)))

    return outputs, total_out, warnings


def process_og_share(src: Path, project_root: Path, dry_run: bool) -> Tuple[List[str], int, List[str]]:
    out_path = project_root / "assets" / "images" / "og-share.png"
    warnings: List[str] = []
    if dry_run:
        return [str(out_path.relative_to(project_root))], 0, warnings
    if not HAS_PIL:
        warnings.append("未安装 Pillow，跳过 og-share.png 导出")
        return [], 0, warnings

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        og = ImageOps.fit(im, (1200, 630), method=Image.Resampling.LANCZOS)
        og.save(out_path, format="PNG", optimize=True)
    out_sz = out_path.stat().st_size
    if out_sz > 800 * 1024:
        warnings.append(f"og-share.png 体积 {fmt_size(out_sz)} 偏大，可适当降低纹理噪点")
    return [str(out_path.relative_to(project_root))], out_sz, warnings


def process_design_image(
    key: str,
    src: Path,
    project_root: Path,
    webp_quality: int,
    dry_run: bool,
) -> Tuple[List[str], int, List[str], str]:
    warnings: List[str] = []
    subdir = "assets/images"
    max_wh = (1280, 1280)
    keep_alpha = False

    for prefix, (sdir, mwh, alpha) in DESIGN_GROUPS.items():
        if key.startswith(prefix):
            subdir, max_wh, keep_alpha = sdir, mwh, alpha
            break

    out_path = project_root / subdir / f"{key}.webp"
    note = f"{subdir}/{key}.webp (<= {max_wh[0]}x{max_wh[1]})"

    if dry_run:
        return [str(out_path.relative_to(project_root))], 0, warnings, note
    if not HAS_PIL:
        warnings.append("未安装 Pillow，跳过 WebP 转换")
        return [], 0, warnings, note

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        orig_w, orig_h = im.size
        if max(orig_w, orig_h) < 1024:
            warnings.append(f"原图分辨率 {orig_w}x{orig_h} 偏低（建议 Colab 2048px+ 超分母图）")
        im = im.convert("RGBA" if keep_alpha else "RGB")
        im.thumbnail(max_wh, Image.Resampling.LANCZOS)
        im.save(out_path, format="WEBP", quality=webp_quality, method=6)
        final_w, final_h = im.size

    out_sz = out_path.stat().st_size
    if out_sz > BUDGET_IMAGE_WARN:
        warnings.append(f"{out_path.name} ({fmt_size(out_sz)}) 超过单图预算 {fmt_size(BUDGET_IMAGE_WARN)}")
    note = f"{orig_w}x{orig_h} -> {final_w}x{final_h} WebP (q={webp_quality})"
    return [str(out_path.relative_to(project_root))], out_sz, warnings, note


def encode_audio_dual(
    key: str,
    src: Path,
    project_root: Path,
    ffmpeg_bin: Optional[str],
    dry_run: bool,
) -> Tuple[List[str], int, List[str], str]:
    runtime_stem = AUDIO_NAME_MAP.get(key, key)
    is_bgm = runtime_stem.startswith("bgm_")
    audio_dir = project_root / "assets" / "audio"
    ogg_path = audio_dir / f"{runtime_stem}.ogg"
    mp3_path = audio_dir / f"{runtime_stem}.mp3"
    outputs = [
        str(ogg_path.relative_to(project_root)),
        str(mp3_path.relative_to(project_root)),
    ]
    warnings: List[str] = []
    note = f"双格式导出: {runtime_stem}.ogg (96k Vorbis) + {runtime_stem}.mp3 (128k)"

    if dry_run:
        if not ffmpeg_bin:
            warnings.append("本机未检测到 ffmpeg，正式导入前请先安装 ffmpeg（dry-run 已跳过转码）")
        return outputs, 0, warnings, note

    if not ffmpeg_bin:
        warnings.append("缺少 ffmpeg，无法转码 .ogg/.mp3（请运行 winget install Gyan.FFmpeg 或 brew install ffmpeg）")
        return [], 0, warnings, "跳过（缺少 ffmpeg）"

    audio_dir.mkdir(parents=True, exist_ok=True)
    bitrate_ogg = "96k" if is_bgm else "80k"
    bitrate_mp3 = "128k" if is_bgm else "112k"

    cmd_ogg = [
        ffmpeg_bin, "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(src), "-vn", "-ar", "44100", "-ac", "2",
        "-c:a", "libvorbis", "-b:a", bitrate_ogg, str(ogg_path),
    ]
    cmd_mp3 = [
        ffmpeg_bin, "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(src), "-vn", "-ar", "44100", "-ac", "2",
        "-c:a", "libmp3lame", "-b:a", bitrate_mp3, str(mp3_path),
    ]

    subprocess.run(cmd_ogg, check=True)
    subprocess.run(cmd_mp3, check=True)

    sz_ogg = ogg_path.stat().st_size
    sz_mp3 = mp3_path.stat().st_size
    budget = BUDGET_BGM_WARN if is_bgm else BUDGET_SFX_WARN
    if sz_ogg > budget:
        warnings.append(f"{ogg_path.name} ({fmt_size(sz_ogg)}) 超出预算 {fmt_size(budget)}")
    if sz_mp3 > budget:
        warnings.append(f"{mp3_path.name} ({fmt_size(sz_mp3)}) 超出预算 {fmt_size(budget)}")

    note = f"OGG {fmt_size(sz_ogg)} + MP3 {fmt_size(sz_mp3)}"
    return outputs, sz_ogg + sz_mp3, warnings, note


def print_report(records: List[ImportRecord], dry_run: bool, ogg_keys: List[str]) -> None:
    mode_tag = "DRY-RUN 预演模式（未写入任何文件）" if dry_run else "正式导入完成"
    print("\n" + "=" * 78)
    print(f"🍊 水豚情侣游乐园 • Colab 素材导入报告 [{mode_tag}]")
    print("=" * 78)
    if not records:
        print("未在指定目录中发现可导入的图片或音频素材。")
        return

    total_src = sum(r.src_bytes for r in records)
    total_out = sum(r.out_bytes for r in records)
    total_warn = sum(len(r.warnings) for r in records)

    print(f"{'类别':<8} {'素材键名':<22} {'源体积':>10} {'输出体积':>10}  说明")
    print("-" * 78)
    for r in records:
        out_str = "(dry-run)" if dry_run else fmt_size(r.out_bytes)
        print(f"{r.category:<8} {r.asset_key:<22} {fmt_size(r.src_bytes):>10} {out_str:>10}  {r.notes}")
        for w in r.warnings:
            print(f"   ⚠️  {w}")

    print("-" * 78)
    ratio = (total_out / total_src * 100.0) if (not dry_run and total_src > 0) else 0.0
    print(f"总计条目: {len(records)} | 原始总大小: {fmt_size(total_src)}" + (f" -> 导出总大小: {fmt_size(total_out)} ({ratio:.1f}%)" if not dry_run else ""))
    print(f"体积/环境提醒: {total_warn} 条")
    if ogg_keys:
        print("\n💡 若已导入 .ogg 音轨，可将以下键加入 js/audio.js 的 OGG_AVAILABLE 集合启用优先 OGG 播放：")
        print("   " + ", ".join(sorted(set(ogg_keys))))
    print("=" * 78 + "\n")


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="将 Google Colab 生成并筛选的 2048px+ 美术原图与 44.1/48kHz 母带音频导入到水豚情侣游乐园项目。",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--design-dir", type=Path, default=None, help="已筛选的 Colab 美术素材目录（支持平铺或候选子目录）")
    parser.add_argument("--music-dir", type=Path, default=None, help="已筛选的 Colab 音乐/音效母带目录（支持平铺或候选子目录）")
    parser.add_argument("--picked-design-json", type=Path, default=None, help="可选：preview_design.html 导出的候选索引 JSON")
    parser.add_argument("--picked-music-json", type=Path, default=None, help="可选：preview_audio.html 导出的候选索引 JSON")
    parser.add_argument("--project-root", type=Path, default=default_root, help=f"项目根目录（默认：{default_root}）")
    parser.add_argument("--webp-quality", type=int, default=86, help="WebP 压缩质量（1-100，默认 86）")
    parser.add_argument("--skip-backup", action="store_true", help="跳过原始高清图与 WAV 母带备份（默认会备份至 assets/originals_backup/）")
    parser.add_argument("--dry-run", action="store_true", help="仅预演扫描与导入清单，不修改项目文件")
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    project_root: Path = args.project_root.resolve()
    backup_root = project_root / "assets" / "originals_backup"

    if not args.design_dir and not args.music_dir:
        print("[提示] 请至少指定 --design-dir 或 --music-dir（可附带 --dry-run 预演）。运行 --help 查看完整用法。")
        return 0

    if not HAS_PIL and args.design_dir:
        print("[WARN] 当前 Python 环境未安装 Pillow，图片缩放/WebP/PWA 图标导出将无法实际写出。可运行: pip install Pillow")

    records: List[ImportRecord] = []
    imported_audio_rels: List[str] = []

    # 1. Process Design Assets
    if args.design_dir:
        if not args.design_dir.exists():
            print(f"[ERROR] 设计素材目录不存在: {args.design_dir}", file=sys.stderr)
            return 2
        picked_design = load_picked_json(args.picked_design_json or (args.design_dir / "picked_design.json"))
        design_map = discover_assets(args.design_dir, IMAGE_EXTS, picked_design)
        for key, src in sorted(design_map.items()):
            rec = ImportRecord(
                category="DESIGN",
                asset_key=key,
                source=str(src),
                src_bytes=src.stat().st_size,
            )
            bk = backup_original(src, backup_root / "design", args.dry_run, args.skip_backup)
            rec.backup = str(bk.relative_to(project_root)) if bk else None

            if key in {"icon_main", "app_icon", "pwa_icon"}:
                outs, out_sz, warns = generate_pwa_icons(src, project_root, args.dry_run)
                rec.outputs = outs
                rec.out_bytes = out_sz
                rec.warnings.extend(warns)
                rec.notes = f"全套 PWA 图标 ({len(outs)} 个文件，含 20% 安全边距 maskable)"
            elif key in {"og_share", "og_image"}:
                outs, out_sz, warns = process_og_share(src, project_root, args.dry_run)
                rec.outputs = outs
                rec.out_bytes = out_sz
                rec.warnings.extend(warns)
                rec.notes = "社交分享图 1200x630 PNG"
            else:
                outs, out_sz, warns, note = process_design_image(
                    key, src, project_root, max(40, min(100, args.webp_quality)), args.dry_run
                )
                rec.outputs = outs
                rec.out_bytes = out_sz
                rec.warnings.extend(warns)
                rec.notes = note
            records.append(rec)

    # 2. Process Music & SFX Assets
    if args.music_dir:
        if not args.music_dir.exists():
            print(f"[ERROR] 音频素材目录不存在: {args.music_dir}", file=sys.stderr)
            return 2
        picked_music = load_picked_json(args.picked_music_json or (args.music_dir / "picked_audio.json"))
        music_map = discover_assets(args.music_dir, AUDIO_EXTS, picked_music)
        ffmpeg_bin = find_ffmpeg()
        for key, src in sorted(music_map.items()):
            rec = ImportRecord(
                category="AUDIO",
                asset_key=key,
                source=str(src),
                src_bytes=src.stat().st_size,
            )
            bk = backup_original(src, backup_root / "audio", args.dry_run, args.skip_backup)
            rec.backup = str(bk.relative_to(project_root)) if bk else None
            outs, out_sz, warns, note = encode_audio_dual(key, src, project_root, ffmpeg_bin, args.dry_run)
            rec.outputs = outs
            rec.out_bytes = out_sz
            rec.warnings.extend(warns)
            rec.notes = note
            for o in outs:
                if o.endswith(".mp3"):
                    imported_audio_rels.append(o.replace("\\", "/"))
            records.append(rec)

    print_report(records, args.dry_run, imported_audio_rels)

    if not args.dry_run and records:
        report_path = project_root / "assets" / "import_report.json"
        report_path.parent.mkdir(parents=True, exist_ok=True)
        payload = [
            {
                "category": r.category,
                "asset_key": r.asset_key,
                "source": r.source,
                "backup": r.backup,
                "outputs": r.outputs,
                "src_bytes": r.src_bytes,
                "out_bytes": r.out_bytes,
                "warnings": r.warnings,
                "notes": r.notes,
            }
            for r in records
        ]
        report_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"📄 详细导入清单已保存至: {report_path}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
