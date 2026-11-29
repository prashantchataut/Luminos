import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Page from "../components/Page";
import { Icon } from "../components/Icon";
import { Slider, Switch } from "../components/ui";
import { MODULES, modById, type CatId, type Module, type Setting } from "../data/modules";
import { ENGINE_STACK } from "../data/engine";
import { cfgOf, resetModule, setCfg, setKey, toggleFav, toggleMod, useClient } from "../state/client";
import { IconStar, IconGear } from "../components/LuminosIcons";

type Pill = "all" | "hud" | "render" | "pvp" | "qol" | "fav";
const PILLS: { id: Pill; label: string }[] = [{ id: "all", label: "All" }, { id: "hud", label: "HUD" }, { id: "render", label: "Render" }, { id: "pvp", label: "PvP" }, { id: "qol", label: "Player & QoL" }, { id: "fav", label: "Favorites" }];
const inPill = (m: Module, p: Pill, fav: boolean) => p === "all" || (p === "fav" ? fav : p === "hud" ? m.cat === "hud" : p === "render" ? m.cat === "visuals" : p === "pvp" ? m.cat === "pvp" : (["world", "move", "qol"] as CatId[]).includes(m.cat));
const CAT_LABEL: Record<CatId, string> = { world: "World", move: "Movement", visuals: "Render", hud: "HUD", pvp: "PvP", qol: "QoL" };
const BIND_OF: Record<string, string> = { waypoints: "waypoint", minimap: "minimap", fullbright: "fullbright", togglesprint: "sprint", zoom: "zoom", freelook: "freelook", keystrokes: "keystrokes", coordinates: "coords", weatherchanger: "weather" };

/* ---------- colour: HSB sliders + #RRGGBBAA ---------- */
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
function hsb2rgb(h: number, s: number, v: number): [number, number, number] { const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)]; }
function rgb2hsb(r: number, g: number, b: number): [number, number, number] { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, mx ? d / mx : 0, mx]; }
function parseHex(x: string): [number, number, number, number] | null { const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(x.trim()); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, m[2] ? parseInt(m[2], 16) : 255]; }
const toHex = (r: number, g: number, b: number, a: number) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase() + (a < 255 ? a.toString(16).padStart(2, "0").toUpperCase() : "");

function ColorPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [r, g, b, a] = parseHex(value) ?? [255, 255, 255, 255];
  const [h0, s, v] = rgb2hsb(r, g, b);
  const hue = useRef(h0); if (s > 0.02 && v > 0.02) hue.current = h0; const h = hue.current;
  const [txt, setTxt] = useState(value); useEffect(() => setTxt(value), [value]);
  const set = (hh: number, ss: number, vv: number, aa: number) => { const [rr, gg, bb] = hsb2rgb(hh, ss, vv); onChange(toHex(rr, gg, bb, aa)); };
  const area = useRef<HTMLDivElement>(null);
  const drag = (e: React.PointerEvent) => { const el = area.current!; el.setPointerCapture(e.pointerId); const mv = (ev: { clientX: number; clientY: number }) => { const q = el.getBoundingClientRect(); set(h, clamp((ev.clientX - q.left) / q.width), 1 - clamp((ev.clientY - q.top) / q.height), a); }; mv(e); el.onpointermove = (ev) => mv(ev); el.onpointerup = () => { el.onpointermove = null; }; };
  const full = hsb2rgb(h, 1, 1);
  const Row = ({ label, val, max, onC, bg }: { label: string; val: number; max: number; onC: (n: number) => void; bg: string }) => (
    <label className="flex items-center gap-3 text-[11px]" style={{ color: "var(--mute)" }}><span className="w-3 font-bold">{label}</span>
      <input type="range" min={0} max={max} value={Math.round(val)} aria-label={label === "H" ? "Hue" : label === "S" ? "Saturation" : label === "B" ? "Brightness" : "Alpha"} onChange={(e) => onC(Number(e.target.value))} className={`flex-1 ${bg ? "rail" : ""}`} style={{ ["--p" as never]: `${(val / max) * 100}%`, ["--rail" as never]: bg }} />
      <span className="mono w-8 text-right" style={{ color: "var(--fg)" }}>{Math.round(val)}</span></label>
  );
  return (
    <div className="space-y-3" data-testid="color-picker">
      <div ref={area} onPointerDown={drag} className="relative h-[120px] rounded-[10px] cursor-crosshair touch-none" style={{ background: `linear-gradient(0deg,#000,transparent), linear-gradient(90deg,#fff,rgb(${full.join(",")}))`, border: "1px solid var(--line-strong)" }}>
        <span className="absolute w-3.5 h-3.5 rounded-full -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, border: "2px solid #fff", boxShadow: "0 0 0 1px rgba(0,0,0,.6)" }} />
      </div>
      <Row label="H" val={h} max={360} onC={(n) => set(n, s || 1, v || 1, a)} bg="linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" />
      <Row label="S" val={s * 100} max={100} onC={(n) => set(h, n / 100, v, a)} bg={`linear-gradient(90deg,#fff,rgb(${full.join(",")}))`} />
      <Row label="B" val={v * 100} max={100} onC={(n) => set(h, s, n / 100, a)} bg={`linear-gradient(90deg,#000,rgb(${hsb2rgb(h, s, 1).join(",")}))`} />
      <Row label="A" val={a} max={255} onC={(n) => set(h, s, v, n)} bg={`linear-gradient(90deg,transparent,rgb(${r},${g},${b})), repeating-conic-gradient(#3a3f4b 0 25%, #20232b 0 50%) 0 0/8px 8px`} />
      <div className="flex items-center gap-3">
        <span className="w-9 h-9 rounded-[8px] shrink-0" style={{ background: `linear-gradient(rgba(${r},${g},${b},${a / 255}),rgba(${r},${g},${b},${a / 255})), repeating-conic-gradient(#3a3f4b 0 25%, #20232b 0 50%) 0 0/10px 10px`, border: "1px solid var(--line-strong)" }} />
        <input aria-label="Hex colour #RRGGBBAA" value={txt} spellCheck={false} onChange={(e) => { setTxt(e.target.value); const p = parseHex(e.target.value); if (p) onChange(toHex(...p)); }} className="field mono !pl-3 !h-9 uppercase" placeholder="#RRGGBBAA" />
      </div>
    </div>
  );
}

function KeybindRecorder({ id }: { id: string }) {
  const c = useClient(); const [rec, setRec] = useState(false);
  const bindId = BIND_OF[id] ?? "mod:" + id; const cur = c.keys[bindId]?.key ?? "None";
  useEffect(() => {
    if (!rec) return;
    const k = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); if (e.key === "Escape") { setRec(false); return; } const name = e.code.startsWith("Key") ? e.code.slice(3) : e.code.startsWith("Digit") ? e.code.slice(5) : e.key === "Control" ? (e.code === "ControlRight" ? "RCTRL" : "LCTRL") : e.key === "Shift" ? (e.code === "ShiftRight" ? "RSHIFT" : "LSHIFT") : e.key.length === 1 ? e.key.toUpperCase() : e.key.toUpperCase(); setKey(bindId, name); setRec(false); };
    addEventListener("keydown", k, true); return () => removeEventListener("keydown", k, true);
  }, [rec, bindId]);
  return (
    <div className="flex items-center gap-2">
      <button data-testid="keybind-recorder" onClick={() => setRec(!rec)} className="h-9 min-w-[112px] px-4 rounded-[10px] mono text-[12px] font-semibold t press" style={{ background: rec ? "var(--accent)" : "var(--surface-2)", border: `1px solid ${rec ? "var(--accent-hover)" : "var(--line)"}`, color: rec ? "#fff" : "var(--fg)" }}>{rec ? "Press a key…" : cur}</button>
      <button className="h-9 px-3 rounded-[10px] text-[12px] t hover:bg-white/5" style={{ color: "var(--mute)" }} onClick={() => setKey(bindId, "None")}>Clear</button>
    </div>
  );
}

function SettingRow({ id, st }: { id: string; st: Setting }) {
  const c = useClient(); const v = cfgOf(c, id, st) as unknown; const set = (x: unknown) => setCfg(id, st.k, x);
  if (st.t === "color") return <div className="space-y-2"><div className="text-[12.5px] font-medium">{st.label}</div><ColorPicker value={v as string} onChange={set} /></div>;
  return (
    <div className="flex items-center justify-between gap-4 min-h-[36px]"><span className="text-[12.5px]">{st.label}</span>
      {st.t === "toggle" && <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={v as boolean} onChange={(e) => set(e.target.checked)} aria-label={st.label} className="w-4 h-4 accent-[var(--accent)]" /></label>}
      {st.t === "select" && <select className="sel" aria-label={st.label} value={v as string} onChange={(e) => set(e.target.value)}>{st.options.map((o) => <option key={o}>{o}</option>)}</select>}
      {st.t === "slider" && <div className="flex items-center gap-3"><Slider value={v as number} min={st.min} max={st.max} step={st.step} onChange={set} label={st.label} w={150} /><span className="mono text-[11.5px] w-14 text-right" style={{ color: "var(--mute)" }}>{v as number}{st.unit}</span></div>}
    </div>
  );
}

function SlideOver({ id, onClose }: { id: string; onClose: () => void }) {
  const c = useClient(); const m = modById(id); const fav = c.favs.includes(id); const [note, setNote] = useState("");
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !(e.target as HTMLElement)?.closest?.("[data-testid=keybind-recorder]")) onClose(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const say = (t: string) => { setNote(t); setTimeout(() => setNote(""), 1800); };
  const copy = async () => { try { await navigator.clipboard.writeText(JSON.stringify({ luminosModule: id, on: !!c.on[id], settings: c.cfg[id] ?? {} })); say("Copied settings"); } catch { say("Clipboard blocked"); } };
  const paste = async () => { try { const j = JSON.parse(await navigator.clipboard.readText()); if (j.luminosModule !== id) { say("Clipboard holds another module"); return; } for (const [k, x] of Object.entries(j.settings ?? {})) setCfg(id, k, x); if (typeof j.on === "boolean") toggleMod(id, j.on); say("Pasted settings"); } catch { say("Nothing to paste"); } };
  return (
    <aside role="dialog" aria-label={`${m.name} settings`} data-testid="slide-over" className="drawer absolute right-0 top-0 bottom-0 w-[420px] z-30 flex flex-col" style={{ background: "var(--elev)", borderLeft: "1px solid var(--line-strong)", boxShadow: "-24px 0 60px rgba(0,0,0,.45)" }}>
      <div className="px-6 pt-5 pb-4 flex items-start gap-3" style={{ borderBottom: "1px solid var(--line)" }}>
        <span className="grid place-items-center w-11 h-11 rounded-[12px] shrink-0" style={{ background: "var(--accent-fill)", color: "var(--accent-hover)" }}><Icon n={m.icon} s={24} /></span>
        <div className="flex-1 min-w-0"><h2 className="m-0 text-[17px] font-bold truncate">{m.name}</h2><p className="m-0 mt-0.5 text-[12px] leading-snug" style={{ color: "var(--mute)" }}>{m.blurb}</p></div>
        <button aria-label="Close settings" className="grid place-items-center w-8 h-8 rounded-lg t hover:bg-white/5" onClick={onClose}><Icon n="close" s={16} /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-3.5">
        <div className="flex items-center justify-between"><span className="text-[13px] font-semibold">Enabled</span><div className="flex items-center gap-3"><button aria-pressed={c.favs.includes(id)} aria-label={fav ? "Remove from favorites" : "Add to favorites"} onClick={() => toggleFav(id)} className="text-[17px] t" style={{ color: fav ? "var(--warn)" : "var(--faint)" }}><IconStar size={20} filled={fav} /></button><Switch on={!!c.on[id]} onChange={(v) => toggleMod(id, v)} label={`Enable ${m.name}`} /></div></div>
        {m.settings.length === 0 && <div className="text-[12.5px] py-2" style={{ color: "var(--mute)" }}>{m.name} has no extra options. Switch it on or off above.</div>}
        {m.settings.map((st) => <SettingRow key={st.k} id={id} st={st} />)}
        <div className="space-y-2 pt-1" style={{ borderTop: "1px solid var(--line)" }}><div className="text-[12.5px] font-medium pt-4">Keybind</div><KeybindRecorder id={id} /></div>
      </div>
      <div className="px-6 py-4 flex items-center gap-2" style={{ borderTop: "1px solid var(--line)" }}>
        <button className="btn-quiet !h-9 flex-1" onClick={() => void copy()}>Copy</button><button className="btn-quiet !h-9 flex-1" onClick={() => void paste()}>Paste</button>
        <button className="btn-quiet !h-9 flex-1" onClick={() => resetModule(id)}><Icon n="reset" s={13} />Reset</button>
      </div>
      {note && <div role="status" className="absolute bottom-[72px] left-1/2 -translate-x-1/2 px-3 h-7 rounded-full text-[11.5px] grid place-items-center" style={{ background: "var(--surface-2)", border: "1px solid var(--line)" }}>{note}</div>}
    </aside>
  );
}

const Card = memo(function Card({ m, on, sel, onOpen }: { m: Module; on: boolean; sel: boolean; onOpen: (id: string) => void }) {
  return (
    <div role="button" tabIndex={0} data-module={m.id} onClick={() => onOpen(m.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen(m.id))}
      className="card relative h-[132px] p-4 flex flex-col justify-between cursor-pointer text-left" style={sel ? { borderColor: "var(--accent)", background: "var(--hover)" } : undefined}>
      <div className="flex items-start gap-3">
        <span className="grid place-items-center w-10 h-10 rounded-[11px] shrink-0" style={{ background: on ? "var(--accent-fill)" : "var(--surface-2)", color: on ? "var(--accent-hover)" : "var(--mute)" }}><Icon n={m.icon} s={22} /></span>
        <div className="min-w-0 flex-1"><div className="text-[13.5px] font-semibold truncate">{m.name}</div><div className="text-[11.5px] leading-snug mt-0.5 line-clamp-2" style={{ color: "var(--mute)" }}>{m.blurb}</div></div>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md" style={{ background: "var(--surface-2)", color: "var(--mute)" }}>{CAT_LABEL[m.cat]}</span>
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <button aria-label={`${m.name} settings`} title="Settings" onClick={() => onOpen(m.id)} className="grid place-items-center w-7 h-7 rounded-[8px] t hover:bg-white/10 text-[14px]" style={{ color: "var(--mute)" }}><IconGear size={16} /></button>
          <button role="switch" aria-checked={on} aria-label={`${m.name} ${on ? "enabled" : "disabled"}`} onClick={() => toggleMod(m.id, !on)} className="sw" />
        </div>
      </div>
    </div>
  );
});

export default function Mods() {
  const c = useClient(); const [tab, setTab] = useState<"client" | "engine">("client"), [q, setQ] = useState(""), [pill, setPill] = useState<Pill>("all"), [open, setOpen] = useState<string | null>(() => { const s = sessionStorage.getItem("luminos.openMod"); sessionStorage.removeItem("luminos.openMod"); return s ?? new URLSearchParams(location.search).get("mod"); });
  const search = useRef<HTMLInputElement>(null); const onOpen = useCallback((id: string) => setOpen(id), []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); search.current?.focus(); } }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const list = useMemo(() => MODULES.filter((m) => inPill(m, pill, c.favs.includes(m.id)) && (!q || (m.name + " " + m.blurb).toLowerCase().includes(q.toLowerCase()))), [pill, q, c.favs]);
  const eng = useMemo(() => ENGINE_STACK.filter((m) => !q || (m.name + m.role + m.area).toLowerCase().includes(q.toLowerCase())), [q]);
  const enabled = MODULES.filter((m) => c.on[m.id]).length;
  return (
    <div className="relative h-full min-h-0 overflow-hidden">
      <Page>
        <div className="flex items-end justify-between gap-6 mb-5">
          <div><h1 className="m-0 text-[24px] font-bold">Mods</h1><p className="m-0 mt-1 text-[13px]" style={{ color: "var(--mute)" }}>{enabled} of {MODULES.length} client modules on · {ENGINE_STACK.length} engine mods bundled</p></div>
          <label className="relative block" style={{ width: 300 }}><Icon n="search" s={15} className="absolute left-3.5 top-[12px] pointer-events-none" /><input ref={search} className="field" placeholder="Search mods…" aria-label="Search mods" value={q} onChange={(e) => setQ(e.target.value)} /><span className="kbd absolute right-3 top-[9px]">Ctrl K</span></label>
        </div>
        <div className="flex gap-1 mb-5 p-1 rounded-[12px] w-fit" style={{ background: "var(--side)", border: "1px solid var(--line)" }} role="tablist">
          {([["client", `Client Gameplay & HUD Modules (${MODULES.length})`], ["engine", `Engine Performance Stack (${ENGINE_STACK.length} Bundled Mods)`]] as const).map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="h-9 px-4 rounded-[9px] text-[12.5px] font-semibold t" style={{ background: tab === id ? "var(--accent)" : "transparent", color: tab === id ? "#fff" : "var(--mute)" }}>{l}</button>)}
        </div>
        {tab === "client" ? (
          <>
            <div className="flex items-center gap-2 mb-5 flex-wrap" role="tablist" aria-label="Category">{PILLS.map((p) => <button key={p.id} role="tab" aria-selected={pill === p.id} className="pill press" onClick={() => setPill(p.id)}>{p.label}<span className="mono text-[10.5px] opacity-70">{MODULES.filter((m) => inPill(m, p.id, c.favs.includes(m.id))).length}</span></button>)}</div>
            {list.length === 0 ? <div className="pg-card py-14 text-center"><div className="text-[15px] font-semibold">{pill === "fav" && !q ? "No favorites yet" : "No modules match"}</div><p className="m-0 mt-1 text-[13px]" style={{ color: "var(--mute)" }}>{pill === "fav" && !q ? "Open a module and tap the star to pin it here." : "Try a different word or category."}</p></div>
              : <div className="grid grid-cols-3 gap-4" data-testid="module-grid">{list.map((m) => <Card key={m.id} m={m} on={!!c.on[m.id]} sel={open === m.id} onOpen={onOpen} />)}</div>}
          </>
        ) : (
          <div className="space-y-2" data-testid="engine-stack">
            <div className="pg-card px-5 h-12 flex items-center gap-3 text-[12.5px] mb-3"><span aria-hidden className="w-2 h-2 rounded-full" style={{ background: "var(--ok)" }} /><span className="font-semibold">Engine active</span><span style={{ color: "var(--mute)" }}>These mods are installed by the launch pipeline and managed by your engine preset ({c.prefs.enginePreset}). They stay out of the gameplay toggles.</span></div>
            <div className="grid grid-cols-3 gap-3">{eng.map((m, i) => <div key={m.name} className="pg-card p-4 h-[96px] flex flex-col justify-between"><div className="flex items-start justify-between gap-2"><div className="text-[13px] font-semibold leading-tight">{m.name}</div><span className="mono text-[10px]" style={{ color: "var(--faint)" }}>{String(ENGINE_STACK.indexOf(m) + 1).padStart(2, "0")}</span></div><div className="text-[11.5px] leading-snug line-clamp-2" style={{ color: "var(--mute)" }}>{m.role}</div><div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--accent-hover)" }}>{m.area}</span><span className="text-[10.5px] font-semibold" style={{ color: "var(--ok)" }}><span className="inline-block w-1.5 h-1.5 rounded-full mr-1.5 align-middle" style={{ background: "var(--ok)" }} />Bundled</span></div></div>)}</div>
          </div>
        )}
      </Page>
      {open && tab === "client" && <SlideOver id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
