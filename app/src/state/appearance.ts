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
export const ACCENTS = ["#5B7CFF", "#38BDF8", "#34D399", "#F43F5E", "#A855F7", "#FBBF24"];
export const BUNDLES: Record<BundleId, { name: string; engine: string; pitch: string }> = {
  max: { name: "Max FPS Engine", engine: "Max FPS Engine", pitch: "Max FPS 27-Mod Bundle" },
  pvp: { name: "Competitive PvP Pack", engine: "Competitive PvP", pitch: "Competitive PvP Pack" },
  skyblock: { name: "SkyBlock & SMP Pro", engine: "SkyBlock Pro", pitch: "SkyBlock & SMP Pro" },
  vanilla: { name: "Vanilla+ Clean", engine: "Vanilla+", pitch: "Vanilla+ Clean" },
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
