import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Modal, Switch } from "../components/ui";
import Arc from "../components/Arc";
import { useAppearance } from "../state/appearance";
import { ITEMS, setCapeFromGame, useLocker } from "../locker/catalog";
import { Icon } from "../components/Icon";
import { LaunchProgressPanel } from "../components/LaunchProgress";
import { toggleMod, useClient } from "../state/client";
import { stopGame, useGame } from "../state/game";
import { isTauri, safeInvoke } from "../lib/tauri-bridge";
import type { Boot } from "../App";
import { launchGame } from "../state/launch";
import { IdleLaunchBar, LaunchErrorBar, RunningBar, LogDrawer } from "../components/LaunchBar";
import { IconPlay } from "../components/LuminosIcons";
import { PreflightStrip } from "../components/Preflight";
import { CrashDoctorCard } from "../components/CrashDoctor";
import { PINNED, fmtPop, quickJoin, refreshServers, useServers } from "../state/servers";
import { knownModules, useProfile, useProfiles } from "../state/profiles";
import { javaFor } from "../state/versions";
import { LuminosMark } from "../components/LuminosLogo";
import { BUNDLES } from "../state/appearance";


/**
 * The live server strip: what the pinned servers answer right now, from this machine's own TCP ping.
 *
 * It is deliberately quiet: a dot, a name, the population and the ping. An offline server says so and its join
 * button becomes a retry, so nothing here ever claims a server is up when the socket said otherwise.
 */
function ServerStrip({ onJoin, go }: { onJoin: (address: string) => void; go: (r: string) => void }) {
  const srv = useServers();
  const g = useGame();
  const pinnedFirst = [...srv.list].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const rows = pinnedFirst.slice(0, 3);
  return (
    <div className="rounded-[14px] p-2.5" data-testid="server-rows" style={{ background: "rgba(10,14,22,.42)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.09)", backdropFilter: "blur(14px)" }}>
      <div className="flex items-center justify-between px-2 pb-1.5">
        <span className="text-[11.5px]" style={{ color: "rgba(243,244,246,.62)" }}>{srv.live ? "Live servers" : "Servers · not checked"}</span>
        <button onClick={() => go("servers")} className="text-[11.5px] t hover:underline" style={{ color: "rgba(243,244,246,.8)" }}>All servers</button>
      </div>
      {rows.map((s) => (
        <div key={s.address} className="flex items-center gap-2.5 h-[34px] px-2 rounded-[9px] t hover:bg-white/6" title={s.motd || s.note}>
          <span aria-hidden className="w-[6px] h-[6px] rounded-full shrink-0" style={{ background: s.state === "online" ? "#63B98C" : "rgba(243,244,246,.35)" }} />
          <span className="text-[12.5px] font-medium truncate flex-1 min-w-0">{s.name}</span>
          {s.state === "online" ? (
            <span className="text-[11.5px] num shrink-0" style={{ color: "rgba(243,244,246,.6)" }}>{fmtPop(s.online)}{s.latency != null ? ` · ${s.latency} ms` : ""}</span>
          ) : s.state === "unchecked" ? (
            <span className="text-[11.5px] shrink-0" style={{ color: "rgba(243,244,246,.5)" }}>{s.why}</span>
          ) : (
            <span className="text-[11.5px] shrink-0" style={{ color: "rgba(243,244,246,.5)" }}>offline</span>
          )}
          <button onClick={() => (s.state !== "offline" ? onJoin(s.address) : void refreshServers())} disabled={g.status !== "idle"} aria-label={s.state !== "offline" ? `Join ${s.name}` : `Retry ${s.name}`} className="grid place-items-center w-[26px] h-[26px] rounded-full shrink-0 t hover:bg-white/12">
            <Icon n={s.state !== "offline" ? "play" : "reset"} s={11} fill={s.state !== "offline"} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Which profile the next launch will use, with a one-click switch that stays inside Home. */
function ProfilePill({ onSwitch }: { onSwitch: () => void }) {
  const profiles = useProfiles();
  const [open, setOpen] = useState(false);
  const p = profiles.current;
  if (!p) return null;
  return (
    <span className="relative inline-flex">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="listbox" data-testid="home-profile" className="h-[30px] pl-2.5 pr-3 rounded-full inline-flex items-center gap-2 t hover:bg-white/10" style={{ background: "rgba(255,255,255,.08)" }}>
        <Icon n="profile" s={14} />
        <span className="text-[12.5px] font-medium">{p.name}</span>
        <span className="text-[11.5px] num" style={{ color: "var(--mute)" }}>{p.mc} · {p.memoryLabel}</span>
        <Icon n="chev" s={11} />
      </button>
      {open && (
        <>
          <span aria-hidden className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div role="listbox" aria-label="Profile" className="pop absolute left-0 top-[38px] z-40 w-[288px] rounded-[12px] p-1.5" style={{ background: "#14161C", boxShadow: "0 0 0 1px var(--line), 0 24px 50px -12px rgba(0,0,0,.8)" }}>
            {profiles.profiles.map((x) => (
              <button key={x.id} role="option" aria-selected={x.id === p.id} onClick={() => { setOpen(false); void useProfile(x.id).then(() => onSwitch()); }} className="w-full h-[38px] px-3 rounded-[8px] flex items-center justify-between gap-2 text-[13px] t hover:bg-white/6">
                <span className="truncate text-left">{x.name}<span className="ml-2 text-[11.5px] num" style={{ color: "var(--mute)" }}>{x.mc}</span></span>
                {x.id === p.id ? <Icon n="check" s={13} /> : <span className="w-[13px] shrink-0" />}
              </button>
            ))}
          </div>
        </>
      )}
    </span>
  );
}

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

const WorldRow = memo(function WorldRow({ title, sub, icon, seed, onPlay }: { title: string; sub: string; icon?: string | null; seed: string; onPlay: () => void }) {
  return (
    <button onClick={onPlay} aria-label={`Play ${title}`} className="group w-[236px] shrink-0 h-[60px] px-2 rounded-[10px] flex items-center gap-3 text-left t hover:bg-white/5">
      <span className="w-[40px] h-[40px] rounded-[8px] overflow-hidden shrink-0" style={icon ? undefined : { background: biome(seed), backgroundBlendMode: "multiply" }}>{icon && <img src={icon} alt="" decoding="async" className="w-full h-full object-cover" style={{ imageRendering: "pixelated" }} />}</span>
      <span className="min-w-0 flex-1"><span className="block text-[14px] font-medium truncate">{title}</span><span className="block text-[12.5px] truncate mute">{sub}</span></span>
      <span className="opacity-0 group-hover:opacity-100 t"><Icon n="play" s={12} fill /></span>
    </button>
  );
});

/** The red button shown while Minecraft is starting or running. Kills the game and restores Launch Game at once. */
export function StopGameButton({ compact = false }: { compact?: boolean }) {
  const g = useGame();
  if (g.status === "idle") return null;
  const running = g.status === "running";
  return (
    <button onClick={() => void stopGame()} aria-label={running ? "Quit Game: close Minecraft now" : "Cancel launch"}
      className={`${compact ? "h-9 px-4 text-[12.5px] w-full justify-center" : "h-[52px] px-6 text-[14px]"} rounded-[12px] bg-[#EF4444] hover:bg-[#DC2626] text-white font-semibold flex items-center gap-2 t press`}>
      <span aria-hidden className="block w-[10px] h-[10px] rounded-[2px] bg-white" />{running ? "Quit Game" : "Cancel"}
    </button>
  );
}

export default function Home({ boot, go }: { boot: Boot; go: (r: string) => void }) {
  const c = useClient(), g = useGame(), ap = useAppearance(), locker = useLocker();
  const profiles = useProfiles();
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
  const bundleCount = BUNDLES[ap.bundle].count;
  // With a profile selected, the line under the title describes THAT profile; otherwise the bundle's module count.
  const activeModules = profiles.current ? knownModules(profiles.current.modules).length : bundleCount;
  const recent = [
    ...local.worlds.slice(0, 4).map((w) => ({ key: w.path || w.folder, title: w.name, sub: `${w.game_mode}${w.hardcore ? ", hardcore" : ""} · ${ago(w.last_played)}`, icon: w.icon, seed: w.name, play: () => playWorld(w) })),
    ...local.servers.slice(0, 4).map((x) => ({ key: x.ip, title: x.name, sub: x.ip, icon: x.icon, seed: x.ip, play: () => playServer(x) })),
  ].slice(0, 5);
  return (
    <div className="h-full min-h-0 relative overflow-hidden" data-testid="hero">
      <div aria-hidden className="hero-art"><img src="/art/hero-blue-hour.webp" alt="" className="w-full h-full object-cover" style={{ objectPosition: "62% 30%" }} decoding="async" /></div>
      <div aria-hidden className="hero-fade" />
      {/* Bottom-aligned while everything fits; when a crash report and the doctor are on screen the column scrolls
          instead of pushing the title under the window's title bar. */}
      <div className={`absolute left-12 right-12 bottom-[176px] ${g.launchError ? "top-[36px] overflow-y-auto overscroll-contain pr-3 pb-6" : ""}`} data-testid="status-pill">
        <div className={g.launchError ? "" : "flex min-h-full flex-col justify-end"}>
        <div className="flex items-center gap-4">
          <LuminosMark size={46} />
          <div>
            <h1 className="m-0 text-[48px] font-semibold leading-[1.05] text-[#F3F4F6]" style={{ letterSpacing: "-0.03em" }} data-testid="cluster-badge">Minecraft {c.prefs.gameVersion}</h1>
          </div>
        </div>
        <p className="m-0 mt-3 text-[15px] mute flex items-center gap-2 flex-wrap" style={{ maxWidth: 620 }}>
          <ProfilePill onSwitch={() => void launch()} />
          <span aria-hidden>·</span><span>{activeModules} modules</span>
          <span aria-hidden>·</span><span>Java {javaFor(c.prefs.gameVersion)}</span>
        </p>
        <div className="mt-7 flex items-center gap-4">
          {g.status === "idle" && !g.launchError && <IdleLaunchBar onLaunch={() => void launch()} />}
          {g.status === "idle" && g.launchError && <LaunchErrorBar onRetry={() => void launch()} />}
          {preparing && <div className="w-[560px] max-w-full"><LaunchProgressPanel /><LogDrawer /></div>}
          {running && <RunningBar />}
          {g.status === "idle" && !g.launchError && <button onClick={() => go("mods")} className="link-quiet h-10 px-2">Configure mods</button>}
        </div>
        {g.status === "idle" && g.launchError && <div className="mt-4 w-[600px] max-w-full" data-testid="home-doctor"><CrashDoctorCard instanceId={boot.instances[0]?.id} onRetry={() => void launch()} /></div>}
        <div className="mt-4"><PreflightStrip /></div>
        </div>
      </div>
      {/* Only while nothing is starting: during a launch the progress bar and the log are the story. */}
      {g.status === "idle" && !g.launchError && (
        <section className="absolute right-12 bottom-[168px] w-[404px]" aria-label="Server status" data-testid="server-strip">
          <ServerStrip onJoin={(addr) => void launch({ label: addr, quick: addr })} go={go} />
        </section>
      )}
      <section className="absolute left-12 right-12 bottom-6 pt-4 hairline" aria-label="Recent worlds and servers" data-testid="jump-back-in">
        {scanned && recent.length === 0 ? (
          <div className="flex items-center gap-2 h-[60px] text-[14px]" data-testid="quickplay-empty">
            <button onClick={() => void browse()} className="link-quiet !text-[14px] hover:underline">Open saves folder</button><span className="mute" aria-hidden>·</span>
            <button onClick={() => { void refresh(); setToast("Looked through .minecraft, Prism, Modrinth App and MultiMC."); }} className="link-quiet !text-[14px] hover:underline">Import instance</button><span className="mute" aria-hidden>·</span>
            <button onClick={() => go("hud")} className="link-quiet !text-[14px] hover:underline">Edit HUD</button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <span className="text-[13px] mute mr-3 shrink-0">Recent</span>
            <div className="flex items-center gap-1 min-w-0 overflow-hidden">{recent.map((r) => <WorldRow key={r.key} title={r.title} sub={r.sub} icon={r.icon} seed={r.seed} onPlay={r.play} />)}</div>
            <button onClick={() => setAddOpen(true)} className="link-quiet ml-auto shrink-0 px-2">Add server</button>
          </div>
        )}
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
