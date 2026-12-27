"""Bundle the modular capybara-couple-games project into a single portable offline HTML file."""
import base64
import json
import os
import posixpath
import re

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT_HTML = os.path.join(ROOT, "dist", "capybara_arcade_singlefile.html")
os.makedirs(os.path.dirname(OUT_HTML), exist_ok=True)

BASE_CSS_ORDER = ["base.css", "monopoly.css", "uno.css", "arcade.css"]

MIME_BY_EXT = {
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
}


def read_text(rel_path):
    with open(os.path.join(ROOT, rel_path), "r", encoding="utf-8") as f:
        return f.read()


def encode_asset(rel_path, mime=None):
    full = os.path.join(ROOT, rel_path)
    if not os.path.exists(full):
        return None
    if mime is None:
        ext = os.path.splitext(rel_path)[1].lower()
        mime = MIME_BY_EXT.get(ext, "application/octet-stream")
    with open(full, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def discover_css_files():
    css_dir = os.path.join(ROOT, "css")
    if not os.path.isdir(css_dir):
        return []
    found = sorted(fn for fn in os.listdir(css_dir) if fn.endswith(".css"))
    ordered = []
    for base in BASE_CSS_ORDER:
        if base in found:
            ordered.append(f"css/{base}")
    for fn in found:
        if fn not in BASE_CSS_ORDER:
            ordered.append(f"css/{fn}")
    return ordered


def discover_js_files():
    js_root = os.path.join(ROOT, "js")
    all_files = []
    for dirpath, _, filenames in os.walk(js_root):
        for fn in filenames:
            if fn.endswith(".js"):
                rel = os.path.relpath(os.path.join(dirpath, fn), ROOT).replace("\\", "/")
                all_files.append(rel)

    def sort_key(p):
        if p == "js/i18n.js":
            return (0, 0, p)
        if p.startswith("js/core/"):
            return (1, 0, p)
        if p == "js/audio.js":
            return (2, 0, p)
        if p == "js/skins.js":
            return (2, 1, p)
        if p == "js/network.js":
            return (2, 2, p)
        if "/" not in p[3:] and p != "js/main.js":
            # Core root utilities such as stats*, pwa, fx
            if p.startswith("js/stats"):
                return (3, 0, p)
            if p == "js/pwa.js":
                return (3, 1, p)
            if p == "js/fx.js":
                return (3, 2, p)
            return (3, 3, p)
        if p.startswith("js/data/"):
            return (4, 0, p)
        if p == "js/monopoly/renderer.js":
            return (5, 0, p)
        if p == "js/monopoly/engine.js":
            return (5, 1, p)
        if p.startswith("js/monopoly/"):
            return (5, 2, p)
        if p.startswith("js/uno/"):
            return (6, 0, p)
        if p.startswith("js/games/"):
            return (7, 0, p)
        if p == "js/main.js":
            return (99, 0, p)
        return (8, 0, p)

    return sorted(all_files, key=sort_key)


def collect_inline_assets():
    assets = {}

    def add_dir(rel_dir, allowed_exts):
        full_dir = os.path.join(ROOT, rel_dir)
        if not os.path.isdir(full_dir):
            return
        for fn in sorted(os.listdir(full_dir)):
            ext = os.path.splitext(fn)[1].lower()
            if ext in allowed_exts:
                rel = f"{rel_dir}/{fn}"
                encoded = encode_asset(rel)
                if encoded:
                    assets[rel] = encoded

    add_dir("assets/images", {".webp"})
    add_dir("assets/icons", {".png"})
    add_dir("assets/audio", {".mp3", ".ogg"})
    add_dir("assets/badges", {".webp", ".png", ".svg", ".jpg", ".jpeg"})
    add_dir("assets/stickers", {".webp", ".png", ".svg", ".jpg", ".jpeg"})

    if os.path.isfile(os.path.join(ROOT, "favicon.ico")):
        assets["favicon.ico"] = encode_asset("favicon.ico", "image/x-icon")

    return assets


def resolve_module_id(from_module, specifier):
    clean = specifier.split("?", 1)[0].split("#", 1)[0]
    if clean.startswith("."):
        base_dir = posixpath.dirname(from_module)
        return posixpath.normpath(posixpath.join(base_dir, clean))
    return posixpath.normpath(clean)


def _parse_binding_list(raw):
    items = []
    # Strip inline comments inside multi-line braces
    cleaned = re.sub(r"//[^\n]*", "", raw)
    cleaned = re.sub(r"/\*[\s\S]*?\*/", "", cleaned)
    for part in cleaned.split(","):
        part = part.strip()
        if not part:
            continue
        m = re.match(r"^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$", part)
        if m:
            items.append((m.group(1), m.group(2)))
        else:
            items.append((part, part))
    return items


def _format_destructure(pairs):
    parts = []
    for orig, local in pairs:
        parts.append(orig if orig == local else f"{orig}: {local}")
    return "{ " + ", ".join(parts) + " }"


def _extract_declared_names(decl_head):
    s = decl_head.strip()
    if s.startswith("{"):
        inner = s[1:-1]
        names = []
        for part in inner.split(","):
            part = part.strip()
            if not part:
                continue
            part = part.split("=", 1)[0].strip()
            if ":" in part:
                part = part.split(":", 1)[1].strip()
            part = part.lstrip(".")
            if re.match(r"^[A-Za-z_$][\w$]*$", part):
                names.append(part)
        return names
    if s.startswith("["):
        inner = s[1:-1]
        names = []
        for part in inner.split(","):
            part = part.strip().split("=", 1)[0].strip().lstrip(".")
            if re.match(r"^[A-Za-z_$][\w$]*$", part):
                names.append(part)
        return names
    return [s] if re.match(r"^[A-Za-z_$][\w$]*$", s) else []


def transform_es_module(rel_path, code):
    """Transform an ES module into a collision-free __define factory body."""
    imp_counter = 0
    exports = {}  # exported_name -> local_identifier

    def next_imp_var(prefix="__imp"):
        nonlocal imp_counter
        imp_counter += 1
        return f"{prefix}_{imp_counter}"

    # 1. Transform import statements (default, named, namespace, mixed, multi-line, side-effect)
    def repl_import_from(m):
        clause = m.group(1).strip()
        spec = m.group(2)
        target_id = resolve_module_id(rel_path, spec)
        var = next_imp_var("__imp")
        lines = [f"const {var} = __require({json.dumps(target_id)});"]

        # Namespace only: * as ns
        ns_only = re.match(r"^\*\s+as\s+([A-Za-z_$][\w$]*)$", clause)
        if ns_only:
            lines.append(f"const {ns_only.group(1)} = {var};")
            return "\n".join(lines)

        # Named only: { ... }
        named_only = re.match(r"^\{([\s\S]*)\}$", clause)
        if named_only:
            pairs = _parse_binding_list(named_only.group(1))
            if pairs:
                lines.append(f"const {_format_destructure(pairs)} = {var};")
            return "\n".join(lines)

        # Default + named: def, { ... }
        def_named = re.match(r"^([A-Za-z_$][\w$]*)\s*,\s*\{([\s\S]*)\}$", clause)
        if def_named:
            lines.append(f"const {def_named.group(1)} = {var}.default;")
            pairs = _parse_binding_list(def_named.group(2))
            if pairs:
                lines.append(f"const {_format_destructure(pairs)} = {var};")
            return "\n".join(lines)

        # Default + namespace: def, * as ns
        def_ns = re.match(r"^([A-Za-z_$][\w$]*)\s*,\s*\*\s+as\s+([A-Za-z_$][\w$]*)$", clause)
        if def_ns:
            lines.append(f"const {def_ns.group(1)} = {var}.default;")
            lines.append(f"const {def_ns.group(2)} = {var};")
            return "\n".join(lines)

        # Default only: def
        lines.append(f"const {clause} = {var}.default;")
        return "\n".join(lines)

    code = re.sub(
        r"^[ \t]*import\s+([\s\S]*?)\s+from\s+['\"]([^'\"]+)['\"]\s*;?",
        repl_import_from,
        code,
        flags=re.MULTILINE,
    )

    # Side-effect import: import "./foo.js";
    def repl_import_side(m):
        target_id = resolve_module_id(rel_path, m.group(1))
        return f"__require({json.dumps(target_id)});"

    code = re.sub(
        r"^[ \t]*import\s+['\"]([^'\"]+)['\"]\s*;?",
        repl_import_side,
        code,
        flags=re.MULTILINE,
    )

    # 2. Re-exports: export * from "..." and export { ... } from "..."
    def repl_reexport_all(m):
        target_id = resolve_module_id(rel_path, m.group(1))
        return f"Object.assign(__exports, __require({json.dumps(target_id)}));"

    code = re.sub(
        r"^[ \t]*export\s+\*\s+from\s+['\"]([^'\"]+)['\"]\s*;?",
        repl_reexport_all,
        code,
        flags=re.MULTILINE,
    )

    def repl_reexport_named(m):
        pairs = _parse_binding_list(m.group(1))
        target_id = resolve_module_id(rel_path, m.group(2))
        var = next_imp_var("__re")
        lines = [f"const {var} = __require({json.dumps(target_id)});"]
        for orig, exported in pairs:
            lines.append(f"__exports[{json.dumps(exported)}] = {var}[{json.dumps(orig)}];")
        return "\n".join(lines)

    code = re.sub(
        r"^[ \t]*export\s+\{([\s\S]*?)\}\s+from\s+['\"]([^'\"]+)['\"]\s*;?",
        repl_reexport_named,
        code,
        flags=re.MULTILINE,
    )

    # 3. export default function/class/expression
    def repl_export_default_fn(m):
        async_kw = m.group(1) or ""
        name = m.group(2)
        exports["default"] = name
        return f"{async_kw}function {name}"

    code = re.sub(
        r"^[ \t]*export\s+default\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)",
        repl_export_default_fn,
        code,
        flags=re.MULTILINE,
    )

    def repl_export_default_cls(m):
        name = m.group(1)
        exports["default"] = name
        return f"class {name}"

    code = re.sub(
        r"^[ \t]*export\s+default\s+class\s+([A-Za-z_$][\w$]*)",
        repl_export_default_cls,
        code,
        flags=re.MULTILINE,
    )

    code = re.sub(
        r"^[ \t]*export\s+default\s+",
        "__exports.default = ",
        code,
        flags=re.MULTILINE,
    )

    # 4. export [async] function / export class
    def repl_export_fn(m):
        async_kw = m.group(1) or ""
        name = m.group(2)
        exports[name] = name
        return f"{async_kw}function {name}"

    code = re.sub(
        r"^[ \t]*export\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)",
        repl_export_fn,
        code,
        flags=re.MULTILINE,
    )

    def repl_export_cls(m):
        name = m.group(1)
        exports[name] = name
        return f"class {name}"

    code = re.sub(
        r"^[ \t]*export\s+class\s+([A-Za-z_$][\w$]*)",
        repl_export_cls,
        code,
        flags=re.MULTILINE,
    )

    # 5. export const/let/var
    def repl_export_var(m):
        kw = m.group(1)
        lhs = m.group(2)
        for name in _extract_declared_names(lhs):
            exports[name] = name
        return f"{kw} {lhs}"

    code = re.sub(
        r"^[ \t]*export\s+(const|let|var)\s+(\{[^}]+\}|\[[^\]]+\]|[A-Za-z_$][\w$]*)",
        repl_export_var,
        code,
        flags=re.MULTILINE,
    )

    # 6. export { a, b as c };
    def repl_export_list(m):
        for local, exported in _parse_binding_list(m.group(1)):
            exports[exported] = local
        return ""

    code = re.sub(
        r"^[ \t]*export\s+\{([\s\S]*?)\}\s*;?",
        repl_export_list,
        code,
        flags=re.MULTILINE,
    )

    if exports:
        getter_entries = ", ".join(
            f"{json.dumps(exp_name)}: () => {local_name}"
            for exp_name, local_name in exports.items()
        )
        code = code.rstrip() + f"\n__export(__exports, {{ {getter_entries} }});\n"

    return code


def inline_css_urls(css_text, inline_assets):
    def repl(m):
        raw = m.group(1).strip().strip("'\"")
        if raw.startswith("data:") or raw.startswith("http"):
            return m.group(0)
        clean = raw.split("?", 1)[0].split("#", 1)[0]
        clean = re.sub(r"^(\./|\.\./)+", "", clean)
        if clean in inline_assets:
            return f'url("{inline_assets[clean]}")'
        return m.group(0)

    return re.sub(r"url\(([^)]+)\)", repl, css_text)


def build_module_bundle(js_files):
    runtime = """const __MOD__ = Object.create(null);
const __CACHE__ = Object.create(null);
function __define(id, factory) { __MOD__[id] = factory; }
function __export(target, getters) {
  for (const k in getters) {
    Object.defineProperty(target, k, { enumerable: true, configurable: true, get: getters[k] });
  }
}
function __require(id) {
  if (__CACHE__[id]) return __CACHE__[id];
  const factory = __MOD__[id];
  if (!factory) throw new Error("Missing bundled module: " + id);
  const exports = {};
  __CACHE__[id] = exports;
  factory(__require, exports);
  return exports;
}"""

    chunks = [runtime]
    for rel in js_files:
        body = transform_es_module(rel, read_text(rel))
        chunks.append(
            f"// ===== {rel} =====\n"
            f"__define({json.dumps(rel)}, function(__require, __exports) {{\n"
            f"{body}\n"
            f"}});"
        )

    chunks.append('__require("js/main.js");')
    return "\n\n".join(chunks)


def main():
    html = read_text("index.html")
    inline_assets = collect_inline_assets()

    # Auto-discover and inline CSS
    css_files = discover_css_files()
    css_bundle = "\n\n".join(
        f"/* ===== {p} ===== */\n" + inline_css_urls(read_text(p), inline_assets)
        for p in css_files
    )

    # Strip external manifest/icon/preload/stylesheet links, then re-insert inline data-URI favicons + <style>
    html = re.sub(r'\s*<link\s+rel="(manifest|icon|apple-touch-icon|preload)"[^>]*>\s*', "\n", html)
    html = re.sub(r'\s*<link\s+rel="stylesheet"[^>]*>\s*', "\n", html)

    icon_tags = []
    if "favicon.ico" in inline_assets:
        icon_tags.append(f'  <link rel="icon" type="image/x-icon" href="{inline_assets["favicon.ico"]}" />')
    if "assets/icons/favicon-32.png" in inline_assets:
        icon_tags.append(
            f'  <link rel="icon" type="image/png" sizes="32x32" href="{inline_assets["assets/icons/favicon-32.png"]}" />'
        )
    if "assets/icons/apple-touch-icon.png" in inline_assets:
        icon_tags.append(
            f'  <link rel="apple-touch-icon" sizes="180x180" href="{inline_assets["assets/icons/apple-touch-icon.png"]}" />'
        )
    icons_block = ("\n".join(icon_tags) + "\n") if icon_tags else ""
    html = html.replace("</head>", f"{icons_block}  <style>\n{css_bundle}\n  </style>\n</head>")

    # Auto-discover and bundle JS via collision-free module registry
    js_files = discover_js_files()
    js_bundle = build_module_bundle(js_files)
    assets_script = f"window.__INLINE_ASSETS__ = {json.dumps(inline_assets, ensure_ascii=False)};"
    full_script = f"{assets_script}\n(function(){{\n{js_bundle}\n}})();".replace("</script", "<\\/script")

    html, n_sub = re.subn(
        r'<script\s+type="module"\s+src="\./js/main\.js(?:\?[^"]*)?"></script>',
        lambda _: f"<script>\n{full_script}\n</script>",
        html,
    )
    if n_sub != 1:
        raise RuntimeError(f"Expected 1 module script entry tag in index.html, replaced {n_sub}")

    with open(OUT_HTML, "w", encoding="utf-8") as f:
        f.write(html)

    print(
        f"Bundled -> {OUT_HTML} ({os.path.getsize(OUT_HTML)/1024:.1f} KB, "
        f"{len(css_files)} CSS, {len(js_files)} JS, {len(inline_assets)} embedded assets)"
    )


if __name__ == "__main__":
    main()
