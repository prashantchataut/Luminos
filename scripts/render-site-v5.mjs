// Website renders 20-22 at 1440 wide @2x.  node scripts/render-site-v5.mjs <round> [outDir]   (site preview on :4174)
import { createRequire } from "node:module";
import fs from "node:fs";
import crypto from "node:crypto";
const require = createRequire(import.meta.dirname + "/../app/package.json");
const { chromium } = require("playwright"); const sharp = require("sharp");
const round = process.argv[2] || "1", out = process.argv[3] || `docs/renders/v5-rounds/r${round}`;
const base = process.env.BASE || "http://localhost:4174";
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ["--disable-gpu"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const p = await ctx.newPage(); const errors = [];
p.on("pageerror", (e) => errors.push(String(e))); p.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
await p.goto(base); await p.waitForTimeout(1500);
// force every lazy image to load and reveal-on-scroll sections to settle
const h = await p.evaluate(() => document.documentElement.scrollHeight);
for (let y = 0; y < h; y += 700) { await p.evaluate((v) => window.scrollTo(0, v), y); await p.waitForTimeout(160); }
await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(500);
await p.addStyleTag({ content: "header{position:absolute !important}" });
const top = (sel) => p.evaluate((s) => document.querySelector(s).getBoundingClientRect().top + scrollY, sel);
const bottom = (sel) => p.evaluate((s) => document.querySelector(s).getBoundingClientRect().bottom + scrollY, sel);
const clip = async (y0, y1) => p.screenshot({ clip: { x: 0, y: Math.max(0, y0), width: 1440, height: y1 - y0 }, fullPage: true, timeout: 120000 });
const save = (name, buf) => { fs.writeFileSync(`${out}/${name}.png`, buf); return crypto.createHash("sha256").update(buf).digest("hex"); };
const hashes = {}, facts = {};
// 20: hero + UI showcase
const uiTop = await top("#interface");
hashes["20-site-hero-and-ui-showcase"] = save("20-site-hero-and-ui-showcase", await clip(0, Math.round(uiTop + 980)));
// 21: benchmarks + mod grid (first rows)
const pTop = await top("#performance"), mTop = await top("#mods");
hashes["21-site-910fps-benchmarks-and-mods"] = save("21-site-910fps-benchmarks-and-mods", await clip(Math.round(pTop), Math.round(mTop + 760)));
// 22: onboarding carousel + open source (stitched)
await p.click("[data-testid=ui-tab-onboarding]"); await p.click("[aria-label='Next screen']"); await p.click("[aria-label='Next screen']"); await p.waitForTimeout(800);
const a = await clip(Math.round(await top("#interface")), Math.round(await bottom("#interface")));
const o = await clip(Math.round(await top("#open-source")), Math.round(await bottom("#open-source")));
const ma = await sharp(a).metadata(), mo = await sharp(o).metadata();
const st = await sharp({ create: { width: ma.width, height: ma.height + mo.height, channels: 3, background: "#0b0d12" } }).composite([{ input: a, top: 0, left: 0 }, { input: o, top: ma.height, left: 0 }]).png().toBuffer();
hashes["22-site-onboarding-and-open-source"] = save("22-site-onboarding-and-open-source", st);
// DOM facts
facts.version = await p.evaluate(() => document.body.innerText.match(/v\d+\.\d+\.\d+/)?.[0] ?? null);
facts.bench = await p.evaluate(() => document.querySelectorAll("[data-testid=bench-grid] li").length);
facts.mods = await p.evaluate(() => document.querySelectorAll("[data-testid=mod-grid] li").length);
facts.matrix = await p.evaluate(() => document.querySelectorAll("[data-testid=download-matrix] li").length);
facts.imagesBroken = await p.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src));
facts.emoji = await p.evaluate(() => /\p{Extended_Pictographic}/u.exec(document.body.innerText)?.[0] ?? null);
facts.hero = await p.evaluate(() => !!document.querySelector("main > section, main > div"));
await b.close();
fs.writeFileSync(`${out}/site-facts.json`, JSON.stringify({ facts, hashes, errors }, null, 2));
console.log(JSON.stringify({ facts, errors }, null, 1));
