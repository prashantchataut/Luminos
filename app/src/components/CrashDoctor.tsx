import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { APP_VERSION } from "./UpdateBanner";
import { useClient } from "../state/client";
import { dismissLaunchError } from "../state/game";
import { diagnose, getLastLaunch, heal, reportText, type Diagnosis, type Report } from "../state/doctor";

const BLUE = "#2B4BFF";
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); }
  catch { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } finally { ta.remove(); } }
}

/** Crash Doctor: reads the game output with the Rust analyser and offers the one repair that fits, then a retry. */
export default function CrashDoctor({ text, onRetry, compact = false }: { text: string; onRetry?: () => void; compact?: boolean }) {
  const c = useClient();
  const [report, setReport] = useState<Report | null>(null), [busy, setBusy] = useState(false), [done, setDone] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [copied, setCopied] = useState(false), [more, setMore] = useState(false);
  useEffect(() => { let live = true; setReport(null); setDone(null); setErr(null); void diagnose(text, getLastLaunch()?.mc ?? c.prefs.gameVersion).then((r) => live && setReport(r)); return () => { live = false; }; }, [text]);
  if (!report || report.findings.length === 0) return null;
  const [top, ...rest] = report.findings;
  const fix = async (d: Diagnosis) => { setBusy(true); setErr(null); try { setDone(await heal(d.action)); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  const doCopy = async () => { await copy(reportText(APP_VERSION, c.prefs.gameVersion, report, text)); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  const canFix = top.action.kind !== "copyReport";
  return (
    <div role="region" aria-label="Crash Doctor" data-testid="crash-doctor" className="rounded-[12px] p-4 text-left" style={{ background: "rgba(43,75,255,.08)", boxShadow: "0 0 0 1px rgba(43,75,255,.4)" }}>
      <div className="flex items-center gap-2 text-[12px] font-semibold" style={{ color: "#9DB0FF" }}><Icon n="shield" s={14} />Crash Doctor<span className="ml-auto font-normal mute num">{report.findings.length} finding{report.findings.length === 1 ? "" : "s"}</span></div>
      <div className={`${compact ? "text-[14px]" : "text-[15px]"} font-semibold mt-2`} data-testid="doctor-title">{top.title}</div>
      <p className="m-0 mt-1 text-[13px] leading-relaxed" style={{ color: "#C4CCDA" }}>{top.detail}</p>
      {top.evidence && <code className="block mt-2 px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-mono truncate select-text" title={top.evidence} style={{ background: "#0B0D12", color: "#B6C0D0" }}>{top.evidence}</code>}
      {done && <div role="status" className="mt-3 text-[13px]" style={{ color: "#86EFAC" }} data-testid="doctor-done">{done}</div>}
      {err && <div role="alert" className="mt-3 text-[13px]" style={{ color: "#FCA5A5" }}>{err}</div>}
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        {done && onRetry
          ? <button onClick={() => { dismissLaunchError(); onRetry(); }} data-testid="doctor-retry" className="h-9 px-4 rounded-[10px] text-[13px] font-semibold text-white t press" style={{ background: BLUE }}>Retry Launch</button>
          : canFix && <button disabled={busy} onClick={() => void fix(top)} data-testid="doctor-fix" className="h-9 px-4 rounded-[10px] text-[13px] font-semibold text-white t press disabled:opacity-60" style={{ background: BLUE }}>{busy ? "Working…" : top.actionLabel}</button>}
        <button onClick={() => void doCopy()} data-testid="doctor-copy" className="h-9 px-4 rounded-[10px] text-[13px] t press hover:bg-white/10" style={{ background: "#171920" }}>{copied ? "Copied" : "Copy Diagnostic Report"}</button>
        {rest.length > 0 && <button onClick={() => setMore((v) => !v)} aria-expanded={more} className="link-quiet text-[12.5px] ml-auto">{more ? "Hide" : `${rest.length} more`}</button>}
      </div>
      {more && rest.map((d) => (
        <div key={d.code} className="mt-3 pt-3 hairline">
          <div className="text-[13.5px] font-medium">{d.title}</div>
          <p className="m-0 mt-0.5 text-[12.5px] mute">{d.detail}</p>
          {d.action.kind !== "copyReport" && <button disabled={busy} onClick={() => void fix(d)} className="mt-2 h-8 px-3 rounded-[9px] text-[12.5px] t press hover:bg-white/10 disabled:opacity-60" style={{ background: "#171920" }}>{d.actionLabel}</button>}
        </div>
      ))}
    </div>
  );
}
