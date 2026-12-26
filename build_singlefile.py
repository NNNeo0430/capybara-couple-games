"""Bundle the modular capybara-couple-games project into a single portable offline HTML file."""
import base64
import json
import os
import re

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT_HTML = os.path.join(ROOT, "dist", "capybara_arcade_v17_singlefile.html")
os.makedirs(os.path.dirname(OUT_HTML), exist_ok=True)


def read_text(rel_path):
    with open(os.path.join(ROOT, rel_path), "r", encoding="utf-8") as f:
        return f.read()


def encode_asset(rel_path, mime):
    full = os.path.join(ROOT, rel_path)
    if not os.path.exists(full):
        return None
    with open(full, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def strip_es_module(code):
    code = re.sub(r"^\s*import\s+[\s\S]*?from\s+['\"][^'\"]+['\"]\s*;?\s*$", "", code, flags=re.MULTILINE)
    code = re.sub(r"^\s*export\s+(?=(const|let|var|function|class|async\s+function)\b)", "", code, flags=re.MULTILINE)
    return code


def main():
    html = read_text("index.html")

    # Inline CSS
    css_bundle = "\n".join(read_text(p) for p in ["css/base.css", "css/monopoly.css", "css/uno.css", "css/arcade.css", "css/pwa.css"])
    html = re.sub(r'\s*<link\s+rel="(manifest|icon|apple-touch-icon|preload)"[^>]*>\s*', "\n", html)
    html = re.sub(r'\s*<link\s+rel="stylesheet"[^>]*>\s*', "\n", html)
    html = html.replace("</head>", f"  <style>\n{css_bundle}\n  </style>\n</head>")

    # Inline images + audio as __INLINE_ASSETS__
    inline_assets = {}
    img_dir = os.path.join(ROOT, "assets", "images")
    for fn in sorted(os.listdir(img_dir)):
        if fn.endswith(".webp") and fn not in ("lulu.webp", "lumei.webp"):
            rel = f"assets/images/{fn}"
            inline_assets[rel] = encode_asset(rel, "image/webp")

    audio_dir = os.path.join(ROOT, "assets", "audio")
    if os.path.isdir(audio_dir):
        for fn in sorted(os.listdir(audio_dir)):
            if fn.endswith(".mp3"):
                rel = f"assets/audio/{fn}"
                inline_assets[rel] = encode_asset(rel, "audio/mpeg")

    js_order = [
        "js/i18n.js",
        "js/audio.js",
        "js/skins.js",
        "js/network.js",
        "js/data/maps.js",
        "js/data/events.js",
        "js/monopoly/renderer.js",
        "js/monopoly/engine.js",
        "js/uno/uno.js",
        "js/games/ludo.js",
        "js/games/memory.js",
        "js/games/gomoku.js",
        "js/games/suika.js",
        "js/pwa.js",
        "js/main.js",
    ]
    js_bundle = "\n\n".join(f"// ===== {p} =====\n" + strip_es_module(read_text(p)) for p in js_order)
    assets_script = f"window.__INLINE_ASSETS__ = {json.dumps(inline_assets, ensure_ascii=False)};"

    html = re.sub(
        r'<script\s+type="module"\s+src="\./js/main\.js(?:\?[^"]*)?"></script>',
        lambda _: f"<script>\n{assets_script}\n(function(){{\n{js_bundle}\n}})();\n</script>",
        html,
    )

    with open(OUT_HTML, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"Bundled -> {OUT_HTML} ({os.path.getsize(OUT_HTML)/1024:.1f} KB, {len(inline_assets)} embedded assets)")


if __name__ == "__main__":
    main()
