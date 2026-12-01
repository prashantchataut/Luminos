import { useSyncExternalStore } from "react";
import { invokeStrict, isTauri, safeInvoke } from "../lib/tauri-bridge";

/** What the UI needs from the Rust `Instance` (serde snake_case on the wire). */
export type Instance = { id: string; name: string; mc: string; loader: string; ramMb: number; preset: string; lastPlayed: number | null };
export type NewInstance = { name: string; mc: string; ramMb: number; preset: PresetId };
export type PresetId = "competitive" | "clean" | "modded";

export const DEFAULT_INSTANCE_ID = "luminos-client";
export const DEFAULT_MC = "1.21.11";
/** Versions offered by the dialog. The bundled Luminos Client jar is built for exactly one Minecraft version (DEFAULT_MC); the others run on Fabric without the in-game client UI. */
export const NEW_INSTANCE_VERSIONS: { id: string; note: string }[] = [
  { id: "1.21.11", note: "Recommended: full Luminos Client UI" },
  { id: "1.21.4", note: "Fabric, performance mods only" },
  { id: "26.1.2", note: "Newest, Java 25" },
  { id: "26.1", note: "Java 25" },
  { id: "1.21.8", note: "Fabric" },
  { id: "1.20.4", note: "Fabric" },
  { id: "1.8.9", note: "No Fabric loader exists for 1.8.9; the game files only" },
];
export const PRESETS: { id: PresetId; name: string; blurb: string }[] = [
  { id: "competitive", name: "Luminos Competitive", blurb: "Sodium, Lithium and the performance stack" },
  { id: "clean", name: "Clean Fabric", blurb: "Fabric only, nothing else installed" },
  { id: "modded", name: "Modded", blurb: "Fabric API, Mod Menu and Cloth Config as a base" },
];

type Wire = { id: string; name: string; mc_version?: string; loader?: string; memory_mb?: number | null; preset?: string | null; last_played?: number | null };
const fromWire = (w: Wire): Instance => ({ id: w.id, name: w.name, mc: w.mc_version ?? DEFAULT_MC, loader: w.loader ?? "fabric", ramMb: w.memory_mb ?? 4096, preset: w.preset ?? "clean", lastPlayed: w.last_played ?? null });

const LS_LIST = "luminos.instances.v2", LS_ACTIVE = "luminos.activeInstance";
const seed = (): Instance[] => [{ id: DEFAULT_INSTANCE_ID, name: "Luminos Client", mc: DEFAULT_MC, loader: "fabric", ramMb: 4096, preset: "competitive", lastPlayed: null }];
const readLocal = (): Instance[] => { try { const j = JSON.parse(localStorage.getItem(LS_LIST) || "null"); if (Array.isArray(j) && j.length) return j; } catch { /* first run */ } return seed(); };
const writeLocal = (l: Instance[]) => { try { localStorage.setItem(LS_LIST, JSON.stringify(l)); } catch { /* quota */ } };

let state: { list: Instance[]; active: string; busy: boolean; error: string } = { list: seed(), active: (typeof localStorage !== "undefined" && localStorage.getItem(LS_ACTIVE)) || DEFAULT_INSTANCE_ID, busy: false, error: "" };
const subs = new Set<() => void>();
const set = (p: Partial<typeof state>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useInstances = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getInstances = () => state;
const setActive = (id: string) => { try { localStorage.setItem(LS_ACTIVE, id); } catch { /* private mode */ } set({ active: id }); };
const keepActiveValid = (list: Instance[]) => (list.some((i) => i.id === state.active) ? state.active : list[0]?.id ?? DEFAULT_INSTANCE_ID);

/** Load the real list from the backend (which always contains the built-in instance). Outside the desktop app the browser copy is used. */
export async function refreshInstances(): Promise<void> {
  if (!isTauri()) { const l = readLocal(); set({ list: l, active: keepActiveValid(l) }); return; }
  const r = await safeInvoke<Wire[] | null>("list_instances", {}, null, 8000);
  if (r && r.length) { const l = r.map(fromWire); set({ list: l, active: keepActiveValid(l) }); }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "instance";
async function run<T>(f: () => Promise<T>): Promise<T | null> {
  set({ busy: true, error: "" });
  try { return await f(); } catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); return null; } finally { set({ busy: false }); }
}

export async function createInstance(n: NewInstance): Promise<Instance | null> {
  const name = n.name.trim() || `Luminos ${n.mc}`;
  return run(async () => {
    if (!isTauri()) {
      let id = slug(name), k = 2; while (state.list.some((i) => i.id === id)) id = `${slug(name)}-${k++}`;
      const inst: Instance = { id, name, mc: n.mc, loader: "fabric", ramMb: n.ramMb, preset: n.preset, lastPlayed: null };
      const l = [...state.list, inst]; writeLocal(l); set({ list: l }); setActive(id); return inst;
    }
    const r = await invokeStrict<{ instance: Wire }>("create_instance", { name, mc: n.mc, memoryMb: n.ramMb, preset: n.preset }, 240000);
    const inst = fromWire(r.instance); set({ list: [...state.list.filter((i) => i.id !== inst.id), inst] }); setActive(inst.id); return inst;
  });
}

export async function duplicateInstance(id: string): Promise<Instance | null> {
  return run(async () => {
    if (!isTauri()) {
      const src = state.list.find((i) => i.id === id); if (!src) return null;
      let nid = `${src.id}-copy`, k = 2; while (state.list.some((i) => i.id === nid)) nid = `${src.id}-copy-${k++}`;
      const inst = { ...src, id: nid, name: `${src.name} (copy)`, lastPlayed: null }; const l = [...state.list, inst]; writeLocal(l); set({ list: l }); return inst;
    }
    const inst = fromWire(await invokeStrict<Wire>("duplicate_instance", { instanceId: id }, 120000));
    set({ list: [...state.list, inst] }); return inst;
  });
}

export async function deleteInstance(id: string): Promise<boolean> {
  const ok = await run(async () => {
    if (!isTauri()) { let l = state.list.filter((i) => i.id !== id); if (!l.length) l = seed(); writeLocal(l); set({ list: l, active: keepActiveValid(l) }); return true; }
    const l = (await invokeStrict<Wire[]>("delete_instance", { instanceId: id }, 60000)).map(fromWire);
    set({ list: l, active: l.some((i) => i.id === state.active) ? state.active : l[0]?.id ?? DEFAULT_INSTANCE_ID }); return true;
  });
  return !!ok;
}

export function switchInstance(id: string, onVersion?: (mc: string) => void) {
  const i = state.list.find((x) => x.id === id); if (!i) return;
  setActive(id); onVersion?.(i.mc);
}

/** Every "Open ... folder" button goes through here. The backend creates the folder before opening it, so it works before the first launch. */
export async function openInstanceFolder(id: string | null, kind: "instance" | "mods" | "logs" | "saves" = "instance"): Promise<string> {
  if (!isTauri()) throw new Error("Opening folders works in the desktop app.");
  return invokeStrict<string>("open_instance_folder", { instanceId: id ?? state.active, kind }, 15000);
}

/** The active instance when it matches the Minecraft version the player picked, otherwise the first Fabric instance for that version. */
export function instanceIdFor(mc: string): string | undefined {
  const a = state.list.find((i) => i.id === state.active);
  return a && a.mc === mc ? a.id : state.list.find((i) => i.loader === "fabric" && i.mc === mc)?.id;
}
