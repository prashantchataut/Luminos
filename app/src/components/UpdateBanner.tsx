import { useCallback, useEffect, useRef, useState } from "react";
import { safeInvoke, isTauri } from "../lib/tauri-bridge";

import pkg from "../../package.json";
/** Single source of truth: app/package.json (stamped by the release workflow), so the banner can never compare against a stale constant. */
export const APP_VERSION: string = pkg.version;
/** Source 1: GitHub Pages manifest (no rate limit). Source 2: the GitHub Releases API. Mirrors `update::latest_release` in luminos-core. */
export const RELEASE_JSON = "https://prashantchataut.github.io/Luminos/release.json";
export const RELEASES_API = "https://api.github.com/repos/prashantchataut/Luminos/releases/latest";
export const FALLBACK_SETUP = "https://github.com/prashantchataut/Luminos/releases/latest/download/Luminos-Setup.exe";

export type UpdateInfo = {
  updateAvailable: boolean; currentVersion: string; latestVersion: string; downloadUrl: string | null; assetName?: string | null; assetSize?: number;
  releaseNotes: string; publishedAt?: string; page: string | null; sizeBytes: number; source?: string;
};
export type UpdateProgress = { phase: "downloading" | "installing"; percent: number; done: number; total: number; bytesPerSec: number };

/** `v5.2.0`, `5.2.0-rc1` -> [5,2,0]; anything else -> null. */
export function parseSemver(s: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(String(s).trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** True only when `latest` is strictly newer than `current`. Equal or older, or unparsable, is never an update. */
export function isNewer(latest: string, current: string): boolean {
  const a = parseSemver(latest), b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** Browser path (preview, renders): the same two sources the desktop app uses. */
async function checkWeb(current: string): Promise<UpdateInfo> {
  const t = Date.now();
  try {
    const r = await fetch(`${RELEASE_JSON}?t=${t}`, { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    const v = String(j.version ?? "");
    if (!parseSemver(v)) throw new Error("bad manifest");
    return { updateAvailable: isNewer(v, current), currentVersion: current, latestVersion: v, downloadUrl: j.windows?.url ?? FALLBACK_SETUP, assetName: j.windows?.name ?? "Luminos-Setup.exe", assetSize: 0, sizeBytes: 0, releaseNotes: "", page: j.releasePage ?? null, source: "release.json" };
  } catch {
    const r = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const j = await r.json();
    const v = String(j.tag_name ?? "");
    const exe = (j.assets ?? []).find((a: { name: string }) => /\.exe$/i.test(a.name));
    return { updateAvailable: isNewer(v, current), currentVersion: current, latestVersion: v.replace(/^v/, ""), downloadUrl: exe?.browser_download_url ?? FALLBACK_SETUP, assetName: exe?.name ?? "Luminos-Setup.exe", assetSize: exe?.size ?? 0, sizeBytes: exe?.size ?? 0, releaseNotes: j.body ?? "", page: j.html_url ?? null, source: "github-api" };
  }
}

const demoMode = () => !isTauri() && typeof location !== "undefined" ? new URLSearchParams(location.search).get("updateDemo") : null;

/**
 * Check for updates (desktop: Rust `check_app_update`, which tries release.json then the GitHub API), then stream + verify the installer
 * and hand over to the detached silent installer (`install_app_update`). The latest URL is always returned, so "Reinstall latest build" works.
 * `?updateDemo=progress` is a browser-only switch used to render the download state; it is never reachable inside the desktop app.
 */
export function useAppUpdate(autoCheck: boolean) {
  const demo = demoMode();
  const [info, setInfo] = useState<UpdateInfo | null>(demo ? { updateAvailable: false, currentVersion: APP_VERSION, latestVersion: APP_VERSION, downloadUrl: FALLBACK_SETUP, assetName: "Luminos-Setup.exe", assetSize: 96_468_992, sizeBytes: 96_468_992, releaseNotes: "", page: null, source: "demo" } : null);
  const [checking, setChecking] = useState(false), [error, setError] = useState("");
  const [progress, setProgress] = useState<UpdateProgress | null>(demo === "progress" ? { phase: "downloading", percent: 64, done: 61_740_000, total: 96_468_992, bytesPerSec: 8_900_000 } : null);
  const un = useRef<null | (() => void)>(null);
  const check = useCallback(async () => {
    if (demoMode()) return null;
    setChecking(true); setError("");
    try {
      let r: UpdateInfo | null;
      if (isTauri()) {
        const x = await safeInvoke<UpdateInfo | "__failed__">("check_app_update", {}, "__failed__", 25000);
        if (x === "__failed__") throw new Error("no answer");
        r = x as UpdateInfo;
        // The comparison is repeated here on the shown versions, so a wrong flag from any source can never produce a fake "update".
        r = { ...r, updateAvailable: isNewer(r.latestVersion, r.currentVersion) };
      } else r = await checkWeb(APP_VERSION);
      setInfo(r); return r;
    } catch { setError("Could not reach the update server. Check your connection and try again."); return null; }
    finally { setChecking(false); }
  }, []);
  useEffect(() => { if (autoCheck) void check(); }, [autoCheck, check]);
  useEffect(() => () => { un.current?.(); }, []);
  const install = useCallback(async () => {
    const url = info?.downloadUrl || FALLBACK_SETUP;
    if (!isTauri()) { setError("The installer runs in the desktop app. In a browser, download Luminos-Setup.exe from the release page."); return; }
    setError(""); setProgress({ phase: "downloading", percent: 0, done: 0, total: info?.assetSize ?? info?.sizeBytes ?? 0, bytesPerSec: 0 });
    const { listen } = await import("@tauri-apps/api/event");
    un.current?.();
    un.current = await listen<UpdateProgress>("update-progress", (e) => setProgress(e.payload));
    const { invoke } = await import("@tauri-apps/api/core");
    try { await invoke("install_app_update", { downloadUrl: url }); }
    catch (e) { setProgress(null); setError(`The update failed and nothing was changed: ${String(e)}`); }
  }, [info]);
  return { info, checking, progress, pct: progress ? progress.percent : null, error, check, install };
}

/** Top bar: only visible when a strictly newer release exists. */
export default function UpdateBanner({ u, onOpen }: { u: ReturnType<typeof useAppUpdate>; onOpen: () => void }) {
  if (!u.info?.updateAvailable) return null;
  return (
    <button onClick={onOpen} role="status" className="shrink-0 px-8 h-[40px] flex items-center gap-4 w-full text-left t" style={{ background: "#13151B", boxShadow: "inset 0 -1px 0 var(--line)" }}>
      <span className="text-[13px] font-medium" style={{ color: "var(--fg)" }}>Luminos {u.info.latestVersion} is available</span>
      <span className="text-[12.5px] mute">You have {u.info.currentVersion}</span>
      <span className="ml-auto h-7 px-3 rounded-[8px] text-[12.5px] font-semibold grid place-items-center" style={{ background: "var(--accent)", color: "var(--accent-fg)", boxShadow: "var(--hi)" }}>Update now</span>
    </button>
  );
}

/** Sidebar status. "Up to date" when the running version is the latest; the highlighted pill appears only for a strictly newer release. */
export function UpdateStatus({ u, current, onOpen }: { u: ReturnType<typeof useAppUpdate>; current: string; onOpen: () => void }) {
  const newer = u.info?.updateAvailable;
  return (
    <button onClick={onOpen} data-testid="update-status" data-state={newer ? "available" : "current"} title="Open the updater"
      className={`w-full h-8 px-3 rounded-[8px] flex items-center gap-2 text-left text-[12.5px] t ${newer ? "" : "hover:bg-white/5"}`}
      style={newer ? { background: "var(--accent)", color: "var(--accent-fg)", fontWeight: 600, boxShadow: "var(--hi)" } : { color: "var(--mute)" }}>
      {newer ? <span>Update to v{u.info!.latestVersion} available</span> : <><span aria-hidden className="w-1.5 h-1.5 rounded-full" style={{ background: "var(--ok)" }} /><span className="num">v{current} · Up to date</span></>}
    </button>
  );
}
