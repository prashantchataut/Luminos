// v6.0.0 renders, 1280x800 @2x.  node tools/rounds-v60.mjs <round> <outDir>   (needs `vite preview --port 4173` in app/ and `--port 4174` in site/)
// Views 09/10 are the real in-game client classes rendered headlessly by `./gradlew test` (client/build/renders); they are copied, not redrawn.
import { chromium } from "playwright";
import fs from "node:fs";
import crypto from "node:crypto";
const round = process.argv[2] || "1", out = process.argv[3] || `../artifacts/renders/round${round}`;
fs.mkdirSync(out, { recursive: true });
const must = (c, m) => { if (!c) throw new Error(m); };
const seed = (p) => p.addInitScript(() => { try { localStorage.setItem("luminos.appearance.v5", JSON.stringify({ seenOnboarding: true })); } catch {} });
const SHOTS = [
  ["01-onboarding-wizard", "/?wizstep=0#/home", async (p) => { await p.waitForTimeout(1200); }, false],
  ["02-launcher-home", "/#/home", async (p) => { await p.waitForSelector("[data-testid=new-instance]"); await p.waitForTimeout(900); must(/New Instance/.test(await p.innerText("[data-testid=launch-capsule]")), "home must show + New Instance"); }],
  ["03-new-instance-modal", "/#/home", async (p) => { await p.click("[data-testid=launch-capsule] [data-testid=new-instance]"); await p.waitForSelector("[data-testid=new-instance-modal]"); const t = await p.innerText("[data-testid=new-instance-modal]"); for (const k of ["Minecraft version", "Memory", "Luminos Competitive", "Clean Fabric", "Modded", "Recommended"]) must(t.includes(k), "modal missing " + k); await p.waitForTimeout(500); }],
  ["04-instance-switcher", "/#/home", async (p) => { await p.click("[data-testid=launch-capsule] [data-testid=instance-select]"); await p.waitForSelector("[role=listbox][aria-label=Instances]"); must((await p.innerText("[role=listbox][aria-label=Instances]")).includes("Luminos Client"), "default instance listed"); await p.waitForTimeout(400); }],
  ["05-instances", "/#/instances", async (p) => { await p.waitForTimeout(900); }],
  ["06-mods", "/#/mods", async (p) => { await p.waitForTimeout(900); }],
  ["07-hud-studio", "/#/hud", async (p) => { await p.waitForTimeout(900); }],
  ["08-launcher-wardrobe-capes", "/#/cosmetics", async (p) => {
    await p.waitForSelector("canvas[aria-label^='3D preview']"); await p.waitForSelector("[data-testid=skin-presets]"); await p.waitForTimeout(3500 + Number(round) * 700);   // cape wave phase differs per round
    const t = await p.innerText("[data-testid=skin-presets]"); for (const k of ["Celestial Knight", "Astra Voyager", "Crimson Specialist", "Classic Slim"]) must(t.includes(k), "preset missing " + k);
  }],
  ["09-ingame-startup-menu", null, null], ["10-ingame-mod-menu", null, null],
  ["11-website", "http://localhost:4174/", async (p) => { await p.waitForTimeout(1500); }],
];
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
const res = {};
for (const [name, url, fn] of SHOTS) {
  const f = `${out}/${name}.png`;
  if (!url) { const src = fs.readdirSync("../client/build/renders").find((x) => x.includes(name.startsWith("09") ? "01-mc-startup-screen" : "02-mc-mod-menu-all")); fs.copyFileSync(`../client/build/renders/${src}`, f); }
  else {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }), p = await ctx.newPage(); await seed(p);
    await p.goto(url.startsWith("http") ? url : (process.env.BASE || "http://localhost:4173") + url); await fn(p); await p.screenshot({ path: f }); await ctx.close();
  }
  res[name] = crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
  console.log(name, res[name].slice(0, 16));
}
await browser.close();
fs.writeFileSync(`${out}/SHA256.json`, JSON.stringify(res, null, 1));
