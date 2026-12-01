import { useSyncExternalStore } from "react";
import { isTauri, safeInvoke } from "../lib/tauri-bridge";
import { pullGameConfig } from "./client";

/**
 * The one source of truth for "is Minecraft running". Fed by three things so it can never get stuck on "Playing":
 *  - the `game-state` event the Rust watcher emits the moment the process exits (it polls try_wait every 400 ms),
 *  - the `launch` progress/failure events,
 *  - a 1000 ms poll of `get_game_status` while a game is starting or running.
 */
/** One `launch-progress` event from the desktop shell: six real stages, then the game's own log until its window opens. */
export type LaunchProgress = { stage: string; percent: number; detail: string; stepIndex: number; totalSteps: number; logLine?: string };
export type LaunchCrash = { exitCode: number | null; errorLog: string };

export type GameState = {
  status: "idle" | "preparing" | "running";
  pid: number | null;
  stage: string;
  fraction: number;
  message: string;
  msgSeq: number;
  progress: LaunchProgress | null;
  crash: LaunchCrash | null;
  /** The launch was refused or failed: the exact reason, shown in the launch bar with Copy and Repair & Retry. */
  launchError: string | null;
  /** Last lines of launcher and game output, newest last (the live log drawer). */
  log: string[];
  /** ms epoch when the game window opened, for the session timer. */
  startedAt: number | null;
  /** Download speed in MB/s, measured from the cumulative byte counter the Rust pipeline reports (null until two samples exist). */
  speedMBps: number | null;
  /** The instance this launch is using, so the Crash Doctor repairs the folder that actually failed. */
  instanceId: string | null;
};

let state: GameState = { status: "idle", pid: null, stage: "", fraction: 0, message: "", msgSeq: 0, progress: null, crash: null, launchError: null, log: [], startedAt: null, speedMBps: null, instanceId: null };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
function set(p: Partial<GameState>) {
  const prev = state.status;
  state = { ...state, ...p };
  if (p.status === "running" && prev !== "running") state.startedAt = Date.now();
  if (state.status === "idle") { state.startedAt = null; state.speedMBps = null; samples = []; }
  const line = p.progress?.logLine;
  if (line && line !== state.log[state.log.length - 1]) state.log = [...state.log, line].slice(-60);
  if (prev === "running" && state.status === "idle") void pullGameConfig(); // in-game toggles come back into the launcher
  emit();
  syncPoll();
}
function say(message: string) { set({ message, msgSeq: state.msgSeq + 1 }); }

/** Rolling window of (time, cumulative bytes) samples -> MB/s over the last ~2 s. */
let samples: { t: number; b: number }[] = [];
function sampleBytes(b: number) {
  const t = Date.now();
  if (samples.length && b < samples[samples.length - 1].b) samples = [];
  samples.push({ t, b });
  samples = samples.filter((s) => t - s.t <= 2500);
  const first = samples[0];
  if (samples.length < 2 || t - first.t < 400) return;
  set({ speedMBps: Math.max(0, (b - first.b) / 1048576 / ((t - first.t) / 1000)) });
}

let timer = 0;
function syncPoll() {
  if (state.status === "idle") { clearInterval(timer); timer = 0; return; }
  if (timer) return;
  timer = window.setInterval(async () => {
    const r = await safeInvoke<{ status: GameState["status"]; pid: number | null } | null>("get_game_status", {}, null);
    if (r && r.status !== state.status) set({ status: r.status, pid: r.pid ?? null, stage: r.status === "idle" ? "" : state.stage, progress: r.status === "preparing" ? state.progress : null });
  }, 1000);
}

let started = false;
export async function startGameWatch() {
  // Screenshot-only: ?demo=launching shows the launch panel mid-way in a plain browser, never inside the desktop app.
  if (!isTauri() && typeof location !== "undefined" && location.search.includes("demo=launching")) {
    set({ status: "preparing", speedMBps: 18.4, log: ["[luminos] Java 25 ready (java-runtime-epsilon)", "[luminos] Verifying Minecraft 26.3 client and assets (42%)", "[luminos] Extracting LWJGL natives", "[luminos] Installing Fabric Loader 0.20.1 and performance mods"], progress: { stage: "4/6: Installing Fabric & Performance Mods", percent: 65, detail: "Sodium, Lithium, FerriteCore, ImmediatelyFast ready", stepIndex: 4, totalSteps: 6, logLine: "[main/INFO] (FabricLoader) Loading 27 mods" } });
  }
  // Screenshot-only (plain browser, never in the desktop app): the running and the launch-error states.
  if (!isTauri() && typeof location !== "undefined" && location.search.includes("demo=running")) {
    set({ status: "running", pid: 4242, startedAt: Date.now() - 754000, log: ["[12:04:11] [main/INFO]: Loading Minecraft 26.3 with Fabric Loader 0.20.1", "[12:04:13] [main/INFO]: Loading 27 mods", "[12:04:19] [Render thread/INFO]: Backend library: LWJGL version 3.4.0", "[12:04:22] [Render thread/INFO]: Reloading ResourceManager: vanilla, fabric-api, luminos-client"] });
  }
  if (!isTauri() && typeof location !== "undefined" && location.search.includes("demo=error")) {
    set({ status: "idle", launchError: "Java 25 could not be downloaded: api.adoptium.net did not answer (os error 10060). Check your connection, then use Repair & Retry.", log: ["[luminos] Checking Java runtime for Minecraft 26.3", "[luminos] Downloading Java 25 (java-runtime-epsilon)…", "[luminos] error: connection timed out"] });
  }
  // Screenshot-only: a real mixin failure, so the Crash Doctor card can be reviewed outside the desktop app.
  if (!isTauri() && typeof location !== "undefined" && location.search.includes("demo=crash")) {
    set({ status: "idle", launchError: "Minecraft exited with code 1 before its window opened.", log: [
      "[12:04:11] [main/INFO]: Loading Minecraft 26.3 with Fabric Loader 0.20.1",
      "[12:04:12] [main/INFO]: Loading 31 mods:",
      "[12:04:12] [main/INFO]: - sodium 0.6.13",
      "[12:04:12] [main/INFO]: - iris 1.9.2",
      "[12:04:13] [main/WARN]: Mod resolution failed: iris 1.9.2 requires sodium 0.6.13+build.1324, found 0.6.13",
      "[12:04:13] [main/FATAL]: MixinApplyError: mixin iris.mixins.json:MixinSodiumOptions from mod iris failed to apply",
    ] });
  }
  if (started || !isTauri()) return;
  started = true;
  const { listen } = await import("@tauri-apps/api/event");
  await listen<any>("game-state", (e) => {
    const p = e.payload ?? {};
    if (p.status === "crashed") {
      // The game died before its window opened: back to idle, with the real log for the diagnostic dialog.
      set({ status: "idle", pid: null, stage: "", fraction: 0, progress: null, crash: { exitCode: p.exitCode ?? null, errorLog: String(p.errorLog ?? "") }, launchError: p.exitCode != null ? `Minecraft exited with code ${p.exitCode} before its window opened.` : "The launch stopped before the game could start." });
      return;
    }
    set({ status: p.status ?? "idle", pid: p.pid ?? null, stage: p.status === "idle" ? "" : state.stage, fraction: 0, progress: p.status === "preparing" ? state.progress : null });
  });
  await listen<LaunchProgress>("launch-progress", (e) => {
    const p = e.payload;
    if (!p || state.status === "running") return; // late events after the window opened change nothing
    set({ status: state.status === "idle" ? "preparing" : state.status, progress: p, stage: p.stage });
  });
  await listen<any>("launch", (e) => {
    const p = e.payload ?? {};
    if (p.phase === "preparing") { set({ status: state.status === "idle" ? "preparing" : state.status, stage: p.stage ?? "", fraction: p.fraction ?? 0 }); if (typeof p.bytes === "number") sampleBytes(p.bytes); }
    else if (p.phase === "client" && p.client && !p.client.ok) say(String(p.client.note ?? "The Luminos Client could not be installed."));
    else if (p.phase === "notice") say(String(p.note ?? ""));
    else if (p.phase === "failed") { set({ status: "idle", pid: null, stage: "", progress: null, launchError: String(p.error ?? "unknown error") }); }
    else if (p.phase === "running") set({ status: "running", pid: p.pid ?? state.pid, progress: null });
    else if (p.phase === "exited") set({ status: "idle", pid: null, stage: "", progress: null });
  });
  const r = await safeInvoke<{ status: GameState["status"]; pid: number | null } | null>("get_game_status", {}, null);
  if (r) set({ status: r.status, pid: r.pid ?? null });
}

/** The current game state outside React (a hook cannot be called from a plain function). */
export const getGame = (): GameState => state;
export const useGame = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
/** Remember which instance this launch is for (the Crash Doctor repairs that folder, not "the first one"). */
export const setLaunchInstance = (id: string | null) => { state = { ...state, instanceId: id }; };
export const markPreparing = () => set({ status: "preparing", speedMBps: null, stage: "Starting…", crash: null, launchError: null, log: [], progress: { stage: "1. Checking Java Runtime", percent: 2, detail: "Starting the launch…", stepIndex: 1, totalSteps: 6 } });
export const markIdle = () => set({ status: "idle", pid: null, stage: "", progress: null });
export const dismissCrash = () => set({ crash: null });
export const dismissLaunchError = () => set({ launchError: null, crash: null });
/** A launch that could not start: back to idle, with the exact reason kept in the launch bar. */
export const markFailed = (message: string) => set({ status: "idle", pid: null, stage: "", progress: null, launchError: message });
export const notify = say;

/** Kills the Java process (or cancels a launch that is still downloading) and puts the button back to Launch Game at once. */
export async function stopGame() {
  markIdle();
  set({ launchError: null });
  await safeInvoke("stop_game", {}, null);
}
export async function quitLauncher() { await safeInvoke("quit_launcher", {}, null); }
