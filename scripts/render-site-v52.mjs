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
// 15: hero + editorial UI showcase
const uiTop = await top("#interface");
hashes["15-site-hero-and-editorial-showcase"] = save("15-site-hero-and-editorial-showcase", await clip(0, Math.round(uiTop + 980)));
// 16: benchmarks + downloads (stitched)
const pTop = await top("#performance"), pBot = await bottom("#performance");
const perf = await clip(Math.round(pTop), Math.round(Math.min(pBot, pTop + 900)));
const dl = await clip(Math.round(await top("#download")), Math.round(await bottom("#download")));
const mp = await sharp(perf).metadata(), md = await sharp(dl).metadata();
const st = await sharp({ create: { width: mp.width, height: mp.height + md.height, channels: 3, background: "#0C0D10" } }).composite([{ input: perf, top: 0, left: 0 }, { input: dl, top: mp.height, left: 0 }]).png().toBuffer();
hashes["16-site-benchmarks-and-downloads"] = save("16-site-benchmarks-and-downloads", st);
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
