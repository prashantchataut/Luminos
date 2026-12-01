import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import NewInstanceModal from "./NewInstanceModal";
import { deleteInstance, duplicateInstance, openInstanceFolder, refreshInstances, switchInstance, useInstances } from "../state/instances";
import { setLaunchChoice } from "../state/client";

/** Instance selector with a prominent "+ New Instance" button beside it. Lives on Home and in the Sidebar. */
export default function InstanceSwitcher({ compact = false, up = false }: { compact?: boolean; up?: boolean }) {
  const { list, active, busy } = useInstances();
  const [open, setOpen] = useState(false), [modal, setModal] = useState(false), [note, setNote] = useState(""), [confirm, setConfirm] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { void refreshInstances(); }, []);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { setOpen(false); setConfirm(null); } };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", f); addEventListener("keydown", k);
    return () => { removeEventListener("mousedown", f); removeEventListener("keydown", k); };
  }, [open]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(""), 3600); return () => clearTimeout(t); }, [note]);
  const cur = list.find((i) => i.id === active) ?? list[0];
  const pick = (id: string) => { switchInstance(id, (mc) => setLaunchChoice({ gameVersion: mc })); setOpen(false); };
  const folder = async (id: string, kind: "instance" | "mods" | "logs" = "instance") => { try { await openInstanceFolder(id, kind); } catch (e) { setNote(e instanceof Error ? e.message : String(e)); } };
  const h = compact ? "h-9" : "h-[56px]";
  return (
    <div className={`relative flex ${compact ? "flex-col items-stretch" : "items-center"} gap-2`} ref={ref} data-testid="instance-switcher">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} aria-label={`Instance: ${cur?.name ?? ""}`} data-testid="instance-select"
        className={`${h} ${compact ? "px-3 w-full justify-between" : "pl-4 pr-3.5"} rounded-[12px] flex items-center gap-2.5 t press hover:bg-white/10`} style={{ background: "#171920", boxShadow: "0 0 0 1px rgba(255,255,255,.08)" }}>
        <span className={`${compact ? "text-[12.5px]" : "text-[14px]"} font-medium truncate`}>{cur?.name ?? "Luminos Client"}</span>
        {!compact && <span className="text-[12px] mute num">{cur?.mc}</span>}
        <Icon n="chev" s={14} />
      </button>
      <button onClick={() => setModal(true)} data-testid="new-instance" aria-label="New instance"
        className={`${h} ${compact ? "px-3 text-[12.5px] justify-center" : "px-5 text-[14px]"} rounded-[12px] font-semibold text-white flex items-center gap-1.5 t press hover:brightness-110 shrink-0`} style={{ background: "#2B4BFF", boxShadow: "0 6px 18px -8px rgba(43,75,255,.8)" }}>
        <span aria-hidden className="text-[18px] leading-none -mt-px">+</span>New Instance
      </button>
      {open && (
        <div role="listbox" aria-label="Instances" className="pop absolute left-0 z-40 w-[340px] rounded-[14px] p-2 max-h-[320px] overflow-y-auto" style={{ [up ? "bottom" : "top"]: "calc(100% + 8px)", background: "#14161C", boxShadow: "0 0 0 1px var(--line), 0 24px 50px -10px rgba(0,0,0,.8)" }}>
          {list.map((i) => (
            <div key={i.id} className="rounded-[10px] px-2.5 py-2 flex items-center gap-2 hover:bg-white/5" style={i.id === active ? { background: "rgba(43,75,255,.14)" } : undefined}>
              <button role="option" aria-selected={i.id === active} onClick={() => pick(i.id)} className="flex-1 min-w-0 text-left">
                <span className="block text-[13px] font-medium truncate">{i.name}</span>
                <span className="block text-[11.5px] mute num">Fabric · {i.mc} · {Math.round(i.ramMb / 1024)} GB</span>
              </button>
              {confirm === i.id ? (
                <><button className="text-[11.5px] px-2 h-7 rounded-md" style={{ background: "#7a1f2b", color: "#fff" }} onClick={async () => { setConfirm(null); if (await deleteInstance(i.id)) setNote(`Deleted ${i.name}`); }}>Delete</button><button className="text-[11.5px] px-2 h-7 rounded-md mute" onClick={() => setConfirm(null)}>Keep</button></>
              ) : (
                <>
                  <button className="text-[11.5px] px-2 h-7 rounded-md mute hover:text-[var(--fg)]" onClick={() => void folder(i.id)} aria-label={`Open folder of ${i.name}`}>Folder</button>
                  <button className="text-[11.5px] px-2 h-7 rounded-md mute hover:text-[var(--fg)]" disabled={busy} onClick={async () => { const c = await duplicateInstance(i.id); if (c) setNote(`Duplicated as ${c.name}`); }} aria-label={`Duplicate ${i.name}`}>Copy</button>
                  <button className="text-[11.5px] px-2 h-7 rounded-md mute hover:text-[#ff8a8a]" onClick={() => setConfirm(i.id)} aria-label={`Delete ${i.name}`}>Delete</button>
                </>
              )}
            </div>
          ))}
          <div className="flex gap-1.5 px-2 pt-2 mt-1" style={{ borderTop: "1px solid var(--line)" }}>
            <button className="text-[12px] h-8 px-2.5 rounded-md mute hover:text-[var(--fg)]" onClick={() => void folder(active, "mods")}>Open mods folder</button>
            <button className="text-[12px] h-8 px-2.5 rounded-md mute hover:text-[var(--fg)]" onClick={() => void folder(active, "logs")}>Open logs folder</button>
          </div>
        </div>
      )}
      {note && <div role="status" className="absolute left-0 z-40 text-[12px] px-3 py-1.5 rounded-lg" style={{ top: "calc(100% + 6px)", background: "#14161C", boxShadow: "0 0 0 1px var(--line)" }}>{note}</div>}
      {modal && <NewInstanceModal onClose={() => setModal(false)} onCreated={(i) => setLaunchChoice({ gameVersion: i.mc })} />}
    </div>
  );
}
