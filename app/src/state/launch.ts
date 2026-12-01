import { invokeStrict, isTauri } from "../lib/tauri-bridge";
import { getClient, writeGameConfigNow } from "./client";
import { getProfiles } from "./profiles";
import { markFailed, markPreparing, notify, setLaunchInstance } from "./game";
import type { Inst } from "../api";

export type LaunchTarget = { label: string; quick?: string; worldPath?: string; instanceId?: string | null };
/** The six stages the Rust pipeline reports through `launch-progress` (stepIndex 1..6). */
export const STAGES = ["Portable Java", "Game Assets", "Windows LWJGL DLLs", "Fabric & 27 Perf Mods", "KnotClient JVM", "Game Running"] as const;

/**
 * One launch path for the sidebar dock, Home and Quick Join: write the shared config, resolve (or create) the Fabric
 * instance for the chosen version, then call `launch_instance`. The active profile travels with the call so Rust
 * applies its heap and flags to the instance before the JVM starts.
 */
export async function launchGame(instances: Inst[], t?: LaunchTarget, say: (m: string) => void = notify) {
  const c = getClient();
  if (!isTauri()) { say("Launching runs in the desktop app."); return; }
  markPreparing();
  try {
    await writeGameConfigNow();
    const want = c.prefs.gameVersion;
    let id = t?.instanceId ?? instances.find((i) => i.loader === "Fabric" && i.mc === want)?.id;
    if (!id) {
      say(`Setting up Luminos for Minecraft ${want}…`);
      const made = await invokeStrict<{ instance?: { id: string } } | null>("create_instance", { name: `Luminos ${want}`, mc: want, withPreset: true }, 180000);
      id = made?.instance?.id;
      if (!id) throw new Error(`Could not create a Luminos instance for Minecraft ${want}. Check your connection and try again.`);
    }
    setLaunchInstance(id ?? null);
    const profile = getProfiles().current;
    await invokeStrict<unknown>("launch_instance", { id, quick: t?.quick ?? null, worldPath: t?.worldPath ?? null, mcVersion: t?.instanceId ? null : want, enginePreset: c.prefs.enginePreset, windowMode: c.prefs.windowMode, profileId: profile?.id ?? null }, 30000);
    say(t ? `Starting ${t.label}…` : profile ? `Starting Minecraft with ${profile.name}…` : "Starting Minecraft…");
  } catch (e) {
    // Never silent: the exact reason goes into the launch bar (Copy Error Log / Repair & Retry).
    markFailed(e instanceof Error ? e.message : String(e));
  }
}
