// v5.1 human-craft: 8 onboarding steps + 6 launcher screens, 1280x800 @2x.   node tools/rounds-v51.mjs <round> [outDir]
// Needs the app on :4173 (npm run build && npx vite preview --port 4173).
// Every call re-renders from scratch. DOM facts are asserted so a PNG cannot pass while the UI is wrong.
import { chromium } from "playwright";
import fs from "node:fs";
import crypto from "node:crypto";

const round = process.argv[2] || "1";
const out = process.argv[3] || `../docs/design/rounds/v5.1-r${round}`;
const app = process.env.BASE || "http://localhost:4173";
fs.mkdirSync(out, { recursive: true });
const BANNED = /oneclient|oneconfig|polyfrost|lunar|feather|hypixel|supercharge|seamless|unleash|cutting-edge/i;
const JARGON = /java-runtime|jre-legacy|KnotClient|-Xmx|SHA-1|intermediary|Fabric 0\.|0\.16\.10-loader|55% Clamp/i;
const EMOJI = /\p{Extended_Pictographic}|[\u2190-\u21FF\u25A0-\u25FF\u2600-\u27BF]/u;
const pointer = async (p, x, y) => { await p.mouse.move(x - 60, y - 40); await p.mouse.move(x, y, { steps: 8 }); await p.waitForTimeout(700); };
const ONB = [
  ["01-onboarding-welcome", 1, async (p) => pointer(p, 900, 300)],
  ["02-onboarding-language-density", 2, async (p) => { await p.click("[role=option]:has-text('Deutsch')"); await p.click("[data-testid=density-compact]"); await p.waitForTimeout(700); }],
  ["03-onboarding-account", 3, async () => {}, { signedIn: true }],
  ["04-onboarding-appearance", 4, async (p) => { await p.click("[data-testid=accent-38BDF8]"); await pointer(p, 980, 330); }],
  ["05-onboarding-bundles", 5, async (p) => { await p.click("[data-testid=bundle-pvp]"); await p.waitForTimeout(700); }],
  ["06-onboarding-java-memory", 6, async () => {}],
  ["07-onboarding-import", 7, async () => {}],
  ["08-onboarding-summary", 8, async (p) => { await p.click("[data-testid=accent-5B7CFF]").catch(() => {}); }],
];
const LAUNCH = [
  ["09-launcher-home", "/#/home", async (p) => p.waitForTimeout(500)],
  ["10-launcher-mods", "/#/mods", async () => {}],
  ["11-launcher-mods-subsettings", "/?mod=keystrokes#/mods", async (p) => { await p.waitForSelector("[data-testid=slide-over]"); await p.waitForTimeout(500); }],
  ["12-launcher-instances", "/#/instances", async () => {}],
  ["13-launcher-hud-studio", "/?hudsnap=1#/hud", async (p) => { await p.waitForSelector("[data-testid=snap-x]"); await p.waitForTimeout(300); }],
  ["14-launcher-capes-3d", "/#/cosmetics", async (p) => p.waitForTimeout(3400)],
];
const GL = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"];
const plain = await chromium.launch({ args: ["--disable-gpu"] }), gl = await chromium.launch({ args: GL });
const errors = [], facts = { round, screens: {} }, hashes = {};
async function shoot(name, route, setup, opts = {}) {
  const b = opts.gl ? gl : plain;
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(({ onboarding, signedIn }) => {
    try {
      if (!onboarding) localStorage.setItem("luminos.appearance.v5", JSON.stringify({ seenOnboarding: true }));
      if (signedIn) {
        localStorage.setItem("luminos.accounts.v1", JSON.stringify({ list: [{ id: "ms-Mira", kind: "MICROSOFT", name: "Mira" }], active: "ms-Mira" }));
        localStorage.setItem("luminos.appearance.v5", JSON.stringify({ auth: { kind: "microsoft", name: "Mira" } }));
      }
    } catch {}
  }, { onboarding: !!opts.onboarding, signedIn: !!opts.signedIn });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${name}: ${e}`));
  p.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  await p.goto(app + route); await p.waitForTimeout(1300);
  await setup(p);
  const f = await p.evaluate(({ b, e, j }) => { const JARGON_RE = new RegExp(j, "i"); const t = document.body.innerText; return { banned: new RegExp(b, "i").exec(t)?.[0] ?? null, jargon: JARGON_RE.exec(t)?.[0] ?? null, emoji: new RegExp(e, "u").exec(t)?.[0] ?? null, overflowX: document.documentElement.scrollWidth > innerWidth + 1, step: document.querySelector("[data-testid=wizard]")?.getAttribute("data-step") ?? null, stepLabel: document.querySelector("[data-testid=step-label]")?.textContent ?? null, dotField: document.querySelector("[data-testid=dot-field]")?.getAttribute("data-parallax") ?? null, svgIcons: document.querySelectorAll("svg[data-icon]").length }; }, { b: BANNED.source, e: EMOJI.source, j: JARGON.source });
  facts.screens[name] = f;
  const file = `${out}/${name}.png`;
  await p.screenshot({ path: file, timeout: 120000 });
  hashes[name] = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  await ctx.close();
}
for (const [name, step, setup, o] of ONB) await shoot(name, `/?onboardingStep=${step}#/home`, setup, { onboarding: true, ...o });
for (const [name, route, setup] of LAUNCH) await shoot(name, route, setup, { gl: name.includes("capes") });
await plain.close(); await gl.close();
facts.errors = [...new Set(errors)]; facts.hashes = hashes;
const bad = Object.entries(facts.screens).filter(([, f]) => f.banned || f.emoji || f.jargon || f.overflowX);
fs.writeFileSync(`${out}/facts.json`, JSON.stringify(facts, null, 2));
console.log(Object.entries(facts.screens).map(([n, f]) => `${n}: step=${f.step} icons=${f.svgIcons} banned=${f.banned} jargon=${f.jargon} emoji=${f.emoji} overflowX=${f.overflowX}`).join("\n"));
console.log("errors:", facts.errors.length ? facts.errors : "none", "| failing screens:", bad.map(([n]) => n));
process.exit(bad.length || facts.errors.length ? 1 : 0);
