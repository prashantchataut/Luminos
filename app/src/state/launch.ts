import { invokeStrict, isTauri } from "../lib/tauri-bridge";
import { getClient, writeGameConfigNow } from "./client";
import { markFailed, markPreparing, notify } from "./game";
import { setLastLaunch } from "./doctor";
import { instanceIdFor } from "./instances";
import type { Inst } from "../api";

export type LaunchTarget = { label: string; quick?: string; worldPath?: string; instanceId?: string | null };
/** The six stages the Rust pipeline reports through `launch-progress` (stepIndex 1..6). */
export const STAGES = ["Portable Java 21", "Game Assets", "Windows LWJGL DLLs", "Fabric & 27 Perf Mods", "KnotClient JVM", "Game Running"] as const;

/** One launch path for the sidebar dock and Home: write the shared config, resolve (or create) the Fabric instance for the chosen version, call `launch_instance`. */
export async function launchGame(instances: Inst[], t?: LaunchTarget, say: (m: string) => void = notify) {
  const c = getClient();
  if (!isTauri()) { say("Launching runs in the desktop app."); return; }
  markPreparing();
  try {
    await writeGameConfigNow();
    const want = c.prefs.gameVersion;
    let id = t?.instanceId ?? instanceIdFor(want) ?? instances.find((i) => i.loader === "Fabric" && i.mc === want)?.id;
    if (!id) {
      say(`Setting up Luminos for Minecraft ${want}…`);
      const made = await invokeStrict<{ instance?: { id: string } } | null>("create_instance", { name: `Luminos ${want}`, mc: want, preset: "competitive" }, 240000);
      id = made?.instance?.id;
      if (!id) throw new Error(`Could not create a Luminos instance for Minecraft ${want}. Check your connection and try again.`);
    }
    setLastLaunch({ instanceId: id, mc: want });
    await invokeStrict<unknown>("launch_instance", { id, quick: t?.quick ?? null, worldPath: t?.worldPath ?? null, mcVersion: t?.instanceId ? null : want, enginePreset: c.prefs.enginePreset, windowMode: c.prefs.windowMode }, 30000);
    say(t ? `Starting ${t.label}…` : "Starting Minecraft…");
  } catch (e) {
    // Never silent: the exact reason goes into the launch bar (Copy Error Log / Repair & Retry).
    markFailed(e instanceof Error ? e.message : String(e));
  }
}
