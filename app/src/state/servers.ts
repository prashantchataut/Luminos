import { useSyncExternalStore } from "react";
import { safeInvoke } from "../lib/tauri-bridge";

/**
 * Live servers: a real Server List Ping over TCP, with an honest "not checked" state when the window has no engine.
 *
 * A ping is slow when a server is down (the socket has to time out), so it never uses the 4 s default of `safeInvoke`;
 * Rust pings every address in parallel and answers once, in the order that was asked for.
 *
 * There is deliberately NO offline population cache here. An old player count looks like a live one, and a server
 * that closed (or moved its address) would keep showing a number years later. Without the engine the rows say that
 * they were not checked, and the page says why.
 */
export type Pinged = {
  name: string;
  address: string;
  /** `online`, `offline`, or `unchecked` when nothing has looked yet. */
  state: "online" | "offline" | "unchecked";
  motd: string;
  online: number;
  max: number;
  version: string;
  latency: number | null;
  pinned: boolean;
  note: string;
  /** One line about what the server is; shown while the live ping is unavailable. */
  why?: string;
};

export type ServerSnapshot = { list: Pinged[]; at: number; live: boolean };

/** The servers Luminos pins. Mirrors `luminos_core::servers::SHOWCASE`; the names and blurbs are the same strings. */
export const SHOWCASE: { name: string; address: string; why: string }[] = [
  { name: "Hypixel", address: "mc.hypixel.net", why: "the largest minigame network" },
  { name: "MCC Island", address: "play.mccisland.net", why: "MCC-style minigames" },
  { name: "Hoplite", address: "hoplite.gg", why: "competitive 1.8 duels" },
  { name: "Wynncraft", address: "play.wynncraft.com", why: "an MMO inside Minecraft" },
  { name: "CubeCraft", address: "play.cubecraft.net", why: "games for every version" },
];
export const PINNED = SHOWCASE.map((s) => s.address);

const unchecked = (): Pinged[] =>
  SHOWCASE.map((s) => ({
    name: s.name,
    address: s.address,
    state: "unchecked",
    motd: "",
    online: 0,
    max: 0,
    version: "",
    latency: null,
    // Showcase entries are shown because they are listed, not because the player pinned them.
    pinned: false,
    note: "Live status needs the Luminos desktop app",
    why: s.why,
  }));

let snap: ServerSnapshot = { list: unchecked(), at: 0, live: false };
const subs = new Set<() => void>();
const set = (s: ServerSnapshot) => { snap = s; subs.forEach((f) => f()); };
export const useServers = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => snap);
export const getServers = () => snap;

let inflight: Promise<ServerSnapshot> | null = null;
/** Ping every pinned address (plus any `extra`) over real TCP. Callers share one in-flight request. */
export function refreshServers(extra: string[] = []): Promise<ServerSnapshot> {
  if (inflight) return inflight;
  const targets = [...new Set([...PINNED, ...extra])];
  inflight = (async () => {
    const r = await safeInvoke<{ servers?: Pinged[] } | null>("ping_servers", { targets, min: 0 }, null, 20000);
    const list = r?.servers;
    const next: ServerSnapshot = list && list.length ? { list, at: Date.now(), live: true } : { list: snap.live ? snap.list : unchecked(), at: Date.now(), live: false };
    set(next);
    inflight = null;
    return next;
  })();
  return inflight;
}

/** Pin or unpin an address. The Rust side writes servers.json and answers with the fresh store. */
export async function pinServer(address: string, pinned: boolean) {
  const r = await safeInvoke<{ servers?: Pinged[] } | null>("pin_server", { address, pinned }, null, 12000);
  if (r?.servers) set({ ...snap, list: r.servers });
}

export type QuickJoin = { instanceId: string | null; mc: string; mode: "quickPlayMultiplayer" | "server"; args: string[]; description: string };

/**
 * Quick play: launch straight into a server. Rust resolves which instance can start it and which arguments that
 * version needs (`--quickPlayMultiplayer` from 1.20 up, `--server`/`--port` before), so the button can never promise
 * a join flag the chosen build would ignore.
 */
export async function quickJoin(address: string, mc?: string): Promise<QuickJoin> {
  const r = await safeInvoke<QuickJoin | null>("quick_join_instance", { mc: mc ?? null, address }, null, 20000);
  return r ?? { instanceId: null, mc: mc ?? "", mode: "server", args: ["--server", address], description: `Join ${address}` };
}

export const fmtPop = (n: number) => (n >= 10000 ? `${Math.round(n / 100) / 10}k` : String(n));

/**
 * Does this build take `--quickPlayMultiplayer`?
 *
 * Version numbers here are not decimals: "26.3" is newer than "1.21.11", while "1.8.9" is not. Comparing them as
 * numbers or as plain strings gets the 2026 line wrong, so the year line is checked first.
 */
export function quickPlayCapable(mc: string): boolean {
  const [a, b, c] = mc.split(".").map((n) => parseInt(n, 10));
  if (!Number.isFinite(a)) return false;
  if (a >= 26) return true;
  if (a !== 1) return false;
  return b > 20 || (b === 20 && (c ?? 0) >= 0);
}
