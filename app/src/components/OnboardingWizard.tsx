import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import DotField from "./DotField";
import Head from "./Head";
import Arc from "./Arc";
import { LuminosMark } from "./LuminosLogo";
import MicrosoftSignIn from "./MicrosoftSignIn";
import TokenDialog from "./TokenDialog";
import { addAccount, useAccounts } from "./AccountModal";
import { ACCENTS, BUNDLES, setAppearance, useAppearance, type BundleId } from "../state/appearance";
import { setLaunchChoice, useClient } from "../state/client";
import { safeInvoke, isTauri } from "../lib/tauri-bridge";
import { skinById, skinSrc, useLocker } from "../locker/catalog";
import {
  IconArrowLeft, IconArrowRight, IconBolt, IconCheck, IconCompass, IconCrosshair, IconCube, IconKey,
  MarkDotMinecraft, MarkModrinth, MarkMultiMC, MarkPrism, type IconProps,
} from "./LuminosIcons";

const ART = "/art/hero-blue-hour.webp";
const LANGS = ["English (US)", "English (UK)", "Deutsch", "Español", "Français", "日本語", "한국어", "Português", "हिन्दी", "नेपाली"];
const TITLES = ["Your Minecraft, effortlessly faster.", "Make it feel like yours", "Who's playing?", "Style and atmosphere", "How do you like to play?", "Tuned for your PC", "Bring your worlds along", "Ready to play"];
const SUBS = [
  "Luminos sets up a faster Minecraft in about a minute. Every choice can be changed later.",
  "Pick your language and how roomy the launcher should feel.",
  "Sign in to show your skin and join servers, or just play offline.",
  "Choose the atmosphere and the colour of your launcher.",
  "Pick a starting experience. You can mix and match mods any time.",
  "Luminos picks a smooth amount of memory and sets up Java for you.",
  "Optional. Bring over worlds and servers from other launchers.",
  "Everything is set. Here is what you chose.",
];

type Preset = { id: BundleId; Icon: ComponentType<IconProps>; name: string; line: string; hue: string; stat: string };
const PRESETS: Preset[] = [
  { id: "max", Icon: IconBolt, name: "Maximum FPS", line: "Up to 910+ FPS with 27 rendering and memory optimizations.", hue: "#FBBF24", stat: "27 optimizations" },
  { id: "pvp", Icon: IconCrosshair, name: "Competitive PvP", line: "Zero-latency mouse input, 1.7 animations and a combat HUD.", hue: "#F43F5E", stat: "34 tweaks" },
  { id: "skyblock", Icon: IconCompass, name: "SkyBlock & Survival", line: "Minimap, waypoints, shulker and armor previews.", hue: "#34D399", stat: "38 helpers" },
  { id: "vanilla", Icon: IconCube, name: "Pure Vanilla+", line: "The classic Minecraft look with a silent FPS boost.", hue: "#38BDF8", stat: "18 quiet boosts" },
];
const SOURCES: { name: string; note: string; Mark: ComponentType<IconProps>; on: boolean }[] = [
  { name: "Official Minecraft", note: "Worlds, servers and packs", Mark: MarkDotMinecraft, on: true },
  { name: "Prism Launcher", note: "Instances and worlds", Mark: MarkPrism, on: false },
  { name: "Modrinth App", note: "Profiles and worlds", Mark: MarkModrinth, on: false },
  { name: "MultiMC", note: "Instances and worlds", Mark: MarkMultiMC, on: false },
];
const ORB_NAMES: Record<string, string> = { "#5B7CFF": "Indigo", "#38BDF8": "Sky", "#34D399": "Mint", "#F43F5E": "Rose", "#FBBF24": "Amber", "#A855F7": "Violet" };
const sysGb = () => Math.max(16, (navigator as any).deviceMemory ? (navigator as any).deviceMemory * 2 : 16);
const muted: CSSProperties = { color: "var(--mute)" };

/** A layer that drifts with the pointer. `k` is how far it travels, so stacked layers read as depth. */
const Drift = ({ k, children, className = "", style }: { k: number; children: ReactNode; className?: string; style?: CSSProperties }) => (
  <div className={className} style={{ transform: `translate3d(calc(var(--px, 0) * ${k}px), calc(var(--py, 0) * ${k * 0.7}px), 0)`, transition: "transform 500ms var(--spring)", ...style }}>{children}</div>
);

/** Live miniature launcher: re-renders with the chosen atmosphere, accent and feel so the pick is visible before it is applied. */
function Mini({ atmosphere, accent, compact = false, w = 340 }: { atmosphere: "polyglass" | "classic"; accent: string; compact?: boolean; w?: number }) {
  const pg = atmosphere === "polyglass";
  const c = pg ? { bg: "#0B0D11", side: "#12151E", card: "#1A1E29", glow: accent + "55" } : { bg: "#06070A", side: "#0C0E13", card: "#13151C", glow: accent + "22" };
  const gap = compact ? 5 : 10, ch = compact ? 32 : 44;
  const T = "all 520ms cubic-bezier(0.22, 1, 0.36, 1)";
  return (
    <div style={{ width: w, height: (w * 214) / 340 }}><div style={{ width: 340, height: 214, transform: `scale(${w / 340})`, transformOrigin: "top left" }}>
      <div className="w-[340px] h-[214px] overflow-hidden flex relative" style={{ background: c.bg, borderRadius: 26, boxShadow: "inset 0 1px 0 rgba(255,255,255,.1)" }}>
        {pg && <div aria-hidden className="absolute -top-10 right-0 w-[220px] h-[160px] rounded-full" style={{ background: `radial-gradient(closest-side, ${c.glow}, transparent)` }} />}
        <div className="w-[66px] m-2 p-2 space-y-1.5 relative" style={{ background: c.side, borderRadius: 18 }}>
          <div className="h-3.5 w-8 rounded-full mb-2" style={{ background: accent, transition: T }} />
          {[1, 0, 0, 0].map((a, i) => <div key={i} className="h-[14px] rounded-full" style={{ background: a ? accent + "40" : "transparent", transition: T }}><div className="h-1 mt-[5px] ml-2.5 w-7 rounded-full" style={{ background: a ? accent : "#3a4052" }} /></div>)}
        </div>
        <div className="flex-1 p-2.5 pl-1 relative" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gridAutoRows: "min-content", gap, transition: T }}>
          <div className="col-span-3 relative overflow-hidden" style={{ height: compact ? 62 : 74, background: `linear-gradient(120deg, ${accent}66, #12151E 78%)`, borderRadius: pg ? 18 : 14, transition: T }}><div className="absolute left-3 bottom-3 h-2 w-16 rounded-full bg-white/90" /><div className="absolute left-3 bottom-[22px] h-1.5 w-10 rounded-full bg-white/40" /><div className="absolute right-3 bottom-3 h-4 w-12 rounded-full" style={{ background: accent }} /></div>
          {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="p-2" style={{ height: ch, background: c.card, borderRadius: 14, transition: T, display: compact || i < 3 ? "block" : "none" }}><div className="h-1.5 w-8 rounded-full mb-1.5" style={{ background: "#6b7388" }} />{!compact && <div className="h-2.5 w-6 rounded-full" style={{ background: i % 2 ? "#2a3040" : accent }} />}</div>)}
        </div>
      </div>
      </div>
    </div>
  );
}

/** The moon emblem cropped to a circle, so its dark tile never reads as a square. */
const Moon = ({ size }: { size: number }) => <div className="rounded-full overflow-hidden grid place-items-center" style={{ width: size, height: size, background: "#070B24" }}><div style={{ transform: "scale(1.34)" }}><LuminosMark size={size} /></div></div>;
const Pill = ({ on, onClick, children, testid, role, className = "" }: { on: boolean; onClick: () => void; children: ReactNode; testid?: string; role?: string; className?: string }) => (
  <button data-testid={testid} role={role} aria-pressed={role ? undefined : on} aria-selected={role ? on : undefined} onClick={onClick} className={`pill !h-[38px] !px-4 !text-[13px] press ${className}`}>{children}</button>
);
const Ok = ({ children }: { children: ReactNode }) => <span className="tag" style={{ background: "rgba(52,211,153,.14)", color: "var(--ok)", height: 26, paddingInline: 12 }}><IconCheck size={16} />&nbsp;{children}</span>;

export default function OnboardingWizard({ onClose }: { onClose: () => void }) {
  const ap = useAppearance(), c = useClient(), acc = useAccounts(), locker = useLocker();
  const [step, setStep] = useState(() => {
    const sp = new URLSearchParams(location.search), q = sp.get("onboardingStep") ?? sp.get("wizstep");
    return q ? Math.max(0, Math.min(7, Number(q) - 1 || 0)) : 0;
  });
  const [q, setQ] = useState(""), [tok, setTok] = useState(false), [authTab, setAuthTab] = useState<"ms" | "ely" | "off">("ms"), [nm, setNm] = useState(""), [scan, setScan] = useState("");
  const [src, setSrc] = useState<Record<string, boolean>>(() => Object.fromEntries(SOURCES.map((s) => [s.name, s.on])));
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => { document.documentElement.dataset.modal = "1"; return () => { delete document.documentElement.dataset.modal; }; }, []);
  const onMove = (e: React.PointerEvent) => {
    if (!ap.parallax || !stage.current) return;
    const r = stage.current.getBoundingClientRect(), s = stage.current.style;
    s.setProperty("--px", String(((e.clientX - r.left) / r.width - 0.5) * 2)); s.setProperty("--py", String(((e.clientY - r.top) / r.height - 0.5) * 2));
  };
  const gb = sysGb(), maxRam = Math.min(8192, Math.max(2048, Math.floor((gb * 1024 * 0.55) / 256) * 256));
  const recommended = Math.max(2048, Math.min(maxRam, Math.round((gb * 1024 * 0.25) / 512) * 512));
  const ram = Math.max(2048, Math.min(ap.ramMb, maxRam));
  const cur = acc.current, signed = !!ap.auth || (cur && cur.kind !== "OFFLINE") || (cur && cur.name !== "Player");
  const skin = skinSrc(skinById(locker.skin));
  const preset = PRESETS.find((p) => p.id === ap.bundle)!;
  const finish = () => {
    setAppearance({ seenOnboarding: true, ramMb: ram });
    setLaunchChoice({ enginePreset: BUNDLES[ap.bundle].engine as never });
    void safeInvoke("set_setting", { key: "setup_done", value: true }, null);
    onClose();
  };
  const next = () => (step === 7 ? finish() : setStep(step + 1)), back = () => setStep(Math.max(0, step - 1));
  const validName = /^[A-Za-z0-9_]{3,16}$/.test(nm.trim());
  const doScan = async () => {
    setScan("Looking around...");
    if (!isTauri()) { setScan("Looking through your folders happens in the desktop app. Nothing was changed."); return; }
    const r = await safeInvoke<{ worlds: { source: string }[]; servers: { source: string }[] } | null>("scan_local_worlds_and_servers", {}, null, 8000);
    setScan(r ? `Found ${r.worlds.length} world${r.worlds.length === 1 ? "" : "s"} and ${r.servers.length} saved server${r.servers.length === 1 ? "" : "s"}. They show up on Home under Jump Back In.` : "Nothing found on this PC yet.");
  };
  const lang = LANGS.filter((n) => n.toLowerCase().includes(q.toLowerCase()));
  const compact = ap.density === "compact";
  const styleName = ap.style === "polyglass" ? "PolyGlass Atmosphere" : "Midnight Obsidian";

  const left: ReactNode = [
    // 1 Welcome
    <div key="1" className="flex flex-col gap-6 items-start">
      <div className="flex flex-wrap gap-2"><span className="tag">27 optimizations</span><span className="tag">42 client modules</span><span className="tag">Java 21 set up for you</span></div>
      <p className="m-0 text-[13px] leading-relaxed max-w-[400px]" style={{ color: "var(--faint)" }}>Eight quick steps: language, player, style, play style, memory and worlds.</p>
    </div>,
    // 2 Language + feel
    <div key="2" className="space-y-6">
      <div>
        <input aria-label="Search languages" placeholder="Search languages" value={q} onChange={(e) => setQ(e.target.value)} className="field !pl-5 mb-3 !w-[300px]" />
        <div className="flex flex-wrap gap-2" role="listbox" aria-label="Languages">
          {lang.map((n) => <Pill key={n} role="option" on={ap.lang === n} onClick={() => setAppearance({ lang: n })}>{n}</Pill>)}
          {lang.length === 0 && <div className="text-[13px] py-3" style={muted}>No language matches "{q}".</div>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 max-w-[560px]">
        {([["comfortable", "Spacious & Relaxed", "Roomy and easy on the eyes"], ["compact", "Compact & Crisp", "More on screen at once"]] as const).map(([id, t, d]) => {
          const on = ap.density === id;
          return (
            <button key={id} data-testid={`density-${id}`} aria-pressed={on} onClick={() => setAppearance({ density: id })} className="lift text-left rounded-[22px] p-3.5 relative" style={{ background: on ? "var(--accent-fill)" : "var(--surface)", boxShadow: on ? "inset 0 0 0 1.5px var(--accent), 0 14px 30px -14px var(--accent-soft)" : "var(--spec)" }}>
              <div className="h-[70px] rounded-[16px] overflow-hidden p-2 flex flex-col" style={{ background: "#0B0D11", gap: id === "compact" ? 3 : 6 }}>
                {Array.from({ length: id === "compact" ? 5 : 3 }).map((_, i) => <div key={i} className="rounded-full flex items-center px-2.5 gap-2" style={{ height: id === "compact" ? 9 : 15, background: "#1A1E29" }}><div className="h-1 w-8 rounded-full" style={{ background: "#6b7388" }} /><div className="h-1 flex-1 rounded-full" style={{ background: i === 0 ? ap.accent : "#2a3040" }} /></div>)}
              </div>
              <div className="text-[13.5px] font-semibold mt-3">{t}</div><div className="text-[12px] mt-0.5" style={muted}>{d}</div>
            </button>
          );
        })}
      </div>
    </div>,
    // 3 Player
    <div key="3" className="space-y-5 max-w-[460px]">
      {signed && cur ? (
        <div className="space-y-3"><Ok>Signed in as {cur.name}</Ok><p className="m-0 text-[13px] leading-relaxed" style={muted}>Your skin and cape follow you into the game. You can switch accounts any time from the card on the right or from the sidebar.</p></div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2.5" role="tablist">
            <button role="tab" aria-selected={authTab === "ms"} onClick={() => setAuthTab("ms")} className="btn-primary !h-[46px] !text-[13.5px]" data-testid="auth-microsoft">Continue with Microsoft</button>
            <button role="tab" aria-selected={authTab === "ely"} onClick={() => setAuthTab("ely")} className="btn-quiet !h-[46px]">Ely.by</button>
            <button role="tab" aria-selected={authTab === "off"} onClick={() => setAuthTab("off")} className="btn-quiet !h-[46px]">Play Offline</button>
            <button className="btn-quiet !h-[46px]" data-testid="token-open" onClick={() => setTok(true)}><IconKey size={16} />Use Access Token</button>
          </div>
          {authTab === "ms" && <div className="rounded-[22px] p-4" style={{ background: "var(--surface)", boxShadow: "var(--spec)" }}><MicrosoftSignIn onDone={(n) => { addAccount({ id: "ms-" + n, kind: "MICROSOFT", name: n }); setAppearance({ auth: { kind: "microsoft", name: n } }); }} /></div>}
          {authTab !== "ms" && (
            <div className="rounded-[22px] p-4 space-y-3" style={{ background: "var(--surface)", boxShadow: "var(--spec)" }}>
              <p className="m-0 text-[12.5px] leading-relaxed" style={muted}>{authTab === "off" ? "No sign-in needed. Works in singleplayer, LAN and offline-mode servers." : "Ely.by launches through authlib-injector. Added by name until the project's OAuth app is registered."}</p>
              <input aria-label="Username" className="field !pl-5" placeholder="Username (3-16 letters, numbers, _)" value={nm} onChange={(e) => setNm(e.target.value)} />
              <button className="btn-primary" disabled={!validName} style={{ opacity: validName ? 1 : 0.45 }} onClick={() => { const n = nm.trim(); addAccount(authTab === "off" ? { id: "off-" + n, kind: "OFFLINE", name: n } : { id: "ely-" + n, kind: "ELY.BY", name: n }); setAppearance({ auth: { kind: authTab === "off" ? "offline" : "elyby", name: n } }); }}>{authTab === "off" ? "Play offline" : "Add Ely.by account"}</button>
            </div>
          )}
        </>
      )}
      {tok && <TokenDialog onClose={() => setTok(false)} onDone={(n) => { addAccount({ id: "tk-" + n, kind: "MICROSOFT", name: n }); setAppearance({ auth: { kind: "token", name: n } }); setTok(false); }} />}
    </div>,
    // 4 Style & atmosphere
    <div key="4" className="space-y-5">
      <div className="grid grid-cols-2 gap-3.5 max-w-[600px]">
        {([["polyglass", "PolyGlass Atmosphere", "Frosted layers over a soft indigo glow"], ["classic", "Midnight Obsidian", "Deep, matte and high contrast"]] as const).map(([id, t, d]) => {
          const on = ap.style === id;
          return (
            <button key={id} data-testid={`style-${id}`} aria-pressed={on} onClick={() => setAppearance({ style: id })} className="lift text-left rounded-[22px] p-3 pb-3.5" style={{ background: on ? "var(--accent-fill)" : "var(--surface)", boxShadow: on ? "inset 0 0 0 1.5px var(--accent), 0 16px 34px -14px var(--accent-soft)" : "var(--spec)" }}>
              <div className="h-[150px] rounded-[16px] overflow-hidden relative" style={{ background: id === "polyglass" ? "#0B0D11" : "#06070A" }}><div style={{ position: "absolute", left: "50%", top: 8, marginLeft: -118 }}><Mini atmosphere={id} accent={ap.accent} w={236} compact={compact} /></div></div>
              <div className="text-[13.5px] font-semibold mt-3 px-1">{t}</div><div className="text-[12px] mt-0.5 px-1" style={muted}>{d}</div>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-3.5" role="group" aria-label="Accent colour">
        {ACCENTS.map((a) => <button key={a} className="orb grid place-items-center" aria-label={`${ORB_NAMES[a] ?? a} accent`} aria-pressed={ap.accent === a} data-testid={`accent-${a.slice(1)}`} onClick={() => setAppearance({ accent: a })} style={{ background: `radial-gradient(circle at 35% 30%, color-mix(in srgb, ${a} 70%, #fff), ${a} 62%)`, color: "#fff", outline: ap.accent === a ? `2px solid ${a}` : "2px solid transparent", outlineOffset: 4, boxShadow: ap.accent === a ? `0 0 22px ${a}88, inset 0 2px 3px rgba(255,255,255,.35)` : undefined }}>{ap.accent === a && <IconCheck size={16} />}</button>)}
      </div>
      <div className="flex flex-wrap gap-2.5">
        <button aria-pressed={ap.animations} onClick={() => setAppearance({ animations: !ap.animations })} className="pill !h-[42px] !px-5 !text-[13px] press" data-testid="motion-smooth"><IconBolt size={16} />Smooth Transitions</button>
        <button aria-pressed={ap.parallax} onClick={() => setAppearance({ parallax: !ap.parallax })} className="pill !h-[42px] !px-5 !text-[13px] press" data-testid="motion-parallax"><IconCube size={16} />Interactive Parallax Depth</button>
      </div>
    </div>,
    // 5 Presets
    <div key="5" className="grid grid-cols-2 gap-3.5 max-w-[620px]" role="radiogroup" aria-label="Gameplay experience">
      {PRESETS.map((p) => {
        const on = ap.bundle === p.id;
        return (
          <button key={p.id} role="radio" aria-checked={on} data-testid={`bundle-${p.id}`} onClick={() => setAppearance({ bundle: p.id })} className="lift text-left rounded-[22px] p-4 relative overflow-hidden min-h-[158px] flex flex-col" style={{ background: on ? `linear-gradient(160deg, ${p.hue}26, var(--surface) 70%)` : "var(--surface)", boxShadow: on ? `inset 0 0 0 1.5px ${p.hue}, 0 18px 36px -16px ${p.hue}88` : "var(--spec)" }}>
            <div aria-hidden className="absolute -right-8 -top-8 w-[120px] h-[120px] rounded-full" style={{ background: `radial-gradient(closest-side, ${p.hue}${on ? "55" : "26"}, transparent)`, transition: "all 500ms var(--spring)" }} />
            <span className="w-11 h-11 rounded-full grid place-items-center relative" style={{ background: `linear-gradient(145deg, ${p.hue}, color-mix(in srgb, ${p.hue} 55%, #0b0d11))`, color: "#0B0D11", boxShadow: `inset 0 1px 0 rgba(255,255,255,.4), 0 8px 18px -6px ${p.hue}aa` }}><p.Icon size={24} /></span>
            <div className="text-[14.5px] font-semibold mt-3 relative">{p.name}</div>
            <div className="text-[12px] leading-snug mt-1 relative" style={muted}>{p.line}</div>
          </button>
        );
      })}
    </div>,
    // 6 Performance & memory
    <div key="6" className="space-y-6 max-w-[500px]">
      <div className="flex items-end justify-between"><div><div className="eyebrow-soft">Memory for Minecraft</div><div className="text-[40px] font-bold leading-none mt-1 num" data-testid="ram-value">{Math.round(ram / 102.4) / 10} GB</div></div>{ram === recommended ? <Ok>Recommended for your PC</Ok> : <button className="pill !h-[34px] press" onClick={() => setAppearance({ ramMb: recommended })}>Use recommended ({recommended / 1024} GB)</button>}</div>
      <div>
        <input type="range" className="fluid" aria-label="Memory" min={2048} max={maxRam} step={512} value={ram} style={{ width: "100%", ["--p" as never]: `${((ram - 2048) / (maxRam - 2048)) * 100}%` }} onChange={(e) => setAppearance({ ramMb: Number(e.target.value) })} />
        <div className="flex justify-between text-[12px] mt-1.5 px-1" style={muted}><span>2 GB</span><span>{maxRam / 1024} GB</span></div>
      </div>
      <div className="flex flex-wrap gap-2"><Ok>Java 21 Auto-Configured</Ok><span className="tag" style={{ height: 26 }}>Older versions handled quietly</span></div>
    </div>,
    // 7 Import
    <div key="7" className="space-y-5 max-w-[560px]">
      <div className="grid grid-cols-2 gap-3">
        {SOURCES.map((s) => {
          const on = !!src[s.name];
          return (
            <div key={s.name} className="rounded-[22px] p-4 flex flex-col gap-3" style={{ background: "var(--surface)", boxShadow: "var(--spec)" }}>
              <div className="flex items-center gap-3"><span className="w-11 h-11 rounded-[16px] grid place-items-center shrink-0" style={{ background: "linear-gradient(145deg, var(--accent-fill), rgba(255,255,255,.04))", color: "var(--accent-text)", boxShadow: "inset 0 1px 0 rgba(255,255,255,.12)" }}><s.Mark size={24} /></span><div className="min-w-0"><div className="text-[13.5px] font-semibold leading-tight">{s.name}</div><div className="text-[11.5px] mt-0.5" style={muted}>{s.note}</div></div></div>
              <button aria-pressed={on} onClick={() => setSrc((o) => ({ ...o, [s.name]: !o[s.name] }))} className="pill !h-[34px] !text-[12px] justify-center press">{on ? <><IconCheck size={16} />Import Worlds & Servers</> : "Import Worlds & Servers"}</button>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3"><button className="btn-primary" onClick={() => void doScan()} data-testid="scan-import">Import Selected</button><button className="btn-quiet" onClick={next} data-testid="skip-import">Skip</button></div>
      {scan && <div role="status" className="text-[12.5px] leading-snug" style={muted}>{scan}</div>}
    </div>,
    // 8 Ready
    <div key="8" className="space-y-6" data-testid="summary">
      <div className="flex flex-wrap gap-2"><span className="tag">{styleName}</span><span className="tag">{preset.name}</span><span className="tag">{Math.round(ram / 102.4) / 10} GB memory</span><span className="tag">{ap.lang}</span></div>
      <button onClick={finish} data-testid="finish" className="btn-primary !h-[58px] !px-9 !text-[16px]">Enter Luminos<IconArrowRight size={20} /></button>
    </div>,
  ][step];

  const orbit = (size: number, dur: number, dot = true) => (
    <div aria-hidden className="absolute rounded-full" style={{ width: size, height: size, left: "50%", top: "50%", marginLeft: -size / 2, marginTop: -size / 2, border: "1.5px solid rgba(255,255,255,.07)", animation: ap.animations ? `craft-orbit ${dur}s linear infinite` : undefined }}>{dot && <span className="absolute rounded-full" style={{ width: 9, height: 9, left: "50%", top: -4.5, background: "var(--accent)", boxShadow: "0 0 16px var(--accent)" }} />}</div>
  );
  const Float = ({ children, delay = 0, className = "", style }: { children: ReactNode; delay?: number; className?: string; style?: CSSProperties }) => <div className={className} style={{ animation: ap.animations ? `craft-float 6s ease-in-out ${delay}s infinite` : undefined, ...style }}>{children}</div>;

  const right: ReactNode = [
    <div key="1" className="relative w-[420px] h-[420px] grid place-items-center">
      <Drift k={-10} className="absolute inset-0"><div aria-hidden className="absolute inset-[-20%] rounded-full" style={{ background: "radial-gradient(closest-side, var(--accent-soft), transparent 72%)" }} />{orbit(420, 60)}{orbit(310, 40, false)}{orbit(210, 26)}</Drift>
      <Drift k={18} className="relative"><Float><div className="rounded-full glass p-3"><Moon size={150} /></div></Float></Drift>
    </div>,
    <div key="2" className="relative"><Drift k={14}><Float><div className="relative"><Mini atmosphere={ap.style} accent={ap.accent} compact={compact} w={500} /></div></Float></Drift><div className="text-center text-[13px] mt-[330px] absolute inset-x-0" style={muted}>{ap.lang} · {compact ? "Compact & Crisp" : "Spacious & Relaxed"}</div></div>,
    <div key="3" className="relative w-[360px] h-[470px] grid place-items-center" data-testid="profile-card">
      <Drift k={-12} className="absolute inset-0"><div aria-hidden className="absolute left-1/2 top-[44%] w-[380px] h-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: "radial-gradient(closest-side, var(--accent-soft), transparent 74%)" }} />{orbit(300, 34)}</Drift>
      <Drift k={14} className="relative w-full">
        <Float>
          <div className="glass rounded-[28px] px-8 pt-9 pb-7 flex flex-col items-center gap-4" style={{ transform: "perspective(900px) rotateY(calc(var(--px, 0) * -7deg)) rotateX(calc(var(--py, 0) * 5deg))", transition: "transform 500ms var(--spring)" }}>
            <div className="relative"><div aria-hidden className="absolute inset-[-24px] rounded-full" style={{ background: "radial-gradient(closest-side, var(--accent-soft), transparent)" }} /><div className="relative" style={{ filter: "drop-shadow(0 18px 20px rgba(0,0,0,.5))" }}><Head src={skin} size={132} radius={26} /></div></div>
            <div className="text-[22px] font-semibold" data-testid="auth-name">{signed && cur ? cur.name : "Not signed in yet"}</div>
            {signed && cur ? <Ok>{ap.auth?.kind === "token" ? "Access token" : cur.kind === "MICROSOFT" ? "Microsoft" : cur.kind === "ELY.BY" ? "Ely.by" : "Offline"}</Ok> : <div className="text-[12.5px]" style={muted}>Pick a way to sign in on the left</div>}
            {signed && cur && <button className="btn-quiet !h-9 !text-[12px]" data-testid="switch-account" onClick={() => setAppearance({ auth: null })}>Switch Account</button>}
          </div>
        </Float>
      </Drift>
    </div>,
    <div key="4" className="relative"><Drift k={16}><Float><Mini atmosphere={ap.style} accent={ap.accent} compact={compact} w={560} /></Float></Drift><div className="absolute inset-x-0 text-center text-[13px]" style={{ ...muted, top: 372 }}>{ap.parallax ? "Move your cursor: the dots follow" : "Parallax is off: the dots stay still"}</div></div>,
    <div key="5" className="relative w-[420px] h-[440px] grid place-items-center">
      <Drift k={-10} className="absolute inset-0"><div aria-hidden className="absolute left-1/2 top-1/2 w-[440px] h-[440px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: `radial-gradient(closest-side, ${preset.hue}55, transparent 72%)`, transition: "background 600ms var(--spring)" }} />{orbit(330, 44)}</Drift>
      <Drift k={16} className="relative"><Float><div className="w-[168px] h-[168px] rounded-full grid place-items-center" style={{ background: `linear-gradient(145deg, ${preset.hue}, color-mix(in srgb, ${preset.hue} 50%, #0b0d11))`, color: "#0B0D11", boxShadow: `inset 0 2px 0 rgba(255,255,255,.4), 0 30px 60px -16px ${preset.hue}aa`, transition: "all 600ms var(--spring)" }}><span className="grid" style={{ transform: "scale(3.1)" }}><preset.Icon size={24} /></span></div></Float></Drift>
      <Drift k={26} className="absolute left-1/2 bottom-6 -translate-x-1/2"><div className="glass rounded-full h-11 px-6 flex items-center gap-2.5 text-[13.5px] font-semibold whitespace-nowrap">{preset.name}<span className="tag">{preset.stat}</span></div></Drift>
    </div>,
    <div key="6" className="relative grid place-items-center w-[420px] h-[420px]">
      <Drift k={-10} className="absolute inset-0"><div aria-hidden className="absolute left-1/2 top-1/2 w-[420px] h-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: "radial-gradient(closest-side, var(--accent-soft), transparent 72%)" }} />{orbit(380, 50)}</Drift>
      <Drift k={14} className="relative"><div className="glass rounded-[32px] px-9 pt-8 pb-6"><Arc v={ram / (gb * 1024)} size={300} label={`${Math.round(ram / 102.4) / 10} GB`} sub={`of ${gb} GB in your PC`} /><div className="flex justify-center gap-2 mt-3"><span className="tag">Smooth and steady</span></div></div></Drift>
    </div>,
    <div key="7" className="relative w-[440px] h-[430px]">
      <Drift k={-8} className="absolute inset-0"><div aria-hidden className="absolute left-1/2 top-1/2 w-[440px] h-[440px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: "radial-gradient(closest-side, var(--accent-soft), transparent 72%)" }} /></Drift>
      {[["Worlds", 40, 30, 0, "#34D399"], ["Servers", 232, 96, 0.8, "#38BDF8"], ["Resource packs", 70, 196, 1.6, "#FBBF24"], ["Mods & configs", 214, 290, 2.4, "#A855F7"]].map(([t, x, y, d, col], i) => (
        <Drift key={String(t)} k={12 + i * 6} className="absolute" style={{ left: Number(x), top: Number(y) }}><Float delay={Number(d)}><div className="glass rounded-[22px] pl-3 pr-5 h-[64px] flex items-center gap-3"><span className="w-10 h-10 rounded-full grid place-items-center" style={{ background: `${col}26`, color: String(col) }}><IconCheck size={20} /></span><span className="text-[14px] font-semibold">{t}</span></div></Float></Drift>
      ))}
    </div>,
    <div key="8" className="relative w-[440px]">
      <Drift k={-10} className="absolute inset-0"><div aria-hidden className="absolute left-1/2 top-1/2 w-[560px] h-[560px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: "radial-gradient(closest-side, var(--accent-soft), transparent 70%)" }} />{orbit(470, 48)}</Drift>
      <Drift k={14} className="relative"><Float>
        <div className="relative rounded-[28px] overflow-hidden px-8 pt-8 pb-7 flex flex-col items-center gap-3 text-center" style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,.18), 0 36px 70px -20px var(--accent-soft)", background: "#12151E" }}>
          <div aria-hidden className="absolute inset-0 feather opacity-70"><img src={ART} alt="" className="w-full h-full object-cover" /></div>
          <div aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(180deg, transparent 20%, rgba(18,21,30,.92) 78%)" }} />
          <div className="relative rounded-full glass p-2"><Moon size={84} /></div>
          <div className="relative text-[12.5px] font-medium" style={muted}>Your launcher is ready</div>
          <div className="relative text-[24px] font-bold leading-tight">Minecraft {c.prefs.gameVersion} · {preset.name}</div>
          <div className="relative flex flex-wrap justify-center gap-2 mt-1"><span className="tag">{styleName}</span><span className="tag"><span className="w-2.5 h-2.5 rounded-full mr-1.5" style={{ background: ap.accent }} />{ORB_NAMES[ap.accent] ?? "Custom"}</span></div>
        </div>
      </Float></Drift>
    </div>,
  ][step];

  const heroArt = step === 0;
  const dots = TITLES.map((t, i) => <button key={t} aria-label={`Step ${i + 1}: ${t}`} aria-current={i === step} onClick={() => setStep(i)} className="h-2 rounded-full" style={{ width: i === step ? 26 : 8, background: i <= step ? "var(--accent)" : "rgba(255,255,255,.18)", transition: "all 420ms var(--spring)" }} />);

  return (
    <div className="fixed left-0 right-0 bottom-0 top-[38px] z-[45]" style={{ background: "#0B0D11" }} role="dialog" aria-modal="true" aria-label="Luminos setup" data-testid="wizard" data-step={step + 1}>
      <div ref={stage} onPointerMove={onMove} className="stage absolute inset-3 !rounded-[28px]" style={{ background: "linear-gradient(160deg, #141826 0%, #0F1119 60%, #0D0F16 100%)" }}>
        <div aria-hidden className="absolute inset-0 feather transition-opacity duration-700" style={{ opacity: heroArt ? 0.9 : 0 }}><img src={ART} alt="" className="w-full h-full object-cover" style={{ objectPosition: "70% 30%" }} decoding="async" /></div>
        <div aria-hidden className="absolute inset-0" style={{ background: "radial-gradient(70% 90% at 12% 60%, rgba(13,15,22,.94), rgba(13,15,22,.35) 60%, transparent)" }} />
        <section className="absolute inset-0" data-testid="wizard-preview" style={{ WebkitMaskImage: "linear-gradient(90deg, transparent 0%, transparent 34%, #000 62%)", maskImage: "linear-gradient(90deg, transparent 0%, transparent 34%, #000 62%)" }}><DotField enabled={ap.parallax && ap.animations} className="opacity-60" /></section>
        <div className="relative z-10 h-full grid" style={{ gridTemplateColumns: "minmax(480px, 52%) 1fr" }}>
          <section className="min-h-0 overflow-y-auto pl-14 pr-6 pt-[72px] pb-32 flex flex-col justify-start">
            <div className="tag mb-5 self-start" data-testid="step-label" style={{ background: "var(--accent-fill)", color: "var(--accent-text)" }}>Step {step + 1} of 8</div>
            <h1 className="m-0 font-bold leading-[1.1] tracking-tight mb-3" style={{ fontSize: step === 0 ? 46 : 36, maxWidth: 560 }}>{TITLES[step]}</h1>
            <p className="m-0 mb-7 text-[14.5px] leading-relaxed max-w-[460px]" style={muted}>{SUBS[step]}</p>
            <div key={step} className="screen shrink-0">{left}</div>
          </section>
          <section className="min-h-0 grid place-items-center pb-24 pr-6">
            <div key={step} className="screen relative z-10" data-testid="wizard-right">{right}</div>
          </section>
        </div>
        <footer className="absolute left-1/2 bottom-6 -translate-x-1/2 z-20 glass rounded-full p-2 flex items-center gap-4" style={{ minWidth: 560 }}>
          <div className="w-[104px]">{step > 0 && <button className="btn-quiet !h-[42px] !px-5 inline-flex items-center gap-1.5" onClick={back} data-testid="wizard-back"><IconArrowLeft size={16} />Back</button>}</div>
          <div className="flex-1 flex items-center justify-center gap-1.5" data-testid="wizard-dots" role="progressbar" aria-valuemin={1} aria-valuemax={8} aria-valuenow={step + 1}>{dots}</div>
          <div className="flex items-center justify-end gap-2 min-w-[200px]">
            {step < 7 && <button className="h-[42px] px-4 rounded-full text-[12.5px] t hover:bg-white/5" style={muted} onClick={finish} data-testid="wizard-skip">Skip setup</button>}
            {step < 7 && <button className="btn-primary !h-[44px]" onClick={next} data-testid="wizard-next">{step === 0 ? "Begin Setup" : "Next"}<IconArrowRight size={16} /></button>}
          </div>
        </footer>
      </div>
    </div>
  );
}
