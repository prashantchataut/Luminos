import { useSyncExternalStore } from "react";
import { isTauri, safeInvoke } from "../lib/tauri-bridge";

/** Quick-Play servers: pinned by the player, pinged live over the real Server List Ping (`ping_minecraft_server`, `luminos-core/src/servers.rs`). */
export type Pinned = { name: string; address: string };
export type Live = { address: string; online: boolean; latencyMs: number | null; playersOnline: number; playersMax: number; motd: string; version: string; error: string | null; demo?: boolean };

/** Mirrors `servers::showcase()` in Rust. */
export const SHOWCASE: Pinned[] = [{ name: "Hypixel", address: "mc.hypixel.net" }, { name: "Hoplite", address: "hoplite.gg" }, { name: "MCC Island", address: "mccisland.net" }];
const K = "luminos.servers.pinned";
const load = (): Pinned[] => { try { const v = JSON.parse(localStorage.getItem(K) || "null"); return Array.isArray(v) && v.every((x) => x && typeof x.address === "string") ? v : SHOWCASE; } catch { return SHOWCASE; } };

type S = { pinned: Pinned[]; live: Record<string, Live | "loading"> };
let state: S = { pinned: load(), live: {} };
const subs = new Set<() => void>();
const set = (p: Partial<S>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const useServers = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);

/** `host`, `host:port` or `[v6]:port`; letters, digits, dots and dashes only, like the Rust `joinlink::valid_host`. */
export const validAddress = (a: string) => { const s = a.trim(); const m = /^(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(s); return !!m && (!m[1] || (+m[1] > 0 && +m[1] < 65536)); };

export function pinServer(name: string, address: string): string | null {
  const a = address.trim();
  if (!validAddress(a)) return "Enter a server address like play.example.net or play.example.net:25570.";
  if (state.pinned.some((p) => p.address.toLowerCase() === a.toLowerCase())) return "That server is already pinned.";
  if (state.pinned.length >= 12) return "Pin up to 12 servers. Remove one first.";
  const pinned = [...state.pinned, { name: name.trim().slice(0, 32) || a, address: a }];
  try { localStorage.setItem(K, JSON.stringify(pinned)); } catch { /* storage may be blocked */ }
  set({ pinned });
  void pingOne(a);
  return null;
}
export function unpinServer(address: string) {
  const pinned = state.pinned.filter((p) => p.address !== address);
  try { localStorage.setItem(K, JSON.stringify(pinned)); } catch { /* storage may be blocked */ }
  set({ pinned });
}

/** A plain browser cannot open a TCP socket, so the preview shows clearly marked demo numbers. The desktop app never uses this. */
function demo(address: string): Live {
  const h = [...address].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const big = address.includes("hypixel");
  return { address, online: true, latencyMs: 24 + (h % 60), playersOnline: big ? 38000 + (h % 4000) : 120 + (h % 1800), playersMax: big ? 200000 : 3000, motd: big ? "Minigames and competitive modes" : address.includes("hoplite") ? "Hoplite. Competitive Minecraft." : "MCC Island. Real-world play.", version: "1.21.x", error: null, demo: true };
}

export async function pingOne(address: string) {
  set({ live: { ...state.live, [address]: "loading" } });
  const r = isTauri()
    ? await safeInvoke<Live | null>("ping_minecraft_server", { address }, null, 15000)
    : await new Promise<Live>((res) => setTimeout(() => res(demo(address)), 350));
  const live: Live = r ?? { address, online: false, latencyMs: null, playersOnline: 0, playersMax: 0, motd: "", version: "", error: "No answer from the launcher engine.", };
  set({ live: { ...state.live, [address]: live } });
}
export const pingAll = () => Promise.all(state.pinned.map((p) => pingOne(p.address)));

/** What the launch call needs: the argument pair Minecraft will get, for display ("--quickPlayMultiplayer host" on 1.20+, "--server host --port n" before). */
export function joinFlag(mc: string, address: string): string {
  const [maj, min] = mc.split(".").map((n) => parseInt(n, 10) || 0);
  if (maj > 1 || (maj === 1 && min >= 20)) return `--quickPlayMultiplayer ${address}`;
  const m = /^(.*?)(?::(\d+))?$/.exec(address.trim());
  return `--server ${m?.[1] ?? address} --port ${m?.[2] ?? 25565}`;
}
