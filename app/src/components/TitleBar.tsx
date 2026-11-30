import { useEffect, useState, type ReactNode } from "react";
import { LuminosMark } from "./LuminosLogo";
import { isTauri } from "../lib/tauri-bridge";
import { IconSliders, IconMinus, IconRestore, IconMaximize, IconClose } from "./LuminosIcons";

/**
 * The window's own 38px title bar (decorations are off in tauri.conf.json). `data-tauri-drag-region` drags it, double-click toggles maximize,
 * and Minimize / Maximize / Close call the real window API. The launcher is never always-on-top.
 */
async function win() { return (await import("@tauri-apps/api/window")).getCurrentWindow(); }
const run = (f: (w: Awaited<ReturnType<typeof win>>) => Promise<unknown>) => { if (isTauri()) void win().then(f).catch((e) => console.warn("[luminos] window control failed", e)); };

const Btn = ({ label, glyph, onClick, danger = false }: { label: string; glyph: ReactNode; onClick: () => void; danger?: boolean }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} data-testid={`win-${label.toLowerCase()}`}
    className={`w-[46px] h-full grid place-items-center t text-[18px] leading-none ${danger ? "hover:!bg-[#E5484D] hover:!text-white" : "hover:bg-white/5 hover:text-white"}`} style={{ color: "var(--mute)" }}>{glyph}</button>
);

export default function TitleBar({ version, cluster, onWizard, onPalette }: { version: string; cluster: string; onWizard: () => void; onPalette?: () => void }) {
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void) | undefined, live = true;
    void win().then(async (w) => { const sync = async () => { const m = await w.isMaximized(); if (live) setMax(m); }; await sync(); off = await w.onResized(() => void sync()); }).catch(() => {});
    return () => { live = false; off?.(); };
  }, []);
  return (
    <header data-tauri-drag-region onDoubleClick={() => run((w) => w.toggleMaximize())} className="h-[38px] shrink-0 grid items-center select-none" style={{ gridTemplateColumns: "1fr auto 1fr", background: "transparent", position: "relative", zIndex: 3 }}>
      <div data-tauri-drag-region className="flex items-center pl-3 h-full">
        <span data-tauri-drag-region className="inline-flex items-center gap-2 pointer-events-none"><LuminosMark size={16} /><span className="text-[12.5px] font-medium" style={{ color: "var(--mute)" }}>Luminos</span></span>
      </div>
      <div data-tauri-drag-region className="flex items-center gap-2 pointer-events-none" data-testid="cluster-indicator">
        <span aria-hidden className="w-1.5 h-1.5 rounded-full" style={{ background: "var(--ok)" }} />
        <span data-tauri-drag-region className="text-[12px] font-medium" style={{ color: "var(--mute)" }}>{cluster}</span>
      </div>
      <div className="flex h-full justify-end items-center" onDoubleClick={(e) => e.stopPropagation()}>
        {onPalette && <button type="button" onClick={onPalette} data-testid="open-palette" aria-label="Open command palette (Ctrl+K)" title="Command palette (Ctrl+K)" className="h-[26px] pl-3 pr-2 mr-2 rounded-[7px] text-[12px] t hover:bg-white/5 inline-flex items-center gap-3" style={{ color: "var(--mute)", background: "rgba(255,255,255,.04)" }}>Search commands<kbd className="text-[10.5px] px-1.5 rounded-[4px]" style={{ background: "rgba(255,255,255,.07)" }}>Ctrl K</kbd></button>}
        <button type="button" onClick={onWizard} data-testid="open-wizard" className="h-[26px] px-3 mr-2 rounded-[7px] text-[12px] font-medium t hover:bg-white/5" style={{ color: "var(--mute)" }}><span className="inline-flex items-center gap-1.5"><IconSliders size={16} />Setup Guide</span></button>
        <Btn label="Minimize" glyph={<IconMinus size={16} />} onClick={() => run((w) => w.minimize())} />
        <Btn label={max ? "Restore" : "Maximize"} glyph={max ? <IconRestore size={16} /> : <IconMaximize size={16} />} onClick={() => run((w) => w.toggleMaximize())} />
        <Btn label="Close" glyph={<IconClose size={16} />} danger onClick={() => run((w) => w.close())} />
      </div>
    </header>
  );
}
