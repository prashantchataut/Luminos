import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icon";
import { isTauri, safeInvoke } from "../lib/tauri-bridge";
import { getGame, useGame } from "../state/game";

/**
 * Smart Crash Doctor.
 *
 * Reads the log the launcher already holds plus the newest crash report on disk, names what went wrong in one
 * sentence, and offers only the repairs the engine can really perform. A finding with no safe fix shows the report
 * instead of a button that would do nothing.
 */
export type Finding = {
  index: number;
  title: string;
  detail: string;
  kind: string;
  target: string | null;
  action: { label: string; detail: string; kind: string } | null;
};
export type Doctor = { findings: Finding[]; report: string | null; instance: string | null; diagnostic: string; canRepair: boolean };
export type RepairOutcome = { outcome: { fix: string; summary: string; changed: boolean; retry: boolean }; memoryMb: number | null };

const FAILURE_LINES = /(Exception|Error|Caused by|crash report|A fatal error|MixinApplyError|OutOfMemory)/i;

/** Everything the window knows about the last failure: the live log when there is one, else the stored error. */
export async function diagnose(instanceId?: string | null): Promise<Doctor> {
  const g = getGame();
  const log = (g.log?.length ? g.log : (g.launchError ?? "").split("\n")).filter((l) => l.trim()).slice(-400);
  // A browser has no repair engine, so it reads the same shapes the engine recognises and offers no button: the
  // card names the likely cause and says plainly that the repair itself runs in the desktop app.
  const guess = guessFinding(log);
  const fallback: Doctor = {
    findings: guess ? [guess] : log.some((l) => FAILURE_LINES.test(l)) ? [{ index: 0, title: "The last launch stopped with an error", detail: "Luminos found error lines in the log but could not reach its repair engine.", kind: "report", target: null, action: null }] : [],
    report: null,
    instance: null,
    diagnostic: log.slice(-40).join("\n"),
    canRepair: false,
  };
  if (!isTauri()) return fallback;
  const r = await safeInvoke<Doctor | null>("crash_doctor", { instanceId: instanceId ?? null, log }, null, 20000);
  return r ?? fallback;
}

/** The three failure shapes the engine treats as repairable, read from the log alone (browser preview). */
function guessFinding(log: string[]): Finding | null {
  const text = log.join("\n");
  const mod = text.match(/([a-z0-9_-]+)\.mixins?\.json|Mod resolution failed: ([a-z0-9_-]+)/i);
  if (/MixinApplyError|mixin .* (failed|refused)|Incompatible mod set/i.test(text)) {
    const name = (mod?.[1] ?? mod?.[2] ?? "the newest mod").replace(/[._]\d.*$/, "");
    return { index: 0, title: "A mod does not fit the others", detail: `Mixin failed while ${name} was loading. Isolating it lets Minecraft start again; the rest of your mods stay where they are.`, kind: "isolate-mod", target: name, action: { label: "Isolate and retry", detail: `Moves ${name} into mods-disabled`, kind: "isolate-mod" } };
  }
  if (/UnsupportedClassVersionError|class file version/i.test(text)) {
    const v = text.match(/class file version (\d+)/)?.[1] ?? "65";
    return { index: 0, title: `Java is too old for this build (class file ${v})`, detail: "Minecraft was started with an older Java than this version needs. Luminos can switch the instance to the right one.", kind: "switch-java", target: null, action: { label: "Switch Java and retry", detail: "Picks the Java this Minecraft version needs", kind: "switch-java" } };
  }
  if (/OutOfMemoryError|Java heap space|GC overhead limit/i.test(text)) {
    return { index: 0, title: "The game ran out of memory", detail: "The heap is smaller than this mod set needs. Raising it by 512 MB is the smallest change that usually fixes it.", kind: "more-memory", target: null, action: { label: "Raise RAM and retry", detail: "One 512 MB step, capped at 16 GB", kind: "more-memory" } };
  }
  return null;
}

/** Run one repair. Returns the summary that goes into the card, or null when the repair itself failed. */
export async function applyFix(f: Finding, instanceId: string, memoryMb?: number): Promise<RepairOutcome | null> {
  if (!f.action) return null;
  return safeInvoke<RepairOutcome | null>("crash_doctor_apply", { instanceId, fix: f.kind, target: f.target, memoryMb: memoryMb ?? null }, null, 120000);
}

/** A card that stays out of the way until something actually failed. */
export function CrashDoctorCard({ instanceId, onRetry, compact = false }: { instanceId?: string | null; onRetry?: () => void; compact?: boolean }) {
  const g = useGame();
  const failed = g.status === "idle" && !!g.launchError;
  const [doc, setDoc] = useState<Doctor | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!failed) { setDoc(null); setSaid(""); return; }
    let alive = true;
    void diagnose(instanceId).then((d) => { if (alive) setDoc(d); });
    return () => { alive = false; };
  }, [failed, g.msgSeq, instanceId]);

  const findings = useMemo(() => doc?.findings ?? [], [doc]);
  if (!failed) return null;

  const run = async (f: Finding) => {
    if (!f.action) { setOpen(true); return; }
    if (!isTauri()) { setSaid("This is the browser preview: the repair itself runs in the desktop app, which can move files and re-verify libraries."); return; }
    if (!instanceId) { setSaid("Luminos needs the instance folder to repair this. Open Instances, then try again."); return; }
    setBusy(true);
    const r = await applyFix(f, instanceId, doc?.instance ? undefined : undefined);
    setBusy(false);
    setSaid(r ? (r.outcome.retry ? `${r.outcome.summary} Starting the game again…` : r.outcome.summary) : "That repair could not run. The report below has the full reason.");
    // No automatic retry here: the launch-error bar above already carries the retry, and a second launch fired from
    // this card while that bar is up would start the game twice.
    void onRetry;
  };

  return (
    <section aria-labelledby="doctor-title" data-testid="crash-doctor" className="rounded-[14px] overflow-hidden" style={{ background: "var(--surface)", boxShadow: "inset 0 0 0 1px var(--line)" }}>
      <div className="flex items-start gap-3 p-4">
        <span className="grid place-items-center w-9 h-9 rounded-[10px] shrink-0" style={{ background: "var(--surface-2)", color: "var(--warn, #E5A663)" }}><Icon n="shield" s={18} /></span>
        <div className="min-w-0 flex-1">
          <h2 id="doctor-title" className="m-0 text-[13.5px] font-semibold">Crash Doctor</h2>
          <p className="m-0 mt-0.5 text-[12.5px] leading-snug" style={{ color: "var(--mute)" }}>
            {findings.length ? findings[0].title : "Reading the log and the newest crash report…"}
          </p>
          {findings[0] && !compact && <p className="m-0 mt-1 text-[12px] leading-snug" style={{ color: "var(--mute)" }}>{findings[0].detail}</p>}
        </div>
        {/* One primary action per view. While the launch-error bar is on screen it owns "Repair & Retry Launch",
            which fails the launch again if the cause is untouched; here the repair runs alone, and the card says
            what happens next in its own sentence. */}
        {findings[0]?.action && (
          <button onClick={() => void run(findings[0])} disabled={busy}
            className={onRetry ? "pill shrink-0 !h-[34px] !text-[12.5px]" : "btn-primary shrink-0 !h-[34px] !text-[12.5px]"}>
            {busy ? "Repairing…" : findings[0].action.label}
          </button>
        )}
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="pill !h-[34px] shrink-0">{open ? "Hide report" : "Details"}</button>
      </div>
      {findings.length > 1 && (
        <ul className="m-0 p-0 list-none px-4 pb-3 space-y-1.5">
          {findings.slice(1).map((f) => (
            <li key={f.index} className="flex items-center gap-2 text-[12.5px]">
              <span className="w-1 h-1 rounded-full shrink-0" style={{ background: "var(--mute)" }} />
              <span className="min-w-0 flex-1 truncate" style={{ color: "var(--mute)" }}>{f.title}</span>
              {f.action && <button className="link-quiet shrink-0" disabled={busy} onClick={() => void run(f)}>{f.action.label}</button>}
            </li>
          ))}
        </ul>
      )}
      {said && <p role="status" className="m-0 px-4 pb-3 text-[12.5px]" style={{ color: "var(--fg)" }}>{said}</p>}
      {open && (
        <div className="px-4 pb-4">
          <pre className="m-0 max-h-[180px] overflow-auto rounded-[10px] p-3 mono text-[11.5px] leading-relaxed" style={{ background: "var(--surface-2)", color: "var(--mute)", whiteSpace: "pre-wrap" }}>{doc?.diagnostic || g.launchError}</pre>
          <div className="flex items-center gap-3 mt-2.5">
            <button className="link-quiet" onClick={() => { void navigator.clipboard?.writeText(doc?.diagnostic || g.launchError || ""); setSaid("Report copied."); }}>Copy report</button>
            {doc?.report && <span className="text-[11.5px] truncate" style={{ color: "var(--mute)" }}>from {doc.report}</span>}
            {onRetry && <button className="link-quiet ml-auto" onClick={onRetry}>Try again</button>}
          </div>
        </div>
      )}
    </section>
  );
}
