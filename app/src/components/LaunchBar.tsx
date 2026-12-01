import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { IconPlay, IconStop } from "./LuminosIcons";
import { ENGINE_PRESETS } from "../data/launcher";
import { setLaunchChoice, useClient } from "../state/client";
import { dismissLaunchError, stopGame, useGame } from "../state/game";
import { javaFor, loadCatalog, UNSUPPORTED, useCatalog } from "../state/versions";
import { useProfile, useProfiles } from "../state/profiles";
import { ask } from "./Preflight";

export const SHORT_PRESET: Record<string, string> = { "Max FPS Engine": "Max FPS", "Competitive PvP": "PvP", "SkyBlock Pro": "SkyBlock", "Vanilla+": "Vanilla+" };
const BLUE = "#2B4BFF";
/** The curated short list shown first; "Show all releases" reveals every 2026 and 1.21.x build the live catalog reports. */
const FEATURED = ["26.1.2", "26.1", "1.21.11", "1.21.8", "1.21.5", "1.21.4", "1.21.1"];
/** Versions pane plus setup pane, measured once here so the placement maths and the markup cannot drift apart. */
const POPOVER_W = 600;

/** Version and profile picker. Rendered in a portal on <body> at z-index 9999, so no parent's overflow can clip it or swallow its clicks. */
function VersionPopover({ anchor, onClose }: { anchor: HTMLElement; onClose: () => void }) {
  const c = useClient(), cat = useCatalog(), profiles = useProfiles();
  const ref = useRef<HTMLDivElement>(null);
  const [snap, setSnap] = useState(false), [q, setQ] = useState(""), [all, setAll] = useState(false);
  const [pos, setPos] = useState<{ left: number; bottom: number; maxH: number } | null>(null);
  const place = useCallback(() => {
    const r = anchor.getBoundingClientRect();
    const w = Math.min(POPOVER_W, window.innerWidth - 24);
    // Centred on the pill it belongs to, but never past either edge. It may use all the height above the pill, less
    // the window header and a margin; only a window that short makes the version list scroll.
    setPos({ left: Math.round(Math.max(12, Math.min(r.left, window.innerWidth - w - 12))), bottom: window.innerHeight - r.top + 10, maxH: Math.max(320, r.top - 60) });
  }, [anchor]);
  useLayoutEffect(() => { place(); }, [place]);
  useEffect(() => {
    document.body.dataset.menu = "version";
    return () => { delete document.body.dataset.menu; };
  }, []);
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
    <div ref={ref} data-testid="version-popover" className="pop fixed rounded-[14px] flex overflow-hidden"
      style={{ left: pos.left, bottom: pos.bottom, maxHeight: pos.maxH, zIndex: 9999, background: "#14161C", boxShadow: "0 0 0 1px var(--line), 0 28px 60px -12px rgba(0,0,0,.85)" }}>
      <div role="listbox" aria-label="Minecraft version" className="flex flex-col p-2 min-h-0 flex-1 min-w-0" style={{ maxWidth: POPOVER_W - 272 }}>
      <div className="px-3 pt-2 pb-1.5 flex items-center justify-between">
        <span className="text-[13px]" style={{ color: "rgba(243,244,246,.82)" }}>Minecraft version</span>
        <span className="text-[11px] mute" data-testid="version-source" title={cat.source === "live" ? "Loaded just now from Fabric Meta and Mojang" : "Offline: showing the built-in list"}>{cat.source === "live" ? "Live" : "Offline list"}</span>
      </div>
      <div className="px-2 pb-1"><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search versions…" aria-label="Search versions" data-testid="version-search" className="bare-ring w-full h-9 px-3 rounded-[8px] text-[13px] border-0" style={{ background: "#0F1117", color: "var(--fg)", boxShadow: "0 0 0 1px rgba(255,255,255,.07)" }} /></div>
      {/* Only the version list scrolls: the search box and the profile switcher never leave the screen. */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
      <div className="h-full overflow-y-auto overscroll-contain" data-testid="version-scroll">
      {groups.map((g) => (
        <div key={g.id}>
          <div className="px-3 pt-3 pb-1.5 text-[11.5px] font-medium" style={{ color: "rgba(243,244,246,.55)" }}>{g.title}</div>
          {g.versions.map((v) => (
            <button key={v.id} role="option" aria-selected={c.prefs.gameVersion === v.id} onClick={() => { setLaunchChoice({ gameVersion: v.id }); onClose(); }}
              className="w-full h-9 px-3 rounded-[8px] flex items-center gap-3 text-[13.5px] t hover:bg-white/5">
              <span className="num w-[68px] shrink-0 text-left truncate">{v.id}</span>
              <span className="text-[11.5px] truncate flex-1 min-w-0" style={{ color: "rgba(243,244,246,.55)" }}>{v.tag}</span>
              <span className="text-[11px] num shrink-0" style={{ color: "rgba(243,244,246,.5)" }}>Java {javaFor(v.id)}</span>
              {c.prefs.gameVersion === v.id ? <Icon n="check" s={14} /> : <span className="w-[14px] shrink-0" />}
            </button>
          ))}
        </div>
      ))}
      {unsupported.length > 0 && <div><div className="px-3 pt-3 pb-1.5 text-[11.5px] font-medium" style={{ color: "rgba(243,244,246,.55)" }}>Not available</div>{unsupported.map((u) => (
        <div key={u.id} role="option" aria-selected={false} aria-disabled title={u.why} data-testid={`unsupported-${u.id}`} className="w-full h-9 px-3 rounded-[8px] flex items-center gap-3 text-[13.5px]" style={{ opacity: 0.55, cursor: "not-allowed" }}>
          <span className="num w-[68px] shrink-0 truncate">{u.id}</span>
          <span className="text-[11.5px] truncate flex-1 min-w-0" style={{ color: "rgba(243,244,246,.55)" }}>Needs Fabric 1.14+</span>
          <span className="text-[11px] num shrink-0" style={{ color: "rgba(243,244,246,.5)" }}>Java {javaFor(u.id)}</span>
          <span className="w-[14px] shrink-0" />
        </div>))}</div>}
      {!needle && <button onClick={() => setAll((v) => !v)} data-testid="show-all-releases" className="link-quiet text-[12px] px-3 pt-2">{all ? "Show featured only" : "Show all releases"}</button>}
      <div className="flex items-center justify-between px-3 pt-2">
        {hasSnaps ? <label className="flex items-center gap-2 text-[12.5px] mute cursor-pointer select-none"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} data-testid="show-snapshots" />Show snapshots</label> : <span />}
        {cat.source === "fallback" && <button className="link-quiet text-[12px]" onClick={() => void loadCatalog(true)}>Retry live list</button>}
      </div>
      </div>
      {/* The list scrolls when the space is short. This strip says "there is more below" without printing a half row
          under a heading: opaque at the bottom, clearing upward into the list. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10" style={{ background: "linear-gradient(to top, #14161C 0%, #14161C 68%, rgba(20,22,28,0) 100%)" }} />
      </div>
      </div>
      {/* The setup column is a separate surface, not a footer under a long list: the two answer different questions
          ("which Minecraft" and "which setup") and a menu that stacks them was taller than the window. */}
      {!needle && <div className="hidden min-[640px]:flex w-[272px] shrink-0 flex-col p-2 min-h-0 overflow-y-auto overscroll-contain" data-testid="profile-footer"
        style={{ background: "rgba(255,255,255,.022)", boxShadow: "inset 1px 0 0 rgba(255,255,255,.06)" }}>
      <div className="px-3 pt-2 pb-1.5 text-[11.5px] font-medium" style={{ color: "rgba(243,244,246,.55)" }}>Setup profile</div>
      {!needle && <div>{profiles.profiles.map((p) => (
        <button key={p.id} onClick={() => { void useProfile(p.id); onClose(); }} aria-selected={profiles.active === p.id} data-testid={`pick-profile-${p.id}`}
          className="w-full px-3 py-[7px] rounded-[8px] flex items-center justify-between gap-2 text-left t hover:bg-white/5">
          <span className="min-w-0">
            <span className="block text-[13.5px] truncate">{p.name}</span>
            <span className="block text-[11px] num mt-0.5" style={{ color: "rgba(243,244,246,.55)" }}>{p.mc} · {p.memoryLabel} · {p.modules.length + p.mods.length} extras</span>
            {/* The active profile explains itself where it is chosen: what selecting it actually does. */}
            {profiles.active === p.id && <span className="block text-[11.5px] mt-1 leading-[1.45]" style={{ color: "rgba(243,244,246,.56)", maxWidth: "34ch" }}>{p.description}</span>}
          </span>
          {profiles.active === p.id ? <Icon n="check" s={14} /> : <span className="w-[14px] shrink-0" />}
        </button>
      ))}</div>}
      {/* The engine preset is a four-way choice, so it is a 2x2 grid: one row less than a list, and the version list
          above it keeps the height it needs. */}
      {!needle && <p className="mt-auto mb-0 px-3 text-[11.5px] leading-[1.5]" style={{ color: "rgba(243,244,246,.42)", maxWidth: "32ch" }}>
        Switching a profile sets the modules, memory and JVM flags the next launch uses.
      </p>}
      {!needle && <div className="mx-1 mt-3 mb-1.5 h-px" style={{ background: "rgba(255,255,255,.06)" }} />}
      {!needle && <div className="px-3 pt-1 pb-1.5 text-[11.5px] font-medium" style={{ color: "rgba(243,244,246,.55)" }}>Engine preset</div>}
      {!needle && <div className="grid grid-cols-2 gap-1 px-1">
        {ENGINE_PRESETS.map((p) => (
          <button key={p.id} role="option" aria-selected={c.prefs.enginePreset === p.id} onClick={() => { setLaunchChoice({ enginePreset: p.id }); onClose(); }}
            className="h-8 px-2.5 rounded-[8px] flex items-center justify-between gap-1 text-[12.5px] t hover:bg-white/5 text-left"
            style={c.prefs.enginePreset === p.id ? { background: "rgba(255,255,255,.06)" } : undefined}>
            <span className="truncate">{SHORT_PRESET[p.id]}</span>{c.prefs.enginePreset === p.id && <Icon n="check" s={12} />}
          </button>
        ))}
      </div>}
      </div>}
    </div>,
    document.body,
  );
}

/** State 1, idle: a Play button and, a clear gap and divider away, the version and profile pill. The two hit areas never overlap. */
export function IdleLaunchBar({ onLaunch }: { onLaunch: () => void }) {
  const c = useClient(), profiles = useProfiles();
  const [open, setOpen] = useState(false);
  const pill = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  // The pill names the setup that will really start: the active profile when there is one, else the engine preset.
  const label = profiles.current?.name ?? SHORT_PRESET[c.prefs.enginePreset] ?? c.prefs.enginePreset;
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
  return <pre ref={ref} tabIndex={0} aria-label={title} data-testid="log-drawer" className="m-0 mt-3 max-h-[132px] w-full overflow-auto rounded-[10px] p-3 text-[11.5px] leading-[1.55] font-mono whitespace-pre-wrap break-words select-text" style={{ background: "#080A0F", color: "#B6C0D0", boxShadow: "0 0 0 1px rgba(255,255,255,.08)" }}>{g.log.length ? g.log.join("\n") : "Waiting for the first message…"}</pre>;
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
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <button onClick={() => { dismissLaunchError(); onRetry(); }} data-testid="repair-retry" className="h-9 px-4 rounded-[10px] text-[13px] font-semibold text-white t press" style={{ background: BLUE }}>Repair &amp; Retry Launch</button>
        <button onClick={() => void copy()} className="h-9 px-4 rounded-[10px] text-[13px] t press hover:bg-white/10" style={{ background: "#171920" }}>{copied ? "Copied" : "Copy Error Log"}</button>
        <button onClick={dismissLaunchError} className="h-9 px-3 rounded-[10px] text-[13px] mute hover:text-white t">Dismiss</button>
      </div>
      {g.log.length > 0 && <LogDrawer title="Launch log" />}
    </div>
  );
}
