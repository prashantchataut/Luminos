import { useEffect, useMemo, useRef, useState } from "react";
import Page from "../components/Page";
import { Icon } from "../components/Icon";
import { Modal, PageHeader, Switch } from "../components/ui";
import { MODULES } from "../data/modules";
import { flatVersions, useCatalog } from "../state/versions";
import {
  FLAG_PRESETS, clampRam, cloneProfile, deleteProfile, exportProfile, gb, importProfile, knownModules,
  loadProfiles, moduleName, openProfileFolder, saveProfile, useProfile, useProfiles, type Profile,
} from "../state/profiles";

/**
 * Profiles: a named setup that decides the version, the heap, the JVM flags and which client modules are on.
 *
 * Editing happens in one sheet, not in a grid of inputs: a player changes what they came for (RAM, version, modules)
 * and saves once. The active profile is the one the Launch bar starts, so both places show the same pill.
 */

const COLOR_HUES = ["#6F8BF5", "#E08A5B", "#63B98C", "#C98BD9"];

function useToast() {
  const [msg, setMsg] = useState("");
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(""), 4200); return () => clearTimeout(t); }, [msg]);
  return [msg, setMsg] as const;
}

function ModChip({ on, label }: { on: boolean; label: string }) {
  return (
    <span className="h-[26px] px-2.5 rounded-full text-[11.5px] grid place-items-center shrink-0" style={{ background: on ? "color-mix(in srgb, var(--accent) 16%, var(--surface-2))" : "var(--surface-2)", color: on ? "var(--accent-text)" : "var(--mute)" }}>{label}</span>
  );
}

export default function Profiles({ go }: { go: (r: string) => void }) {
  const store = useProfiles();
  const cat = useCatalog();
  const [toast, setToast] = useToast();
  const [editing, setEditing] = useState<Profile | null>(null);
  const [creating, setCreating] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [pending, setPending] = useState("");
  const [tab, setTab] = useState<"profiles" | "mods">("profiles");

  useEffect(() => { void loadProfiles(cat.groups[0]?.versions[0]?.id); }, []);

  const versions = useMemo(() => flatVersions(cat).map((v) => v.id), [cat]);
  const active = store.current;
  const counts = (p: Profile) => `${p.modules.length} modules${p.mods.length ? ` · ${p.mods.length} mod${p.mods.length === 1 ? "" : "s"}` : ""}`;

  const act = async (p: Profile) => {
    if (!p.launchable) { setToast(`${p.name} is kept for reference. Luminos cannot start Minecraft ${p.mc} yet: Fabric Loader needs 1.14 or newer.`); return; }
    await useProfile(p.id);
    setToast(`Active profile: ${p.name} · Minecraft ${p.mc} · ${p.memoryLabel}. ${knownModules(p.modules).length} modules switched on; the launch applies the heap and flags.`);
  };

  return (
    <Page>
      <div data-testid="page-profiles">
      <PageHeader
        kicker={`${store.profiles.length} profiles · active: ${store.current?.name ?? "none"}`}
        title="Profiles"
        sub="Each profile is its own setup: version, memory, JVM flags and the client modules that are on."
        right={
          <div className="flex items-center gap-2">
            <button className="pill" onClick={() => setImportOpen(true)}><Icon n="upload" s={15} />Import</button>
            <button className="btn-primary" onClick={() => setCreating(true)}><Icon n="plus" s={15} w={2.2} />New profile</button>
          </div>
        }
      />

      <div className="flex items-center gap-2 mb-6">
        {([["profiles", "Profiles"], ["mods", "Module sets"]] as const).map(([id, label]) => (
          <button key={id} className="pill" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
        <span className="ml-auto text-[12.5px] mute">Stored in <span className="mono">{store.file}</span></span>
      </div>

      {tab === "profiles" ? (
      <div className="grid gap-3 grid-cols-1 lg:grid-cols-2">
        {store.profiles.map((p) => {
          const isActive = store.active === p.id;
          return (
            <section key={p.id} aria-labelledby={`p-${p.id}`} className="rounded-[14px] p-5 flex flex-col gap-3.5" style={{ background: "var(--surface)", boxShadow: isActive ? "inset 0 0 0 1.5px var(--accent)" : "inset 0 0 0 1px var(--line)" }}>
              <div className="flex items-start gap-3.5">
                <span className="grid place-items-center w-11 h-11 rounded-[12px] shrink-0" style={{ background: "var(--surface-2)", color: COLOR_HUES[p.color % 4] }}><Icon n={p.loader === "vanilla" ? "layers" : p.mc.startsWith("1.8") ? "bolt" : "profile"} s={21} /></span>
                <div className="min-w-0 flex-1">
                  <h2 id={`p-${p.id}`} className="m-0 text-[15.5px] font-semibold flex items-center gap-2 truncate">
                    {p.name}
                    {isActive && <span className="text-[11px] px-2 h-[20px] grid place-items-center rounded-full" style={{ background: "color-mix(in srgb, var(--accent) 18%, transparent)", color: "var(--accent-text)" }}>Active</span>}
                    {!p.launchable && <span className="text-[11px] px-2 h-[20px] grid place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--mute)" }}>Not launchable</span>}
                  </h2>
                  <p className="m-0 mt-1 text-[12.5px] leading-snug" style={{ color: "var(--mute)" }}>{p.description}</p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 text-[12.5px] flex-wrap" style={{ color: "var(--mute)" }}>
                <span className="inline-flex items-center gap-1.5"><Icon n="layers" s={13} />Minecraft <span className="num font-medium" style={{ color: "var(--fg)" }}>{p.mc}</span></span>
                <span aria-hidden>·</span>
                <span className="num font-medium" style={{ color: "var(--fg)" }}>{p.memoryLabel}</span>
                <span>heap</span>
                <span aria-hidden>·</span>
                <span>Java {p.java}</span>
                <span aria-hidden>·</span>
                <span className="truncate">{p.presetLabel.split(" (")[0]}</span>
              </div>

              <div className="flex flex-wrap gap-1.5">{knownModules(p.modules).slice(0, 5).map((m) => <ModChip key={m} on label={moduleName(m)} />)}{p.modules.length > 5 && <ModChip on={false} label={`+${p.modules.length - 5}`} />}{p.mods.map((m) => <ModChip key={m} on={false} label={m} />)}</div>

              <div className="flex items-center gap-1 mt-auto pt-2 hairline-soft">
                <button className="btn-quiet flex-1" aria-pressed={isActive} onClick={() => void act(p)} disabled={isActive && !p.launchable} style={isActive ? { background: "color-mix(in srgb, var(--accent) 14%, var(--surface-2))", color: "var(--accent-text)" } : undefined}>{isActive ? <><Icon n="check" s={15} w={2.2} />Selected for launch</> : "Use this profile"}</button>
                <span aria-hidden className="w-px h-5 mx-1.5" style={{ background: "var(--line)" }} />
                <button className="icon-action" onClick={() => { setEditing(p); setCreating(false); }} aria-label={`Edit ${p.name}`} title="Edit"><Icon n="edit" s={15} /></button>
                <button className="icon-action" onClick={() => void cloneProfile(p.id).then((id) => id && setToast(`Cloned ${p.name}.`))} aria-label={`Clone ${p.name}`} title="Clone"><Icon n="layers" s={15} /></button>
                <button className="icon-action" onClick={() => void exportProfile(p.id).then((r) => setToast(r?.path ? `Exported to ${r.path}` : "Export runs in the desktop app; the JSON was copied to your clipboard."))} aria-label={`Export ${p.name}`} title="Export JSON"><Icon n="upload" s={15} /></button>
                <button className="icon-action" onClick={() => void openProfileFolder(p.id).then(setToast)} aria-label={`Open folder for ${p.name}`} title="Open folder"><Icon n="folder" s={15} /></button>
                {store.profiles.length > 1 && <button className="icon-action ml-auto" onClick={() => void deleteProfile(p.id).then(() => setToast(`${p.name} deleted. World files were left where they were.`))} aria-label={`Delete ${p.name}`} title="Delete"><Icon n="trash" s={15} /></button>}
              </div>
            </section>
          );
        })}
      </div>
      ) : (
        <ModuleSets store={store} onApply={(p) => void useProfile(p.id).then(() => setToast(`Modules switched to ${p.name}. Version ${p.mc} is set for the next launch.`))} />
      )}

      <div className="mt-8 rounded-[14px] p-5 flex items-start gap-4" style={{ background: "var(--surface)" }}>
        <span className="grid place-items-center w-10 h-10 rounded-[10px] shrink-0" style={{ background: "var(--surface-2)", color: "var(--accent-text)" }}><Icon n="info" s={19} /></span>
        <div className="text-[13px] leading-relaxed">
          <div className="font-medium">A profile never copies your worlds</div>
          <div style={{ color: "var(--mute)" }}>Every profile points at the same instances folder, so saves, servers and screenshots stay in one place. Choosing a profile switches the client's modules to its list and sets the version the Launch bar will start; the heap and the JVM flags are applied when the game starts. Deleting a profile deletes its settings, never a world, and export writes plain JSON you can read, edit and hand to a friend.</div>
          <div className="flex flex-wrap gap-3 mt-3">
            <button className="link-quiet" onClick={() => go("instances")}>Manage instances</button>
            <button className="link-quiet" onClick={() => go("mods")}>Module settings</button>
          </div>
        </div>
      </div>

      {(editing || creating) && (
        <ProfileSheet
          profile={editing}
          versions={versions}
          onClose={() => { setEditing(null); setCreating(false); }}
          onSaved={(name) => { setEditing(null); setCreating(false); setToast(name); }}
        />
      )}

      {importOpen && (
        <Modal title="Import a profile" onClose={() => setImportOpen(false)} w={520}>
          <p className="m-0 mb-4 text-[13px] leading-relaxed mute">Paste a profile you exported (or one a friend sent you). It is added next to your own profiles; nothing is overwritten.</p>
          <textarea value={pending} onChange={(e) => setPending(e.target.value)} rows={8} spellCheck={false} aria-label="Profile JSON" placeholder={'{\n  "name": "My setup",\n  "mc_version": "1.21.11",\n  "memory_mb": 4096\n}'} className="w-full rounded-[10px] p-3 mono text-[12px] outline-none resize-none" style={{ background: "var(--surface-2)", color: "var(--fg)" }} />
          <div className="flex justify-end gap-3 mt-4">
            <button className="btn-quiet" onClick={() => setImportOpen(false)}>Cancel</button>
            <button className="btn-primary" onClick={async () => { const ok = await importProfile(pending); setImportOpen(false); setPending(""); setToast(ok ? "Profile imported." : "That JSON is not a Luminos profile, or this runs in the browser."); }}>Import profile</button>
          </div>
        </Modal>
      )}

      {toast && <div role="status" className="pop fixed bottom-6 left-1/2 -translate-x-1/2 min-h-10 py-2 px-5 rounded-full text-[13px] flex items-center z-50 max-w-[80vw] glass">{toast}</div>}
      </div>
    </Page>
  );
}

/** Module sets: read-only summary of which modules each profile turns on. Editing lives in the profile sheet. */
function ModuleSets({ store, onApply }: { store: ReturnType<typeof useProfiles>; onApply: (p: Profile) => void }) {
  return (
    <div className="space-y-3">
      {store.profiles.map((p) => {
        const on = new Set(knownModules(p.modules));
        return (
        <div key={p.id} className="rounded-[14px] p-5" style={{ background: "var(--surface)" }}>
          <div className="flex items-center justify-between gap-4 mb-3">
            <div><span className="text-[14px] font-medium">{p.name}</span><span className="ml-2 text-[12.5px] mute">{p.modules.length} on · preset {p.presetLabel.split(" (")[0].toLowerCase()}</span></div>
            <button className="pill" onClick={() => onApply(p)}>Switch modules to this</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-y-1.5 gap-x-6">
            {MODULES.map((m) => (
              <div key={m.id} className="flex items-center gap-2 text-[12.5px] min-w-0">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: on.has(m.id) ? "var(--accent)" : "var(--line)" }} />
                <span className="truncate" style={{ color: on.has(m.id) ? "var(--fg)" : "var(--mute)" }}>{m.name}</span>
              </div>
            ))}
          </div>
        </div>
        );
      })}
    </div>
  );
}

/** One sheet for both new and existing profiles. Buttons stay enabled-but-honest: an unknown version is refused with a reason. */
function ProfileSheet({ profile, versions, onClose, onSaved }: { profile: Profile | null; versions: string[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const [name, setName] = useState(profile?.name ?? "New profile");
  const [desc, setDesc] = useState(profile?.description ?? "");
  const [mc, setMc] = useState(profile?.mc ?? versions[0] ?? "26.3");
  const [ram, setRam] = useState(profile?.memoryMb ?? 4096);
  const [preset, setPreset] = useState(profile?.preset ?? "balanced");
  const [modules, setModules] = useState<string[]>(profile?.modules ?? []);
  const [mods, setMods] = useState<string[]>(profile?.mods ?? []);
  const [err, setErr] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const list = useMemo(() => (versions.includes(mc) ? versions : [mc, ...versions]), [versions, mc]);

  const save = async () => {
    if (!name.trim()) { setErr("Give the profile a name."); inputRef.current?.focus(); return; }
    const id = await saveProfile({ name: name.trim(), description: desc.trim(), mc, memoryMb: clampRam(ram), preset, modules, mods }, profile?.id);
    if (!id) { setErr("The profile could not be written. Check that the Luminos data folder is writable."); return; }
    onSaved(`${profile ? "Saved" : "Created"} ${name.trim()} · Minecraft ${mc} · ${gb(clampRam(ram))}`);
  };

  return (
    <Modal title={profile ? `Edit ${profile.name}` : "New profile"} onClose={onClose} w={560}>
      <div className="space-y-4">
        <label className="block"><span className="text-[12.5px] mute">Name</span><input ref={inputRef} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className="mt-1 w-full h-[40px] px-3 rounded-[10px] text-[13px] outline-none" style={{ background: "var(--surface-2)", color: "var(--fg)" }} /></label>
        <label className="block"><span className="text-[12.5px] mute">What is it for</span><input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={120} placeholder="Optional, one line" className="mt-1 w-full h-[40px] px-3 rounded-[10px] text-[13px] outline-none" style={{ background: "var(--surface-2)", color: "var(--fg)" }} /></label>
        <div className="grid grid-cols-2 gap-4">
          <label className="block"><span className="text-[12.5px] mute">Minecraft</span>
            <select className="sel mt-1 w-full" value={mc} onChange={(e) => setMc(e.target.value)} aria-label="Minecraft version">{list.map((v) => <option key={v} value={v}>{v}</option>)}</select>
          </label>
          <label className="block"><span className="text-[12.5px] mute">Memory · <span className="num">{gb(clampRam(ram))}</span></span>
            <input type="range" min={2048} max={16384} step={512} value={clampRam(ram)} onChange={(e) => setRam(Number(e.target.value))} aria-label="Memory" className="mt-2 w-full" style={{ ["--p" as any]: `${((clampRam(ram) - 2048) / 14336) * 100}%` }} />
          </label>
        </div>
        <label className="block"><span className="text-[12.5px] mute">JVM flags</span>
          <select className="sel mt-1 w-full" value={preset} onChange={(e) => setPreset(e.target.value as typeof preset)} aria-label="JVM flags">{FLAG_PRESETS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
        </label>
        <div>
          <div className="text-[12.5px] mute mb-2">Client modules that switch on with this profile</div>
          <div className="grid grid-cols-2 gap-x-4 max-h-[176px] overflow-y-auto pr-1">
            {MODULES.map((m) => (
              <label key={m.id} className="flex items-center justify-between h-[32px] gap-2 text-[12.5px] min-w-0">
                <span className="truncate">{m.name}</span>
                <Switch on={modules.includes(m.id)} label={m.name} onChange={(v) => setModules(v ? [...modules, m.id] : modules.filter((x) => x !== m.id))} />
              </label>
            ))}
          </div>
        </div>
        {profile?.supportedMods.length ? (
          <div>
            <div className="text-[12.5px] mute mb-2">Extra mods (installed from Modrinth on first launch)</div>
            <div className="flex flex-wrap gap-2">{profile.supportedMods.map((o) => (
              <button key={o.slug} title={o.why} aria-pressed={mods.includes(o.slug)} className="pill" onClick={() => setMods(mods.includes(o.slug) ? mods.filter((x) => x !== o.slug) : [...mods, o.slug])}>{o.name}</button>
            ))}</div>
          </div>
        ) : null}
        {err && <div role="alert" className="text-[12.5px]" style={{ color: "var(--bad)" }}>{err}</div>}
        <div className="flex justify-end gap-3 pt-1">
          <button className="btn-quiet" onClick={onClose}>Cancel</button>
          <button className="btn-primary" onClick={() => void save()}>{profile ? "Save profile" : "Create profile"}</button>
        </div>
      </div>
    </Modal>
  );
}
