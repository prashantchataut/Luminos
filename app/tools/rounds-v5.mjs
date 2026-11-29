// v5 launcher render rounds: 8 screens, 1280x800 @2x, real re-render every call.   node tools/rounds-v5.mjs <round> [outDir]
// Needs the app on :4173 (npm run build && npx vite preview --port 4173). Besides screenshots it asserts DOM facts so a PNG cannot pass while the UI is wrong.
import { chromium } from "playwright";
import fs from "node:fs";
import crypto from "node:crypto";

const round = process.argv[2] || "1";
const out = process.argv[3] || "../docs/design/rounds";
const app = process.env.BASE || "http://localhost:4173";
fs.mkdirSync(out, { recursive: true });
const BANNED = /oneclient|oneconfig|polyfrost|lunar|feather|hypixel/i;

const SCREENS = [
  ["onboarding-wizard", "/?wizstep=4#/home", { fresh: true, steps: async (p) => { await p.mouse.move(980, 330); await p.mouse.move(1010, 360, { steps: 6 }); await p.waitForTimeout(900); } }],
  ["home-dashboard", "/#/home", { steps: async (p) => { await p.waitForTimeout(500); } }],
  ["mods-oneconfig", "/#/mods", {}],
  ["mods-subsettings", "/?mod=keystrokes#/mods", { steps: async (p) => { await p.waitForSelector("[data-testid=slide-over]"); await p.waitForTimeout(500); } }],
  ["instances-clusters", "/#/instances", {}],
  ["hud-studio", "/?hudsnap=1#/hud", { steps: async (p) => { await p.waitForSelector("[data-testid=snap-x]"); await p.waitForTimeout(300); } }],
  ["capes-3d-wardrobe", "/#/cosmetics", { steps: async (p) => { await p.waitForTimeout(3200); } }],
  ["settings-java", "/?tab=java#/preferences", {}],
];

const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
const errors = [], facts = { round, screens: {} }, hashes = {};
for (const [name, route, o] of SCREENS) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  if (!o.fresh) await ctx.addInitScript(() => { try { localStorage.setItem("luminos.appearance.v5", JSON.stringify({ seenOnboarding: true })); } catch {} });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${name}: ${e}`));
  p.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  await p.goto(app + route); await p.waitForTimeout(1300);
  if (o.steps) await o.steps(p);
  const f = {};
  f.banned = await p.evaluate((src) => { const t = document.body.innerText; return new RegExp(src, "i").exec(t)?.[0] ?? null; }, BANNED.source);
  f.titlebar = await p.evaluate(() => ({ min: !!document.querySelector("[data-testid=win-minimize]"), max: !!document.querySelector("[data-testid=win-maximize]"), close: !!document.querySelector("[data-testid=win-close]"), drag: !!document.querySelector("header[data-tauri-drag-region]"), height: document.querySelector("header[data-tauri-drag-region]")?.getBoundingClientRect().height, wizard: !!document.querySelector("[data-testid=open-wizard]"), cluster: document.querySelector("[data-testid=cluster-indicator]")?.textContent }));
  f.sidebarW = await p.evaluate(() => document.querySelector("aside[aria-label=Navigation]")?.getBoundingClientRect().width ?? null);
  f.overflowX = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  if (name === "onboarding-wizard") f.wizard = await p.evaluate(() => ({ step: document.querySelector("[data-testid=wizard]")?.getAttribute("data-step"), dots: document.querySelectorAll("[data-testid=wizard-dots] button").length, field: document.querySelector("[data-testid=dot-field]")?.getAttribute("data-parallax") }));
  if (name === "home-dashboard") f.home = await p.evaluate(() => ({ versions: [...document.querySelectorAll("[aria-label='Minecraft version'][role=group] button")].map((x) => x.textContent), presets: [...document.querySelectorAll("[aria-label='Engine preset'][role=group] button")].map((x) => x.textContent), cta: document.querySelector("[data-testid=launch-cta]")?.textContent, empty: !!document.querySelector("[data-testid=quickplay-empty]") }));
  if (name === "mods-oneconfig") f.mods = await p.evaluate(() => ({ cards: document.querySelectorAll("[data-module]").length, pills: [...document.querySelectorAll("[aria-label=Category] button")].map((x) => x.textContent) }));
  if (name === "mods-subsettings") f.sub = await p.evaluate(() => { const r = document.querySelector("[data-testid=slide-over]")?.getBoundingClientRect(); return { width: r?.width, color: !!document.querySelector("[data-testid=color-picker]"), hex: document.querySelector("input[aria-label^='Hex colour']")?.value, keybind: !!document.querySelector("[data-testid=keybind-recorder]"), slider: !!document.querySelector("[data-testid=slide-over] input[type=range]") }; });
  if (name === "instances-clusters") f.clusters = await p.evaluate(() => [...document.querySelectorAll("[data-cluster]")].map((x) => x.getAttribute("data-cluster")));
  if (name === "hud-studio") f.hud = await p.evaluate(() => ({ snapX: !!document.querySelector("[data-testid=snap-x]"), widgets: document.querySelectorAll("[data-hud]").length, toolbar: document.querySelector("[data-testid=hud-toolbar]")?.textContent }));
  if (name === "capes-3d-wardrobe") f.capes = await p.evaluate(() => {
    const c = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0]; if (!c) return { canvas: false };
    const t = document.createElement("canvas"); t.width = 64; t.height = 64; const g = t.getContext("2d"); g.drawImage(c, 0, 0, 64, 64);
    const d = g.getImageData(0, 0, 64, 64).data; let lum = 0, n = 0, max = 0; for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; lum += l; n++; max = Math.max(max, l); }
    return { canvas: true, meanLuma: Math.round(lum / n), maxLuma: Math.round(max), capeCards: document.querySelectorAll("[data-3d=cape]").length, collections: [...document.querySelectorAll("[aria-label='Cape collections'] button")].map((x) => x.textContent), text: /wings|pets/i.test(document.body.innerText) };
  });
  facts.screens[name] = f;
  const file = `${out}/launcher-${name}-${round}.png`;
  await p.screenshot({ path: file });
  hashes[name] = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  await ctx.close();
}
await b.close();
facts.errors = errors; facts.hashes = hashes;
fs.writeFileSync(`${out}/facts-${round}.json`, JSON.stringify(facts, null, 2));
console.log(JSON.stringify(facts, null, 1));
