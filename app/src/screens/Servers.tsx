import { useEffect, useMemo, useState } from "react";
import Page from "../components/Page";
import { Icon } from "../components/Icon";
import { Modal, PageHeader } from "../components/ui";
import { useClient } from "../state/client";
import { useGame } from "../state/game";
import { PINNED, fmtPop, pinServer, quickJoin, quickPlayCapable, refreshServers, useServers, type Pinged } from "../state/servers";

/**
 * Servers: the live list, the pin controls and Quick Play.
 *
 * Every row is what this machine's own TCP ping answered a moment ago. Nothing here shows an invented population:
 * a server that did not answer says "offline" with the reason, and the join button is removed rather than joining a
 * dead address.
 */
/** A stable hue for a server's tile, from its name alone: the same mark on every launch, no invented logos. */
const hue = (name: string) => [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);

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

      <div className="grid gap-6 items-start" style={{ gridTemplateColumns: "minmax(0,1fr) 300px" }}>
        {/* A real table: one header row, one row per server, and every cell in a column that lines up. The name and
            the address are never cut - only the free-text MOTD gets truncated, and it carries its own title. */}
        <div className="rounded-[14px] overflow-hidden" style={{ background: "var(--surface)" }}>
          <table className="w-full border-collapse" style={{ color: "var(--fg)" }}>
            <thead>
              <tr className="text-[11.5px]" style={{ color: "var(--mute)", borderBottom: "1px solid var(--line)" }}>
                <th scope="col" className="text-left font-normal h-[38px] pl-5">Server</th>
                <th scope="col" className="text-right font-normal h-[38px] w-[104px]">Players</th>
                <th scope="col" className="text-right font-normal h-[38px] w-[84px]">Ping</th>
                <th scope="col" className="text-right font-normal h-[38px] w-[92px] pr-5"><span className="sr-only">Actions</span><span aria-hidden>Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {srv.list.map((s, i) => (
                <tr key={s.address} className="t" style={{ borderBottom: i === srv.list.length - 1 ? "none" : "1px solid var(--line)" }}>
                  <th scope="row" className="text-left font-normal px-0 py-0">
                    <div className="flex items-center gap-3 pl-5 h-[68px] min-w-0">
                      {/* A server's own tile: its initial on a colour derived from nothing but the name, so it is
                          the same mark on every launch and never pretends to be a logo we do not have. */}
                      <span aria-hidden className="w-[32px] h-[32px] rounded-[9px] grid place-items-center shrink-0 text-[13px] font-semibold"
                        style={{ background: `hsl(${hue(s.name)} 34% 22%)`, color: `hsl(${hue(s.name)} 70% 82%)` }}>{s.name.slice(0, 1)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="text-[13.5px] font-medium whitespace-nowrap">{s.name}</span>
                          {s.pinned && <span className="text-[10.5px] px-1.5 h-[18px] grid place-items-center rounded-full shrink-0" style={{ background: "color-mix(in srgb, var(--accent) 16%, transparent)", color: "var(--accent-text)" }}>pinned</span>}
                          <span className="mono text-[11.5px] truncate" style={{ color: "var(--mute)" }}>{s.address}</span>
                        </div>
                        <div className="text-[12px] truncate" title={s.state === "online" ? (s.motd || s.version) : s.state === "unchecked" ? s.why : (s.note || "No answer")} style={{ color: "var(--mute)" }}>
                          {s.state === "online" ? (s.motd || s.version) : s.state === "unchecked" ? s.why : (s.note || "No answer")}
                        </div>
                      </div>
                    </div>
                  </th>
                  <td className="text-right text-[12.5px] num w-[104px]">{s.state === "online" ? `${fmtPop(s.online)} / ${fmtPop(s.max)}` : "—"}</td>
                  <td className="text-right text-[12.5px] num w-[84px]" style={{ color: s.latency != null && s.latency > 150 ? "var(--warn, #E5A663)" : "var(--fg)" }}>{s.latency != null ? `${s.latency} ms` : "—"}</td>
                  <td className="w-[92px] pr-5">
                    <div className="flex items-center justify-end gap-1">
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* The right column: what Quick Play will actually do, in the words of the arguments it passes. */}
        <aside className="flex flex-col gap-3" aria-label="Quick Play">
          <section className="rounded-[14px] p-5" style={{ background: "var(--surface)" }}>
            <h2 className="m-0 text-[13.5px] font-semibold">Quick Play</h2>
            <p className="m-0 mt-1.5 text-[12.5px] leading-relaxed" style={{ color: "var(--mute)" }}>
              Starts Minecraft straight into the server, with the arguments that build understands.
            </p>
            <div className="mt-3 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] shrink-0" style={{ color: "var(--mute)" }}>1.20 and newer</span>
                <code className="mono text-[11px] px-1.5 py-[3px] rounded-[5px] whitespace-nowrap" style={{ background: "var(--surface-2)", color: "var(--fg)" }}>--quickPlayMultiplayer</code>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] shrink-0" style={{ color: "var(--mute)" }}>Older builds</span>
                <code className="mono text-[11px] px-1.5 py-[3px] rounded-[5px] whitespace-nowrap" style={{ background: "var(--surface-2)", color: "var(--fg)" }}>--server --port</code>
              </div>
            </div>
            <p className="m-0 mt-3 text-[12px] leading-relaxed" style={{ color: "var(--mute)" }}>
              Launching <span className="num" style={{ color: "var(--fg)" }}>Minecraft {c.prefs.gameVersion}</span>, so it uses <code className="mono text-[11px] whitespace-nowrap">{quickPlayCapable(c.prefs.gameVersion) ? "--quickPlayMultiplayer" : "--server and --port"}</code>.
            </p>
          </section>
          <section className="rounded-[14px] p-5" style={{ background: "var(--surface)" }}>
            <h2 className="m-0 text-[13.5px] font-semibold">Where the status comes from</h2>
            <p className="m-0 mt-1.5 text-[12.5px] leading-relaxed" style={{ color: "var(--mute)" }}>
              A Server List Ping from this PC, not from a website. A school or office network can block it while the game still connects. Nothing is cached: an unpinged row says so instead of printing an old player count.
            </p>
            <button className="link-quiet mt-3 text-[12.5px]" onClick={() => go("instances")}>Which instance will start?</button>
          </section>
        </aside>
      </div>

      <div className="mt-6 flex items-center gap-3 text-[12.5px]" style={{ color: "var(--mute)" }}>
        <span>Your own server, not in this list?</span>
        <button className="link-quiet text-[12.5px]" onClick={() => setAddOpen(true)}>Paste its address and pin it</button>
      </div>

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
