import { useEffect, useMemo, useState } from "react";
import Page from "../components/Page";
import { Icon } from "../components/Icon";
import { Modal, PageHeader } from "../components/ui";
import { useClient } from "../state/client";
import { useGame } from "../state/game";
import { PINNED, fmtPop, pinServer, quickJoin, refreshServers, useServers, type Pinged } from "../state/servers";

/**
 * Servers: the live list, the pin controls and Quick Play.
 *
 * Every row is what this machine's own TCP ping answered a moment ago. Nothing here shows an invented population:
 * a server that did not answer says "offline" with the reason, and the join button is removed rather than joining a
 * dead address.
 */
export default function Servers({ go }: { go: (r: string) => void }) {
  const srv = useServers();
  const c = useClient(), g = useGame();
  const [toast, setToast] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [addr, setAddr] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!srv.live) void refreshServers(); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 4200); return () => clearTimeout(t); }, [toast]);

  const online = useMemo(() => srv.list.filter((s) => s.state === "online").length, [srv.list]);
  const when = srv.live ? new Date(srv.at).toLocaleTimeString(navigator.language, { hour: "2-digit", minute: "2-digit" }) : "";

  const join = async (s: Pinged) => {
    if (g.status !== "idle") { setToast("A launch is already in progress."); return; }
    const q = await quickJoin(s.address, c.prefs.gameVersion);
    setToast(`Joining ${s.name} with ${q.mode === "quickPlayMultiplayer" ? "--quickPlayMultiplayer" : "--server"} on Minecraft ${q.mc}…`);
    dispatchEvent(new Event("luminos:launch"));
  };

  const pin = async (address: string, pinned: boolean) => {
    await pinServer(address, pinned);
    setToast(pinned ? `${address} pinned, so it stays at the top of Home.` : `${address} unpinned.`);
  };

  const add = async () => {
    setErr("");
    const clean = addr.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!clean) { setErr("Enter an address, for example play.example.net."); return; }
    setBusy(true);
    const r = await refreshServers([clean]);
    await pinServer(clean, true);
    setBusy(false);
    setAddOpen(false); setAddr("");
    setToast(r.live ? `${clean} pinned and pinged.` : `${clean} pinned. No answer, so it shows as offline.`);
  };

  return (
    <Page>
      <div data-testid="page-servers">
      <PageHeader
        kicker={`${srv.list.length} servers · ${srv.live ? `${online} answering now · pinged ${when}` : "live ping runs in the desktop app"}`}
        title="Servers"
        sub={srv.live ? "Every row is a Server List Ping from this PC, so the numbers are what your network sees." : "Nothing is cached here. A row you have not pinged says so instead of showing an old player count."}
        right={
          <div className="flex items-center gap-2">
            <button className="pill" onClick={() => void refreshServers().then((r) => setToast(r.live ? "Pinged every server over TCP." : "The TCP ping runs in the Luminos desktop app; this window cannot reach a server socket."))}><Icon n="reset" s={15} />Refresh</button>
            <button className="btn-primary" onClick={() => setAddOpen(true)}><Icon n="plus" s={15} w={2.2} />Add server</button>
          </div>
        }
      />

      <div className="rounded-[14px] overflow-hidden" style={{ background: "var(--surface)" }}>
        <div className="flex items-center gap-3 px-5 h-[38px] text-[11.5px]" style={{ color: "var(--mute)", borderBottom: "1px solid var(--line)" }}>
          <span className="w-[9px]" /><span className="flex-1">Server{!srv.live && <span className="ml-2" style={{ opacity: 0.75 }}>· live statuses need the desktop app</span>}</span><span className="w-[120px] text-right">Players</span><span className="w-[92px] text-right">Ping</span><span className="w-[76px] text-right">Actions</span>
        </div>
        {srv.list.map((s) => (
          <div key={s.address} className="flex items-center gap-3 px-5 h-[60px]" style={{ borderBottom: "1px solid var(--line)" }}>
            <span aria-hidden className="w-[9px] h-[9px] rounded-full shrink-0" style={{ background: s.state === "online" ? "#63B98C" : "rgba(243,244,246,.28)" }} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-medium truncate">{s.name}</span>
                {s.pinned && <span className="text-[10.5px] px-1.5 h-[18px] grid place-items-center rounded-full shrink-0" style={{ background: "color-mix(in srgb, var(--accent) 16%, transparent)", color: "var(--accent-text)" }}>pinned</span>}
              </div>
              <div className="text-[12px] truncate" style={{ color: "var(--mute)" }}>{s.state === "online" ? (s.motd || s.version) : s.state === "unchecked" ? s.why : (s.note || "No answer")} <span className="mono">· {s.address}</span></div>
            </div>
            <span className="w-[120px] text-right text-[12.5px] num">{s.state === "online" ? `${fmtPop(s.online)} / ${fmtPop(s.max)}` : "—"}</span>
            <span className="w-[92px] text-right text-[12.5px] num" style={{ color: s.latency != null && s.latency > 150 ? "var(--warn, #E5A663)" : "var(--fg)" }}>{s.latency != null ? `${s.latency} ms` : "—"}</span>
            <div className="w-[76px] flex items-center justify-end gap-1">
              <button onClick={() => void pin(s.address, !s.pinned)} aria-label={s.pinned ? `Unpin ${s.name}` : `Pin ${s.name}`} aria-pressed={s.pinned} className="grid place-items-center w-[30px] h-[30px] rounded-full t hover:bg-white/8" style={{ color: s.pinned ? "var(--accent-text)" : "var(--mute)" }}><Icon n="star" s={14} fill={s.pinned} /></button>
              {s.state === "online" ? (
                <button onClick={() => void join(s)} aria-label={`Join ${s.name}`} disabled={g.status !== "idle"} className="grid place-items-center w-[30px] h-[30px] rounded-full t hover:bg-white/8"><Icon n="play" s={11} fill /></button>
              ) : s.state === "unchecked" ? (
                /* The checked state is unknown, but the quick-play arguments are not: the join itself is engine work. */
                <button onClick={() => setToast(`Quick play starts ${s.name} in the desktop app, with --quickPlayMultiplayer on 1.20+ or --server on older builds.`)} aria-label={`Quick play ${s.name}`} className="grid place-items-center w-[30px] h-[30px] rounded-full t hover:bg-white/8"><Icon n="play" s={11} fill /></button>
              ) : (
                <button onClick={() => void refreshServers()} aria-label={`Retry ${s.name}`} className="grid place-items-center w-[30px] h-[30px] rounded-full t hover:bg-white/8"><Icon n="reset" s={13} /></button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 flex items-start gap-3 text-[12.5px] leading-relaxed" style={{ color: "var(--mute)" }}>
        <Icon n="info" s={16} className="shrink-0 mt-0.5" />
        <p className="m-0 max-w-[760px]">
          Status comes from a Server List Ping sent from this PC, so a school or office network can block it while the game still connects. Nothing is cached: a row you have not pinged says so instead of showing an old player count.
          {" "}Quick Play starts Minecraft with <span className="mono">--quickPlayMultiplayer</span> on 1.20 and newer, and with <span className="mono">--server</span> plus <span className="mono">--port</span> on older builds. {PINNED.length} servers are checked on Home.
        </p>
      </div>
      <button className="link-quiet mt-4" onClick={() => go("instances")}>Which instance will start?</button>

      {addOpen && (
        <Modal title="Add a server" onClose={() => setAddOpen(false)} w={460}>
          <p className="m-0 mb-4 text-[13px] leading-relaxed mute">Paste an address or a full link. It is pinned and pinged right away; the game's own servers.dat is written when Luminos next launches.</p>
          <input value={addr} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void add()} placeholder="play.example.net or play.example.net:25566" aria-label="Server address" autoFocus className="w-full h-[42px] px-4 rounded-[10px] text-[13px] outline-none" style={{ background: "var(--surface-2)", color: "var(--fg)" }} />
          {err && <div role="alert" className="mt-2 text-[12.5px]" style={{ color: "var(--bad)" }}>{err}</div>}
          <div className="flex justify-end gap-3 mt-4">
            <button className="btn-quiet" onClick={() => setAddOpen(false)}>Cancel</button>
            <button className="btn-primary" onClick={() => void add()} disabled={busy}>{busy ? "Pinging…" : "Add and pin"}</button>
          </div>
        </Modal>
      )}

      {toast && <div role="status" className="pop fixed bottom-6 left-1/2 -translate-x-1/2 min-h-10 py-2 px-5 rounded-full text-[13px] flex items-center z-50 max-w-[80vw] glass">{toast}</div>}
      </div>
    </Page>
  );
}
