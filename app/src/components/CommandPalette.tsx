import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ask } from "./Preflight";
import { setLaunchChoice, useClient } from "../state/client";
import { setAppearance, useAppearance } from "../state/appearance";
import { useGame } from "../state/game";
import { useCatalog, flatVersions, UNSUPPORTED, javaFor } from "../state/versions";
import { useProfile, useProfiles } from "../state/profiles";
import { PINNED, quickJoin, refreshServers } from "../state/servers";
import type { EnginePreset } from "../data/launcher";

type Cmd = { id: string; group: string; label: string; hint?: string; disabled?: boolean; run: () => void };

/** Versions always offered in the palette, besides whatever the live catalog reports as newest. */
const QUICK_VERSIONS = ["26.1.2", "26.1", "1.21.11", "1.21.4", "1.20.4"];
const PROFILES: { label: string; hint: string; preset: EnginePreset }[] = [
  { label: "Competitive FPS", hint: "Max FPS Engine: aggressive culling, Sodium, FerriteCore", preset: "Max FPS Engine" },
  { label: "Low Latency", hint: "Competitive PvP: low input latency, raw mouse, clear visuals", preset: "Competitive PvP" },
  { label: "Balanced", hint: "Vanilla+: core FPS engine, minimal HUD", preset: "Vanilla+" },
];
const PAGES: [string, string][] = [["home", "Home"], ["mods", "Mods"], ["instances", "Engine & Instances"], ["cosmetics", "Wardrobe (3D Capes)"], ["preferences", "Settings"]];

/** Ctrl+K quick command palette: type to filter, arrows to move, Enter to run, Escape to close. Portal at z-index 9999. */
export default function CommandPalette({ onClose, go }: { onClose: () => void; go: (to: string) => void }) {
  const c = useClient(), g = useGame(), ap = useAppearance(), cat = useCatalog(), profiles = useProfiles();
  const [q, setQ] = useState(""), [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const v = c.prefs.gameVersion;
  const cmds = useMemo<Cmd[]>(() => {
    const done = (f: () => void) => () => { onClose(); f(); };
    const out: Cmd[] = [{ id: "launch", group: "Play", label: `Launch Minecraft ${v}`, hint: g.status === "idle" ? `Java ${javaFor(v)}` : "Already starting or running", disabled: g.status !== "idle", run: done(() => ask("launch")) }];
    const newest = flatVersions(cat)[0]?.id;
    const ids = [...new Set([newest, ...QUICK_VERSIONS].filter((x): x is string => !!x))];
    for (const id of ids) out.push({ id: `v-${id}`, group: "Version", label: `Switch Version to ${id}`, hint: id === v ? "Selected" : `Java ${javaFor(id)}`, run: done(() => setLaunchChoice({ gameVersion: id })) });
    for (const u of UNSUPPORTED) out.push({ id: `v-${u.id}`, group: "Version", label: `Switch Version to ${u.id}`, hint: "Not available: Fabric Loader needs 1.14+", disabled: true, run: () => undefined });
    // Setup profiles and Quick Play live in the palette too: Ctrl+K, type a name, Enter.
    for (const p of profiles.profiles) out.push({
      id: `prof-${p.id}`, group: "Profile", label: `Use Profile: ${p.name}`, hint: profiles.active === p.id ? `Active · ${p.mc}` : `${p.mc} · ${p.memoryLabel}`,
      disabled: !p.launchable, run: done(() => void useProfile(p.id)),
    });
    for (const addr of PINNED) out.push({ id: `srv-${addr}`, group: "Quick Play", label: `Join Server: ${addr}`, hint: g.status === "idle" ? "Quick play" : "Launch in progress", disabled: g.status !== "idle", run: done(() => void quickJoin(addr, v).then(() => ask("launch"))) });
    out.push({ id: "srv-refresh", group: "Quick Play", label: "Refresh Server Status", hint: "TCP server list ping", run: done(() => void refreshServers()) });
    out.push({ id: "s-glass", group: "Surface", label: "Switch Surface Mode: Soft Glass", hint: ap.style === "polyglass" ? "Active" : "Translucent, layered", run: done(() => setAppearance({ style: "polyglass" })) });
    out.push({ id: "s-matte", group: "Surface", label: "Switch Surface Mode: Matte Solid", hint: ap.style === "classic" ? "Active" : "Opaque, higher contrast", run: done(() => setAppearance({ style: "classic" })) });
    for (const [tab, label] of [["ms", "Microsoft"], ["offline", "Offline Username"], ["ely", "Ely.by"]] as const)
      out.push({ id: `a-${tab}`, group: "Account", label: `Switch Account / Sign In: ${label}`, run: done(() => { sessionStorage.setItem("luminos.accounts.tab", tab); ask("accounts"); }) });
    for (const p of PROFILES) out.push({ id: `p-${p.preset}`, group: "Optimization", label: `Apply Optimization Profile: ${p.label}`, hint: c.prefs.enginePreset === p.preset ? "Active" : p.hint, run: done(() => setLaunchChoice({ enginePreset: p.preset })) });
    for (const [to, label] of PAGES) out.push({ id: `n-${to}`, group: "Go to", label: `Navigate to: ${label}`, run: done(() => go(to)) });
    out.push({ id: "n-console", group: "Go to", label: "Navigate to: Live Console", hint: "Game log and diagnostics", run: done(() => ask("console")) });
    return out;
  }, [v, g.status, ap.style, c.prefs.enginePreset, cat, profiles, onClose, go]);
  const shown = useMemo(() => { const t = q.trim().toLowerCase().split(/\s+/).filter(Boolean); return t.length ? cmds.filter((m) => t.every((w) => (m.label + " " + m.group).toLowerCase().includes(w))) : cmds; }, [cmds, q]);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { setI(0); }, [q]);
  useEffect(() => { list.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" }); }, [i]);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setI((n) => Math.min(shown.length - 1, n + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setI((n) => Math.max(0, n - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); const m = shown[i]; if (m && !m.disabled) m.run(); }
  };
  return createPortal(
    <div className="fixed inset-0 grid justify-items-center items-start scrim" style={{ zIndex: 9999, paddingTop: "13vh" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Command palette" data-testid="command-palette" onKeyDown={key} className="pop w-[600px] max-w-[92vw] rounded-[16px] overflow-hidden" style={{ background: "#14161C", boxShadow: "0 0 0 1px var(--line), 0 32px 80px -12px rgba(0,0,0,.85)" }}>
        <div className="flex items-center gap-3 px-4 h-[54px]" style={{ borderBottom: "1px solid var(--line)" }}>
          <span aria-hidden className="mute text-[15px]">⌕</span>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a command: launch, version, glass, sign in, profile…" aria-label="Search commands" role="combobox" aria-expanded aria-controls="cmd-list" aria-activedescendant={shown[i] ? `cmd-${shown[i].id}` : undefined} className="bare flex-1 h-full bg-transparent border-0 text-[15px]" style={{ color: "var(--fg)" }} />
          <kbd className="text-[11px] mute px-1.5 py-0.5 rounded-[5px]" style={{ background: "rgba(255,255,255,.06)" }}>Esc</kbd>
        </div>
        <div id="cmd-list" ref={list} role="listbox" className="max-h-[380px] overflow-y-auto p-2">
          {shown.length === 0 && <div className="px-4 py-8 text-center text-[13px] mute">No command matches “{q}”.</div>}
          {shown.map((m, n) => (
            <div key={m.id}>
              {(n === 0 || shown[n - 1].group !== m.group) && <div className="px-3 pt-2 pb-1 text-[12px] font-medium mute">{m.group}</div>}
              <button id={`cmd-${m.id}`} data-i={n} role="option" aria-selected={n === i} aria-disabled={m.disabled} onMouseMove={() => setI(n)} onClick={() => !m.disabled && m.run()}
                className="w-full h-10 px-3 rounded-[9px] flex items-center justify-between gap-3 text-left text-[14px]" style={{ background: n === i ? "rgba(43,75,255,.18)" : "transparent", opacity: m.disabled ? 0.5 : 1, cursor: m.disabled ? "not-allowed" : "pointer" }}>
                <span className="truncate">{m.label}</span>
                {m.hint && <span className="text-[12px] mute truncate max-w-[45%]">{m.hint}</span>}
              </button>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 px-4 h-9 text-[11.5px] mute" style={{ borderTop: "1px solid var(--line)" }}><span>Up and Down to move</span><span>Enter run</span><span>Esc close</span></div>
      </div>
    </div>,
    document.body,
  );
}
