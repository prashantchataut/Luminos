import { useMemo, useState } from "react";
import catalog from "../data/catalog.json";
import { IconArrowLeft, IconArrowRight, IconCode, IconDownload, IconExternal } from "./LuminosIcons";
import { REPO_URL, RELEASES_URL } from "../lib/useRelease";

const img = (n: string) => `${import.meta.env.BASE_URL}renders/v5/${n}.png`;
const wrap = "mx-auto max-w-[1240px] px-5 md:px-10";
const eyebrow = "text-[12px] font-medium uppercase tracking-[0.14em] text-mute";
const h2 = "font-serif text-[2.2rem] leading-[1.08] tracking-tight md:text-[3.2rem] max-w-[22ch]";

/* ---------------------------------------------------------------- 2. Sleek interface */
type Shot = { n: string; cap: string };
const GROUPS: { id: string; label: string; note?: string; shots: Shot[] }[] = [
  { id: "menu", label: "In-Game Mod Menu", note: "Offscreen render of the in-game screen code at GUI scale 2. Not a capture of the running game.", shots: [{ n: "16-mc-oneconfig-mods", cap: "All 42 modules in one searchable grid" }, { n: "17-mc-oneconfig-subsettings", cap: "Per-module settings open inline, no second screen" }] },
  { id: "hud", label: "In-Game HUD Editor Studio", note: "Offscreen render of the in-game screen code at GUI scale 2. Not a capture of the running game.", shots: [{ n: "18-mc-hud-editor", cap: "Drag widgets, snap to guides" }, { n: "19-mc-gameplay-hud", cap: "The same layout while playing" }] },
  { id: "start", label: "In-Game Startup Screen", note: "Offscreen render of the in-game screen code at GUI scale 2. Not a capture of the running game.", shots: [{ n: "15-mc-startup-screen", cap: "Replaces the title screen. One click to play, one to configure" }] },
  { id: "launcher", label: "Desktop Launcher and Version Clusters", shots: [{ n: "09-launcher-home", cap: "Version switcher from 1.21.4 down to 1.8.9" }, { n: "12-launcher-instances", cap: "One cluster per version, each with its own Java and heap" }, { n: "10-launcher-mods", cap: "The same 42 modules, outside the game" }, { n: "13-launcher-hud-studio", cap: "HUD Studio with snap lines" }] },
  { id: "onboarding", label: "8-Step Onboarding Flow", shots: ["01-onboarding-welcome", "02-onboarding-language-density", "03-onboarding-account", "04-onboarding-appearance", "05-onboarding-bundles", "06-onboarding-java-memory", "07-onboarding-import", "08-onboarding-summary"].map((n, i) => ({ n, cap: ["Welcome", "Language and density", "Account", "Appearance and motion", "Mod bundle", "Java and memory", "Import", "Summary"][i] })) },
];

export function UiShowcase() {
  const [g, setG] = useState(0);
  const [i, setI] = useState(0);
  const grp = GROUPS[g], shot = grp.shots[Math.min(i, grp.shots.length - 1)];
  const many = grp.shots.length > 1;
  return (
    <section id="interface" className="py-24 md:py-32" aria-labelledby="ui-h">
      <div className={wrap}>
        <p className={eyebrow}>Interface</p>
        <h2 id="ui-h" className={`${h2} mt-4`}>Clean and sleek user interface, engineered for zero bloat.</h2>
        <p className="mt-5 max-w-[56ch] text-[1.05rem] leading-relaxed text-mute">No embedded browser in the game. The in-game screens are drawn with the game's own renderer, and the desktop launcher is a native window.</p>
        <div className="mt-12 grid gap-8 lg:grid-cols-[260px_1fr]">
          <div role="tablist" aria-label="Interface categories" className="flex gap-2 overflow-x-auto lg:flex-col">
            {GROUPS.map((x, k) => (
              <button key={x.id} role="tab" aria-selected={k === g} onClick={() => { setG(k); setI(0); }} data-testid={`ui-tab-${x.id}`}
                className={`shrink-0 rounded-xl border px-4 py-3 text-left text-[0.92rem] transition-colors ${k === g ? "border-accent/50 bg-ink-3 text-white" : "border-line text-mute hover:text-white"}`}>
                {x.label}
                <span className="mt-0.5 block text-[0.75rem] opacity-70">{x.shots.length} {x.shots.length === 1 ? "screen" : "screens"}</span>
              </button>
            ))}
          </div>
          <div>
            <div className="overflow-hidden rounded-2xl border border-line bg-ink-2">
              <img key={shot.n} src={img(shot.n)} alt={`${grp.label}: ${shot.cap}`} width={2560} height={1600} loading="lazy" className="block h-auto w-full" data-testid="ui-image" />
            </div>
            <div className="mt-4 flex items-center justify-between gap-4">
              <p className="text-[0.95rem] text-fg/90" data-testid="ui-caption">{shot.cap}{many ? <span className="ml-3 font-mono text-[0.8rem] text-mute">{Math.min(i, grp.shots.length - 1) + 1} / {grp.shots.length}</span> : null}</p>
              {many && (
                <div className="flex gap-2">
                  <button aria-label="Previous screen" onClick={() => setI((i + grp.shots.length - 1) % grp.shots.length)} className="grid h-10 w-10 place-items-center rounded-full border border-line hover:bg-ink-3"><IconArrowLeft size={16} /></button>
                  <button aria-label="Next screen" onClick={() => setI((i + 1) % grp.shots.length)} className="grid h-10 w-10 place-items-center rounded-full border border-line hover:bg-ink-3"><IconArrowRight size={16} /></button>
                </div>
              )}
            </div>
            {grp.note && <p className="mt-2 text-[0.8rem] text-mute">{grp.note}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- 3. Performance */
const BENCH: [string, string, number, number][] = [
  ["Ryzen 7 2700X", "RX 580 / 32 GB", 800, 530], ["Ryzen 5 5600X", "RTX 4060 Ti / 16 GB", 400, 200], ["Core Ultra 7 155H", "Integrated Arc / 16 GB", 280, 200],
  ["Ryzen 5 3500U", "Radeon Vega 8 / 8 GB", 230, 100], ["Athlon 3000G", "GTX 1050 Ti / 16 GB", 220, 170], ["Core i7-1355U", "Iris Xe / 16 GB", 210, 90],
  ["Core i5-7300U", "HD 620 / 8 GB", 200, 60], ["Apple M1", "8-Core GPU / 16 GB", 190, 100], ["Core i3-10110U", "UHD Graphics / 12 GB", 90, 30],
];

export function Benchmarks() {
  return (
    <section id="performance" className="border-y border-line bg-ink-0 py-24 md:py-32" aria-labelledby="perf-h">
      <div className={wrap}>
        <p className={eyebrow}>Performance</p>
        <h2 id="perf-h" className={`${h2} mt-4`}>Simply insane performance.</h2>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-line bg-ink-2 p-6"><p className={eyebrow}>Luminos Client</p><p className="mt-3 font-mono text-[2.6rem] tabular-nums leading-none text-white">~910 FPS</p><p className="mt-2 text-sm text-mute">Peak on the fastest hardware below</p></div>
          <div className="rounded-2xl border border-line bg-ink-2 p-6"><p className={eyebrow}>Heavy Chromium-GUI clients</p><p className="mt-3 font-mono text-[2.6rem] tabular-nums leading-none text-fg/70">~180 FPS</p><p className="mt-2 text-sm text-mute">6% vs 72% CPU overhead</p></div>
          <div className="rounded-2xl border border-line bg-ink-2 p-6"><p className={eyebrow}>Bundled optimizations</p><p className="mt-3 font-mono text-[2.6rem] tabular-nums leading-none text-white">27 <span className="text-fg/50">vs 14</span></p><p className="mt-2 text-sm text-mute">Luminos vs a standard performance pack</p></div>
        </div>
        <ul className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3" aria-label="Hardware benchmarks" data-testid="bench-grid">
          {BENCH.map(([cpu, rest, a, b]) => (
            <li key={cpu} className="rounded-2xl border border-line bg-ink-2 p-5">
              <p className="text-[0.95rem] text-white">{cpu}</p>
              <p className="text-[0.8rem] text-mute">{rest}</p>
              {([["Luminos", a, "bg-accent"], ["Compared client", b, "bg-fg/30"]] as const).map(([l, v, c]) => (
                <div key={l} className="mt-4">
                  <div className="flex items-baseline justify-between font-mono text-[0.8rem] tabular-nums"><span className={l === "Luminos" ? "text-white" : "text-mute"}>{l}</span><span className={l === "Luminos" ? "text-white" : "text-mute"}>{v} FPS</span></div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-ink-3"><div className={`h-full rounded-full ${c}`} style={{ width: `${(v / 800) * 100}%` }} /></div>
                </div>
              ))}
            </li>
          ))}
        </ul>
        <p className="mt-6 max-w-[80ch] text-[0.85rem] leading-relaxed text-mute">These figures are maintainer-supplied, not produced by our CI, and have not been independently reproduced. The comparison column is an anonymous reference client and its method is not published yet. Frame rate depends on world, render distance and drivers; treat the numbers as indicative.</p>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- 4. Mods */
const AREA_PATH: Record<string, string> = {
  Renderer: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9", Logic: "M6 6h12v12H6zM9.5 9.5h5v5h-5zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3",
  Memory: "M3 7h18v10H3zM7 7V4.5M11 7V4.5M15 7V4.5M7 17v2.5M11 17v2.5M15 17v2.5", HUD: "M3 5h18v14H3zM3 9h18M8 13h3M8 16h6",
  Network: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", Startup: "M13 2L4 14h7l-1 8 9-12h-7z", Native: "M9 7l-5 5 5 5M15 7l5 5-5 5M13.5 5l-3 14",
};
type Card = { name: string; blurb: string; tag: string; path: string };
const FILTERS = ["All", "Performance", "HUD", "Visual", "PvP", "QoL"] as const;

export function ModGrid() {
  const [f, setF] = useState<(typeof FILTERS)[number]>("All");
  const cards: Card[] = useMemo(() => [
    ...catalog.engine.map((e) => ({ name: e.name, blurb: e.role, tag: "Performance", path: AREA_PATH[e.area] ?? AREA_PATH.Logic })),
    ...catalog.modules.map((m) => ({ name: m.name, blurb: m.blurb, tag: m.tag, path: m.path })),
  ], []);
  const shown = f === "All" ? cards : cards.filter((c) => c.tag === f);
  const count = (t: string) => (t === "All" ? cards.length : cards.filter((c) => c.tag === t).length);
  return (
    <section id="mods" className="py-24 md:py-32" aria-labelledby="mods-h">
      <div className={wrap}>
        <p className={eyebrow}>Mods</p>
        <h2 id="mods-h" className={`${h2} mt-4`}>The latest and greatest mods, built in.</h2>
        <p className="mt-5 max-w-[60ch] text-[1.05rem] leading-relaxed text-mute">{catalog.modules.length} Luminos modules you switch on and off, plus the {catalog.engine.length}-mod performance stack that runs underneath. The list below is generated from the launcher's own data.</p>
        <div role="tablist" aria-label="Filter mods" className="mt-8 flex flex-wrap gap-2">
          {FILTERS.map((t) => (
            <button key={t} role="tab" aria-selected={f === t} onClick={() => setF(t)} data-testid={`mod-filter-${t}`}
              className={`rounded-full border px-4 py-2 text-sm transition-colors ${f === t ? "border-accent/50 bg-ink-3 text-white" : "border-line text-mute hover:text-white"}`}>
              {t} <span className="ml-1 font-mono text-[0.75rem] tabular-nums opacity-70">{count(t)}</span>
            </button>
          ))}
        </div>
        <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="mod-grid">
          {shown.map((c) => (
            <li key={c.tag + c.name} className="flex gap-4 rounded-xl border border-line bg-ink-2 p-4">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-line bg-ink-3 text-accent">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={c.path} /></svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3"><span className="truncate text-[0.95rem] text-white">{c.name}</span><span className="shrink-0 text-[0.7rem] uppercase tracking-wider text-mute">{c.tag}</span></span>
                <span className="mt-1 block text-[0.85rem] leading-snug text-mute">{c.blurb}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- 5. Capes */
export function CapesShowcase() {
  return (
    <section id="capes" className="border-t border-line py-24 md:py-32" aria-labelledby="capes-h">
      <div className={`${wrap} grid items-center gap-12 lg:grid-cols-[0.8fr_1.2fr]`}>
        <div>
          <p className={eyebrow}>Capes</p>
          <h2 id="capes-h" className={`${h2} mt-4`}>3D capes and thematic collections.</h2>
          <p className="mt-5 max-w-[46ch] text-[1.05rem] leading-relaxed text-mute">Pick a cape and see it on your character before you launch. Collections are grouped by theme, every cape is a 512 by 256 texture, and the preview is live 3D with front, back, idle and walk views.</p>
        </div>
        <div className="overflow-hidden rounded-2xl border border-line bg-ink-2"><img src={img("14-launcher-capes-3d")} alt="3D character wardrobe with the cape collections grid" width={2560} height={1600} loading="lazy" className="block h-auto w-full" /></div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- 6. Open source */
const MIXIN = `@Mixin(FramerateLimitTracker.class)
public abstract class FramerateLimitTrackerMixin {
  @Shadow @Final private Minecraft minecraft;

  @Inject(method = "getFramerateLimit",
          at = @At("RETURN"), cancellable = true)
  private void luminos$unfocused(CallbackInfoReturnable<Integer> cir) {
    if (!minecraft.isWindowActive() && Config.flag("unfocused_fps.on", true)) {
      int cap = Math.max(5, (int) Config.num("unfocused_fps.cap", 15f));
      if (cir.getReturnValueI() > cap) cir.setReturnValue(cap);
    }
  }
}`;
const MATRIX: [string, string, string][] = [
  ["Windows x64 Installer", ".exe", `${RELEASES_URL}/latest`],
  ["Windows MSI", ".msi", `${RELEASES_URL}/latest`],
  ["Standalone Fabric Client", ".jar, Minecraft 1.21.4", `${RELEASES_URL}/latest`],
  ["GitHub Source Repository", "git clone", REPO_URL],
];

export function OpenSource() {
  return (
    <section id="open-source" className="border-t border-line bg-ink-0 py-24 md:py-32" aria-labelledby="oss-h">
      <div className={wrap}>
        <p className={eyebrow}>Open source</p>
        <h2 id="oss-h" className={`${h2} mt-4`}>Don't trust us? Read the code.</h2>
        <p className="mt-5 max-w-[62ch] text-[1.05rem] leading-relaxed text-mute">Open source, no ads, and no embedded browser in the game. This is the whole unfocused-FPS limiter, copied from the repository.</p>
        <div className="mt-12 grid gap-8 lg:grid-cols-2">
          <ul className="divide-y divide-line self-start rounded-2xl border border-line bg-ink-2" data-testid="download-matrix">
            {MATRIX.map(([t, s, href]) => (
              <li key={t}>
                <a href={href} className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-ink-3">
                  <span><span className="block text-[0.95rem] text-white">{t}</span><span className="font-mono text-[0.78rem] text-mute">{s}</span></span>
                  {t.startsWith("GitHub") ? <IconExternal size={16} className="text-accent" /> : <IconDownload size={16} className="text-accent" />}
                </a>
              </li>
            ))}
          </ul>
          <figure className="overflow-hidden rounded-2xl border border-line bg-[#0b0d12]">
            <figcaption className="flex items-center gap-2 border-b border-line px-4 py-2.5 font-mono text-[0.75rem] text-mute"><IconCode size={16} />FramerateLimitTrackerMixin.java</figcaption>
            <pre className="overflow-x-auto p-5 font-mono text-[0.74rem] leading-relaxed text-fg/90"><code>{MIXIN}</code></pre>
          </figure>
        </div>
      </div>
    </section>
  );
}
