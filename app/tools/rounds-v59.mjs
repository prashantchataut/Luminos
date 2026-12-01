// v5.9.0 renders: the eleven published views, at 1280x800 @2x, one directory per critique round.
//
//   node app/tools/rounds-v59.mjs <round> [outDir]
//
// Needs `npx vite --port 4173` in app/ and `npx vite --port 4174` in site/ (or SITE=<url>).
// Every view asserts DOM facts before it screenshots, so a pretty PNG cannot pass while the UI is wrong, and each
// file's SHA-256 is printed: three rounds must produce three different sets, which is the proof the UI actually
// changed between them.
//
// Views 09 and 10 are the in-game client screens. They are copied from the headless client renders when
// `INGAME=<dir>` names a directory that holds them (Gradle `renderPreview`), and otherwise from the preserved
// v5.8 renders in docs/screenshots/v5.8 — the in-game UI is deliberately unchanged in this release, and the log line
// says which of the two it used. Nothing is invented: a missing file is an error, never a blank image.
import { chromium } from "playwright";
import fs from "node:fs";
import crypto from "node:crypto";
import { localChromium, CHROMIUM_ARGS } from "./chromium.mjs";

const round = process.argv[2] || "1";
// Default output is resolved from THIS file, not from the shell's cwd: running the script from the repo root must not
// write into a stray /artifacts directory one level up.
const root = new URL("../../", import.meta.url).pathname.replace(/\/$/, "");
const out = process.argv[3] || `${root}/artifacts/renders/round${round}`;
const base = process.env.BASE || "http://localhost:4173";
const site = process.env.SITE || "http://localhost:4174";
fs.mkdirSync(out, { recursive: true });

const seed = (p) => p.addInitScript(() => { try { localStorage.setItem("luminos.appearance.v5", JSON.stringify({ seenOnboarding: true })); } catch {} });
const must = (c, m) => { if (!c) throw new Error(m); };
const zOf = (p, sel) => p.evaluate((s) => getComputedStyle(document.querySelector(s)).zIndex, sel);
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

const SHOTS = [
  ["01-onboarding-wizard", "/?wizstep=0#/home", async (p) => { await p.waitForTimeout(1200); }, false],
  ["02-launcher-home", "/#/home", async (p) => {
    await p.waitForSelector("[data-testid=preflight-strip]"); await p.waitForTimeout(900);
    const t = await p.innerText("[data-testid=launch-capsule]"); must(/Launch Luminos/.test(t) && /Minecraft/.test(t), "launch label: " + t);
    const box = await p.locator("[data-testid=home-launch]").boundingBox(); must(box.width >= 180 && box.height >= 48, "launch button too small " + JSON.stringify(box));
    const s = await p.innerText("[data-testid=preflight-strip]"); must(/Offline|Microsoft|Ely\.by/.test(s) && /Java \d+/.test(s) && /RAM/.test(s) && /Console/.test(s), "preflight strip: " + s);
    // v5.9: the active profile and the live server strip are part of the first screen.
    const prof = await p.innerText("[data-testid=home-profile]"); must(/GB/.test(prof) && /Latest|PvP|Modded|Classic/.test(prof), "profile pill: " + prof);
    // v5.9: a browser has no TCP ping, so the strip must say it was not checked rather than show a stale count.
    const srv = await p.innerText("[data-testid=server-rows]"); must(/Hypixel/.test(srv) && /not checked|Live servers|ms/i.test(srv), "server strip: " + srv);
  }],
  ["03-launcher-version-switcher-open", "/#/home", async (p) => {
    await p.waitForTimeout(1200); await p.click("[data-testid=home-version]"); await p.waitForSelector("[data-testid=version-popover]"); await p.waitForTimeout(500);
    const t = await p.innerText("[data-testid=version-popover]");
    for (const v of ["26.1.2", "26.1", "1.21.11", "1.21.8", "1.21.5", "1.21.4", "1.21.1", "1.20.6", "1.20.4", "1.20.1", "1.19.4", "1.18.2", "1.16.5", "1.8.9", "Java 25", "Java 21", "Java 17", "Java 8", "Latest 2026 & 1.21.x Releases", "Popular Competitive & Modded"]) must(t.toLowerCase().includes(v.toLowerCase()), "popover missing: " + v);
    // v5.9: the same popover switches the setup profile.
    for (const k of ["2026 Latest", "Competitive PvP", "Modded Performance", "Classic PvP", "Setup profile"]) must(t.includes(k), "popover missing profile: " + k);
    must((await zOf(p, "[data-testid=version-popover]")) === "9999", "popover z-index");
    // Two panes, side by side: the version list and the setup column, neither cut.
    const panes = await p.evaluate(() => {
      const pop = document.querySelector("[data-testid=version-popover]").getBoundingClientRect();
      const list = document.querySelector("[data-testid=version-scroll]").getBoundingClientRect();
      const prof = document.querySelector("[data-testid=profile-footer]").getBoundingClientRect();
      return { pop: [pop.left, pop.top, pop.right, pop.bottom], list: [list.left, list.right], prof: [prof.left, prof.top, prof.right, prof.bottom], h: innerHeight };
    });
    must(panes.prof[0] >= panes.list[1] - 1, "setup column starts where the version list ends");
    must(panes.pop[1] >= 40, "popover clears the window header, top=" + panes.pop[1]);
    must(panes.pop[3] <= panes.h - 4, "popover stays on screen, bottom=" + panes.pop[3]);
    // The whole setup column is visible: four profiles and four presets all land inside the popover.
    const inside = await p.evaluate(() => {
      const pop = document.querySelector("[data-testid=version-popover]").getBoundingClientRect();
      return [...document.querySelectorAll("[data-testid^=pick-profile-]")].map((b) => b.getBoundingClientRect())
        .every((r) => r.top >= pop.top - 1 && r.bottom <= pop.bottom + 1);
    });
    must(inside, "every profile row is inside the popover");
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
  ["05-launcher-launching-progress", "/?demo=launching#/home", async (p) => {
    await p.waitForSelector("[data-testid=launch-progress]"); await p.waitForTimeout(500);
    const t = await p.innerText("[data-testid=launch-progress]"); must(/MB\/s/.test(t) && /%/.test(t) && /Cancel/.test(t) && /Console/.test(t), "launching panel: " + t);
  }],
  ["06-launcher-profiles", "/#/profiles", async (p) => {
    await p.waitForSelector("[data-testid=page-profiles]"); await p.waitForTimeout(900);
    const t = await p.innerText("[data-testid=page-profiles]");
    for (const k of ["2026 Latest", "Competitive PvP", "Modded Performance", "Classic PvP", "Selected for launch", "GB", "heap", "Java"]) must(t.includes(k), "profiles page missing: " + k);
    // Classic PvP is honest about not being launchable instead of pretending.
    must(/Not launchable|Fabric Loader needs 1\.14/.test(t), "profiles page does not explain 1.8.9");
  }],
  ["07-launcher-servers", "/#/servers", async (p) => {
    await p.waitForSelector("[data-testid=page-servers]"); await p.waitForTimeout(1000);
    const t = await p.innerText("[data-testid=page-servers]");
    for (const k of ["Hypixel", "MCC Island", "Hoplite", "Wynncraft", "CubeCraft", "--quickPlayMultiplayer", "--server", "Players", "Ping", "live ping runs in the desktop app"]) must(t.includes(k), "servers page missing: " + k);
    // No invented population: without the engine the page must not print a player count at all.
    must(!/\d+\.\d+k|18,?563|821 \/|1175 \//.test(t), "servers page shows a cached player count");
  }],
  ["08-launcher-crash-doctor", "/?demo=crash#/home", async (p) => {
    await p.waitForSelector("[data-testid=crash-doctor]"); await p.waitForTimeout(1200);
    const t = await p.innerText("[data-testid=crash-doctor]");
    must(/does not fit|Mixin|mod/i.test(t), "crash doctor does not name the failure: " + t);
    must(/Isolate and retry|Switch Java|Raise RAM/.test(t), "crash doctor offers no repair: " + t);
    must((await p.locator("[data-testid=home-doctor]").count()) === 1, "doctor card is not under the launch bar");
  }],
  ["09-launcher-wardrobe-capes", "/#/cosmetics", async (p) => {
    await p.waitForSelector("[aria-label='3D capes']"); await p.waitForTimeout(3500);
    const t = await p.innerText("[aria-label='3D capes']");
    for (const k of ["3D Capes", "Luminos Signature", "Select a cape to wear it right away"]) must(t.includes(k), "capes page missing: " + k);
    // One primary action per view: equipping a cape is it, and a second filled primary would compete with it.
    const primaries = await p.locator("[aria-label='3D capes'] button.btn-primary").count();
    must(primaries <= 1, "capes page has " + primaries + " primary buttons");
    const unequip = p.locator("[aria-label='3D capes'] button", { hasText: /^Unequip/ });
    must((await unequip.count()) <= 1, "more than one unequip control");
  }],
];

// The in-game views are copied, not rendered here: 09 startup screen and 10 mod menu belong to the client.
const INGAME = [
  ["09-ingame-startup-menu", ["mc-r" + round + "-01-mc-startup-screen.png", "09-ingame-startup-menu.png"], "docs/screenshots/v5.8/09-ingame-startup-menu.png"],
  ["10-ingame-mod-menu", ["mc-r" + round + "-02-mc-mod-menu-all.png", "10-ingame-mod-menu.png"], "docs/screenshots/v5.8/10-ingame-mod-menu.png"],
];

const local = await localChromium();
const b = await chromium.launch({ executablePath: local?.executablePath, args: CHROMIUM_ARGS, env: { ...process.env, ...(local?.env || {}) } });
const errors = [];
for (const [name, route, setup, seeded = true] of SHOTS) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage(); if (seeded) await seed(p);
  p.on("pageerror", (e) => errors.push(name + ": " + e));
  try { await p.goto(base + route); await p.waitForTimeout(900); await setup(p); }
  catch (e) { errors.push(name + ": " + e.message); }
  const f = `${out}/${name}.png`; await p.screenshot({ path: f });
  console.log(sha(f).slice(0, 16), f);
  await ctx.close();
}

const ig = process.env.INGAME || "";
for (const [to, candidates, fallback] of INGAME) {
  const src = ig ? candidates.map((c) => `${ig}/${c}`).find((f) => fs.existsSync(f)) : undefined;
  const from = src || fallback;
  if (!fs.existsSync(from)) { errors.push(`${to}: no source image at ${from}`); continue; }
  fs.copyFileSync(from, `${out}/${to}.png`);
  console.log(sha(`${out}/${to}.png`).slice(0, 16), `${out}/${to}.png`, src ? "(client render)" : "(unchanged from v5.8: in-game UI preserved)");
}

{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); const p = await ctx.newPage();
  try {
    await p.goto(site); await p.waitForTimeout(1200);
    const h = await p.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += 700) { await p.evaluate((v) => window.scrollTo(0, v), y); await p.waitForTimeout(110); }
    const t = await p.innerText("#v59"); must(/5\.9\.0/.test(t) && /Profiles/.test(t), "site v5.9 section: " + t.slice(0, 120));
    await p.locator("#v59").scrollIntoViewIfNeeded(); await p.waitForTimeout(900);
    const f = `${out}/11-website-showcase.png`; await p.locator("#v59").screenshot({ path: f });
    console.log(sha(f).slice(0, 16), f);
  } catch (e) { errors.push("11-website-showcase: " + e.message); }
  await ctx.close();
}
await b.close();
if (errors.length) { console.log("ASSERTION/PAGE ERRORS\n" + errors.join("\n")); process.exit(1); }
console.log(`ok   round ${round}: ${SHOTS.length + INGAME.length + 1} views in ${out}`);
