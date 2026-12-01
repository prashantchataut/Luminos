import { useState } from "react";
import { Modal, Slider } from "./ui";
import { DEFAULT_MC, NEW_INSTANCE_VERSIONS, PRESETS, createInstance, useInstances, type Instance, type PresetId } from "../state/instances";

/** Create an instance: name, Minecraft version, RAM (2 to 16 GB) and preset. The instance is created and saved by the backend. */
export default function NewInstanceModal({ onClose, onCreated }: { onClose: () => void; onCreated?: (i: Instance) => void }) {
  const { busy, error } = useInstances();
  const [name, setName] = useState(""), [mc, setMc] = useState(DEFAULT_MC), [gb, setGb] = useState(4), [preset, setPreset] = useState<PresetId>("competitive");
  const note = NEW_INSTANCE_VERSIONS.find((v) => v.id === mc)?.note ?? "";
  const submit = async () => { const i = await createInstance({ name, mc, ramMb: gb * 1024, preset }); if (i) { onCreated?.(i); onClose(); } };
  const label = "text-[12px] font-medium mute mb-1.5 block";
  return (
    <Modal title="New instance" onClose={onClose} w={520}>
      <div className="space-y-5" data-testid="new-instance-modal">
        <div>
          <label className={label} htmlFor="ni-name">Name</label>
          <input id="ni-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !busy && void submit()} placeholder={`Luminos ${mc}`} className="bare-ring w-full h-10 px-3 rounded-[10px] text-[14px]" style={{ background: "var(--surface-2)" }} />
        </div>
        <div>
          <label className={label} htmlFor="ni-mc">Minecraft version</label>
          <select id="ni-mc" className="sel w-full" value={mc} onChange={(e) => setMc(e.target.value)}>
            {NEW_INSTANCE_VERSIONS.map((v) => <option key={v.id} value={v.id}>{v.id}{v.id === DEFAULT_MC ? " (Recommended for the full Luminos Client UI)" : ""}</option>)}
          </select>
          <div className="text-[11.5px] mute mt-1.5">{note}</div>
        </div>
        <div>
          <div className="flex items-center justify-between"><span className={label}>Memory</span><span className="num text-[13px] font-semibold">{gb} GB</span></div>
          <Slider value={gb} min={2} max={16} step={1} onChange={setGb} label="Memory in gigabytes" w={472} />
          <div className="flex justify-between text-[11px] mute mt-1"><span>2 GB</span><span>16 GB</span></div>
        </div>
        <fieldset className="m-0 p-0 border-0">
          <legend className={label}>Preset</legend>
          <div className="grid gap-2" role="radiogroup" aria-label="Preset">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} onClick={() => setPreset(p.id)} className="text-left px-3.5 py-2.5 rounded-[10px] t flex items-center justify-between gap-3"
                style={{ background: preset === p.id ? "rgba(43,75,255,.16)" : "var(--surface-2)", boxShadow: `0 0 0 1px ${preset === p.id ? "#2B4BFF" : "var(--line)"}` }}>
                <span><span className="block text-[13.5px] font-semibold">{p.name}</span><span className="block text-[12px] mute">{p.blurb}</span></span>
                <span aria-hidden className="w-3.5 h-3.5 rounded-full shrink-0" style={{ background: preset === p.id ? "#2B4BFF" : "transparent", boxShadow: "0 0 0 1.5px " + (preset === p.id ? "#2B4BFF" : "var(--line-strong)") }} />
              </button>
            ))}
          </div>
        </fieldset>
        {error && <div role="alert" className="text-[12.5px]" style={{ color: "#ff8a8a" }}>{error}</div>}
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-quiet !h-10" onClick={onClose}>Cancel</button>
          <button className="btn-primary !h-10 min-w-[140px]" disabled={busy} onClick={() => void submit()} data-testid="new-instance-create">{busy ? "Creating…" : "Create instance"}</button>
        </div>
      </div>
    </Modal>
  );
}
