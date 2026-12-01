// v5.9.0 renders, 1280x800 @2x.   INGAME=<gradle rendersDir> node tools/rounds-v59.mjs <round> [outDir]   (needs `npx vite preview --port 4173` in app/ and `--port 4174` in site/)
// Views 09/10: the client UI is unchanged in 5.9.0, so they are the v5.8.0 renders of the real client classes (docs/screenshots/v5.8), copied, not redrawn. View 11 is the website section.
// Asserts DOM facts so a PNG cannot pass while the UI is wrong, and prints the sha256 of every file.
import { chromium } from "playwright";
import fs from "node:fs";
import crypto from "node:crypto";
const round = process.argv[2] || "1";
const out = process.argv[3] || `../artifacts/renders/round${round}`;
const base = process.env.BASE || "http://localhost:4173";
fs.mkdirSync(out, { recursive: true });
const seed = (p) => p.addInitScript(() => { try { localStorage.setItem("luminos.appearance.v5", JSON.stringify({ seenOnboarding: true })); } catch {} });
const must = (c, m) => { if (!c) throw new Error(m); };
const zOf = (p, sel) => p.evaluate((s) => getComputedStyle(document.querySelector(s)).zIndex, sel);
const SHOTS = [
  ["01-onboarding-wizard", "/?wizstep=0#/home", async (p) => { await p.waitForTimeout(1200); }, false],
  ["02-launcher-home", "/#/home", async (p) => {
    await p.waitForSelector("[data-testid=preflight-strip]"); await p.waitForTimeout(900);
    const t = await p.innerText("[data-testid=launch-capsule]"); must(/Launch Luminos/.test(t) && /Minecraft/.test(t), "launch label: " + t);
    const box = await p.locator("[data-testid=home-launch]").boundingBox(); must(box.width >= 180 && box.height >= 48, "launch button too small " + JSON.stringify(box));
    const s = await p.innerText("[data-testid=preflight-strip]"); must(/Offline|Microsoft|Ely\.by/.test(s) && /Java \d+/.test(s) && /RAM/.test(s) && /Console/.test(s), "preflight strip: " + s);
    must(await p.locator("[data-testid=profile-pill]").count() === 1, "profile pill missing");
    const q = await p.innerText("[data-testid=quickplay-servers]"); for (const k of ["Hypixel", "Hoplite", "MCC Island", "Quick Join"]) must(q.includes(k), "quick-play missing " + k);
    must(await p.locator("[data-testid=quick-join]").count() === 3, "three Quick Join buttons");
    // nothing may overlap: launch capsule, quick-play strip and the recent row each have their own band
    const r = await p.evaluate(() => ["launch-capsule", "quickplay-servers", "jump-back-in", "preflight-strip"].map((t) => { const b = document.querySelector(`[data-testid=${t}]`).getBoundingClientRect(); return [t, Math.round(b.top), Math.round(b.bottom), Math.round(b.right)]; }));
    const by = Object.fromEntries(r.map((x) => [x[0], x])); must(by["preflight-strip"][2] <= by["quickplay-servers"][1] + 2, "pre-flight strip overlaps quick-play: " + JSON.stringify(r)); must(by["quickplay-servers"][2] <= by["jump-back-in"][1] + 2, "quick-play overlaps recent row: " + JSON.stringify(r)); must(by["launch-capsule"][3] <= 1280, "launch capsule overflows the window: " + JSON.stringify(r));
  }],
  ["03b-launcher-profile-manager", "/#/home", async (p) => {
    await p.waitForSelector("[data-testid=profile-pill]"); await p.waitForTimeout(700); await p.click("[data-testid=profile-pill]"); await p.waitForSelector("[data-testid=profile-popover]");
    const pop = await p.innerText("[data-testid=profile-popover]"); for (const k of ["2026 Latest", "Competitive PvP", "Modded Performance", "Classic PvP", "Manage profiles"]) must(pop.includes(k), "profile popover missing " + k);
    await p.click("[data-testid=manage-profiles]"); await p.waitForSelector("[data-testid=profile-manager]"); await p.waitForTimeout(400);
    await p.getByRole("button", { name: /Competitive PvP/ }).first().click(); await p.waitForTimeout(250);
    const t = await p.innerText("[data-testid=profile-manager]"); for (const k of ["4 GB", "Low latency", "Clone", "Export", "Open instance folder", "Use this profile", "New profile", "Import JSON"]) must(t.includes(k), "profile manager missing " + k);
    await p.click("button:has-text('Clone')"); await p.waitForTimeout(500); const t2 = await p.innerText("[data-testid=profile-manager]"); must(/Competitive PvP copy/.test(t2), "clone did not appear");
    await p.waitForTimeout(300);
  }],
  ["05d-launcher-crash-doctor", "/?demoCrash=oom#/home", async (p) => {
    await p.waitForSelector("[data-testid=crash-doctor]"); await p.waitForTimeout(500); must(!/Java 25 could not/.test(await p.innerText("body")), "demo error text must agree with the doctor finding");
    const t = await p.innerText("[data-testid=crash-doctor]"); for (const k of ["Crash Doctor", "ran out of memory", "OutOfMemoryError", "Raise RAM to 4 GB", "Copy Diagnostic Report"]) must(t.includes(k), "doctor missing " + k);
    await p.click("[data-testid=doctor-fix]"); await p.waitForTimeout(600);
  }],
  ["03-launcher-version-switcher-open", "/#/home", async (p) => {
    await p.waitForTimeout(1200); await p.click("[data-testid=home-version]"); await p.waitForSelector("[data-testid=version-popover]"); await p.waitForTimeout(500);
    const t = await p.innerText("[data-testid=version-popover]");
    for (const v of ["26.1.2", "26.1", "1.21.11", "1.21.8", "1.21.5", "1.21.4", "1.21.1", "1.20.6", "1.20.4", "1.20.1", "1.19.4", "1.18.2", "1.16.5", "1.8.9", "Java 25", "Java 21", "Java 17", "Java 8", "Ready", "Latest 2026 & 1.21.x Releases", "Popular Competitive & Modded"]) must(t.toLowerCase().includes(v.toLowerCase()), "popover missing: " + v);
    must((await zOf(p, "[data-testid=version-popover]")) === "9999", "popover z-index");
    const top = await p.evaluate(() => { const r = document.querySelector("[data-testid=version-popover]").getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + 30); return !!e.closest("[data-testid=version-popover]"); }); must(top, "popover is covered");
    await p.fill("[data-testid=version-search]", "1.20"); await p.waitForTimeout(150);
    const f = await p.innerText("[data-testid=version-popover]"); must(f.includes("1.20.4") && !f.includes("26.1.2"), "search filter");
    await p.fill("[data-testid=version-search]", ""); await p.waitForTimeout(200);
  }],
  ["04-launcher-signin-modal", "/#/home", async (p) => {
    await p.waitForTimeout(800); await p.evaluate(() => sessionStorage.setItem("luminos.accounts.tab", "ms")); await p.click("[data-testid=pf-account]"); await p.waitForSelector("[data-testid=ms-signin]");
    const t = await p.innerText("[role=dialog]"); for (const k of ["Play offline", "Microsoft", "Ely.by", "Sign in with Microsoft", "Use my browser instead"]) must(t.includes(k), "sign-in missing: " + k);
    await p.waitForTimeout(400);
  }],
  ["04b-launcher-signin-offline", "/#/home", async (p) => {
    await p.waitForTimeout(800); await p.click("[data-testid=pf-account]"); await p.waitForSelector("[data-testid=account-submit]");
    await p.fill("input[aria-label='Player name']", "Prashant"); await p.waitForTimeout(500);
  }],
  ["05-launcher-launching-progress", "/?demo=launching#/home", async (p) => {
    await p.waitForSelector("[data-testid=launch-progress]"); await p.waitForTimeout(500);
    const t = await p.innerText("[data-testid=launch-progress]"); must(/MB\/s/.test(t) && /%/.test(t) && /Cancel/.test(t) && /Console/.test(t), "launching panel: " + t);
  }],
  ["05b-launcher-command-palette", "/#/home", async (p) => {
    await p.waitForTimeout(900); await p.keyboard.press("Control+k"); await p.waitForSelector("[data-testid=command-palette]");
    must((await p.evaluate(() => getComputedStyle(document.querySelector("[data-testid=command-palette]").parentElement).zIndex)) === "9999", "palette z-index");
    await p.keyboard.type("switch"); await p.waitForTimeout(250); await p.keyboard.press("ArrowDown"); await p.waitForTimeout(250);
    const t = await p.innerText("[data-testid=command-palette]"); must(/Switch Version to 26\.1\.2/.test(t) && /Soft Glass/.test(t) && /Matte Solid/.test(t), "palette: " + t.slice(0, 200));
  }],
  ["05c-launcher-console-drawer", "/?demo=error#/home", async (p) => {
    await p.waitForSelector("[data-testid=launch-error]"); await p.click("[data-testid=pf-console]").catch(async () => { await p.evaluate(() => dispatchEvent(new Event("luminos:console"))); });
    await p.waitForSelector("[data-testid=console-drawer]"); await p.waitForTimeout(500);
    const t = await p.innerText("[data-testid=console-drawer]"); for (const k of ["Copy Log", "Errors Only", "Verify & Repair Instance", "Open Folder"]) must(t.includes(k), "console drawer missing " + k);
  }],
  ["06-launcher-mods", "/#/mods", async (p) => { await p.waitForTimeout(1300); }],
  ["07-launcher-engine", "/#/instances", async (p) => { await p.waitForTimeout(1300); }],
  ["08-launcher-wardrobe-capes", "/#/cosmetics", async (p) => { await p.waitForTimeout(3500); }],
  ["12-launcher-running-state", "/?demo=running#/home", async (p) => { await p.waitForSelector("[data-testid=stop-game]"); const t = await p.innerText("[data-testid=session-timer]"); must(/^\d\d:\d\d$/.test(t.trim()), "timer format " + t); }],
  ["13-launcher-launch-error", "/?demo=error#/home", async (p) => { await p.waitForSelector("[data-testid=repair-retry]"); const t = await p.innerText("[data-testid=launch-error]"); must(/Copy Error Log/.test(t) && /Repair/.test(t), "error bar"); }],
];
const b = await chromium.launch({ args: ["--disable-gpu", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const errors = [];
for (const [name, route, setup, seeded = true] of SHOTS) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage(); if (seeded) await seed(p);
  p.on("pageerror", (e) => errors.push(name + ": " + e));
  try { await p.goto(base + route); await p.waitForTimeout(900); await setup(p); }
  catch (e) { errors.push(name + ": " + e.message); }
  const f = `${out}/${name}.png`; await p.screenshot({ path: f });
  console.log(crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex").slice(0, 16), f);
  await ctx.close();
}
// 09/10: unchanged client UI, so the v5.8.0 renders of the real classes are copied
for (const to of ["09-ingame-startup-menu", "10-ingame-mod-menu"]) {
  const src = `../docs/screenshots/v5.8/${to}.png`; must(fs.existsSync(src), "missing in-game render " + src);
  fs.copyFileSync(src, `${out}/${to}.png`); console.log(crypto.createHash("sha256").update(fs.readFileSync(`${out}/${to}.png`)).digest("hex").slice(0, 16), `${out}/${to}.png`);
}
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); const p = await ctx.newPage();
  await p.goto(process.env.SITE || "http://localhost:4174"); await p.waitForTimeout(1200);
  const h = await p.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += 700) { await p.evaluate((v) => window.scrollTo(0, v), y); await p.waitForTimeout(120); }
  const t = await p.innerText("#v59"); must(/5\.9\.0/.test(t) && /Crash Doctor/.test(t) && /Quick-Play/.test(t), "site v5.9 section");
  await p.locator("#v59").scrollIntoViewIfNeeded(); await p.waitForTimeout(900);
  const f = `${out}/11-website-showcase.png`; await p.locator("#v59").screenshot({ path: f });
  console.log(crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex").slice(0, 16), f); await ctx.close();
}
await b.close();
if (errors.length) { console.log("ASSERTION/PAGE ERRORS\n" + errors.join("\n")); process.exit(1); }
