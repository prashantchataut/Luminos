import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Modal, Switch } from "../components/ui";
import Arc from "../components/Arc";
import { useAppearance } from "../state/appearance";
import { ITEMS, setCapeFromGame, useLocker } from "../locker/catalog";
import { Icon } from "../components/Icon";
import { LaunchProgressPanel } from "../components/LaunchProgress";
import { setLaunchChoice, toggleMod, useClient } from "../state/client";
import { stopGame, useGame } from "../state/game";
import { isTauri, safeInvoke } from "../lib/tauri-bridge";
import type { Boot } from "../App";
import { launchGame } from "../state/launch";
import { ENGINE_PRESETS } from "../data/launcher";
import { IconPlay, IconRefresh } from "../components/LuminosIcons";


/** What is really on this PC: worlds from saves/ (level.dat + icon.png) and servers from servers.dat. */
type World = { name: string; folder: string; path: string; last_played: number; game_mode: string; hardcore: boolean; version?: string | null; icon?: string | null; source: string; source_dir: string; instance_id?: string | null };
type Server = { name: string; ip: string; icon?: string | null; source: string };
type Local = { worlds: World[]; servers: Server[]; minecraft_dir?: string | null; minecraft_dir_exists?: boolean };
type Target = { label: string; quick?: string; worldPath?: string; instanceId?: string | null };

const EMPTY: Local = { worlds: [], servers: [] };
/** Screenshot-only sample data. It is reachable only with ?demo=1 in a plain browser, never inside the desktop app. */
const DEMO: Local = {
  worlds: [{ name: "Sample world (demo)", folder: "sample", path: "", last_played: 0, game_mode: "Survival", hardcore: false, source: "demo", source_dir: "" }],
  servers: [{ name: "Sample server (demo)", ip: "play.example.net", source: "demo" }],
};
const demoMode = () => !isTauri() && typeof location !== "undefined" && location.search.includes("demo=1");

function ago(ms: number) {
  if (!ms) return "Never played";
  const d = Date.now() - ms, m = Math.round(d / 60000);
  if (m < 2) return "Just now";
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  const days = Math.round(m / 1440);
  return days < 30 ? `${days} day${days === 1 ? "" : "s"} ago` : new Date(ms).toLocaleDateString();
}
// A procedural voxel-biome tile for worlds that have no icon.png yet. Deterministic per name.
function biome(seed: string) {
  let h = 7; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  return `linear-gradient(180deg, hsl(${hue} 55% 38%) 0 46%, hsl(${(hue + 30) % 360} 40% 24%) 46% 100%), repeating-linear-gradient(90deg, rgba(0,0,0,.14) 0 12px, transparent 12px 24px)`;
}

const WorldRow = memo(function WorldRow({ title, sub, tag, icon, seed, onPlay }: { title: string; sub: string; tag: string; icon?: string | null; seed: string; onPlay: () => void }) {
  return (
    <button onClick={onPlay} aria-label={`Play ${title}`} className="group lift w-full h-[58px] pl-2 pr-3 rounded-full flex items-center gap-3 text-left" style={{ background: "var(--surface-2)", boxShadow: "inset 0 1px 0 rgba(255,255,255,.07)" }}>
      <span className="w-[42px] h-[42px] rounded-full overflow-hidden shrink-0" style={icon ? undefined : { background: biome(seed), backgroundBlendMode: "multiply" }}>{icon && <img src={icon} alt="" decoding="async" className="w-full h-full object-cover" style={{ imageRendering: "pixelated" }} />}</span>
      <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold truncate">{title}</span><span className="block text-[11.5px] truncate mute">{tag} · {sub}</span></span>
      <span className="grid place-items-center h-[30px] w-[30px] rounded-full t group-hover:!bg-[var(--accent)]" style={{ background: "rgba(255,255,255,.08)" }}><Icon n="play" s={11} fill /></span>
    </button>
  );
});

const HERO_VERSIONS = ["1.21.4", "1.21.3", "1.21.1", "1.20.4", "1.20.1", "1.8.9"];
const SHORT_PRESET: Record<string, string> = { "Max FPS Engine": "Max FPS", "Competitive PvP": "PvP", "SkyBlock Pro": "SkyBlock", "Vanilla+": "Vanilla+" };

/** Floating launch capsule: version pill (with a curved popover of versions and style tags) + the primary play pill. */
function LaunchCapsule({ onLaunch }: { onLaunch: () => void }) {
  const c = useClient(); const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", f); addEventListener("keydown", k); return () => { removeEventListener("mousedown", f); removeEventListener("keydown", k); };
  }, [open]);
  return (
    <div className="glass rounded-full p-2 pl-2 flex items-center gap-2 relative" data-testid="launch-capsule">
      <div ref={ref} className="relative">
        <button onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} data-testid="home-version" className="h-[52px] pl-5 pr-4 rounded-full flex items-center gap-3 t press hover:bg-white/5">
          <span className="text-left leading-tight"><span className="block text-[11px] mute">Version</span><span className="block text-[14px] font-semibold">{c.prefs.gameVersion}</span></span>
          <span className="tag" style={{ background: "var(--accent-fill)", color: "var(--accent-text)" }}>{SHORT_PRESET[c.prefs.enginePreset] ?? c.prefs.enginePreset}</span>
          <Icon n="chev" s={14} />
        </button>
        {open && (
          <div className="pop glass absolute left-0 bottom-[calc(100%+14px)] z-40 w-[340px] rounded-[24px] p-4 space-y-4" style={{ background: "rgba(24,28,40,.94)" }} role="listbox" aria-label="Minecraft version">
            <div><div className="eyebrow-soft mb-2">Minecraft version</div><div className="flex flex-wrap gap-2">{HERO_VERSIONS.map((v) => <button key={v} role="option" aria-selected={c.prefs.gameVersion === v} onClick={() => setLaunchChoice({ gameVersion: v })} className="pill !h-[34px] num press">{v}</button>)}</div></div>
            <div><div className="eyebrow-soft mb-2">Play style</div><div className="flex flex-wrap gap-2">{ENGINE_PRESETS.map((p) => <button key={p.id} aria-pressed={c.prefs.enginePreset === p.id} onClick={() => setLaunchChoice({ enginePreset: p.id })} className="pill !h-[34px] press">{SHORT_PRESET[p.id]}</button>)}</div></div>
          </div>
        )}
      </div>
      <button onClick={onLaunch} data-testid="home-launch" className="h-[52px] pl-6 pr-7 text-white text-[15px] font-semibold flex items-center gap-2.5 t press"><IconPlay size={16} />Play Minecraft {c.prefs.gameVersion}</button>
    </div>
  );
}

/** The red button shown while Minecraft is starting or running. Kills the game and restores Launch Game at once. */
export function StopGameButton({ compact = false }: { compact?: boolean }) {
  const g = useGame();
  if (g.status === "idle") return null;
  const running = g.status === "running";
  return (
    <button onClick={() => void stopGame()} aria-label={running ? "Quit Game: close Minecraft now" : "Cancel launch"}
      className={`${compact ? "h-9 px-4 text-[12.5px] w-full justify-center" : "h-[52px] px-6 text-[14px]"} rounded-full bg-[#EF4444] hover:bg-[#DC2626] text-white font-semibold flex items-center gap-2 t press`}>
      <span aria-hidden className="block w-[10px] h-[10px] rounded-[2px] bg-white" />{running ? "Quit Game" : "Cancel"}
    </button>
  );
}

export default function Home({ boot, go }: { boot: Boot; go: (r: string) => void }) {
  const c = useClient(), g = useGame(), ap = useAppearance(), locker = useLocker();
  const [host, setHost] = useState(false), [addOpen, setAddOpen] = useState(false), [toast, setToast] = useState("");
  const [local, setLocal] = useState<Local>(EMPTY), [scanned, setScanned] = useState(false), [scanning, setScanning] = useState(false);
  const [sName, setSName] = useState(""), [sIp, setSIp] = useState(""), [sErr, setSErr] = useState("");

  const refresh = useCallback(async () => {
    setScanning(true);
    if (demoMode()) { setLocal(DEMO); setScanned(true); setScanning(false); return; }
    const r = await safeInvoke<Local | null>("scan_local_worlds_and_servers", {}, null, 8000);
    setLocal(r ?? EMPTY); setScanned(true); setScanning(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { if (g.status === "idle") void refresh(); }, [g.status === "idle"]); // a session may have created worlds
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 4200); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { if (g.message) setToast(g.message); }, [g.msgSeq]);

  const launch = async (t?: Target) => { if (g.status !== "idle") return; await launchGame(boot.instances, t, setToast); };
  const playWorld = (w: World) => void launch({ label: w.name, quick: `world:${w.folder}`, instanceId: w.instance_id ?? undefined, worldPath: w.instance_id ? undefined : w.path });
  const playServer = (s: Server) => void launch({ label: s.name, quick: s.ip });
  const addServer = async () => {
    setSErr("");
    if (!sIp.trim()) { setSErr("Enter a server address, for example play.example.net."); return; }
    if (!isTauri()) { setSErr("Saving a server writes servers.dat, which the desktop app does it."); return; }
    const r = await safeInvoke<boolean | "__failed__">("add_saved_server", { name: sName, ip: sIp }, "__failed__");
    if (r === "__failed__") { setSErr("Could not save it. Launch Minecraft once so its folder exists, then try again."); return; }
    setAddOpen(false); setSName(""); setSIp(""); setToast(r ? "Server saved to servers.dat." : "That server is already in your list."); void refresh();
  };
  const browse = async () => { const r = await safeInvoke<string | "__failed__">("open_minecraft_folder", {}, "__failed__"); if (r === "__failed__") setToast(isTauri() ? "The .minecraft folder does not exist yet. Launch Minecraft once and it will be created." : "Opening folders works in the desktop app."); };

  const running = g.status === "running", preparing = g.status === "preparing";
  const cards = local.worlds.length + local.servers.length;
  const sysGb = Math.max(16, (navigator as any).deviceMemory ? (navigator as any).deviceMemory * 2 : 16);
  const capeOn = !!locker.equipped.cloaks;
  const setup: [string, boolean, (v: boolean) => void][] = [
    ["Fullbright", !!c.on.fullbright, (v) => toggleMod("fullbright", v)],
    ["Keystrokes", !!c.on.keystrokes, (v) => toggleMod("keystrokes", v)],
    ["Zoom", !!c.on.zoom, (v) => toggleMod("zoom", v)],
    ["3D Cape", capeOn, (v) => setCapeFromGame(v ? ITEMS[0]?.id ?? null : null)],
  ];
  return (
    <div className="h-full min-h-0 overflow-y-auto relative">
      <section className="relative h-[55%] min-h-[420px] mx-2.5 mt-2.5" data-testid="hero">
        <div aria-hidden className="absolute inset-0 feather rounded-t-[28px] overflow-hidden"><img src="/art/hero-blue-hour.webp" alt="" className="w-full h-full object-cover" style={{ objectPosition: "62% 38%" }} decoding="async" /></div>
        <div aria-hidden className="absolute inset-0 rounded-t-[28px]" style={{ background: "radial-gradient(90% 120% at 18% 78%, rgba(11,13,17,.92) 0%, rgba(11,13,17,.45) 48%, transparent 78%)" }} />
        <div className="absolute left-9 top-7 glass rounded-full h-9 pl-3 pr-4 flex items-center gap-2.5 text-[12.5px] font-medium" data-testid="status-pill"><span aria-hidden className="w-2 h-2 rounded-full" style={{ background: "var(--ok)", boxShadow: "0 0 10px var(--ok)" }} />Luminos 5.1<span className="mute">·</span>910+ FPS Engine</div>
        <div className="absolute left-9 right-9 bottom-8 flex flex-col gap-5">
          <div className="space-y-4 max-w-[560px]">
            <h1 className="m-0 text-[42px] font-bold leading-[1.08] tracking-tight text-white">Your Minecraft,<br />effortlessly faster.</h1>
            <div className="flex items-center gap-2.5 text-[14px] !mt-5" data-testid="cluster-badge"><span style={{ color: "var(--fg)" }}>Ready to Play · Minecraft {c.prefs.gameVersion}</span><span className="tag" style={{ background: "var(--accent-fill)", color: "var(--accent-text)" }}>Max FPS Boost</span></div>
          </div>
          <div className="flex items-center gap-3">
            {g.status === "idle" && <LaunchCapsule onLaunch={() => void launch()} />}
            {preparing && <div className="w-[320px]"><LaunchProgressPanel /></div>}
            {running && <div className="glass rounded-full p-2 flex items-center gap-3"><span role="status" className="h-[52px] px-6 rounded-full text-[14px] font-semibold flex items-center gap-2.5" style={{ color: "var(--ok)" }}><span aria-hidden className="w-2 h-2 rounded-full bg-current" />Playing now</span><StopGameButton /></div>}
            <div className="flex items-center gap-2 ml-1">{([["Configure Mods", "mods"], ["Edit HUD", "hud"]] as const).map(([l, r]) => <button key={l} onClick={() => go(r)} className="glass h-10 px-5 rounded-full text-[12.5px] font-medium lift">{l}</button>)}</div>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-3 gap-4 px-2.5 pb-5 pt-1 items-stretch" style={{ minHeight: "42%" }} aria-label="Overview">
        <div className="pg-card p-5 flex flex-col gap-3" data-testid="jump-back-in">
          <div className="flex items-center justify-between"><h2 className="m-0 text-[15px] font-semibold">Jump Back In</h2><span className="flex items-center gap-1"><button onClick={() => void refresh()} aria-label="Refresh worlds and servers" className="w-8 h-8 rounded-full grid place-items-center t hover:bg-white/5 mute"><IconRefresh size={16} className={scanning ? "animate-spin" : ""} /></button><button onClick={() => setAddOpen(true)} className="h-8 px-3.5 rounded-full text-[12px] font-medium t hover:bg-white/5" style={{ color: "var(--accent-text)" }}>Add Server</button></span></div>
          {scanned && cards === 0 ? (
            <div className="flex-1 rounded-[20px] relative overflow-hidden flex flex-col justify-end p-4" style={{ background: "linear-gradient(180deg, rgba(91,124,255,.16), rgba(56,189,248,.05) 60%, rgba(26,30,41,0) )" }} data-testid="quickplay-empty">
              <svg aria-hidden viewBox="0 0 300 110" className="absolute inset-x-0 top-0 w-full" preserveAspectRatio="xMidYMin slice"><circle cx="232" cy="34" r="15" fill="#E8ECFF" opacity=".92" /><circle cx="232" cy="34" r="26" fill="none" stroke="var(--accent)" strokeOpacity=".3" strokeWidth="1.5" /><path d="M0 98 C50 66 86 88 130 62 C174 38 214 74 300 54 L300 120 L0 120Z" fill="#0F1220" opacity=".8" /><path d="M0 108 C60 84 110 104 160 86 C210 70 250 96 300 82 L300 120 L0 120Z" fill="#12151E" /></svg>
              <h3 className="m-0 text-[14.5px] font-semibold relative">Your worlds will gather here</h3>
              <p className="m-0 mt-1 text-[12px] leading-relaxed mute relative">Play once and your singleplayer worlds and saved servers appear for one-click return.</p>
              <div className="flex gap-2 mt-3 relative flex-wrap"><button onClick={() => void browse()} className="btn-quiet !h-8 !px-4 !text-[12px]">Open Saves</button><button onClick={() => { void refresh(); setToast("Looked through .minecraft, Prism, Modrinth App and MultiMC."); }} className="btn-quiet !h-8 !px-4 !text-[12px]">Import Worlds</button></div>
            </div>
          ) : (
            <div className="space-y-2 flex-1 overflow-y-auto">
              {local.worlds.slice(0, 3).map((w) => <WorldRow key={w.path || w.folder} title={w.name} sub={`${w.game_mode}${w.hardcore ? " · Hardcore" : ""} · ${ago(w.last_played)}`} tag="World" icon={w.icon} seed={w.name} onPlay={() => playWorld(w)} />)}
              {local.servers.slice(0, 3).map((s) => <WorldRow key={s.ip} title={s.name} sub={s.ip} tag="Server" icon={s.icon} seed={s.ip} onPlay={() => playServer(s)} />)}
            </div>
          )}
        </div>

        <div className="pg-card p-5 flex flex-col gap-2" data-testid="active-setup">
          <div className="flex items-center justify-between"><h2 className="m-0 text-[15px] font-semibold">Active Setup</h2><button onClick={() => go("mods")} className="h-8 px-3.5 rounded-full text-[12px] font-medium t hover:bg-white/5" style={{ color: "var(--accent-text)" }}>All mods</button></div>
          <div className="flex-1 flex flex-col justify-around">
            {setup.map(([l, on, set]) => <div key={l} className="flex items-center justify-between h-[44px] px-4 rounded-full" style={{ background: on ? "var(--accent-fill)" : "rgba(255,255,255,.03)", transition: "background-color 300ms var(--spring)" }}><span className="text-[13px] font-medium">{l}</span><Switch on={on} onChange={set} label={l} /></div>)}
          </div>
        </div>

        <div className="pg-card p-5 flex flex-col" data-testid="performance-pulse">
          <div className="flex items-center justify-between"><h2 className="m-0 text-[15px] font-semibold">Performance Pulse</h2><span className="tag" style={{ background: "rgba(52,211,153,.14)", color: "var(--ok)" }}>Java ready</span></div>
          <div className="flex-1 grid place-items-center"><Arc v={ap.ramMb / (sysGb * 1024)} size={190} label={`${Math.round(ap.ramMb / 102.4) / 10} GB`} sub={`reserved of ${sysGb} GB`} /></div>
          <div className="flex items-center justify-center gap-2 flex-wrap"><span className="tag">Up to 910+ FPS</span><span className="tag">27 optimizations on</span></div>
        </div>
      </section>
      {toast && <div role="status" className="pop fixed bottom-6 left-1/2 -translate-x-1/2 min-h-10 py-2 px-5 rounded-full text-[13px] flex items-center z-50 max-w-[80vw] glass">{toast}</div>}
      {host && (
        <Modal title="Host World" onClose={() => setHost(false)} w={440}>
          <p className="m-0 mb-4 text-[13px] leading-relaxed mute">Open one of your worlds to friends on your network. Online invite codes need the Luminos relay, which is not live yet.</p>
          {local.worlds.length === 0 ? <p className="m-0 text-[13px] mute">You have no worlds yet. Create one in Singleplayer first.</p> : (
            <div className="space-y-2">{local.worlds.slice(0, 8).map((w) => <button key={w.path || w.folder} className="w-full h-[52px] px-4 rounded-[10px] flex items-center justify-between text-left card" onClick={() => { setHost(false); playWorld(w); }}><span><span className="block text-[13.5px] font-medium">{w.name}</span><span className="block text-[11.5px] mute">{w.game_mode} • {ago(w.last_played)}</span></span><Icon n="play" s={13} fill /></button>)}</div>
          )}
        </Modal>
      )}
      {addOpen && (
        <Modal title="Add Server" onClose={() => setAddOpen(false)} w={440}>
          <p className="m-0 mb-4 text-[13px] leading-relaxed mute">Saved to your real servers.dat, so it also shows in Minecraft's Multiplayer list.</p>
          <div className="space-y-3">
            <input value={sName} onChange={(e) => setSName(e.target.value)} placeholder="Name (optional)" aria-label="Server name" className="w-full h-[42px] px-4 rounded-[10px] text-[13px] outline-none" style={{ background: "var(--surface-2)", color: "var(--fg)" }} />
            <input value={sIp} onChange={(e) => setSIp(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void addServer()} placeholder="Address, e.g. play.example.net" aria-label="Server address" autoFocus className="w-full h-[42px] px-4 rounded-[10px] text-[13px] outline-none" style={{ background: "var(--surface-2)", color: "var(--fg)" }} />
            {sErr && <div role="alert" className="text-[12.5px]" style={{ color: "var(--bad)" }}>{sErr}</div>}
            <div className="flex justify-end gap-3 pt-1">
              <button onClick={() => setAddOpen(false)} className="h-[40px] px-4 rounded-[10px] text-[13px] card t">Cancel</button>
              <button onClick={() => void addServer()} className="h-[40px] px-5 rounded-[10px] text-[13px] font-semibold text-white t press" style={{ background: "#2B4BFF" }}>Save Server</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
