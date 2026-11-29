import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import DotField from "./DotField";
import Head from "./Head";
import { LuminosMark } from "./LuminosLogo";
import MicrosoftSignIn from "./MicrosoftSignIn";
import TokenDialog from "./TokenDialog";
import { Slider, Switch } from "./ui";
import { addAccount, useAccounts } from "./AccountModal";
import { ACCENTS, BUNDLES, setAppearance, useAppearance, type BundleId } from "../state/appearance";
import { setLaunchChoice, useClient } from "../state/client";
import { MC_VERSIONS } from "../data/launcher";
import { safeInvoke, isTauri } from "../lib/tauri-bridge";
import { skinById, skinSrc, useLocker } from "../locker/catalog";
import {
  IconArrowLeft, IconArrowRight, IconBolt, IconCheck, IconChevronDown, IconCompass, IconCrosshair, IconCube, IconKey,
  MarkDotMinecraft, MarkModrinth, MarkMultiMC, MarkPrism, type IconProps,
} from "./LuminosIcons";

const LANGS: [string, number][] = [["English (US)", 100], ["English (UK)", 100], ["Deutsch", 96], ["Español", 98], ["Français", 95], ["日本語", 92], ["한국어", 90], ["Português", 94], ["हिन्दी", 90], ["नेपाली", 95]];
const TITLES = ["The one client you'll ever need.", "Language and display density", "Sign in to play", "Appearance and motion", "Choose a mod bundle", "Java runtime and memory", "Import worlds and instances", "Ready to launch"];
const BASE_PERF = ["Sodium", "Lithium", "FerriteCore", "ImmediatelyFast", "EntityCulling", "MoreCulling", "ModernFix", "C2ME", "Async Logger"];

type BundleCard = { id: BundleId; Icon: ComponentType<IconProps>; blurb: string; mods: string[]; more?: string };
const BUNDLE_CARDS: BundleCard[] = [
  { id: "max", Icon: IconBolt, blurb: "Rendering, memory and chunk-loading optimizations. Nothing else.", mods: BASE_PERF, more: "+18 native mixin optimizations" },
  { id: "pvp", Icon: IconCrosshair, blurb: "Performance Pack plus input and combat-feedback modules.", mods: ["Performance Pack (27)", "Raw Mouse Input", "1.7 Animations", "Keystrokes", "CPS", "Reach", "ToggleSprint", "Low Fire"] },
  { id: "skyblock", Icon: IconCompass, blurb: "Performance Pack plus navigation and information HUDs.", mods: ["Performance Pack (27)", "Minimap", "Waypoints", "Shulker Tooltip", "Armor HUD", "Potion HUD", "Scrollable Tooltips"], more: "+5 tooltip and HUD tweaks" },
  { id: "vanilla", Icon: IconCube, blurb: "Core rendering and memory optimizations with the vanilla HUD.", mods: ["Core rendering", "Memory optimizations", "Vanilla HUD"], more: "+15 engine optimizations" },
];
const SOURCES: { name: string; note: string; Mark: ComponentType<IconProps> }[] = [
  { name: ".minecraft (Official Launcher)", note: "saves, servers.dat, resourcepacks", Mark: MarkDotMinecraft },
  { name: "Prism Launcher", note: "instances, worlds, servers.dat", Mark: MarkPrism },
  { name: "Modrinth App", note: "profiles, worlds, resourcepacks", Mark: MarkModrinth },
  { name: "MultiMC", note: "instances, worlds, servers.dat", Mark: MarkMultiMC },
];
const RUNTIMES = [
  { n: "Java 21", id: "java-runtime-delta", arch: "64-bit", d: "Minecraft 1.20.5 to 1.21.x" },
  { n: "Java 17", id: "java-runtime-gamma", arch: "64-bit", d: "Minecraft 1.18 to 1.20.4" },
  { n: "Java 8", id: "jre-legacy", arch: "64-bit", d: "Minecraft 1.8.9 to 1.16.5" },
];
const sysGb = () => Math.max(16, (navigator as any).deviceMemory ? (navigator as any).deviceMemory * 2 : 16);
const line = "1px solid var(--line)";

function Panel({ children, className = "", style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return <div className={`rounded-[12px] p-4 ${className}`} style={{ background: "var(--surface)", border: line, ...style }}>{children}</div>;
}
const Eyebrow = ({ children }: { children: ReactNode }) => <div className="eyebrow mb-2">{children}</div>;
const Chip = ({ on, onClick, children, testid, className = "" }: { on: boolean; onClick: () => void; children: ReactNode; testid?: string; className?: string }) => (
  <button data-testid={testid} aria-pressed={on} onClick={onClick} className={`text-left rounded-[12px] p-3.5 t press ${className}`} style={{ background: on ? "var(--accent-fill)" : "var(--surface)", border: `1px solid ${on ? "var(--accent)" : "var(--line)"}` }}>{children}</button>
);
const StatusPill = ({ children }: { children: ReactNode }) => (
  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md" style={{ background: "rgba(52,211,153,.12)", color: "var(--ok)" }}><IconCheck size={16} />{children}</span>
);

/** Live mini launcher: re-renders with the chosen style, accent and density so the pick is visible before it is applied. */
function MiniLauncher({ style, accent, density = "comfortable", w = 340 }: { style: "polyglass" | "classic"; accent: string; density?: string; w?: number }) {
  const pg = style === "polyglass";
  const c = pg ? { bg: "#0E1013", side: "#15171C", card: "#1A1D24", line: "rgba(255,255,255,.07)", r: 10 } : { bg: "#0B0B0C", side: "#1B1B1D", card: "#262629", line: "rgba(255,255,255,.18)", r: 1 };
  const gap = density === "compact" ? 5 : 9;
  return (
    <div style={{ width: 340, height: 214, transform: `scale(${w / 340})`, transformOrigin: "top left" }}>
      <div className="w-[340px] h-[214px] overflow-hidden flex" style={{ background: c.bg, border: `1px solid ${c.line}`, borderRadius: pg ? 14 : 2 }}>
        <div className="w-[74px] p-2 space-y-1.5" style={{ background: c.side, borderRight: `1px solid ${c.line}` }}>
          <div className="h-4 w-10 rounded-sm mb-2" style={{ background: accent }} />
          {[1, 0, 0, 0, 0].map((a, i) => <div key={i} className="h-[14px] rounded-[4px]" style={{ background: a ? accent + "33" : "transparent", borderLeft: a ? `2px solid ${accent}` : "2px solid transparent" }}><div className="h-1 mt-[5px] ml-2 w-8 rounded-full" style={{ background: a ? accent : "#525869" }} /></div>)}
        </div>
        <div className="flex-1 p-3" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gridAutoRows: "min-content", gap }}>
          <div className="col-span-2 h-[58px] relative overflow-hidden" style={{ background: `linear-gradient(120deg, ${accent}40, #0E1013)`, borderRadius: c.r, border: `1px solid ${c.line}` }}><div className="absolute left-3 bottom-2 h-2 w-16 rounded-full" style={{ background: "#E8ECFF" }} /></div>
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-[40px] p-2" style={{ background: c.card, borderRadius: c.r, border: `1px solid ${c.line}` }}><div className="h-1.5 w-10 rounded-full mb-2" style={{ background: "#8B92A8" }} /><div className="h-3 w-7 rounded-full" style={{ background: i % 2 ? "#242832" : accent }} /></div>)}
        </div>
      </div>
    </div>
  );
}

/** Wireframe of list density: same screen, different row height and gap. */
function DensityWire({ compact, accent }: { compact: boolean; accent: string }) {
  const rows = compact ? 6 : 4, h = compact ? 6 : 10, gap = compact ? 2 : 5;
  return (
    <div className="h-[76px] rounded-[8px] overflow-hidden flex" style={{ background: "#0E1013", border: line }}>
      <div className="w-[34px]" style={{ background: "#15171C", borderRight: line }}><div className="mx-2 mt-2 h-2 rounded-sm" style={{ background: accent }} /></div>
      <div className="flex-1 px-2.5 py-2 flex flex-col" style={{ gap }}>
        {Array.from({ length: rows }).map((_, i) => <div key={i} className="flex items-center gap-2 rounded-[3px] px-1.5" style={{ height: h, background: "#1A1D24", border: "1px solid rgba(255,255,255,.06)" }}><div className="h-1 w-8 rounded-full" style={{ background: "#8B92A8" }} /><div className="h-1 flex-1 rounded-full" style={{ background: "#242832" }} /><div className="h-1 w-3 rounded-full" style={{ background: i === 0 ? accent : "#525869" }} /></div>)}
      </div>
    </div>
  );
}

export default function OnboardingWizard({ onClose }: { onClose: () => void }) {
  const ap = useAppearance(), c = useClient(), acc = useAccounts(), locker = useLocker();
  const [step, setStep] = useState(() => {
    const sp = new URLSearchParams(location.search), q = sp.get("onboardingStep") ?? sp.get("wizstep");
    return q ? Math.max(0, Math.min(7, Number(q) - 1 || 0)) : 0;
  });
  const [q, setQ] = useState(""), [tok, setTok] = useState(false), [authTab, setAuthTab] = useState<"ms" | "ely" | "off">("ms"), [nm, setNm] = useState(""), [scan, setScan] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({ [ap.bundle]: true });
  useEffect(() => { document.documentElement.dataset.modal = "1"; return () => { delete document.documentElement.dataset.modal; }; }, []);
  const gb = sysGb(), maxRam = Math.max(2048, Math.floor((gb * 1024 * 0.55) / 256) * 256);
  const ram = Math.min(ap.ramMb, maxRam);
  const cur = acc.current, signed = !!ap.auth || (cur && cur.kind !== "OFFLINE") || (cur && cur.name !== "Player");
  const skin = skinSrc(skinById(locker.skin));
  const finish = () => {
    setAppearance({ seenOnboarding: true, ramMb: ram });
    setLaunchChoice({ enginePreset: BUNDLES[ap.bundle].engine as never });
    void safeInvoke("set_setting", { key: "setup_done", value: true }, null);
    onClose();
  };
  const next = () => (step === 7 ? finish() : setStep(step + 1)), back = () => setStep(Math.max(0, step - 1));
  const validName = /^[A-Za-z0-9_]{3,16}$/.test(nm.trim());
  const doScan = async () => {
    setScan("Scanning...");
    if (!isTauri()) { setScan("Scanning reads folders on your PC, so it runs in the desktop app. Nothing was changed."); return; }
    const r = await safeInvoke<{ worlds: { source: string }[]; servers: { source: string }[] } | null>("scan_local_worlds_and_servers", {}, null, 8000);
    setScan(r ? `Found ${r.worlds.length} world${r.worlds.length === 1 ? "" : "s"} and ${r.servers.length} saved server${r.servers.length === 1 ? "" : "s"}. They appear in Home, Quickplay.` : "Nothing found on this PC yet.");
  };
  const lang = LANGS.filter(([n]) => n.toLowerCase().includes(q.toLowerCase()));
  const bundle = BUNDLES[ap.bundle];
  const muted = { color: "var(--mute)" } as const;

  const left: ReactNode = [
    // 1 Welcome
    <div key="1" className="flex flex-col gap-6">
      <p className="text-[15px] leading-relaxed max-w-[480px]" style={muted}>Open-source Minecraft client shipping 27 performance mods and unified in-game configuration.</p>
      <div className="grid grid-cols-3 gap-3">{[["27", "performance mods"], ["42", "client modules"], ["3", "managed Java runtimes"]].map(([a, b]) => <Panel key={b}><div className="mono text-[24px] font-semibold" style={{ color: "var(--fg)" }}>{a}</div><div className="text-[11.5px] mt-1" style={muted}>{b}</div></Panel>)}</div>
      <p className="text-[12.5px] leading-relaxed max-w-[480px]" style={{ color: "var(--faint)" }}>Eight short steps: language, account, look, mod bundle, Java, import. About a minute. Every choice can be changed later in Preferences.</p>
    </div>,
    // 2 Language + density
    <div key="2" className="space-y-5">
      <div>
        <Eyebrow>Language</Eyebrow>
        <input aria-label="Search languages" placeholder="Search languages" value={q} onChange={(e) => setQ(e.target.value)} className="field !pl-3.5 mb-2.5" />
        <div className="grid grid-cols-2 gap-2" role="listbox" aria-label="Languages">
          {lang.map(([n, p]) => <button key={n} role="option" aria-selected={ap.lang === n} onClick={() => setAppearance({ lang: n })} className="h-[42px] px-3 rounded-[10px] text-left t press" style={{ background: ap.lang === n ? "var(--accent-fill)" : "var(--surface)", border: `1px solid ${ap.lang === n ? "var(--accent)" : "var(--line)"}` }}>
            <div className="flex items-center justify-between"><span className="text-[13px] font-medium">{n}</span><span className="mono text-[10.5px]" style={muted}>{p}%</span></div>
            <div className="h-[3px] rounded-full mt-1" style={{ background: "var(--surface-2)" }}><div className="h-full rounded-full" style={{ width: `${p}%`, background: ap.lang === n ? "var(--accent)" : "var(--faint)" }} /></div>
          </button>)}
          {lang.length === 0 && <div className="col-span-2 text-[13px] py-6 text-center" style={muted}>No language matches "{q}".</div>}
        </div>
      </div>
      <div>
        <Eyebrow>Display density</Eyebrow>
        <div className="grid grid-cols-2 gap-3">
          {([["comfortable", "Comfortable", "Roomy rows, easier to scan"], ["compact", "Compact", "Denser, fits more on screen"]] as const).map(([id, t, d]) => (
            <Chip key={id} on={ap.density === id} onClick={() => setAppearance({ density: id })} testid={`density-${id}`}>
              <DensityWire compact={id === "compact"} accent={ap.accent} />
              <div className="text-[13px] font-semibold mt-2.5">{t}</div><div className="text-[11.5px] mt-0.5" style={muted}>{d}</div>
            </Chip>
          ))}
        </div>
      </div>
    </div>,
    // 3 Account
    <div key="3" className="space-y-3.5">
      <div className="flex gap-2" role="tablist">{([["ms", "Microsoft"], ["ely", "Ely.by"], ["off", "Offline"]] as const).map(([id, l]) => <button key={id} role="tab" aria-selected={authTab === id} className="pill press" onClick={() => setAuthTab(id)}>{l}</button>)}</div>
      {authTab === "ms" && <MicrosoftSignIn onDone={(n) => { addAccount({ id: "ms-" + n, kind: "MICROSOFT", name: n }); setAppearance({ auth: { kind: "microsoft", name: n } }); }} />}
      {authTab !== "ms" && (
        <Panel className="space-y-3"><p className="text-[12.5px] leading-relaxed" style={muted}>{authTab === "off" ? "No sign-in. Works in single player, LAN and offline-mode servers." : "Ely.by launches through authlib-injector. Added by name until the project's OAuth app is registered."}</p>
          <input aria-label="Username" className="field !pl-3.5" placeholder="Username (3-16 letters, numbers, _)" value={nm} onChange={(e) => setNm(e.target.value)} />
          <button className="btn-primary" disabled={!validName} style={{ opacity: validName ? 1 : 0.45 }} onClick={() => { const n = nm.trim(); addAccount(authTab === "off" ? { id: "off-" + n, kind: "OFFLINE", name: n } : { id: "ely-" + n, kind: "ELY.BY", name: n }); setAppearance({ auth: { kind: authTab === "off" ? "offline" : "elyby", name: n } }); }}>{authTab === "off" ? "Play offline" : "Add Ely.by account"}</button></Panel>
      )}
      <button className="inline-flex items-center gap-2 text-[12.5px] t hover:text-white" style={{ color: "var(--accent-hover)" }} data-testid="token-open" onClick={() => setTok(true)}><IconKey size={16} />Use Refresh / Bearer Token</button>
      <p className="text-[11.5px] leading-relaxed" style={{ color: "var(--faint)" }}>Accepts a Minecraft bearer token, an XSTS token, or an official launcher refresh token.</p>
      {tok && <TokenDialog onClose={() => setTok(false)} onDone={(n) => { addAccount({ id: "tk-" + n, kind: "MICROSOFT", name: n }); setAppearance({ auth: { kind: "token", name: n } }); setTok(false); }} />}
    </div>,
    // 4 Appearance
    <div key="4" className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {([["polyglass", "PolyGlass", "Dark indigo surfaces, soft radii"], ["classic", "Minecraft Dark", "Crisp obsidian frame, square corners"]] as const).map(([id, t, d]) => (
          <Chip key={id} on={ap.style === id} onClick={() => setAppearance({ style: id })} testid={`style-${id}`}>
            <div className="h-[160px] overflow-hidden mb-3 rounded-[8px]"><MiniLauncher style={id} accent={ap.accent} w={252} /></div>
            <div className="text-[13px] font-semibold">{t}</div><div className="text-[11px] mt-0.5" style={muted}>{d}</div>
          </Chip>
        ))}
      </div>
      <div><Eyebrow>Accent</Eyebrow><div className="flex gap-2.5">{ACCENTS.map((a) => <button key={a} aria-label={`Accent ${a}`} aria-pressed={ap.accent === a} data-testid={`accent-${a.slice(1)}`} onClick={() => setAppearance({ accent: a })} className="w-9 h-9 rounded-full t press grid place-items-center" style={{ background: a, color: ["#E8ECFF", "#FBBF24"].includes(a) ? "#0E1013" : "#fff", boxShadow: ap.accent === a ? `0 0 0 2px var(--side), 0 0 0 4px ${a}` : "none", border: line }}>{ap.accent === a && <IconCheck size={16} />}</button>)}</div></div>
      <Panel className="space-y-3.5">
        <Eyebrow>Motion</Eyebrow>
        <div className="flex items-center justify-between"><div><div className="text-[13px] font-medium">Interface Animations</div><div className="text-[11.5px]" style={muted}>Transitions, popovers and progress shimmer</div></div><Switch on={ap.animations} onChange={(v) => setAppearance({ animations: v })} label="Interface animations" /></div>
        <div className="flex items-center justify-between"><div><div className="text-[13px] font-medium">Parallax Dot-Field</div><div className="text-[11.5px]" style={muted}>Background dots follow the cursor. Try it on the right.</div></div><Switch on={ap.parallax} onChange={(v) => setAppearance({ parallax: v })} label="Parallax dot-field" /></div>
      </Panel>
    </div>,
    // 5 Bundles
    <div key="5" className="grid grid-cols-2 gap-3 items-start" role="radiogroup" aria-label="Mod bundle">
      {BUNDLE_CARDS.map((b) => {
        const on = ap.bundle === b.id, ex = !!open[b.id], B = BUNDLES[b.id];
        return (
          <div key={b.id} className="rounded-[12px] t" style={{ background: on ? "var(--accent-fill)" : "var(--surface)", border: `1px solid ${on ? "var(--accent)" : "var(--line)"}` }}>
            <button role="radio" aria-checked={on} data-testid={`bundle-${b.id}`} onClick={() => { setAppearance({ bundle: b.id }); setOpen((o) => ({ ...o, [b.id]: true })); }} className="w-full text-left p-3.5 pb-2.5 press">
              <div className="flex items-center justify-between mb-2.5"><span className="w-9 h-9 rounded-[10px] grid place-items-center" style={{ background: "var(--surface-2)", color: on ? "var(--accent-hover)" : "var(--mute)", border: line }}><b.Icon size={20} /></span><span className="mono text-[11px]" style={{ color: on ? "var(--accent-hover)" : "var(--mute)" }}>{B.count} mods</span></div>
              <div className="text-[13px] font-semibold leading-tight">{B.name} <span className="mono font-normal" style={muted}>({B.count} Mods)</span></div>
              <div className="text-[11.5px] leading-snug mt-1" style={muted}>{b.blurb}</div>
            </button>
            <div className="px-3.5 pb-3">
              <button aria-expanded={ex} onClick={() => setOpen((o) => ({ ...o, [b.id]: !o[b.id] }))} className="inline-flex items-center gap-1 text-[11px] t hover:text-white" style={muted}><IconChevronDown size={16} style={{ transform: ex ? "none" : "rotate(-90deg)", transition: "transform .15s" }} />{ex ? "Hide mods" : "Show mods"}</button>
              {ex && <div className="flex flex-wrap gap-1 mt-1.5">{b.mods.map((m) => <span key={m} className="text-[10.5px] px-1.5 py-[3px] rounded-[5px]" style={{ background: "var(--surface-2)", border: line, color: "var(--fg)" }}>{m}</span>)}{b.more && <span className="text-[10.5px] px-1.5 py-[3px] rounded-[5px]" style={{ color: "var(--mute)" }}>{b.more}</span>}</div>}
            </div>
          </div>
        );
      })}
    </div>,
    // 6 Java + memory
    <div key="6" className="space-y-4">
      <div className="rounded-[12px] overflow-hidden" style={{ background: "var(--surface)", border: line }} role="table" aria-label="Managed Java runtimes">
        {RUNTIMES.map((r, i) => (
          <div key={r.id} role="row" className="flex items-center justify-between px-4 h-[58px]" style={{ borderTop: i ? line : "none" }}>
            <div><div className="text-[13.5px] font-semibold">{r.n} <span className="mono text-[11px] font-normal" style={{ color: "var(--faint)" }}>({r.id}{i === 0 ? ` \u00b7 ${r.arch}` : ""})</span></div><div className="text-[11.5px]" style={muted}>{r.d}</div></div>
            <StatusPill>Installed / Auto-Managed</StatusPill>
          </div>
        ))}
      </div>
      <Panel className="space-y-3">
        <div className="flex items-center justify-between"><span className="text-[13px] font-medium">Max heap (-Xmx)</span><span className="mono text-[16px] font-semibold" data-testid="ram-value">{ram.toLocaleString("en-US")} MB</span></div>
        <Slider value={ram} min={1024} max={maxRam} step={256} onChange={(v) => setAppearance({ ramMb: v })} label="Max memory" w={560} />
        <div className="flex items-center justify-between text-[11px]" style={muted}><span className="mono">1,024 MB</span><span className="mono px-2 py-0.5 rounded-md" style={{ background: "var(--accent-fill)", color: "var(--accent-hover)" }}>G1GC / MaxGCPauseMillis=50</span><span className="mono">{maxRam.toLocaleString("en-US")} MB (55% of {gb} GB)</span></div>
      </Panel>
    </div>,
    // 7 Import
    <div key="7" className="space-y-4">
      <div className="grid grid-cols-2 gap-3">{SOURCES.map((s) => <Panel key={s.name} className="flex items-start gap-3"><span className="w-10 h-10 rounded-[10px] grid place-items-center shrink-0" style={{ background: "var(--surface-2)", border: line, color: "var(--accent-hover)" }}><s.Mark size={24} /></span><div className="min-w-0"><div className="text-[13px] font-semibold leading-tight">{s.name}</div><div className="text-[11px] mt-1 leading-snug" style={muted}>{s.note}</div></div></Panel>)}</div>
      <div className="flex items-center gap-3"><button className="btn-primary" onClick={() => void doScan()} data-testid="scan-import">Scan and Import</button><button className="btn-quiet" onClick={next} data-testid="skip-import">Skip Migration</button></div>
      {scan && <div role="status" className="text-[12.5px] leading-snug" style={muted}>{scan}</div>}
    </div>,
    // 8 Summary
    <div key="8" className="space-y-4">
      <Panel className="!p-0 overflow-hidden" style={{ background: "var(--surface)" }}>
        <div className="px-4 py-2.5" style={{ borderBottom: line }}><span className="eyebrow">Configuration</span></div>
        <dl className="mono text-[13px]" data-testid="summary">
          {[["Style", ap.style === "polyglass" ? "PolyGlass" : "Minecraft Dark"], ["Version", `${c.prefs.gameVersion} Fabric`], ["Bundle", bundle.pitch.replace(" Mods", " Mods")], ["Runtime", "Java 21"], ["Heap", `${ram.toLocaleString("en-US")} MB`]].map(([k, v], i) => (
            <div key={k} className="flex items-center justify-between px-4 h-[40px]" style={{ borderTop: i ? line : "none" }}><dt style={muted}>{k}</dt><dd className="m-0" style={{ color: "var(--fg)" }}>{v}</dd></div>
          ))}
        </dl>
      </Panel>
      <div><Eyebrow>Game version</Eyebrow><div className="flex flex-wrap gap-2">{MC_VERSIONS.slice(0, 4).map((v) => <button key={v.id} aria-pressed={c.prefs.gameVersion === v.id} onClick={() => setLaunchChoice({ gameVersion: v.id })} className="pill mono press">{v.id}</button>)}</div></div>
      <button onClick={finish} data-testid="finish" className="h-[46px] px-6 rounded-[10px] text-[14px] font-semibold t press hover:brightness-110 inline-flex items-center gap-2" style={{ background: "var(--accent)", color: "var(--accent-fg)" }}>Finish & Open Luminos<IconArrowRight size={16} /></button>
    </div>,
  ][step];

  const maxCount = 38;
  const right: ReactNode = [
    <div key="1" className="flex flex-col items-center gap-6"><LuminosMark size={112} />
      <div className="w-[440px] h-[200px] rounded-[14px] overflow-hidden relative" style={{ border: line }}><img src="/art/hero-blue-hour.webp" alt="Luminos artwork preview" className="w-full h-full object-cover" /><div className="absolute inset-0" style={{ background: "linear-gradient(0deg, rgba(14,16,19,.75), transparent 55%)" }} /><span className="absolute left-4 bottom-3 mono text-[11px]" style={{ color: "var(--fg)" }}>Luminos Client 5.0.0</span></div></div>,
    <div key="2" className="flex flex-col items-center gap-5"><div style={{ width: 340, height: 214 }}><MiniLauncher style={ap.style} accent={ap.accent} density={ap.density} /></div><div className="mono text-[12px]" style={muted}>{ap.lang} / {ap.density} density</div></div>,
    <div key="3" className="flex flex-col items-center gap-3 w-[300px]" data-testid="profile-card">
      <Panel className="w-full flex flex-col items-center gap-3 !py-6"><Head src={skin} size={112} radius={16} />
        <div className="text-[18px] font-semibold" data-testid="auth-name">{signed && cur ? cur.name : "Not signed in"}</div>
        {signed && cur ? <StatusPill>{ap.auth?.kind === "token" ? "Token" : cur.kind === "MICROSOFT" ? "Microsoft" : cur.kind === "ELY.BY" ? "Ely.by" : "Offline"} / signed in</StatusPill> : <div className="text-[12px]" style={muted}>Pick a way to sign in on the left</div>}
        {signed && cur && <button className="btn-quiet !h-9" data-testid="switch-account" onClick={() => setAppearance({ auth: null })}>Wrong Account</button>}
      </Panel></div>,
    <div key="4" className="flex flex-col items-center gap-5"><div style={{ width: 408, height: 257 }}><MiniLauncher style={ap.style} accent={ap.accent} density={ap.density} w={408} /></div><div className="text-[12px]" style={muted}>{ap.parallax ? "Move your cursor: the dots follow" : "Parallax is off: the dots stay still"}</div></div>,
    <div key="5" className="w-[400px] space-y-3.5"><Eyebrow>Mods per bundle</Eyebrow>{BUNDLE_CARDS.map((b) => { const n = BUNDLES[b.id].count, on = ap.bundle === b.id; return <div key={b.id} className="space-y-1.5"><div className="flex justify-between text-[12px]"><span style={{ color: on ? "var(--fg)" : "var(--mute)" }}>{BUNDLES[b.id].name}</span><span className="mono" style={{ color: on ? "var(--fg)" : "var(--faint)" }}>{n}</span></div><div className="h-2 rounded-full" style={{ background: "var(--surface-2)" }}><div className="h-full rounded-full" style={{ width: `${(n / maxCount) * 100}%`, background: on ? "var(--accent)" : "var(--faint)", transition: "width .3s" }} /></div></div>; })}<div className="text-[11px] leading-snug pt-2" style={{ color: "var(--faint)" }}>Every bundle includes the core rendering optimizations. You can add or remove individual mods later under Mods.</div></div>,
    <div key="6" className="w-[400px] space-y-4"><Eyebrow>Memory plan</Eyebrow><div className="h-10 rounded-[10px] overflow-hidden flex" style={{ background: "var(--surface-2)", border: line }}><div className="h-full grid place-items-center text-[11px] mono font-semibold" style={{ width: `${(ram / (gb * 1024)) * 100}%`, background: "var(--accent)", color: "var(--accent-fg)", transition: "width .2s" }}>{Math.round(ram / 1024 * 10) / 10} GB</div></div><div className="flex justify-between mono text-[11px]" style={muted}><span>Luminos heap</span><span>{gb} GB system</span></div></div>,
    <div key="7" className="w-[380px] space-y-2.5"><Eyebrow>Looks for</Eyebrow>{["saves/", "servers.dat", "resourcepacks/", "mods/ and config/"].map((n) => <div key={n} className="h-11 px-4 rounded-[10px] flex items-center justify-between mono text-[12.5px]" style={{ background: "var(--surface)", border: line }}>{n}<span style={{ color: "var(--ok)" }}><IconCheck size={16} /></span></div>)}</div>,
    <div key="8" className="flex flex-col items-center gap-4"><LuminosMark size={88} /><div className="text-[22px] font-semibold">Luminos is ready</div><div className="mono text-[12px]" style={muted}>{c.prefs.gameVersion} / Fabric 0.16.10</div></div>,
  ][step];

  return (
    <div className="fixed left-0 right-0 bottom-0 top-[38px] z-[45] flex flex-col" style={{ background: "var(--bg)" }} role="dialog" aria-modal="true" aria-label="Luminos setup wizard" data-testid="wizard" data-step={step + 1}>
      <div className="flex-1 min-h-0 grid" style={{ gridTemplateColumns: "minmax(460px, 54%) 1fr" }}>
        <section className="min-h-0 overflow-y-auto px-12 pt-8 pb-4 flex flex-col" style={{ background: "var(--side)", borderRight: line }}>
          <div className="eyebrow mb-1.5" data-testid="step-label">Step {step + 1} of 8</div>
          <h1 className="text-[28px] font-semibold leading-tight mb-4" style={{ maxWidth: 520 }}>{TITLES[step]}</h1>
          <div key={step} className="screen shrink-0">{left}</div>
          <div className="mt-auto pt-4"><div className="rounded-[10px] px-4 py-2 flex items-center gap-3 text-[11.5px]" style={{ background: "var(--surface)", border: line, color: "var(--mute)" }} data-testid="picks"><span className="eyebrow !opacity-100">Your picks</span><span className="mono truncate inline-flex items-center gap-1.5">{ap.style === "polyglass" ? "PolyGlass" : "Minecraft Dark"} / <span className="inline-block w-2.5 h-2.5 rounded-[3px]" style={{ background: ap.accent }} />{ap.accent} / {ap.lang} / {bundle.name} / {ram.toLocaleString("en-US")} MB</span></div></div>
        </section>
        <section className="relative min-h-0 overflow-hidden grid place-items-center" style={{ background: "var(--bg)" }} data-testid="wizard-preview">
          <DotField enabled={ap.parallax && ap.animations} />
          <div key={step} className={`screen relative z-10 ${step >= 4 ? "p-6 rounded-[14px]" : ""}`} style={step >= 4 ? { background: "rgba(14,16,19,.9)", border: line } : undefined} data-testid="wizard-right">{right}</div>
        </section>
      </div>
      <footer className="h-[64px] shrink-0 flex items-center gap-6 px-12" style={{ background: "var(--head)", borderTop: line }}>
        <div className="w-[120px]">{step > 0 && <button className="btn-quiet inline-flex items-center gap-1.5" onClick={back} data-testid="wizard-back"><IconArrowLeft size={16} />Back</button>}</div>
        <div className="flex-1 flex flex-col items-center gap-2">
          <div className="w-[320px] h-[3px] rounded-full overflow-hidden" style={{ background: "var(--surface-2)" }} role="progressbar" aria-valuemin={1} aria-valuemax={8} aria-valuenow={step + 1}><div className="h-full rounded-full" style={{ width: `${((step + 1) / 8) * 100}%`, background: "var(--accent)", transition: "width .35s cubic-bezier(.2,.8,.2,1)" }} /></div>
          <div className="flex gap-1.5" data-testid="wizard-dots">{TITLES.map((t, i) => <button key={t} aria-label={`Step ${i + 1}: ${t}`} aria-current={i === step} onClick={() => setStep(i)} className="h-1.5 rounded-full" style={{ width: i === step ? 18 : 6, background: i <= step ? "var(--accent)" : "var(--faint)", opacity: i <= step ? 1 : 0.5, transition: "width .25s" }} />)}</div>
        </div>
        <div className="w-[260px] flex items-center justify-end gap-3">
          {step < 7 && <button className="text-[12.5px] t hover:text-white" style={muted} onClick={finish} data-testid="wizard-skip">Skip setup</button>}
          {step < 7 && <button className="btn-primary" onClick={next} data-testid="wizard-next">{step === 0 ? "Get Started" : "Next"}<IconArrowRight size={16} /></button>}
        </div>
      </footer>
    </div>
  );
}
