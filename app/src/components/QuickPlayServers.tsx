import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { Modal } from "./ui";
import { useClient } from "../state/client";
import { joinFlag, pingAll, pingOne, pinServer, unpinServer, useServers, type Live, type Pinned } from "../state/servers";

const BLUE = "#2B4BFF";
const compact = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, "")}k` : n.toLocaleString("en-US"));

function Tile({ s, live, onJoin, onRemove }: { s: Pinned; live: Live | "loading" | undefined; onJoin: () => void; onRemove: () => void }) {
  const l = live && live !== "loading" ? live : null;
  const state = !live || live === "loading" ? "wait" : l?.online ? "up" : "down";
  const dot = state === "up" ? "#22C55E" : state === "down" ? "#6B7280" : "#F59E0B";
  return (
    <div className="group relative shrink-0 w-[286px] h-[68px] rounded-[12px] pl-3.5 pr-2.5 flex items-center gap-3" data-testid={`server-${s.address}`} style={{ background: "rgba(20,22,28,.78)", boxShadow: "0 0 0 1px rgba(255,255,255,.07)" }}>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span aria-hidden className="w-2 h-2 rounded-full shrink-0" style={{ background: dot }} /><span className="text-[13.5px] font-semibold truncate">{s.name}</span>
          <span className="ml-auto text-[11.5px] num shrink-0" style={{ color: state === "up" ? "#86EFAC" : "var(--mute)" }} data-testid="server-ping">{state === "up" && l?.latencyMs != null ? `${l.latencyMs} ms` : state === "wait" ? "pinging" : "offline"}</span></span>
        <span className="block text-[11.5px] mute truncate mt-0.5" title={l?.motd || l?.error || s.address}>
          {state === "up" && l ? <><span className="num">{compact(l.playersOnline)}/{compact(l.playersMax)}</span> online · {l.motd || s.address}</> : state === "down" ? <span title={l?.error ?? ""}>Not reachable from this PC · {s.address}</span> : s.address}
          {l?.demo && <span className="ml-1.5 text-[10px] px-1 rounded" style={{ background: "rgba(255,255,255,.08)" }}>demo</span>}
        </span>
      </span>
      <button onClick={onJoin} data-testid="quick-join" aria-label={`Quick Join ${s.name}`} className="h-9 px-3.5 rounded-[9px] text-[12.5px] font-semibold text-white flex items-center gap-1.5 t press hover:brightness-110 shrink-0" style={{ background: BLUE }}><Icon n="play" s={11} fill />Quick Join</button>
      <button onClick={onRemove} aria-label={`Unpin ${s.name}`} title="Unpin" className="absolute -top-2 -right-2 w-5 h-5 rounded-full grid place-items-center opacity-0 group-hover:opacity-100 focus:opacity-100 t" style={{ background: "#232733", boxShadow: "0 0 0 1px rgba(255,255,255,.12)" }}><Icon n="close" s={10} /></button>
    </div>
  );
}

/** Pinned servers with a live Server List Ping and one-click Quick Join (`--quickPlayMultiplayer` on 1.20+, `--server/--port` before). */
export default function QuickPlayServers({ onJoin }: { onJoin: (s: Pinned) => void }) {
  const { pinned, live } = useServers(), c = useClient();
  const [open, setOpen] = useState(false), [name, setName] = useState(""), [addr, setAddr] = useState(""), [err, setErr] = useState<string | null>(null);
  useEffect(() => { void pingAll(); const t = setInterval(() => void pingAll(), 60000); return () => clearInterval(t); }, [pinned.length]);
  const submit = () => { const e = pinServer(name, addr); if (e) { setErr(e); return; } setOpen(false); setName(""); setAddr(""); setErr(null); };
  return (
    <section aria-label="Quick-Play servers" data-testid="quickplay-servers">
      <div className="flex items-center gap-3 mb-2">
        <span className="text-[13px] font-medium">Quick-Play Servers</span>
        <span className="text-[11.5px] mute">Joins straight into the server on <span className="num">{c.prefs.gameVersion}</span></span>
        <button onClick={() => void pingAll()} className="link-quiet ml-auto text-[12px]">Refresh</button>
        <button onClick={() => { setOpen(true); setErr(null); }} data-testid="pin-server" className="link-quiet text-[12px]">Pin server</button>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-1 pt-2 -mt-2 pr-2" style={{ scrollbarWidth: "thin" }}>
        {pinned.map((s) => <Tile key={s.address} s={s} live={live[s.address]} onJoin={() => onJoin(s)} onRemove={() => unpinServer(s.address)} />)}
        {pinned.length === 0 && <button onClick={() => setOpen(true)} className="h-[68px] px-5 rounded-[12px] text-[13px] mute card t">Pin your first server</button>}
      </div>
      {open && (
        <Modal title="Pin a server" onClose={() => setOpen(false)} w={440}>
          <p className="m-0 mb-4 text-[13px] leading-relaxed mute">Pinned servers show live latency, players and MOTD, and join in one click.</p>
          <div className="space-y-3">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Server name" className="w-full h-[42px] px-4 rounded-[10px] text-[13px] outline-none" style={{ background: "var(--surface-2)", color: "var(--fg)" }} />
            <input value={addr} onChange={(e) => { setAddr(e.target.value); setErr(null); }} onKeyDown={(e) => e.key === "Enter" && submit()} placeholder="Address, e.g. play.example.net:25565" aria-label="Server address" autoFocus className="w-full h-[42px] px-4 rounded-[10px] text-[13px] outline-none" style={{ background: "var(--surface-2)", color: "var(--fg)" }} />
            {addr.trim() && !err && <div className="text-[11.5px] mute font-mono truncate">Minecraft {c.prefs.gameVersion} will start with {joinFlag(c.prefs.gameVersion, addr.trim())}</div>}
            {err && <div role="alert" className="text-[12.5px]" style={{ color: "var(--bad, #F87171)" }}>{err}</div>}
            <div className="flex justify-end gap-3 pt-1">
              <button onClick={() => setOpen(false)} className="h-[40px] px-4 rounded-[10px] text-[13px] card t">Cancel</button>
              <button onClick={submit} className="h-[40px] px-5 rounded-[10px] text-[13px] font-semibold text-white t press" style={{ background: BLUE }}>Pin Server</button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
export { pingOne };
