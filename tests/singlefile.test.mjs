import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST_HTML = path.join(ROOT, "dist", "capybara_arcade_singlefile.html");

function walkFiles(dir, extFilter, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, extFilter, out);
    else if (extFilter(entry.name)) out.push(path.relative(ROOT, full).replace(/\\/g, "/"));
  }
  return out;
}

test("build_singlefile.py generates valid self-contained offline HTML bundle", () => {
  const stdout = execFileSync("python", ["build_singlefile.py"], {
    cwd: ROOT,
    encoding: "utf-8",
    timeout: 60000,
  });
  assert.match(stdout, /Bundled ->/, "Expected build_singlefile.py summary output");
  assert.equal(fs.existsSync(DIST_HTML), true, "Expected dist/capybara_arcade_singlefile.html to exist");

  const html = fs.readFileSync(DIST_HTML, "utf-8");
  assert.ok(html.length > 500_000, `Expected non-trivial bundle size, got ${html.length} bytes`);

  // 1. No unbundled external local CSS/JS/manifest tags remain
  assert.equal(/<script[^>]+src=["']\.\/js\//i.test(html), false, "Found unbundled ./js/ script tag");
  assert.equal(/<link[^>]+href=["']\.\/css\//i.test(html), false, "Found unbundled ./css/ link tag");
  assert.equal(/<link[^>]+rel=["']manifest["']/i.test(html), false, "Found unbundled manifest link tag");
  assert.equal(/<link[^>]+href=["']\.\/(favicon|assets\/)/i.test(html), false, "Found unbundled local icon link tag");

  // 2. Inline data-URI favicon present in <head>
  assert.match(html, /<link[^>]+rel="icon"[^>]+href="data:image\//i, "Expected inline data-URI favicon in <head>");

  // 3. Every CSS file in css/ is embedded
  const cssFiles = walkFiles(path.join(ROOT, "css"), (n) => n.endsWith(".css"));
  assert.ok(cssFiles.length >= 4, "Expected at least 4 CSS files");
  for (const relCss of cssFiles) {
    assert.ok(html.includes(`/* ===== ${relCss} ===== */`), `Missing bundled CSS: ${relCss}`);
  }

  // 4. Every JS module in js/ is defined in the collision-free module registry
  const jsFiles = walkFiles(path.join(ROOT, "js"), (n) => n.endsWith(".js"));
  assert.ok(jsFiles.includes("js/core/rules.js"), "Expected js/core/rules.js to exist");
  for (const relJs of jsFiles) {
    assert.ok(
      html.includes(`__define(${JSON.stringify(relJs)},`),
      `Missing bundled JS module in registry: ${relJs}`
    );
  }

  // 5. All media assets (webp images, png icons, favicon.ico, mp3/ogg audio) are embedded
  const expectedAssets = [
    ...walkFiles(path.join(ROOT, "assets", "images"), (n) => n.endsWith(".webp")),
    ...walkFiles(path.join(ROOT, "assets", "icons"), (n) => n.endsWith(".png")),
    ...walkFiles(path.join(ROOT, "assets", "audio"), (n) => n.endsWith(".mp3") || n.endsWith(".ogg")),
  ];
  if (fs.existsSync(path.join(ROOT, "favicon.ico"))) expectedAssets.push("favicon.ico");

  for (const assetRel of expectedAssets) {
    assert.ok(html.includes(`"${assetRel}": "data:`), `Missing embedded asset in __INLINE_ASSETS__: ${assetRel}`);
  }

  // 6. Strict JS syntax validation via new Function() on extracted inline <script>
  const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scriptMatches.length, 1, `Expected exactly 1 inline <script> block, found ${scriptMatches.length}`);
  const inlineJs = scriptMatches[0][1];
  assert.doesNotThrow(() => {
    new Function(inlineJs);
  }, "Bundled inline JS failed syntax validation");

  // 7. Ensure no raw top-level ESM import/export leaked into the non-module script
  assert.equal(/^[ \t]*(?:import|export)\s/m.test(inlineJs), false, "Found untransformed ESM import/export statement");
});
