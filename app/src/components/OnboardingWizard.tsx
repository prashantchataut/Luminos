import { useEffect, useMemo, useState, type ReactNode } from "react";
import DotField from "./DotField";
import Head from "./Head";
import { LuminosMark } from "./LuminosLogo";
import MicrosoftSignIn from "./MicrosoftSignIn";
import { Modal, Slider, Switch } from "./ui";
import { addAccount, useAccounts } from "./AccountModal";
import { ACCENTS, BUNDLES, setAppearance, useAppearance, type BundleId } from "../state/appearance";
import { setLaunchChoice, useClient } from "../state/client";
import { MC_VERSIONS } from "../data/launcher";
import { safeInvoke, isTauri } from "../lib/tauri-bridge";
import { skinById, skinSrc, useLocker } from "../locker/catalog";

const LANGS: [string, number][] = [["English (US)", 100], ["English (UK)", 100], ["Español", 98], ["Deutsch", 96], ["Français", 95], ["日本語", 92], ["한국어", 90], ["Português", 94], ["हिन्दी", 90], ["नेपाली", 95]];
const TITLES = ["Welcome to Luminos", "Language & Display Density", "Sign in to play", "Appearance & Motion", "Performance Bundle", "Java Runtime & Memory", "Import Worlds & Instances", "You're ready"];
const BUNDLE_CARDS: { id: BundleId; icon: string; count: number; fps: string; desc: string; mods: string }[] = [
  { id: "max", icon: "⚡", count: 27, fps: "up to ~910 FPS", desc: "Sodium, Lithium, FerriteCore, ImmediatelyFast, EntityCulling, MoreCulling, ModernFix, C2ME, Async Logger + Luminos Native Mixins.", mods: "Max FPS Engine (27 Perf Optimizations)" },
  { id: "pvp", icon: "⚔", count: 8, fps: "~620 FPS", desc: "Raw Mouse Input, 1.7 Overflow Animations, Keystrokes, CPS, Reach, ToggleSprint, Low Fire, Hitbox Plus.", mods: "Competitive PvP Pack" },
  { id: "skyblock", icon: "🧭", count: 7, fps: "~480 FPS", desc: "Minimap, Waypoints, Shulker Tooltip, Scrollable Tooltips, Armor & Potion HUDs.", mods: "SkyBlock & SMP Pro" },
  { id: "vanilla", icon: "◻", count: 9, fps: "~540 FPS", desc: "The core FPS engine with a minimal HUD. Nothing else.", mods: "Vanilla+ Clean" },
];
const sysGb = () => Math.max(16, (navigator as any).deviceMemory ? (navigator as any).deviceMemory * 2 : 16);

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) { return <div className={`rounded-[14px] p-4 ${className}`} style={{ background: "var(--surface)", border: "1px solid var(--line)" }}>{children}</div>; }
const Chip = ({ on, onClick, children, testid }: { on: boolean; onClick: () => void; children: ReactNode; testid?: string }) => (
  <button data-testid={testid} aria-pressed={on} onClick={onClick} className="text-left rounded-[12px] p-3.5 t press" style={{ background: on ? "var(--accent-fill)" : "var(--surface)", border: `1px solid ${on ? "var(--accent)" : "var(--line)"}`, boxShadow: on ? "0 0 0 3px var(--accent-soft)" : "none" }}>{children}</button>
);

/** Live mini launcher: re-renders with the chosen style and accent, so the pick is visible before it is applied. */
function MiniLauncher({ style, accent, density = "comfortable" }: { style: "polyglass" | "classic"; accent: string; density?: string }) {
  const pg = style === "polyglass";
  const c = pg ? { bg: "#0E1013", side: "#15171C", card: "#1A1D24", line: "rgba(255,255,255,.07)", r: 10 } : { bg: "#0B0B0C", side: "#1B1B1D", card: "#262629", line: "rgba(255,255,255,.18)", r: 1 };
  const gap = density === "compact" ? 5 : 9;
  return (
    <div className="w-[340px] h-[214px] overflow-hidden flex" style={{ background: c.bg, border: `1px solid ${c.line}`, borderRadius: pg ? 14 : 2, boxShadow: "0 24px 60px rgba(0,0,0,.55)" }}>
      <div className="w-[74px] p-2 space-y-1.5" style={{ background: c.side, borderRight: `1px solid ${c.line}` }}>
        <div className="h-4 w-10 rounded-sm mb-2" style={{ background: accent, opacity: .9 }} />
        {[1, 0, 0, 0, 0].map((a, i) => <div key={i} className="h-[14px] rounded-[4px]" style={{ background: a ? accent + "33" : "transparent", borderLeft: a ? `2px solid ${accent}` : "2px solid transparent" }}><div className="h-1 mt-[5px] ml-2 w-8 rounded-full" style={{ background: a ? accent : "#525869" }} /></div>)}
      </div>
      <div className="flex-1 p-3" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gridAutoRows: "min-content", gap }}>
        <div className="col-span-2 h-[58px] relative overflow-hidden" style={{ background: `linear-gradient(120deg, ${accent}55, #0E1013)`, borderRadius: c.r, border: `1px solid ${c.line}` }}><div className="absolute left-3 bottom-2 h-2 w-16 rounded-full" style={{ background: "#E8ECFF" }} /></div>
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-[40px] p-2" style={{ background: c.card, borderRadius: c.r, border: `1px solid ${c.line}` }}><div className="h-1.5 w-10 rounded-full mb-2" style={{ background: "#8B92A8" }} /><div className="h-3 w-7 rounded-full" style={{ background: i % 2 ? "#242832" : accent }} /></div>)}
      </div>
    </div>
  );
}

function TokenDialog({ onClose, onDone }: { onClose: () => void; onDone: (n: string, kind: string) => void }) {
  const [t, setT] = useState(""), [err, setErr] = useState("");
  const kind = useMemo(() => { const s = t.trim(); if (!s) return ""; if (/^XBL3\.0 x=/i.test(s) || /^x=\d+;/.test(s)) return "XSTS token"; if (/^eyJ[\w-]+\.[\w-]+\.[\w-]*$/.test(s)) return "Minecraft bearer token"; if (/^(M\.|0\.A|1\.A)[\w.!*$-]{20,}/.test(s) || s.length > 60) return "Refresh token"; return "Unrecognised"; }, [t]);
  const submit = () => {
    setErr(""); const s = t.trim();
    if (!kind || kind === "Unrecognised") { setErr("That does not look like a bearer, XSTS or refresh token."); return; }
    let name = "Token Player";
    if (kind === "Minecraft bearer token") {
      try {
        const p = JSON.parse(atob(s.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (p.exp && p.exp * 1000 < Date.now()) { setErr("This bearer token has expired. Sign in again or paste a refresh token."); return; }
        const u = p.profiles?.mc ?? p.sub; if (u) name = "MC-" + String(u).replace(/-/g, "").slice(0, 8);
      } catch { setErr("The bearer token could not be decoded."); return; }
    }
    sessionStorage.setItem("luminos.pending-token", JSON.stringify({ kind, len: s.length })); // length only: the token itself is never persisted by the UI
    onDone(name, kind);
  };
  return (
    <Modal title="Use Refresh / Bearer Token" onClose={onClose} w={520}>
      <p className="m-0 mb-3 text-[13px] leading-relaxed mute">Paste a Minecraft bearer token, an XSTS token or a Microsoft refresh token. The token is not written to disk by the interface; it is checked for shape and expiry here.</p>
      <textarea aria-label="Token" value={t} onChange={(e) => setT(e.target.value)} rows={4} placeholder="eyJ… / XBL3.0 x=… / M.C5…" className="w-full rounded-[10px] p-3 text-[12px] mono outline-none resize-none" style={{ background: "var(--surface)", border: "1px solid var(--line)" }} />
      <div className="mt-2 text-[12px] h-5" style={{ color: kind && kind !== "Unrecognised" ? "var(--ok)" : "var(--mute)" }}>{kind ? `Detected: ${kind}` : "Waiting for a token…"}</div>
      {err && <div role="alert" className="text-[12.5px] mt-1" style={{ color: "var(--bad)" }}>{err}</div>}
      <div className="flex justify-end gap-3 mt-4"><button className="btn-quiet" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={submit}>Use token</button></div>
    </Modal>
  );
}

export default function OnboardingWizard({ onClose }: { onClose: () => void }) {
  const ap = useAppearance(), c = useClient(), acc = useAccounts(), locker = useLocker();
  const [step, setStep] = useState(() => { const q = new URLSearchParams(location.search).get("wizstep"); return q ? Math.max(0, Math.min(7, Number(q) - 1)) : 0; });
  const [q, setQ] = useState(""), [tok, setTok] = useState(false), [authTab, setAuthTab] = useState<"ms" | "ely" | "off">("ms"), [nm, setNm] = useState(""), [scan, setScan] = useState<string>("");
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
    setScan("Scanning…");
    if (!isTauri()) { setScan("Scanning reads folders on your PC, so it runs in the desktop app. Nothing was changed."); return; }
    const r = await safeInvoke<{ worlds: { source: string }[]; servers: { source: string }[] } | null>("scan_local_worlds_and_servers", {}, null, 8000);
    setScan(r ? `Found ${r.worlds.length} world${r.worlds.length === 1 ? "" : "s"} and ${r.servers.length} saved server${r.servers.length === 1 ? "" : "s"}. They appear in Home › Quickplay.` : "Nothing found on this PC yet.");
  };
  const lang = LANGS.filter(([n]) => n.toLowerCase().includes(q.toLowerCase()));

  const left: ReactNode = [
    // 1 Welcome
    <div key="1" className="space-y-5">
      <p className="m-0 text-[15px] leading-relaxed" style={{ color: "var(--mute)" }}>Luminos is a free, open-source client that bundles a performance engine, 42 gameplay modules, a HUD editor and 3D capes. This takes about a minute.</p>
      <div className="grid grid-cols-3 gap-3">{[["27", "perf mods inside"], ["42", "client modules"], ["~910", "FPS peak target"]].map(([a, b]) => <Panel key={b}><div className="mono text-[24px] font-bold" style={{ color: "var(--accent-hover)" }}>{a}</div><div className="text-[11.5px] mt-1" style={{ color: "var(--mute)" }}>{b}</div></Panel>)}</div>
    </div>,
    // 2 Language
    <div key="2" className="space-y-4">
      <input aria-label="Search languages" placeholder="Search languages…" value={q} onChange={(e) => setQ(e.target.value)} className="field !pl-3.5" />
      <div className="grid grid-cols-2 gap-2 max-h-[236px] overflow-y-auto pr-1" role="listbox" aria-label="Languages">
        {lang.map(([n, p]) => <button key={n} role="option" aria-selected={ap.lang === n} onClick={() => setAppearance({ lang: n })} className="h-[44px] px-3 rounded-[10px] flex items-center justify-between t press" style={{ background: ap.lang === n ? "var(--accent-fill)" : "var(--surface)", border: `1px solid ${ap.lang === n ? "var(--accent)" : "var(--line)"}` }}><span className="text-[13px] font-medium">{n}</span><span className="mono text-[10.5px] px-1.5 py-0.5 rounded-md" style={{ background: p === 100 ? "rgba(52,211,153,.15)" : "var(--surface-2)", color: p === 100 ? "var(--ok)" : "var(--mute)" }}>{p}%</span></button>)}
        {lang.length === 0 && <div className="col-span-2 text-[13px] py-6 text-center" style={{ color: "var(--mute)" }}>No language matches “{q}”.</div>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {([["comfortable", "Comfortable", "Roomy cards, easier to read"], ["compact", "Compact", "Denser, fits more on screen"]] as const).map(([id, t, d]) => <Chip key={id} on={ap.density === id} onClick={() => setAppearance({ density: id })} testid={`density-${id}`}><div className="text-[13px] font-semibold">{t}</div><div className="text-[11.5px] mt-0.5" style={{ color: "var(--mute)" }}>{d}</div></Chip>)}
      </div>
    </div>,
    // 3 Sign-in
    <div key="3" className="space-y-3.5">
      {signed && cur ? (
        <Panel className="flex items-center gap-4"><Head src={skin} size={56} radius={12} /><div className="flex-1 min-w-0"><div className="text-[16px] font-semibold truncate" data-testid="auth-name">{cur.name}</div><span className="inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider" style={{ background: "rgba(52,211,153,.15)", color: "var(--ok)" }}>{ap.auth?.kind === "token" ? "Token" : cur.kind === "MICROSOFT" ? "Microsoft" : cur.kind === "ELY.BY" ? "Ely.by" : "Offline"} · signed in</span></div><button className="btn-quiet !h-9" data-testid="switch-account" onClick={() => setAppearance({ auth: null })}>Wrong Account / Switch</button></Panel>
      ) : (
        <>
          <div className="flex gap-2" role="tablist">{([["ms", "Microsoft"], ["ely", "Ely.by"], ["off", "Offline Username"]] as const).map(([id, l]) => <button key={id} role="tab" aria-selected={authTab === id} className="pill press" onClick={() => setAuthTab(id)}>{l}</button>)}</div>
          {authTab === "ms" && <MicrosoftSignIn onDone={(n) => { addAccount({ id: "ms-" + n, kind: "MICROSOFT", name: n }); setAppearance({ auth: { kind: "microsoft", name: n } }); }} />}
          {authTab !== "ms" && (
            <Panel className="space-y-3"><p className="m-0 text-[12.5px] leading-relaxed" style={{ color: "var(--mute)" }}>{authTab === "off" ? "No sign-in. Works in single player, LAN and offline-mode servers." : "Ely.by launches through authlib-injector. Added by name until the project’s OAuth app is registered."}</p>
              <input aria-label="Username" className="field !pl-3.5" placeholder="Username (3–16 letters, numbers, _)" value={nm} onChange={(e) => setNm(e.target.value)} />
              <button className="btn-primary" disabled={!validName} style={{ opacity: validName ? 1 : 0.45 }} onClick={() => { const n = nm.trim(); addAccount(authTab === "off" ? { id: "off-" + n, kind: "OFFLINE", name: n } : { id: "ely-" + n, kind: "ELY.BY", name: n }); setAppearance({ auth: { kind: authTab === "off" ? "offline" : "elyby", name: n } }); }}>{authTab === "off" ? "Play offline" : "Add Ely.by account"}</button></Panel>
          )}
          <button className="text-[12.5px] underline underline-offset-4 t hover:text-white" style={{ color: "var(--accent-hover)" }} data-testid="token-open" onClick={() => setTok(true)}>Use Refresh / Bearer Token</button>
        </>
      )}
      {tok && <TokenDialog onClose={() => setTok(false)} onDone={(n) => { addAccount({ id: "tk-" + n, kind: "MICROSOFT", name: n }); setAppearance({ auth: { kind: "token", name: n } }); setTok(false); }} />}
    </div>,
    // 4 Appearance
    <div key="4" className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {([["polyglass", "Luminos PolyGlass", "Frosted dark indigo, soft radii"], ["classic", "Minecraft Classic Dark", "Pixel-faithful obsidian frame"]] as const).map(([id, t, d]) => <Chip key={id} on={ap.style === id} onClick={() => setAppearance({ style: id })} testid={`style-${id}`}><div className="flex justify-center mb-2.5 overflow-hidden h-[74px]"><div style={{ transform: "scale(.34)", transformOrigin: "top center", height: 214, width: 340 }}><MiniLauncher style={id} accent={ap.accent} /></div></div><div className="text-[13px] font-semibold">{t}</div><div className="text-[11px]" style={{ color: "var(--mute)" }}>{d}</div></Chip>)}
      </div>
      <div><div className="eyebrow mb-2">Accent</div><div className="flex gap-2.5">{ACCENTS.map((a) => <button key={a} aria-label={`Accent ${a}`} aria-pressed={ap.accent === a} data-testid={`accent-${a.slice(1)}`} onClick={() => setAppearance({ accent: a })} className="w-9 h-9 rounded-full t press grid place-items-center" style={{ background: a, boxShadow: ap.accent === a ? `0 0 0 3px var(--bg), 0 0 0 5px ${a}` : "none" }}>{ap.accent === a && <span className="text-white text-[13px] font-bold">✓</span>}</button>)}</div></div>
      <Panel className="space-y-3">
        <div className="flex items-center justify-between"><div><div className="text-[13px] font-medium">UI Animations</div><div className="text-[11.5px]" style={{ color: "var(--mute)" }}>Transitions, popovers and progress shimmer</div></div><Switch on={ap.animations} onChange={(v) => setAppearance({ animations: v })} label="UI animations" /></div>
        <div className="flex items-center justify-between"><div><div className="text-[13px] font-medium">Cursor Parallax Dot-Field</div><div className="text-[11.5px]" style={{ color: "var(--mute)" }}>Move your mouse over the right side to see it</div></div><Switch on={ap.parallax} onChange={(v) => setAppearance({ parallax: v })} label="Cursor parallax dot-field" /></div>
      </Panel>
    </div>,
    // 5 Bundle
    <div key="5" className="grid grid-cols-2 gap-3">
      {BUNDLE_CARDS.map((b) => <Chip key={b.id} on={ap.bundle === b.id} onClick={() => setAppearance({ bundle: b.id })} testid={`bundle-${b.id}`}>
        <div className="flex items-center justify-between mb-2"><span className="w-8 h-8 rounded-[9px] grid place-items-center text-[16px]" style={{ background: "var(--surface-2)" }}>{b.icon}</span><span className="mono text-[10.5px] px-1.5 py-0.5 rounded-md" style={{ background: "var(--accent-fill)", color: "var(--accent-hover)" }}>{b.count} mods</span></div>
        <div className="text-[12.5px] font-semibold leading-tight">{b.mods}</div><div className="text-[11px] leading-snug mt-1 line-clamp-3" style={{ color: "var(--mute)" }}>{b.desc}</div><div className="mono text-[11px] mt-2" style={{ color: "var(--ok)" }}>{b.fps}</div></Chip>)}
    </div>,
    // 6 Java + RAM
    <div key="6" className="space-y-3.5">
      {[["Java 21", "java-runtime-delta", "Minecraft 1.20.5 – 1.21.x"], ["Java 17", "java-runtime-gamma", "Minecraft 1.18 – 1.20.4"], ["Java 8", "jre-legacy", "Minecraft 1.8.9 – 1.16"]].map(([n, id, d]) => <Panel key={id} className="flex items-center justify-between"><div><div className="text-[13.5px] font-semibold">{n} <span className="mono text-[10.5px] font-normal" style={{ color: "var(--faint)" }}>{id}</span></div><div className="text-[11.5px]" style={{ color: "var(--mute)" }}>{d}</div></div><span className="text-[10.5px] font-bold px-2 py-1 rounded-md" style={{ background: "rgba(52,211,153,.14)", color: "var(--ok)" }}>✓ Auto-Managed Portable Runtime</span></Panel>)}
      <Panel className="space-y-2.5">
        <div className="flex items-center justify-between"><span className="text-[13px] font-medium">Max memory (-Xmx)</span><span className="mono text-[15px] font-bold" data-testid="ram-value">{ram.toLocaleString("en-US")} MB</span></div>
        <Slider value={ram} min={1024} max={maxRam} step={256} onChange={(v) => setAppearance({ ramMb: v })} label="Max memory" w={420} />
        <div className="flex items-center justify-between text-[11px]" style={{ color: "var(--mute)" }}><span className="mono">1,024 MB</span><span className="px-2 py-0.5 rounded-md mono" style={{ background: "var(--accent-fill)", color: "var(--accent-hover)" }}>G1GC · MaxGCPauseMillis=50</span><span className="mono">{maxRam.toLocaleString("en-US")} MB (55% of {gb} GB)</span></div>
      </Panel>
    </div>,
    // 7 Import
    <div key="7" className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5">{[[".minecraft", "saves, servers.dat, resource packs"], ["Prism Launcher", "instances and worlds"], ["Modrinth App", "profiles and worlds"], ["MultiMC", "instances and worlds"]].map(([n, d]) => <Panel key={n}><div className="text-[13px] font-semibold">{n}</div><div className="text-[11px] mt-0.5" style={{ color: "var(--mute)" }}>{d}</div></Panel>)}</div>
      <div className="flex items-center gap-3"><button className="btn-primary" onClick={() => void doScan()} data-testid="scan-import">Scan & Import</button><button className="btn-quiet" onClick={next} data-testid="skip-import">Skip for now</button></div>
      {scan && <div role="status" className="text-[12.5px] leading-snug" style={{ color: "var(--mute)" }}>{scan}</div>}
    </div>,
    // 8 Summary
    <div key="8" className="space-y-4">
      <Panel className="space-y-2" ><div className="eyebrow">Your setup</div>
        <div className="mono text-[13.5px] leading-relaxed" data-testid="summary" style={{ color: "var(--fg)" }}>{ap.style === "polyglass" ? "Luminos PolyGlass" : "Minecraft Classic Dark"} · MC {c.prefs.gameVersion} Fabric · {BUNDLES[ap.bundle].pitch} · Java 21 · {ram.toLocaleString("en-US")} MB RAM</div></Panel>
      <div className="flex flex-wrap gap-2">{MC_VERSIONS.slice(0, 4).map((v) => <button key={v.id} aria-pressed={c.prefs.gameVersion === v.id} onClick={() => setLaunchChoice({ gameVersion: v.id })} className="pill mono press">{v.id}</button>)}</div>
      <button onClick={finish} data-testid="finish" className="h-[48px] px-7 rounded-[12px] text-[14px] font-bold t press hover:brightness-110" style={{ background: "var(--accent)", color: "#fff", boxShadow: "0 8px 28px var(--accent-soft)" }}>🚀 Finish & Launch Luminos</button>
    </div>,
  ][step];

  const right: ReactNode = [
    <div key="1" className="relative flex flex-col items-center gap-5"><div className="relative"><div className="absolute inset-0 blur-2xl opacity-60" style={{ background: "var(--accent)", borderRadius: "50%" }} /><div className="relative"><LuminosMark size={112} /></div></div>
      <div className="w-[420px] h-[190px] rounded-[16px] overflow-hidden relative glow"><img src="/art/hero-blue-hour.webp" alt="Luminos artwork" className="w-full h-full object-cover" /><div className="absolute inset-0" style={{ background: "linear-gradient(0deg, rgba(14,16,19,.7), transparent 55%)" }} /><span className="absolute left-4 bottom-3 text-[11px] font-bold tracking-widest uppercase" style={{ color: "var(--accent-hover)" }}>Luminos Client v5.0</span></div></div>,
    <div key="2" className="flex flex-col items-center gap-5"><MiniLauncher style={ap.style} accent={ap.accent} density={ap.density} /><div className="mono text-[12px]" style={{ color: "var(--mute)" }}>{ap.lang} · {ap.density} density</div></div>,
    <div key="3" className="flex flex-col items-center gap-4"><div className="relative"><Head src={skin} size={132} radius={22} /></div><div className="text-[18px] font-semibold">{signed && cur ? cur.name : "Not signed in"}</div><div className="text-[12px]" style={{ color: "var(--mute)" }}>{signed ? "Ready to launch" : "Pick a way to sign in on the left"}</div></div>,
    <div key="4" className="flex flex-col items-center gap-4"><div style={{ transform: "scale(1.2)" }}><MiniLauncher style={ap.style} accent={ap.accent} density={ap.density} /></div><div className="mt-6 text-[12px]" style={{ color: "var(--mute)" }}>{ap.parallax ? "Move your cursor: the dots follow" : "Parallax is off: the dots stay still"}</div></div>,
    <div key="5" className="w-[400px] space-y-3"><div className="eyebrow">Estimated peak FPS</div>{BUNDLE_CARDS.map((b) => { const v = parseInt(b.fps.replace(/\D/g, "").slice(0, 3)) || 0; return <div key={b.id} className="space-y-1"><div className="flex justify-between text-[12px]"><span style={{ color: ap.bundle === b.id ? "var(--fg)" : "var(--mute)" }}>{b.mods.split(" (")[0]}</span><span className="mono" style={{ color: ap.bundle === b.id ? "var(--ok)" : "var(--faint)" }}>{b.fps}</span></div><div className="h-2 rounded-full" style={{ background: "var(--surface-2)" }}><div className="h-full rounded-full t" style={{ width: `${(v / 910) * 100}%`, background: ap.bundle === b.id ? "var(--accent)" : "var(--faint)", transition: "width .4s" }} /></div></div>; })}<div className="text-[11px] leading-snug pt-2" style={{ color: "var(--faint)" }}>Estimates for a mid-range desktop at 1080p. Your numbers will differ.</div></div>,
    <div key="6" className="w-[400px] space-y-4"><div className="eyebrow">Memory plan</div><div className="h-10 rounded-[10px] overflow-hidden flex" style={{ background: "var(--surface-2)" }}><div className="h-full grid place-items-center text-[11px] mono font-bold" style={{ width: `${(ram / (gb * 1024)) * 100}%`, background: "var(--accent)", transition: "width .2s" }}>{Math.round(ram / 1024 * 10) / 10} GB</div></div><div className="flex justify-between mono text-[11px]" style={{ color: "var(--mute)" }}><span>Luminos</span><span>{gb} GB system</span></div></div>,
    <div key="7" className="w-[380px] space-y-2.5"><div className="eyebrow">Looks for</div>{["saves/", "servers.dat", "resourcepacks/", "mods/ and config/"].map((n, i) => <div key={n} className="h-11 px-4 rounded-[10px] flex items-center justify-between mono text-[12.5px]" style={{ background: "var(--surface)", border: "1px solid var(--line)", opacity: 1 - i * 0.12 }}>{n}<span style={{ color: "var(--ok)" }}>✓</span></div>)}</div>,
    <div key="8" className="flex flex-col items-center gap-4"><LuminosMark size={88} /><div className="text-[22px] font-bold">Luminos is ready</div><div className="mono text-[12px]" style={{ color: "var(--mute)" }}>MC {c.prefs.gameVersion} · Fabric 0.16.10</div></div>,
  ][step];

  return (
    <div className="fixed left-0 right-0 bottom-0 top-[38px] z-[45] flex flex-col" style={{ background: "var(--bg)" }} role="dialog" aria-modal="true" aria-label="Luminos setup wizard" data-testid="wizard" data-step={step + 1}>
      <div className="flex-1 min-h-0 grid" style={{ gridTemplateColumns: "minmax(460px, 54%) 1fr" }}>
        <section className="min-h-0 overflow-y-auto px-12 pt-8 pb-4 flex flex-col" style={{ background: "var(--side)", borderRight: "1px solid var(--line)" }}>
          <div className="eyebrow mb-2">Step {step + 1} of 8</div>
          <h1 className="m-0 text-[28px] font-bold leading-tight mb-5" style={{ maxWidth: 520 }}>{step === 0 ? "The only open-source performance client you'll ever need" : TITLES[step]}</h1>
          <div key={step} className="screen min-h-0">{left}</div>
          <div className="mt-auto pt-6"><div className="rounded-[12px] px-4 py-3 flex items-center gap-3 text-[11.5px]" style={{ background: "var(--surface)", border: "1px solid var(--line)", color: "var(--mute)" }} data-testid="picks"><span className="eyebrow !opacity-100">Your picks</span><span className="mono truncate">{ap.style === "polyglass" ? "PolyGlass" : "Classic Dark"} · <span style={{ color: ap.accent }}>■</span> {ap.accent} · {ap.lang} · {BUNDLES[ap.bundle].name} · {ram.toLocaleString("en-US")} MB</span></div></div>
        </section>
        <section className="relative min-h-0 overflow-hidden grid place-items-center" style={{ background: "var(--bg)" }} data-testid="wizard-preview">
          <DotField enabled={ap.parallax && ap.animations} />
          <div key={step} className="screen relative z-10">{right}</div>
        </section>
      </div>
      <footer className="h-[64px] shrink-0 flex items-center justify-between px-12" style={{ background: "var(--head)", borderTop: "1px solid var(--line)" }}>
        <button className="text-[12.5px] t hover:text-white" style={{ color: "var(--mute)" }} onClick={finish}>Skip setup</button>
        <div className="flex items-center gap-2.5" role="tablist" aria-label="Progress" data-testid="wizard-dots">{TITLES.map((t, i) => <button key={t} role="tab" aria-label={`Step ${i + 1}: ${t}`} aria-selected={i === step} onClick={() => setStep(i)} className="rounded-full t" style={{ width: i === step ? 22 : 8, height: 8, background: i <= step ? "var(--accent)" : "var(--surface-2)" }} />)}</div>
        <div className="flex items-center gap-2.5">
          <button className="btn-quiet" disabled={step === 0} onClick={back} style={{ opacity: step === 0 ? 0.4 : 1 }}>← Back</button>
          <button className="btn-primary" onClick={next} data-testid="wizard-next">{step === 0 ? "Get Started →" : step === 7 ? "Finish" : "Continue →"}</button>
        </div>
      </footer>
    </div>
  );
}
