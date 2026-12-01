import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { IconPlay, IconStop } from "./LuminosIcons";
import { ENGINE_PRESETS } from "../data/launcher";
import { setLaunchChoice, useClient } from "../state/client";
import { dismissLaunchError, stopGame, useGame } from "../state/game";
import { javaFor, loadCatalog, UNSUPPORTED, useCatalog } from "../state/versions";
import { ask } from "./Preflight";
import { ProfilePill } from "./ProfileManager";
import CrashDoctor from "./CrashDoctor";

export const SHORT_PRESET: Record<string, string> = { "Max FPS Engine": "Max FPS", "Competitive PvP": "PvP", "SkyBlock Pro": "SkyBlock", "Vanilla+": "Vanilla+" };
const BLUE = "#2B4BFF";
/** The curated short list shown first; "Show all releases" reveals every 2026 and 1.21.x build the live catalog reports. */
const FEATURED = ["26.1.2", "26.1", "1.21.11", "1.21.8", "1.21.5", "1.21.4", "1.21.1"];

/** Version and profile picker. Rendered in a portal on <body> at z-index 9999, so no parent's overflow can clip it or swallow its clicks. */
function VersionPopover({ anchor, onClose }: { anchor: HTMLElement; onClose: () => void }) {
  const c = useClient(), cat = useCatalog();
  const ref = useRef<HTMLDivElement>(null);
  const [snap, setSnap] = useState(false), [q, setQ] = useState(""), [all, setAll] = useState(false);
  const [pos, setPos] = useState<{ left: number; bottom: number; maxH: number } | null>(null);
  const place = useCallback(() => {
    const r = anchor.getBoundingClientRect();
    const w = 360;
    setPos({ left: Math.max(12, Math.min(r.left, window.innerWidth - w - 12)), bottom: window.innerHeight - r.top + 10, maxH: Math.max(220, r.top - 58) });
  }, [anchor]);
  useLayoutEffect(() => { place(); }, [place]);
  useEffect(() => {
    const down = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !anchor.contains(t)) onClose(); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("mousedown", down); addEventListener("keydown", key); addEventListener("resize", place);
    return () => { removeEventListener("mousedown", down); removeEventListener("keydown", key); removeEventListener("resize", place); };
  }, [anchor, onClose, place]);
  if (!pos) return null;
  const needle = q.trim().toLowerCase();
  const groups = cat.groups.filter((g) => g.id !== "snapshots" || snap || !!needle).map((g) => ({ ...g, versions: needle ? g.versions.filter((v) => v.id.toLowerCase().includes(needle) || v.tag.toLowerCase().includes(needle)) : g.id === "latest" && !all ? g.versions.filter((v) => v.id === cat.recommended || FEATURED.includes(v.id)) : g.versions })).filter((g) => g.versions.length > 0);
  const unsupported = UNSUPPORTED.filter((u) => !needle || u.id.includes(needle));
  const hasSnaps = cat.groups.some((g) => g.id === "snapshots");
  return createPortal(
    <div ref={ref} role="listbox" aria-label="Minecraft version" data-testid="version-popover" className="pop fixed w-[360px] rounded-[12px] p-2 overflow-y-auto"
      style={{ left: pos.left, bottom: pos.bottom, maxHeight: pos.maxH, zIndex: 9999, background: "#14161C", boxShadow: "0 0 0 1px var(--line), 0 24px 50px -10px rgba(0,0,0,.8)" }}>
      <div className="px-3 pt-2 pb-1 flex items-center justify-between">
        <span className="text-[13px] mute">Minecraft version</span>
        <span className="text-[11px] mute" data-testid="version-source" title={cat.source === "live" ? "Loaded just now from Fabric Meta and Mojang" : "Offline: showing the built-in list"}>{cat.source === "live" ? "Live" : "Offline list"}</span>
      </div>
      <div className="px-2 pb-1"><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search versions…" aria-label="Search versions" data-testid="version-search" className="bare-ring w-full h-9 px-3 rounded-[8px] text-[13px] border-0" style={{ background: "#0F1117", color: "var(--fg)", boxShadow: "0 0 0 1px rgba(255,255,255,.07)" }} /></div>
      {groups.map((g) => (
        <div key={g.id}>
          <div className="px-3 pt-2 pb-1 text-[12px] font-medium mute">{g.title}</div>
          {g.versions.map((v) => (
            <button key={v.id} role="option" aria-selected={c.prefs.gameVersion === v.id} onClick={() => { setLaunchChoice({ gameVersion: v.id }); onClose(); }}
              className="w-full h-8 px-3 rounded-[8px] flex items-center justify-between text-[14px] t hover:bg-white/5">
              <span className="flex items-baseline gap-3 min-w-0"><span className="num w-[84px] text-left truncate">{v.id}</span><span className="text-[11.5px] mute truncate pr-2">{v.tag}</span></span>
              <span className="flex items-center gap-1.5 shrink-0"><span className="h-[18px] px-1.5 rounded-[5px] text-[10.5px] font-semibold num grid place-items-center" style={{ background: "rgba(255,255,255,.07)", color: "#C4CCDA" }}>Java {javaFor(v.id)}</span><span className="h-[18px] px-1.5 rounded-full text-[10.5px] font-semibold grid place-items-center" style={{ background: "rgba(34,197,94,.14)", color: "#86EFAC" }}>Ready</span>{c.prefs.gameVersion === v.id ? <Icon n="check" s={14} /> : <span className="w-[14px]" />}</span>
            </button>
          ))}
        </div>
      ))}
      {unsupported.length > 0 && <div><div className="px-3 pt-2 pb-1 text-[12px] font-medium mute">Not available</div>{unsupported.map((u) => (
        <div key={u.id} role="option" aria-selected={false} aria-disabled title={u.why} data-testid={`unsupported-${u.id}`} className="w-full h-8 px-3 rounded-[8px] flex items-center justify-between text-[14px]" style={{ opacity: 0.5, cursor: "not-allowed" }}>
          <span className="flex items-baseline gap-3 min-w-0"><span className="num w-[84px] truncate">{u.id}</span><span className="text-[11.5px] mute truncate">Needs Fabric 1.14+</span></span>
          <span className="h-[18px] px-1.5 rounded-[5px] text-[10.5px] font-semibold num grid place-items-center" style={{ background: "rgba(255,255,255,.07)" }}>Java {javaFor(u.id)}</span>
        </div>))}</div>}
      {!needle && <button onClick={() => setAll((v) => !v)} data-testid="show-all-releases" className="link-quiet text-[12px] px-3 pt-2">{all ? "Show featured only" : "Show all releases"}</button>}
      <div className="flex items-center justify-between px-3 pt-2">
        {hasSnaps ? <label className="flex items-center gap-2 text-[12.5px] mute cursor-pointer select-none"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} data-testid="show-snapshots" />Show snapshots</label> : <span />}
        {cat.source === "fallback" && <button className="link-quiet text-[12px]" onClick={() => void loadCatalog(true)}>Retry live list</button>}
      </div>
      <div className="mx-3 my-2 hairline" />
      <div className="px-3 pb-1 text-[12px] font-medium mute">Profile</div>
      {ENGINE_PRESETS.map((p) => (
        <button key={p.id} role="option" aria-selected={c.prefs.enginePreset === p.id} onClick={() => { setLaunchChoice({ enginePreset: p.id }); onClose(); }}
          className="w-full h-8 px-3 rounded-[8px] flex items-center justify-between text-[14px] t hover:bg-white/5">{SHORT_PRESET[p.id]}{c.prefs.enginePreset === p.id && <Icon n="check" s={14} />}</button>
      ))}
    </div>,
    document.body,
  );
}

/** State 1, idle: a Play button and, a clear gap and divider away, the version and profile pill. The two hit areas never overlap. */
export function IdleLaunchBar({ onLaunch, onRepair, repairing = false }: { onLaunch: () => void; onRepair?: () => void; repairing?: boolean }) {
  const c = useClient();
  const [open, setOpen] = useState(false);
  const pill = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const label = SHORT_PRESET[c.prefs.enginePreset] ?? c.prefs.enginePreset;
  return (
    <div className="flex items-center gap-3" data-testid="launch-capsule">
      <button onClick={(e) => { e.stopPropagation(); onLaunch(); }} data-testid="home-launch" aria-label={`Launch Luminos, Minecraft ${c.prefs.gameVersion}`}
        className="h-[56px] min-w-[180px] px-7 rounded-[12px] text-[16px] font-semibold text-white flex items-center justify-center gap-3 t press hover:brightness-110" style={{ background: BLUE, boxShadow: "0 8px 24px -8px rgba(43,75,255,.7)" }}>
        <IconPlay size={16} />Launch Luminos<span aria-hidden className="opacity-60">·</span><span className="font-medium">Minecraft <span className="num">{c.prefs.gameVersion}</span></span>
      </button>
      <span aria-hidden className="w-px h-8" style={{ background: "rgba(255,255,255,.14)" }} />
      <button ref={pill} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }} aria-haspopup="listbox" aria-expanded={open} data-testid="home-version"
        className="h-[56px] pl-5 pr-4 rounded-[12px] flex items-center gap-3 t press hover:bg-white/10" style={{ background: "#171920", boxShadow: "0 0 0 1px rgba(255,255,255,.08)" }}>
        <span className="text-[15px] font-medium num">{c.prefs.gameVersion}</span><span className="mute text-[15px]">·</span><span className="text-[15px] mute">{label}</span><Icon n="chev" s={14} />
      </button>
      <ProfilePill />
      {onRepair && (
        <button onClick={(e) => { e.stopPropagation(); onRepair(); }} disabled={repairing} data-testid="clean-repair" aria-label="Clean and repair this instance"
          title="Moves broken third-party mods out of the instance and installs the Luminos Client again"
          className="h-[56px] px-4 rounded-[12px] text-[14px] t press hover:bg-white/10 disabled:opacity-60 disabled:pointer-events-none" style={{ background: "#171920", boxShadow: "0 0 0 1px rgba(255,255,255,.08)" }}>
          {repairing ? "Repairing…" : "Clean & Repair"}
        </button>
      )}
      {open && pill.current && <VersionPopover anchor={pill.current} onClose={close} />}
    </div>
  );
}

function fmt(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h ? h + ":" : ""}${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Recent launcher and game output, newest last. */
export function LogDrawer({ title = "Live log" }: { title?: string }) {
  const g = useGame();
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => { ref.current?.scrollTo({ top: 1e9 }); }, [g.log.length]);
  return <pre ref={ref} tabIndex={0} aria-label={title} data-testid="log-drawer" className="m-0 mt-3 max-h-[132px] w-[560px] max-w-full overflow-auto rounded-[10px] p-3 text-[11.5px] leading-[1.55] font-mono whitespace-pre-wrap break-words select-text" style={{ background: "#0B0D12", color: "#B6C0D0", boxShadow: "0 0 0 1px rgba(255,255,255,.06)" }}>{g.log.length ? g.log.join("\n") : "Waiting for the first message…"}</pre>;
}

/** State 3, running: pulsing badge, session timer, game log and a prominent Stop Game. Returns to idle by itself when the process exits. */
export function RunningBar() {
  const g = useGame(), c = useClient();
  const [now, setNow] = useState(Date.now()), [log, setLog] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return (
    <div data-testid="running-bar">
      <div className="flex items-center gap-4 flex-wrap">
        <span role="status" className="h-[56px] px-5 rounded-[12px] flex items-center gap-3 text-[15px] font-medium" style={{ background: "rgba(34,197,94,.10)", boxShadow: "0 0 0 1px rgba(34,197,94,.35)", color: "#86EFAC" }}>
          <span aria-hidden className="relative flex w-2.5 h-2.5"><span className="absolute inline-flex w-full h-full rounded-full bg-[#22C55E] opacity-60 animate-ping motion-reduce:animate-none" /><span className="relative inline-flex w-2.5 h-2.5 rounded-full bg-[#22C55E]" /></span>
          Minecraft <span className="num">{c.prefs.gameVersion}</span> Running
          <span className="num mute pl-2 border-l border-white/10" data-testid="session-timer">{g.startedAt ? fmt(now - g.startedAt) : "00:00"}</span>
        </span>
        <button onClick={() => ask("console")} data-testid="running-console" className="h-[56px] px-4 rounded-[12px] text-[14px] t press hover:bg-white/10" style={{ background: "#171920", boxShadow: "0 0 0 1px rgba(255,255,255,.08)" }}>Console</button>
        <button onClick={() => setLog((v) => !v)} aria-expanded={log} className="h-[56px] px-4 rounded-[12px] text-[14px] mute t press hover:bg-white/10">{log ? "Hide inline log" : "Inline log"}</button>
        <button onClick={() => void stopGame()} data-testid="stop-game" className="h-[56px] px-6 rounded-[12px] bg-[#EF4444] hover:bg-[#DC2626] text-white text-[15px] font-semibold flex items-center gap-2.5 t press"><IconStop size={16} filled />Stop Game</button>
      </div>
      {log && <LogDrawer title="Game log" />}
    </div>
  );
}

/** State 4, launch error: the exact cause, the log, Copy Error Log and Repair & Retry. */
export function LaunchErrorBar({ onRetry }: { onRetry: () => void }) {
  const g = useGame();
  const [copied, setCopied] = useState(false);
  if (!g.launchError) return null;
  const text = [g.launchError, g.crash?.errorLog, g.log.length ? "\n--- last output ---\n" + g.log.join("\n") : ""].filter(Boolean).join("\n");
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); }
    catch { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } finally { ta.remove(); } }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div role="alert" data-testid="launch-error" className="w-[560px] max-w-full rounded-[12px] p-4" style={{ background: "rgba(239,68,68,.09)", boxShadow: "0 0 0 1px rgba(239,68,68,.45)" }}>
      <div className="text-[13px] font-semibold" style={{ color: "#FCA5A5" }}>Minecraft did not start</div>
      <p className="m-0 mt-1 text-[13.5px] leading-snug select-text break-words" style={{ color: "#F3F4F6" }}>{g.launchError}</p>
      <div className="mt-3"><CrashDoctor text={text} onRetry={onRetry} compact /></div>
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <button onClick={() => { dismissLaunchError(); onRetry(); }} data-testid="repair-retry" className="h-9 px-4 rounded-[10px] text-[13px] font-semibold text-white t press" style={{ background: BLUE }}>Repair &amp; Retry Launch</button>
        <button onClick={() => void copy()} className="h-9 px-4 rounded-[10px] text-[13px] t press hover:bg-white/10" style={{ background: "#171920" }}>{copied ? "Copied" : "Copy Error Log"}</button>
        <button onClick={dismissLaunchError} className="h-9 px-3 rounded-[10px] text-[13px] mute hover:text-white t">Dismiss</button>
      </div>
      {g.log.length > 0 && <LogDrawer title="Launch log" />}
    </div>
  );
}
