import { useSyncExternalStore } from "react";

/** Launcher-only preferences (look, motion, language, onboarding choices). Applied to <html> the moment they change. */
export type StyleId = "polyglass" | "classic";
export type Density = "comfortable" | "compact";
export type Auth = { kind: "microsoft" | "elyby" | "offline" | "token"; name: string } | null;
export type BundleId = "max" | "pvp" | "skyblock" | "vanilla";
export type Appearance = {
  style: StyleId; accent: string; density: Density; animations: boolean; parallax: boolean; lang: string;
  seenOnboarding: boolean; auth: Auth; bundle: BundleId; ramMb: number; java: boolean;
};
export const ACCENTS = ["#5B7CFF", "#38BDF8", "#34D399", "#F43F5E", "#FBBF24", "#E8ECFF"];
export const BUNDLES: Record<BundleId, { name: string; engine: string; pitch: string; count: number }> = {
  max: { name: "Performance Pack", engine: "Max FPS Engine", pitch: "Performance (27 Mods)", count: 27 },
  pvp: { name: "Competitive PvP", engine: "Competitive PvP", pitch: "Competitive PvP (34 Mods)", count: 34 },
  skyblock: { name: "SkyBlock & SMP", engine: "SkyBlock Pro", pitch: "SkyBlock & SMP (38 Mods)", count: 38 },
  vanilla: { name: "Vanilla+ Minimal", engine: "Vanilla+", pitch: "Vanilla+ Minimal (18 Mods)", count: 18 },
};
const KEY = "luminos.appearance.v5";
const fresh = (): Appearance => ({ style: "polyglass", accent: "#5B7CFF", density: "comfortable", animations: true, parallax: true, lang: "English (US)", seenOnboarding: false, auth: null, bundle: "max", ramMb: 4096, java: true });
let state = fresh();
try { const j = JSON.parse(localStorage.getItem(KEY) || "null"); if (j) state = { ...state, ...j }; } catch { /* first run */ }

function hexToRgb(h: string) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function lighten(h: string, k = 0.22) { const [r, g, b] = hexToRgb(h); const f = (v: number) => Math.round(v + (255 - v) * k).toString(16).padStart(2, "0"); return `#${f(r)}${f(g)}${f(b)}`; }
export function applyAppearance(a: Appearance = state) {
  const el = document.documentElement; const [r, g, b] = hexToRgb(a.accent);
  el.dataset.style = a.style; el.dataset.density = a.density;
  el.style.setProperty("--accent", a.accent); el.style.setProperty("--accent-hover", lighten(a.accent));
  el.style.setProperty("--accent-fg", (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.62 ? "#0E1013" : "#ffffff");
  el.style.setProperty("--accent-soft", `rgba(${r},${g},${b},0.28)`); el.style.setProperty("--accent-fill", `rgba(${r},${g},${b},0.12)`);
  el.classList.toggle("no-anim", !a.animations);
}
applyAppearance();
const subs = new Set<() => void>();
export function setAppearance(p: Partial<Appearance>) {
  state = { ...state, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ }
  applyAppearance(); subs.forEach((f) => f());
}
export const useAppearance = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
export const getAppearance = () => state;
