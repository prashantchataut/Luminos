import { useCallback, useEffect, useState } from "react";
import Page from "../components/Page";
import { Modal, Slider, Switch } from "../components/ui";
import { Icon } from "../components/Icon";
import { IconPlus } from "../components/LuminosIcons";
import { BUNDLES, type BundleId } from "../state/appearance";
import { setLaunchChoice, useClient } from "../state/client";
import { MC_VERSIONS } from "../data/launcher";
import { getCatalog } from "../state/versions";
import { launchGame } from "../state/launch";
import { safeInvoke, isTauri } from "../lib/tauri-bridge";
import type { Boot } from "../App";
import { IconCheck } from "../components/LuminosIcons";

/** Atmosphere per Minecraft generation: sky top, sky bottom, hills, sun/moon. */
export type Instance = { id: string; name: string; mc: string; tag: string; loader: string; loaderVer: string; bundle: BundleId; ramMb: number; java: 8 | 17 | 21 | 25; copyMods: boolean };
const javaFor = (mc: string): 8 | 17 | 21 | 25 => { const [ma, mi, pa] = mc.split(".").map(Number); if (ma >= 26) return 25; return mi > 20 || (mi === 20 && (pa ?? 0) >= 5) ? 21 : mi >= 18 ? 17 : 8; };
const SEED: Instance[] = [
  { id: "c-1214", name: "Luminos 1.21.4 Latest", mc: "1.21.4", tag: "Latest", loader: "Fabric", loaderVer: "0.16.10", bundle: "max", ramMb: 4096, java: 21, copyMods: true },
  { id: "c-1211", name: "Luminos 1.21.1 Stable", mc: "1.21.1", tag: "Stable", loader: "Fabric", loaderVer: "0.16.10", bundle: "max", ramMb: 4096, java: 21, copyMods: true },
  { id: "c-1204", name: "Luminos 1.20.4 Competitive", mc: "1.20.4", tag: "Competitive", loader: "Fabric", loaderVer: "0.15.11", bundle: "pvp", ramMb: 3072, java: 17, copyMods: true },
  { id: "c-1201", name: "Luminos 1.20.1 Modded", mc: "1.20.1", tag: "Modded", loader: "Fabric", loaderVer: "0.15.11", bundle: "skyblock", ramMb: 6144, java: 17, copyMods: false },
  { id: "c-189", name: "Luminos 1.8.9 Legacy", mc: "1.8.9", tag: "Legacy Ornithe/Fabric", loader: "Ornithe", loaderVer: "0.14.0", bundle: "vanilla", ramMb: 2048, java: 8, copyMods: true },
];
const KEY = "luminos.clusters.v1";
const load = (): Instance[] => { try { const j = JSON.parse(localStorage.getItem(KEY) || "null"); if (Array.isArray(j) && j.length) return j; } catch { /* first run */ } return SEED; };

function Drawer({ cl, patch, onClose, active, onActive, toast }: { cl: Instance; patch: (p: Partial<Instance>) => void; onClose: () => void; active: boolean; onActive: () => void; toast: (m: string) => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const R = ({ l, children }: { l: string; children: React.ReactNode }) => <div className="flex items-center justify-between gap-4 min-h-[40px]"><span className="text-[12.5px]">{l}</span>{children}</div>;
  const folder = async () => { const r = await safeInvoke<string | "__failed__">("open_instance_folder", { id: cl.id, mc: cl.mc, kind: "game" }, "__failed__"); if (r === "__failed__") toast(isTauri() ? "The folder does not exist yet. Launch once to create it." : "Opening folders works in the desktop app."); };
  return (
    <aside role="dialog" aria-label={`${cl.name} settings`} data-testid="cluster-drawer" className="drawer absolute right-0 top-0 bottom-0 w-[440px] z-30 flex flex-col" style={{ background: "var(--elev)", borderLeft: "1px solid var(--line-strong)", boxShadow: "-24px 0 60px rgba(0,0,0,.45)" }}>
      <div className="px-6 pt-5 pb-4 flex items-start gap-3" style={{ borderBottom: "1px solid var(--line)" }}>
        <div className="flex-1 min-w-0"><h2 className="m-0 text-[18px] font-semibold truncate" style={{ letterSpacing: "-0.02em" }}>{cl.name}</h2><div className="text-[12px] mt-1" style={{ color: "var(--mute)" }}>Minecraft {cl.mc} · Java {cl.java} ready</div></div>
        <button aria-label="Close" className="grid place-items-center w-8 h-8 rounded-lg t hover:bg-white/5" onClick={onClose}><Icon n="close" s={16} /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-1">
        <R l="Game version"><select className="sel" aria-label="Game version" value={cl.mc} onChange={(e) => patch({ mc: e.target.value, java: javaFor(e.target.value) })}>{MC_VERSIONS.map((v) => <option key={v.id}>{v.id}</option>)}</select></R>
        <R l="Loader version"><select className="sel" aria-label="Loader version" value={cl.loaderVer} onChange={(e) => patch({ loaderVer: e.target.value })}>{["0.16.10", "0.16.9", "0.15.11", "0.14.0"].map((v) => <option key={v}>{v}</option>)}</select></R>
        <R l="Mod bundle"><select className="sel" aria-label="Mod bundle" value={cl.bundle} onChange={(e) => patch({ bundle: e.target.value as BundleId })}>{Object.entries(BUNDLES).map(([id, b]) => <option key={id} value={id}>{b.name}</option>)}</select></R>
        <R l="Java runtime"><div className="flex gap-1.5" role="radiogroup" aria-label="Java runtime">{([21, 17, 8] as const).map((j) => <button key={j} role="radio" aria-checked={cl.java === j} onClick={() => patch({ java: j })} className="pill mono !h-8" aria-pressed={cl.java === j}>Java {j}</button>)}</div></R>
        <div className="py-2"><div className="flex items-center justify-between mb-1"><span className="text-[12.5px]">Memory (-Xmx)</span><span className="mono text-[13px] font-bold">{cl.ramMb.toLocaleString("en-US")} MB</span></div><Slider value={cl.ramMb} min={1024} max={12288} step={256} onChange={(v) => patch({ ramMb: v })} label="Instance memory" w={376} /></div>
        <R l="Copy Mod Files"><Switch on={cl.copyMods} onChange={(v) => patch({ copyMods: v })} label="Copy mod files" /></R>
      </div>
      <div className="px-6 py-4 space-y-2" style={{ borderTop: "1px solid var(--line)" }}>
        <div className="flex gap-2"><button className="btn-quiet !h-9 flex-1" onClick={() => void folder()}>Open Instance Folder</button><button className="btn-quiet !h-9 flex-1" onClick={() => toast(isTauri() ? "Launch logs open from the Quit Game drawer while a launch runs." : "Launch logs appear here in the desktop app.")}>View Launch Logs</button></div>
        <button className="btn-primary w-full !h-10" onClick={onActive} disabled={active} style={{ opacity: active ? .6 : 1 }}>{active ? <span className="inline-flex items-center gap-1.5"><IconCheck size={16} />Active cluster</span> : `Make active · launch ${cl.mc}`}</button>
      </div>
    </aside>
  );
}

export default function Instances({ boot }: { boot: Boot }) {
  const c = useClient();
  const [list, setList] = useState<Instance[]>(load), [sel, setSel] = useState<string | null>(() => new URLSearchParams(location.search).get("cluster")), [create, setCreate] = useState(false), [toast, setToast] = useState("");
  const [nn, setNn] = useState(""), [nmc, setNmc] = useState("1.21.4"), [nb, setNb] = useState<BundleId>("max");
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* quota */ } }, [list]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 3600); return () => clearTimeout(t); }, [toast]);
  const patch = useCallback((id: string, p: Partial<Instance>) => setList((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x))), []);
  const real = boot.instances.length;
  const make = async () => {
    const name = nn.trim() || `Luminos ${nmc}`; const cl: Instance = { id: "c-" + Date.now(), name, mc: nmc, tag: "Custom", loader: "Fabric", loaderVer: "0.16.10", bundle: nb, ramMb: 4096, java: javaFor(nmc), copyMods: true };
    setList((l) => [...l, cl]); setCreate(false); setNn(""); setSel(cl.id);
    if (isTauri()) { const r = await safeInvoke<unknown>("create_instance", { name, mc: nmc, withPreset: true }, "__failed__", 180000); setToast(r === "__failed__" ? "Instance saved. The game files could not be prepared yet; the first launch retries." : "Instance created and game files prepared."); }
  };
  const cur = list.find((x) => x.id === sel);
  return (
    <div className="relative h-full min-h-0 overflow-hidden">
      <Page>
        <div className="flex items-end justify-between gap-6 mb-6"><div><h1 className="title">Instances</h1><p className="m-0 mt-1 text-[13px]" style={{ color: "var(--mute)" }}>{list.length} version clusters{isTauri() ? ` · ${real} prepared on this PC` : ""} · active: MC {c.prefs.gameVersion}</p></div>
          <button className="btn-primary" onClick={() => setCreate(true)} data-testid="create-cluster">+ Create New Instance</button></div>
        <div data-testid="cluster-grid" className="divide" style={{ borderTop: "1px solid var(--line)" }}>
          {list.map((cl) => { const act = c.prefs.gameVersion === cl.mc; return (
            <div key={cl.id} role="button" tabIndex={0} onClick={() => setSel(cl.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setSel(cl.id)} data-cluster={cl.mc}
              className="group grid items-center gap-6 h-[76px] px-3 -mx-3 rounded-[10px] cursor-pointer t hover:bg-white/[.03]" style={{ gridTemplateColumns: "120px minmax(0,1fr) 150px 120px", background: sel === cl.id ? "rgba(255,255,255,.04)" : undefined }}>
              <span className="text-[26px] font-semibold num" style={{ letterSpacing: "-0.03em" }}>{cl.mc}</span>
              <span className="min-w-0"><span className="block text-[15px] font-medium truncate">{cl.name}</span><span className="block text-[13px] mute truncate">{cl.loader} · {BUNDLES[cl.bundle].name}</span></span>
              <span className="text-[13px] mute num">{(cl.ramMb / 1024).toFixed(cl.ramMb % 1024 ? 1 : 0)} GB · Java {cl.java}</span>
              <span className="flex justify-end items-center gap-3">
                {act && <span className="text-[13px]" style={{ color: "var(--ok)" }}>Active</span>}
                <button aria-label={`Play ${cl.name}`} onClick={(e) => { e.stopPropagation(); setLaunchChoice({ gameVersion: cl.mc, enginePreset: BUNDLES[cl.bundle].engine as never }); void launchGame(boot.instances); }} className="h-9 px-4 rounded-[8px] text-[13px] font-semibold flex items-center gap-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 t" style={{ background: "var(--accent)", color: "var(--accent-fg)", boxShadow: "var(--hi)" }}><Icon n="play" s={11} fill />Play</button>
              </span>
            </div>); })}
        </div>
      </Page>
      {cur && <Drawer cl={cur} patch={(p) => patch(cur.id, p)} onClose={() => setSel(null)} active={c.prefs.gameVersion === cur.mc} onActive={() => { setLaunchChoice({ gameVersion: cur.mc, enginePreset: BUNDLES[cur.bundle].engine as never }); setToast(`Active cluster: ${cur.name}`); }} toast={setToast} />}
      {create && (
        <Modal title="Create New Instance" onClose={() => setCreate(false)} w={460}>
          <div className="space-y-4">
            <input className="field !pl-3.5" aria-label="Instance name" placeholder={`Luminos ${nmc}`} value={nn} onChange={(e) => setNn(e.target.value)} autoFocus />
            <div className="flex items-center justify-between"><span className="text-[13px]">Minecraft version</span><select className="sel" aria-label="New cluster version" value={nmc} onChange={(e) => setNmc(e.target.value)}>{MC_VERSIONS.map((v) => <option key={v.id}>{v.id}</option>)}</select></div>
            <div className="flex items-center justify-between"><span className="text-[13px]">Mod bundle</span><select className="sel" aria-label="New cluster bundle" value={nb} onChange={(e) => setNb(e.target.value as BundleId)}>{Object.entries(BUNDLES).map(([id, b]) => <option key={id} value={id}>{b.name}</option>)}</select></div>
            <div className="mono text-[11.5px]" style={{ color: "var(--mute)" }}>Fabric · Java {javaFor(nmc)} (portable, auto-managed)</div>
            <div className="flex justify-end gap-3 pt-1"><button className="btn-quiet" onClick={() => setCreate(false)}>Cancel</button><button className="btn-primary" onClick={() => void make()}>Create Instance</button></div>
          </div>
        </Modal>
      )}
      {toast && <div role="status" className="pop fixed bottom-6 left-1/2 -translate-x-1/2 min-h-10 py-2 px-5 rounded-full text-[13px] flex items-center z-50" style={{ background: "var(--elev)", border: "1px solid var(--line-strong)", boxShadow: "0 8px 30px rgba(0,0,0,.5)" }}>{toast}</div>}
    </div>
  );
}
