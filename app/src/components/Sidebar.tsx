import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import Head from "./Head";
import LuminosLogo from "./LuminosLogo";
import { setLaunchChoice, useClient } from "../state/client";
import { stopGame, useGame } from "../state/game";
import { ENGINE_PRESETS, PRESET_LABEL } from "../data/launcher";
import { flatVersions, useCatalog } from "../state/versions";
import { STAGES, launchGame } from "../state/launch";
import type { Inst } from "../api";
import { IconPlay, IconCheck, IconChevronDown, IconClose, IconStop } from "./LuminosIcons";

export const NAV: { id: string; label: string; sub: string; icon: string }[] = [
  { id: "home", label: "Home", sub: "Dashboard & Quick Launch", icon: "home" },
  { id: "mods", label: "Mods", sub: "42 Modules + 27 Perf Stack", icon: "sliders" },
  { id: "instances", label: "Instances", sub: "Multi-Version Clusters", icon: "layers" },
  { id: "profiles", label: "Profiles", sub: "Version, memory, modules", icon: "profile" },
  { id: "servers", label: "Servers", sub: "Live status & quick play", icon: "globe" },
  { id: "hud", label: "HUD Studio", sub: "16:9 HUD Layout Editor", icon: "hud" },
  { id: "cosmetics", label: "3D Capes", sub: "Character & HD Capes", icon: "shirt" },
  { id: "preferences", label: "Settings", sub: "Appearance, Java, Updater", icon: "gear" },
];

/** A small anchored popover that closes on outside click / Esc. */
function Pop({ open, onClose, children, w = 276, up = true }: { open: boolean; onClose: () => void; children: ReactNode; w?: number; up?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) onClose(); };
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("mousedown", f); addEventListener("keydown", k);
    return () => { removeEventListener("mousedown", f); removeEventListener("keydown", k); };
  }, [open, onClose]);
  if (!open) return null;
  return <div ref={ref} className="pop absolute left-0 z-40 rounded-[20px] p-2 max-h-[340px] overflow-y-auto glass" style={{ width: w, [up ? "bottom" : "top"]: "calc(100% + 10px)", background: "rgba(24,28,40,.92)" }}>{children}</div>;
}

export function LaunchDock({ instances, version }: { instances: Inst[]; version: string }) {
  const c = useClient(), g = useGame(), cat = useCatalog();
  const [vOpen, setV] = useState(false), [pOpen, setP] = useState(false), [log, setLog] = useState<string[]>([]), [drawer, setDrawer] = useState(false);
  const step = g.progress?.stepIndex ?? 1, pct = Math.max(0, Math.min(100, Math.round(g.progress?.percent ?? 0)));
  useEffect(() => { const l = g.progress?.logLine || g.progress?.detail; if (l) setLog((p) => (p[p.length - 1] === l ? p : [...p.slice(-39), l])); }, [g.progress?.logLine, g.progress?.detail]);
  useEffect(() => { if (g.status === "idle") setLog([]); }, [g.status]);
  const running = g.status === "running", preparing = g.status === "preparing";
  return (
    <div className="space-y-2" data-testid="launch-dock">
      {!preparing && !running && (
        <>
          <div className="relative">
            <button data-testid="version-select" aria-haspopup="listbox" aria-expanded={vOpen} aria-label="Minecraft version" onClick={() => setV(!vOpen)} className="w-full h-[40px] px-4 flex items-center justify-between t press" style={{ background: "var(--surface)", boxShadow: "inset 0 1px 0 rgba(255,255,255,.08)" }}>
              <span className="flex items-baseline gap-2"><span className="text-[12.5px] font-semibold">Minecraft {c.prefs.gameVersion}</span></span><Icon n="chev" s={14} />
            </button>
            <Pop open={vOpen} onClose={() => setV(false)}>
              <ul role="listbox" aria-label="Minecraft version" className="m-0 p-0 list-none">
                {flatVersions(cat).map((v) => (
                  <li key={v.id}><button role="option" aria-selected={v.id === c.prefs.gameVersion} onClick={() => { setLaunchChoice({ gameVersion: v.id }); setV(false); }} className="w-full h-[40px] px-4 rounded-full flex items-center justify-between t hover:bg-white/5">
                    <span className="flex items-baseline gap-3"><span className="text-[13px] font-semibold w-[48px] text-left">{v.id}</span><span className="text-[11px]" style={{ color: "var(--mute)" }}>{v.tag}</span></span>{v.id === c.prefs.gameVersion && <Icon n="check" s={14} />}
                  </button></li>
                ))}
              </ul>
            </Pop>
          </div>
          <button onClick={() => void launchGame(instances)} data-testid="launch-cta" className="w-full h-[46px] text-[13px] font-semibold flex items-center justify-center gap-2 t press" style={{ color: "#fff" }}>
            <IconPlay size={16} />Play Minecraft {c.prefs.gameVersion}
          </button>
        </>
      )}
      {preparing && (
        <div role="status" aria-live="polite" data-testid="launch-progress" className="rounded-[12px] p-3 space-y-2.5" style={{ background: "var(--surface)", border: "1px solid var(--line)" }}>
          <div className="flex items-center justify-between"><span className="text-[11.5px] font-semibold">{step}/6: {STAGES[Math.min(5, step - 1)]}</span><span className="mono text-[11px]" style={{ color: "var(--accent-hover)" }}>{pct}%</span></div>
          <div className="h-[6px] rounded-full overflow-hidden" style={{ background: "var(--surface-2)" }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bar-live transition-[width] duration-300" style={{ width: `${pct}%` }} /></div>
          <ol className="m-0 p-0 list-none space-y-1">
            {STAGES.map((s, i) => (
              <li key={s} className="flex items-center gap-2 text-[10.5px]" style={{ color: i + 1 < step ? "var(--ok)" : i + 1 === step ? "var(--fg)" : "var(--faint)" }}>
                <span className="mono w-4 inline-flex">{i + 1 < step ? <IconCheck size={16} /> : i + 1 === step ? "›" : "·"}</span>{i + 1}/6 {s}
              </li>
            ))}
          </ol>
          <button onClick={() => setDrawer(!drawer)} aria-expanded={drawer} className="text-[10.5px] t hover:text-white" style={{ color: "var(--mute)" }}><span className="inline-flex items-center gap-1"><IconChevronDown size={16} style={{ transform: drawer ? "none" : "rotate(-90deg)" }} />{drawer ? "Hide JVM log" : "Show JVM log"}</span></button>
          {drawer && <pre className="m-0 mono text-[10px] leading-snug h-[84px] overflow-y-auto p-2 rounded-[8px] whitespace-pre-wrap break-all" style={{ background: "var(--bg)", color: "var(--mute)" }}>{log.join("\n") || "Waiting for the first message…"}</pre>}
          <button onClick={() => void stopGame()} className="w-full h-8 rounded-[8px] text-[11.5px] font-semibold t" style={{ color: "var(--mute)", border: "1px solid var(--line)" }}><span className="inline-flex items-center justify-center gap-1.5"><IconClose size={16} />Cancel launch</span></button>
        </div>
      )}
      {running && (
        <div className="space-y-2" role="status">
          <div className="h-[40px] rounded-[10px] px-3 flex items-center gap-2 text-[12px] font-semibold" style={{ background: "rgba(52,211,153,.14)", border: "1px solid rgba(52,211,153,.35)", color: "var(--ok)" }}><span aria-hidden className="w-2 h-2 rounded-full bg-current" />6/6: Game Running{g.pid ? <span className="mono text-[10px] opacity-70">PID {g.pid}</span> : null}</div>
          <button data-testid="quit-game" onClick={() => void stopGame()} className="w-full h-[40px] rounded-[10px] text-[12.5px] font-bold flex items-center justify-center gap-2 t press hover:brightness-110" style={{ background: "var(--bad)", color: "#fff" }}><IconStop size={16} />Quit Game</button>
        </div>
      )}
    </div>
  );
}

export default function Sidebar({ page, go, name, skin, kind, version, instances, onAccount, update }: { update: ReactNode; page: string; go: (r: string) => void; name: string; skin: string; kind: string; version: string; instances: Inst[]; onAccount: () => void }) {
  const [acc, setAcc] = useState(false);
  const badge = kind === "MICROSOFT" ? "Microsoft" : kind === "ELY.BY" ? "Ely.by" : "Offline";
  return (
    <aside aria-label="Navigation" className="island w-[224px] shrink-0 flex flex-col px-3 pt-5 pb-3">
      <div className="px-3 pb-5"><LuminosLogo size={30} /></div>
      <nav className="flex-1 min-h-0 space-y-1.5" aria-label="Primary">
        {NAV.map((n) => (
          <button key={n.id} className="nav-row" aria-current={page === n.id ? "page" : undefined} onClick={() => go(n.id)} data-testid={`nav-${n.id}`} title={n.sub}>
            <Icon n={n.icon} s={18} w={1.75} /><span className="truncate">{n.label}</span>
          </button>
        ))}
      </nav>
      <div className="space-y-3 pt-3">
        {page !== "home" && <LaunchDock instances={instances} version={version} />}
        {update}
        <div className="relative">
          <button onClick={() => setAcc(!acc)} aria-haspopup="menu" aria-expanded={acc} data-testid="account-card" className="w-full h-[54px] px-2.5 flex items-center gap-2.5 text-left t hover:brightness-125">
            <Head src={skin} size={32} radius={8} />
            <span className="min-w-0 flex-1"><span className="block text-[12.5px] font-semibold truncate">{name}</span><span className="block text-[12px] mute">{badge}</span></span>
            <Icon n="chev" s={14} />
          </button>
          <Pop open={acc} onClose={() => setAcc(false)} w={196}>
            <button className="w-full h-9 px-3 rounded-[8px] text-left text-[12.5px] t hover:bg-white/5" onClick={() => { setAcc(false); onAccount(); }}>Switch / Add Account…</button>
            <button className="w-full h-9 px-3 rounded-[8px] text-left text-[12.5px] t hover:bg-white/5" onClick={() => { setAcc(false); go("preferences"); }}>Account Settings</button>
          </Pop>
        </div>
      </div>
    </aside>
  );
}
