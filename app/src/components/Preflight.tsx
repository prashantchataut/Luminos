import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Head from "./Head";
import { Icon } from "./Icon";
import { useAccounts } from "./AccountModal";
import { skinById, skinSrc, useLocker } from "../locker/catalog";
import { useClient } from "../state/client";
import { useGame } from "../state/game";
import { javaFor } from "../state/versions";
import { set as setEngine, useSettings } from "../store";
import { safeInvoke } from "../lib/tauri-bridge";
import { CrashDoctorCard } from "./CrashDoctor";

/** Cross-component intents. The App owns the modals and the launch pipeline; anything can ask for them. */
/** The instances the app booted with, so a log can be tied to a folder without another IPC round trip. */
let booted: { id: string }[] = [];
export const setBootInstances = (l: { id: string }[]) => { booted = l; };
const bootInstances = () => booted;

export const ask = (name: "console" | "accounts" | "launch" | "palette") => dispatchEvent(new Event(`luminos:${name}`));

const RING = "0 0 0 1px rgba(255,255,255,.08)";
const PILL = "h-10 pl-3 pr-3.5 rounded-full flex items-center gap-2.5 text-[13px] t press hover:bg-white/10 whitespace-nowrap";
const BADGE: Record<string, string> = { MICROSOFT: "Microsoft", "ELY.BY": "Ely.by", OFFLINE: "Offline" };
const ERR = /(error|exception|fatal|failed|crash|caused by|could not|unable to)/i;

export const sysGb = () => (typeof navigator !== "undefined" && (navigator as unknown as { deviceMemory?: number }).deviceMemory) || 8;
const gbLabel = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;

/** Fixed popover above its anchor, in a portal at z-index 9999 so no parent can clip it. Closes on outside press or Escape. */
function Popover({ anchor, onClose, w = 320, label, children }: { anchor: HTMLElement; onClose: () => void; w?: number; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  const place = useCallback(() => {
    const r = anchor.getBoundingClientRect();
    setPos({ left: Math.max(12, Math.min(r.left, window.innerWidth - w - 12)), bottom: window.innerHeight - r.top + 10 });
  }, [anchor, w]);
  useLayoutEffect(() => { place(); }, [place]);
  useEffect(() => {
    const down = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !anchor.contains(t)) onClose(); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("mousedown", down); addEventListener("keydown", key); addEventListener("resize", place);
    return () => { removeEventListener("mousedown", down); removeEventListener("keydown", key); removeEventListener("resize", place); };
  }, [anchor, onClose, place]);
  if (!pos) return null;
  return createPortal(
    <div ref={ref} role="dialog" aria-label={label} className="pop fixed rounded-[12px] p-4" style={{ left: pos.left, bottom: pos.bottom, width: w, zIndex: 9999, background: "#14161C", boxShadow: "0 0 0 1px var(--line), 0 24px 50px -10px rgba(0,0,0,.8)" }}>{children}</div>,
    document.body,
  );
}

function AccountPill() {
  const a = useAccounts(), locker = useLocker();
  const cur = a.current;
  return (
    <button onClick={() => ask("accounts")} data-testid="pf-account" aria-label={`Active account ${cur.name}, ${BADGE[cur.kind]}. Open sign-in.`} title="Switch account or sign in" className={PILL} style={{ background: "#171920", boxShadow: RING }}>
      <Head src={skinSrc(skinById(locker.skin))} size={22} radius={5} />
      <span className="font-medium max-w-[120px] truncate">{cur.name}</span>
      <span className="h-5 px-2 rounded-full text-[11px] font-semibold grid place-items-center" style={{ background: cur.kind === "MICROSOFT" ? "rgba(34,197,94,.14)" : "rgba(43,75,255,.18)", color: cur.kind === "MICROSOFT" ? "#86EFAC" : "#A8B8FF" }}>{BADGE[cur.kind]}</span>
    </button>
  );
}

function RuntimePill() {
  const c = useClient(), g = useGame(), s = useSettings();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const java = javaFor(c.prefs.gameVersion);
  const max = Math.min(16384, Math.max(2048, Math.floor((sysGb() * 1024 * 0.7) / 512) * 512));
  const mb = Math.min(max, Math.max(1024, s.memoryMb));
  const state = g.status === "running" ? "Running" : g.status === "preparing" ? "Preparing" : "Ready";
  return (
    <>
      <button ref={btn} onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open} data-testid="pf-runtime" className={PILL} style={{ background: "#171920", boxShadow: RING }}>
        <Icon n="bolt" s={14} />
        <span className="num">Java {java} · {gbLabel(mb)} RAM</span>
        <span className="h-5 px-2 rounded-full text-[11px] font-semibold grid place-items-center" style={{ background: "rgba(34,197,94,.14)", color: "#86EFAC" }}>{state}</span>
      </button>
      {open && btn.current && (
        <Popover anchor={btn.current} onClose={close} label="Runtime and memory" w={340}>
          <div className="flex items-center justify-between"><span className="text-[13px] font-semibold">Memory for Minecraft</span><span className="num text-[15px] font-semibold" data-testid="ram-value">{gbLabel(mb)}</span></div>
          <input type="range" className="fluid mt-3" aria-label="Allocated RAM" min={1024} max={max} step={512} value={mb} onChange={(e) => setEngine("memoryMb", Number(e.target.value))} style={{ width: "100%", ["--p" as string]: `${((mb - 1024) / (max - 1024)) * 100}%` }} />
          <div className="flex justify-between text-[11px] mute mt-1"><span>1 GB</span><span>{gbLabel(max)}</span></div>
          <p className="m-0 mt-3 text-[12px] leading-snug mute">The engine caps the heap at about 55% of free memory at launch, so a high value never stops Minecraft from starting.</p>
          <div className="mt-3 pt-3 flex items-center justify-between gap-3" style={{ borderTop: "1px solid var(--line)" }}>
            <span className="text-[12px] leading-snug"><span className="font-semibold">Java {java}</span> <span className="mute">for Minecraft {c.prefs.gameVersion}. Managed runtime, downloaded and SHA-1 checked on launch if missing.</span></span>
            <button onClick={() => { close(); ask("launch"); }} disabled={g.status !== "idle"} className="h-8 px-3 rounded-[8px] text-[12px] font-semibold text-white shrink-0 t press disabled:opacity-40" style={{ background: "#2B4BFF" }}>Verify &amp; start</button>
          </div>
        </Popover>
      )}
    </>
  );
}

function ConsoleToggle() {
  const g = useGame();
  const errs = useMemo(() => g.log.filter((l) => ERR.test(l)).length, [g.log]);
  return (
    <button onClick={() => ask("console")} data-testid="pf-console" aria-label="Open live game log and diagnostics" className={PILL} style={{ background: "#171920", boxShadow: RING }}>
      <span aria-hidden className="font-mono text-[12px] mute">&gt;_</span>Console
      {errs > 0 && <span className="h-5 min-w-5 px-1.5 rounded-full text-[11px] font-semibold grid place-items-center" style={{ background: "rgba(239,68,68,.2)", color: "#FCA5A5" }}>{errs}</span>}
    </button>
  );
}

/** Account, runtime and console pills that sit under the Launch button, so everything the launch depends on is visible and one click away. */
export function PreflightStrip() {
  return <div className="flex items-center gap-2 flex-wrap" data-testid="preflight-strip"><AccountPill /><RuntimePill /><ConsoleToggle /></div>;
}

/** Slide-up Live Game Log & Diagnostics. Open from the Console pill, the launch bar, the palette or the title bar. */
export function ConsoleDrawer({ onClose }: { onClose: () => void }) {
  const g = useGame(), c = useClient();
  // The instance that produced this log: the running one, else the first the launcher knows about.
  const instId = g.instanceId ?? bootInstances()[0]?.id ?? null;
  const a = useAccounts();
  const [errorsOnly, setErrorsOnly] = useState(false), [copied, setCopied] = useState(false), [note, setNote] = useState("");
  const ref = useRef<HTMLPreElement>(null);
  const lines = useMemo(() => (errorsOnly ? g.log.filter((l) => ERR.test(l)) : g.log), [g.log, errorsOnly]);
  useEffect(() => { ref.current?.scrollTo({ top: 1e9 }); }, [lines.length]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const text = [g.launchError, g.crash?.errorLog, ...lines].filter(Boolean).join("\n");
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); }
    catch { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } finally { ta.remove(); } }
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  };
  const openFolder = async () => {
    const r = await safeInvoke<string | "__failed__">("open_minecraft_folder", {}, "__failed__");
    setNote(r === "__failed__" ? "Opening folders works in the desktop app, once Minecraft has created its folder." : "");
  };
  const btn = "h-8 px-3 rounded-[8px] text-[12.5px] t press hover:bg-white/10";
  const rows: [string, string][] = [["Minecraft", c.prefs.gameVersion], ["Java", String(javaFor(c.prefs.gameVersion))], ["Account", `${a.current.name} · ${BADGE[a.current.kind]}`], ["State", g.status === "idle" ? (g.launchError ? "Launch error" : "Idle") : g.status === "preparing" ? `Preparing${g.progress ? ` · ${g.progress.stage}` : ""}` : "Running"]];
  return createPortal(
    <div className="fixed left-0 right-0 bottom-0 pop" data-testid="console-drawer" role="dialog" aria-label="Live Game Log and Diagnostics" style={{ zIndex: 9990, background: "#0E1016", boxShadow: "0 -1px 0 var(--line), 0 -24px 60px -12px rgba(0,0,0,.7)" }}>
      <div className="px-6 pt-4 pb-5 max-w-[1400px] mx-auto">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="m-0 text-[15px] font-semibold mr-2">Live Game Log &amp; Diagnostics</h2>
          <button onClick={() => void copy()} className={btn} style={{ background: "#171920" }}>{copied ? "Copied" : "Copy Log"}</button>
          <button onClick={() => setErrorsOnly((v) => !v)} aria-pressed={errorsOnly} className={btn} style={{ background: errorsOnly ? "rgba(239,68,68,.16)" : "#171920", color: errorsOnly ? "#FCA5A5" : undefined }}>Errors Only</button>
          <button onClick={() => { onClose(); ask("launch"); }} disabled={g.status !== "idle"} title="Re-checks every game file against Mojang's SHA-1 hashes, re-downloads anything damaged, then starts the game." className={`${btn} disabled:opacity-40`} style={{ background: "#171920" }}>Verify &amp; Repair Instance</button>
          <button onClick={() => void openFolder()} className={btn} style={{ background: "#171920" }}>Open Folder</button>
          <button onClick={onClose} aria-label="Close console" className="ml-auto grid place-items-center w-8 h-8 rounded-lg mute hover:text-[var(--fg)] t"><Icon n="close" s={16} /></button>
        </div>
        <div className="mt-3 flex gap-6 flex-wrap text-[12px]">{rows.map(([k, v]) => <span key={k}><span className="mute">{k} </span><span className="num font-medium">{v}</span></span>)}</div>
        <pre ref={ref} tabIndex={0} aria-label="Game log" className="m-0 mt-3 h-[220px] overflow-auto rounded-[10px] p-3 text-[12px] leading-[1.55] font-mono whitespace-pre-wrap break-words select-text" style={{ background: "#0B0D12", color: "#B6C0D0", boxShadow: "0 0 0 1px rgba(255,255,255,.06)" }}>
          {g.launchError && <span style={{ color: "#FCA5A5" }}>{g.launchError}{"\n"}</span>}
          {lines.length ? lines.join("\n") : errorsOnly ? "No errors in the log." : "Nothing yet. Launcher and game output appears here as Minecraft starts."}
        </pre>
        {/* The Crash Doctor reads this very log, so its one-click repairs belong here, next to the output they explain. */}
        <div className="mt-3" data-testid="console-doctor"><CrashDoctorCard instanceId={instId} onRetry={() => { onClose(); ask("launch"); }} compact /></div>
        {note && <div role="status" className="mt-2 text-[12px] mute">{note}</div>}
      </div>
    </div>,
    document.body,
  );
}
