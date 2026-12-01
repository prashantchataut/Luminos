import { useSyncExternalStore } from "react";
import { invokeStrict, isTauri, safeInvoke } from "../lib/tauri-bridge";
import { MODULES } from "../data/modules";
import { setLaunchChoice, toggleMod } from "./client";
import { UNSUPPORTED } from "./versions";

/** One launch profile: Minecraft version + RAM + JVM flags + enabled client modules + Modrinth mods. Logic lives in `luminos-core/src/profiles.rs`. */
export type Profile = { id: string; name: string; mcVersion: string; memoryMb: number; jvmPreset: string; modules: string[]; mods: string[]; builtin: boolean; created: number };
export const MIN_RAM_MB = 2048, MAX_RAM_MB = 16384;
export const JVM_PRESETS: { id: string; label: string; blurb: string }[] = [
  { id: "balanced", label: "Balanced", blurb: "G1 with sensible pauses. Fine for almost everything." },
  { id: "aikar", label: "Heavy modpack", blurb: "Tuned G1 for big heaps and many mods." },
  { id: "low-latency", label: "Low latency", blurb: "Shorter GC pauses for PvP." },
  { id: "low-memory", label: "Low memory", blurb: "Serial GC. Smallest footprint for old versions." },
];

/** Mirrors `profiles::builtin()` in Rust (used in a plain browser only). `tools/profiles.test.mjs` fails if the two drift. */
const B: [string, string, string, number, string, string[], string[]][] = [
  ["latest-2026", "2026 Latest", "26.1.2", 4096, "balanced", ["fps", "coordinates", "keystrokes", "zoom", "minimap", "waypoints"], ["sodium", "lithium", "ferrite-core"]],
  ["competitive-pvp", "Competitive PvP", "1.21.11", 4096, "low-latency", ["fps", "cps", "keystrokes", "armor", "potions", "reach", "combo", "hitbox"], ["sodium", "lithium"]],
  ["modded-performance", "Modded Performance", "1.20.4", 8192, "aikar", ["fps", "coordinates", "minimap", "waypoints"], ["sodium", "lithium", "ferrite-core", "entityculling", "modernfix"]],
  ["classic-pvp", "Classic PvP", "1.8.9", 2048, "low-memory", ["fps", "cps", "keystrokes", "armor", "anim17", "combo"], []],
];
export const BUILTIN: Profile[] = B.map(([id, name, mcVersion, memoryMb, jvmPreset, modules, mods]) => ({ id, name, mcVersion, memoryMb, jvmPreset, modules, mods, builtin: true, created: 0 }));

const K_USER = "luminos.profiles.user", K_ACTIVE = "luminos.profile";
type S = { profiles: Profile[]; active: string; busy: boolean };
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const userLocal = () => read<Profile[]>(K_USER, []);
let state: S = { profiles: [...BUILTIN, ...userLocal()], active: (() => { try { return localStorage.getItem(K_ACTIVE) || "latest-2026"; } catch { return "latest-2026"; } })(), busy: false };
const subs = new Set<() => void>();
const set = (p: Partial<S>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const useProfiles = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
export const activeProfile = (s: S = state): Profile => s.profiles.find((p) => p.id === s.active) ?? s.profiles[0];

export async function refreshProfiles() {
  if (!isTauri()) { set({ profiles: [...BUILTIN, ...userLocal()] }); return; }
  const r = await safeInvoke<{ profiles: Profile[] } | null>("profiles_list", {}, null);
  if (r?.profiles?.length) set({ profiles: r.profiles });
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "profile";
const clampRam = (mb: number) => Math.floor(Math.min(MAX_RAM_MB, Math.max(MIN_RAM_MB, Math.round(mb))) / 256) * 256;
function localSave(p: Profile): Profile {
  const name = p.name.trim();
  if (!name || name.length > 40) throw new Error("A profile name needs 1 to 40 characters.");
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(p.mcVersion)) throw new Error(`"${p.mcVersion}" is not a Minecraft version.`);
  const user = userLocal(), clean = { ...p, name, memoryMb: clampRam(p.memoryMb), builtin: false };
  if (!clean.id) { const taken = new Set(state.profiles.map((x) => x.id)); let id = slug(name), n = 2; while (taken.has(id)) id = `${slug(name)}-${n++}`; clean.id = id; clean.created = Date.now() / 1000 | 0; user.push(clean); }
  else { const i = user.findIndex((x) => x.id === clean.id); if (i < 0) throw new Error("Built-in profiles are read-only. Clone one to make your own."); user[i] = clean; }
  localStorage.setItem(K_USER, JSON.stringify(user));
  return clean;
}

export async function saveProfile(p: Profile): Promise<Profile> {
  const saved = isTauri() ? await invokeStrict<Profile>("profile_save", { profile: p }) : localSave(p);
  await refreshProfiles();
  return saved;
}
export async function cloneProfile(id: string): Promise<Profile> {
  const src = state.profiles.find((p) => p.id === id);
  if (!src) throw new Error("That profile no longer exists.");
  const made = isTauri() ? await invokeStrict<Profile>("profile_clone", { id }) : (() => { let name = `${src.name} copy`, n = 2; while (state.profiles.some((p) => p.name === name)) name = `${src.name} copy ${n++}`; return localSave({ ...src, id: "", name, builtin: false }); })();
  await refreshProfiles();
  return made;
}
export async function deleteProfile(id: string) {
  if (isTauri()) await invokeStrict<void>("profile_delete", { id });
  else localStorage.setItem(K_USER, JSON.stringify(userLocal().filter((p) => p.id !== id)));
  if (state.active === id) setActive("latest-2026");
  await refreshProfiles();
}
export async function exportProfile(id: string): Promise<{ json: string; file?: string }> {
  if (isTauri()) return { json: await invokeStrict<string>("profile_export", { id }), file: await invokeStrict<string>("profile_export_file", { id }) };
  const p = state.profiles.find((x) => x.id === id);
  if (!p) throw new Error("That profile no longer exists.");
  return { json: JSON.stringify({ luminosProfile: 1, profile: { ...p, id: "", builtin: false, created: 0 } }, null, 2) };
}
export async function importProfile(text: string): Promise<Profile> {
  let made: Profile;
  if (isTauri()) made = await invokeStrict<Profile>("profile_import", { json: text });
  else {
    let v: any; try { v = JSON.parse(text); } catch { throw new Error("That is not valid JSON."); }
    const p = v?.profile ?? v;
    if (!p || typeof p.name !== "string" || typeof p.mcVersion !== "string") throw new Error("That is not a Luminos profile.");
    made = localSave({ id: "", name: p.name, mcVersion: p.mcVersion, memoryMb: Number(p.memoryMb) || 4096, jvmPreset: JVM_PRESETS.some((j) => j.id === p.jvmPreset) ? p.jvmPreset : "balanced", modules: Array.isArray(p.modules) ? p.modules.filter((x: unknown) => typeof x === "string") : [], mods: Array.isArray(p.mods) ? p.mods.filter((x: unknown) => typeof x === "string") : [], builtin: false, created: 0 });
  }
  await refreshProfiles();
  return made;
}
export async function openProfileFolder(id: string): Promise<string> {
  if (!isTauri()) throw new Error("Opening folders works in the desktop app.");
  return invokeStrict<string>("profile_open_folder", { id });
}

export function setActive(id: string) { try { localStorage.setItem(K_ACTIVE, id); } catch { /* storage may be blocked */ } set({ active: id }); }

/** Make `id` the active profile: version, modules and (desktop) the instance's RAM and JVM flags. Returns a one-line result for a toast. */
export async function applyProfile(id: string): Promise<string> {
  const p = state.profiles.find((x) => x.id === id);
  if (!p) return "That profile no longer exists.";
  setActive(id);
  for (const m of MODULES) toggleMod(m.id, p.modules.includes(m.id));
  const blocked = UNSUPPORTED.find((u) => u.id === p.mcVersion);
  if (!blocked) setLaunchChoice({ gameVersion: p.mcVersion });
  if (isTauri()) await safeInvoke("profile_apply", { id }, null);
  return blocked
    ? `${p.name} is on. Minecraft ${p.mcVersion} cannot start yet (Fabric Loader needs 1.14+), so the version stays as it was.`
    : `${p.name} is on: Minecraft ${p.mcVersion}, ${(p.memoryMb / 1024).toFixed(p.memoryMb % 1024 ? 1 : 0)} GB, ${p.modules.length} modules.`;
}
