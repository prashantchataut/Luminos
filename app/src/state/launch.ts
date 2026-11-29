import { safeInvoke, isTauri } from "../lib/tauri-bridge";
import { getClient, writeGameConfigNow } from "./client";
import { markIdle, markPreparing, notify } from "./game";
import type { Inst } from "../api";

export type LaunchTarget = { label: string; quick?: string; worldPath?: string; instanceId?: string | null };
/** The six stages the Rust pipeline reports through `launch-progress` (stepIndex 1..6). */
export const STAGES = ["Portable Java 21", "Game Assets", "Windows LWJGL DLLs", "Fabric & 27 Perf Mods", "KnotClient JVM", "Game Running"] as const;

/** One launch path for the sidebar dock and Home: write the shared config, resolve (or create) the Fabric instance for the chosen version, call `launch_instance`. */
export async function launchGame(instances: Inst[], t?: LaunchTarget, say: (m: string) => void = notify) {
  const c = getClient();
  if (!isTauri()) { say("Launching runs in the desktop app."); return; }
  markPreparing();
  await writeGameConfigNow();
  const want = c.prefs.gameVersion;
  let id = t?.instanceId ?? instances.find((i) => i.loader === "Fabric" && i.mc === want)?.id;
  if (!id) {
    say(`Setting up Luminos for Minecraft ${want}…`);
    const made = await safeInvoke<{ instance?: { id: string } } | null>("create_instance", { name: `Luminos ${want}`, mc: want, withPreset: true }, null, 180000);
    id = made?.instance?.id;
    if (!id) { markIdle(); say("Could not create a Luminos instance. Check your connection and try again."); return; }
  }
  const r = await safeInvoke<unknown>("launch_instance", { id, quick: t?.quick ?? null, worldPath: t?.worldPath ?? null, mcVersion: t?.instanceId ? null : want, enginePreset: c.prefs.enginePreset, windowMode: c.prefs.windowMode }, "__failed__", 20000);
  if (r === "__failed__") { markIdle(); say("Minecraft did not start. If it is already running, use Quit Game first."); return; }
  say(t ? `Starting ${t.label}…` : "Starting Minecraft…");
}
