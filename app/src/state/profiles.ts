import { useSyncExternalStore } from "react";
import { safeInvoke } from "../lib/tauri-bridge";
import { MODULES } from "../data/modules";
import { applyModules, setLaunchChoice } from "./client";

/**
 * Profiles: one named setup (Minecraft version, RAM, JVM flags, client modules, extra mods).
 *
 * The Rust side owns `profiles.json` and every rule (`luminos_core::profiles`); this file mirrors it for the window
 * and keeps a believable in-memory copy when the app runs in a plain browser, so the screenshots and the dev preview
 * show a real profile pill rather than an empty one. Nothing here writes a file: every mutation goes through a
 * command, and a failure is reported instead of swallowed.
 */
export type FlagPresetId = "balanced" | "competitive" | "heavy" | "custom";
export type FlagPresetInfo = { id: FlagPresetId; label: string };
export type ModrinthOption = { slug: string; name: string; why: string };
/** Module ids the client really owns (`app/src/data/modules.ts`). A chip for an unknown id would switch nothing on. */
const KNOWN_MODULES = new Set(MODULES.map((m) => m.id));
export const knownModules = (ids: string[]) => ids.filter((id) => KNOWN_MODULES.has(id));
export const moduleName = (id: string) => MODULES.find((m) => m.id === id)?.name ?? id;

export type Profile = {
  id: string;
  name: string;
  description: string;
  mc: string;
  loader: string;
  loaderVersion: string | null;
  memoryMb: number;
  memoryLabel: string;
  preset: FlagPresetId;
  presetLabel: string;
  jvmArgs: string;
  modules: string[];
  mods: string[];
  basedOn: string | null;
  instanceId: string | null;
  color: number;
  created: number;
  lastPlayed: number | null;
  favorite: boolean;
  java: number;
  launchable: boolean;
  supportedMods: ModrinthOption[];
  flagPresets: FlagPresetInfo[];
};

export type ProfileStore = {
  profiles: Profile[];
  active: string | null;
  current: Profile | null;
  ramMinMb: number;
  ramMaxMb: number;
  ramStepMb: number;
  file: string;
};

const RAM_MIN = 2048, RAM_MAX = 16384, RAM_STEP = 512;
export const gb = (mb: number) => (mb % 1024 === 0 ? `${mb / 1024} GB` : `${(mb / 1024).toFixed(1)} GB`);
/** Clamp to the 2–16 GB slider in 512 MB steps; mirror of `profiles::clamp_ram`. */
export const clampRam = (mb: number) => Math.min(RAM_MAX, Math.max(RAM_MIN, RAM_MIN + Math.round((Math.min(RAM_MAX, Math.max(RAM_MIN, mb)) - RAM_MIN) / RAM_STEP) * RAM_STEP));
export const FLAG_PRESETS: FlagPresetInfo[] = [
  { id: "balanced", label: "Balanced (Luminos default)" },
  { id: "competitive", label: "Competitive (lowest pauses)" },
  { id: "heavy", label: "Modded (large young generation)" },
  { id: "custom", label: "Custom flags" },
];
const OPTIONS: ModrinthOption[] = [
  { slug: "resourcify", name: "Resourcify", why: "Browse resource packs and shaders inside the game." },
  { slug: "iris", name: "Iris Shaders", why: "Shader packs on top of Sodium." },
  { slug: "zoomify", name: "Zoomify", why: "Smooth, configurable zoom." },
  { slug: "controlify", name: "Controlify", why: "Full controller support." },
  { slug: "status-effect-bars", name: "Status Effect Bars", why: "Compact potion bars." },
  { slug: "ferrite-core", name: "FerriteCore", why: "Lower memory use for big mod lists." },
  { slug: "moreculling", name: "More Culling", why: "Skips block faces you cannot see." },
];

const javaFor = (mc: string) => { const [a, b = 0, c = 0] = mc.split(/[.-]/).map((n) => parseInt(n, 10) || 0); return a >= 26 ? 25 : a === 1 && (b > 20 || (b === 20 && c >= 5)) ? 21 : a === 1 && b >= 17 ? 17 : 8; };
const launchable = (mc: string) => !/^1\.(?:[0-7])\./.test(mc);

function mk(p: Partial<Profile> & { id: string; name: string; mc: string }): Profile {
  const memoryMb = clampRam(p.memoryMb ?? 4096);
  return {
    description: "", loader: "fabric", loaderVersion: null, preset: "balanced", jvmArgs: "", modules: [], mods: [],
    basedOn: null, instanceId: null, color: 0, created: 0, lastPlayed: null, favorite: false, ...p,
    memoryMb, memoryLabel: gb(memoryMb), presetLabel: FLAG_PRESETS.find((f) => f.id === (p.preset ?? "balanced"))!.label,
    java: javaFor(p.mc), launchable: launchable(p.mc), supportedMods: OPTIONS, flagPresets: FLAG_PRESETS,
  };
}

/**
 * The browser-only copy. It mirrors the four built-in profiles the engine seeds, so Home, Profiles and the command
 * palette look and behave the same way they do in the desktop app.
 */
const SEED: Profile[] = [
  mk({ id: "latest-2026", name: "2026 Latest", description: "The newest Minecraft release with the full Luminos performance stack.", mc: "26.1.2", memoryMb: 4096, modules: ["fps", "ping", "coordinates", "minimap", "armor", "potions", "togglesprint", "zoom"], color: 0 }),
  mk({ id: "competitive-pvp", name: "Competitive PvP", description: "1.21.11 with combat HUD on, visual noise off and the shortest GC pauses.", mc: "1.21.11", memoryMb: 3072, preset: "competitive", modules: ["keystrokes", "cps", "fps", "ping", "armor", "potions", "combo", "reach", "togglesprint", "zoom", "lowfire", "crosshair", "blockoverlay", "hurtcam", "clearfog"], mods: ["zoomify"], color: 1 }),
  mk({ id: "modded-performance", name: "Modded Performance", description: "1.20.4 with a large heap and a big young generation for heavy mod packs.", mc: "1.20.4", memoryMb: 8192, preset: "heavy", modules: ["fps", "coordinates", "minimap", "waypoints", "armor", "potions", "chatting", "freelook", "togglesprint"], mods: ["ferrite-core", "moreculling"], color: 2 }),
  mk({ id: "classic-pvp", name: "Classic PvP", description: "1.8.9 fought on Java 8. Luminos cannot start it yet: Fabric Loader needs 1.14 or newer.", mc: "1.8.9", memoryMb: 2048, preset: "competitive", modules: ["keystrokes", "cps", "fps", "armor", "togglesprint", "crosshair"], color: 3 }),
];

let store: ProfileStore = { profiles: SEED, active: "latest-2026", current: SEED[0], ramMinMb: RAM_MIN, ramMaxMb: RAM_MAX, ramStepMb: RAM_STEP, file: "profiles.json" };
const subs = new Set<() => void>();
function set(s: ProfileStore) { store = s; subs.forEach((f) => f()); }

export const getProfiles = () => store;
export const useProfiles = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => store);

/** Mirror a command's `{ store }` payload, keeping the browser copy when the window has no Tauri runtime. */
const apply = (r: any): boolean => {
  const s = r?.store ?? r;
  if (s && Array.isArray(s.profiles)) { set({ ...store, ...s }); return true; }
  return false;
};

/** Load the store from Rust (called once at start-up and by the Profiles screen). */
export async function loadProfiles(version?: string) {
  const r = await safeInvoke<ProfileStore | null>("profiles_list", { version: version ?? null }, null, 12000);
  if (r) set({ ...store, ...r });
}

/**
 * Switch the client's modules to exactly what a profile lists, then make it the active profile.
 *
 * Rust and the client keep different state (the engine stores the profile; the client owns `on[]`), so this is the one
 * place that copies across. Versions and RAM are applied by the launcher itself at launch time.
 */
export async function useProfile(id: string) {
  const p = store.profiles.find((x) => x.id === id);
  if (!p) return;
  applyModules(knownModules(p.modules));
  setLaunchChoice({ gameVersion: p.mc });
  await activateProfile(id);
}

/** Make a profile active and put its version on the launch bar, so "active profile" and "next launch" always agree. */
export async function activateProfile(id: string) {
  const p = store.profiles.find((x) => x.id === id);
  if (!p) return;
  set({ ...store, active: id, current: p });
  setLaunchChoice({ gameVersion: p.mc });
  const r = await safeInvoke<any>("profile_set_active", { id, version: p.mc }, null, 12000);
  apply(r);
}

/** Create with no `id`, or edit with one. Returns the saved id, or null when the command failed. */
export async function saveProfile(patch: Partial<Profile> & { name: string; mc: string }, id?: string): Promise<string | null> {
  const body = { ...patch, id: id ?? "" };
  const r = await safeInvoke<any>("profile_save", { patch: body, version: patch.mc }, null, 15000);
  if (r) { apply(r); return r.saved ?? id ?? null; }
  return null;
}

export async function cloneProfile(id: string) {
  const r = await safeInvoke<any>("profile_clone", { id, version: store.profiles.find((p) => p.id === id)?.mc }, null, 15000);
  if (r) apply(r);
  return r?.id as string | undefined;
}

export async function deleteProfile(id: string) {
  const r = await safeInvoke<any>("profile_delete", { id }, null, 15000);
  if (r) apply(r);
}

/** Write the profile as JSON into Documents/Luminos/profiles/ and return the path, or the JSON when a browser. */
export async function exportProfile(id: string): Promise<{ path?: string; json: string } | null> {
  const p = store.profiles.find((x) => x.id === id);
  if (!p) return null;
  const r = await safeInvoke<any>("profile_export", { id, version: p.mc }, null, 15000);
  if (r) return { path: r.path, json: r.json };
  const json = JSON.stringify({ name: p.name, description: p.description, mc_version: p.mc, memory_mb: p.memoryMb, preset: p.preset, jvm_args: p.jvmArgs, modules: p.modules, mods: p.mods }, null, 2);
  return { json };
}

/** Add a profile from JSON text (a pasted export or a file the player picked). */
export async function importProfile(text: string): Promise<boolean> {
  const r = await safeInvoke<any>("profile_import", { text, version: store.current?.mc ?? null }, null, 15000);
  if (r) { apply(r); return true; }
  return false;
}

/**
 * Open a profile's instance folder and return the line to show the player: the path that opened, or why it could not.
 * The caller owns the toast, so this stays free of UI state.
 */
export async function openProfileFolder(id: string): Promise<string> {
  const r = await safeInvoke<string | null>("profile_open_folder", { id }, null, 12000);
  return r ?? "Opening folders works in the desktop app.";
}
