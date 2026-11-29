import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../components/Icon";
import { Slider, Switch } from "../components/ui";
import { MODULES } from "../data/modules";
import { cfgOf, setCfg, setHudPos, toggleMod, useClient } from "../state/client";
import { IconGrid, IconCenter, IconReset, IconMinus, IconPlus } from "../components/LuminosIcons";

/** The studio draws on a virtual 1920x1080 screen. Positions are stored on the shared 640x360 reference canvas (x3 = real pixels), the same file the game reads. */
const W = 640, H = 360, PX = 3, SNAP = 5, MAGNET = 5;
type El = { id: string; label: string; mod: string; pos: [number, number]; size: [number, number] };
const ELS: El[] = [
  { id: "keystrokes", label: "Keystrokes", mod: "keystrokes", pos: [8, 8], size: [76, 97] },
  { id: "cps", label: "CPS", mod: "cps", pos: [8, 110], size: [76, 22] },
  { id: "fps", label: "FPS", mod: "fps", pos: [8, 137], size: [76, 22] },
  { id: "ping", label: "Ping", mod: "ping", pos: [8, 164], size: [76, 22] },
  { id: "coords", label: "Coords", mod: "coordinates", pos: [8, 191], size: [112, 22] },
  { id: "reach", label: "Reach", mod: "reach", pos: [8, 218], size: [76, 22] },
  { id: "minimap", label: "Minimap", mod: "minimap", pos: [536, 8], size: [96, 96] },
  { id: "scoreboard", label: "Scoreboard", mod: "scoreboard", pos: [520, 130], size: [112, 76] },
  { id: "potions", label: "Potions", mod: "potions", pos: [8, 250], size: [92, 44] },
  { id: "armor", label: "Armor", mod: "armor", pos: [229, 300], size: [96, 28] },
];
const NUDGE: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function Body({ id, bg, shadow, color }: { id: string; bg: boolean; shadow: boolean; color: string }) {
  const ts = { color, textShadow: shadow ? "1px 1px 0 rgba(0,0,0,.6)" : "none" }, fill = { background: bg ? "rgba(0,0,0,.45)" : "transparent" };
  const box = "w-full h-full rounded-[3px] ";
  if (id === "keystrokes") { const K = ({ c, w = 22, h = 22 }: { c: string; w?: number; h?: number }) => <div className="grid place-items-center text-[10px] font-bold rounded-[3px]" style={{ width: w, height: h, background: "rgba(0,0,0,.45)", color }}>{c}</div>; return <div className="w-full h-full flex flex-col items-center gap-[3px]"><K c="W" /><div className="flex gap-[3px]"><K c="A" /><K c="S" /><K c="D" /></div><div className="flex gap-[3px]"><K c="LMB" w={36} h={20} /><K c="RMB" w={36} h={20} /></div></div>; }
  if (id === "minimap") return <div className={box + "relative overflow-hidden"} style={{ background: "linear-gradient(135deg,#2d5a35,#3b7a45 45%,#2a4f62)", border: "2px solid rgba(0,0,0,.5)" }}><div className="absolute left-1/2 top-1/2 w-2 h-2 -translate-x-1/2 -translate-y-1/2 rotate-45" style={{ background: "#fff" }} /></div>;
  if (id === "armor") return <div className={box + "flex items-center justify-center gap-1.5"} style={fill}>{["#9bd", "#cde", "#7ac", "#8bd"].map((c, i) => <div key={i} className="w-4 h-4 rounded-[2px]" style={{ background: c }} />)}</div>;
  if (id === "potions") return <div className={box + "px-2 py-1 space-y-[3px] text-[9px] font-semibold"} style={{ ...fill, ...ts }}><div><span className="inline-block w-[7px] h-[7px] mr-1 rounded-[2px]" style={{ background: "#7DD3FC" }} /> Speed II 0:42</div><div><span className="inline-block w-[7px] h-[7px] mr-1 rounded-[2px]" style={{ background: "#F87171" }} /> Strength 1:08</div></div>;
  if (id === "scoreboard") return <div className={box + "px-2 py-1.5 text-[9px] font-semibold space-y-[3px]"} style={{ ...fill, ...ts }}><div className="text-center" style={{ color: "#FBBF24" }}>LUMINOS</div><div>Kills <span className="float-right">12</span></div><div>Streak <span className="float-right">4</span></div><div>Rank <span className="float-right">#7</span></div></div>;
  const txt: Record<string, string> = { cps: "7 | 5 CPS", fps: "144 FPS", ping: "23 ms", coords: "X 142  Y 64  Z -87", reach: "2.94 blocks" };
  return <div className={box + "flex items-center justify-center text-[10.5px] font-semibold whitespace-nowrap"} style={{ ...fill, ...ts }}>{txt[id] ?? id}</div>;
}

export default function HudStudio({ go }: { go?: (r: string) => void }) {
  const c = useClient(); const stage = useRef<HTMLDivElement>(null), start = useRef<{ x: number; y: number; p: [number, number] } | null>(null);
  const [sel, setSel] = useState("keystrokes"), [k, setK] = useState(1), [zoom, setZoom] = useState(1), [grid, setGrid] = useState(true), [guides, setGuides] = useState(true);
  const [drag, setDrag] = useState<{ id: string; pos: [number, number]; snapX: number | null; snapY: number | null } | null>(null), [ctx, setCtx] = useState<{ id: string; x: number; y: number } | null>(null), [addOpen, setAddOpen] = useState(false);
  const demo = typeof location !== "undefined" && new URLSearchParams(location.search).get("hudsnap");
  useLayoutEffect(() => { const el = stage.current; if (!el) return; const f = () => setK(Math.max(0.3, Math.min((el.clientWidth - 24) / W, (el.clientHeight - 76) / H))); f(); const ro = new ResizeObserver(f); ro.observe(el); return () => ro.disconnect(); }, []);
  const kk = k * zoom;
  const scaleOf = (e: El) => (cfgOf(c, e.mod, { k: "scale", t: "slider", label: "", def: 100, min: 50, max: 250 }) as number) / 100;
  const posOf = (e: El): [number, number] => (drag?.id === e.id ? drag.pos : c.prefs.hudPos[e.id] ?? e.pos);
  const dims = (e: El): [number, number] => [e.size[0] * scaleOf(e), e.size[1] * scaleOf(e)];
  const el = ELS.find((e) => e.id === sel);
  // wheel = scale (0.5x..2.5x). Native listener so the page itself never scrolls.
  useEffect(() => {
    const host = stage.current; if (!host) return;
    const f = (ev: WheelEvent) => { const t = (ev.target as HTMLElement).closest("[data-hud]") as HTMLElement | null; if (!t) return; ev.preventDefault(); const e = ELS.find((x) => x.id === t.dataset.hud)!; const cur = Math.round(((c.cfg[e.mod]?.scale as number) ?? 100) / 10) * 10; setCfg(e.mod, "scale", Math.max(50, Math.min(250, cur + (ev.deltaY < 0 ? 10 : -10)))); setSel(e.id); };
    host.addEventListener("wheel", f, { passive: false }); return () => host.removeEventListener("wheel", f);
  }, [c.cfg]);
  useEffect(() => { if (!ctx) return; const f = () => setCtx(null); addEventListener("pointerdown", f); addEventListener("keydown", f); return () => { removeEventListener("pointerdown", f); removeEventListener("keydown", f); }; }, [ctx]);
  useEffect(() => {
    if (!sel || c.prefs.hudLock) return;
    const f = (ev: KeyboardEvent) => { const d = NUDGE[ev.key]; const e = ELS.find((x) => x.id === sel); if (!d || !e || (ev.target as HTMLElement).tagName === "INPUT") return; ev.preventDefault(); const [x, y] = c.prefs.hudPos[sel] ?? e.pos; const [w, h] = dims(e); setHudPos(sel, [Math.max(0, Math.min(W - w, x + d[0] * (ev.shiftKey ? 5 : 1))), Math.max(0, Math.min(H - h, y + d[1] * (ev.shiftKey ? 5 : 1)))]); };
    addEventListener("keydown", f); return () => removeEventListener("keydown", f);
  });

  /** Magnetic snap to: screen centre lines, screen edges, and the edges/centres of every other visible widget. */
  const magnet = (e: El, x: number, y: number) => {
    const [w, h] = dims(e); let sx: number | null = null, sy: number | null = null;
    const xs: [number, number][] = [[W / 2 - w / 2, W / 2], [0, 0], [W - w, W]], ys: [number, number][] = [[H / 2 - h / 2, H / 2], [0, 0], [H - h, H]];
    for (const o of ELS) { if (o.id === e.id || !c.on[o.mod]) continue; const [ox, oy] = posOf(o), [ow, oh] = dims(o); xs.push([ox, ox], [ox + ow - w, ox + ow], [ox + ow / 2 - w / 2, ox + ow / 2]); ys.push([oy, oy], [oy + oh - h, oy + oh], [oy + oh / 2 - h / 2, oy + oh / 2]); }
    let bx = MAGNET + 1, by = MAGNET + 1;
    for (const [v, line] of xs) { const d = Math.abs(v - x); if (d < bx && d <= MAGNET) { bx = d; x = v; sx = line; } }
    for (const [v, line] of ys) { const d = Math.abs(v - y); if (d < by && d <= MAGNET) { by = d; y = v; sy = line; } }
    if (sx === null && grid) x = Math.round(x / SNAP) * SNAP; if (sy === null && grid) y = Math.round(y / SNAP) * SNAP;
    return { x: Math.max(0, Math.min(W - w, x)), y: Math.max(0, Math.min(H - h, y)), sx, sy };
  };
  // ?hudsnap=1: open the studio mid-drag with the keystrokes widget snapped to the centre guide (used for the review renders).
  useEffect(() => { if (demo && !drag) { const e = ELS[0]; const [w] = dims(e); setDrag({ id: e.id, pos: [W / 2 - w / 2, 70], snapX: W / 2, snapY: null }); } }, [demo]); // eslint-disable-line
  const resetAll = () => ELS.forEach((e) => { setHudPos(e.id, e.pos); setCfg(e.mod, "scale", 100); });
  const Btn = ({ on, onClick, children, label }: { on?: boolean; onClick: () => void; children: ReactNode; label: string }) => <button aria-pressed={on} aria-label={label} onClick={onClick} className="h-8 px-3.5 rounded-full text-[12px] font-medium t press flex items-center gap-1.5 whitespace-nowrap" style={{ background: on ? "var(--accent-fill)" : "transparent", color: on ? "var(--accent-hover)" : "var(--fg)", border: `1px solid ${on ? "var(--accent-soft)" : "transparent"}` }}>{children}</button>;
  const d = drag ? ELS.find((e) => e.id === drag.id)! : null;
  return (
    <div className="h-full min-h-0 flex gap-4 p-4">
      <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-3">
        <div className="flex items-end justify-between"><div><h1 className="m-0 text-[22px] font-bold">HUD Studio</h1><p className="m-0 text-[12.5px]" style={{ color: "var(--mute)" }}>Drag · scroll to scale · right-click for options</p></div>
          <span className="mono text-[11.5px] shrink-0 text-right" style={{ color: "var(--mute)" }} data-testid="hud-readout">{el ? `${el.label} · x ${Math.round(posOf(el)[0] * PX)}  y ${Math.round(posOf(el)[1] * PX)} · ${scaleOf(el).toFixed(1)}x · 1920×1080` : "1920×1080 virtual screen"}</span></div>
        <div ref={stage} className="relative flex-1 min-h-0 rounded-[28px] overflow-hidden grid place-items-center" style={{ background: "radial-gradient(70% 80% at 50% 45%, rgba(91,124,255,.10), transparent 70%), #12151E", boxShadow: "var(--spec)" }}>
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-0.5 p-1.5 rounded-full glass" role="toolbar" aria-label="HUD tools" data-testid="hud-toolbar">
            <div className="relative"><Btn label="Add or toggle HUDs" onClick={() => setAddOpen(!addOpen)} on={addOpen}><IconPlus size={16} />Add Widget</Btn>
              {addOpen && <div className="pop absolute left-0 top-[38px] w-[240px] rounded-[12px] p-2 max-h-[300px] overflow-y-auto" style={{ background: "var(--elev)", border: "1px solid var(--line-strong)", boxShadow: "0 16px 48px rgba(0,0,0,.6)" }}>{ELS.map((e) => <div key={e.id} className="flex items-center justify-between h-9 px-2 rounded-lg hover:bg-white/5"><span className="text-[12.5px]">{e.label}</span><Switch on={!!c.on[e.mod]} onChange={(v) => toggleMod(e.mod, v)} label={`Show ${e.label}`} /></div>)}</div>}</div>
            <Btn label="Snap grid" on={grid} onClick={() => setGrid(!grid)}><IconGrid size={16} />Magnetic Snap</Btn><Btn label="Center guides" on={guides} onClick={() => setGuides(!guides)}><IconCenter size={16} />Center Guides</Btn>
            <div className="flex items-center gap-1 px-1.5" aria-label="Zoom"><button aria-label="Zoom out" className="w-6 h-6 rounded-md hover:bg-white/10" onClick={() => setZoom(Math.max(0.6, +(zoom - 0.1).toFixed(1)))}><IconMinus size={16} /></button><span className="mono text-[11px] w-10 text-center">{Math.round(zoom * 100)}%</span><button aria-label="Zoom in" className="w-6 h-6 rounded-md hover:bg-white/10" onClick={() => setZoom(Math.min(1.4, +(zoom + 0.1).toFixed(1)))}><IconPlus size={16} /></button></div>
            <Btn label="Reset layout" onClick={resetAll}><IconReset size={16} />Reset</Btn>
            <button onClick={() => go?.("home")} data-testid="hud-done" className="h-8 px-4 ml-1 rounded-full text-[12px] font-semibold text-white t press" style={{ background: "linear-gradient(135deg,#5B7CFF,#3B5BDB)", boxShadow: "inset 0 1px 0 rgba(255,255,255,.3)" }}>Done</button>
          </div>
          <div className="bezel shrink-0 mt-10"><div className="relative overflow-hidden rounded-[20px]" style={{ width: W * kk, height: H * kk, background: "#10131a" }} data-testid="hud-canvas">
            <div className="absolute left-0 top-0 origin-top-left" style={{ width: W, height: H, transform: `scale(${kk})` }} onPointerDown={(e) => e.target === e.currentTarget && setSel("")}>
              <img src="/art/hud-backdrop.jpg" alt="" className="absolute inset-0 w-full h-full object-cover pointer-events-none" draggable={false} />
              {grid && <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.07) 1px,transparent 1px)", backgroundSize: "40px 40px" }} />}
              {guides && <><div className="absolute top-0 bottom-0 pointer-events-none" style={{ left: W / 2, width: 1 / kk, background: "rgba(139,146,168,.45)" }} /><div className="absolute left-0 right-0 pointer-events-none" style={{ top: H / 2, height: 1 / kk, background: "rgba(139,146,168,.45)" }} /></>}
              {drag?.snapX != null && <div data-testid="snap-x" className="absolute top-0 bottom-0 pointer-events-none z-10" style={{ left: drag.snapX, width: 2 / kk, background: "#5B7CFF", boxShadow: "0 0 10px #5B7CFF" }} />}
              {drag?.snapY != null && <div data-testid="snap-y" className="absolute left-0 right-0 pointer-events-none z-10" style={{ top: drag.snapY, height: 2 / kk, background: "#5B7CFF", boxShadow: "0 0 10px #5B7CFF" }} />}
              <div className="absolute inset-x-[229px] bottom-[6px] h-[22px] rounded-[2px] pointer-events-none" style={{ background: "rgba(0,0,0,.45)", outline: "2px solid rgba(255,255,255,.22)" }} />
              {ELS.map((e) => {
                const [x, y] = posOf(e), on = !!c.on[e.mod], active = sel === e.id, sc = scaleOf(e), st = MODULES.find((m) => m.id === e.mod)!.settings;
                const get = (q: string, dflt: unknown) => { const s = st.find((z) => z.k === q); return s ? cfgOf(c, e.mod, s) : dflt; };
                return (
                  <div key={e.id} data-hud={e.id} role="button" tabIndex={0} aria-label={`${e.label}${on ? "" : " (hidden)"}`} aria-pressed={active}
                    onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") setSel(e.id); }}
                    onContextMenu={(ev) => { ev.preventDefault(); setSel(e.id); const r = stage.current!.getBoundingClientRect(); setCtx({ id: e.id, x: ev.clientX - r.left, y: ev.clientY - r.top }); }}
                    onPointerDown={(ev) => { if (ev.button !== 0) return; ev.stopPropagation(); setSel(e.id); if (c.prefs.hudLock) return; (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId); start.current = { x: ev.clientX, y: ev.clientY, p: posOf(e) }; }}
                    onPointerMove={(ev) => { const s0 = start.current; if (!s0 || drag === null && ev.buttons === 0) return; const m = magnet(e, s0.p[0] + (ev.clientX - s0.x) / kk, s0.p[1] + (ev.clientY - s0.y) / kk); setDrag({ id: e.id, pos: [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10], snapX: m.sx, snapY: m.sy }); }}
                    onPointerUp={() => { if (drag?.id === e.id) setHudPos(e.id, [Math.round(drag.pos[0]), Math.round(drag.pos[1])]); start.current = null; setDrag(null); }}
                    className="absolute touch-none" style={{ left: x, top: y, width: e.size[0], height: e.size[1], transform: `scale(${sc})`, transformOrigin: "top left", opacity: on ? 1 : 0.28, cursor: c.prefs.hudLock ? "default" : "grab", borderRadius: 12, boxShadow: active ? "0 0 0 2px #5B7CFF, 0 0 26px rgba(91,124,255,.6)" : "0 0 0 1px rgba(255,255,255,.14)", transition: "box-shadow 300ms cubic-bezier(0.22,1,0.36,1)" }}>
                    <Body id={e.id} bg={get("bg", true) as boolean} shadow={get("shadow", true) as boolean} color={get("color", "#FFFFFF") as string} />
                  </div>
                );
              })}
            </div>
          </div></div>
          {d && drag && <div className="absolute bottom-3 left-1/2 -translate-x-1/2 mono text-[11px] px-3 h-7 rounded-full grid place-items-center z-20" style={{ background: "rgba(14,16,19,.9)", border: "1px solid var(--accent-soft)", color: "var(--accent-hover)" }} role="status">{drag.snapX != null ? "Snapped to center guide · " : ""}{d.label} x {Math.round(drag.pos[0] * PX)} y {Math.round(drag.pos[1] * PX)}</div>}
          {ctx && (() => { const e = ELS.find((z) => z.id === ctx.id)!; return <div role="menu" className="pop absolute z-30 w-[188px] rounded-[10px] p-1" style={{ left: ctx.x, top: ctx.y, background: "var(--elev)", border: "1px solid var(--line-strong)", boxShadow: "0 12px 36px rgba(0,0,0,.6)" }} onPointerDown={(ev) => ev.stopPropagation()}>
            {[["Configure Settings", () => { sessionStorage.setItem("luminos.openMod", e.mod); go?.("mods"); }], ["Reset Position", () => { setHudPos(e.id, e.pos); setCfg(e.mod, "scale", 100); }], ["Hide", () => toggleMod(e.mod, false)]].map(([l, f]) => <button key={l as string} role="menuitem" className="w-full h-8 px-3 rounded-[7px] text-left text-[12.5px] t hover:bg-white/5" onClick={() => { (f as () => void)(); setCtx(null); }}>{l as string}</button>)}</div>; })()}
        </div>
      </div>
      <aside className="w-[262px] shrink-0 min-h-0 overflow-y-auto rounded-[16px] p-4 space-y-3 self-stretch" style={{ background: "var(--side)", border: "1px solid var(--line)" }} aria-label="HUD inspector">
        <div><h2 className="m-0 text-[15px] font-semibold">{el ? el.label : "HUD Inspector"}</h2><p className="m-0 mt-0.5 text-[12px]" style={{ color: "var(--mute)" }}>{el ? "Selected widget" : "Select a widget on the canvas"}</p></div>
        {el && (() => { const m = MODULES.find((x) => x.id === el.mod)!; const has = (q: string) => m.settings.find((s) => s.k === q); const bg = has("bg"), sh = has("shadow"), co = has("color"); const R = ({ l, children }: { l: string; children: ReactNode }) => <div className="px-4 min-h-[44px] rounded-[10px] flex items-center justify-between gap-3" style={{ background: "var(--surface)", border: "1px solid var(--line)" }}><span className="text-[12.5px]">{l}</span>{children}</div>; return <>
          <R l="Visible"><Switch on={!!c.on[m.id]} onChange={(v) => toggleMod(m.id, v)} label={`Show ${el.label}`} /></R>
          <div className="px-4 py-3 rounded-[10px] space-y-1" style={{ background: "var(--surface)", border: "1px solid var(--line)" }}><div className="flex justify-between text-[12.5px]"><span>Scale</span><span className="mono">{scaleOf(el).toFixed(1)}x</span></div><Slider value={Math.round(scaleOf(el) * 100)} min={50} max={250} step={10} onChange={(v) => setCfg(m.id, "scale", v)} label="Scale" w={200} /></div>
          {bg && <R l="Background"><Switch on={cfgOf(c, m.id, bg) as boolean} onChange={(v) => setCfg(m.id, "bg", v)} label="Background" /></R>}
          {sh && <R l="Text shadow"><Switch on={cfgOf(c, m.id, sh) as boolean} onChange={(v) => setCfg(m.id, "shadow", v)} label="Text shadow" /></R>}
          {co && <R l="Text color"><input type="color" aria-label="Text color" value={(cfgOf(c, m.id, co) as string).slice(0, 7)} onChange={(e) => setCfg(m.id, "color", e.target.value.toUpperCase())} /></R>}
          <button className="btn-quiet w-full" onClick={() => { setHudPos(el.id, el.pos); setCfg(m.id, "scale", 100); }}><Icon n="reset" s={14} />Reset this widget</button>
        </>; })()}
        <div className="pt-1 text-[11.5px] leading-relaxed" style={{ color: "var(--faint)" }}>Arrow keys nudge 1 px (Shift: 5). Mouse wheel over a widget scales it from 0.5x to 2.5x.</div>
      </aside>
    </div>
  );
}
