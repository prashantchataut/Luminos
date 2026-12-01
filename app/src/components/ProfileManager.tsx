import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { Modal } from "./ui";
import { MODULES } from "../data/modules";
import { JVM_PRESETS, MAX_RAM_MB, MIN_RAM_MB, activeProfile, applyProfile, cloneProfile, deleteProfile, exportProfile, importProfile, openProfileFolder, refreshProfiles, saveProfile, useProfiles, type Profile } from "../state/profiles";
import { UNSUPPORTED } from "../state/versions";

const BLUE = "#2B4BFF";
const gb = (mb: number) => `${(mb / 1024).toFixed(mb % 1024 ? 1 : 0)} GB`;
const VERSIONS = ["26.1.2", "26.1", "1.21.11", "1.21.4", "1.20.4", "1.19.4", "1.16.5", "1.8.9"];
const field = { background: "var(--surface-2)", color: "var(--fg)" } as const;

export const openProfiles = () => dispatchEvent(new Event("luminos:profiles"));

/** Pill next to the version pill on the Home launch bar: shows the active profile and switches in one click. */
export function ProfilePill() {
  const s = useProfiles(), cur = activeProfile(s);
  const [open, setOpen] = useState(false), [note, setNote] = useState("");
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  const place = useCallback(() => { const r = btn.current?.getBoundingClientRect(); if (r) setPos({ left: Math.max(12, Math.min(r.left, innerWidth - 332)), bottom: innerHeight - r.top + 10 }); }, []);
  useLayoutEffect(() => { if (open) place(); }, [open, place]);
  useEffect(() => { void refreshProfiles(); }, []);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", down); addEventListener("keydown", key); addEventListener("resize", place);
    return () => { removeEventListener("mousedown", down); removeEventListener("keydown", key); removeEventListener("resize", place); };
  }, [open, place]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(""), 4200); return () => clearTimeout(t); }, [note]);
  return (
    <>
      <button ref={btn} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }} aria-haspopup="listbox" aria-expanded={open} data-testid="profile-pill" title="Switch profile"
        className="h-[56px] pl-4 pr-4 rounded-[12px] flex items-center gap-2.5 t press hover:bg-white/10" style={{ background: "#171920", boxShadow: "0 0 0 1px rgba(255,255,255,.08)" }}>
        <Icon n="profile" s={16} /><span className="text-[14px] font-medium max-w-[150px] truncate">{cur.name}</span><Icon n="chev" s={14} />
      </button>
      {open && pos && createPortal(
        <div ref={pop} role="listbox" aria-label="Profile" data-testid="profile-popover" className="pop fixed w-[320px] rounded-[12px] p-2" style={{ left: pos.left, bottom: pos.bottom, zIndex: 9999, background: "#14161C", boxShadow: "0 0 0 1px var(--line), 0 24px 50px -10px rgba(0,0,0,.8)" }}>
          <div className="px-3 pt-2 pb-1 text-[13px] mute">Profile</div>
          {s.profiles.map((p) => (
            <button key={p.id} role="option" aria-selected={p.id === cur.id} onClick={() => { setOpen(false); void applyProfile(p.id).then(setNote); }} className="w-full min-h-[44px] px-3 py-1.5 rounded-[8px] flex items-center justify-between gap-3 text-left t hover:bg-white/5">
              <span className="min-w-0"><span className="block text-[14px] truncate">{p.name}</span><span className="block text-[11.5px] mute num">{p.mcVersion} · {gb(p.memoryMb)} · {JVM_PRESETS.find((j) => j.id === p.jvmPreset)?.label}</span></span>
              {p.id === cur.id && <Icon n="check" s={14} />}
            </button>
          ))}
          <div className="mx-3 my-2 hairline" />
          <button onClick={() => { setOpen(false); openProfiles(); }} data-testid="manage-profiles" className="w-full h-9 px-3 rounded-[8px] flex items-center gap-2 text-[13px] t hover:bg-white/5"><Icon n="sliders" s={14} />Manage profiles…</button>
        </div>, document.body)}
      {note && createPortal(<div role="status" className="pop fixed bottom-6 left-1/2 -translate-x-1/2 min-h-10 py-2 px-5 rounded-full text-[13px] flex items-center z-[10000] max-w-[80vw] glass">{note}</div>, document.body)}
    </>
  );
}

/** Create, edit, clone, export, import and apply profiles. Built-ins are read-only (clone to edit). */
export function ProfileManager({ onClose }: { onClose: () => void }) {
  const s = useProfiles();
  const [sel, setSel] = useState(s.active), [draft, setDraft] = useState<Profile | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [imp, setImp] = useState<string | null>(null), [modInput, setModInput] = useState(""), [exported, setExported] = useState<string | null>(null);
  const cur = s.profiles.find((p) => p.id === sel) ?? s.profiles[0];
  useEffect(() => { void refreshProfiles(); }, []);
  useEffect(() => { setDraft(cur ? { ...cur } : null); setExported(null); }, [cur?.id, s.profiles]);
  const p = draft ?? cur;
  const dirty = !!draft && !!cur && JSON.stringify(draft) !== JSON.stringify(cur);
  const run = async (f: () => Promise<string | void>) => { try { const t = await f(); if (t) setMsg({ ok: true, text: t }); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); } };
  if (!p) return null;
  const ro = p.builtin, blocked = UNSUPPORTED.some((u) => u.id === p.mcVersion);
  const patch = (x: Partial<Profile>) => setDraft({ ...p, ...x });
  const toggleList = (k: "modules" | "mods", v: string) => patch({ [k]: p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v] } as Partial<Profile>);
  const addMod = () => { const v = modInput.trim().toLowerCase(); if (!/^[a-z0-9._-]{1,64}$/.test(v)) { setMsg({ ok: false, text: "Use a Modrinth project slug, like sodium or ferrite-core." }); return; } if (!p.mods.includes(v)) patch({ mods: [...p.mods, v] }); setModInput(""); };
  return (
    <Modal title="Profiles" onClose={onClose} w={900}>
      <div className="flex gap-5" data-testid="profile-manager" style={{ minHeight: 460 }}>
        <div className="w-[236px] shrink-0 flex flex-col gap-1">
          {s.profiles.map((x) => (
            <button key={x.id} onClick={() => setSel(x.id)} aria-pressed={x.id === cur.id} className="w-full px-3 py-2 rounded-[10px] text-left t hover:bg-white/5" style={x.id === cur.id ? { background: "var(--surface-2)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.08)" } : undefined}>
              <span className="flex items-center justify-between gap-2"><span className="text-[13.5px] font-medium truncate">{x.name}</span>{x.id === s.active && <span className="text-[10.5px] font-semibold px-1.5 rounded-full" style={{ background: "rgba(43,75,255,.2)", color: "#9DB0FF" }}>Active</span>}</span>
              <span className="block text-[11.5px] mute num">{x.mcVersion} · {gb(x.memoryMb)}{x.builtin ? " · Built-in" : ""}</span>
            </button>
          ))}
          <div className="mt-auto pt-3 flex flex-col gap-2">
            <button className="h-9 rounded-[10px] text-[13px] card t flex items-center justify-center gap-2" onClick={() => void run(async () => { const n = await saveProfile({ id: "", name: "New profile", mcVersion: "1.21.11", memoryMb: 4096, jvmPreset: "balanced", modules: ["fps", "keystrokes"], mods: ["sodium"], builtin: false, created: 0 }); setSel(n.id); return `Created ${n.name}.`; })}><Icon n="plus" s={14} />New profile</button>
            <button className="h-9 rounded-[10px] text-[13px] card t flex items-center justify-center gap-2" onClick={() => { setImp(imp === null ? "" : null); setMsg(null); }}><Icon n="upload" s={14} />Import JSON…</button>
          </div>
        </div>
        <div className="flex-1 min-w-0 flex flex-col gap-4">
          {imp !== null ? (
            <div className="flex flex-col gap-3" data-testid="profile-import">
              <p className="m-0 text-[13px] mute">Paste profile JSON exported from Luminos. It is checked before anything is saved, and it always becomes a new profile.</p>
              <textarea value={imp} onChange={(e) => setImp(e.target.value)} aria-label="Profile JSON" spellCheck={false} className="w-full h-[250px] p-3 rounded-[10px] text-[12px] font-mono outline-none resize-none" style={field} placeholder='{ "luminosProfile": 1, "profile": { "name": "…", "mcVersion": "1.21.11" } }' />
              <div className="flex gap-3 justify-end"><button className="h-9 px-4 rounded-[10px] text-[13px] card t" onClick={() => setImp(null)}>Cancel</button><button className="h-9 px-5 rounded-[10px] text-[13px] font-semibold text-white t press" style={{ background: BLUE }} onClick={() => void run(async () => { const n = await importProfile(imp); setSel(n.id); setImp(null); return `Imported ${n.name}.`; })}>Import</button></div>
            </div>
          ) : (<>
            <div className="grid grid-cols-[1fr_150px] gap-3">
              <label className="block"><span className="block text-[12px] mute mb-1">Name</span><input value={p.name} disabled={ro} maxLength={40} onChange={(e) => patch({ name: e.target.value })} aria-label="Profile name" className="w-full h-[40px] px-3 rounded-[10px] text-[14px] outline-none disabled:opacity-70" style={field} /></label>
              <label className="block"><span className="block text-[12px] mute mb-1">Minecraft</span><input value={p.mcVersion} disabled={ro} list="profile-versions" onChange={(e) => patch({ mcVersion: e.target.value })} aria-label="Minecraft version" className="w-full h-[40px] px-3 rounded-[10px] text-[14px] num outline-none disabled:opacity-70" style={field} /><datalist id="profile-versions">{VERSIONS.map((v) => <option key={v} value={v} />)}</datalist></label>
            </div>
            {blocked && <div role="note" className="text-[12.5px] rounded-[10px] px-3 py-2" style={{ background: "rgba(245,158,11,.1)", color: "#FCD34D", boxShadow: "0 0 0 1px rgba(245,158,11,.3)" }}>Minecraft {p.mcVersion} needs Legacy Fabric, which Luminos does not launch yet. The profile's RAM, flags and modules still apply; the version stays as it is.</div>}
            <div className="grid grid-cols-2 gap-4">
              <div><div className="flex items-baseline justify-between mb-1"><span className="text-[12px] mute">Memory</span><span className="text-[13px] num font-medium" data-testid="profile-ram">{gb(p.memoryMb)}</span></div>
                <input type="range" min={MIN_RAM_MB} max={MAX_RAM_MB} step={512} value={p.memoryMb} disabled={ro} onChange={(e) => patch({ memoryMb: +e.target.value })} aria-label="Allocated RAM" className="w-full" style={{ accentColor: BLUE }} />
                <div className="flex justify-between text-[10.5px] mute num"><span>2 GB</span><span>4</span><span>8</span><span>16 GB</span></div></div>
              <label className="block"><span className="block text-[12px] mute mb-1">JVM flags</span><select value={p.jvmPreset} disabled={ro} onChange={(e) => patch({ jvmPreset: e.target.value })} aria-label="JVM flag preset" className="w-full h-[40px] px-3 rounded-[10px] text-[14px] outline-none disabled:opacity-70" style={field}>{JVM_PRESETS.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select><span className="block text-[11.5px] mute mt-1">{JVM_PRESETS.find((j) => j.id === p.jvmPreset)?.blurb}</span></label>
            </div>
            <div><div className="text-[12px] mute mb-1.5">Modules <span className="num">({p.modules.length})</span></div>
              <div className="flex flex-wrap gap-1.5 max-h-[106px] overflow-y-auto pr-1">{MODULES.map((m) => { const on = p.modules.includes(m.id); return <button key={m.id} disabled={ro} aria-pressed={on} onClick={() => toggleList("modules", m.id)} className="h-[26px] px-2.5 rounded-[7px] text-[11.5px] t disabled:cursor-default" style={on ? { background: "rgba(43,75,255,.22)", color: "#C7D2FF", boxShadow: "inset 0 0 0 1px rgba(43,75,255,.55)" } : { background: "var(--surface-2)", color: "var(--mute)" }}>{m.name}</button>; })}</div></div>
            <div><div className="text-[12px] mute mb-1.5">Custom Modrinth mods <span className="num">({p.mods.length})</span></div>
              <div className="flex flex-wrap items-center gap-1.5">{p.mods.map((m) => <span key={m} className="h-[26px] pl-2.5 pr-1.5 rounded-[7px] text-[11.5px] inline-flex items-center gap-1.5" style={{ background: "var(--surface-2)" }}>{m}{!ro && <button aria-label={`Remove ${m}`} onClick={() => toggleList("mods", m)} className="grid place-items-center w-4 h-4 mute hover:text-white"><Icon n="close" s={11} /></button>}</span>)}
                {!ro && <input value={modInput} onChange={(e) => setModInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addMod()} placeholder="Add slug, press Enter" aria-label="Add Modrinth mod slug" className="h-[26px] px-2.5 rounded-[7px] text-[11.5px] outline-none w-[160px]" style={field} />}
                {p.mods.length === 0 && ro && <span className="text-[12px] mute">None. This profile runs without Fabric mods.</span>}</div></div>
            {exported && <pre aria-label="Exported profile JSON" className="m-0 max-h-[96px] overflow-auto rounded-[10px] p-3 text-[11px] font-mono select-text" style={{ background: "#0B0D12", color: "#B6C0D0" }}>{exported}</pre>}
          </>)}
          {msg && <div role={msg.ok ? "status" : "alert"} className="text-[12.5px]" style={{ color: msg.ok ? "#86EFAC" : "var(--bad, #F87171)" }}>{msg.text}</div>}
          {imp === null && (
            <div className="mt-auto flex items-center gap-2 flex-wrap pt-1">
              <button data-testid="use-profile" className="h-10 px-5 rounded-[10px] text-[13.5px] font-semibold text-white t press" style={{ background: BLUE }} onClick={() => void run(async () => { const t = await applyProfile(p.id); return t; })}>{p.id === s.active ? "Reapply profile" : "Use this profile"}</button>
              {!ro && <button disabled={!dirty} className="h-10 px-4 rounded-[10px] text-[13px] card t disabled:opacity-40" onClick={() => void run(async () => { const n = await saveProfile(p); return `Saved ${n.name}.`; })}>Save changes</button>}
              <button className="h-10 px-3.5 rounded-[10px] text-[13px] card t" onClick={() => void run(async () => { const n = await cloneProfile(p.id); setSel(n.id); return `Cloned to ${n.name}.`; })}>Clone</button>
              <button className="h-10 px-3.5 rounded-[10px] text-[13px] card t" onClick={() => void run(async () => { const r = await exportProfile(p.id); setExported(r.json); try { await navigator.clipboard.writeText(r.json); } catch { /* clipboard may be blocked; the JSON is shown below */ } return r.file ? `Copied, and saved to ${r.file}` : "Copied to the clipboard."; })}>Export</button>
              <button className="h-10 px-3.5 rounded-[10px] text-[13px] card t flex items-center gap-2" onClick={() => void run(async () => { const d = await openProfileFolder(p.id); return `Opened ${d}`; })}><Icon n="folder" s={14} />Open instance folder</button>
              {!ro && <button aria-label="Delete profile" title="Delete profile" className="h-10 w-10 ml-auto rounded-[10px] grid place-items-center card t hover:text-[#F87171]" onClick={() => void run(async () => { const name = p.name; await deleteProfile(p.id); setSel("latest-2026"); return `Deleted ${name}.`; })}><Icon n="trash" s={15} /></button>}
            </div>)}
        </div>
      </div>
    </Modal>
  );
}
