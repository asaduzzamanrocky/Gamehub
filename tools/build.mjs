// Bundles assets/world.js + three.js + addons into one minified, versioned file and stamps
// index.html with fresh version numbers so browsers can cache everything for a long time.
// Run: node tools/build.mjs   (needs esbuild: npm i -g esbuild, or NODE_PATH pointing at it)
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vendor = resolve(root, "assets/vendor");
const out = await build({
  entryPoints: [resolve(root, "assets/world.js")], bundle: true, format: "esm", minify: true, write: false,
  target: ["es2020"], legalComments: "eof",
  plugins: [{ name: "vendor-three", setup(b) {
    b.onResolve({ filter: /^three$/ }, () => ({ path: resolve(vendor, "three.module.min.js") }));
    b.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: resolve(vendor, "addons", a.path.slice("three/addons/".length)) }));
  } }],
});
const code = out.outputFiles[0].contents;
const hash = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 10);
const name = `world.${hash(code)}.js`;
for (const f of readdirSync(resolve(root, "assets"))) if (/^world\.[0-9a-f]{10}\.js$/.test(f) && f !== name) unlinkSync(resolve(root, "assets", f));
writeFileSync(resolve(root, "assets", name), code);
let html = readFileSync(resolve(root, "index.html"), "utf8");
html = html.replace(/assets\/world(\.[0-9a-f]{10})?\.js/g, `assets/${name}`);
for (const f of ["assets/style.css", "assets/ui.js"]) {
  const v = hash(readFileSync(resolve(root, f)));
  html = html.replace(new RegExp(f.replace(/\./g, "\\.") + "(\\?v=[0-9a-f]+)?", "g"), `${f}?v=${v}`);
}
writeFileSync(resolve(root, "index.html"), html);
console.log(`${name}  ${(code.length / 1024).toFixed(0)} KB`);
