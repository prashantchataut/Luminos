import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import DotField from "./DotField";
import Head from "./Head";
import { LuminosMark } from "./LuminosLogo";
import MicrosoftSignIn from "./MicrosoftSignIn";
import TokenDialog from "./TokenDialog";
import { addAccount, useAccounts } from "./AccountModal";
import { ACCENTS, BUNDLES, setAppearance, useAppearance, type BundleId } from "../state/appearance";
import { setLaunchChoice, useClient } from "../state/client";
import { safeInvoke, isTauri } from "../lib/tauri-bridge";
import { skinById, skinSrc, useLocker } from "../locker/catalog";
import { IconBolt, IconCheck, IconCompass, IconCrosshair, IconCube, MarkDotMinecraft, MarkModrinth, MarkPrism, type IconProps } from "./LuminosIcons";

/** Eight calm screens, one question each, on a single centered stage. */
const ART = "/art/hero-blue-hour.webp";
const LANGS = ["English (US)", "English (UK)", "Deutsch", "Español", "Français", "日本語", "한국어", "Português", "हिन्दी", "नेपाली"];
const TITLES = ["The one client you'll ever need.", "Language and layout", "Who's playing?", "Pick a look", "How do you play?", "Memory", "Bring your worlds", "You're all set"];
const SUBS = ["", "Choose a language and how much fits on screen.", "Sign in to wear your skin, or play offline.", "Choose a window style and an accent colour.", "Start with a bundle. Change it any time.", "Luminos picks a smooth amount for your PC.", "Optional. Copy worlds and servers from another launcher.", ""];
const ORB_NAMES: Record<string, string> = { "#2B4BFF": "Blue", "#38BDF8": "Sky", "#10B981": "Green", "#F43F5E": "Rose", "#F3F4F6": "White" };

type Preset = { id: BundleId; Icon: ComponentType<IconProps>; name: string; line: string };
const PRESETS: Preset[] = [
  { id: "max", Icon: IconBolt, name: "Maximum FPS", line: "The smoothest frames on any PC" },
  { id: "pvp", Icon: IconCrosshair, name: "Competitive PvP", line: "Instant input and a combat HUD" },
  { id: "skyblock", Icon: IconCompass, name: "SkyBlock & SMP", line: "Maps, waypoints and item previews" },
  { id: "vanilla", Icon: IconCube, name: "Vanilla+", line: "The classic look, quietly faster" },
];
const SOURCES = [
  { name: ".minecraft", note: "Worlds, servers and packs", Mark: MarkDotMinecraft },
  { name: "Prism Launcher", note: "Instances and worlds", Mark: MarkPrism },
  { name: "Modrinth App", note: "Profiles and worlds", Mark: MarkModrinth },
];
const sysGb = () => Math.max(16, (navigator as any).deviceMemory ? (navigator as any).deviceMemory * 2 : 16);

/** A small, realistic launcher window. Flat colours only; it re-renders with the pick. */
function Mini({ matte, accent, compact = false, w = 320 }: { matte: boolean; accent: string; compact?: boolean; w?: number }) {
  const c = matte ? { bg: "#07080A", side: "#0D0E11", card: "#13151A" } : { bg: "#0C0D10", side: "#111318", card: "#1D2029" };
  const rows = compact ? 6 : 3;
  return (
    <div style={{ width: w, height: w * 0.62 }}><div style={{ width: 320, height: 198, transform: `scale(${w / 320})`, transformOrigin: "top left" }}>
      <div className="w-[320px] h-[198px] overflow-hidden flex rounded-[10px]" style={{ background: c.bg, boxShadow: "0 0 0 1px rgba(255,255,255,.08)" }}>
        <div className="w-[64px] p-2.5 space-y-2" style={{ background: c.side }}>
          <div className="h-3 w-7 rounded-[3px]" style={{ background: accent }} />
          {[1, 0, 0, 0, 0].map((a, i) => <div key={i} className="h-[11px] rounded-[3px] flex items-center" style={{ background: a ? "#1D2029" : "transparent" }}><div className="h-[3px] ml-1.5 w-6 rounded-full" style={{ background: a ? "#F3F4F6" : "#3A3F4E" }} /></div>)}
        </div>
        <div className="flex-1 p-3 flex flex-col" style={{ gap: compact ? 5 : 8 }}>
          <div className="relative rounded-[6px] shrink-0" style={{ height: 64, background: matte ? "#171920" : accent + "33" }}>
            <div className="absolute left-2.5 bottom-2.5 h-[5px] w-16 rounded-full bg-white/85" /><div className="absolute left-2.5 bottom-[20px] h-[4px] w-9 rounded-full bg-white/35" /><div className="absolute right-2.5 bottom-2.5 h-4 w-11 rounded-[4px]" style={{ background: accent }} />
          </div>
          {Array.from({ length: rows }).map((_, i) => <div key={i} className="rounded-[5px] flex items-center px-2 gap-2 shrink-0" style={{ height: compact ? 13 : 24, background: c.card }}><div className="h-[3px] w-10 rounded-full" style={{ background: "#7A8196" }} /><div className="h-[3px] flex-1 rounded-full" style={{ background: "#2A2E3A" }} /><div className="h-[7px] w-3.5 rounded-full" style={{ background: i % 2 ? "#2A2E3A" : accent }} /></div>)}
        </div>
      </div>
    </div></div>
  );
}

export default function OnboardingWizard({ onClose }: { onClose: () => void }) {
  const ap = useAppearance(), acc = useAccounts(), locker = useLocker(), client = useClient();
  const [step, setStep] = useState(() => {
    const sp = new URLSearchParams(location.search), q = sp.get("onboardingStep") ?? sp.get("wizstep");
    return q ? Math.max(0, Math.min(7, Number(q) - 1 || 0)) : 0;
  });
  const [tok, setTok] = useState(false), [msOpen, setMsOpen] = useState(false), [adv, setAdv] = useState(false), [nm, setNm] = useState(""), [scan, setScan] = useState("");
  const [src, setSrc] = useState<Record<string, boolean>>({ ".minecraft": true });
  useEffect(() => { document.documentElement.dataset.modal = "1"; return () => { delete document.documentElement.dataset.modal; }; }, []);
  const gb = sysGb(), maxRam = Math.min(8192, Math.max(2048, Math.floor((gb * 1024 * 0.55) / 256) * 256));
  const recommended = Math.max(2048, Math.min(maxRam, Math.round((gb * 1024 * 0.25) / 512) * 512));
  const ram = Math.max(2048, Math.min(ap.ramMb, maxRam));
  const cur = acc.current, signed = !!ap.auth || (cur && cur.kind !== "OFFLINE") || (cur && cur.name !== "Player");
  const skin = skinSrc(skinById(locker.skin));
  const preset = PRESETS.find((p) => p.id === ap.bundle)!;
  const ramLabel = `${Math.round(ram / 102.4) / 10} GB`;
  const finish = () => {
    setAppearance({ seenOnboarding: true, ramMb: ram });
    setLaunchChoice({ enginePreset: BUNDLES[ap.bundle].engine as never });
    void safeInvoke("set_setting", { key: "setup_done", value: true }, null);
    onClose();
  };
  const next = () => (step === 7 ? finish() : setStep(step + 1)), back = () => setStep(Math.max(0, step - 1));
  const validName = /^[A-Za-z0-9_]{3,16}$/.test(nm.trim());
  const doScan = async () => {
    setScan("Looking around…");
    if (!isTauri()) { setScan("Importing runs in the desktop app. Nothing was changed."); return; }
    const r = await safeInvoke<{ worlds: unknown[]; servers: unknown[] } | null>("scan_local_worlds_and_servers", {}, null, 8000);
    setScan(r ? `Found ${r.worlds.length} worlds and ${r.servers.length} servers. They will show up on Home.` : "Could not look through those folders yet.");
  };
  const Choice = ({ on, onClick, children, testid, role = "option", className = "" }: { on: boolean; onClick: () => void; children: ReactNode; testid?: string; role?: string; className?: string }) => (
    <button data-testid={testid} role={role} aria-selected={role === "option" ? on : undefined} aria-pressed={role === "option" ? undefined : on} aria-checked={role === "radio" ? on : undefined} onClick={onClick}
      className={`text-left rounded-[10px] t ${on ? "" : "hover:bg-white/[.04]"} ${className}`} style={{ background: on ? "#1D2029" : "transparent", boxShadow: on ? "inset 0 0 0 1.5px var(--accent)" : "none" }}>{children}</button>
  );
  const compact = ap.density === "compact";

  const body: ReactNode = [
    null,
    <div key="2" className="space-y-6">
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5" role="listbox" aria-label="Languages">
        {LANGS.map((n) => <Choice key={n} on={ap.lang === n} onClick={() => setAppearance({ lang: n })} className="h-10 px-4 flex items-center justify-between text-[14px]">{n}{ap.lang === n && <IconCheck size={16} />}</Choice>)}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {([["comfortable", "Default"], ["compact", "Compact"]] as const).map(([id, t]) => (
          <Choice key={id} role="radio" on={ap.density === id} testid={`density-${id}`} onClick={() => setAppearance({ density: id })} className="p-3 flex items-center gap-4">
            <Mini matte={false} accent={ap.accent} compact={id === "compact"} w={128} /><span className="text-[14px] font-medium">{t}</span>
          </Choice>
        ))}
      </div>
    </div>,
    <div key="3" className="flex flex-col items-center text-center gap-5 pt-1" data-testid="profile-card">
      {signed && cur ? (
        <>
          <Head src={skin} size={84} radius={16} />
          <div><div className="text-[20px] font-semibold" data-testid="auth-name">{cur.name}</div><div className="text-[14px] mute mt-1">{ap.auth?.kind === "token" ? "Signed in with a token" : cur.kind === "MICROSOFT" ? "Signed in with Microsoft" : cur.kind === "ELY.BY" ? "Signed in with Ely.by" : "Playing offline"}</div></div>
          <button className="link-quiet underline" data-testid="switch-account" onClick={() => setAppearance({ auth: null })}>Use a different account</button>
        </>
      ) : (
        <div className="w-full max-w-[400px] space-y-4">
          <button className="btn-white w-full justify-center !h-[48px]" data-testid="auth-microsoft" onClick={() => setMsOpen(true)}>Sign in with Microsoft</button>
          {msOpen && <div className="text-left rounded-[10px] p-4" style={{ background: "#171920" }}><MicrosoftSignIn onDone={(n) => { addAccount({ id: "ms-" + n, kind: "MICROSOFT", name: n }); setAppearance({ auth: { kind: "microsoft", name: n } }); }} /></div>}
          <div className="flex items-center gap-3 text-[13px] mute"><span className="flex-1 hairline" />or<span className="flex-1 hairline" /></div>
          <div className="flex gap-2">
            <input aria-label="Offline username" className="field !pl-4 flex-1" placeholder="Offline username" value={nm} onChange={(e) => setNm(e.target.value)} />
            <button className="btn-quiet !h-10" disabled={!validName} style={{ opacity: validName ? 1 : 0.45 }} onClick={() => { const n = nm.trim(); addAccount({ id: "off-" + n, kind: "OFFLINE", name: n }); setAppearance({ auth: { kind: "offline", name: n } }); }}>Play offline</button>
          </div>
          <button className="link-quiet" onClick={() => setAdv(!adv)} aria-expanded={adv}>Advanced: Token / Ely.by {adv ? "−" : "+"}</button>
          {adv && <div className="flex gap-2 justify-center"><button className="btn-quiet !h-9" data-testid="token-open" onClick={() => setTok(true)}>Use access token</button><button className="btn-quiet !h-9" disabled={!validName} style={{ opacity: validName ? 1 : 0.45 }} onClick={() => { const n = nm.trim(); addAccount({ id: "ely-" + n, kind: "ELY.BY", name: n }); setAppearance({ auth: { kind: "elyby", name: n } }); }}>Add Ely.by name</button></div>}
        </div>
      )}
      {tok && <TokenDialog onClose={() => setTok(false)} onDone={(n) => { addAccount({ id: "tk-" + n, kind: "MICROSOFT", name: n }); setAppearance({ auth: { kind: "token", name: n } }); setTok(false); }} />}
    </div>,
    <div key="4" className="space-y-7">
      <div className="grid grid-cols-2 gap-5">
        {([["polyglass", "PolyGlass Dark", false], ["classic", "Midnight Matte", true]] as const).map(([id, t, m]) => (
          <button key={id} data-testid={`style-${id}`} aria-pressed={ap.style === id} onClick={() => setAppearance({ style: id })} className="text-left t">
            <div className="rounded-[12px] p-2" style={{ background: "#0C0D10", boxShadow: ap.style === id ? "inset 0 0 0 2px var(--accent)" : "inset 0 0 0 1px rgba(255,255,255,.07)" }}><Mini matte={m} accent={ap.accent} compact={compact} w={290} /></div>
            <div className="text-[14px] font-medium mt-3">{t}</div>
          </button>
        ))}
      </div>
      <div className="flex items-center justify-center gap-4" role="group" aria-label="Accent colour">
        {ACCENTS.map((a) => <button key={a} className="orb" aria-label={`${ORB_NAMES[a] ?? a} accent`} aria-pressed={ap.accent === a} data-testid={`accent-${a.slice(1)}`} onClick={() => setAppearance({ accent: a })} style={{ background: a }} />)}
      </div>
    </div>,
    <div key="5" className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Gameplay bundle">
      {PRESETS.map((p) => (
        <Choice key={p.id} role="radio" on={ap.bundle === p.id} testid={`bundle-${p.id}`} onClick={() => setAppearance({ bundle: p.id })} className="p-5 flex flex-col gap-4 min-h-[142px]">
          <span className="w-10 h-10 rounded-[10px] grid place-items-center" style={{ background: "#1D2029", color: ap.bundle === p.id ? "var(--fg)" : "var(--mute)" }}><p.Icon size={24} /></span>
          <span><span className="block text-[16px] font-semibold" style={{ letterSpacing: "-0.01em" }}>{p.name}</span><span className="block text-[13px] mute mt-1">{p.line}</span></span>
        </Choice>
      ))}
    </div>,
    <div key="6" className="space-y-8 pt-2">
      <div className="flex items-baseline gap-3"><span className="text-[56px] font-semibold leading-none num" style={{ letterSpacing: "-0.03em" }} data-testid="ram-value">{ramLabel}</span>{ram === recommended ? <span className="text-[14px] mute">Recommended</span> : <button className="link-quiet underline" onClick={() => setAppearance({ ramMb: recommended })}>Use recommended ({recommended / 1024} GB)</button>}</div>
      <div>
        <input type="range" className="fluid" aria-label="Memory" min={2048} max={maxRam} step={512} value={ram} style={{ width: "100%", ["--p" as never]: `${((ram - 2048) / (maxRam - 2048)) * 100}%` }} onChange={(e) => setAppearance({ ramMb: Number(e.target.value) })} />
        <div className="flex justify-between text-[13px] mute mt-1"><span>2 GB</span><span>{maxRam / 1024} GB</span></div>
      </div>
      <p className="m-0 text-[13px] mute">Java 21 is installed and managed for you.</p>
    </div>,
    <div key="7" className="space-y-5">
      <div className="divide">
        {SOURCES.map((s) => {
          const on = !!src[s.name];
          return (
            <div key={s.name} className="flex items-center gap-4 py-3.5">
              <span className="w-10 h-10 rounded-[10px] grid place-items-center shrink-0" style={{ background: "#1D2029", color: "var(--mute)" }}><s.Mark size={24} /></span>
              <div className="flex-1 min-w-0"><div className="text-[15px] font-medium">{s.name}</div><div className="text-[13px] mute">{s.note}</div></div>
              <button aria-pressed={on} onClick={() => setSrc((o) => ({ ...o, [s.name]: !o[s.name] }))} className={`h-9 px-4 rounded-[8px] text-[13px] font-medium t ${on ? "" : "btn-quiet"}`} style={on ? { background: "var(--accent)", color: "var(--accent-fg)", boxShadow: "var(--hi)" } : undefined}>{on ? "Selected" : "Import"}</button>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4"><button className="btn-primary" onClick={() => void doScan()} data-testid="scan-import">Import selected</button><button className="link-quiet" onClick={next} data-testid="skip-import">Skip</button>{scan && <span role="status" className="text-[13px] mute">{scan}</span>}</div>
    </div>,
    <div key="8" className="space-y-8" data-testid="summary">
      <div className="rounded-[12px] px-6 py-5 text-[18px] font-medium num" style={{ background: "#171920" }}>Minecraft {client.prefs.gameVersion} · {preset.name} · {ramLabel}</div>
      <button onClick={finish} data-testid="finish" className="btn-white !h-[52px] !px-8 !text-[15px]">Launch Luminos</button>
    </div>,
  ][step];

  return (
    <div className="fixed inset-x-0 bottom-0 top-[38px] z-[60] grid place-items-center overflow-hidden" data-testid="wizard" data-step={step + 1} style={{ background: "#0C0D10" }}>
      <DotField enabled={ap.parallax} />
      <div className="relative w-[780px] max-w-[94vw] rounded-[24px] overflow-hidden" style={{ background: "#13151B", boxShadow: "0 0 0 1px rgba(255,255,255,.06), 0 40px 100px -20px rgba(0,0,0,.85)", maxHeight: "calc(100% - 28px)", overflowY: "auto" }}>
        {step === 0 ? (
          <div>
            <div className="relative h-[270px]"><img src={ART} alt="" className="w-full h-full object-cover" style={{ objectPosition: "60% 35%" }} /><div className="absolute inset-0" style={{ background: "linear-gradient(0deg, #13151B 0%, rgba(19,21,27,0) 70%)" }} /></div>
            <div className="px-12 pb-12 -mt-10 relative">
              <LuminosMark size={56} />
              <h1 className="m-0 mt-5 text-[38px] font-semibold leading-[1.1] text-[#F3F4F6]" style={{ letterSpacing: "-0.03em" }} data-testid="step-label">{TITLES[0]}</h1>
              <p className="m-0 mt-3 text-[16px] mute">Set up in about a minute. Every choice can be changed later.</p>
              <div className="mt-8 flex items-center gap-6"><button className="btn-white !h-[50px] !px-8 !text-[15px]" onClick={next} data-testid="wizard-next">Get Started</button><button className="link-quiet" onClick={finish}>Skip setup</button></div>
            </div>
          </div>
        ) : (
          <div className="p-12 flex flex-col" style={{ minHeight: 540 }}>
            <div className="flex items-start justify-between gap-6">
              <div><h1 className="m-0 text-[28px] font-semibold text-[#F3F4F6]" style={{ letterSpacing: "-0.025em" }} data-testid="step-label">{TITLES[step]}</h1>{SUBS[step] && <p className="m-0 mt-2 text-[15px] mute">{SUBS[step]}</p>}</div>
              {step < 7 && <button className="link-quiet shrink-0 pt-2" onClick={finish}>Skip setup</button>}
            </div>
            <div className="mt-8 flex-1">{body}</div>
            {step < 7 && (
              <div className="mt-8 flex items-center justify-between">
                <button className="link-quiet h-10 px-1" onClick={back}>Back</button>
                <div className="flex gap-1.5" aria-hidden>{Array.from({ length: 8 }).map((_, i) => <span key={i} className="rounded-full" style={{ width: i === step ? 18 : 6, height: 6, background: i === step ? "var(--fg)" : "rgba(255,255,255,.18)", transition: "width 200ms var(--ease)" }} />)}</div>
                <button className="btn-primary !h-[42px] !px-6" onClick={next} data-testid="wizard-next">Continue</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
