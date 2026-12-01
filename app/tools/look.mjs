// Quick visual look during development: node tools/look.mjs <route> <out.png> [viewport] [waitMs] [actions]
//   route   "/#/home", "/?demo=running#/home", ...
//   viewport "1440x900" (default) or "390x844" for the narrow check
// Prints page errors so a broken screenshot is never mistaken for a good one.
import { chromium } from "playwright";
import fs from "node:fs";
import { localChromium, CHROMIUM_ARGS } from "./chromium.mjs";

const [route = "/#/home", out = "/tmp/look.png", vp = "1440x900", wait = "1600", actions = ""] = process.argv.slice(2);
const [w, h] = vp.split("x").map(Number);
const base = process.env.BASE || "http://localhost:4173";
const local = await localChromium();
const b = await chromium.launch({ executablePath: local?.executablePath, args: CHROMIUM_ARGS, env: { ...process.env, ...(local?.env || {}) } });
const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push("pageerror: " + e));
p.on("console", (m) => m.type() === "error" && errors.push("console: " + m.text()));
await p.addInitScript(() => { try { localStorage.setItem("luminos.appearance.v5", JSON.stringify({ seenOnboarding: true })); } catch {} });
await p.goto(base + route);
await p.waitForTimeout(Number(wait));
for (const step of actions.split(";").filter(Boolean)) {
  const [kind, ...rest] = step.split(" ");
  const arg = rest.join(" ");
  if (kind === "click") await p.click(arg);
  else if (kind === "press") await p.keyboard.press(arg);
  else if (kind === "type") await p.keyboard.type(arg);
  else if (kind === "wait") await p.waitForTimeout(Number(arg));
  else if (kind === "eval") await p.evaluate(arg);
  else if (kind === "scroll") { const el = arg || "window"; await p.evaluate((s) => (s === "window" ? window.scrollTo(0, document.documentElement.scrollHeight) : document.querySelector(s)?.scrollIntoView()), el); }
  await p.waitForTimeout(220);
}
fs.mkdirSync(out.replace(/\/[^/]+$/, ""), { recursive: true });
await p.screenshot({ path: out });
console.log("wrote", out);
if (errors.length) console.log("ERRORS\n" + [...new Set(errors)].slice(0, 8).join("\n"));
await b.close();
