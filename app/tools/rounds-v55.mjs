// v5.5 hotfix renders, 1280x800 @2x.   node tools/rounds-v55.mjs <round> [outDir]   (needs `npx vite preview --port 4173`)
// Asserts DOM facts so a PNG cannot pass while the UI is wrong, and prints sha256 per file.
import { chromium } from "playwright";
import fs from "node:fs";
import crypto from "node:crypto";
const round = process.argv[2] || "1";
const out = process.argv[3] || `../docs/renders/v5.5-hotfix/r${round}`;
const base = process.env.BASE || "http://localhost:4173";
fs.mkdirSync(out, { recursive: true });
const seed = (p) => p.addInitScript(() => { try { localStorage.setItem("luminos.appearance.v5", JSON.stringify({ seenOnboarding: true })); } catch {} });
const SHOTS = [
  ["01-home-2026-versions-open", "/#/home", async (p) => {
    await p.waitForTimeout(1200);
    await p.click("[data-testid=home-version]"); await p.waitForSelector("[data-testid=version-popover]");
    await p.waitForTimeout(500);
    const t = await p.innerText("[data-testid=version-popover]");
    for (const v of ["26.3", "1.21.11", "1.21.4", "1.20.4"]) if (!t.includes(v)) throw new Error("version missing in popover: " + v);
    const z = await p.evaluate(() => getComputedStyle(document.querySelector("[data-testid=version-popover]")).zIndex);
    if (z !== "9999") throw new Error("popover z-index " + z);
    // the popover is the top element at its own centre: nothing clips or covers it
    const top = await p.evaluate(() => { const r = document.querySelector("[data-testid=version-popover]").getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + 30); return !!e.closest("[data-testid=version-popover]"); });
    if (!top) throw new Error("popover is covered");
  }],
  ["02-home-launching-progress", "/?demo=launching#/home", async (p) => { await p.waitForSelector("[data-testid=launch-progress]"); await p.waitForSelector("[data-testid=log-drawer]"); }],
  ["03-home-game-running-state", "/?demo=running#/home", async (p) => { await p.waitForSelector("[data-testid=stop-game]"); await p.click("text=Show Game Log"); await p.waitForTimeout(400); }],
  ["04-signin-modal-microsoft-and-offline", "/#/home", async (p) => {
    await p.waitForTimeout(800); await p.evaluate(() => dispatchEvent(new Event("luminos:accounts"))); await p.waitForSelector("[data-testid=account-submit]");
    await p.fill("input[aria-label='Player name']", "Prashant"); await p.waitForTimeout(500);
  }],
  ["05-onboarding-account-working", "/?wizstep=3#/home", async (p) => { await p.waitForTimeout(1200); }],
  ["06-launcher-mods-and-engine", "/#/mods", async (p) => { await p.waitForTimeout(1200); }],
  ["07-home-launch-error", "/?demo=error#/home", async (p) => { await p.waitForSelector("[data-testid=launch-error]"); await p.waitForSelector("[data-testid=repair-retry]"); }],
];
const b = await chromium.launch({ args: ["--disable-gpu", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const errors = [];
for (const [name, route, setup] of SHOTS) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage(); await seed(p);
  p.on("pageerror", (e) => errors.push(name + ": " + e));
  await p.goto(base + route); await p.waitForTimeout(900);
  await setup(p);
  const f = `${out}/${name}.png`; await p.screenshot({ path: f });
  console.log(crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex").slice(0, 16), f);
  await ctx.close();
}
await b.close();
if (errors.length) { console.log("PAGE ERRORS", errors); process.exit(1); }
