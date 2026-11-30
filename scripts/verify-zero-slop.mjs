#!/usr/bin/env node
// Zero-emoji / zero-slop gate. Scans app/src, client/src (all source sets) and site/src.
//   1. emoji and symbol-glyph icons (Extended_Pictographic, dingbats, geometric shapes, arrows, math operators used as icons)
//   2. banned marketing phrases
//   3. competitor names inside app/src and client/src
// Exit code 0 only when all three counts are zero.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EMOJI = /\p{Extended_Pictographic}|[\u2190-\u21FF\u2295\u2296\u25A0-\u25FF\u2600-\u27BF\u2B00-\u2BFF\uFF0B\uFE0F\u200D]/u;
const SLOP = /\b(supercharge[ds]?|seamless(ly)?|elevate[ds]?|unleash(es|ed)?|next-gen|revolutionary|cutting-edge|game-changer|dive in|reimagined|all-in-one powerhouse|crafted with precision|tailored for you|experience the future)\b/i;
// Prefix match on purpose: identifiers such as OneConfigPanel must count, so no trailing \b on the first group.
const COMPETITOR = /\b(OneClient|OneConfig|Polyfrost)|\b(Lunar Practice|Hypixel Network)\b/;
const SCAN = [
  { dir: "app/src", competitors: true },
  { dir: "client/src", competitors: true },
  { dir: "site/src", competitors: false },
];
const EXT = /\.(tsx?|css|html|java|json|mjs|js|rs|toml|md)$/;
const SKIP_DIR = new Set(["node_modules", "dist", "build", ".gradle", "assets"]);
// Third-party data files copied from public registries; not our copy.
const SKIP_FILE = /(modrinth-meta|news-cache|servers-cache|library)\.json$/;

// v5.2 "AI-coded UI" patterns (app/src and site/src only):
//   uppercase  - ALL-CAPS tracked micro-labels (text-transform: uppercase, tracking-wider/widest/[0.x em])
//   gradient   - indigo-cyan gradients (a gradient that names #5B7CFF, #38BDF8 or #3B5BDB)
//   glow       - neon radial glows built from the old indigo/blue accents
const UPPER = /\buppercase\b|text-transform:\s*uppercase|tracking-(wider|widest)\b|tracking-\[0\.\d+em\]/;
const INDIGO_GRADIENT = /(linear|radial)-gradient\([^)]*#?(5B7CFF|38BDF8|3B5BDB)/i;
const NEON_GLOW = /radial-gradient\([^)]*rgba\((91,\s*124,\s*255|52,\s*100,\s*255|56,\s*189,\s*248)/;
const hits = { emoji: [], slop: [], competitor: [], uppercase: [], gradient: [], glow: [] };
let files = 0;
function walk(dir, competitors) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(p, competitors); continue; }
    if (!EXT.test(e.name) || SKIP_FILE.test(p)) continue;
    files++;
    fs.readFileSync(p, "utf8").split("\n").forEach((l, i) => {
      const where = `${path.relative(root, p)}:${i + 1}`;
      const m = l.match(EMOJI); if (m) hits.emoji.push(`${where}  U+${m[0].codePointAt(0).toString(16).toUpperCase()}`);
      const s = l.replace(/complementary[ -]reimagined/gi, "").match(SLOP); if (s) hits.slop.push(`${where}  "${s[0]}"`);
      const ui = /^(app|site)\//.test(where);
      if (ui && UPPER.test(l)) hits.uppercase.push(where);
      if (ui && INDIGO_GRADIENT.test(l)) hits.gradient.push(where);
      if (ui && NEON_GLOW.test(l)) hits.glow.push(where);
      if (competitors) { const c = l.match(COMPETITOR); if (c) hits.competitor.push(`${where}  "${c[0]}"`); }
    });
  }
}
for (const { dir, competitors } of SCAN) { const d = path.join(root, dir); if (fs.existsSync(d)) walk(d, competitors); }
for (const [k, v] of Object.entries(hits)) if (v.length) console.log(`\n${k}:\n  ` + v.slice(0, 40).join("\n  "));
const total = Object.values(hits).reduce((n, v) => n + v.length, 0);
console.log(`\nscanned ${files} files: ${hits.emoji.length} emojis, ${hits.slop.length} slop phrases, ${hits.competitor.length} competitor leaks, ${hits.uppercase.length} uppercase labels, ${hits.gradient.length} indigo-cyan gradients, ${hits.glow.length} neon glows`);
console.log(`${total} violations`);
process.exit(total ? 1 : 0);
