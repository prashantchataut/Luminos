import { useSyncExternalStore } from "react";
import { isTauri, safeInvoke } from "../lib/tauri-bridge";
import { applyRecommendedVersion } from "./client";

/**
 * The Minecraft version catalog. The desktop app asks Rust (`get_available_mc_versions`: Fabric Meta + Mojang manifest, with a
 * built-in list when offline). A plain browser asks Fabric Meta directly. Nothing here names "the latest" by hand: the default
 * is the newest stable release Fabric Meta reports. The same grouping rules live in `luminos-core/src/versions.rs`.
 */
export type McVersion = { id: string; stable: boolean; tag: string };
export type VersionGroup = { id: "latest" | "popular" | "snapshots"; title: string; versions: McVersion[] };
export type Catalog = { recommended: string; source: "live" | "fallback"; groups: VersionGroup[] };

const POPULAR = ["1.20.6", "1.20.4", "1.20.1", "1.19.4", "1.18.2", "1.16.5"];
/** Offline catalog, newest first. Kept in step with FALLBACK_RELEASES in versions.rs. */
export const FALLBACK_RELEASES = ["26.3", "26.2", "26.1.2", "26.1", "1.21.11", "1.21.10", "1.21.8", "1.21.5", "1.21.4", "1.21.1", "1.20.6", "1.20.4", "1.20.1", "1.19.4", "1.18.2", "1.16.5"];
const POPULAR_TAG: Record<string, string> = { "1.21.4": "Fabric performance", "1.21.1": "Long-term", "1.20.6": "Stable", "1.20.4": "Competitive SMP", "1.20.1": "Modded", "1.19.4": "Legacy Fabric", "1.18.2": "Legacy Fabric", "1.16.5": "Classic modded" };

/** Java major Mojang ships for a Minecraft release (mirrors `javaVersion.majorVersion` in the version JSON). */
export function javaFor(id: string): number {
  const [a, b = 0, c = 0] = id.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  if (a >= 26) return 25;
  if (a === 1 && (b > 20 || (b === 20 && c >= 5))) return 21;
  if (a === 1 && b >= 17) return 17;
  return 8;
}
/** Versions players ask for that Fabric Loader cannot start (it needs 1.14+). Shown disabled, with the reason, never launched. */
export const UNSUPPORTED: { id: string; why: string }[] = [{ id: "1.8.9", why: "Needs Java 8 and Legacy Fabric. Fabric Loader starts 1.14 and newer, so Luminos does not offer a launch that would fail." }];

const isCurrent = (id: string) => { const [a, b] = id.split(".").map((n) => parseInt(n, 10) || 0); return a >= 26 || (a === 1 && b === 21); };

export function buildCatalog(fabric: { version: string; stable: boolean }[], source: Catalog["source"]): Catalog {
  const stable = fabric.filter((g) => g.stable);
  const recommended = stable[0]?.version ?? FALLBACK_RELEASES[0];
  const tag = (id: string) => (id === recommended ? "Recommended" : POPULAR_TAG[id] ?? (isCurrent(id) ? "Current" : ""));
  const latest = stable.filter((g) => isCurrent(g.version)).map((g) => ({ id: g.version, stable: true, tag: tag(g.version) }));
  const inLatest = new Set(latest.map((v) => v.id));
  const popular = POPULAR.filter((id) => !inLatest.has(id) && stable.some((g) => g.version === id)).map((id) => ({ id, stable: true, tag: tag(id) }));
  const snaps = fabric.filter((g) => !g.stable).slice(0, 12).map((g) => ({ id: g.version, stable: false, tag: "Experimental" }));
  const groups: VersionGroup[] = [{ id: "latest", title: "Latest 2026 & 1.21.x Releases", versions: latest }, { id: "popular", title: "Popular Competitive & Modded", versions: popular }];
  if (snaps.length) groups.push({ id: "snapshots", title: "Snapshots and pre-releases", versions: snaps });
  return { recommended, source, groups };
}

export const FALLBACK: Catalog = buildCatalog(FALLBACK_RELEASES.map((version) => ({ version, stable: true })), "fallback");

let catalog: Catalog = FALLBACK;
const subs = new Set<() => void>();
const set = (c: Catalog) => { catalog = c; subs.forEach((f) => f()); };
export const getCatalog = () => catalog;

let inflight: Promise<Catalog> | null = null;
/** Fetch the live catalog once per session (call again to retry). Never rejects: falls back to the built-in list. */
export function loadCatalog(force = false): Promise<Catalog> {
  if (inflight && !force) return inflight;
  inflight = (async () => {
    let c: Catalog | null = null;
    if (isTauri()) {
      c = await safeInvoke<Catalog | null>("get_available_mc_versions", {}, null, 25000);
    } else {
      try {
        const r = await fetch("https://meta.fabricmc.net/v2/versions/game");
        if (r.ok) c = buildCatalog(await r.json(), "live");
      } catch { /* offline browser */ }
    }
    set(c && c.groups?.length ? c : FALLBACK);
    if (c && c.source === "live") applyRecommendedVersion(c.recommended);
    return catalog;
  })();
  return inflight;
}

export function useCatalog(): Catalog {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => catalog);
}

/** Flat list for simple pickers (stable releases only unless asked). */
export function flatVersions(c: Catalog, snapshots = false): McVersion[] {
  return c.groups.filter((g) => snapshots || g.id !== "snapshots").flatMap((g) => g.versions);
}
