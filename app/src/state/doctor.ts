import { invokeStrict, isTauri, safeInvoke } from "../lib/tauri-bridge";

/** Crash Doctor client. The analyser is `luminos-core/src/diagnostics.rs`; this file only calls it and runs the action it picks. */
export type Action =
  | { kind: "repairLibraries" } | { kind: "switchJava"; major: number } | { kind: "isolateMod"; id: string }
  | { kind: "moreMemory"; suggestedMb: number } | { kind: "copyReport" };
export type Diagnosis = { code: string; title: string; detail: string; evidence: string; action: Action; actionLabel: string };
export type Report = { findings: Diagnosis[]; summary: string };

/** The instance the last launch used, so a repair knows which folder to touch. Set by `launchGame`. */
let last: { instanceId: string; mc: string; memoryMb?: number } | null = null;
export const setLastLaunch = (l: { instanceId: string; mc: string }) => { last = l; };
export const getLastLaunch = () => last;

/** Browser preview only: `?demoCrash=oom|java|mod|repair` renders the card with a finding shaped exactly like the Rust output, so it can be reviewed without crashing Minecraft. */
function demoReport(): Report | null {
  const k = new URLSearchParams(location.search).get("demoCrash");
  const F: Record<string, Diagnosis> = {
    oom: { code: "out-of-memory", title: "Minecraft ran out of memory", detail: "The JVM could not get enough RAM (it had 2 GB). Raising the allocation to 4 GB usually fixes it; remove shaders or heavy mods if it keeps happening.", evidence: "java.lang.OutOfMemoryError: Java heap space", action: { kind: "moreMemory", suggestedMb: 4096 }, actionLabel: "Raise RAM to 4 GB" },
    java: { code: "java-mismatch", title: "This Minecraft build needs a different Java", detail: "The game or a mod was compiled for Java 25, but Luminos started it with another runtime. Luminos can switch to Java 25 (and download it if it is missing).", evidence: "UnsupportedClassVersionError: net/minecraft/client/main/Main (class file version 69.0)", action: { kind: "switchJava", major: 25 }, actionLabel: "Auto-Switch to Java 25" },
    mod: { code: "mod-conflict", title: "Incompatible mod set", detail: "Fabric refused to start because `sodium` does not fit this Minecraft version or its dependencies. Isolating it moves it aside so you can retry; turn it back on any time.", evidence: "Incompatible mod set! - Mod 'Sodium' (sodium) 0.5.8 requires version 1.21 of minecraft", action: { kind: "isolateMod", id: "sodium" }, actionLabel: "Isolate sodium & Retry" },
    repair: { code: "corrupt-files", title: "A game file is corrupted", detail: "A library, asset or jar failed its integrity check or could not be opened. Re-verifying every file against Mojang's hashes and re-downloading the bad ones fixes this.", evidence: "SHA1 mismatch for libraries/org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3.jar", action: { kind: "repairLibraries" }, actionLabel: "Repair & Re-verify Libraries" },
  };
  return k && F[k] ? { findings: [F[k]], summary: F[k].title } : null;
}

export async function diagnose(text: string, mcVersion: string, memoryMb?: number): Promise<Report> {
  if (!isTauri()) return demoReport() ?? { findings: [], summary: "Diagnosis runs in the desktop app." };
  const r = await safeInvoke<Report | null>("diagnose_log", { text, mcVersion, memoryMb: memoryMb ?? null }, null, 15000);
  return r ?? { findings: [], summary: "The analyser did not answer." };
}

/** Run the action and return the one-line outcome. Throws with the real reason when it cannot. */
export async function heal(action: Action): Promise<string> {
  if (action.kind === "copyReport") return "Copied.";
  if (!isTauri()) return "Repairs run in the desktop app.";
  if (!last) throw new Error("Luminos does not know which instance failed. Launch once more, then repair.");
  const r = await invokeStrict<{ message: string }>("heal_apply", { instanceId: last.instanceId, action }, 60000);
  return r.message;
}

export function reportText(version: string, mc: string, report: Report, log: string): string {
  const head = [`Luminos ${version} · Minecraft ${mc}`, report.summary, ""];
  const body = report.findings.flatMap((f) => [`- ${f.title}`, `  ${f.detail}`, f.evidence ? `  evidence: ${f.evidence}` : ""].filter(Boolean));
  return [...head, ...body, "", "--- log ---", log].join("\n");
}
