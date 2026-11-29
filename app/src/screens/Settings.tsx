import { useEffect, useState, type ReactNode } from "react";
import Page from "../components/Page";
import Head from "../components/Head";
import { Row, Select, Slider, Switch } from "../components/ui";
import { WindowModeToggle } from "../components/LaunchSelectors";
import { useAppUpdate, APP_VERSION } from "../components/UpdateBanner";
import { useAccounts } from "../components/AccountModal";
import { ACCENTS, setAppearance, useAppearance } from "../state/appearance";
import { setAlwaysOnTop, setPref, useClient } from "../state/client";
import { set as setStore, useSettings } from "../store";
import { engine } from "../engine";
import { safeInvoke } from "../lib/tauri-bridge";
import { skinById, skinSrc, useLocker } from "../locker/catalog";
import { IconCheck } from "../components/LuminosIcons";

const TABS = [["appearance", "Appearance & Theme Editor"], ["accounts", "Accounts"], ["java", "Java & Memory"], ["window", "Game Window & Performance"], ["storage", "Storage & Directories"], ["updater", "Updater & About"]] as const;
type Tab = (typeof TABS)[number][0];
const LANGS = ["English (US)", "English (UK)", "Español", "Deutsch", "Français", "日本語", "한국어", "Português", "हिन्दी", "नेपाली"];
const RES = ["1280 × 800 (Default)", "1600 × 900", "1920 × 1080", "Borderless Fullscreen"];
const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
const Group = ({ title, children }: { title: string; children: ReactNode }) => <section className="space-y-2.5"><h3 className="eyebrow m-0 px-1">{title}</h3>{children}</section>;

function Appearance() {
  const a = useAppearance(); const [hex, setHex] = useState(a.accent); useEffect(() => setHex(a.accent), [a.accent]);
  return (
    <div className="space-y-7">
      <Group title="Style">
        <div className="grid grid-cols-2 gap-3">{([["polyglass", "Luminos PolyGlass", "Frosted dark indigo, 14px radii"], ["classic", "Minecraft Classic Dark", "Obsidian frame, hard pixel edges"]] as const).map(([id, t, d]) => <button key={id} aria-pressed={a.style === id} onClick={() => setAppearance({ style: id })} className="text-left p-4 rounded-[14px] t press" style={{ background: a.style === id ? "var(--accent-fill)" : "var(--surface)", border: `1px solid ${a.style === id ? "var(--accent)" : "var(--line)"}` }}><div className="text-[14px] font-semibold">{t}</div><div className="text-[12px] mt-0.5" style={{ color: "var(--mute)" }}>{d}</div></button>)}</div>
      </Group>
      <Group title="Accent">
        <div className="pg-card p-4 flex items-center gap-3 flex-wrap">{ACCENTS.map((c) => <button key={c} aria-label={`Accent ${c}`} aria-pressed={a.accent === c} onClick={() => setAppearance({ accent: c })} className="w-9 h-9 rounded-full t press" style={{ background: c, boxShadow: a.accent === c ? `0 0 0 3px var(--surface), 0 0 0 5px ${c}` : "none" }} />)}
          <input aria-label="Custom accent hex" value={hex} onChange={(e) => { setHex(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) setAppearance({ accent: e.target.value.toUpperCase() }); }} className="field mono !pl-3 !w-[120px] !h-9 ml-auto uppercase" /></div>
      </Group>
      <Group title="Motion & density">
        <Row title="UI Animations" desc="Transitions, popovers and progress shimmer"><Switch on={a.animations} onChange={(v) => setAppearance({ animations: v })} label="UI animations" /></Row>
        <Row title="Cursor Parallax Dot-Field" desc="Used by the setup wizard background"><Switch on={a.parallax} onChange={(v) => setAppearance({ parallax: v })} label="Cursor parallax" /></Row>
        <Row title="Display Density" desc="Comfortable or Compact"><Select label="Display density" value={a.density === "compact" ? "Compact" : "Comfortable"} options={["Comfortable", "Compact"]} onChange={(v) => setAppearance({ density: v === "Compact" ? "compact" : "comfortable" })} /></Row>
        <Row title="Language" desc="Saved now; strings are translated progressively"><Select label="Language" value={a.lang} options={LANGS} onChange={(v) => setAppearance({ lang: v })} /></Row>
      </Group>
    </div>
  );
}

function Accounts() {
  const acc = useAccounts(), L = useLocker(); const cur = acc.current;
  return (
    <div className="space-y-5">
      <div className="pg-card p-5 flex items-center gap-4"><Head src={skinSrc(skinById(L.skin))} size={56} radius={12} /><div className="flex-1"><div className="text-[16px] font-semibold">{cur.name}</div><div className="text-[12px]" style={{ color: "var(--mute)" }}>{cur.kind === "MICROSOFT" ? "Microsoft account" : cur.kind === "ELY.BY" ? "Ely.by account" : "Offline account"} · {acc.list.length} saved</div></div></div>
      <Row title="Switch or add an account" desc="Microsoft device code, Ely.by, authlib-injector or offline name"><button className="btn-primary" onClick={() => dispatchEvent(new Event("luminos:accounts"))}>Manage accounts</button></Row>
      <Row title="Setup Wizard" desc="Step 3 of the wizard has the bearer / refresh token dialog"><button className="btn-quiet" onClick={() => dispatchEvent(new Event("luminos:wizard"))}>Open wizard</button></Row>
    </div>
  );
}

function useFreeRam() { const [v, setV] = useState<number | null>(null); useEffect(() => { let live = true; void safeInvoke<number | null>("free_memory_mb", {}, null).then((r) => live && setV(r)); return () => { live = false; }; }, []); return v; }
function JavaMem() {
  const a = useAppearance(), s = useSettings(), free = useFreeRam();
  const total = Math.max(16, (navigator as any).deviceMemory ? (navigator as any).deviceMemory * 2 : 16), max = Math.floor((total * 1024 * 0.55) / 256) * 256;
  const ram = Math.min(max, Math.max(1024, a.ramMb));
  return (
    <div className="space-y-6">
      <Group title="Portable Java runtimes">
        {[["Java 21", "java-runtime-delta", "Minecraft 1.20.5 and newer", "64-bit"], ["Java 17", "java-runtime-gamma", "Minecraft 1.18 to 1.20.4", "64-bit"], ["Java 8", "jre-legacy", "Minecraft 1.8.9 to 1.16", "64-bit"]].map(([n, id, d, bits]) => <div key={id} className="pg-card px-5 h-[64px] flex items-center justify-between"><div><div className="text-[14px] font-semibold">{n} <span className="mono text-[10.5px] font-normal" style={{ color: "var(--faint)" }}>{id} · {bits}</span></div><div className="text-[12px]" style={{ color: "var(--mute)" }}>{d}</div></div><span className="text-[10.5px] font-bold px-2.5 py-1 rounded-md" style={{ background: "rgba(52,211,153,.14)", color: "var(--ok)" }}><span className="inline-flex items-center gap-1"><IconCheck size={16} />Auto-Managed Portable Runtime</span></span></div>)}
      </Group>
      <Group title="Safe memory (-Xmx)">
        <div className="pg-card p-5 space-y-3">
          <div className="flex items-center justify-between"><span className="text-[13.5px] font-medium">Maximum heap</span><span className="mono text-[17px] font-bold" data-testid="ram-value">{ram.toLocaleString("en-US")} MB</span></div>
          <Slider value={ram} min={1024} max={max} step={256} onChange={(v) => { setAppearance({ ramMb: v }); setStore("memoryMb", v); }} label="Maximum heap" w={620} />
          <div className="flex items-center gap-2" role="group" aria-label="Memory presets">{[2048, 4096, 6144, 8192].filter((m) => m <= max).map((m) => <button key={m} aria-pressed={ram === m} onClick={() => { setAppearance({ ramMb: m }); setStore("memoryMb", m); }} className="pill mono !h-7 !text-[11.5px] press">{m / 1024} GB</button>)}<span className="text-[11px] ml-2" style={{ color: "var(--faint)" }}>Quick presets</span></div>
          <div className="flex items-center justify-between text-[11.5px]" style={{ color: "var(--mute)" }}><span className="mono">1,024 MB</span><span className="mono px-2 py-0.5 rounded-md" style={{ background: "var(--accent-fill)", color: "var(--accent-hover)" }}>G1GC · MaxGCPauseMillis=50</span><span className="mono">{max.toLocaleString("en-US")} MB · 55% of {total} GB</span></div>
          <div className="text-[11.5px]" style={{ color: "var(--faint)" }} data-testid="free-ram">Free system RAM right now: {free ? `${(free / 1024).toFixed(1)} GB` : "unavailable in the browser preview"}. Luminos clamps the heap to what is free at launch (stored setting: {s.memoryMb} MB).</div>
        </div>
      </Group>
      <Group title="Auto-Updater"><Updater compact /></Group>
    </div>
  );
}

function Window() {
  const c = useClient(), s = useSettings();
  return (
    <div className="space-y-2.5">
      <Row title="Game window mode" desc="How Minecraft opens"><WindowModeToggle /></Row>
      <Row title="Window resolution" desc="Size of the game window on launch"><Select label="Window resolution" value={c.prefs.resolution} options={RES} onChange={(v) => setPref("resolution", v)} /></Row>
      <Row title="Launcher visibility on launch" desc="What the launcher does while you play"><Select label="Launcher visibility" value={c.prefs.launcherVis} options={["Keep Open", "Hide while Playing", "Minimize to Tray"]} onChange={(v) => setPref("launcherVis", v as never)} /></Row>
      <Row title="Keep Luminos above other windows" desc="Off by default. The launcher is a normal window; Alt+Tab and the taskbar work as usual."><Switch on={c.prefs.alwaysOnTop} onChange={setAlwaysOnTop} label="Always on top" /></Row>
      <Row title="Render-loop click sampling" desc="Samples mouse input at frame rate instead of 20 TPS"><Switch on={s.inputSampling} onChange={(v) => setStore("inputSampling", v)} label="Click sampling" /></Row>
      <Row title="Background FPS limiter" desc="Throttles rendering while the window is unfocused"><Switch on={s.hudThrottle} onChange={(v) => setStore("hudThrottle", v)} label="FPS limiter" /></Row>
      <Row title="Discord Rich Presence" desc="Show your version and activity"><Switch on={s.presenceOn} onChange={(v) => setStore("presenceOn", v)} label="Discord presence" /></Row>
    </div>
  );
}

function Storage() {
  const [saved, setSaved] = useState<number | null>(null), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; engine.dedupStatus().then((d) => live && setSaved(d?.total_saved ?? null)).catch(() => undefined); return () => { live = false; }; }, []);
  return (
    <div className="space-y-2.5">
      <Row title="Open .minecraft folder" desc="Saves, servers.dat, resource packs"><button className="btn-quiet" onClick={async () => { const r = await safeInvoke<string | "__failed__">("open_minecraft_folder", {}, "__failed__"); setNote(r === "__failed__" ? "The folder opens in the desktop app once Minecraft has run." : ""); }}>Open folder</button></Row>
      <Row title="Content-addressed storage" desc="Identical game files across clusters are stored once"><span className="mono text-[12px]" style={{ color: "var(--ok)" }}>{saved == null ? "…" : `${gb(saved)} saved`}</span><button className="btn-quiet !h-9" disabled={busy} onClick={async () => { setBusy(true); try { const d = await engine.dedupRun(); setSaved(d?.total_saved ?? saved); setNote("Verified. Identical files are stored once."); } catch { setNote("Could not run right now."); } setBusy(false); }}>{busy ? "Working…" : "Verify & Optimize"}</button></Row>
      <Row title="Cache" desc="Icons and checked mod metadata. Safe to clear."><button className="btn-quiet !h-9" onClick={async () => { await safeInvoke("clear_cache", {}, null); setNote("Cache cleared."); }}>Clear cache</button></Row>
      {note && <div className="text-[12px] px-1" style={{ color: "var(--mute)" }} role="status">{note}</div>}
    </div>
  );
}

function Updater({ compact = false }: { compact?: boolean }) {
  const u = useAppUpdate(false), s = useSettings();
  return (
    <div className="space-y-2.5">
      <Row title="Luminos Updates" desc={u.info ? (u.info.updateAvailable ? `Version ${u.info.latestVersion} is available (you have ${u.info.currentVersion}).` : `You are on the latest version (${u.info.currentVersion}).`) : u.error || `Version ${APP_VERSION}. Checks GitHub Releases (/releases/latest).`}>
        {u.info?.updateAvailable && u.pct === null ? <button className="btn-primary" onClick={() => void u.install()}>Install & Restart</button> : u.pct !== null ? <span className="mono text-[12.5px]">{Math.round(u.pct)}%</span> : null}
        <button className="btn-quiet" disabled={u.checking} onClick={() => void u.check()} data-testid="check-updates">{u.checking ? "Checking…" : "Check for updates"}</button></Row>
      {!compact && <Row title="Check at startup" desc="Look for a new release when the launcher opens"><Switch on={s.checkUpdates} onChange={(v) => setStore("checkUpdates", v)} label="Check for updates" /></Row>}
      {!compact && <Row title="Launch Onboarding Wizard" desc="Language, account, look, bundle, Java and import"><button className="btn-primary" onClick={() => dispatchEvent(new Event("luminos:wizard"))} data-testid="launch-wizard">Launch Onboarding Wizard</button></Row>}
      {!compact && <div className="pg-card p-5 text-[12.5px] leading-relaxed" style={{ color: "var(--mute)" }}><b style={{ color: "var(--fg)" }}>Luminos Client v5.0</b> · open source (see LICENSE). Not affiliated with Mojang or Microsoft.</div>}
    </div>
  );
}

export default function Settings() {
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get("tab") as Tab) || "appearance");
  return (
    <Page>
      <div className="mb-6"><h1 className="m-0 text-[24px] font-bold">Settings</h1><p className="m-0 mt-1 text-[13px]" style={{ color: "var(--mute)" }}>Saved the moment you change them.</p></div>
      <div className="grid gap-8" style={{ gridTemplateColumns: "220px 1fr" }}>
        <nav aria-label="Settings sections" className="space-y-1 self-start sticky top-0">{TABS.map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="w-full text-left h-10 px-3.5 rounded-[10px] text-[13px] font-medium t" style={{ background: tab === id ? "var(--accent-fill)" : "transparent", color: tab === id ? "#fff" : "var(--mute)", boxShadow: tab === id ? "inset 3px 0 0 var(--accent)" : "none" }}>{l}</button>)}</nav>
        <div key={tab} className="screen min-w-0">{tab === "appearance" ? <Appearance /> : tab === "accounts" ? <Accounts /> : tab === "java" ? <JavaMem /> : tab === "window" ? <Window /> : tab === "storage" ? <Storage /> : <Updater />}</div>
      </div>
    </Page>
  );
}
